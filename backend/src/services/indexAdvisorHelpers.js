const quoteIdentifier = (identifier) => `"${identifier.replace(/"/g, '""')}"`;

const tokenizeSql = (sql) => {
  const tokens = [];
  let index = 0;
  let depth = 0;

  while (index < sql.length) {
    const char = sql[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    if (char === "-" && sql[index + 1] === "-") {
      index += 2;
      while (index < sql.length && sql[index] !== "\n") index += 1;
      continue;
    }

    if (char === "/" && sql[index + 1] === "*") {
      let commentDepth = 1;
      index += 2;
      while (index < sql.length && commentDepth > 0) {
        if (sql[index] === "/" && sql[index + 1] === "*") {
          commentDepth += 1;
          index += 2;
        } else if (sql[index] === "*" && sql[index + 1] === "/") {
          commentDepth -= 1;
          index += 2;
        } else {
          index += 1;
        }
      }
      continue;
    }

    const start = index;
    if (char === "'") {
      index += 1;
      while (index < sql.length) {
        if (sql[index] === "'" && sql[index + 1] === "'") {
          index += 2;
        } else if (sql[index] === "'") {
          index += 1;
          break;
        } else {
          index += 1;
        }
      }
      tokens.push({ type: "literal", raw: sql.slice(start, index), value: null, depth, start, end: index });
      continue;
    }

    const dollarQuote = char === "$" && sql.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
    if (dollarQuote) {
      const delimiter = dollarQuote[0];
      const end = sql.indexOf(delimiter, index + delimiter.length);
      if (end !== -1) {
        index = end + delimiter.length;
        tokens.push({ type: "literal", raw: sql.slice(start, index), value: null, depth, start, end: index });
        continue;
      }
    }

    if (char === '"') {
      index += 1;
      let value = "";
      while (index < sql.length) {
        if (sql[index] === '"' && sql[index + 1] === '"') {
          value += '"';
          index += 2;
        } else if (sql[index] === '"') {
          index += 1;
          break;
        } else {
          value += sql[index];
          index += 1;
        }
      }
      tokens.push({ type: "identifier", raw: sql.slice(start, index), value, depth, start, end: index });
      continue;
    }

    const word = sql.slice(index).match(/^[A-Za-z_][A-Za-z0-9_$]*/);
    if (word) {
      index += word[0].length;
      tokens.push({ type: "word", raw: word[0], value: word[0].toLowerCase(), depth, start, end: index });
      continue;
    }

    const number = sql.slice(index).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
    if (number) {
      index += number[0].length;
      tokens.push({ type: "literal", raw: number[0], value: null, depth, start, end: index });
      continue;
    }

    if (char === "$" && /\d/.test(sql[index + 1] || "")) {
      const parameter = sql.slice(index).match(/^\$\d+/)[0];
      index += parameter.length;
      tokens.push({ type: "literal", raw: parameter, value: null, depth, start, end: index });
      continue;
    }

    if (char === "(") {
      tokens.push({ type: "symbol", raw: char, value: char, depth, start, end: index + 1 });
      depth += 1;
      index += 1;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      tokens.push({ type: "symbol", raw: char, value: char, depth, start, end: index + 1 });
      index += 1;
      continue;
    }

    const operator = sql.slice(index).match(/^(?:<=|>=|<>|!=|::|->>|->|#>>|#>|@>|<@|&&|\|\|)/);
    if (operator) {
      index += operator[0].length;
      tokens.push({ type: "symbol", raw: operator[0], value: operator[0], depth, start, end: index });
      continue;
    }

    index += 1;
    tokens.push({ type: "symbol", raw: char, value: char, depth, start, end: index });
  }

  return tokens;
};

const tokenName = (token) => token && (token.type === "word" || token.type === "identifier")
  ? token.value
  : null;

const isName = (token) => Boolean(tokenName(token));

const readColumnReference = (tokens, start, maxParts = 2) => {
  if (!isName(tokens[start])) return null;
  const parts = [tokens[start].value];
  const rawParts = [tokens[start].raw];
  let index = start + 1;

  while (tokens[index]?.value === "." && isName(tokens[index + 1])) {
    if (parts.length >= maxParts) return null;
    parts.push(tokens[index + 1].value);
    rawParts.push(tokens[index + 1].raw);
    index += 2;
  }

  return { parts, raw: rawParts.join("."), nextIndex: index };
};

const isKeyword = (token, value) => token?.type === "word" && token.value === value;

const findTopLevelClauses = (tokens) => {
  const clauses = {};
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index].depth !== 0 || tokens[index].type !== "word") continue;
    if (["from", "where", "having", "limit", "offset", "fetch", "for", "union", "intersect", "except"].includes(tokens[index].value)) {
      if (!clauses[tokens[index].value]) clauses[tokens[index].value] = index;
      continue;
    }
    if (
      (tokens[index].value === "order" || tokens[index].value === "group")
      && isKeyword(tokens[index + 1], "by")
    ) {
      const clause = `${tokens[index].value} by`;
      if (!clauses[clause]) clauses[clause] = index;
    }
  }
  return clauses;
};

const getClauseEnd = (tokens, clauses, clauseIndex) => {
  const ends = Object.values(clauses).filter((index) => index > clauseIndex);
  return ends.length ? Math.min(...ends) : tokens.length;
};

const reservedAliases = new Set([
  "where", "join", "inner", "left", "right", "full", "outer", "cross", "natural",
  "on", "using", "group", "order", "limit", "offset", "fetch", "for", "having",
  "union", "intersect", "except", "window", "partition", "returning",
]);

const parseRelation = (tokens, start, end) => {
  const name = readColumnReference(tokens, start, 2);
  if (!name || name.parts.length > 2) return null;
  let index = name.nextIndex;
  let alias = name.parts[name.parts.length - 1];
  let hasAlias = false;

  if (isKeyword(tokens[index], "as")) {
    if (!isName(tokens[index + 1])) return null;
    alias = tokens[index + 1].value;
    index += 2;
    hasAlias = true;
  } else if (
    index < end
    && isName(tokens[index])
    && !reservedAliases.has(tokenName(tokens[index]))
  ) {
    alias = tokens[index].value;
    index += 1;
    hasAlias = true;
  }

  return {
    relationReference: name.raw,
    schemaName: name.parts.length === 2 ? name.parts[0] : null,
    tableName: name.parts[name.parts.length - 1],
    alias,
    hasAlias,
    nextIndex: index,
  };
};

const readJoinStart = (tokens, index, end) => {
  let cursor = index;
  if (["inner", "left", "right", "full", "cross", "natural"].some((word) => isKeyword(tokens[cursor], word))) {
    cursor += 1;
    if (isKeyword(tokens[cursor], "outer")) cursor += 1;
  }
  return cursor < end && isKeyword(tokens[cursor], "join") ? cursor : -1;
};

const parseFromClause = (tokens, start, end) => {
  const relations = [];
  const joins = [];
  let relation = parseRelation(tokens, start, end);
  if (!relation) return { supported: false, relations, joins };
  relations.push(relation);
  let cursor = relation.nextIndex;

  while (cursor < end) {
    if (tokens[cursor].value === ",") return { supported: false, relations, joins };
    const joinIndex = readJoinStart(tokens, cursor, end);
    if (joinIndex < 0) return { supported: false, relations, joins };
    const joinType = tokens.slice(cursor, joinIndex).map((token) => token.value).join(" ") || "inner";
    const nextRelation = parseRelation(tokens, joinIndex + 1, end);
    if (!nextRelation) return { supported: false, relations, joins };
    relations.push(nextRelation);
    cursor = nextRelation.nextIndex;

    if (joinType.includes("cross") || joinType.includes("natural")) continue;
    if (!isKeyword(tokens[cursor], "on")) return { supported: false, relations, joins };
    const conditionStart = cursor + 1;
    cursor = conditionStart;
    while (cursor < end && readJoinStart(tokens, cursor, end) < 0) cursor += 1;
    joins.push({ relation: nextRelation, joinType, conditionTokens: tokens.slice(conditionStart, cursor) });
  }

  return { supported: true, relations, joins };
};

const splitConjunctions = (tokens) => {
  const parts = [];
  let start = 0;
  let between = false;
  let hasOr = false;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.depth !== 0) continue;
    if (isKeyword(token, "or")) hasOr = true;
    if (isKeyword(token, "between")) between = true;
    if (isKeyword(token, "and")) {
      if (between) {
        between = false;
      } else {
        parts.push(tokens.slice(start, index));
        start = index + 1;
      }
    }
  }
  parts.push(tokens.slice(start));
  return { parts, hasOr };
};

const isSimpleLiteral = (tokens) => (
  tokens.length === 1
  && (tokens[0].type === "literal" || ["null", "true", "false"].some((value) => isKeyword(tokens[0], value)))
) || (
  tokens.length === 2
  && ["+", "-"].includes(tokens[0].value)
  && tokens[1].type === "literal"
);

const parsePredicate = (tokens) => {
  const column = readColumnReference(tokens, 0);
  if (!column) return null;
  const operatorToken = tokens[column.nextIndex];
  if (!operatorToken) return null;
  const operator = operatorToken.type === "word" ? operatorToken.value : operatorToken.value;
  const remainder = tokens.slice(column.nextIndex + 1);

  if (["=", "!=", "<>", "<", ">", "<=", ">="].includes(operator)) {
    if (!isSimpleLiteral(remainder)) return null;
    return {
      column,
      kind: ["=", "!=", "<>"].includes(operator) ? "equality" : "range",
      operation: operator,
    };
  }

  if (operator === "in") {
    if (remainder[0]?.value !== "(" || remainder[remainder.length - 1]?.value !== ")") return null;
    const values = remainder.slice(1, -1);
    if (!values.length || values.some((token) => token.value !== "," && token.type !== "literal" && !["null", "true", "false"].some((value) => isKeyword(token, value)))) return null;
    return {
      column,
      kind: "equality",
      operation: "IN",
      valueCount: values.filter((token) => token.value !== ",").length,
    };
  }

  if (operator === "between") {
    const andIndex = remainder.findIndex((token) => isKeyword(token, "and"));
    if (andIndex < 0 || !isSimpleLiteral(remainder.slice(0, andIndex)) || !isSimpleLiteral(remainder.slice(andIndex + 1))) return null;
    return { column, kind: "range", operation: "BETWEEN" };
  }

  if (operator === "is") {
    const nullTokens = remainder[0]?.value === "not" ? remainder.slice(1) : remainder;
    if (nullTokens.length !== 1 || !isKeyword(nullTokens[0], "null")) return null;
    return { column, kind: "equality", operation: remainder[0]?.value === "not" ? "IS NOT NULL" : "IS NULL" };
  }

  if (operator === "like" || operator === "ilike") {
    if (remainder.length !== 1 || remainder[0].type !== "literal") return null;
    const pattern = remainder[0].raw.slice(1, -1).replace(/''/g, "'");
    if (!pattern || pattern.startsWith("%") || pattern.startsWith("_")) return null;
    return { column, kind: "like", operation: operator.toUpperCase() };
  }

  return null;
};

const parseColumnList = (tokens, allowDirection) => {
  const items = [];
  let start = 0;
  for (let index = 0; index <= tokens.length; index += 1) {
    if (index < tokens.length && !(tokens[index].value === "," && tokens[index].depth === 0)) continue;
    const item = tokens.slice(start, index);
    start = index + 1;
    const column = readColumnReference(item, 0);
    if (!column) return null;
    let cursor = column.nextIndex;
    let direction = "ASC";
    if (allowDirection && (isKeyword(item[cursor], "asc") || isKeyword(item[cursor], "desc"))) {
      direction = item[cursor].value.toUpperCase();
      cursor += 1;
    }
    if (allowDirection && isKeyword(item[cursor], "nulls")) return null;
    if (cursor !== item.length) return null;
    items.push({ column, direction });
  }
  return items;
};

const parseIndexableQuery = (query) => {
  const tokens = tokenizeSql(query);
  const warnings = [];
  if (!isKeyword(tokens[0], "select")) {
    return { supported: false, relations: [], filters: [], joins: [], orderBy: [], groupBy: [], hasLimit: false, warnings: ["Only a single SELECT query is supported for index analysis."] };
  }
  if (isKeyword(tokens[1], "distinct") && isKeyword(tokens[2], "on")) {
    return { supported: false, relations: [], filters: [], joins: [], orderBy: [], groupBy: [], hasLimit: false, warnings: ["DISTINCT ON queries are not safely analyzed yet."] };
  }
  if (
    tokens.some((token) => token.depth === 0 && ["union", "intersect", "except", "with"].some((keyword) => isKeyword(token, keyword)))
    || tokens.some((token) => token.depth > 0 && isKeyword(token, "select"))
  ) {
    return { supported: false, relations: [], filters: [], joins: [], orderBy: [], groupBy: [], hasLimit: false, warnings: ["CTEs, subqueries, and set operations are not safely resolved yet."] };
  }

  const clauses = findTopLevelClauses(tokens);
  if (clauses.from === undefined) {
    return { supported: false, relations: [], filters: [], joins: [], orderBy: [], groupBy: [], hasLimit: false, warnings: ["A resolvable FROM clause was not found."] };
  }
  if (tokens.some((token, index) =>
    isKeyword(token, "only")
    && (isKeyword(tokens[index - 1], "from") || isKeyword(tokens[index - 1], "join"))
  )) {
    return {
      supported: false,
      relations: [],
      filters: [],
      joins: [],
      orderBy: [],
      groupBy: [],
      hasLimit: false,
      warnings: ["ONLY table scopes are not analyzed because local-only planner statistics are not resolved."],
    };
  }
  if (["having", "for", "fetch"].some((name) => clauses[name] !== undefined)) {
    warnings.push("HAVING, row-locking, and FETCH clauses are not analyzed for index candidates.");
  }

  const fromEnd = getClauseEnd(tokens, clauses, clauses.from);
  const fromResult = parseFromClause(tokens, clauses.from + 1, fromEnd);
  if (!fromResult.supported) {
    return { supported: false, relations: fromResult.relations, filters: [], joins: [], orderBy: [], groupBy: [], hasLimit: clauses.limit !== undefined, warnings: [...warnings, "The FROM/JOIN structure is ambiguous or unsupported."] };
  }

  const filters = [];
  if (clauses.where !== undefined) {
    const whereEnd = getClauseEnd(tokens, clauses, clauses.where);
    const whereTokens = tokens.slice(clauses.where + 1, whereEnd);
    const split = splitConjunctions(whereTokens);
    if (split.hasOr) {
      warnings.push("OR predicates are skipped because their selectivity and index benefit cannot be safely inferred.");
    } else {
      for (const part of split.parts) {
        const predicate = parsePredicate(part);
        if (predicate) filters.push(predicate);
        else if (part.length) warnings.push("An unsupported WHERE expression was skipped.");
      }
    }
  }

  const joins = [];
  for (const join of fromResult.joins) {
    const split = splitConjunctions(join.conditionTokens);
    if (split.hasOr) {
      warnings.push("An OR-based JOIN condition was skipped.");
      continue;
    }
    for (const part of split.parts) {
      const left = readColumnReference(part, 0);
      const equals = part[left?.nextIndex];
      const right = left ? readColumnReference(part, left.nextIndex + 1) : null;
      if (
        left && right && equals?.value === "="
        && right.nextIndex === part.length
      ) {
        joins.push({ left, right, joinType: join.joinType });
      } else if (part.length) {
        warnings.push("A non-equality JOIN condition was skipped.");
      }
    }
  }

  const orderStart = clauses["order by"];
  const orderEnd = orderStart === undefined ? undefined : getClauseEnd(tokens, clauses, orderStart);
  const orderBy = orderStart === undefined
    ? []
    : parseColumnList(tokens.slice(orderStart + 2, orderEnd), true);
  if (orderStart !== undefined && !orderBy) warnings.push("An unsupported ORDER BY expression was skipped.");

  const groupStart = clauses["group by"];
  const groupEnd = groupStart === undefined ? undefined : getClauseEnd(tokens, clauses, groupStart);
  const groupBy = groupStart === undefined
    ? []
    : parseColumnList(tokens.slice(groupStart + 2, groupEnd), false);
  if (groupStart !== undefined && !groupBy) warnings.push("An unsupported GROUP BY expression was skipped.");

  return {
    supported: true,
    relations: fromResult.relations,
    filters,
    joins,
    orderBy: orderBy || [],
    groupBy: groupBy || [],
    hasLimit: clauses.limit !== undefined,
    warnings: [...new Set(warnings)],
  };
};

module.exports = {
  quoteIdentifier,
  tokenizeSql,
  readColumnReference,
  parsePredicate,
  parseIndexableQuery,
};
