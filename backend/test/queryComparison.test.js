const test = require("node:test");
const assert = require("node:assert/strict");
const {
  compareRows,
  executeComparisonResult,
  executionFailureComparison,
  normalizeValue,
} = require("../src/services/queryComparison");

const intColumn = { name: "value", dataTypeId: 23 };
const result = (rows, capped = false, columns = [intColumn]) => ({ rows, capped, columns });
const compare = (original, optimized, orderByDetected = false) =>
  compareRows(original, optimized, original.columns, optimized.columns, orderByDetected);

test("identical results and OR-to-IN results compare as equivalent", () => {
  const identical = compare(result([[1]]), result([[1]]));
  assert.equal(identical.status, "Equivalent");
  assert.equal(compare(
    result([{ value: 1 }], false, ["value"]),
    result([{ value: 1 }], false, ["value"])
  ).status, "Equivalent");

  const original = result([[1, "A", "Bengaluru"], [2, "B", "Mysuru"]], false, [
    { name: "id", dataTypeId: 23 },
    { name: "username", dataTypeId: 25 },
    { name: "city", dataTypeId: 25 },
  ]);
  const rewritten = result([[1, "A", "Bengaluru"], [2, "B", "Mysuru"]], false, original.columns);
  assert.equal(compare(original, rewritten).status, "Equivalent");

  const distinctPrimaryKey = result([[1], [2]]);
  assert.equal(compare(distinctPrimaryKey, result([[1], [2]])).status, "Equivalent");
  assert.equal(compare(result([]), result([])).status, "Equivalent");
});

test("different values, row counts, and NULL values are never equivalent", () => {
  assert.equal(compare(result([[1]]), result([[2]])).status, "Not Equivalent");
  assert.equal(compare(result([[1]]), result([[1], [1]])).status, "Not Equivalent");
  assert.equal(compare(result([[null]]), result([[0]])).status, "Not Equivalent");
});

test("ordered results compare sequences and unordered results preserve duplicates", () => {
  const first = result([[1], [2]]);
  const reversed = result([[2], [1]]);
  assert.equal(compare(first, reversed, true).status, "Not Equivalent");

  const multisetA = result([[1], [1], [2]]);
  const multisetB = result([[2], [1], [1]]);
  assert.equal(compare(multisetA, multisetB).status, "Equivalent");
  assert.equal(compare(result([[1], [1]]), result([[1], [2]])).status, "Not Equivalent");
});

test("duplicate column names and PostgreSQL output types are compared without collapsing values", () => {
  const duplicateColumns = [
    { name: "value", dataTypeId: 23 },
    { name: "value", dataTypeId: 23 },
  ];
  assert.equal(
    compare(
      result([[1, 2]], false, duplicateColumns),
      result([[3, 2]], false, duplicateColumns)
    ).status,
    "Not Equivalent"
  );
  assert.equal(
    compare(
      result([["1"]], false, [{ name: "value", dataTypeId: 23 }]),
      result([["1"]], false, [{ name: "value", dataTypeId: 20 }])
    ).status,
    "Not Equivalent"
  );
});

test("raw PostgreSQL values preserve timestamp precision lost by JavaScript Date parsing", async () => {
  const makeTimestampResult = async (value) => executeComparisonResult({
    async query(config) {
      assert.equal(config.rowMode, "array");
      const parse = config.types.getTypeParser(1114, "text");
      return {
        fields: [{ name: "value", dataTypeID: 1114 }],
        rows: [[parse(value)]],
      };
    },
  }, "SELECT timestamp '2026-01-01 00:00:00'");

  const first = await makeTimestampResult("2026-01-01 00:00:00.000001");
  const sameMillisecond = await makeTimestampResult("2026-01-01 00:00:00.000002");
  assert.equal(first.rows[0].value.getTime(), sameMillisecond.rows[0].value.getTime());
  assert.equal(compare(first, sameMillisecond, true).status, "Not Equivalent");
  assert.equal(compare(first, await makeTimestampResult("2026-01-01 00:00:00.000001"), true).status, "Equivalent");
});

test("capped and malformed results are inconclusive", () => {
  assert.equal(compare(result([[1]], true), result([[1]])).status, "Inconclusive");
  assert.equal(compare(result([[{ value: 1 }]]), result([[{ value: 1 }]])).status, "Inconclusive");
  assert.equal(
    compare(
      result([[1]], false, [{ name: "a", dataTypeId: 23 }, { name: "b", dataTypeId: 23 }]),
      result([[1]], false, [{ name: "a", dataTypeId: 23 }, { name: "b", dataTypeId: 23 }])
    ).status,
    "Inconclusive"
  );
});

test("execution failures are inconclusive and never claim equivalence", () => {
  const failed = executionFailureComparison(
    { status: "success" },
    { status: "error", error: "Query failed" }
  );
  assert.equal(failed.status, "Inconclusive");
  assert.equal(failed.equivalent, null);
});

test("column names and row counts are checked", () => {
  assert.equal(
    compare(
      result([[1]], false, [{ name: "value", dataTypeId: 23 }]),
      result([[1]], false, [{ name: "other", dataTypeId: 23 }])
    ).status,
    "Not Equivalent"
  );
});

test("normalization helper handles common PostgreSQL values", () => {
  assert.deepEqual(normalizeValue(null), { kind: "null" });
  assert.deepEqual(normalizeValue([1, null]), { kind: "array", value: [{ kind: "number", value: "1" }, { kind: "null" }] });
  assert.deepEqual(normalizeValue({ a: 1 }), { kind: "object", value: '{"a":1}' });
  assert.equal(normalizeValue(Buffer.from("test")).kind, "bytes");
  assert.equal(normalizeValue(new Date("2026-01-01T00:00:00Z")).kind, "date");
});
