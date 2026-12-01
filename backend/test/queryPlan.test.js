const test = require("node:test");
const assert = require("node:assert/strict");
const {
  processPlanResult,
  flattenPlanNodes,
  summarizePlan,
} = require("../src/services/queryPlan");

const estimatedEntry = {
  Plan: {
    "Node Type": "Hash Join",
    "Join Type": "Inner",
    "Startup Cost": 10,
    "Total Cost": 42.5,
    "Plan Rows": 30,
    "Plan Width": 80,
    Plans: [
      {
        "Node Type": "Seq Scan",
        "Relation Name": "users",
        "Schema": "public",
        Alias: "u",
        Filter: "(u.active = true)",
        "Startup Cost": 0,
        "Total Cost": 20,
        "Plan Rows": 100,
        "Plan Width": 40,
      },
      {
        "Node Type": "Hash",
        "Total Cost": 10,
        "Plan Rows": 20,
        "Plan Width": 20,
        Plans: [{
          "Node Type": "Index Only Scan",
          "Relation Name": "accounts",
          "Schema": "public",
          Alias: "a",
          "Index Name": "accounts_pkey",
          "Index Cond": "(a.id = u.account_id)",
          "Startup Cost": 0,
          "Total Cost": 8,
          "Plan Rows": 20,
          "Plan Width": 12,
        }],
      },
    ],
  },
  "Planning Time": 0.42,
};

test("flattens nested plan nodes in parent-child order", () => {
  const nodes = flattenPlanNodes(estimatedEntry.Plan);

  assert.equal(nodes.length, 4);
  assert.equal(nodes[0].nodeType, "Hash Join");
  assert.equal(nodes[1].nodeType, "Seq Scan");
  assert.equal(nodes[1].relationName, "users");
  assert.equal(nodes[2].nodeType, "Hash");
  assert.equal(nodes[3].nodeType, "Index Only Scan");
  assert.equal(nodes[3].indexName, "accounts_pkey");
  assert.equal(nodes[3].parentNodeType, "Hash");
});

test("summarizes plan node categories without inventing actual metrics", () => {
  const nodes = flattenPlanNodes(estimatedEntry.Plan);
  const summary = summarizePlan(estimatedEntry, nodes);

  assert.equal(summary.rootNodeType, "Hash Join");
  assert.equal(summary.nodeCount, 4);
  assert.equal(summary.scanCount, 2);
  assert.equal(summary.joinCount, 1);
  assert.equal(summary.estimatedCost, 42.5);
  assert.equal(summary.estimatedRows, 30);
});

test("processes estimated JSON plan output", () => {
  const processed = processPlanResult({
    rows: [{ "QUERY PLAN": [estimatedEntry] }],
  }, false);

  assert.equal(processed.status, "success");
  assert.equal(processed.analyze, false);
  assert.equal(processed.planningTimeMs, 0.42);
  assert.equal(processed.executionTimeMs, null);
  assert.equal(processed.summary.rootNodeType, "Hash Join");
});

test("preserves actual and estimated values for ANALYZE JSON plans", () => {
  const actualEntry = {
    ...estimatedEntry,
    "Execution Time": 3.15,
    Plan: {
      ...estimatedEntry.Plan,
      "Actual Rows": 25,
      "Actual Loops": 1,
      "Actual Total Time": 2.1,
      "Actual Startup Time": 0.1,
    },
  };

  const processed = processPlanResult({
    rows: [{ "QUERY PLAN": [actualEntry] }],
  }, true);

  assert.equal(processed.analyze, true);
  assert.equal(processed.executionTimeMs, 3.15);
  assert.equal(processed.nodes[0].actualRows, 25);
  assert.equal(processed.nodes[0].actualLoops, 1);
  assert.equal(processed.nodes[0].actualTotalTime, 2.1);
});

test("rejects empty or malformed plan output", () => {
  assert.throws(
    () => processPlanResult({ rows: [] }, false),
    /empty or unexpected execution plan/
  );
  assert.throws(
    () => processPlanResult({ rows: [{ "QUERY PLAN": "not-json" }] }, false),
    /unexpected execution plan/
  );
});
