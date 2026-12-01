const { getQueryPlan } = require("./queryPlan");
const { analyzeQuery } = require("./sqlAnalysis/sqlAnalyzer");

const analyzeSql = async (userId, connectionId, query, analyze = false) => {
  const plan = await getQueryPlan(userId, connectionId, query, analyze);
  const analysis = analyzeQuery(query, plan);

  return {
    status: "success",
    analyze: Boolean(analyze),
    queryType: analysis.queryType,
    analysisStatus: analysis.analysisStatus,
    summary: analysis.summary,
    findings: analysis.findings,
    planSummary: plan.summary,
    planningTimeMs: plan.planningTimeMs,
    executionTimeMs: plan.executionTimeMs,
  };
};

module.exports = { analyzeSql };
