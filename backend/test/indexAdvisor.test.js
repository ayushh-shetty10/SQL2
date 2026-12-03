const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseIndexableQuery,
  quoteIdentifier,
} = require("../src/services/indexAdvisorHelpers");
const { getIndexAdvisorMetadata } = require("../src/services/indexAdvisorMetadata");
const {
  createIndexRecommendations,
  estimateDistinct,
} = require("../src/services/indexAdvisorRules");
const { compareIndexes } = require("../src/services/indexAdvisorCoverage");
const { recommendIndexesForConnection } = require("../src/services/indexAdvisorService");

const makeColumn = (name, overrides = {}) => ({
  name,
  dataType: "integer",
  isNullable: true,
  ordinalPosition: 1,
  isPrimaryKey: false,
  isUniqueConstraintMember: false,
  hasBtreeOpclass: true,
  defaultBtreeOpclass: "pg_catalog.int4_ops",
  collation: null,
  nDistinct: 100,
  nullFraction: 0.01,
  correlation: 0.1,
  ...overrides,
});

const makeTable = (reference, overrides = {}) => {
  const [schema, tableName] = reference.includes(".")
    ? reference.split(".")
    : ["public", reference];
  const columns = overrides.columns || [
    makeColumn("id", { isPrimaryKey: true, isUniqueConstraintMember: true, nDistinct: -1 }),
    makeColumn("user_id"),
    makeColumn("order_date", { dataType: "date" }),
    makeColumn("city"),
    makeColumn("status", { nDistinct: 3 }),
    makeColumn("created_at", { dataType: "timestamp" }),
  ];
  const primaryKeyColumns = columns
    .filter((column) => column.isPrimaryKey)
    .map((column) => ({ name: column.name, direction: "ASC" }));
  const indexes = overrides.indexes || (primaryKeyColumns.length
    ? [{
      name: `${tableName}_pkey`,
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      isPrimary: true,
      columns: primaryKeyColumns,
    }]
    : []);
  const normalizedIndexes = indexes.map((index) => {
    const keyColumns = (index.keyColumns || index.columns || []).map((column) => {
      const metadataColumn = columns.find((item) => item.name === column.name);
      return {
        ...column,
        operatorClass: column.operatorClass || metadataColumn?.defaultBtreeOpclass || "pg_catalog.int4_ops",
        isDefaultOperatorClass: column.isDefaultOperatorClass ?? true,
        collation: column.collation ?? metadataColumn?.collation ?? null,
        nulls: column.nulls || (column.direction === "DESC" ? "FIRST" : "LAST"),
      };
    });
    return {
      isLive: true,
      ...index,
      keyColumns,
      columns: keyColumns,
      includeColumns: index.includeColumns || [],
    };
  });
  return {
    relation_reference: reference,
    relationOid: String(overrides.relationOid || 101),
    schema_name: schema,
    table_name: tableName,
    relationKind: "r",
    estimatedRows: 100000,
    relationSizeBytes: 32 * 1024 * 1024,
    ...overrides,
    columns,
    indexes: normalizedIndexes,
  };
};

const makePlan = (nodes, summary = {}, planEntry = null) => ({
  nodes,
  plan: planEntry,
  summary: { estimatedCost: 420, estimatedRows: 100, ...summary },
});

const scanNode = (relationName, alias, overrides = {}) => ({
  nodeType: "Seq Scan",
  relationName,
  schemaName: "public",
  alias,
  parentNodeType: "Nested Loop",
  filter: "(city = 'x')",
  planRows: 500,
  ...overrides,
});

const runAdvisor = (query, tables, nodes = [], planAvailable = true, planEntry = null) => {
  const parsed = parseIndexableQuery(query);
  const metadata = new Map(tables.map((table) => [table.relation_reference, table]));
  return {
    parsed,
    result: createIndexRecommendations(parsed, metadata, planAvailable ? makePlan(nodes, {}, planEntry) : null),
  };
};

test("parses equality, range, IN, IS NULL, and prefix LIKE predicates", () => {
  const parsed = parseIndexableQuery(
    "SELECT * FROM users WHERE city = 'Paris' AND id >= 10 AND status IN ('active', 'pending') AND created_at IS NULL AND username LIKE 'A%'"
  );
  assert.equal(parsed.supported, true);
  assert.deepEqual(parsed.filters.map((filter) => filter.kind), [
    "equality", "range", "equality", "equality", "like",
  ]);
  assert.equal(parseIndexableQuery("SELECT DISTINCT ON (id) id FROM users").supported, false);
});

test("extracts filter, join, ordering, grouping, and composite query patterns", () => {
  const parsed = parseIndexableQuery(
    "SELECT o.id, o.user_id, o.order_date FROM public.orders AS o WHERE o.user_id = 1 AND o.order_date >= '2026-01-01' ORDER BY o.order_date DESC LIMIT 10"
  );
  assert.equal(parsed.supported, true);
  assert.deepEqual(parsed.relations.map((relation) => [relation.relationReference, relation.alias]), [["public.orders", "o"]]);
  assert.deepEqual(parsed.filters.map((filter) => [filter.column.parts.join("."), filter.kind]), [
    ["o.user_id", "equality"],
    ["o.order_date", "range"],
  ]);
  assert.deepEqual(parsed.orderBy.map((item) => [item.column.parts.join("."), item.direction]), [["o.order_date", "DESC"]]);
  assert.equal(parsed.hasLimit, true);

  const joined = parseIndexableQuery(
    "SELECT o.id FROM orders o JOIN users u ON o.user_id = u.id WHERE u.city = 'Mysuru'"
  );
  assert.deepEqual(joined.joins.map((join) => [join.left.parts.join("."), join.right.parts.join(".")]), [
    ["o.user_id", "u.id"],
  ]);
  assert.deepEqual(joined.filters.map((filter) => filter.column.parts.join(".")), ["u.city"]);

  const grouped = parseIndexableQuery("SELECT user_id, count(*) FROM orders GROUP BY user_id");
  assert.deepEqual(grouped.groupBy.map((item) => item.column.parts), [["user_id"]]);
});

test("parses joins, aliases, schema-qualified and quoted identifiers", () => {
  const parsed = parseIndexableQuery(
    'SELECT * FROM "Sales"."Order Items" oi JOIN public.users AS u ON oi."UserId" = u.id WHERE oi."UserId" = $1'
  );
  assert.equal(parsed.supported, true);
  assert.equal(parsed.relations.length, 2);
  assert.equal(parsed.relations[0].relationReference, '"Sales"."Order Items"');
  assert.equal(parsed.relations[0].alias, "oi");
  assert.equal(parsed.joins.length, 1);
  assert.deepEqual(parsed.joins[0].left.parts, ["oi", "UserId"]);
  assert.equal(quoteIdentifier('Case"Name'), '"Case""Name"');

  const multipleJoins = parseIndexableQuery(
    "SELECT * FROM orders o JOIN users u ON o.user_id = u.id LEFT JOIN products p ON o.product_id = p.id"
  );
  assert.equal(multipleJoins.relations.length, 3);
  assert.equal(multipleJoins.joins.length, 2);
});

test("CTEs, subqueries, set operations, comma joins, and OR filters are conservative", () => {
  for (const query of [
    "WITH recent AS (SELECT * FROM orders) SELECT * FROM recent",
    "SELECT * FROM orders WHERE id IN (SELECT order_id FROM items)",
    "SELECT * FROM orders UNION SELECT * FROM archived_orders",
    "SELECT * FROM orders, users",
  ]) {
    assert.equal(parseIndexableQuery(query).supported, false, query);
  }
  const withOr = parseIndexableQuery("SELECT * FROM users WHERE city = 'Paris' OR city = 'Rome'");
  assert.equal(withOr.filters.length, 0);
  assert.match(withOr.warnings.join(" "), /OR predicates are skipped/);
  const expression = parseIndexableQuery("SELECT * FROM users WHERE lower(city) = 'paris' OR city::text = 'Rome'");
  assert.equal(expression.filters.length, 0);
});

test("ONLY table scopes are explicitly unsupported", () => {
  const localOnly = parseIndexableQuery(
    "SELECT * FROM ONLY public.orders WHERE user_id = 1"
  );
  const joinOnly = parseIndexableQuery(
    "SELECT * FROM users u JOIN ONLY orders o ON u.id = o.user_id"
  );
  assert.equal(localOnly.supported, false);
  assert.equal(joinOnly.supported, false);
  assert.ok(localOnly.warnings.some((warning) => /ONLY table scopes/.test(warning)));
  assert.ok(joinOnly.warnings.some((warning) => /ONLY table scopes/.test(warning)));
});

test("recommends a selective equality-filter index with quoted safe SQL", () => {
  const table = makeTable("public.users", {
    relation_reference: 'public."User""Profile"',
    table_name: 'User"Profile',
    columns: [makeColumn("id", { isPrimaryKey: true }), makeColumn("city")],
  });
  const { result } = runAdvisor(
    'SELECT * FROM public."User""Profile" u WHERE u.city = \'Paris\'',
    [table],
    [scanNode('User"Profile', "u")]
  );
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.recommendations[0].confidence, "high");
  assert.match(result.recommendations[0].sql, /ON "public"\."User""Profile" \("city"\)/);
});

test("recommends range, IN, and IS NULL filters when metadata or plan supports selectivity", () => {
  const table = makeTable("users");
  const range = runAdvisor(
    "SELECT * FROM users WHERE created_at >= '2026-01-01'",
    [table],
    [scanNode("users", "users")]
  ).result;
  assert.equal(range.recommendations.length, 1);

  for (const query of [
    "SELECT * FROM users WHERE city IN ('Paris', 'Rome')",
    "SELECT * FROM users WHERE city IS NULL",
  ]) {
    const result = runAdvisor(query, [table]).result;
    assert.equal(result.recommendations.length, 1, query);
    assert.equal(result.recommendations[0].columns.length, 1);
  }
  assert.equal(
    runAdvisor("SELECT * FROM users WHERE city IS NOT NULL", [table]).result.recommendations.length,
    0
  );
});

test("does not recommend an existing index or a primary-key index", () => {
  const table = makeTable("users", {
    indexes: [{
      name: "users_city_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      columns: [{ name: "city", direction: "ASC" }],
    }, {
      name: "users_pkey",
      method: "btree",
      isValid: true,
      isReady: true,
      isPrimary: true,
      isPartial: false,
      columns: [{ name: "id", direction: "ASC" }],
    }],
  });
  const coveredCity = runAdvisor("SELECT * FROM users WHERE city = 'x'", [table]).result;
  assert.equal(coveredCity.recommendations.length, 0);
  assert.equal(coveredCity.suppressedRecommendations.length, 1);
  assert.equal(runAdvisor(
    "SELECT * FROM users WHERE city = 'x'",
    [table],
    [{ nodeType: "Index Scan", relationName: "users", schemaName: "public", alias: "users", indexName: "users_city_idx" }]
  ).result.recommendations.length, 0);
  const primaryKey = runAdvisor("SELECT * FROM users WHERE id = 4", [table]).result;
  assert.equal(primaryKey.recommendations.length, 0);
  assert.equal(primaryKey.suppressedRecommendations.length, 1);
  assert.equal(runAdvisor("SELECT * FROM users WHERE status <> 'active'", [table]).result.recommendations.length, 0);
  const unsupportedType = makeTable("events", {
    columns: [makeColumn("payload", { hasBtreeOpclass: false, dataType: "json" })],
  });
  assert.equal(
    runAdvisor("SELECT * FROM events WHERE payload = 'x'", [unsupportedType]).result.recommendations.length,
    0
  );

  const partialIndex = makeTable("events", {
    columns: [makeColumn("city")],
    indexes: [{
      name: "events_active_city_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: true,
      predicate: "active",
      columns: [{ name: "city", direction: "ASC" }],
    }],
  });
  const partial = runAdvisor("SELECT * FROM events WHERE city = 'Paris'", [partialIndex]).result.recommendations[0];
  assert.equal(partial.existingIndexes[0].isPartial, true);
  assert.equal(partial.existingIndexes[0].predicate, "active");
});

test("a non-leading component of a composite primary key is not treated as indexed by itself", () => {
  const table = makeTable("tenant_users", {
    columns: [
      makeColumn("tenant_id", { isPrimaryKey: true }),
      makeColumn("user_id", { isPrimaryKey: true }),
    ],
    indexes: [{
      name: "tenant_users_pkey",
      method: "btree",
      isValid: true,
      isReady: true,
      isPrimary: true,
      isPartial: false,
      columns: [
        { name: "tenant_id", direction: "ASC" },
        { name: "user_id", direction: "ASC" },
      ],
    }],
  });
  const result = runAdvisor(
    "SELECT * FROM tenant_users WHERE user_id = 12",
    [table],
    [scanNode("tenant_users", "tenant_users")]
  ).result;
  assert.equal(result.recommendations.length, 1);
  assert.deepEqual(result.recommendations[0].columns.map((column) => column.name), ["user_id"]);
});

test("generates one equality-plus-order composite recommendation instead of separate indexes", () => {
  const table = makeTable("orders", {
    columns: [makeColumn("user_id"), makeColumn("order_date", { dataType: "date" })],
  });
  const { result } = runAdvisor(
    "SELECT * FROM orders WHERE user_id = 10 ORDER BY order_date DESC LIMIT 10",
    [table],
    [
      scanNode("orders", "orders", { parentNodeType: null }),
      { nodeType: "Sort", relationName: null, schemaName: null, alias: null, sortKey: ["order_date DESC"], parentNodeType: null },
    ]
  );
  assert.equal(result.recommendations.length, 1);
  assert.deepEqual(result.recommendations[0].columns, [
    { name: "user_id", order: "ASC" },
    { name: "order_date", order: "DESC" },
  ]);
  assert.match(result.recommendations[0].sql, /\("user_id", "order_date" DESC\)/);
});

test("builds equality-plus-range and multiple-equality composites", () => {
  const table = makeTable("orders");
  const equalityRange = runAdvisor(
    "SELECT * FROM orders WHERE user_id = 1 AND order_date >= '2026-01-01'",
    [table]
  ).result.recommendations[0];
  assert.deepEqual(equalityRange.columns.map((column) => column.name), ["user_id", "order_date"]);

  const multipleEquality = runAdvisor(
    "SELECT * FROM orders WHERE user_id = 1 AND city = 'Paris'",
    [table]
  ).result.recommendations[0];
  assert.deepEqual(multipleEquality.columns.map((column) => column.name), ["user_id", "city"]);
});

test("an existing composite index covers a query candidate", () => {
  const table = makeTable("orders", {
    indexes: [{
      name: "orders_user_date_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      columns: [
        { name: "user_id", direction: "ASC" },
        { name: "order_date", direction: "DESC" },
      ],
    }],
  });
  const { result } = runAdvisor(
    "SELECT * FROM orders WHERE user_id = 1 ORDER BY order_date DESC LIMIT 10",
    [table],
    [{ nodeType: "Sort", relationName: null }]
  );
  assert.equal(result.recommendations.length, 0);

  const filteredTable = makeTable("users", {
    indexes: [{
      name: "users_user_city_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      columns: [
        { name: "user_id", direction: "ASC" },
        { name: "city", direction: "ASC" },
      ],
    }],
  });
  const filtered = runAdvisor(
    "SELECT * FROM users WHERE user_id = 1 AND city = 'Paris'",
    [filteredTable]
  ).result;
  assert.equal(filtered.recommendations.length, 0);
});

test("INCLUDE columns are not treated as key columns for left-prefix coverage", () => {
  const table = makeTable("orders", {
    columns: [makeColumn("user_id"), makeColumn("order_date", { dataType: "date" })],
    indexes: [{
      name: "orders_user_cover_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      keyColumns: [{ name: "user_id", direction: "ASC" }],
      includeColumns: [{ name: "order_date" }],
    }],
  });
  const result = runAdvisor(
    "SELECT * FROM orders WHERE user_id = 1 ORDER BY order_date DESC LIMIT 10",
    [table],
    [{ nodeType: "Sort", sortKey: ["order_date DESC"] }]
  ).result;

  assert.equal(result.recommendations.length, 1);
  assert.equal(result.recommendations[0].coverage.status, "PARTIAL");
});

test("covered candidates are reported separately and uncertain coverage lowers confidence", () => {
  const exact = makeTable("users", {
    columns: [makeColumn("city")],
    indexes: [{
      name: "users_city_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      columns: [{ name: "city", direction: "ASC" }],
    }],
  });
  const covered = runAdvisor("SELECT * FROM users WHERE city = 'Paris'", [exact]).result;
  assert.equal(covered.recommendations.length, 0);
  assert.equal(covered.suppressedRecommendations.length, 1);
  assert.deepEqual(covered.suppressedRecommendations[0].coveredBy, ["users_city_idx"]);

  const partial = makeTable("users", {
    columns: [makeColumn("user_id"), makeColumn("city")],
    indexes: [{
      name: "users_user_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      columns: [{ name: "user_id", direction: "ASC" }],
    }],
  });
  const result = runAdvisor(
    "SELECT * FROM users WHERE user_id = 1 AND city = 'Paris'",
    [partial],
    [scanNode("users", "users")]
  ).result;
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.recommendations[0].coverage.status, "PARTIAL");
  assert.equal(result.recommendations[0].confidence, "medium");
});

test("partial and unusable indexes never suppress recommendations", () => {
  for (const indexOverrides of [
    { isPartial: true, predicate: "active" },
    { isValid: false },
    { isReady: false },
    { isLive: false },
  ]) {
    const table = makeTable("users", {
      columns: [makeColumn("city")],
      indexes: [{
        name: "users_city_idx",
        method: "btree",
        isValid: true,
        isReady: true,
        isLive: true,
        isPartial: false,
        columns: [{ name: "city", direction: "ASC" }],
        ...indexOverrides,
      }],
    });
    const result = runAdvisor(
      "SELECT * FROM users WHERE city = 'Paris'",
      [table],
      [scanNode("users", "users")]
    ).result;
    assert.equal(result.recommendations.length, 1);
    assert.notEqual(result.recommendations[0].coverage.status, "COVERED");
  }
});

test("operator-class and collation mismatches are uncertain rather than treated as coverage", () => {
  const table = makeTable("users", {
    columns: [makeColumn("city")],
    indexes: [{
      name: "users_city_custom_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      columns: [{
        name: "city",
        direction: "ASC",
        operatorClass: "custom.city_ops",
        collation: "custom.special",
      }],
    }],
  });
  const result = runAdvisor(
    "SELECT * FROM users WHERE city = 'Paris'",
    [table],
    [scanNode("users", "users")]
  ).result;
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.recommendations[0].coverage.status, "UNCERTAIN");
  assert.equal(result.recommendations[0].confidence, "medium");

  const expression = makeTable("users", {
    columns: [makeColumn("city")],
    indexes: [{
      name: "users_lower_city_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      hasExpression: true,
      keyColumns: [{
        name: null,
        definition: "lower(city)",
        operatorClass: "pg_catalog.text_ops",
        collation: null,
        direction: "ASC",
        nulls: "LAST",
      }],
    }],
  });
  const expressionResult = runAdvisor(
    "SELECT * FROM users WHERE city = 'Paris'",
    [expression],
    [scanNode("users", "users")]
  ).result;
  assert.equal(expressionResult.recommendations.length, 1);
  assert.equal(expressionResult.recommendations[0].coverage.status, "UNCERTAIN");
});

test("index overlap analysis distinguishes duplicates, prefixes, possible overlap, and no overlap", () => {
  const key = (name, overrides = {}) => ({
    name,
    operatorClass: "pg_catalog.int4_ops",
    collation: null,
    direction: "ASC",
    nulls: "LAST",
    ...overrides,
  });
  const index = (name, columns, overrides = {}) => ({
    relationOid: "1",
    name,
    method: "btree",
    isUnique: false,
    isPrimary: false,
    isPartial: false,
    hasExpression: false,
    keyColumns: columns,
    includeColumns: [],
    ...overrides,
  });
  assert.equal(
    compareIndexes(index("a", [key("user_id")]), index("b", [key("user_id")])).relationship,
    "EXACT_DUPLICATE"
  );
  assert.equal(
    compareIndexes(index("a", [key("user_id")]), index("b", [key("user_id"), key("city")])).relationship,
    "LEFT_PREFIX_OVERLAP"
  );
  assert.equal(
    compareIndexes(index("a", [key("user_id")]), index("b", [key("user_id")], { isPartial: true })).relationship,
    "POSSIBLE_OVERLAP"
  );
  assert.equal(
    compareIndexes(index("a", [key("user_id")], { nullsNotDistinct: true }), index("b", [key("user_id")])).relationship,
    "POSSIBLE_OVERLAP"
  );
  assert.equal(
    compareIndexes(index("a", [key("user_id")]), index("b", [key("city")])).relationship,
    "NO_OVERLAP"
  );
  assert.equal(
    compareIndexes(index("a", [key("user_id", { operatorClass: null })]), index("b", [key("user_id", { operatorClass: null })])).relationship,
    "UNKNOWN"
  );
});

test("join recommendations require a large inner sequential scan and skip primary keys", () => {
  const orders = makeTable("orders", {
    relationOid: 101,
    columns: [makeColumn("user_id")],
  });
  const users = makeTable("users", {
    relationOid: 202,
    columns: [makeColumn("id", { isPrimaryKey: true })],
  });
  const query = "SELECT * FROM orders o JOIN users u ON o.user_id = u.id";
  const result = runAdvisor(query, [orders, users], [
    scanNode("orders", "o"),
    { ...scanNode("users", "u"), parentNodeType: "Nested Loop" },
  ], true, {
    Plan: {
      "Node Type": "Nested Loop",
      Plans: [
        { "Node Type": "Seq Scan", "Relation Name": "users", Schema: "public", Alias: "u" },
        { "Node Type": "Seq Scan", "Relation Name": "orders", Schema: "public", Alias: "o" },
      ],
    },
  }).result;
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.recommendations[0].table, "orders");
  assert.deepEqual(result.recommendations[0].columns.map((column) => column.name), ["user_id"]);
  assert.equal(users.columns[0].isPrimaryKey, true);

  const outerOnly = runAdvisor(query, [orders, users], [
    scanNode("orders", "o"),
    { ...scanNode("users", "u"), parentNodeType: "Nested Loop" },
  ], true, {
    Plan: {
      "Node Type": "Nested Loop",
      Plans: [
        { "Node Type": "Seq Scan", "Relation Name": "orders", Schema: "public", Alias: "o" },
        { "Node Type": "Index Scan", "Relation Name": "users", Schema: "public", Alias: "u" },
      ],
    },
  }).result;
  assert.equal(outerOnly.recommendations.length, 0);
});

test("small tables and missing evidence retain only structurally valid potential candidates", () => {
  const small = makeTable("users", { estimatedRows: 50, relationSizeBytes: 4096 });
  const smallResult = runAdvisor("SELECT * FROM users WHERE city = 'x'", [small], [scanNode("users", "users")]).result;
  assert.equal(smallResult.recommendations.length, 0);
  assert.equal(smallResult.potentialRecommendations.length, 1);
  assert.equal(smallResult.potentialRecommendations[0].tableEvidence.estimatedRows, 50);
  assert.equal(smallResult.potentialRecommendations[0].tableEvidence.relationSizeBytes, 4096);
  assert.match(smallResult.potentialRecommendations[0].sql, /^CREATE INDEX /);
  assert.ok(smallResult.potentialRecommendations[0].potentialReasons.some((reason) =>
    reason.code === "TABLE_BELOW_ADVISOR_THRESHOLD"
  ));
  assert.ok(smallResult.diagnostics.rejected.tableSize > 0);
  assert.ok(smallResult.diagnostics.reasons.some((reason) => reason.code === "TABLE_BELOW_ADVISOR_THRESHOLD"));

  const noStats = makeTable("users", {
    columns: [makeColumn("city", { nDistinct: null, nullFraction: null, correlation: null })],
  });
  const noStatsResult = runAdvisor("SELECT * FROM users WHERE city = 'x'", [noStats], [], false).result;
  assert.equal(noStatsResult.recommendations.length, 0);
  assert.equal(noStatsResult.potentialRecommendations.length, 1);
  assert.equal(noStatsResult.potentialRecommendations[0].plannerStatistics[0].available, false);
  assert.equal(noStatsResult.potentialRecommendations[0].plannerStatistics[0].nDistinct, null);
  assert.ok(noStatsResult.potentialRecommendations[0].potentialReasons.some((reason) =>
    reason.code === "MISSING_PLANNER_STATISTICS"
  ));
  assert.ok(noStatsResult.potentialRecommendations[0].potentialReasons.some((reason) =>
    reason.code === "INSUFFICIENT_PLAN_EVIDENCE"
  ));
  assert.ok(noStatsResult.diagnostics.rejected.incompleteStatistics > 0);
  assert.ok(noStatsResult.diagnostics.reasons.some((reason) => reason.code === "INSUFFICIENT_PLAN_EVIDENCE"));
});

test("small primary-key lookups report existing coverage rather than an unexplained zero", () => {
  const table = makeTable("users", {
    estimatedRows: 30,
    relationSizeBytes: 4096,
    columns: [makeColumn("id", { isPrimaryKey: true, nDistinct: null, nullFraction: null })],
  });
  const { result } = runAdvisor("SELECT * FROM users WHERE id = 1", [table], [], false);

  assert.equal(result.recommendations.length, 0);
  assert.equal(result.potentialRecommendations.length, 0);
  assert.equal(result.suppressedRecommendations.length, 1);
  assert.deepEqual(result.suppressedRecommendations[0].coveredBy, ["users_pkey"]);
  assert.ok(result.diagnostics.reasons.some((reason) => reason.code === "EXISTING_INDEX_COVERAGE"));
});

test("composite candidates respect left-prefix order and filter-range-sort shape", () => {
  const orderItems = makeTable("order_items", {
    columns: [makeColumn("product_id"), makeColumn("order_id")],
    indexes: [{
      name: "order_items_order_id_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isPartial: false,
      columns: [{ name: "order_id", direction: "ASC" }],
    }],
  });
  const orderItemsResult = runAdvisor(
    "SELECT * FROM order_items WHERE product_id = 1 AND order_id = 2",
    [orderItems]
  ).result;
  assert.equal(orderItemsResult.recommendations.length, 1);
  assert.deepEqual(orderItemsResult.recommendations[0].columns.map((column) => column.name), ["product_id", "order_id"]);
  assert.equal(orderItemsResult.recommendations[0].coverage.status, "NOT_COVERED");

  const products = makeTable("products", {
    columns: [
      makeColumn("category", { dataType: "text" }),
      makeColumn("price", { dataType: "numeric" }),
    ],
  });
  const productResult = runAdvisor(
    "SELECT id, product_name, price FROM products WHERE category = 'Electronics' AND price > 1000 ORDER BY price DESC LIMIT 20",
    [products],
    [{ nodeType: "Sort", sortKey: ["price DESC"] }]
  ).result;
  assert.ok(productResult.recommendations.some((recommendation) =>
    recommendation.columns.map((column) => column.name).join(",") === "category,price"
  ));
});

test("small composite candidates keep ordered keys, deduplicate patterns, and respect left-prefix coverage", () => {
  const smallItems = makeTable("order_items", {
    estimatedRows: 5,
    relationSizeBytes: 24576,
    columns: [makeColumn("product_id"), makeColumn("order_id")],
    indexes: [],
  });
  const potential = runAdvisor(
    "SELECT * FROM order_items WHERE product_id = 1 AND order_id = 2",
    [smallItems]
  ).result;
  assert.equal(potential.recommendations.length, 0);
  assert.equal(potential.potentialRecommendations.length, 1);
  assert.deepEqual(potential.potentialRecommendations[0].columns.map((column) => column.name), [
    "product_id",
    "order_id",
  ]);
  assert.equal(potential.potentialRecommendations[0].queryPattern.length, 2);

  const coveredItems = makeTable("order_items", {
    columns: [makeColumn("product_id"), makeColumn("order_id")],
    indexes: [{
      name: "order_items_product_order_idx",
      method: "btree",
      isValid: true,
      isReady: true,
      isLive: true,
      isPartial: false,
      columns: [{ name: "product_id" }, { name: "order_id" }],
    }],
  });
  const covered = runAdvisor(
    "SELECT * FROM order_items WHERE product_id = 1",
    [coveredItems]
  ).result;
  assert.equal(covered.potentialRecommendations.length, 0);
  assert.equal(covered.suppressedRecommendations.length, 1);
  assert.deepEqual(covered.suppressedRecommendations[0].coveredBy, ["order_items_product_order_idx"]);
});

test("duplicate candidate patterns do not inflate generated or promotion-blocker counts", () => {
  const result = runAdvisor(
    "SELECT * FROM users WHERE city = 'Paris' AND city = 'Rome'",
    [makeTable("users", {
      estimatedRows: 20,
      relationSizeBytes: 2048,
      columns: [makeColumn("city", { nDistinct: null, nullFraction: null })],
    })]
  ).result;

  assert.equal(result.potentialRecommendations.length, 1);
  assert.equal(result.recommendations.length, 0);
  assert.equal(result.diagnostics.candidatesGenerated, 1);
  assert.equal(result.diagnostics.candidatesConsidered, 1);
  assert.equal(result.diagnostics.rejected.tableSize, 1);
  assert.equal(result.diagnostics.rejected.insufficientPlanEvidence, 1);
});

test("foreign-key filter flows from extraction through plan and coverage diagnostics", () => {
  const orders = makeTable("orders", {
    columns: [
      makeColumn("id", { isPrimaryKey: true, isUniqueConstraintMember: true, nDistinct: -1 }),
      makeColumn("user_id", { nDistinct: 5000 }),
      makeColumn("order_date", { dataType: "date" }),
      makeColumn("total_amount", { dataType: "numeric" }),
    ],
  });
  const query = "SELECT id, user_id, order_date, total_amount FROM orders WHERE user_id = 1";
  const { parsed, result } = runAdvisor(query, [orders], [
    scanNode("orders", "orders", { planRows: 100 }),
  ]);

  assert.equal(parsed.filters[0].column.parts[0], "user_id");
  assert.equal(parsed.filters[0].operation, "=");
  assert.equal(result.diagnostics.patternsExtracted.filters, 1);
  assert.equal(result.diagnostics.candidatesGenerated, 1);
  assert.equal(result.diagnostics.suppressedByExistingIndexes, 0);
  assert.equal(result.recommendations.length, 1);
  assert.deepEqual(result.recommendations[0].columns.map((column) => column.name), ["user_id"]);
  assert.ok(result.recommendations[0].evidence.some((item) => /sequential scan/.test(item)));
  assert.equal(result.recommendations[0].coverage.status, "NOT_COVERED");
});

test("response classifications stay separate and summary counts match returned arrays", () => {
  const recommended = runAdvisor(
    "SELECT * FROM users WHERE city = 'Paris'",
    [makeTable("users")],
    [scanNode("users", "users", { planRows: 100 })]
  ).result;
  assert.equal(recommended.recommendations.length, 1);
  assert.deepEqual(recommended.potentialRecommendations, []);
  assert.equal(recommended.classificationSummary.recommendedCount, recommended.recommendations.length);
  assert.equal(recommended.classificationSummary.potentialCount, recommended.potentialRecommendations.length);
  assert.equal(recommended.summary.recommendationsCount, recommended.recommendations.length);
  assert.equal(recommended.summary.potentialRecommendationsCount, recommended.potentialRecommendations.length);

  const potential = runAdvisor(
    "SELECT * FROM users WHERE city = 'Paris'",
    [makeTable("users", { estimatedRows: 20, relationSizeBytes: 2048 })]
  ).result;
  assert.equal(potential.recommendations.length, 0);
  assert.equal(potential.potentialRecommendations.length, 1);
  assert.equal(potential.classificationSummary.potentialCount, potential.potentialRecommendations.length);
  assert.equal(potential.summary.potentialRecommendationsCount, potential.potentialRecommendations.length);
  assert.equal(potential.classificationSummary.suppressedCount, potential.suppressedRecommendations.length);
});

test("metadata can support a low-confidence candidate when EXPLAIN is unavailable", () => {
  const table = makeTable("users");
  const { result } = runAdvisor("SELECT * FROM users WHERE city = 'x'", [table], [], false);
  assert.equal(result.recommendations.length, 1);
  assert.equal(result.recommendations[0].confidence, "low");
  assert.ok(result.recommendations[0].caveats.some((caveat) => /plan was unavailable/.test(caveat)));
});

test("sort and group candidates rely on matching plan evidence", () => {
  const table = makeTable("orders");
  const noSort = runAdvisor("SELECT * FROM orders ORDER BY order_date DESC LIMIT 10", [table]).result;
  assert.equal(noSort.recommendations.length, 0);

  const sorted = runAdvisor(
    "SELECT * FROM orders ORDER BY order_date DESC LIMIT 10",
    [table],
    [{ nodeType: "Sort", sortKey: ["order_date DESC"] }]
  ).result;
  assert.equal(sorted.recommendations[0].operations.includes("ORDER BY"), true);

  const grouped = runAdvisor(
    "SELECT user_id, count(*) FROM orders GROUP BY user_id",
    [table],
    [{ nodeType: "Sort", sortKey: ["user_id"] }]
  ).result;
  assert.equal(grouped.recommendations[0].operations[0], "GROUP BY");
});

test("ambiguous columns and duplicate table names across schemas are not guessed", () => {
  const publicOrders = makeTable("public.orders", { relationOid: 101 });
  const salesOrders = makeTable("sales.orders", { relationOid: 202 });
  const ambiguous = runAdvisor(
    "SELECT * FROM public.orders p JOIN sales.orders s ON p.id = s.id WHERE id = 1",
    [publicOrders, salesOrders]
  );
  assert.ok(ambiguous.result.warnings.some((warning) => /unambiguously/.test(warning)));
  assert.equal(ambiguous.result.recommendations.length, 0);

  const resolved = runAdvisor(
    "SELECT * FROM public.orders p JOIN sales.orders s ON p.id = s.id WHERE s.city = 'Paris'",
    [publicOrders, salesOrders]
  ).result;
  assert.equal(resolved.recommendations.length, 1);
  assert.equal(resolved.recommendations[0].schema, "sales");
});

test("unresolved columns do not generate potential SQL", () => {
  const result = runAdvisor(
    "SELECT * FROM users WHERE missing_column = 1",
    [makeTable("users")]
  ).result;
  assert.deepEqual(result.recommendations, []);
  assert.deepEqual(result.potentialRecommendations, []);
  assert.ok(result.diagnostics.rejected.ambiguousColumns > 0);
});

test("unsupported index columns do not generate CREATE INDEX SQL", () => {
  const result = runAdvisor(
    "SELECT * FROM users WHERE json_value = 1",
    [makeTable("users", {
      columns: [makeColumn("json_value", { hasBtreeOpclass: false, defaultBtreeOpclass: null })],
    })]
  ).result;
  assert.deepEqual(result.recommendations, []);
  assert.deepEqual(result.potentialRecommendations, []);
  assert.equal(result.diagnostics.candidatesGenerated, 0);
  assert.equal(result.diagnostics.rejected.unsupportedColumn, 1);
});

test("positive, negative, and zero n_distinct values retain their PostgreSQL meaning", () => {
  assert.equal(estimateDistinct({ nDistinct: -0.25 }, 1000), 250);
  assert.equal(estimateDistinct({ nDistinct: 20 }, 1000), 20);
  assert.equal(estimateDistinct({ nDistinct: 0 }, 1000), 0);
  assert.equal(estimateDistinct({ nDistinct: null }, 1000), null);
});

test("metadata retrieval batches relations, columns, and indexes safely", async () => {
  const calls = [];
  const pool = {
    async query(sql, values) {
      calls.push({ sql, values });
      if (calls.length === 1) {
        return { rows: [{
          relation_reference: "public.users",
          relation_oid: "42",
          schema_name: "public",
          table_name: "users",
          relation_kind: "r",
          estimated_rows: "10000",
          relation_size_bytes: "8192",
        }] };
      }
      if (calls.length === 2) {
        return { rows: [{
          relation_oid: "42",
          column_name: "id",
          data_type: "integer",
          is_nullable: false,
          ordinal_position: 1,
          is_primary_key: true,
          is_unique_constraint_member: true,
          has_btree_opclass: true,
          default_btree_opclass: "pg_catalog.int4_ops",
          column_collation: null,
          n_distinct: -1,
          null_frac: 0,
          correlation: 1,
        }] };
      }
      if (calls.length === 3) {
        return { rows: [{
          relation_oid: "42",
          column_name: "id",
          n_distinct: -0.75,
          null_frac: 0,
          correlation: 1,
        }] };
      }
      if (calls.length === 4) {
        return { rows: [{
          index_oid: "52",
          relation_oid: "42",
          index_name: "users_pkey",
          index_schema: "public",
          table_name: "users",
          table_schema: "public",
          index_method: "btree",
          is_unique: true,
          is_primary: true,
          is_valid: true,
          is_ready: true,
          is_live: true,
          is_partial: false,
          has_expression: false,
          predicate: null,
          expression_definition: null,
          index_definition: "CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id)",
          index_size_bytes: "8192",
          key_column_count: 1,
          attribute_count: 2,
          attribute_position: 1,
          is_key_column: true,
          column_name: "id",
          attribute_definition: "id",
          operator_class_schema: "pg_catalog",
          operator_class_name: "int4_ops",
          operator_class_default: true,
          collation_schema: null,
          collation_name: null,
          is_descending: false,
          nulls_first: false,
        }, {
          index_oid: "52",
          relation_oid: "42",
          index_name: "users_pkey",
          index_schema: "public",
          table_name: "users",
          table_schema: "public",
          index_method: "btree",
          is_unique: true,
          is_primary: true,
          is_valid: true,
          is_ready: true,
          is_live: true,
          is_partial: false,
          has_expression: false,
          predicate: null,
          expression_definition: null,
          index_definition: "CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id) INCLUDE (username)",
          index_size_bytes: "8192",
          key_column_count: 1,
          attribute_count: 2,
          attribute_position: 2,
          is_key_column: false,
          column_name: "username",
          attribute_definition: "username",
          operator_class_schema: null,
          operator_class_name: null,
          operator_class_default: null,
          collation_schema: null,
          collation_name: null,
          is_descending: false,
          nulls_first: false,
        }] };
      }
      return { rows: [{ index_oid: "52", idx_scan: "10", idx_tup_read: "20", idx_tup_fetch: "15" }] };
    },
  };
  const metadata = await getIndexAdvisorMetadata(pool, [
    { relationReference: "public.users" },
    { relationReference: "public.users" },
  ]);
  const users = metadata.get("public.users");

  assert.equal(calls.length, 5);
  assert.deepEqual(calls[0].values, [["public.users"]]);
  assert.match(calls[0].sql, /to_regclass/);
  assert.match(calls[2].sql, /FROM pg_stats/);
  assert.equal(users.estimatedRows, 10000);
  assert.equal(users.columns[0].isPrimaryKey, true);
  assert.equal(users.columns[0].nDistinct, -0.75);
  assert.equal(users.columns[0].nullFraction, 0);
  assert.equal(metadata.columnStatisticsAvailable, true);
  assert.equal(metadata.columnStatisticsStatus, "available");
  assert.equal(users.indexes[0].columns[0].name, "id");
  assert.equal(users.indexes[0].keyColumns.length, 1);
  assert.equal(users.indexes[0].includeColumns[0].name, "username");
  assert.equal(users.indexes[0].sizeBytes, 8192);
  assert.equal(users.indexes[0].idxScan, 10);
  assert.equal(metadata.indexUsageAvailable, true);
});

test("planner statistics follow relation descendant scope and preserve valid zero values", async () => {
  let callCount = 0;
  const queries = [];
  const pool = {
    async query(sql) {
      callCount += 1;
      queries.push(sql);
      if (callCount === 1) {
        return { rows: [
          {
            relation_reference: "public.orders",
            relation_oid: "42",
            schema_name: "public",
            table_name: "orders",
            relation_kind: "r",
            has_descendants: true,
            estimated_rows: "4",
            relation_size_bytes: "40960",
          },
          {
            relation_reference: "sales.orders",
            relation_oid: "43",
            schema_name: "sales",
            table_name: "orders",
            relation_kind: "r",
            has_descendants: false,
            estimated_rows: "4",
            relation_size_bytes: "24576",
          },
          {
            relation_reference: "inventory.products",
            relation_oid: "44",
            schema_name: "inventory",
            table_name: "products",
            relation_kind: "p",
            has_descendants: true,
            estimated_rows: "5",
            relation_size_bytes: "24576",
          },
        ] };
      }
      if (callCount === 2) {
        return { rows: ["42", "43", "44"].map((relation_oid) => ({
          relation_oid,
          column_name: "user_id",
          data_type: "integer",
          is_nullable: false,
          ordinal_position: 1,
          is_primary_key: false,
          is_unique_constraint_member: false,
          has_btree_opclass: true,
          default_btree_opclass: "pg_catalog.int4_ops",
          column_collation: null,
        })) };
      }
      if (callCount === 3) {
        return { rows: [
          { relation_oid: "42", column_name: "user_id", inherited_statistics: true, n_distinct: -0.75, null_frac: 0, correlation: 0 },
          { relation_oid: "42", column_name: "user_id", inherited_statistics: false, n_distinct: 0.5, null_frac: 0.5, correlation: 0 },
          { relation_oid: "43", column_name: "user_id", inherited_statistics: true, n_distinct: 0.9, null_frac: 0.9, correlation: 0 },
          { relation_oid: "43", column_name: "user_id", inherited_statistics: false, n_distinct: 0, null_frac: 0.25, correlation: 0 },
          { relation_oid: "44", column_name: "user_id", inherited_statistics: true, n_distinct: -0.8, null_frac: 0.1, correlation: 0 },
          { relation_oid: "44", column_name: "user_id", inherited_statistics: false, n_distinct: 0.25, null_frac: 0.8, correlation: 0 },
        ] };
      }
      return { rows: [] };
    },
  };
  const metadata = await getIndexAdvisorMetadata(pool, [
    { relationReference: "public.orders" },
    { relationReference: "sales.orders" },
    { relationReference: "inventory.products" },
  ]);

  assert.match(queries[2], /statistics\.schemaname/);
  assert.match(queries[0], /FROM pg_inherits/);
  assert.equal(metadata.get("public.orders").columns[0].nDistinct, -0.75);
  assert.equal(metadata.get("public.orders").columns[0].nullFraction, 0);
  assert.equal(metadata.get("sales.orders").columns[0].nDistinct, 0);
  assert.equal(metadata.get("sales.orders").columns[0].nullFraction, 0.25);
  assert.equal(metadata.get("public.orders").hasDescendants, true);
  assert.equal(metadata.get("sales.orders").hasDescendants, false);
  assert.equal(metadata.get("inventory.products").relationKind, "p");
  assert.equal(metadata.get("inventory.products").columns[0].nDistinct, -0.8);
  assert.equal(metadata.get("sales.orders").statisticsAvailability, "available");
  assert.equal(metadata.columnStatisticsStatus, "available");
});

test("index usage-statistics failure is optional and reported without losing metadata", async () => {
  let callCount = 0;
  const pool = {
    async query() {
      callCount += 1;
      if (callCount === 1) {
        return { rows: [{
          relation_reference: "users",
          relation_oid: "42",
          schema_name: "public",
          table_name: "users",
          relation_kind: "r",
          estimated_rows: "10000",
          relation_size_bytes: "8192",
        }] };
      }
      if (callCount === 2) {
        return { rows: [{
          relation_oid: "42",
          column_name: "id",
          data_type: "integer",
          is_nullable: false,
          ordinal_position: 1,
          is_primary_key: false,
          is_unique_constraint_member: false,
          has_btree_opclass: true,
          default_btree_opclass: "pg_catalog.int4_ops",
          column_collation: null,
          n_distinct: 100,
          null_frac: 0,
          correlation: 0,
        }] };
      }
      if (callCount === 3) return { rows: [] };
      if (callCount === 4) return { rows: [] };
      throw new Error("statistics permission denied");
    },
  };
  const metadata = await getIndexAdvisorMetadata(pool, [{ relationReference: "users" }]);
  assert.equal(metadata.get("users").columns.length, 1);
  assert.equal(metadata.indexUsageAvailable, false);
  assert.match(metadata.indexUsageWarnings[0], /usage statistics are unavailable/);
});

test("planner statistics failures do not discard table and column metadata", async () => {
  let callCount = 0;
  const pool = {
    async query() {
      callCount += 1;
      if (callCount === 1) {
        return { rows: [{
          relation_reference: "users",
          relation_oid: "42",
          schema_name: "public",
          table_name: "users",
          relation_kind: "r",
          estimated_rows: "5000",
          relation_size_bytes: "32768",
        }] };
      }
      if (callCount === 2) {
        return { rows: [{
          relation_oid: "42",
          column_name: "city",
          data_type: "text",
          is_nullable: true,
          ordinal_position: 1,
          is_primary_key: false,
          is_unique_constraint_member: false,
          has_btree_opclass: true,
          default_btree_opclass: "pg_catalog.text_ops",
          column_collation: "pg_catalog.default",
        }] };
      }
      if (callCount === 3) throw new Error("pg_stats permission denied");
      if (callCount === 4) return { rows: [] };
      return { rows: [] };
    },
  };
  const metadata = await getIndexAdvisorMetadata(pool, [{ relationReference: "users" }]);

  assert.equal(metadata.get("users").columns[0].name, "city");
  assert.equal(metadata.get("users").columns[0].nDistinct, null);
  assert.equal(metadata.columnStatisticsAvailable, false);
  assert.match(metadata.columnStatisticsWarnings[0], /metadata remain available/);
});

test("metadata absence and retrieval errors remain explicit", async () => {
  const missing = await getIndexAdvisorMetadata({ query: async () => ({ rows: [] }) }, [
    { relationReference: "missing_table" },
  ]);
  assert.equal(missing.size, 0);
  await assert.rejects(
    () => getIndexAdvisorMetadata({ query: async () => { throw new Error("metadata failed"); } }, [
      { relationReference: "users" },
    ]),
    /metadata failed/
  );
});

test("the advisor reuses the existing read-only SQL validation gate", async () => {
  await assert.rejects(
    () => recommendIndexesForConnection("user", "connection", "DROP TABLE users"),
    /Only SELECT statements and read-only CTEs are allowed/
  );
});
