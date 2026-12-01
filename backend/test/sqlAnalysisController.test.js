const test = require("node:test");
const assert = require("node:assert/strict");
const sqlAnalysisService = require("../src/services/sqlAnalysisService");
const sqlAnalysisController = require("../src/controllers/sqlAnalysisController");

const createResponse = () => {
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  return response;
};

const originalAnalyzeSql = sqlAnalysisService.analyzeSql;

test("analysis controller rejects invalid connection IDs", async () => {
  const res = createResponse();
  await sqlAnalysisController.analyze(
    { params: { id: "invalid" }, body: { query: "SELECT 1", analyze: false }, user: { id: "user" } },
    res
  );
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Invalid connection ID");
});

test("analysis controller rejects missing query and invalid analyze type", async () => {
  const missingRes = createResponse();
  await sqlAnalysisController.analyze(
    { params: { id: "507f1f77bcf86cd799439011" }, body: {}, user: { id: "user" } },
    missingRes
  );
  assert.equal(missingRes.statusCode, 400);
  assert.equal(missingRes.body.message, "Query is required");

  const typeRes = createResponse();
  await sqlAnalysisController.analyze(
    { params: { id: "507f1f77bcf86cd799439011" }, body: { query: "SELECT 1", analyze: "yes" }, user: { id: "user" } },
    typeRes
  );
  assert.equal(typeRes.statusCode, 400);
  assert.equal(typeRes.body.message, "Analyze must be a boolean");
});

test("analysis controller forwards valid explain and analyze requests", async () => {
  const calls = [];
  sqlAnalysisService.analyzeSql = async (...args) => {
    calls.push(args);
    return { status: "success", findings: [], summary: { totalFindings: 0 } };
  };

  try {
    const explainRes = createResponse();
    await sqlAnalysisController.analyze(
      { params: { id: "507f1f77bcf86cd799439011" }, body: { query: "SELECT 1" }, user: { id: "user-1" } },
      explainRes
    );
    assert.equal(explainRes.statusCode, 200);
    assert.equal(calls[0][3], false);

    const analyzeRes = createResponse();
    await sqlAnalysisController.analyze(
      { params: { id: "507f1f77bcf86cd799439011" }, body: { query: "SELECT 1", analyze: true }, user: { id: "user-1" } },
      analyzeRes
    );
    assert.equal(analyzeRes.statusCode, 200);
    assert.equal(calls[1][3], true);
  } finally {
    sqlAnalysisService.analyzeSql = originalAnalyzeSql;
  }
});

test("analysis controller maps ownership and PostgreSQL errors safely", async () => {
  sqlAnalysisService.analyzeSql = async () => {
    const error = new Error("Connection not found");
    error.statusCode = 404;
    throw error;
  };

  try {
    const res = createResponse();
    await sqlAnalysisController.analyze(
      { params: { id: "507f1f77bcf86cd799439011" }, body: { query: "SELECT 1", analyze: false }, user: { id: "user-1" } },
      res
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, "Connection not found");
  } finally {
    sqlAnalysisService.analyzeSql = originalAnalyzeSql;
  }
});
