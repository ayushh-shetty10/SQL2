import test from "node:test";
import assert from "node:assert/strict";
import {
  assessPerformance,
  diffSqlLines,
  formatDuration,
} from "../src/components/database/sqlStudioUtils.js";

test("SQL line diff reports added and removed query sections without changing either input", () => {
  const original = "SELECT DISTINCT id\nFROM users";
  const optimized = "SELECT id\nFROM users";
  const result = diffSqlLines(original, optimized);

  assert.equal(result.changed, true);
  assert.deepEqual(result.removed, ["SELECT DISTINCT id"]);
  assert.deepEqual(result.added, ["SELECT id"]);
  assert.equal(original, "SELECT DISTINCT id\nFROM users");
  assert.equal(optimized, "SELECT id\nFROM users");
});

test("SQL line diff handles identical and empty queries", () => {
  assert.deepEqual(diffSqlLines("SELECT 1", "SELECT 1"), {
    changed: false,
    removed: [],
    added: [],
  });
  assert.deepEqual(diffSqlLines("", "SELECT 1"), {
    changed: true,
    removed: [""],
    added: ["SELECT 1"],
  });
});

test("performance status uses only equivalent result comparisons and measured timings", () => {
  const equivalent = (original, optimized) => ({
    status: "Equivalent",
    original: { executionTimeMs: original },
    optimized: { executionTimeMs: optimized },
  });

  assert.equal(assessPerformance(equivalent(100, 80)).status, "Improved");
  assert.equal(assessPerformance(equivalent(100, 120)).status, "Regressed");
  assert.equal(assessPerformance(equivalent(100, 104)).status, "No meaningful change");
  assert.equal(assessPerformance(equivalent(-1, 80)).status, "Not measured");
  assert.equal(assessPerformance({ status: "Different Results" }).status, "Inconclusive");
  assert.equal(assessPerformance(equivalent(100, null)).status, "Not measured");
  assert.equal(assessPerformance(null).status, "Not measured");
});

test("zero baselines and duration formatting avoid invented percentages", () => {
  const assessment = assessPerformance({
    status: "Equivalent",
    original: { executionTimeMs: 0 },
    optimized: { executionTimeMs: 2 },
  });
  assert.equal(assessment.status, "Inconclusive");
  assert.equal(assessment.percentageChange, null);
  assert.equal(formatDuration(1500), "1.50 s");
  assert.equal(formatDuration(Number.NaN), null);
});
