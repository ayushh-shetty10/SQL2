const test = require("node:test");
const assert = require("node:assert/strict");
const indexAdvisorService = require("../src/services/indexAdvisorService");
const indexAdvisorController = require("../src/controllers/indexAdvisorController");

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const originalRecommend = indexAdvisorService.recommendIndexesForConnection;
const validRequest = {
  params: { id: "507f1f77bcf86cd799439011" },
  body: { query: "SELECT * FROM users" },
  user: { id: "user-1" },
};

test("index advisor controller validates connection IDs and query text", async () => {
  const invalidId = createResponse();
  await indexAdvisorController.recommend({
    ...validRequest,
    params: { id: "invalid" },
  }, invalidId);
  assert.equal(invalidId.statusCode, 400);
  assert.equal(invalidId.body.message, "Invalid connection ID");

  const missingQuery = createResponse();
  await indexAdvisorController.recommend({
    ...validRequest,
    body: {},
  }, missingQuery);
  assert.equal(missingQuery.statusCode, 400);
  assert.equal(missingQuery.body.message, "Query is required");
});

test("index advisor controller forwards authorized requests and returns recommendations", async () => {
  const calls = [];
  indexAdvisorService.recommendIndexesForConnection = async (...args) => {
    calls.push(args);
    return {
      status: "success",
      summary: { tablesAnalyzed: 1, recommendationsCount: 0 },
      recommendations: [],
      potentialRecommendations: [],
      classificationSummary: {
        recommendedCount: 0,
        potentialCount: 0,
        suppressedCount: 0,
        rejectedCount: 0,
      },
      warnings: [],
    };
  };

  try {
    const response = createResponse();
    await indexAdvisorController.recommend(validRequest, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls, [["user-1", validRequest.params.id, validRequest.body.query]]);
    assert.equal(response.body.summary.recommendationsCount, 0);
    assert.deepEqual(response.body.potentialRecommendations, []);
    assert.equal(response.body.classificationSummary.potentialCount, 0);
  } finally {
    indexAdvisorService.recommendIndexesForConnection = originalRecommend;
  }
});

test("index advisor controller maps ownership and server errors safely", async () => {
  indexAdvisorService.recommendIndexesForConnection = async () => {
    const error = new Error("Connection not found");
    error.statusCode = 404;
    throw error;
  };
  try {
    const response = createResponse();
    await indexAdvisorController.recommend(validRequest, response);
    assert.equal(response.statusCode, 404);
    assert.equal(response.body.message, "Connection not found");
  } finally {
    indexAdvisorService.recommendIndexesForConnection = originalRecommend;
  }

  indexAdvisorService.recommendIndexesForConnection = async () => {
    const error = new Error("Sensitive database detail");
    error.statusCode = 500;
    throw error;
  };
  try {
    const response = createResponse();
    await indexAdvisorController.recommend(validRequest, response);
    assert.equal(response.statusCode, 500);
    assert.equal(response.body.message, "The PostgreSQL index recommendations could not be generated");
  } finally {
    indexAdvisorService.recommendIndexesForConnection = originalRecommend;
  }
});
