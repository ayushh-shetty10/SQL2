const { stripCommentsAndStrings, deduplicateFindings } = require("./helpers");
const sqlRules = require("./sqlAnalysisRules");
const planRules = require("./planAnalysisRules");

const analyzeSqlStructure = (query, plan) => {
  if (typeof query !== "string" || query.trim() === "") return [];

  return [
    sqlRules.detectSelectStar(query),
    sqlRules.detectFilteredExpressions(query),
    sqlRules.detectLeadingWildcard(query),
    sqlRules.detectOrPredicate(query),
    sqlRules.detectDistinct(query, plan),
    sqlRules.detectOrderLimit(query),
    sqlRules.detectCorrelatedSubquery(query),
  ].filter(Boolean);
};

const analyzeExecutionPlan = (plan) => {
  const nodes = Array.isArray(plan?.nodes) ? plan.nodes : [];
  if (nodes.length === 0) return [];

  return [
    ...planRules.detectLargeSequentialScans(nodes),
    ...planRules.detectLargeSorts(nodes),
    ...planRules.detectInefficientJoins(nodes),
    ...planRules.detectRowEstimateDiscrepancies(nodes),
    ...planRules.detectRepeatedExecution(nodes),
    ...planRules.detectLargeIntermediateProcessing(nodes),
  ].filter(Boolean);
};

const analyzeQuery = (query, plan) => {
  if (typeof query !== "string" || query.trim() === "") {
    throw new Error("SQL query is required");
  }

  const clean = stripCommentsAndStrings(query);
  const queryType = /^\s*WITH\b/i.test(clean)
    ? "WITH"
    : /^\s*SELECT\b/i.test(clean)
      ? "SELECT"
      : "UNKNOWN";

  const sqlFindings = analyzeSqlStructure(query, plan);
  const planFindings = analyzeExecutionPlan(plan);
  const findings = deduplicateFindings([...sqlFindings, ...planFindings]);

  const highPriority = findings.filter((finding) => finding.severity === "HIGH").length;
  const mediumPriority = findings.filter((finding) => finding.severity === "MEDIUM").length;
  const lowPriority = findings.filter((finding) => finding.severity === "LOW").length;

  let overallAssessment = "No clear optimization opportunities identified";
  if (highPriority > 0) {
    overallAssessment = "High-priority optimization opportunities identified";
  } else if (mediumPriority > 0) {
    overallAssessment = "Potential optimization opportunities identified";
  } else if (lowPriority > 0) {
    overallAssessment = "Low-priority optimization opportunities identified";
  }

  return {
    queryType,
    analysisStatus: "completed",
    summary: {
      totalFindings: findings.length,
      highPriority,
      mediumPriority,
      lowPriority,
      overallAssessment,
    },
    findings,
  };
};

module.exports = {
  analyzeQuery,
  analyzeSqlStructure,
  analyzeExecutionPlan,
};
