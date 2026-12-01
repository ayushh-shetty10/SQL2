const { withSavedPostgresConnection } = require("./postgresConnection");

const STATEMENT_TIMEOUT_MS = 5000;
const MAX_RESULT_ROWS = 1000;
const MAX_QUERY_LENGTH = 50000;

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const maskCommentsStringsAndIdentifiers = (sql) => {
  const characters = [...sql];
  let output = "";
  let index = 0;

  const maskRange = (length) => {
    output += " ".repeat(length);
  };

  while (index < characters.length) {
    const char = characters[index];
    const next = characters[index + 1];

    if (char === "-" && next === "-") {
      while (index < characters.length && characters[index] !== "\n") {
        output += " ";
        index += 1;
      }
      continue;
    }

    if (char === "/" && next === "*") {
      let depth = 1;
      output += "  ";
      index += 2;
      while (index < characters.length && depth > 0) {
        if (characters[index] === "/" && characters[index + 1] === "*") {
          output += "  ";
          index += 2;
          depth += 1;
        } else if (characters[index] === "*" && characters[index + 1] === "/") {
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

    if (char === "'") {
      output += " ";
      index += 1;
      while (index < characters.length) {
        if (characters[index] === "'" && characters[index + 1] === "'") {
          output += "  ";
          index += 2;
        } else if (characters[index] === "'") {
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

    if (char === '"') {
      output += " ";
      index += 1;
      while (index < characters.length) {
        if (characters[index] === '"' && characters[index + 1] === '"') {
          output += "  ";
          index += 2;
        } else if (characters[index] === '"') {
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

    if (char === "$" ) {
      const dollarMatch = sql.slice(index).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (dollarMatch) {
        const delimiter = dollarMatch[0];
        const end = sql.indexOf(delimiter, index + delimiter.length);
        if (end !== -1) {
          const length = end + delimiter.length - index;
          maskRange(length);
          index += length;
          continue;
        }
      }
    }

    output += char;
    index += 1;
  }

  return output;
};

const splitOneStatement = (sql) => {
  const masked = maskCommentsStringsAndIdentifiers(sql);
  const semicolonIndexes = [];

  for (let index = 0; index < masked.length; index += 1) {
    if (masked[index] === ";") semicolonIndexes.push(index);
  }

  if (semicolonIndexes.length === 0) return sql.trim();
  if (semicolonIndexes.length > 1) {
    throw createError("Only one SQL statement may be executed at a time");
  }

  const semicolonIndex = semicolonIndexes[0];
  if (masked.slice(semicolonIndex + 1).trim() !== "") {
    throw createError("Only one SQL statement may be executed at a time");
  }

  return sql.slice(0, semicolonIndex).trim();
};

const validateQuery = (query) => {
  if (typeof query !== "string" || query.trim() === "") {
    throw createError("Query is required");
  }
  if (Buffer.byteLength(query, "utf8") > MAX_QUERY_LENGTH) {
    throw createError(`Query must not exceed ${MAX_QUERY_LENGTH} bytes`);
  }

  const statement = splitOneStatement(query);
  if (!statement) throw createError("Query is required");

  const masked = maskCommentsStringsAndIdentifiers(statement);
  const keywords = (masked.match(/[A-Za-z_][A-Za-z0-9_$]*/g) || []).map((keyword) =>
    keyword.toUpperCase()
  );

  if (keywords.length === 0) throw createError("Only SELECT statements and read-only CTEs are allowed");

  const forbidden = new Set([
    "INSERT", "UPDATE", "DELETE", "MERGE", "DROP", "ALTER", "CREATE", "TRUNCATE",
    "GRANT", "REVOKE", "CALL", "DO", "COPY", "VACUUM", "REINDEX", "CLUSTER",
    "REFRESH", "REASSIGN", "SECURITY", "LISTEN", "UNLISTEN", "NOTIFY", "DISCARD",
    "LOCK", "SET", "RESET", "SHOW", "LOAD", "EXECUTE", "PREPARE", "DEALLOCATE",
    "CHECKPOINT", "COMMENT", "ANALYZE", "INTO", "FOR"
  ]);

  const forbiddenKeyword = keywords.find((keyword) => forbidden.has(keyword));
  if (forbiddenKeyword) {
    throw createError("Only SELECT statements and read-only CTEs are allowed");
  }

  if (keywords[0] !== "SELECT" && keywords[0] !== "WITH" && keywords[0] !== "TABLE" && keywords[0] !== "VALUES") {
    throw createError("Only SELECT statements and read-only CTEs are allowed");
  }

  if (keywords[0] === "TABLE" || keywords[0] === "VALUES") {
    throw createError("Only SELECT statements and read-only CTEs are allowed");
  }

  return statement;
};

const mapPostgresError = (error) => {
  if (error.statusCode) return error;

  if (error.code === "57014") {
    const timeoutError = createError("Query exceeded the statement timeout", 504);
    return timeoutError;
  }

  if (error.code === "25P02" || error.code === "25006" || error.code === "42501") {
    return createError("The query is not allowed in a read-only transaction", 400);
  }

  if (typeof error.code === "string" && /^[0-9A-Z]{5}$/.test(error.code)) {
    return createError(error.message || "PostgreSQL could not execute the query", 400);
  }

  if (["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "EHOSTUNREACH", "ETIMEDOUT"].includes(error.code)) {
    return createError("Could not reach the PostgreSQL database", 502);
  }

  if (typeof error.code === "string" && error.code.startsWith("08")) {
    return createError("Could not connect to the PostgreSQL database", 502);
  }

  return createError("The PostgreSQL request could not be completed", 500);
};

const executeQuery = (userId, connectionId, query) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    const statement = validateQuery(query);
    const client = await pool.connect();

    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL default_transaction_read_only = on");
      await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}'`);
      await client.query("SET LOCAL lock_timeout = '5000'");

      const wrappedQuery = `SELECT * FROM (${statement}\n) AS "__sql_performance_result" LIMIT ${MAX_RESULT_ROWS + 1}`;
      const startedAt = process.hrtime.bigint();
      const result = await client.query(wrappedQuery);
      const executionDurationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const capped = result.rows.length > MAX_RESULT_ROWS;
      const rows = result.rows.slice(0, MAX_RESULT_ROWS);

      await client.query("COMMIT");

      return {
        columns: result.fields.map((field) => ({
          name: field.name,
          dataTypeId: field.dataTypeID,
        })),
        rows,
        rowCount: rows.length,
        executionTimeMs: Math.round(executionDurationMs * 100) / 100,
        status: "success",
        message: capped
          ? `Result capped at ${MAX_RESULT_ROWS} rows`
          : undefined,
        isCapped: capped,
        columnCount: result.fields.length,
      };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (_rollbackError) {
        // The original execution error is returned without exposing cleanup details.
      }
      throw mapPostgresError(error);
    } finally {
      client.release();
    }
  });

module.exports = {
  executeQuery,
  validateQuery,
  MAX_RESULT_ROWS,
  STATEMENT_TIMEOUT_MS,
  mapPostgresError,
};
