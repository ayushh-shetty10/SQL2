const { analyzeSql } = require("./sqlAnalysisService");
const { optimizeSql } = require("./sqlOptimization/sqlRewriteEngine");
const { getDistinctPrimaryKeyMetadata } = require("./sqlOptimization/distinctMetadata");

const optimizeSqlForConnection = async (userId, connectionId, query) => {
  const analysis = await analyzeSql(userId, connectionId, query, false);

  const distinctMatch = /\bDISTINCT\b/i.test(query) && !/\bDISTINCT\s+ON\b/i.test(query);
  let distinctMetadata = null;

  if (distinctMatch) {
    try {
      distinctMetadata = await getDistinctPrimaryKeyMetadata(userId, connectionId, query);
    } catch (_error) {
      distinctMetadata = {
        supported: false,
        primaryKeyColumns: [],
        reason: "Primary-key metadata could not be retrieved safely.",
      };
    }
  }

  const response = optimizeSql(query, analysis.findings, distinctMetadata);

  return {
    status: "success",
    optimizationStatus: response.optimizationStatus,
    originalQuery: response.originalQuery,
    optimizedQuery: response.optimizedQuery,
    isOptimized: response.isOptimized,
    appliedTransformations: response.appliedTransformations,
    skippedTransformations: response.skippedTransformations,
    remainingFindings: response.remainingFindings,
    analysisSummary: analysis.summary,
    summary: response.summary,
  };
};

module.exports = { optimizeSqlForConnection };
