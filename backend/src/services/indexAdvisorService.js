const { withSavedPostgresConnection } = require("./postgresConnection");
const { validateQuery } = require("./queryExecution");
const { getQueryPlan } = require("./queryPlan");
const { parseIndexableQuery } = require("./indexAdvisorHelpers");
const { getIndexAdvisorMetadata } = require("./indexAdvisorMetadata");
const { createIndexRecommendations } = require("./indexAdvisorRules");

const PLAN_UNAVAILABLE_CODES = new Set(["0A000", "25006", "42501", "57014"]);
const CONNECTION_FAILURE_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH"]);

const recommendIndexesForConnection = async (userId, connectionId, query) => {
  const statement = validateQuery(query);
  const parsedQuery = parseIndexableQuery(statement);
  const warnings = [...parsedQuery.warnings];
  let plan = null;
  let metadataByReference = new Map();
  let metadataUnavailable = false;

  try {
    plan = await getQueryPlan(userId, connectionId, statement, false);
  } catch (error) {
    const malformedPlan = error.message === "PostgreSQL returned an empty or unexpected execution plan";
    const fatalPlanError = error.statusCode === 404
      || CONNECTION_FAILURE_CODES.has(error.postgresCode)
      || error.postgresCode?.startsWith("08")
      || (error.statusCode === 400 && !PLAN_UNAVAILABLE_CODES.has(error.postgresCode))
      || (error.statusCode >= 500 && !PLAN_UNAVAILABLE_CODES.has(error.postgresCode));
    if (fatalPlanError && !malformedPlan) throw error;
    warnings.push("The execution plan could not be retrieved; recommendations will use reduced evidence.");
  }

  if (parsedQuery.supported && parsedQuery.relations.length) {
    metadataByReference = await withSavedPostgresConnection(userId, connectionId, async (pool) => {
      try {
        return await getIndexAdvisorMetadata(pool, parsedQuery.relations);
      } catch (_error) {
        metadataUnavailable = true;
        return new Map();
      }
    });
  }

  if (metadataUnavailable) {
    warnings.push("PostgreSQL table, column, or index metadata could not be retrieved; affected recommendations were skipped.");
  }

  const result = createIndexRecommendations(parsedQuery, metadataByReference, plan);
  for (const warning of result.warnings) warnings.push(warning);
  for (const relation of parsedQuery.relations) {
    const table = metadataByReference.get(relation.relationReference);
    const filterColumnNames = parsedQuery.filters
      .map((filter) => filter.column.parts[filter.column.parts.length - 1]);
    if (table && table.columns.some((column) =>
      filterColumnNames.includes(column.name)
      && (column.nDistinct === null || column.nullFraction === null)
    )) {
      warnings.push(`Planner statistics for one or more filter columns in ${table.schema_name}.${table.table_name} are unavailable through pg_stats; ANALYZE may not have collected them, or the database role may not be able to view them. Selectivity confidence is reduced.`);
    }
  }

  const uniqueTables = new Map();
  for (const table of metadataByReference.values()) {
    if (table?.relationOid) uniqueTables.set(table.relationOid, table);
  }
  const plannerColumns = [...uniqueTables.values()].flatMap((table) => table.columns || []);
  const columnsWithStatistics = plannerColumns.filter((column) =>
    column.nDistinct !== null
    && column.nDistinct !== undefined
    && column.nullFraction !== null
    && column.nullFraction !== undefined
  ).length;
  const plannerStatisticsAvailability = !plannerColumns.length || !columnsWithStatistics
    ? "unavailable"
    : columnsWithStatistics === plannerColumns.length
      ? "available"
      : "partial";
  const missingPlannerStatisticsColumns = [...uniqueTables.values()].flatMap((table) =>
    (table.columns || [])
      .filter((column) => column.nDistinct === null || column.nDistinct === undefined
        || column.nullFraction === null || column.nullFraction === undefined)
      .map((column) => `${table.schema_name}.${table.table_name}.${column.name}`)
  );
  const plannerStatisticsQueryStatus = metadataUnavailable
    ? "unavailable"
    : uniqueTables.size === 0
      ? "not_applicable"
      : (metadataByReference.columnStatisticsWarnings || []).length
        ? "error"
        : "success";
  const tablesIdentified = [...uniqueTables.values()]
    .map((table) => `${table.schema_name}.${table.table_name}`);
  const unresolvedTableCount = parsedQuery.relations.filter((relation) =>
    !metadataByReference.has(relation.relationReference)
  ).length;

  return {
    status: "success",
    queryAnalysis: {
      supported: parsedQuery.supported,
      tablesAnalyzed: result.summary.tablesAnalyzed,
      patternsExtracted: result.diagnostics.patternsExtracted,
      executionPlanAvailable: Boolean(plan),
      executionPlanSummary: plan?.summary || null,
    },
    summary: result.summary,
    diagnostics: {
      ...result.diagnostics,
      tablesIdentified: tablesIdentified.slice(0, 20),
      tablesIdentifiedTruncated: tablesIdentified.length > 20,
      unresolvedTableCount,
      metadataStatus: metadataUnavailable
        ? "unavailable"
        : unresolvedTableCount
          ? "partial"
          : parsedQuery.supported
            ? "available"
            : "not_applicable",
      executionPlanAvailable: Boolean(plan),
      plannerStatisticsAvailability,
      plannerStatistics: {
        availability: plannerStatisticsAvailability,
        queryStatus: plannerStatisticsQueryStatus,
        columnsWithStatistics,
        columnsConsidered: plannerColumns.length,
        missingColumns: missingPlannerStatisticsColumns.slice(0, 50),
        missingColumnsTruncated: missingPlannerStatisticsColumns.length > 50,
      },
    },
    recommendations: result.recommendations,
    potentialRecommendations: result.potentialRecommendations,
    suppressedRecommendations: result.suppressedRecommendations,
    classificationSummary: result.classificationSummary,
    indexAnalysis: {
      indexes: result.existingIndexes,
      overlaps: result.overlaps,
      overlapPairCount: result.overlapAnalysis.pairCount,
      overlapAnalysisTruncated: result.overlapAnalysis.truncated,
      usageStatisticsAvailable: result.indexUsageAvailable,
      usageStatisticsNote: "Usage counters can reset and low or zero counts do not establish that an index is unnecessary.",
      statisticsAvailability: {
        planner: plannerStatisticsAvailability,
        indexUsage: result.indexUsageAvailable ? "available" : "unavailable",
      },
    },
    coverage: {
      suppressedRecommendationsCount: result.summary.suppressedRecommendationsCount,
      suppressedRecommendationsTruncated: result.summary.suppressedRecommendationsTruncated,
      uncertainRecommendationsCount: result.summary.uncertainCoverageCount,
    },
    warnings: [...new Set(warnings)],
  };
};

module.exports = { recommendIndexesForConnection };
