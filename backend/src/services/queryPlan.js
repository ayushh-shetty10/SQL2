const { withSavedPostgresConnection } = require("./postgresConnection");
const {
  validateQuery,
  mapPostgresError,
  STATEMENT_TIMEOUT_MS,
} = require("./queryExecution");

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const flattenPlanNodes = (node, depth = 0, parentNodeType = null) => {
  if (!node || typeof node !== "object") return [];

  const current = {
    depth,
    parentNodeType,
    nodeType: node["Node Type"] || null,
    relationName: node["Relation Name"] || null,
    schemaName: node["Schema"] || null,
    alias: node.Alias || null,
    indexName: node["Index Name"] || null,
    joinType: node["Join Type"] || null,
    startupCost: node["Startup Cost"] ?? null,
    totalCost: node["Total Cost"] ?? null,
    planRows: node["Plan Rows"] ?? null,
    planWidth: node["Plan Width"] ?? null,
    actualRows: node["Actual Rows"] ?? null,
    actualLoops: node["Actual Loops"] ?? null,
    actualTotalTime: node["Actual Total Time"] ?? null,
    actualStartupTime: node["Actual Startup Time"] ?? null,
    filter: node.Filter || null,
    indexCondition: node["Index Cond"] || null,
    joinCondition: node["Hash Cond"] || node["Merge Cond"] || node["Join Filter"] || null,
    sortKey: node["Sort Key"] || null,
    rowsRemovedByFilter: node["Rows Removed by Filter"] ?? null,
    rowsRemovedByIndexRecheck: node["Rows Removed by Index Recheck"] ?? null,
    sortMethod: node["Sort Method"] || null,
    sortSpaceUsed: node["Sort Space Used"] ?? null,
    sortSpaceType: node["Sort Space Type"] || null,
    sharedHitBlocks: node["Shared Hit Blocks"] ?? null,
    sharedReadBlocks: node["Shared Read Blocks"] ?? null,
    sharedDirtiedBlocks: node["Shared Dirtied Blocks"] ?? null,
    sharedWrittenBlocks: node["Shared Written Blocks"] ?? null,
    localHitBlocks: node["Local Hit Blocks"] ?? null,
    localReadBlocks: node["Local Read Blocks"] ?? null,
    tempReadBlocks: node["Temp Read Blocks"] ?? null,
    tempWrittenBlocks: node["Temp Written Blocks"] ?? null,
    exactHeapBlocks: node["Exact Heap Blocks"] ?? null,
    lossyHeapBlocks: node["Lossy Heap Blocks"] ?? null,
  };

  const children = Array.isArray(node.Plans)
    ? node.Plans.flatMap((child) => flattenPlanNodes(child, depth + 1, current.nodeType))
    : [];

  return [current, ...children];
};

const getNodeCount = (nodes) => nodes.length;

const summarizePlan = (entry, nodes) => {
  const root = entry?.Plan || null;
  const nodeTypes = nodes.map((node) => node.nodeType).filter(Boolean);

  return {
    rootNodeType: root?.["Node Type"] || null,
    nodeCount: getNodeCount(nodes),
    scanCount: nodeTypes.filter((type) => /Scan/i.test(type)).length,
    joinCount: nodeTypes.filter((type) => /Join/i.test(type)).length,
    sortCount: nodeTypes.filter((type) => /Sort/i.test(type)).length,
    aggregateCount: nodeTypes.filter((type) => /Aggregate/i.test(type)).length,
    estimatedCost: root?.["Total Cost"] ?? null,
    estimatedRows: root?.["Plan Rows"] ?? null,
  };
};

const processPlanResult = (result, analyze) => {
  const firstRow = result?.rows?.[0];
  const queryPlanValue = firstRow?.["QUERY PLAN"];
  let planArray = null;
  if (Array.isArray(queryPlanValue)) {
    planArray = queryPlanValue;
  } else if (typeof queryPlanValue === "string") {
    try {
      planArray = JSON.parse(queryPlanValue);
    } catch (_error) {
      throw createError("PostgreSQL returned an empty or unexpected execution plan", 502);
    }
  }

  if (!Array.isArray(planArray) || !planArray[0] || typeof planArray[0] !== "object") {
    throw createError("PostgreSQL returned an empty or unexpected execution plan", 502);
  }

  const entry = planArray[0];
  const nodes = flattenPlanNodes(entry.Plan);

  return {
    status: "success",
    analyze: Boolean(analyze),
    plan: entry,
    nodes,
    summary: summarizePlan(entry, nodes),
    planningTimeMs:
      typeof entry["Planning Time"] === "number" ? entry["Planning Time"] : null,
    executionTimeMs:
      analyze && typeof entry["Execution Time"] === "number"
        ? entry["Execution Time"]
        : null,
  };
};

const getQueryPlan = (userId, connectionId, query, analyze = false) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    const statement = validateQuery(query);
    const client = await pool.connect();

    try {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL default_transaction_read_only = on");
      await client.query(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT_MS}'`);
      await client.query("SET LOCAL lock_timeout = '5000'");

      const explainOptions = analyze
        ? "(ANALYZE true, FORMAT JSON)"
        : "(FORMAT JSON)";
      const startedAt = analyze ? process.hrtime.bigint() : null;
      const result = await client.query(`EXPLAIN ${explainOptions} ${statement}`);
      const backendExecutionTimeMs = analyze
        ? Number(process.hrtime.bigint() - startedAt) / 1_000_000
        : null;

      await client.query("COMMIT");

      const processed = processPlanResult(result, analyze);
      if (backendExecutionTimeMs !== null) {
        processed.backendExecutionTimeMs = Math.round(backendExecutionTimeMs * 100) / 100;
      }
      return processed;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (_rollbackError) {
        // Preserve the original plan or PostgreSQL error.
      }

      if (error.statusCode) throw error;
      const mappedError = mapPostgresError(error);
      mappedError.postgresCode = error.code || null;
      throw mappedError;
    } finally {
      client.release();
    }
  });

module.exports = {
  getQueryPlan,
  processPlanResult,
  flattenPlanNodes,
  summarizePlan,
};
