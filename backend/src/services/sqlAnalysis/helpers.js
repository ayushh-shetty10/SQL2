const createFinding = (finding) => ({
  id: finding.id,
  ruleName: finding.ruleName,
  category: finding.category,
  severity: finding.severity,
  confidence: finding.confidence,
  title: finding.title,
  description: finding.description,
  reason: finding.reason,
  suggestion: finding.suggestion,
  expectedBenefit: finding.expectedBenefit,
  evidence: finding.evidence || {},
  actionable: finding.actionable !== false,
});

const maskComments = (sql) => {
  if (typeof sql !== "string") return "";

  let output = "";
  let index = 0;

  while (index < sql.length) {
    if (sql[index] === "-" && sql[index + 1] === "-") {
      while (index < sql.length && sql[index] !== "\n") {
        output += " ";
        index += 1;
      }
      continue;
    }

    if (sql[index] === "/" && sql[index + 1] === "*") {
      let depth = 1;
      output += "  ";
      index += 2;
      while (index < sql.length && depth > 0) {
        if (sql[index] === "/" && sql[index + 1] === "*") {
          output += "  ";
          index += 2;
          depth += 1;
        } else if (sql[index] === "*" && sql[index + 1] === "/") {
          output += "  ";
          index += 2;
          depth -= 1;
        } else {
          output += " ";
          index += 1;
        }
      }
      continue;
    }

    if (sql[index] === "'") {
      output += " ";
      index += 1;
      while (index < sql.length) {
        if (sql[index] === "'" && sql[index + 1] === "'") {
          output += "  ";
          index += 2;
        } else if (sql[index] === "'") {
          output += " ";
          index += 1;
          break;
        } else {
          output += " ";
          index += 1;
        }
      }
      continue;
    }

    if (sql[index] === "$") {
      const match = sql.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (match) {
        const delimiter = match[0];
        const end = sql.indexOf(delimiter, index + delimiter.length);
        if (end !== -1) {
          const length = end + delimiter.length - index;
          output += " ".repeat(length);
          index += length;
          continue;
        }
      }
    }

    output += sql[index];
    index += 1;
  }

  return output;
};

const stripCommentsOnly = (sql) => {
  if (typeof sql !== "string") return "";

  let output = "";
  let index = 0;

  while (index < sql.length) {
    if (sql[index] === "-" && sql[index + 1] === "-") {
      while (index < sql.length && sql[index] !== "\n") {
        output += " ";
        index += 1;
      }
      continue;
    }

    if (sql[index] === "/" && sql[index + 1] === "*") {
      let depth = 1;
      output += "  ";
      index += 2;
      while (index < sql.length && depth > 0) {
        if (sql[index] === "/" && sql[index + 1] === "*") {
          output += "  ";
          index += 2;
          depth -= 1;
        } else if (sql[index] === "*" && sql[index + 1] === "/") {
          output += "  ";
          index += 2;
          depth -= 1;
        } else {
          output += " ";
          index += 1;
        }
      }
      continue;
    }

    output += sql[index];
    index += 1;
  }

  return output;
};

const stripCommentsAndStrings = (sql) => {
  if (typeof sql !== "string") return "";

  let output = "";
  let index = 0;

  while (index < sql.length) {
    if (sql[index] === "-" && sql[index + 1] === "-") {
      while (index < sql.length && sql[index] !== "\n") {
        output += " ";
        index += 1;
      }
      continue;
    }

    if (sql[index] === "/" && sql[index + 1] === "*") {
      let depth = 1;
      output += "  ";
      index += 2;
      while (index < sql.length && depth > 0) {
        if (sql[index] === "/" && sql[index + 1] === "*") {
          output += "  ";
          index += 2;
          depth += 1;
        } else if (sql[index] === "*" && sql[index + 1] === "/") {
          output += "  ";
          index += 2;
          depth -= 1;
        } else {
          output += " ";
          index += 1;
        }
      }
      continue;
    }

    if (sql[index] === '"') {
      output += '"';
      index += 1;
      while (index < sql.length) {
        if (sql[index] === '"' && sql[index + 1] === '"') {
          output += '""';
          index += 2;
        } else if (sql[index] === '"') {
          output += '"';
          index += 1;
          break;
        } else {
          output += sql[index];
          index += 1;
        }
      }
      continue;
    }

    if (sql[index] === "'") {
      const quote = sql[index];
      output += " ";
      index += 1;
      while (index < sql.length) {
        if (sql[index] === quote && sql[index + 1] === quote) {
          output += "  ";
          index += 2;
        } else if (sql[index] === quote) {
          output += " ";
          index += 1;
          break;
        } else {
          output += " ";
          index += 1;
        }
      }
      continue;
    }

    output += sql[index];
    index += 1;
  }

  return output;
};

const getClauses = (sql) => {
  const masked = stripCommentsAndStrings(sql);
  const lower = masked.toLowerCase();
  const clauseNames = ["where", "join", "on", "having", "order by", "group by", "limit"];
  const matches = [];

  for (const clause of clauseNames) {
    const regex = new RegExp(`\\b${clause.replace(" ", "\\s+")}\\b`, "g");
    let match;
    while ((match = regex.exec(lower))) matches.push({ name: clause, index: match.index });
  }

  matches.sort((a, b) => a.index - b.index);
  return matches.map((match, index) => {
    const end = index + 1 < matches.length ? matches[index + 1].index : masked.length;
    return { name: match.name, text: masked.slice(match.index, end) };
  });
};

const deduplicateFindings = (findings) => {
  const seen = new Set();
  return findings.filter((finding) => {
    const evidenceKey = JSON.stringify(finding.evidence || {});
    const key = `${finding.id}:${evidenceKey}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return finding;
  });
};

module.exports = {
  createFinding,
  maskComments,
  stripCommentsOnly,
  stripCommentsAndStrings,
  getClauses,
  deduplicateFindings,
};
