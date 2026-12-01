const test = require("node:test");
const assert = require("node:assert/strict");
const { analyzeQuery } = require("../src/services/sqlAnalysis/sqlAnalyzer");
const {
  detectSelectStar,
  detectFilteredExpressions,
  detectLeadingWildcard,
  detectOrPredicate,
  detectDistinct,
  detectOrderLimit,
  detectCorrelatedSubquery,
} = require("../src/services/sqlAnalysis/sqlAnalysisRules");
const planRules = require("../src/services/sqlAnalysis/planAnalysisRules");

const estimatedPlan = (nodes) => ({
  analyze: false,
  nodes,
  summary: { nodeCount: nodes.length },
});

test("SELECT * is detected while COUNT(*) is ignored", () => {
  assert.equal(detectSelectStar("SELECT * FROM users")?.id, "SELECT_STAR");
  assert.equal(detectSelectStar("SELECT u.* FROM users u")?.id, "SELECT_STAR");
  assert.equal(detectSelectStar("SELECT COUNT(*) FROM users"), null);
});

test("function expressions and leading wildcards are detected", () => {
  assert.equal(detectFilteredExpressions("SELECT * FROM users WHERE LOWER(email) = 'test@example.com'")?.id, "FILTER_COLUMN_FUNCTION");
  assert.equal(detectLeadingWildcard("SELECT * FROM users WHERE name LIKE '%john%'")?.id, "LEADING_WILDCARD_LIKE");
  assert.equal(detectLeadingWildcard("SELECT * FROM users WHERE name LIKE 'john%'"), null);
});

test("OR, DISTINCT, ORDER BY LIMIT, and correlated EXISTS are detected", () => {
  assert.equal(detectOrPredicate("SELECT * FROM users WHERE email = 'a' OR phone = '123'")?.id, "OR_FILTER_PREDICATE");
  assert.equal(detectDistinct("SELECT DISTINCT status FROM users", estimatedPlan([]))?.id, "DISTINCT_USAGE");
  assert.equal(detectOrderLimit("SELECT * FROM users WHERE active = true ORDER BY created_at DESC LIMIT 20")?.id, "ORDER_BY_LIMIT");
  assert.equal(detectCorrelatedSubquery("SELECT * FROM orders o WHERE EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id)")?.id, "CORRELATED_SUBQUERY");
});

test("keywords inside comments and literals are ignored", () => {
  assert.equal(detectSelectStar("SELECT 'SELECT *' AS text /* FROM users */") , null);
  assert.equal(detectOrPredicate("SELECT 'OR' AS text FROM users -- OR email = 'x'"), null);
  assert.equal(detectDistinct("SELECT status FROM users -- DISTINCT status"), null);
});

test("quoted identifiers and nested CTE syntax remain conservative", () => {
  assert.equal(detectSelectStar('SELECT "user".* FROM "users" AS "user"')?.id, "SELECT_STAR");

  const cte = "WITH recent AS (SELECT id FROM orders WHERE created_at > now()) SELECT * FROM recent";
  assert.equal(detectSelectStar(cte)?.id, "SELECT_STAR");
  assert.equal(detectCorrelatedSubquery(cte), null);
});

test("large sequential scan produces a finding, small scan does not", () => {
  const large = planRules.detectLargeSequentialScans([{ nodeType: "Seq Scan", relationName: "orders", planRows: 100000, rowsRemovedByFilter: 95000, actualRows: 5000, actualLoops: 1, filter: "(status = 'pending')" }]);
  assert.equal(large[0]?.id, "SEQ_SCAN_LARGE_TABLE");

  const small = planRules.detectLargeSequentialScans([{ nodeType: "Seq Scan", relationName: "settings", planRows: 20, actualRows: 5, actualLoops: 1, rowsRemovedByFilter: 0 }]);
  assert.equal(small.length, 0);
});

test("disk spill sort is detected and sort without spill remains neutral", () => {
  const disk = planRules.detectLargeSorts([{ nodeType: "Sort", planRows: 100000, sortKey: ["created_at"], sortMethod: "external merge", sortSpaceType: "Disk", sortSpaceUsed: 64000 }]);
  assert.equal(disk[0]?.id, "SORT_DISK_SPILL");
  assert.equal(disk[0]?.severity, "HIGH");

  const memory = planRules.detectLargeSorts([{ nodeType: "Sort", planRows: 100, sortSpaceType: "Memory", sortSpaceUsed: 32 }]);
  assert.equal(memory.length, 0);
});

test("Nested Loop findings require substantial or repeated evidence", () => {
  const large = planRules.detectInefficientJoins([{ nodeType: "Nested Loop", planRows: 20000, actualRows: 5000, actualLoops: 1 }]);
  assert.equal(large[0]?.id, "NESTED_LOOP_LARGE_WORK");

  const small = planRules.detectInefficientJoins([{ nodeType: "Nested Loop", planRows: 20, actualRows: 5, actualLoops: 1 }]);
  assert.equal(small.length, 0);

  const repeated = planRules.detectInefficientJoins([{ nodeType: "Nested Loop", planRows: 1000, actualRows: 1000, actualLoops: 20 }]);
  assert.equal(repeated.length, 1);
});

test("row estimate discrepancies require actual metrics", () => {
  const discrepancy = planRules.detectRowEstimateDiscrepancies([{ nodeType: "Seq Scan", relationName: "orders", planRows: 10, actualRows: 1000, actualLoops: 1 }]);
  assert.equal(discrepancy[0]?.id, "ROW_ESTIMATE_DISCREPANCY");

  const missing = planRules.detectRowEstimateDiscrepancies([{ nodeType: "Seq Scan", relationName: "orders", planRows: 10 }]);
  assert.equal(missing.length, 0);
});

test("repeated execution and intermediate row processing use actual evidence", () => {
  const repeated = planRules.detectRepeatedExecution([{ nodeType: "Index Scan", actualLoops: 100, actualTotalTime: 2, actualRows: 20 }]);
  assert.equal(repeated[0]?.id, "EXPENSIVE_REPEATED_EXECUTION");

  const intermediate = planRules.detectLargeIntermediateProcessing([{ nodeType: "Bitmap Heap Scan", planRows: 100000, actualRows: 50000, actualLoops: 1, rowsRemovedByFilter: 30000 }]);
  assert.equal(intermediate[0]?.id, "LARGE_INTERMEDIATE_ROW_PROCESSING");
});

test("engine combines, deduplicates, and summarizes findings deterministically", () => {
  const plan = estimatedPlan([{ nodeType: "Seq Scan", relationName: "orders", planRows: 100000, rowsRemovedByFilter: 95000, actualRows: 5000, actualLoops: 1 }]);
  const first = analyzeQuery("SELECT * FROM orders WHERE status = 'pending' ORDER BY created_at LIMIT 20", plan);
  const second = analyzeQuery("SELECT * FROM orders WHERE status = 'pending' ORDER BY created_at LIMIT 20", plan);

  assert.deepEqual(first, second);
  assert.equal(new Set(first.findings.map((finding) => `${finding.id}:${JSON.stringify(finding.evidence)}`)).size, first.findings.length);
  assert.equal(first.summary.totalFindings, first.findings.length);
  assert.equal(first.summary.highPriority + first.summary.mediumPriority + first.summary.lowPriority, first.findings.length);
});

test("empty findings produce a neutral assessment and missing plan evidence stays neutral", () => {
  const simple = analyzeQuery("SELECT 1 AS value", estimatedPlan([]));
  assert.equal(simple.findings.length, 0);
  assert.equal(simple.summary.overallAssessment, "No clear optimization opportunities identified");

  const missing = analyzeQuery("SELECT * FROM missing_table", { nodes: [] });
  assert.equal(missing.summary.overallAssessment === "Low-priority optimization opportunities identified" || missing.summary.overallAssessment === "Insufficient execution-plan evidence for optimization analysis", true);
});

test("malformed engine input is handled safely", () => {
  assert.throws(() => analyzeQuery("", estimatedPlan([])), /SQL query is required/);
  assert.doesNotThrow(() => analyzeQuery("SELECT 1", null));
});
