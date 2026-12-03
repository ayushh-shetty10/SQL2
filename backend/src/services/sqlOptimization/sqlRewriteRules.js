const { normalizeWhitespace, splitTopLevel } = require("./helpers");

const parseLiteral = (text) => {
  const trimmed = text.trim();

  if (/^NULL$/i.test(trimmed)) return { literal: trimmed, kind: "null" };
  if (/^'(?:''|[^'])*'$/.test(trimmed)) return { literal: trimmed, kind: "string" };
  if (/^(?:[+-]?\d+(?:\.\d+)?|[+-]?\d+\.\d+|TRUE|FALSE)$/i.test(trimmed)) {
    return { literal: trimmed, kind: "number-or-boolean" };
  }

  return null;
};

const parseEqualityPredicate = (text) => {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.includes("(") || trimmed.includes(")")) return null;

  const match = trimmed.match(/^((?:[A-Za-z_]\w*\.)*[A-Za-z_]\w*|"(?:""|[^"])+")\s*=\s*(.+)$/);
  if (!match) return null;

  const literal = parseLiteral(match[2]);
  if (!literal) return null;

  return {
    column: match[1].trim(),
    literal: literal.literal,
  };
};

const orEqualityToIn = (originalSql, findings) => {
  const hasFinding = !Array.isArray(findings) || findings.some((finding) => finding.id === "OR_FILTER_PREDICATE");
  if (!hasFinding) {
    return {
      applied: false,
      skippedReason: "No Phase 3.3A OR predicate finding was available.",
    };
  }

  const whereMatchIndex = /\bWHERE\b/i.exec(originalSql);
  if (!whereMatchIndex) {
    return { applied: false, skippedReason: "A reliable WHERE clause could not be isolated." };
  }

  const whereStart = whereMatchIndex.index + whereMatchIndex[0].length;
  let predicateText = originalSql
    .slice(whereStart)
    .replace(/\b(GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET|FETCH)\b.*$/is, "")
    .trim();
  let quote = null;
  for (let index = 0; index < predicateText.length; index += 1) {
    const char = predicateText[index];
    if (quote) {
      if (char === quote) {
        if (predicateText[index + 1] === quote) {
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if ((char === "-" && predicateText[index + 1] === "-") || (char === "/" && predicateText[index + 1] === "*")) {
      predicateText = predicateText.slice(0, index).trim();
      break;
    }
  }

  if (!predicateText) {
    return { applied: false, skippedReason: "A reliable WHERE predicate could not be isolated." };
  }

  const maskedPredicate = predicateText
    .replace(/--[^\n]*(?:\n|$)/g, " ")
    .replace(/\/\*[^]*?\*\//g, " ")
    .replace(/'[^']*(?:''[^']*)*'/g, " '' ");
  if (/\bAND\b/i.test(maskedPredicate)) {
    return { applied: false, skippedReason: "Mixed AND/OR expressions were skipped as ambiguous." };
  }

  if (/\bOR\b/i.test(maskedPredicate) === false) {
    return { applied: false, skippedReason: "No unambiguous top-level OR equality chain was found." };
  }

  const parts = splitTopLevel(predicateText, /^\bOR\b/i);
  if (!parts || parts.length < 2) {
    return { applied: false, skippedReason: "No unambiguous top-level OR equality chain was found." };
  }

  const predicates = parts.map(parseEqualityPredicate);
  if (predicates.some((predicate) => !predicate)) {
    return { applied: false, skippedReason: "The OR chain contains mixed, functional, nested, or unsupported predicates." };
  }

  const firstColumn = predicates[0].column;
  if (predicates.some((predicate) => predicate.column !== firstColumn)) {
    return { applied: false, skippedReason: "The OR chain references different column expressions." };
  }

  const literals = predicates.map((predicate) => predicate.literal);
  if (literals.some((literal) => literal.toUpperCase() === "NULL")) {
    const uniqueValues = literals.filter((literal) => literal.toUpperCase() !== "NULL");
    if (uniqueValues.length === 0) {
      return { applied: false, skippedReason: "A NULL-only OR chain is not transformed to IN because it has different three-valued semantics." };
    }
    return { applied: false, skippedReason: "Mixed NULL and non-NULL equality comparisons require separate IS NULL handling and were skipped." };
  }

  const startInSql = originalSql.indexOf(predicateText);
  if (startInSql < 0) {
    return { applied: false, skippedReason: "The predicate location could not be identified safely." };
  }

  const originalFragment = predicates.map((predicate, index) =>
    `${predicate.column} = ${predicate.literal}${index === predicates.length - 1 ? "" : " OR "}`
  ).join("");
  const optimizedFragment = `${firstColumn} IN (${literals.join(", ")})`;
  const optimizedSql = originalSql.slice(0, startInSql) + optimizedFragment + originalSql.slice(startInSql + predicateText.length);

  if (normalizeWhitespace(optimizedSql) === normalizeWhitespace(originalSql)) {
    return { applied: false, skippedReason: "The rewrite produced no change." };
  }

  return {
    applied: true,
    optimizedSql,
    transformation: {
      ruleId: "OR_EQUALITY_TO_IN",
      name: "OR to IN Conversion",
      category: "SQL_STRUCTURE",
      description: "Multiple equality predicates on the same column were consolidated.",
      reason: "The original query contains several equality comparisons against the same column.",
      benefit: "Simplifies the SQL expression. PostgreSQL may already optimize equivalent predicates internally, so a performance improvement is not guaranteed.",
      confidence: "HIGH",
      originalFragment,
      optimizedFragment,
    },
  };
};

const redundantDistinctRemoval = (originalSql, distinctMetadata) => {
  if (
    !distinctMetadata?.supported
    || !Array.isArray(distinctMetadata.primaryKeyColumns)
    || distinctMetadata.primaryKeyColumns.length === 0
  ) {
    return {
      applied: false,
      skippedReason: distinctMetadata?.reason || "Redundant DISTINCT removal requires confirmed primary-key metadata.",
    };
  }

  const cleaned = originalSql.replace(/--[^\n]*(?:\n|$)/g, " ").replace(/\/\*[^]*?\*\//g, " ").replace(/'[^']*(?:''[^']*)*'/g, " '' ");
  const selectMatch = cleaned.match(/^(\s*SELECT)(\s+)(DISTINCT)(\s+)/i);
  if (!selectMatch || /^\s*SELECT\s+DISTINCT\s+ON\b/i.test(cleaned)) {
    return { applied: false, skippedReason: "DISTINCT is not a safe removable DISTINCT or DISTINCT ON is present." };
  }

  const removalIndex = cleaned.indexOf(selectMatch[3]);
  if (removalIndex < 0) {
    return { applied: false, skippedReason: "The DISTINCT token could not be isolated safely." };
  }

  const originalFragment = originalSql.slice(removalIndex, removalIndex + selectMatch[3].length);
  const before = originalSql.slice(0, removalIndex).replace(/\s+$/, "");
  const after = originalSql.slice(removalIndex + selectMatch[3].length).replace(/^\s+/, "");
  const optimizedSql = `${before}${before.endsWith(" ") ? "" : " "}${after}`;

  return {
    applied: true,
    optimizedSql,
    transformation: {
      ruleId: "REDUNDANT_DISTINCT_REMOVAL",
      name: "Redundant DISTINCT Removal",
      category: "SQL_STRUCTURE",
      description: "DISTINCT was removed because the complete primary key is projected from one confirmed base table.",
      reason: "The projection includes every primary-key column, so duplicate rows cannot occur for a single table.",
      benefit: "May avoid unnecessary duplicate elimination work. No performance improvement is guaranteed.",
      confidence: "HIGH",
      originalFragment,
      optimizedFragment: "",
    },
  };
};

module.exports = { orEqualityToIn, redundantDistinctRemoval, parseEqualityPredicate, parseLiteral };
