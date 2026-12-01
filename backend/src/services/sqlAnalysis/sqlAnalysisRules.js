const {
  createFinding,
  stripCommentsAndStrings,
  stripCommentsOnly,
  getClauses,
} = require("./helpers");

const detectSelectStar = (query) => {
  const clean = stripCommentsAndStrings(query);
  const selectParts = [...clean.matchAll(/\bSELECT\b([\s\S]*?)\bFROM\b/gi)].map((match) => match[1]);

  for (const part of selectParts) {
    const star = part.match(/(?:^|,|\s)(?:([A-Za-z_]\w*|"[^"]+")\.)?\*(?:\s|,|$)/);
    if (!star) continue;

    const countStar = /\bCOUNT\s*\(\s*(?:DISTINCT\s+)?\*\s*\)/gi.test(part);
    if (countStar && star[0].trim() === "*") {
      const onlyCount = part.trim().toLowerCase().startsWith("count(");
      if (onlyCount) continue;
    }

    return createFinding({
      id: "SELECT_STAR",
      ruleName: "SELECT list uses wildcard columns",
      category: "SQL_STRUCTURE",
      severity: "LOW",
      confidence: "HIGH",
      title: "SELECT * or table_alias.* detected",
      description: "The SELECT list fetches all or all table-specific columns.",
      reason: "Fetching unnecessary columns can increase data transfer and memory use, and may prevent some index-only scan opportunities.",
      suggestion: "Select only the columns required by the application. Review alias-qualified wildcards separately.",
      expectedBenefit: "Potentially reduce transferred and processed column data.",
      evidence: { selectList: part.trim().slice(0, 120) },
      actionable: true,
    });
  }
  return null;
};

const detectFilteredExpressions = (query) => {
  const clean = stripCommentsAndStrings(query);
  const clauses = getClauses(clean).filter((clause) => clause.name === "where" || clause.name === "join" || clause.name === "on");

  for (const clause of clauses) {
    const functionMatch = clause.text.match(/\b(LOWER|UPPER|DATE|EXTRACT|CAST|COALESCE|SUBSTRING|TRIM|ABS|ROUND|DATE_TRUNC)\s*\(\s*(?:[A-Za-z_]\w*\.)?[A-Za-z_]\w*/i);
    if (functionMatch) {
      return createFinding({
        id: "FILTER_COLUMN_FUNCTION",
        ruleName: "Function or expression on filtered column",
        category: "SQL_STRUCTURE",
        severity: "MEDIUM",
        confidence: "MEDIUM",
        title: "A function or expression is applied to a filter column",
        description: "A predicate appears to transform a column before comparison.",
        reason: "A normal index on the original column may not directly satisfy the transformed predicate.",
        suggestion: "Prefer a range-compatible predicate where equivalent. Otherwise evaluate a matching expression index and verify collation, casts, timezone, and NULL semantics.",
        expectedBenefit: "May improve index usability for the filtered column.",
        evidence: { expression: functionMatch[0].trim(), clause: clause.name.toUpperCase() },
        actionable: true,
      });
    }

    const arithmeticMatch = clause.text.match(/(?:[A-Za-z_]\w*\.)?[A-Za-z_]\w*\s*[+*/%-]\s*[^\s,)]+/);
    if (arithmeticMatch) {
      return createFinding({
        id: "FILTER_COLUMN_FUNCTION",
        ruleName: "Function or expression on filtered column",
        category: "SQL_STRUCTURE",
        severity: "MEDIUM",
        confidence: "MEDIUM",
        title: "An expression is applied to a filter column",
        description: "A predicate appears to perform arithmetic or another expression on a column.",
        reason: "The original column value is transformed before comparison, which may limit normal index use.",
        suggestion: "Evaluate an algebraically equivalent range predicate or matching expression index, preserving type and NULL semantics.",
        expectedBenefit: "May allow more efficient index access for the predicate.",
        evidence: { expression: arithmeticMatch[0].trim(), clause: clause.name.toUpperCase() },
        actionable: true,
      });
    }
  }
  return null;
};

const detectLeadingWildcard = (query) => {
  const clean = stripCommentsOnly(query);
  const match = clean.match(/\b(?:LIKE|ILIKE)\s*(['"])(?:%|_)/i);
  if (!match) return null;

  return createFinding({
    id: "LEADING_WILDCARD_LIKE",
    ruleName: "Leading wildcard pattern match",
    category: "SQL_STRUCTURE",
    severity: "MEDIUM",
    confidence: "HIGH",
    title: "LIKE or ILIKE begins with a wildcard",
    description: "The pattern appears to begin with % or _.",
    reason: "A conventional B-tree index generally cannot efficiently support a leading-wildcard substring search.",
    suggestion: "If substring search is required regularly, evaluate pg_trgm with an appropriate GIN or GiST index. Confirm the workload justifies the index.",
    expectedBenefit: "May improve repeated substring searches if a suitable index exists.",
    evidence: { patternOperator: match[0].replace(/\s+/g, " ").trim() },
    actionable: true,
  });
};

const detectOrPredicate = (query) => {
  const clean = stripCommentsAndStrings(query);
  const clause = getClauses(clean).find((item) => item.name === "where");
  if (!clause || !/\bOR\b/i.test(clause.text)) return null;

  return createFinding({
    id: "OR_FILTER_PREDICATE",
    ruleName: "OR conditions in filter",
    category: "SQL_STRUCTURE",
    severity: "LOW",
    confidence: "MEDIUM",
    title: "OR predicate detected",
    description: "The WHERE clause contains one or more OR expressions.",
    reason: "OR predicates can change index selection and may result in BitmapOr or multiple index scans.",
    suggestion: "Inspect the execution plan and evaluate separate indexed predicates or alternative formulations without changing duplicate semantics.",
    expectedBenefit: "May improve filtering if the plan shows avoidable work.",
    evidence: { clause: "WHERE" },
    actionable: true,
  });
};

const detectDistinct = (query, plan) => {
  const clean = stripCommentsAndStrings(query);
  if (!/\bDISTINCT\b/i.test(clean)) return null;

  const nodeTypes = Array.isArray(plan?.nodes)
    ? plan.nodes.map((node) => node.nodeType).filter(Boolean)
    : [];
  const planSupports = nodeTypes.some((type) => /Sort|Aggregate/i.test(type));

  return createFinding({
    id: "DISTINCT_USAGE",
    ruleName: "DISTINCT usage",
    category: "SQL_STRUCTURE",
    severity: planSupports ? "MEDIUM" : "LOW",
    confidence: planSupports ? "MEDIUM" : "LOW",
    title: "DISTINCT appears in the query",
    description: "The query uses duplicate elimination.",
    reason: planSupports
      ? "The execution plan contains a sort or aggregate operation that may support duplicate elimination."
      : "DISTINCT may require sorting or hashing, but no supporting plan evidence was available.",
    suggestion: "Verify duplicate elimination is required and whether joins or the data model already guarantee uniqueness.",
    expectedBenefit: "May avoid unnecessary sorting or hashing if duplicates cannot occur.",
    evidence: planSupports
      ? { planOperations: nodeTypes.filter((type) => /Sort|Aggregate/i.test(type)).slice(0, 5) }
      : {},
    actionable: true,
  });
};

const detectOrderLimit = (query) => {
  const clean = stripCommentsAndStrings(query);
  if (!/\bORDER\s+BY\b/i.test(clean) || !/\bLIMIT\b/i.test(clean)) return null;

  const orderMatch = clean.match(/\bORDER\s+BY\s+(.+?)(?:\bLIMIT\b|$)/i);

  return createFinding({
    id: "ORDER_BY_LIMIT",
    ruleName: "ORDER BY with LIMIT",
    category: "SQL_STRUCTURE",
    severity: "LOW",
    confidence: "MEDIUM",
    title: "ORDER BY combined with LIMIT",
    description: "The query requests an ordered limited result set.",
    reason: "Without a matching access path, PostgreSQL may need to sort rows before applying the limit.",
    suggestion: "Evaluate an index matching relevant filter and ordering columns. Consider filter selectivity and table size before changing indexes.",
    expectedBenefit: "May reduce sorting or the number of rows processed.",
    evidence: { orderBy: orderMatch?.[1]?.trim().slice(0, 160) || null },
    actionable: true,
  });
};

const detectCorrelatedSubquery = (query) => {
  const clean = stripCommentsAndStrings(query);
  const existsBlocks = [...clean.matchAll(/\b(EXISTS|NOT\s+EXISTS)\s*\(([\s\S]*?)\)/gi)];

  for (const match of existsBlocks) {
    const inner = match[2] || "";
    const equality = inner.match(/(?:([A-Za-z_]\w*)\.)?[A-Za-z_]\w*\s*=\s*(?:([A-Za-z_]\w*)\.)?[A-Za-z_]\w*/);
    if (!equality) continue;

    const aliases = [...inner.matchAll(/\b([A-Za-z_]\w*)\.[A-Za-z_]\w*/g)].map((item) => item[1]);
    const uniqueAliases = aliases.filter((alias, index) => aliases.indexOf(alias) === index);
    if (uniqueAliases.length < 2) continue;

    return createFinding({
      id: "CORRELATED_SUBQUERY",
      ruleName: "Correlated subquery",
      category: "SQL_STRUCTURE",
      severity: "LOW",
      confidence: "MEDIUM",
      title: "A potentially correlated EXISTS subquery is present",
      description: "An EXISTS subquery appears to reference a surrounding alias.",
      reason: "Correlated subqueries can cause repeated work, although PostgreSQL may decorrelate or transform the operation.",
      suggestion: "Inspect the execution plan for repeated work or semi/anti joins. Consider alternatives only if the plan and semantics justify them.",
      expectedBenefit: "May clarify whether repeated subquery work is avoidable.",
      evidence: { subqueryOperator: match[1].replace(/\s+/g, " ").toUpperCase() },
      actionable: true,
    });
  }
  return null;
};

module.exports = {
  detectSelectStar,
  detectFilteredExpressions,
  detectLeadingWildcard,
  detectOrPredicate,
  detectDistinct,
  detectOrderLimit,
  detectCorrelatedSubquery,
};
