const test = require("node:test");
const assert = require("node:assert/strict");
const sqlOptimizationService = require("../src/services/sqlOptimizationService");
const sqlOptimizationController = require("../src/controllers/sqlOptimizationController");

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const originalOptimize = sqlOptimizationService.optimizeSqlForConnection;

test("optimization controller rejects invalid connection IDs", async () => {
  const res = createResponse();
  await sqlOptimizationController.optimize(
    { params: { id: "bad" }, body: { query: "SELECT 1" }, user: { id: "user" } },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Invalid connection ID");
});

test("optimization controller rejects missing query", async () => {
  const res = createResponse();
  await sqlOptimizationController.optimize(
    { params: { id: "507f1f77bcf86cd799439011" }, body: {}, user: { id: "user" } },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Query is required");
});

test("optimization controller forwards valid requests", async () => {
  const calls = [];
  const query = "SELECT DISTINCT id FROM users;";
  sqlOptimizationService.optimizeSqlForConnection = async (...args) => {
    calls.push(args);
    return {
      status: "success",
      optimizationStatus: "unchanged",
      originalQuery: args[2],
      optimizedQuery: args[2],
      isOptimized: false,
      appliedTransformations: [],
      skippedTransformations: [],
      remainingFindings: [],
      summary: { totalApplied: 0, totalSkipped: 0, message: "No safe SQL transformation was applied." },
    };
  };

  try {
    const res = createResponse();
    await sqlOptimizationController.optimize(
      { params: { id: "507f1f77bcf86cd799439011" }, body: { query }, user: { id: "user-1" } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "user-1");
    assert.equal(calls[0][2], query);
  } finally {
    sqlOptimizationService.optimizeSqlForConnection = originalOptimize;
  }
});

test("optimization controller safely maps ownership and validation errors", async () => {
  sqlOptimizationService.optimizeSqlForConnection = async () => {
    const error = new Error("Connection not found");
    error.statusCode = 404;
    throw error;
  };

  try {
    const res = createResponse();
    await sqlOptimizationController.optimize(
      { params: { id: "507f1f77bcf86cd799439011" }, body: { query: "SELECT 1" }, user: { id: "user-1" } },
      res
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, "Connection not found");
  } finally {
    sqlOptimizationService.optimizeSqlForConnection = originalOptimize;
  }
});
