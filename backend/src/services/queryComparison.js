const { withSavedPostgresConnection } = require("./postgresConnection");
const {
  validateQuery,
  mapPostgresError,
  STATEMENT_TIMEOUT_MS,
} = require("./queryExecution");
const { types: postgresTypes } = require("pg");

const MAX_RESULT_ROWS = 1000;
const RAW_VALUE = Symbol("rawPostgresValue");
const comparisonTypes = {
  getTypeParser(typeId, format) {
    const parse = postgresTypes.getTypeParser(typeId, format);
    return (raw) => ({
      [RAW_VALUE]: true,
      raw,
      parsed: parse(raw),
    });
  },
};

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

const normalizeColumn = (column) => typeof column === "string"
  ? { name: column, dataTypeId: null }
  : { name: column?.name, dataTypeId: column?.dataTypeId ?? column?.dataTypeID ?? null };

const encodeComparisonValue = (value) => {
  if (value === null || value === undefined) return "N;";
  if (value?.[RAW_VALUE]) {
    if (Buffer.isBuffer(value.raw)) {
      const encoded = value.raw.toString("base64");
      return `R${encoded.length}:${encoded};`;
    }
    if (typeof value.raw === "string") return `R${value.raw.length}:${value.raw};`;
    return null;
  }
  if (typeof value === "string") return `S${value.length}:${value};`;
  if (typeof value === "number" && Number.isFinite(value)) return `D${String(value)};`;
  if (typeof value === "boolean") return value ? "B1;" : "B0;";
  if (Buffer.isBuffer(value)) {
    const encoded = value.toString("base64");
    return `Y${encoded.length}:${encoded};`;
  }
  if (Array.isArray(value)) {
    const items = value.map(encodeComparisonValue);
    return items.some((item) => item === null) ? null : `A${items.join("")};`;
  }
  return null;
};

const canonicalRow = (row) => {
  if (!Array.isArray(row)) return null;
  const values = row.map(encodeComparisonValue);
  return values.some((value) => value === null) ? null : values.join("");
};

const rowsAsArrays = (rows, columns) => {
  if (!Array.isArray(rows)) return null;
  if (rows.every(Array.isArray)) return rows;
  if (rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))) return null;
  const names = columns.map((column) => column.name);
  if (new Set(names).size !== names.length) return null;
  return rows.map((row) => names.map((name) =>
    Object.prototype.hasOwnProperty.call(row, name) ? row[name] : undefined
  ));
};

const inconclusive = (explanation) => ({
  status: "Inconclusive",
  explanation,
  equivalent: null,
});

const notEquivalent = (explanation) => ({
  status: "Not Equivalent",
  explanation,
  equivalent: false,
});

const executionFailureComparison = (original, optimized) => ({
  status: "Inconclusive",
  explanation: original.status === "error"
    ? "The original query failed during comparison; result equivalence could not be established."
    : "The optimized query failed during comparison; result equivalence could not be established.",
  equivalent: null,
  original: withoutComparisonRows(original),
  optimized: withoutComparisonRows(optimized),
});

const withoutComparisonRows = (result) => {
  const { comparisonRows: _comparisonRows, ...publicResult } = result;
  return publicResult;
};

const compareRows = (original, optimized, columnsOriginal, columnsOptimized, orderByDetected) => {
  if (original.capped || optimized.capped) {
    return inconclusive("At least one result reached the 1000-row limit, so returned result equivalence cannot be established.");
  }

  const originalColumns = columnsOriginal.map(normalizeColumn);
  const optimizedColumns = columnsOptimized.map(normalizeColumn);
  if (
    originalColumns.length !== optimizedColumns.length
    || originalColumns.some((column, index) =>
      column.name !== optimizedColumns[index].name
      || column.dataTypeId !== optimizedColumns[index].dataTypeId
    )
  ) {
    return notEquivalent("The result column names, order, or PostgreSQL data types differ.");
  }

  const originalRows = rowsAsArrays(original.comparisonRows || original.rows, originalColumns);
  const optimizedRows = rowsAsArrays(optimized.comparisonRows || optimized.rows, optimizedColumns);
  if (!Array.isArray(originalRows) || !Array.isArray(optimizedRows)) {
    return inconclusive("A result did not contain rows in a comparable format.");
  }
  if (originalRows.length !== optimizedRows.length) {
    return notEquivalent("The result row counts differ.");
  }
  if ([...originalRows, ...optimizedRows].some((row) =>
    !Array.isArray(row) || row.length !== originalColumns.length
  )) {
    return inconclusive("A result row did not match its reported column count.");
  }

  const originalKeys = originalRows.map(canonicalRow);
  const optimizedKeys = optimizedRows.map(canonicalRow);
  if (originalKeys.some((key) => key === null) || optimizedKeys.some((key) => key === null)) {
    return inconclusive("A PostgreSQL result value could not be compared without lossy conversion.");
  }

  if (orderByDetected) {
    const equivalent = originalKeys.every((row, index) => row === optimizedKeys[index]);
    return {
      status: equivalent ? "Equivalent" : "Not Equivalent",
      explanation: equivalent
        ? "Both ordered result sequences match under the comparison snapshot."
        : "The ordered result sequences differ.",
      equivalent,
    };
  }

  const counts = new Map();
  originalKeys.forEach((key) => {
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  for (const key of optimizedKeys) {
    if (!counts.has(key)) {
      return notEquivalent("The unordered result multisets differ. Duplicate rows are preserved in the comparison.");
    }
    const remaining = counts.get(key) - 1;
    if (remaining === 0) counts.delete(key);
    else counts.set(key, remaining);
  }

  const equivalent = counts.size === 0;
  return {
    status: equivalent ? "Equivalent" : "Not Equivalent",
    explanation: equivalent
      ? "Both unordered result multisets match, preserving duplicate row counts."
      : "The unordered result multisets differ.",
    equivalent,
  };
};

const executeComparisonResult = async (client, statement) => {
  const startedAt = process.hrtime.bigint();
  const result = await client.query({
    text: `SELECT * FROM (${statement}\n) AS "__sql_comparison_result" LIMIT ${MAX_RESULT_ROWS + 1}`,
    rowMode: "array",
    types: comparisonTypes,
  });
  const executionTimeMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
  const capped = result.rows.length > MAX_RESULT_ROWS;
  const columns = result.fields.map((field) => ({ name: field.name, dataTypeId: field.dataTypeID }));
  const comparisonRows = result.rows.slice(0, MAX_RESULT_ROWS);
  const rows = comparisonRows.map((row) => Object.fromEntries(
    columns.map((column, index) => {
      const value = row[index];
      return [column.name, value?.[RAW_VALUE] ? value.parsed : value];
    })
  ));

  return {
    columns,
    rows,
    comparisonRows,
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
        return executionFailureComparison(original, optimized);
      }

      const orderByDetected = /\bORDER\s+BY\b/i.test(originalStatement) || /\bORDER\s+BY\b/i.test(optimizedStatement);
      const comparison = compareRows(original, optimized, original.columns, optimized.columns, orderByDetected);

      return {
        ...comparison,
        original: withoutComparisonRows(original),
        optimized: withoutComparisonRows(optimized),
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
  executeComparisonResult,
  executionFailureComparison,
  withoutComparisonRows,
  rowsAsArrays,
  MAX_RESULT_ROWS,
};
