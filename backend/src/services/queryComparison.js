const { withSavedPostgresConnection } = require("./postgresConnection");
const {
  validateQuery,
  mapPostgresError,
  STATEMENT_TIMEOUT_MS,
} = require("./queryExecution");

const MAX_RESULT_ROWS = 1000;

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const normalizeValue = (value) => {
  if (value === null || value === undefined) return { kind: "null" };

  if (typeof value === "object") {
    if (value instanceof Date) return { kind: "date", value: value.toISOString() };
    if (Buffer.isBuffer(value)) return { kind: "bytes", value: value.toString("base64") };
    if (Array.isArray(value)) return { kind: "array", value: value.map(normalizeValue) };
    return { kind: "object", value: JSON.stringify(value) };
  }

  if (typeof value === "number") return { kind: "number", value: String(value) };
  if (typeof value === "boolean") return { kind: "boolean", value: value ? "true" : "false" };
  return { kind: "string", value: String(value) };
};

const normalizeRow = (row, columns) => {
  const normalized = {};
  for (const column of columns) {
    normalized[column] = normalizeValue(row[column]);
  }
  return normalized;
};

const canonicalRow = (row) => JSON.stringify(row);

const compareRows = (original, optimized, columnsOriginal, columnsOptimized, orderByDetected) => {
  if (original.capped || optimized.capped) {
    return {
      status: "Inconclusive",
      explanation: "At least one result reached the 1000-row limit, so returned result equivalence cannot be established.",
      equivalent: null,
    };
  }

  if (columnsOriginal.join("\u0000") !== columnsOptimized.join("\u0000") ||
      original.rows.length !== optimized.rows.length) {
    return {
      status: "Different Results",
      explanation: "The result column sets or row counts differ.",
      equivalent: false,
    };
  }

  if (orderByDetected) {
    const originalSequence = original.rows.map((row) => canonicalRow(normalizeRow(row, columnsOriginal)));
    const optimizedSequence = optimized.rows.map((row) => canonicalRow(normalizeRow(row, columnsOptimized)));
    const equivalent = originalSequence.every((row, index) => row === optimizedSequence[index]);
    return {
      status: equivalent ? "Equivalent" : "Different Results",
      explanation: equivalent
        ? "Both ordered result sequences match under the comparison snapshot."
        : "The ordered result sequences differ.",
      equivalent,
    };
  }

  const counts = new Map();
  original.rows.forEach((row) => {
    const key = canonicalRow(normalizeRow(row, columnsOriginal));
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  for (const row of optimized.rows) {
    const key = canonicalRow(normalizeRow(row, columnsOptimized));
    if (!counts.has(key)) {
      return {
        status: "Different Results",
        explanation: "The unordered result sets differ. Duplicate rows are preserved in the comparison.",
        equivalent: false,
      };
    }
    const remaining = counts.get(key) - 1;
    if (remaining === 0) counts.delete(key);
    else counts.set(key, remaining);
  }

  const equivalent = counts.size === 0;
  return {
    status: equivalent ? "Equivalent" : "Different Results",
    explanation: equivalent
      ? "Both unordered result multisets match, preserving duplicate row counts."
      : "The unordered result multisets differ.",
    equivalent,
  };
};

const executeComparisonResult = async (client, statement) => {
  const startedAt = process.hrtime.bigint();
  const result = await client.query(`SELECT * FROM (${statement}\n) AS "__sql_comparison_result" LIMIT ${MAX_RESULT_ROWS + 1}`);
  const executionTimeMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
  const capped = result.rows.length > MAX_RESULT_ROWS;

  return {
    columns: result.fields.map((field) => ({ name: field.name, dataTypeId: field.dataTypeID })),
    rows: result.rows.slice(0, MAX_RESULT_ROWS),
    rowCount: Math.min(result.rows.length, MAX_RESULT_ROWS),
    executionTimeMs: Math.round(executionTimeMs * 100) / 100,
    status: "success",
    capped,
  };
};

const compareQueries = (userId, connectionId, originalQuery, optimizedQuery) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    const originalStatement = validateQuery(originalQuery);
    const optimizedStatement = validateQuery(optimizedQuery);
    const client = await pool.connect();

    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await client.query("SET LOCAL default_transaction_read_only = on");
      await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}'`);
      await client.query("SET LOCAL lock_timeout = '5000'");

      let original;
      let optimized;
      try {
        original = await executeComparisonResult(client, originalStatement);
      } catch (error) {
        original = {
          status: "error",
          error: mapPostgresError(error).message,
          columns: [],
          rows: [],
          rowCount: 0,
          executionTimeMs: null,
          capped: false,
        };
      }

      if (original.status === "success") {
        try {
          optimized = await executeComparisonResult(client, optimizedStatement);
        } catch (error) {
          optimized = {
            status: "error",
            error: mapPostgresError(error).message,
            columns: [],
            rows: [],
            rowCount: 0,
            executionTimeMs: null,
            capped: false,
          };
        }
      } else {
        optimized = {
          status: "not_executed",
          columns: [],
          rows: [],
          rowCount: 0,
          executionTimeMs: null,
          capped: false,
        };
      }

      await client.query("COMMIT");

      if (original.status === "error" || optimized.status === "error" || optimized.status === "not_executed") {
        return {
          status: "Execution Failed",
          explanation: original.status === "error"
            ? "The original query failed during comparison."
            : "The optimized query failed during comparison.",
          equivalent: null,
          original,
          optimized,
        };
      }

      const originalColumns = original.columns.map((column) => column.name);
      const optimizedColumns = optimized.columns.map((column) => column.name);
      const orderByDetected = /\bORDER\s+BY\b/i.test(originalStatement) || /\bORDER\s+BY\b/i.test(optimizedStatement);
      const comparison = compareRows(original, optimized, originalColumns, optimizedColumns, orderByDetected);

      return {
        ...comparison,
        original,
        optimized,
      };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (_rollbackError) {
        // Preserve the original comparison error.
      }
      throw mapPostgresError(error);
    } finally {
      client.release();
    }
  });

module.exports = {
  compareQueries,
  compareRows,
  normalizeValue,
  MAX_RESULT_ROWS,
};
