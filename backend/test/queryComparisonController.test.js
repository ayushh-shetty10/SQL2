const test = require("node:test");
const assert = require("node:assert/strict");
const queryComparisonController = require("../src/controllers/queryComparisonController");
const queryComparisonService = require("../src/services/queryComparison");

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const originalCompareQueries = queryComparisonService.compareQueries;

test("comparison controller rejects invalid connection IDs", async () => {
  const res = createResponse();
  await queryComparisonController.compare(
    { params: { id: "invalid" }, body: { originalQuery: "SELECT 1", optimizedQuery: "SELECT 1" }, user: { id: "user" } },
    res
  );
  assert.equal(res.statusCode, 400);
});

test("comparison controller requires both queries", async () => {
  const originalRes = createResponse();
  await queryComparisonController.compare(
    { params: { id: "507f1f77bcf86cd799439011" }, body: { optimizedQuery: "SELECT 1" }, user: { id: "user" } },
    originalRes
  );
  assert.equal(originalRes.statusCode, 400);
  assert.equal(originalRes.body.message, "Original query is required");

  const optimizedRes = createResponse();
  await queryComparisonController.compare(
    { params: { id: "507f1f77bcf86cd799439011" }, body: { originalQuery: "SELECT 1" }, user: { id: "user" } },
    optimizedRes
  );
  assert.equal(optimizedRes.statusCode, 400);
  assert.equal(optimizedRes.body.message, "Optimized query is required");
});

test("comparison controller forwards valid comparison requests", async () => {
  let calls = 0;
  queryComparisonService.compareQueries = async (...args) => {
    calls += 1;
    return { status: "Equivalent", explanation: "test", equivalent: true, original: {}, optimized: {} };
  };

  try {
    const res = createResponse();
    await queryComparisonController.compare(
      { params: { id: "507f1f77bcf86cd799439011" }, body: { originalQuery: "SELECT 1", optimizedQuery: "SELECT 1" }, user: { id: "user-1" } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(calls, 1);
  } finally {
    queryComparisonService.compareQueries = originalCompareQueries;
  }
});

test("comparison controller maps ownership and database errors safely", async () => {
  queryComparisonService.compareQueries = async () => {
    const error = new Error("Connection not found");
    error.statusCode = 404;
    throw error;
  };

  try {
    const res = createResponse();
    await queryComparisonController.compare(
      { params: { id: "507f1f77bcf86cd799439011" }, body: { originalQuery: "SELECT 1", optimizedQuery: "SELECT 1" }, user: { id: "user-1" } },
      res
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, "Connection not found");
  } finally {
    queryComparisonService.compareQueries = originalCompareQueries;
  }
});
