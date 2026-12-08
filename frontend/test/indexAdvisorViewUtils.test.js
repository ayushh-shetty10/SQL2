import test from "node:test";
import assert from "node:assert/strict";
import {
  getIndexAdvisorEmptyState,
  getIndexAdvisorSections,
} from "../src/components/database/indexAdvisorViewUtils.js";

test("advisor sections separate categories, remove duplicate display, and use returned counts", () => {
  const result = {
    recommendations: [
      { schema: "public", table: "orders", columns: [{ name: "user_id", order: "ASC" }] },
    ],
    potentialRecommendations: [
      { schema: "public", table: "orders", columns: [{ name: "user_id", order: "ASC" }] },
      { schema: "public", table: "products", columns: [{ name: "category", order: "ASC" }] },
    ],
    suppressedRecommendations: [
      { schema: "public", table: "users", columns: [{ name: "id", order: "ASC" }] },
    ],
    summary: { recommendationsCount: 1, potentialRecommendationsCount: 2, suppressedRecommendationsCount: 1 },
    classificationSummary: { potentialTotalCount: 2 },
  };

  const sections = getIndexAdvisorSections(result);
  assert.equal(sections.recommendations.length, 1);
  assert.equal(sections.potentialRecommendations.length, 1);
  assert.equal(sections.suppressedRecommendations.length, 1);
  assert.equal(sections.recommendedCount, 1);
  assert.equal(sections.potentialCount, 1);
  assert.equal(sections.suppressedCount, 1);
});

test("advisor empty states distinguish no patterns, covered candidates, and unsupported evidence", () => {
  const noPatternResult = {
    recommendations: [],
    potentialRecommendations: [],
    suppressedRecommendations: [],
    diagnostics: { patternsExtracted: { filters: 0, joins: 0, orderBy: 0, groupBy: 0 } },
  };
  const noPatterns = getIndexAdvisorSections(noPatternResult);
  assert.equal(
    getIndexAdvisorEmptyState(noPatternResult, noPatterns, "all").title,
    "No relevant index candidates found"
  );

  const covered = getIndexAdvisorSections({
    recommendations: [],
    potentialRecommendations: [],
    suppressedRecommendations: [{ schema: "public", table: "users", columns: [{ name: "id" }] }],
    summary: { suppressedRecommendationsCount: 1 },
  });
  assert.equal(
    getIndexAdvisorEmptyState({}, covered, "all").title,
    "Candidates already covered by existing indexes"
  );

  const unsupported = getIndexAdvisorSections({
    recommendations: [],
    potentialRecommendations: [],
    suppressedRecommendations: [],
  });
  assert.equal(
    getIndexAdvisorEmptyState({
      diagnostics: { patternsExtracted: { filters: 1 }, candidatesConsidered: 1 },
    }, unsupported, "all").title,
    "Candidates identified but not justified"
  );
  assert.equal(getIndexAdvisorEmptyState({}, unsupported, "potential").title, "No potential candidates");
});
