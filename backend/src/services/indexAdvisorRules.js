const crypto = require("node:crypto");
const { quoteIdentifier } = require("./indexAdvisorHelpers");
const {
  analyzeIndexOverlaps,
  evaluateIndexCoverage,
  summarizeIndex,
} = require("./indexAdvisorCoverage");

const LARGE_TABLE_ROWS = 1000;
const LARGE_TABLE_BYTES = 8 * 1024 * 1024;
const MAX_RECOMMENDATIONS = 5;
const POTENTIAL_REASON_MESSAGES = {
  TABLE_BELOW_ADVISOR_THRESHOLD: "The table is below the conservative row and size thresholds; PostgreSQL may prefer a sequential scan.",
  MISSING_PLANNER_STATISTICS: "Relevant planner statistics are missing, so selectivity cannot be established.",
  INSUFFICIENT_PLAN_EVIDENCE: "Available execution-plan evidence does not establish a likely index benefit.",
};

const hasPlannerStatistics = (column) => (
  column?.nDistinct !== null
  && column?.nDistinct !== undefined
  && column?.nullFraction !== null
  && column?.nullFraction !== undefined
);

const estimateDistinct = (column, estimatedRows) => {
  if (
    column.nDistinct === null
    || column.nDistinct === undefined
    || estimatedRows === null
    || estimatedRows === undefined
    || estimatedRows <= 0
  ) return null;
  return column.nDistinct < 0
    ? Math.min(estimatedRows, Math.abs(column.nDistinct) * estimatedRows)
    : Math.min(estimatedRows, column.nDistinct);
};

const isLargeTable = (table) => (
  (table.estimatedRows !== null && table.estimatedRows >= LARGE_TABLE_ROWS)
  || (table.relationSizeBytes !== null && table.relationSizeBytes >= LARGE_TABLE_BYTES)
);

const getPromotionBlockers = (table, statisticsColumns, hasEvidence) => {
  const blockers = [];
  if (!isLargeTable(table)) {
    blockers.push({
      code: "TABLE_BELOW_ADVISOR_THRESHOLD",
      message: POTENTIAL_REASON_MESSAGES.TABLE_BELOW_ADVISOR_THRESHOLD,
    });
  }
  const missingStatistics = statisticsColumns
    .filter((column) => !hasPlannerStatistics(column))
    .map((column) => column.name);
  if (missingStatistics.length && !hasEvidence) {
    blockers.push({
      code: "MISSING_PLANNER_STATISTICS",
      message: `${POTENTIAL_REASON_MESSAGES.MISSING_PLANNER_STATISTICS} Missing for: ${missingStatistics.join(", ")}.`,
    });
  }
  if (!hasEvidence) {
    blockers.push({
      code: "INSUFFICIENT_PLAN_EVIDENCE",
      message: POTENTIAL_REASON_MESSAGES.INSUFFICIENT_PLAN_EVIDENCE,
    });
  }
  return blockers;
};

const getRelationMetadata = (relation, metadataByReference) =>
  metadataByReference.get(relation.relationReference) || null;

const resolveColumn = (reference, relations, metadataByReference) => {
  if (!reference || reference.parts.length < 1 || reference.parts.length > 2) return null;

  if (reference.parts.length === 2) {
    const qualifier = reference.parts[0];
    const matchingRelations = relations.filter((relation) =>
      qualifier === relation.alias
      || (!relation.hasAlias && qualifier === relation.tableName)
    );
    if (matchingRelations.length !== 1) return null;
    const relation = matchingRelations[0];
    const table = getRelationMetadata(relation, metadataByReference);
    if (!table || !table.columns.some((column) => column.name === reference.parts[1])) return null;
    return { relation, table, column: table.columns.find((item) => item.name === reference.parts[1]) };
  }

  const matches = [];
  for (const relation of relations) {
    const table = getRelationMetadata(relation, metadataByReference);
    if (!table) continue;
    const column = table.columns.find((item) => item.name === reference.parts[0]);
    if (column) matches.push({ relation, table, column });
  }
  return matches.length === 1 ? matches[0] : null;
};

const getPlanNodesFor = (relation, table, relations, plan) => {
  if (!plan?.nodes) return [];
  const sameNamedTables = relations.filter((item) => item.tableName === relation.tableName);
  const relationNodes = plan.nodes.filter((node) =>
    node.relationName === table.table_name
    && (!node.schemaName || node.schemaName === table.schema_name)
    && (!node.alias || node.alias === relation.alias)
    && (node.schemaName || sameNamedTables.length === 1)
  );
  if (relations.length === 1) {
    return [
      ...relationNodes,
      ...plan.nodes.filter((node) => !node.relationName && ["Sort", "Aggregate", "Group"].includes(node.nodeType)),
    ];
  }
  return relationNodes;
};

const indexCovers = (table, candidateColumns, requireOrder = false, equalityPrefixLength = 0) =>
  evaluateIndexCoverage(table, candidateColumns, { requireOrder, equalityPrefixLength }).status === "COVERED";

const uniqueCandidateColumns = (columns) => {
  const seen = new Set();
  return columns.filter((column) => {
    if (seen.has(column.name)) return false;
    seen.add(column.name);
    return true;
  });
};

const statisticsEvidence = (item, predicateKind) => {
  if (["!=", "<>"].includes(item.filter.operation) || predicateKind === "like" || predicateKind === "range") {
    return null;
  }
  if (item.filter.operation === "IS NULL") {
    if (item.column.nullFraction === null || item.column.nullFraction === undefined || item.column.nullFraction > 0.2) return null;
    return `Column statistics estimate a null fraction of ${item.column.nullFraction.toFixed(2)}.`;
  }
  if (item.filter.operation === "IS NOT NULL") {
    if (item.column.nullFraction === null || item.column.nullFraction === undefined || 1 - item.column.nullFraction > 0.2) return null;
    return `Column statistics estimate a non-null fraction of ${(1 - item.column.nullFraction).toFixed(2)}.`;
  }
  const distinct = estimateDistinct(item.column, item.table.estimatedRows);
  if (distinct === null) return null;
  if (predicateKind === "equality") {
    if (
      item.filter.operation === "IN"
      && item.filter.valueCount
      && item.filter.valueCount >= distinct * 0.2
    ) return null;
    return distinct >= 10
      ? `Column statistics estimate about ${Math.round(distinct)} distinct values.`
      : null;
  }
};

const scanEvidence = (nodes, table) => {
  const scans = nodes.filter((node) => node.nodeType === "Seq Scan");
  return scans.find((node) => {
    if (!node.filter) return false;
    if (node.planRows === null || table.estimatedRows === null || table.estimatedRows <= 0) return false;
    return node.planRows <= table.estimatedRows * 0.25;
  }) || null;
};

const getNestedLoopInnerScans = (plan) => {
  const scans = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node["Node Type"] === "Nested Loop" && Array.isArray(node.Plans) && node.Plans[1]) {
      const visitInner = (inner) => {
        if (!inner || typeof inner !== "object") return;
        if (inner["Node Type"] === "Seq Scan" && inner["Relation Name"]) scans.push(inner);
        if (Array.isArray(inner.Plans)) inner.Plans.forEach(visitInner);
      };
      visitInner(node.Plans[1]);
    }
    if (Array.isArray(node.Plans)) node.Plans.forEach(visit);
  };
  visit(plan?.plan?.Plan);
  return scans;
};

const isNestedLoopInnerRelation = (relation, table, plan) =>
  getNestedLoopInnerScans(plan).some((node) =>
    node["Relation Name"] === table.table_name
    && (!node.Schema || node.Schema === table.schema_name)
    && (!node.Alias || node.Alias === relation.alias)
  );

const makeStableId = (schema, table, columns) => crypto
  .createHash("sha1")
  .update(`${schema}.${table}:${columns.map((column) => `${column.name}:${column.direction}`).join(",")}`)
  .digest("hex")
  .slice(0, 12);

const makeIndexName = (table, columns, existingIndexes) => {
  const rawName = `idx_${table.table_name}_${columns.map((column) => column.name).join("_")}`
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  const suffix = `_${makeStableId(table.schema_name, table.table_name, columns).slice(0, 8)}`;
  const candidateName = `${rawName.slice(0, 63 - suffix.length)}${suffix}`;
  if (!existingIndexes.some((index) => index.name === candidateName)) return candidateName;
  const collisionSuffix = `_${makeStableId(table.schema_name, table.table_name, columns).slice(0, 6)}_1`;
  return `${rawName.slice(0, 63 - collisionSuffix.length)}${collisionSuffix}`;
};

const evaluateCandidate = (input, recordStructuralRejection) => {
  const {
    relation,
    table,
    columns,
    operations,
    queryPattern = operations,
    nodes,
    plan,
    reason,
    caveats = [],
    score,
    orderSensitive = false,
    equalityPrefixLength = 0,
    promotionBlockers = [],
    statisticsEvidenceItems = [],
  } = input;
  if (!table || !["r", "p"].includes(table.relationKind) || columns.length === 0) {
    recordStructuralRejection("unsupportedRelation", `${relation?.relationReference || "unknown"}:${columns.map((column) => column.name).join(",")}`);
    return null;
  }
  const coverage = evaluateIndexCoverage(table, columns, {
    requireOrder: orderSensitive,
    equalityPrefixLength,
  });
  if (columns.some((candidateColumn) =>
    !table.columns.find((column) => column.name === candidateColumn.name)?.hasBtreeOpclass
  )) {
    recordStructuralRejection(
      "unsupportedColumn",
      `${table.relationOid}:${columns.map((column) => `${column.name}:${column.direction}`).join(",")}`
    );
    return null;
  }

  const tableNodes = nodes || [];
  const evidence = [];
  const missingColumnStatistics = columns.some((candidateColumn) =>
    !hasPlannerStatistics(table.columns.find((item) => item.name === candidateColumn.name))
  );
  evidence.push(...statisticsEvidenceItems);
  if (missingColumnStatistics) caveats.push("Column statistics are incomplete; selectivity confidence is reduced.");
  if (table.estimatedRows !== null) evidence.push(`Estimated table rows: ${Math.round(table.estimatedRows)}.`);
  else caveats.push("Table row estimate is unavailable.");
  if (table.relationSizeBytes !== null) evidence.push(`Approximate relation size: ${table.relationSizeBytes} bytes.`);
  else caveats.push("Relation size is unavailable.");

  for (const node of tableNodes) {
    if (node.nodeType === "Seq Scan" && node.filter) {
      evidence.push(`EXPLAIN reports a sequential scan with filter (estimated rows: ${node.planRows ?? "unknown"}).`);
    }
    if (node.nodeType === "Sort") evidence.push(`EXPLAIN reports a Sort node${node.sortMethod ? ` (${node.sortMethod})` : ""}.`);
    if (node.nodeType === "Nested Loop") evidence.push("EXPLAIN includes a Nested Loop join.");
  }
  if (plan?.summary?.estimatedCost !== null && plan?.summary?.estimatedCost !== undefined) {
    evidence.push(`Estimated plan cost: ${plan.summary.estimatedCost}.`);
  }
  if (!evidence.some((item) => item.startsWith("EXPLAIN "))) {
    caveats.push("No matching execution-plan evidence was available; confidence is reduced.");
  }

  const existingIndexInformation = table.indexes.map(summarizeIndex);
  if (existingIndexInformation.length) {
    evidence.push(`Existing indexes were checked: ${existingIndexInformation.map((index) => index.name).join(", ")}.`);
  }
  if (coverage.status === "UNCERTAIN" || coverage.status === "PARTIAL") {
    caveats.push(coverage.reason);
  }

  let confidence = "low";
  if (score >= 4) confidence = "medium";
  if (score >= 6 && plan && !missingColumnStatistics) confidence = "high";
  if (coverage.status === "UNCERTAIN" || coverage.status === "PARTIAL") {
    if (confidence === "high") confidence = "medium";
    else if (confidence === "medium") confidence = "low";
  }
  if (!plan) caveats.push("The execution plan was unavailable; this is a metadata and SQL-structure candidate only.");
  const id = makeStableId(table.schema_name, table.table_name, columns);
  const indexName = makeIndexName(table, columns, table.indexes);
  const sqlColumns = columns.map((column) =>
    `${quoteIdentifier(column.name)}${column.direction === "DESC" ? " DESC" : ""}`
  ).join(", ");

  return {
    id,
    schema: table.schema_name,
    table: table.table_name,
    columns: columns.map((column) => ({ name: column.name, order: column.direction })),
    indexType: "BTREE",
    indexName,
    confidence,
    reason,
    evidence: [...new Set(evidence)],
    operations: [...new Set(operations)],
    queryPattern: [...new Set(queryPattern)],
    relevanceReason: reason,
    potentialReasons: promotionBlockers,
    tableEvidence: {
      estimatedRows: table.estimatedRows,
      relationSizeBytes: table.relationSizeBytes,
      minimumEstimatedRows: LARGE_TABLE_ROWS,
      minimumRelationSizeBytes: LARGE_TABLE_BYTES,
    },
    plannerStatistics: columns.map((candidateColumn) => {
      const column = table.columns.find((item) => item.name === candidateColumn.name);
      return {
        column: candidateColumn.name,
        nDistinct: column?.nDistinct ?? null,
        nullFraction: column?.nullFraction ?? null,
        correlation: column?.correlation ?? null,
        available: hasPlannerStatistics(column),
      };
    }),
    existingIndexes: existingIndexInformation,
    coverage,
    caveats: [...new Set(caveats)],
    sql: `CREATE INDEX ${quoteIdentifier(indexName)} ON ${quoteIdentifier(table.schema_name)}.${quoteIdentifier(table.table_name)} (${sqlColumns});`,
    _recommendable: promotionBlockers.length === 0,
    _score: score,
  };
};

const createIndexRecommendations = (parsedQuery, metadataByReference, plan = null) => {
  const warnings = [...parsedQuery.warnings];
  warnings.push(...(metadataByReference.indexUsageWarnings || []));
  warnings.push(...(metadataByReference.columnStatisticsWarnings || []));
  const candidates = [];
  const relations = parsedQuery.relations;
  const resolvedFilters = [];
  const diagnostics = {
    patternsExtracted: {
      filters: parsedQuery.filters.length,
      joins: parsedQuery.joins.length,
      orderBy: parsedQuery.orderBy.length,
      groupBy: parsedQuery.groupBy.length,
    },
    candidatesConsidered: 0,
    candidatesGenerated: 0,
    rejected: {
      ambiguousColumns: 0,
      metadataUnavailable: 0,
      tableSize: 0,
      insufficientPlanEvidence: 0,
      incompleteStatistics: 0,
      unsupportedColumn: 0,
      unsupportedRelation: 0,
    },
    suppressedByExistingIndexes: 0,
    finalRecommendations: 0,
    reasons: [],
  };
  const rejectedKeysByCategory = new Map([
    ["ambiguousColumns", new Set()],
    ["metadataUnavailable", new Set()],
    ["unsupportedColumn", new Set()],
    ["unsupportedRelation", new Set()],
  ]);
  const structuralRejectedKeys = new Set();
  const recordStructuralRejection = (category, key) => {
    const categoryKeys = rejectedKeysByCategory.get(category);
    if (!categoryKeys || categoryKeys.has(key)) return;
    categoryKeys.add(key);
    structuralRejectedKeys.add(key);
    diagnostics.rejected[category] = categoryKeys.size;
  };
  for (const filter of parsedQuery.filters) {
    const resolved = resolveColumn(filter.column, relations, metadataByReference);
    if (!resolved) {
      if (relations.every((relation) => getRelationMetadata(relation, metadataByReference))) {
        recordStructuralRejection("ambiguousColumns", `column:${JSON.stringify(filter.column.parts)}`);
      }
      warnings.push("A filter column could not be resolved unambiguously and was skipped.");
      continue;
    }
    resolvedFilters.push({ ...resolved, filter });
  }

  const resolvedJoins = [];
  for (const join of parsedQuery.joins) {
    const left = resolveColumn(join.left, relations, metadataByReference);
    const right = resolveColumn(join.right, relations, metadataByReference);
    if (!left || !right || left.table.relationOid === right.table.relationOid) {
      if (relations.every((relation) => getRelationMetadata(relation, metadataByReference))) {
        const refs = [join.left.parts, join.right.parts]
          .map((parts) => JSON.stringify(parts))
          .sort()
          .join(":");
        recordStructuralRejection("ambiguousColumns", `join:${refs}`);
      }
      warnings.push("A JOIN column could not be resolved unambiguously and was skipped.");
      continue;
    }
    resolvedJoins.push({ left, right, join });
  }

  const filtersByRelation = new Map();
  for (const filter of resolvedFilters) {
    const key = filter.table.relationOid;
    if (!filtersByRelation.has(key)) filtersByRelation.set(key, []);
    filtersByRelation.get(key).push(filter);
  }

  const resolvedOrderBy = parsedQuery.orderBy.map((item) => ({
    item,
    resolved: resolveColumn(item.column, relations, metadataByReference),
  }));
  if (relations.every((relation) => getRelationMetadata(relation, metadataByReference))) {
    for (const entry of resolvedOrderBy.filter((item) => !item.resolved)) {
      recordStructuralRejection("ambiguousColumns", `order:${JSON.stringify(entry.item.column.parts)}`);
    }
  }
  const resolvedGroupBy = parsedQuery.groupBy.map((item) => ({
    item,
    resolved: resolveColumn(item.column, relations, metadataByReference),
  }));
  if (relations.every((relation) => getRelationMetadata(relation, metadataByReference))) {
    for (const entry of resolvedGroupBy.filter((item) => !item.resolved)) {
      recordStructuralRejection("ambiguousColumns", `group:${JSON.stringify(entry.item.column.parts)}`);
    }
  }

  const includedInComposite = new Set();
  for (const relation of relations) {
    const table = getRelationMetadata(relation, metadataByReference);
    if (!table) {
      recordStructuralRejection("metadataUnavailable", `relation:${relation.relationReference}`);
      warnings.push(`Metadata was unavailable for ${relation.relationReference}; related candidates were skipped.`);
      continue;
    }
    if (!["r", "p"].includes(table.relationKind)) {
      recordStructuralRejection("unsupportedRelation", `relation:${relation.relationReference}`);
      warnings.push(`${table.schema_name}.${table.table_name} is not a base table; index candidates were skipped.`);
      continue;
    }

    const nodes = getPlanNodesFor(relation, table, relations, plan);
    const tableFilters = filtersByRelation.get(table.relationOid) || [];
    const equalityFilters = tableFilters.filter((item) => item.filter.kind === "equality");
    const rangeFilters = tableFilters.filter((item) => item.filter.kind === "range");
    const equalityColumns = uniqueCandidateColumns(equalityFilters.map((item) => ({
      name: item.column.name,
      direction: "ASC",
    })));

    const tableSort = resolvedOrderBy
      .filter((entry) => entry.resolved?.table.relationOid === table.relationOid);
    const hasPlanSort = nodes.some((node) => node.nodeType === "Sort");

    let composite = null;
    if (relations.length === 1 && equalityColumns.length && tableSort.length && !rangeFilters.length) {
      composite = [
        ...equalityColumns,
        ...tableSort.map(({ item, resolved }) => ({ name: resolved.column.name, direction: item.direction })),
      ];
    } else if (equalityColumns.length && rangeFilters.length) {
      composite = [
        ...equalityColumns,
        { name: rangeFilters[0].column.name, direction: "ASC" },
      ];
    } else if (equalityColumns.length > 1) {
      composite = equalityColumns;
    }
    composite = composite ? uniqueCandidateColumns(composite) : null;

    const filteredScan = scanEvidence(nodes, table);
    const compositeEvidence = Boolean(
      (tableFilters.length > 1 && (
        filteredScan
        || equalityFilters.some((item) => statisticsEvidence(item, item.filter.kind))
      ))
      || (tableSort.length > 0 && hasPlanSort)
    );
    if (composite) {
      const operations = [...tableFilters.map((item) => `WHERE ${item.filter.operation}`)];
      if (tableSort.length) operations.push(parsedQuery.hasLimit ? "ORDER BY with LIMIT" : "ORDER BY");
      const queryPattern = tableFilters.map((item) =>
        `WHERE ${quoteIdentifier(item.column.name)} ${item.filter.operation}`
      );
      if (tableSort.length) {
        queryPattern.push(`ORDER BY ${tableSort.map(({ resolved, item }) =>
          `${quoteIdentifier(resolved.column.name)} ${item.direction}`
        ).join(", ")}${parsedQuery.hasLimit ? " LIMIT" : ""}`);
      }
      const compositeStatisticsEvidence = equalityFilters
        .map((item) => statisticsEvidence(item, item.filter.kind))
        .filter(Boolean);
      const score = (filteredScan ? 4 : 0)
        + (compositeStatisticsEvidence.length ? 2 : 0)
        + (tableSort.length && hasPlanSort ? 2 : 0);
      const reason = tableSort.length && parsedQuery.hasLimit
        ? "A composite B-tree index with equality-filter columns first may support ordered retrieval for LIMIT."
        : tableSort.length
          ? "A composite B-tree index with equality-filter columns first may reduce sorting for this query."
        : `A composite B-tree index may combine equality and range predicates using the leftmost-prefix rule.`;
      const candidate = evaluateCandidate({
        relation, table, columns: composite, operations, queryPattern, nodes, plan, reason, score,
        caveats: ["Index column order is query-specific; validate with representative workload plans."],
        orderSensitive: tableSort.length > 0,
        equalityPrefixLength: tableSort.length ? equalityColumns.length : 0,
        promotionBlockers: getPromotionBlockers(
          table,
          equalityFilters.map((item) => item.column),
          compositeEvidence
        ),
        statisticsEvidenceItems: compositeStatisticsEvidence,
      }, recordStructuralRejection);
      if (candidate) {
        candidates.push(candidate);
        for (const column of composite) includedInComposite.add(`${table.relationOid}:${column.name}`);
      }
    }

    for (const filter of tableFilters) {
      const key = `${table.relationOid}:${filter.column.name}`;
      if (includedInComposite.has(key)) continue;
      const stats = statisticsEvidence(filter, filter.filter.kind);
      const scan = filteredScan;
      const columns = [{ name: filter.column.name, direction: "ASC" }];
      const candidate = evaluateCandidate({
        relation,
        table,
        columns,
        operations: [`WHERE ${filter.filter.operation}`],
        queryPattern: [`WHERE ${quoteIdentifier(filter.column.name)} ${filter.filter.operation}`],
        nodes,
        plan,
        reason: filter.filter.kind === "range"
          ? `A B-tree index may help evaluate the ${filter.filter.operation} range predicate.`
          : `A B-tree index may help evaluate the ${filter.filter.operation} filter.`,
        score: (scan ? 4 : 0) + (stats ? 2 : 0),
        caveats: filter.filter.kind === "like"
          ? ["Prefix LIKE index use depends on database collation and operator class."]
          : [],
        promotionBlockers: getPromotionBlockers(table, [filter.column], Boolean(scan || stats)),
        statisticsEvidenceItems: stats ? [stats] : [],
      }, recordStructuralRejection);
      if (candidate) candidates.push(candidate);
    }

    for (const { left, right, join } of resolvedJoins) {
      const side = left.table.relationOid === table.relationOid
        ? left
        : right.table.relationOid === table.relationOid
          ? right
          : null;
      if (!side) continue;
      const joinColumns = [{ name: side.column.name, direction: "ASC" }];
      const nestedLoopEvidence = isNestedLoopInnerRelation(relation, table, plan);
      const candidate = evaluateCandidate({
        relation,
        table,
        columns: joinColumns,
        operations: [`JOIN ${join.joinType} equality`],
        queryPattern: [`JOIN ${join.joinType} on ${quoteIdentifier(side.column.name)}`],
        nodes,
        plan,
        reason: "A B-tree index on the inner Nested Loop relation may avoid repeatedly scanning this join input.",
        score: 5,
        caveats: ["The planner may prefer a hash or merge join; confirm with representative plans."],
        promotionBlockers: getPromotionBlockers(
          table,
          [],
          Boolean(isLargeTable(table) && nestedLoopEvidence)
        ),
      }, recordStructuralRejection);
      if (candidate) candidates.push(candidate);
    }

    if (tableSort.length && parsedQuery.hasLimit && !tableFilters.length && relations.length === 1) {
      const columns = tableSort.map(({ item, resolved }) => ({ name: resolved.column.name, direction: item.direction }));
      const candidate = evaluateCandidate({
        relation, table, columns, operations: ["ORDER BY", "LIMIT"], queryPattern: [
          `ORDER BY ${columns.map((column) => `${quoteIdentifier(column.name)} ${column.direction}`).join(", ")} LIMIT`,
        ], nodes, plan,
        reason: "An ordered B-tree index may let PostgreSQL retrieve the first limited rows without an explicit sort.",
        score: 5,
        caveats: ["The planner may still choose a sort or sequential scan based on cost."],
        orderSensitive: true,
        promotionBlockers: getPromotionBlockers(
          table,
          [],
          Boolean(isLargeTable(table) && hasPlanSort)
        ),
      }, recordStructuralRejection);
      if (candidate) candidates.push(candidate);
    }

    if (parsedQuery.groupBy.length && relations.length === 1) {
      const columns = resolvedGroupBy
        .filter((entry) => entry.resolved?.table.relationOid === table.relationOid)
        .map((entry) => entry.resolved)
        .map((resolved) => ({ name: resolved.column.name, direction: "ASC" }));
      if (columns.length) {
        const candidate = evaluateCandidate({
          relation, table, columns, operations: ["GROUP BY"], queryPattern: [
            `GROUP BY ${columns.map((column) => quoteIdentifier(column.name)).join(", ")}`,
          ], nodes, plan,
          reason: "An index matching the grouping columns may help some ordered/grouping plans, but does not guarantee faster aggregation.",
          score: 3,
          caveats: ["An index does not inherently eliminate aggregation work."],
          promotionBlockers: getPromotionBlockers(
            table,
            [],
            Boolean(isLargeTable(table) && hasPlanSort)
          ),
        }, recordStructuralRejection);
        if (candidate) candidates.push(candidate);
      }
    }
  }

  const suppressedByKey = new Map();
  const viableCandidates = [];
  for (const candidate of candidates) {
    if (candidate.coverage.status === "COVERED") {
      const key = `${candidate.schema}.${candidate.table}:${candidate.columns.map((column) => `${column.name}:${column.order}`).join(",")}`;
      const existing = suppressedByKey.get(key);
      suppressedByKey.set(key, {
        ...existing,
        schema: candidate.schema,
        table: candidate.table,
        columns: candidate.columns,
        operations: [...new Set([...(existing?.operations || []), ...candidate.operations])],
        reason: candidate.coverage.reason,
        coveredBy: [...new Set([...(existing?.coveredBy || []), ...candidate.coverage.coveredBy])],
      });
    } else {
      viableCandidates.push(candidate);
    }
  }
  const suppressedCandidates = [...suppressedByKey.values()];
  const suppressedRecommendations = suppressedCandidates.slice(0, MAX_RECOMMENDATIONS);

  const unique = new Map();
  for (const candidate of viableCandidates) {
    const key = `${candidate.schema}.${candidate.table}:${candidate.columns.map((column) => `${column.name}:${column.order}`).join(",")}`;
    const existing = unique.get(key);
    if (!existing) {
      unique.set(key, candidate);
      continue;
    }
    const preferred = existing._score >= candidate._score ? existing : candidate;
    unique.set(key, {
      ...preferred,
      operations: [...new Set([...existing.operations, ...candidate.operations])],
      evidence: [...new Set([...existing.evidence, ...candidate.evidence])],
      caveats: [...new Set([...existing.caveats, ...candidate.caveats])],
      potentialReasons: existing._recommendable || candidate._recommendable
        ? []
        : [...new Map([...existing.potentialReasons, ...candidate.potentialReasons]
          .map((item) => [item.code, item])).values()],
      _recommendable: existing._recommendable || candidate._recommendable,
      _score: Math.max(existing._score, candidate._score),
    });
  }
  const uniqueCandidates = [...unique.values()];
  const rankedCandidates = uniqueCandidates.sort((left, right) =>
    right._score - left._score
    || left.schema.localeCompare(right.schema)
    || left.table.localeCompare(right.table)
    || left.id.localeCompare(right.id)
  );
  const allRecommendedCandidates = rankedCandidates.filter((candidate) => candidate._recommendable);
  const allPotentialCandidates = rankedCandidates.filter((candidate) => !candidate._recommendable);
  const recommendedCandidates = allRecommendedCandidates.slice(0, MAX_RECOMMENDATIONS);
  const potentialCandidates = allPotentialCandidates.slice(0, MAX_RECOMMENDATIONS);
  const usedNames = new Map();
  const formatCandidates = (items, includeRank) => items.map((candidate, position) => {
    const {
      _score,
      _recommendable,
      ...recommendation
    } = candidate;
    const schemaKey = recommendation.schema;
    if (!usedNames.has(schemaKey)) {
      usedNames.set(schemaKey, new Set());
    }
    const names = usedNames.get(schemaKey);
    for (const index of recommendation.existingIndexes) names.add(index.name);
    if (names.has(recommendation.indexName)) {
      const suffix = `_${recommendation.id.slice(0, 8)}`;
      recommendation.indexName = `${recommendation.indexName.slice(0, 63 - suffix.length)}${suffix}`;
      let collision = 1;
      while (names.has(recommendation.indexName)) {
        const serial = `_${recommendation.id.slice(0, 6)}_${collision}`;
        recommendation.indexName = `${recommendation.indexName.slice(0, 63 - serial.length)}${serial}`;
        collision += 1;
      }
      recommendation.sql = recommendation.sql.replace(
        /^CREATE INDEX "[^"]+"/,
        `CREATE INDEX ${quoteIdentifier(recommendation.indexName)}`
      );
    }
    names.add(recommendation.indexName);
    if (includeRank) return { ...recommendation, rank: position + 1 };
    return {
      ...recommendation,
      notRecommendedReason: recommendation.potentialReasons.map((item) => item.message).join(" "),
    };
  });
  const recommendations = formatCandidates(recommendedCandidates, true);
  const potentialRecommendations = formatCandidates(potentialCandidates, false);
  const overlapAnalysis = analyzeIndexOverlaps(metadataByReference);
  const existingIndexes = [];
  const seenIndexOids = new Set();
  for (const table of metadataByReference.values()) {
    if (!table || !table.relationOid) continue;
    for (const index of table.indexes || []) {
      const identity = index.oid || `${table.relationOid}:${index.name}`;
      if (seenIndexOids.has(identity)) continue;
      seenIndexOids.add(identity);
      existingIndexes.push({
        schema: table.schema_name,
        table: table.table_name,
        ...summarizeIndex(index),
      });
    }
  }

  diagnostics.candidatesGenerated = allRecommendedCandidates.length
    + allPotentialCandidates.length
    + suppressedCandidates.length;
  diagnostics.candidatesConsidered = diagnostics.candidatesGenerated + structuralRejectedKeys.size;
  diagnostics.rejected.tableSize = allPotentialCandidates.filter((candidate) =>
    candidate.potentialReasons.some((reason) => reason.code === "TABLE_BELOW_ADVISOR_THRESHOLD")
  ).length;
  diagnostics.rejected.incompleteStatistics = allPotentialCandidates.filter((candidate) =>
    candidate.potentialReasons.some((reason) => reason.code === "MISSING_PLANNER_STATISTICS")
  ).length;
  diagnostics.rejected.insufficientPlanEvidence = allPotentialCandidates.filter((candidate) =>
    candidate.potentialReasons.some((reason) => reason.code === "INSUFFICIENT_PLAN_EVIDENCE")
  ).length;
  diagnostics.suppressedByExistingIndexes = suppressedCandidates.length;
  diagnostics.finalRecommendations = recommendations.length;
  diagnostics.finalPotentialRecommendations = potentialRecommendations.length;
  const reasonMessages = {
    UNSUPPORTED_QUERY_SHAPE: "The query uses a structure the advisor cannot safely analyze.",
    NO_INDEXABLE_PATTERN: "No supported filter, join, ordering, or grouping pattern was extracted.",
    AMBIGUOUS_COLUMN: "One or more query columns could not be resolved unambiguously.",
    METADATA_UNAVAILABLE: "Metadata could not be resolved for one or more referenced tables.",
    INCOMPLETE_STATISTICS: "Planner statistics are missing for candidate columns; ANALYZE may not have collected them, or the database role may not be able to view them.",
    INSUFFICIENT_PLAN_EVIDENCE: "Available EXPLAIN and column-selectivity evidence did not establish a likely index benefit.",
    TABLE_BELOW_ADVISOR_THRESHOLD: `One or more candidates remain potential because their tables are below the conservative ${LARGE_TABLE_ROWS}-row or ${LARGE_TABLE_BYTES / (1024 * 1024)} MiB size threshold.`,
    UNSUPPORTED_COLUMN: "One or more candidate columns do not have a supported default B-tree operator class.",
    UNSUPPORTED_RELATION: "One or more referenced relations are not supported base tables.",
    EXISTING_INDEX_COVERAGE: "Existing usable indexes cover one or more candidate patterns; see suppressed recommendations for details.",
    NO_ELIGIBLE_CANDIDATE: "No candidate passed the advisor's safety and eligibility checks.",
  };
  const addReason = (code) => {
    if (!diagnostics.reasons.some((reason) => reason.code === code)) {
      diagnostics.reasons.push({ code, message: reasonMessages[code] });
    }
  };
  if (!parsedQuery.supported) addReason("UNSUPPORTED_QUERY_SHAPE");
  if (parsedQuery.supported && Object.values(diagnostics.patternsExtracted).every((count) => count === 0)) addReason("NO_INDEXABLE_PATTERN");
  if (diagnostics.rejected.ambiguousColumns) addReason("AMBIGUOUS_COLUMN");
  if (diagnostics.rejected.metadataUnavailable) addReason("METADATA_UNAVAILABLE");
  if (diagnostics.rejected.incompleteStatistics) addReason("INCOMPLETE_STATISTICS");
  if (diagnostics.rejected.insufficientPlanEvidence) addReason("INSUFFICIENT_PLAN_EVIDENCE");
  if (diagnostics.rejected.tableSize) addReason("TABLE_BELOW_ADVISOR_THRESHOLD");
  if (diagnostics.rejected.unsupportedColumn) addReason("UNSUPPORTED_COLUMN");
  if (diagnostics.rejected.unsupportedRelation) addReason("UNSUPPORTED_RELATION");
  if (diagnostics.suppressedByExistingIndexes) addReason("EXISTING_INDEX_COVERAGE");
  if (!recommendations.length && !potentialRecommendations.length && !diagnostics.reasons.length) {
    addReason("NO_ELIGIBLE_CANDIDATE");
  }
  if (recommendations.length && !potentialRecommendations.length) diagnostics.reasons = [];
  const rejectedCount = structuralRejectedKeys.size;

  return {
    recommendations,
    potentialRecommendations,
    suppressedRecommendations,
    classificationSummary: {
      recommendedCount: recommendations.length,
      potentialCount: potentialRecommendations.length,
      potentialTotalCount: allPotentialCandidates.length,
      potentialRecommendationsTruncated: allPotentialCandidates.length > potentialRecommendations.length,
      suppressedCount: suppressedRecommendations.length,
      suppressedTotalCount: suppressedCandidates.length,
      rejectedCount,
    },
    existingIndexes,
    overlaps: overlapAnalysis.overlaps,
    overlapAnalysis: {
      pairCount: overlapAnalysis.pairCount,
      truncated: overlapAnalysis.truncated,
    },
    indexUsageAvailable: metadataByReference.indexUsageAvailable === true,
    diagnostics,
    warnings: [...new Set(warnings)],
    summary: {
      tablesAnalyzed: new Set([...metadataByReference.values()].map((table) => table.relationOid)).size,
      recommendationsCount: recommendations.length,
      potentialRecommendationsCount: potentialRecommendations.length,
      potentialRecommendationsTruncated: allPotentialCandidates.length > potentialRecommendations.length,
      suppressedRecommendationsCount: suppressedCandidates.length,
      suppressedRecommendationsTruncated: suppressedCandidates.length > suppressedRecommendations.length,
      uncertainCoverageCount: uniqueCandidates.filter((candidate) =>
        ["UNCERTAIN", "PARTIAL"].includes(candidate.coverage.status)
      ).length,
      highConfidenceCount: recommendations.filter((item) => item.confidence === "high").length,
      mediumConfidenceCount: recommendations.filter((item) => item.confidence === "medium").length,
      lowConfidenceCount: recommendations.filter((item) => item.confidence === "low").length,
      message: recommendations.length
        ? "Recommended indexes passed the existing conservative evidence checks; validate them with representative workload plans."
        : potentialRecommendations.length
          ? "No index is currently recommended. Potential candidates are shown separately because the available evidence does not justify creation."
          : diagnostics.reasons.map((reason) => reason.message).join(" "),
    },
  };
};

module.exports = {
  createIndexRecommendations,
  indexCovers,
  estimateDistinct,
};
