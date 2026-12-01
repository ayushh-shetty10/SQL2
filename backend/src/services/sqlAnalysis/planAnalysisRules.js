const { createFinding } = require("./helpers");

const safeNumber = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;

const getLoops = (node) => {
  const loops = safeNumber(node.actualLoops);
  return loops !== null && loops > 0 ? loops : 1;
};

const getActualTotalRows = (node) => {
  const actualRows = safeNumber(node.actualRows);
  if (actualRows === null) return null;
  return actualRows * getLoops(node);
};

const filterEvidence = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined));

const detectLargeSequentialScans = (nodes) => {
  const findings = [];

  for (const node of nodes || []) {
    if (node.nodeType !== "Seq Scan") continue;

    const planRows = safeNumber(node.planRows);
    const actualRows = safeNumber(node.actualRows);
    const removed = safeNumber(node.rowsRemovedByFilter);
    const loops = getLoops(node);
    const totalActualRows = actualRows === null ? null : actualRows * loops;

    const substantialEstimated = planRows !== null && planRows >= 10000;
    const substantialRemoved = removed !== null && removed >= 10000;
    const substantialActual = totalActualRows !== null && totalActualRows >= 10000;

    if (!substantialEstimated && !substantialRemoved && !substantialActual) continue;

    const evidence = filterEvidence({
      relation: node.relationName,
      schema: node.schemaName,
      nodeType: node.nodeType,
      planRows,
      actualRows: totalActualRows,
      actualLoops: loops,
      rowsRemovedByFilter: removed,
      filter: node.filter,
    });

    const actualEvidence = actualRows !== null;
    findings.push(createFinding({
      id: "SEQ_SCAN_LARGE_TABLE",
      ruleName: "Sequential scan on large relation",
      category: "EXECUTION_PLAN",
      severity: actualEvidence ? "MEDIUM" : "LOW",
      confidence: substantialRemoved || substantialActual ? "MEDIUM" : "LOW",
      title: "Sequential scan may process substantial rows",
      description: "A Seq Scan appears to involve a large estimated or actual row population.",
      reason: substantialRemoved
        ? "The plan reports substantial row filtering after the scan."
        : "The plan does not establish that the scan is inappropriate; the size and selectivity evidence is limited.",
      suggestion: "Inspect the filter selectivity and relation size. Evaluate an appropriate index only if the work and table size justify it; a Seq Scan can be optimal for small tables or low-selectivity reads.",
      expectedBenefit: "Could reduce scanned or filtered rows if a selective access path is appropriate.",
      evidence,
      actionable: actualEvidence || substantialRemoved,
    }));
  }

  return findings;
};

const detectLargeSorts = (nodes) => {
  const findings = [];

  for (const node of nodes || []) {
    if (!/Sort/i.test(node.nodeType || "")) continue;

    const diskSpill = typeof node.sortSpaceType === "string" && node.sortSpaceType.toLowerCase() === "disk";
    const planRows = safeNumber(node.planRows);
    const actualRows = getActualTotalRows(node);
    const largeEstimated = planRows !== null && planRows >= 10000;
    const largeActual = actualRows !== null && actualRows >= 10000;

    if (!diskSpill && !largeEstimated && !largeActual) continue;

    const evidence = filterEvidence({
      nodeType: node.nodeType,
      sortKey: node.sortKey,
      sortMethod: node.sortMethod,
      sortSpaceUsed: node.sortSpaceUsed,
      sortSpaceType: node.sortSpaceType,
      planRows,
      actualRows,
      actualLoops: safeNumber(node.actualLoops),
    });

    findings.push(createFinding({
      id: diskSpill ? "SORT_DISK_SPILL" : "LARGE_SORT_OPERATION",
      ruleName: diskSpill ? "Large sort uses disk spill" : "Large sort operation",
      category: "EXECUTION_PLAN",
      severity: diskSpill ? "HIGH" : "MEDIUM",
      confidence: diskSpill ? "HIGH" : "MEDIUM",
      title: diskSpill ? "Sort operation reported disk spill" : "Large sort operation detected",
      description: diskSpill
        ? "The plan explicitly reports that sort work used disk space."
        : "The plan contains a sort with substantial estimated or actual row work.",
      reason: diskSpill
        ? "Disk-backed sorting can add I/O and memory pressure."
        : "Sorting a large intermediate may add CPU and memory work.",
      suggestion: "Inspect the sort key and query ordering requirements. Evaluate whether a suitable existing access path could produce the required order or whether the result size should be reduced.",
      expectedBenefit: "Could reduce sorting work or avoid disk-backed sorting.",
      evidence,
      actionable: true,
    }));
  }

  return findings;
};

const detectInefficientJoins = (nodes) => {
  const findings = [];

  for (const node of nodes || []) {
    if (node.nodeType !== "Nested Loop") continue;

    const planRows = safeNumber(node.planRows);
    const actualRows = getActualTotalRows(node);
    const loops = getLoops(node);
    const actualAvailable = safeNumber(node.actualRows) !== null;

    const outerOrInnerLikelyLarge =
      (planRows !== null && planRows >= 10000) ||
      (actualRows !== null && actualRows >= 10000);
    const repeatedInnerWork = actualAvailable && loops >= 10 && actualRows !== null && actualRows >= 10000;

    if (!outerOrInnerLikelyLarge && !repeatedInnerWork) continue;

    const evidence = filterEvidence({
      nodeType: node.nodeType,
      joinType: node.joinType,
      planRows,
      actualRows,
      actualLoops: safeNumber(node.actualLoops),
      joinCondition: node.joinCondition,
      indexCondition: node.indexCondition,
      filter: node.filter,
    });

    findings.push(createFinding({
      id: "NESTED_LOOP_LARGE_WORK",
      ruleName: "Nested Loop repeated or large work",
      category: "EXECUTION_PLAN",
      severity: repeatedInnerWork ? "MEDIUM" : "LOW",
      confidence: actualAvailable ? "MEDIUM" : "LOW",
      title: "Nested Loop may process substantial repeated work",
      description: "The Nested Loop node has large estimated or actual row work, or repeated inner execution.",
      reason: "Nested Loops can become expensive when repeated iterations process a substantial inner input.",
      suggestion: "Inspect the join condition and filtering predicates. Evaluate relevant indexes or whether join order and selectivity justify a different plan; do not infer that Nested Loop is always inefficient.",
      expectedBenefit: "Could reduce repeated row processing if selective predicates or indexes are appropriate.",
      evidence,
      actionable: actualAvailable,
    }));
  }

  return findings;
};

const detectRowEstimateDiscrepancies = (nodes) => {
  const findings = [];

  for (const node of nodes || []) {
    const planRows = safeNumber(node.planRows);
    const actualRows = safeNumber(node.actualRows);
    if (planRows === null || actualRows === null) continue;

    const ratio = actualRows >= planRows
      ? actualRows / Math.max(planRows, 1)
      : planRows / Math.max(actualRows, 1);

    if (ratio < 10) continue;

    const evidence = filterEvidence({
      nodeType: node.nodeType,
      relation: node.relationName,
      planRows,
      actualRows,
      actualLoops: safeNumber(node.actualLoops),
      discrepancyDirection: actualRows >= planRows ? "actual-over-estimate" : "actual-under-estimate",
      discrepancyRatio: Math.round(ratio * 100) / 100,
    });

    findings.push(createFinding({
      id: "ROW_ESTIMATE_DISCREPANCY",
      ruleName: "Estimated versus actual row discrepancy",
      category: "EXECUTION_PLAN",
      severity: ratio >= 100 ? "HIGH" : "MEDIUM",
      confidence: "MEDIUM",
      title: "Execution-plan row estimate differs substantially",
      description: "Estimated Plan Rows and actual row counts differ by a factor of at least 10.",
      reason: "Large cardinality discrepancies can cause PostgreSQL to select or size a plan less effectively.",
      suggestion: "Inspect table statistics and consider ANALYZE or extended statistics only if justified by the workload and actual query conditions.",
      expectedBenefit: "May improve plan cardinality estimates if stale or insufficient statistics are involved.",
      evidence,
      actionable: true,
    }));
  }

  return findings;
};

const detectRepeatedExecution = (nodes) => {
  const findings = [];

  for (const node of nodes || []) {
    const loops = safeNumber(node.actualLoops);
    const perLoopTime = safeNumber(node.actualTotalTime);
    if (loops === null || perLoopTime === null) continue;

    const cumulativeTime = loops * perLoopTime;
    if (loops < 10 && cumulativeTime < 100) continue;

    const evidence = filterEvidence({
      nodeType: node.nodeType,
      relation: node.relationName,
      actualLoops: loops,
      actualTotalTime: perLoopTime,
      cumulativeActualTime: Math.round(cumulativeTime * 100) / 100,
      actualRows: getActualTotalRows(node),
    });

    findings.push(createFinding({
      id: "EXPENSIVE_REPEATED_EXECUTION",
      ruleName: "Expensive repeated plan execution",
      category: "EXECUTION_PLAN",
      severity: cumulativeTime >= 1000 ? "HIGH" : "MEDIUM",
      confidence: "MEDIUM",
      title: "Plan node is repeated with meaningful work",
      description: "The node reports a high loop count or meaningful cumulative execution time.",
      reason: "Repeated node execution can accumulate row processing and timing across the overall plan.",
      suggestion: "Inspect the node's join or subplan relationship and relevant filtering and index conditions. Repeated work is not automatically inefficient.",
      expectedBenefit: "May reveal repeated work that could be reduced by a more selective access path.",
      evidence,
      actionable: true,
    }));
  }

  return findings;
};

const detectLargeIntermediateProcessing = (nodes) => {
  const findings = [];

  for (const node of nodes || []) {
    const actualRows = getActualTotalRows(node);
    const removed = safeNumber(node.rowsRemovedByFilter);
    const largeRows = actualRows !== null && actualRows >= 10000;
    const largeRemoved = removed !== null && removed >= 10000;

    if (!largeRows && !largeRemoved) continue;

    const evidence = filterEvidence({
      nodeType: node.nodeType,
      relation: node.relationName,
      planRows: safeNumber(node.planRows),
      actualRows,
      actualLoops: safeNumber(node.actualLoops),
      rowsRemovedByFilter: removed,
    });

    findings.push(createFinding({
      id: "LARGE_INTERMEDIATE_ROW_PROCESSING",
      ruleName: "Large intermediate row processing",
      category: "EXECUTION_PLAN",
      severity: largeRemoved ? "MEDIUM" : "LOW",
      confidence: "MEDIUM",
      title: "A plan node processes substantial rows",
      description: "A node reports many actual rows or many rows removed by filtering.",
      reason: "Substantial intermediate rows or removed rows may indicate later-than-desirable filtering.",
      suggestion: "Inspect the filtering and join conditions and whether selective predicates can reduce work earlier, while preserving actual PostgreSQL semantics.",
      expectedBenefit: "Could reduce intermediate or discarded row processing.",
      evidence,
      actionable: true,
    }));
  }

  return findings;
};

module.exports = {
  detectLargeSequentialScans,
  detectLargeSorts,
  detectInefficientJoins,
  detectRowEstimateDiscrepancies,
  detectRepeatedExecution,
  detectLargeIntermediateProcessing,
};
