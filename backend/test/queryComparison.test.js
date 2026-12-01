const test = require("node:test");
const assert = require("node:assert/strict");
const { compareRows, normalizeValue } = require("../src/services/queryComparison");

const result = (rows, capped = false) => ({ rows, capped });

test("equivalent ordered rows preserve sequence and NULL values", () => {
  const comparison = compareRows(
    result([{ id: 1, name: null }, { id: 2, name: "Ada" }]),
    result([{ id: 1, name: null }, { id: 2, name: "Ada" }]),
    ["id", "name"],
    ["id", "name"],
    true
  );
  assert.equal(comparison.status, "Equivalent");
  assert.equal(comparison.equivalent, true);
});

test("ordered result differences are detected", () => {
  const comparison = compareRows(
    result([{ id: 1 }, { id: 2 }]),
    result([{ id: 2 }, { id: 1 }]),
    ["id"],
    ["id"],
    true
  );
  assert.equal(comparison.status, "Different Results");
});

test("unordered comparison preserves duplicate counts", () => {
  const comparison = compareRows(
    result([{ id: 1 }, { id: 1 }, { id: 2 }]),
    result([{ id: 1 }, { id: 2 }, { id: 1 }]),
    ["id"],
    ["id"],
    false
  );
  assert.equal(comparison.status, "Equivalent");

  const different = compareRows(
    result([{ id: 1 }, { id: 1 }]),
    result([{ id: 1 }, { id: 2 }]),
    ["id"],
    ["id"],
    false
  );
  assert.equal(different.status, "Different Results");
});

test("capped results are inconclusive", () => {
  const comparison = compareRows(
    result([{ id: 1 }], true),
    result([{ id: 1 }], false),
    ["id"],
    ["id"],
    false
  );
  assert.equal(comparison.status, "Inconclusive");
  assert.equal(comparison.equivalent, null);
});

test("column sets and row counts are checked", () => {
  const columns = compareRows(result([{ id: 1 }]), result([{ id: 1 }]), ["id"], ["value"], false);
  assert.equal(columns.status, "Different Results");

  const counts = compareRows(result([{ id: 1 }]), result([], false), ["id"], ["id"], false);
  assert.equal(counts.status, "Different Results");
});

test("JSON, arrays, bytes, dates, numbers, and NULL values normalize safely", () => {
  assert.deepEqual(normalizeValue(null), { kind: "null" });
  assert.deepEqual(normalizeValue([1, null]), { kind: "array", value: [{ kind: "number", value: "1" }, { kind: "null" }] });
  assert.deepEqual(normalizeValue({ a: 1 }), { kind: "object", value: '{"a":1}' });
  assert.equal(normalizeValue(Buffer.from("test")).kind, "bytes");
  assert.equal(normalizeValue(new Date("2026-01-01T00:00:00Z")).kind, "date");
});
