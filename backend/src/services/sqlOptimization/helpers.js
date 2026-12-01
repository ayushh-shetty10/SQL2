const normalizeWhitespace = (sql) => sql.replace(/\s+/g, " ").trim();

const maskCommentsAndStrings = (sql) => {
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

    if (sql[index] === "'" || sql[index] === '"') {
      const quote = sql[index];
      output += " ".repeat(1);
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

    if (sql[index] === "$") {
      const match = sql.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (match) {
        const delimiter = match[0];
        const end = sql[index + 1] === "$" && delimiter === "$$"
          ? sql.indexOf("$$", index + 2)
          : sql.indexOf(delimiter, index + delimiter.length);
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

const findOuterWhere = (sql) => {
  const masked = maskCommentsAndStrings(sql);
  const whereMatch = /\bWHERE\b/i.exec(masked);
  if (!whereMatch) return null;

  const whereStart = whereMatch.index;
  const tailMarkers = ["GROUP BY", "HAVING", "ORDER BY", "LIMIT", "OFFSET", "FETCH", "FOR"];
  let whereEnd = masked.length;

  for (const marker of tailMarkers) {
    const match = new RegExp(`\\b${marker.replace(" ", "\\s+")}\\b`, "ig").exec(masked.slice(whereStart + whereMatch[0].length));
    if (match) {
      const endIndex = whereStart + whereMatch[0].length + match.index;
      if (endIndex < whereEnd) whereEnd = endIndex;
    }
  }

  return { start: whereStart, end: whereEnd, text: sql.slice(whereStart, whereEnd) };
};

const splitTopLevel = (text, separator) => {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (quote) {
      if (char === quote) {
        if (text[index + 1] === quote) {
          index += 2;
          continue;
        }
        quote = null;
      }
      index += 1;
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      index += 1;
      continue;
    }

    if (char === "(" ) {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth < 0) return null;
    } else if (depth === 0) {
      const remaining = text.slice(index);
      const match = remaining.match(separator);
      if (match && match.index === 0) {
        parts.push(text.slice(start, index));
        index += match[0].length;
        start = index;
        continue;
      }
    }

    index += 1;
  }

  if (quote || depth !== 0) return null;
  parts.push(text.slice(start));
  return parts;
};

module.exports = {
  normalizeWhitespace,
  maskCommentsAndStrings,
  findOuterWhere,
  splitTopLevel,
};
