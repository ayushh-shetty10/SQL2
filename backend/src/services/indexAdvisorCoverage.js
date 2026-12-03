const getKeyColumns = (index) => index.keyColumns || index.columns || [];

const getColumnName = (column) => typeof column === "string" ? column : column?.name;
const getOperatorClass = (column) => column?.operatorClass || null;
const getCollation = (column) => column?.collation || null;
const getDirection = (column) => column?.direction || "ASC";
const getNulls = (column) => column?.nulls || (getDirection(column) === "DESC" ? "FIRST" : "LAST");

const compareKeyDefinition = (left, right) => {
  if (getColumnName(left) !== getColumnName(right)) return "DIFFERENT";
  if (left?.name === null || right?.name === null) {
    if (left?.definition && right?.definition && left.definition === right.definition) return "MATCH";
    return "UNKNOWN";
  }
  const leftOperatorClass = getOperatorClass(left);
  const rightOperatorClass = getOperatorClass(right);
  if (!leftOperatorClass || !rightOperatorClass) return "UNKNOWN";
  if (leftOperatorClass !== rightOperatorClass) return "DIFFERENT";
  const leftCollation = getCollation(left);
  const rightCollation = getCollation(right);
  if (leftCollation !== rightCollation) return leftCollation && rightCollation ? "DIFFERENT" : "UNKNOWN";
  return "MATCH";
};

const compareSort = (indexColumn, candidateColumn) => {
  const expectedDirection = candidateColumn.direction || candidateColumn.order || "ASC";
  const expectedNulls = candidateColumn.nulls
    || (expectedDirection === "DESC" ? "FIRST" : "LAST");
  return {
    exact: getDirection(indexColumn) === expectedDirection && getNulls(indexColumn) === expectedNulls,
    reverse: getDirection(indexColumn) !== expectedDirection && getNulls(indexColumn) !== expectedNulls,
  };
};

const evaluateIndexCoverage = (table, candidateColumns, options = {}) => {
  const {
    requireOrder = false,
    equalityPrefixLength = 0,
  } = options;
  const consideredIndexes = [];

  for (const index of table.indexes || []) {
    if (index.method !== "btree") {
      consideredIndexes.push({ indexName: index.name, status: "NOT_COVERING", reason: "Access method is not B-tree." });
      continue;
    }

    const keyColumns = getKeyColumns(index);
    if (!keyColumns.length) {
      consideredIndexes.push({ indexName: index.name, status: "UNKNOWN", reason: "Key-column metadata is unavailable." });
      continue;
    }

    const sharedLength = Math.min(keyColumns.length, candidateColumns.length);
    let prefixStatus = "MATCH";
    for (let position = 0; position < sharedLength; position += 1) {
      const candidateColumn = table.columns.find((column) =>
        column.name === getColumnName(candidateColumns[position])
      );
      if (!candidateColumn) {
        prefixStatus = "UNKNOWN";
        break;
      }
      const candidateKey = {
        name: candidateColumn.name,
        operatorClass: candidateColumn.defaultBtreeOpclass,
        collation: candidateColumn.collation || null,
      };
      if (!getColumnName(keyColumns[position])) {
        prefixStatus = "UNKNOWN";
        break;
      }
      const comparison = compareKeyDefinition(keyColumns[position], candidateKey);
      if (comparison !== "MATCH") {
        prefixStatus = comparison === "DIFFERENT"
          && getColumnName(keyColumns[position]) === candidateColumn.name
          ? "UNKNOWN"
          : comparison;
        break;
      }
    }

    if (prefixStatus === "DIFFERENT") {
      consideredIndexes.push({ indexName: index.name, status: "NOT_COVERING", reason: "Leading key definition differs." });
      continue;
    }
    if (prefixStatus === "UNKNOWN") {
      consideredIndexes.push({ indexName: index.name, status: "UNKNOWN", reason: "Operator class, collation, or key expression could not be matched conclusively." });
      continue;
    }
    if (keyColumns.length < candidateColumns.length) {
      consideredIndexes.push({ indexName: index.name, status: "PARTIAL", reason: "The index covers only a leading prefix of the proposed keys." });
      continue;
    }

    if (requireOrder) {
      const relevantColumns = candidateColumns.slice(equalityPrefixLength);
      const relevantIndexColumns = keyColumns.slice(equalityPrefixLength, equalityPrefixLength + relevantColumns.length);
      const sortMatches = relevantColumns.map((column, position) =>
        compareSort(relevantIndexColumns[position], column)
      );
      const exact = sortMatches.every((match) => match.exact);
      const reverse = sortMatches.every((match) => match.reverse);
      if (!exact && !reverse) {
        consideredIndexes.push({ indexName: index.name, status: "PARTIAL", reason: "Key order does not satisfy the requested ordering." });
        continue;
      }
    }

    if (index.isValid === false || index.isReady === false || index.isLive === false) {
      consideredIndexes.push({ indexName: index.name, status: "UNUSABLE", reason: "Index is invalid, not ready, or not live." });
      continue;
    }
    if (index.isPartial) {
      consideredIndexes.push({ indexName: index.name, status: "UNCERTAIN", reason: "Partial-index predicate implication is not proven." });
      continue;
    }

    consideredIndexes.push({ indexName: index.name, status: "COVERED", reason: "A usable B-tree left prefix matches the candidate." });
  }

  const covered = consideredIndexes.filter((item) => item.status === "COVERED");
  const uncertain = consideredIndexes.filter((item) =>
    ["UNKNOWN", "UNCERTAIN", "UNUSABLE"].includes(item.status)
  );
  const partial = consideredIndexes.filter((item) => item.status === "PARTIAL");
  const status = covered.length
    ? "COVERED"
    : uncertain.length
      ? "UNCERTAIN"
      : partial.length
        ? "PARTIAL"
        : "NOT_COVERED";
  const reason = status === "COVERED"
    ? "An existing usable index covers the candidate; no new index is recommended."
    : status === "UNCERTAIN"
      ? "Existing index metadata may be relevant, but it does not conclusively establish coverage."
      : status === "PARTIAL"
        ? "An existing index overlaps only part of the candidate or does not satisfy its requested ordering."
        : "No existing usable index covers the candidate.";

  return {
    status,
    reason,
    coveredBy: covered.map((item) => item.indexName),
    consideredIndexes,
  };
};

const getIndexIdentity = (index) => ({
  name: index.name,
  schema: index.schemaName || null,
  table: index.tableName || null,
});

const describeIndexDifferences = (left, right) => {
  const differences = [];
  const leftStorageOptions = [...(left.storageOptions || [])].sort().join("\0");
  const rightStorageOptions = [...(right.storageOptions || [])].sort().join("\0");
  if (leftStorageOptions !== rightStorageOptions) differences.push("Storage options differ.");
  if ((left.tablespace || null) !== (right.tablespace || null)) differences.push("Tablespaces differ.");
  if (left.method !== right.method) differences.push("Access methods differ.");
  if (Boolean(left.isUnique) !== Boolean(right.isUnique)) differences.push("Uniqueness differs.");
  if (Boolean(left.isPrimary) !== Boolean(right.isPrimary)) differences.push("Primary-key status differs.");
  if (Boolean(left.nullsNotDistinct) !== Boolean(right.nullsNotDistinct)) {
    differences.push("Unique NULL semantics differ.");
  }
  if (Boolean(left.isConstraintIndex) !== Boolean(right.isConstraintIndex)
    || (left.constraintType || null) !== (right.constraintType || null)
    || Boolean(left.isDeferrable) !== Boolean(right.isDeferrable)
    || Boolean(left.isInitiallyDeferred) !== Boolean(right.isInitiallyDeferred)) {
    differences.push("Constraint-backed index properties differ.");
  }
  if (
    Boolean(left.isValid) !== Boolean(right.isValid)
    || Boolean(left.isReady) !== Boolean(right.isReady)
    || Boolean(left.isLive) !== Boolean(right.isLive)
  ) differences.push("Index validity or readiness differs.");
  if ((left.exclusionOperators || null) !== (right.exclusionOperators || null)) {
    differences.push("Exclusion operators differ.");
  }
  if (Boolean(left.isPartial) !== Boolean(right.isPartial) || (left.predicate || null) !== (right.predicate || null)) {
    differences.push("Partial-index predicates differ; predicate implication is not assumed.");
  }
  if (Boolean(left.hasExpression) !== Boolean(right.hasExpression)
    || (left.expressionDefinition || null) !== (right.expressionDefinition || null)) {
    differences.push("Expression definitions differ.");
  }
  const leftInclude = (left.includeColumns || []).map(getColumnName);
  const rightInclude = (right.includeColumns || []).map(getColumnName);
  if (leftInclude.join("\0") !== rightInclude.join("\0")) differences.push("INCLUDE columns differ.");
  return differences;
};

const compareIndexes = (left, right) => {
  if (left.relationOid && right.relationOid && left.relationOid !== right.relationOid) {
    return { relationship: "NO_OVERLAP", reason: "Indexes belong to different relations.", caveats: [] };
  }
  const leftKeys = getKeyColumns(left);
  const rightKeys = getKeyColumns(right);
  if (!leftKeys.length || !rightKeys.length) {
    return { relationship: "UNKNOWN", reason: "Key-column metadata is unavailable.", caveats: [] };
  }

  const commonLength = Math.min(leftKeys.length, rightKeys.length);
  let sharedPrefix = true;
  let uncertain = false;
  let sameSort = true;
  for (let position = 0; position < commonLength; position += 1) {
    const comparison = compareKeyDefinition(leftKeys[position], rightKeys[position]);
    if (comparison === "DIFFERENT") {
      if (getColumnName(leftKeys[position]) === getColumnName(rightKeys[position])) {
        return {
          relationship: "POSSIBLE_OVERLAP",
          reason: "Leading column names match, but operator class or collation differs.",
          caveats: ["Index semantics may differ; no coverage or redundancy is inferred."],
        };
      }
      sharedPrefix = false;
      break;
    }
    if (comparison === "UNKNOWN") uncertain = true;
    if (
      getDirection(leftKeys[position]) !== getDirection(rightKeys[position])
      || getNulls(leftKeys[position]) !== getNulls(rightKeys[position])
    ) sameSort = false;
  }
  if (!sharedPrefix) {
    return { relationship: "NO_OVERLAP", reason: "Indexes do not share a matching leading key.", caveats: [] };
  }
  if (uncertain) {
    return { relationship: "UNKNOWN", reason: "Leading key operator class, collation, or expression comparison is incomplete.", caveats: [] };
  }

  const differences = describeIndexDifferences(left, right);
  const sameLength = leftKeys.length === rightKeys.length;
  const exactKeys = sameLength && sameSort;
  const exactStructure = exactKeys
    && left.method === right.method
    && !differences.length;
  if (exactStructure && left.method === "btree") {
    return {
      relationship: "EXACT_DUPLICATE",
      reason: "Index definitions have matching keys and relevant index properties.",
      caveats: ["This is an advisory classification only; do not drop an index automatically."],
    };
  }
  if (left.method === "btree" && right.method === "btree" && !sameLength && sameSort) {
    return {
      relationship: "LEFT_PREFIX_OVERLAP",
      reason: "One B-tree key sequence is a leftmost prefix of the other.",
      caveats: [...differences, "Prefix overlap does not prove that either index is redundant."],
    };
  }
  return {
    relationship: "POSSIBLE_OVERLAP",
    reason: sameLength
      ? "Leading keys match, but index properties or access-method semantics differ."
      : "Indexes share a leading key, but full prefix compatibility is uncertain.",
    caveats: [...differences, ...(left.method !== "btree" || right.method !== "btree"
      ? ["Non-B-tree access-method-specific options are not fully evaluated."]
      : []), ...(!sameSort ? ["Sort direction or NULL ordering differs."] : []),
      "No workload or partial-predicate implication is assumed."],
  };
};

const analyzeIndexOverlaps = (metadataByReference, maxPairs = 100) => {
  const indexesByRelation = new Map();
  const seenTables = new Set();
  for (const table of metadataByReference.values()) {
    if (!table || !table.relationOid || seenTables.has(table.relationOid)) continue;
    seenTables.add(table.relationOid);
    if (!indexesByRelation.has(table.relationOid)) indexesByRelation.set(table.relationOid, []);
    for (const index of table.indexes || []) {
      indexesByRelation.get(table.relationOid).push({
        ...index,
        relationOid: table.relationOid,
        tableName: table.table_name,
        schemaName: table.schema_name,
      });
    }
  }

  const overlaps = [];
  let pairCount = 0;
  for (const indexes of indexesByRelation.values()) {
    pairCount += indexes.length * (indexes.length - 1) / 2;
    for (let left = 0; left < indexes.length && overlaps.length < maxPairs; left += 1) {
      for (let right = left + 1; right < indexes.length && overlaps.length < maxPairs; right += 1) {
        const comparison = compareIndexes(indexes[left], indexes[right]);
        overlaps.push({
          indexes: [getIndexIdentity(indexes[left]), getIndexIdentity(indexes[right])],
          ...comparison,
        });
      }
    }
  }
  return {
    overlaps,
    pairCount,
    truncated: pairCount > overlaps.length,
  };
};

const summarizeIndex = (index) => ({
  name: index.name,
  schema: index.schemaName || null,
  method: index.method,
  keyColumns: getKeyColumns(index).map((column) => ({
    name: getColumnName(column),
    definition: column.definition || null,
    operatorClass: getOperatorClass(column),
    isDefaultOperatorClass: column.isDefaultOperatorClass ?? null,
    collation: getCollation(column),
    direction: column.direction || null,
    nulls: column.nulls || null,
  })),
  columns: getKeyColumns(index).map(getColumnName),
  includeColumns: (index.includeColumns || []).map((column) => getColumnName(column)),
  isUnique: Boolean(index.isUnique),
  isPrimary: Boolean(index.isPrimary),
  nullsNotDistinct: Boolean(index.nullsNotDistinct),
  isConstraintIndex: Boolean(index.isConstraintIndex),
  constraintType: index.constraintType || null,
  isDeferrable: index.isDeferrable ?? null,
  isInitiallyDeferred: index.isInitiallyDeferred ?? null,
  exclusionOperators: index.exclusionOperators || null,
  isValid: index.isValid ?? null,
  isReady: index.isReady ?? null,
  isLive: index.isLive ?? null,
  isPartial: Boolean(index.isPartial),
  predicate: index.predicate || null,
  hasExpression: Boolean(index.hasExpression),
  expressionDefinition: index.expressionDefinition || null,
  definition: index.definition || null,
  sizeBytes: index.sizeBytes ?? null,
  size: index.size || null,
  storageOptions: index.storageOptions || [],
  tablespace: index.tablespace || null,
  usage: {
    scans: index.idxScan ?? null,
    tuplesRead: index.idxTupRead ?? null,
    tuplesFetched: index.idxTupFetch ?? null,
  },
});

module.exports = {
  analyzeIndexOverlaps,
  compareIndexes,
  evaluateIndexCoverage,
  summarizeIndex,
};
