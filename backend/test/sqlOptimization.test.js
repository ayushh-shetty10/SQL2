const test = require("node:test");
const assert = require("node:assert/strict");
const {
  orEqualityToIn,
  redundantDistinctRemoval,
  parseEqualityPredicate,
} = require("../src/services/sqlOptimization/sqlRewriteRules");
const {
  optimizeSql,
  applyOptimizationRules,
} = require("../src/services/sqlOptimization/sqlRewriteEngine");
const {
  parseSimpleDistinctRelation,
} = require("../src/services/sqlOptimization/distinctMetadata");

const orFinding = [{ id: "OR_FILTER_PREDICATE" }];

test("OR equality chains convert to IN for two and multiple values", () => {
  const two = orEqualityToIn("SELECT id FROM users WHERE status = 'active' OR status = 'pending'", orFinding);
  assert.equal(two.applied, true);
  assert.match(two.optimizedSql, /WHERE status IN \('active', 'pending'\)/);

  const many = orEqualityToIn("SELECT id FROM users WHERE status = 'active' OR status = 'pending' OR status = 'processing'", orFinding);
  assert.equal(many.applied, true);
  assert.match(many.optimizedSql, /status IN \('active', 'pending', 'processing'\)/);
});

test("qualified columns and quoted identifiers remain supported safely", () => {
  const qualified = orEqualityToIn("SELECT id FROM users u WHERE u.status = 'active' OR u.status = 'pending'", orFinding);
  assert.equal(qualified.applied, true);
  assert.match(qualified.optimizedSql, /u\.status IN/);

  const quoted = orEqualityToIn('SELECT id FROM "users" WHERE "status" = \'active\' OR "status" = \'pending\'', orFinding);
  assert.equal(quoted.applied, true);
  assert.match(quoted.optimizedSql, /"status" IN/);
});

test("string literals containing OR and comments do not confuse detection", () => {
  const literal = orEqualityToIn("SELECT id FROM users WHERE name = 'OR' OR name = 'AND'", orFinding);
  assert.equal(literal.applied, true);

  const commented = orEqualityToIn("SELECT id FROM users WHERE status = 'active' OR status = 'pending' /* OR status = 'x' */", orFinding);
  assert.equal(commented.applied, true);
  assert.match(commented.optimizedSql, /\/\* OR status = 'x' \*\//);
});

test("different columns, mixed AND/OR, functions, subqueries, casts, and parameters are skipped", () => {
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status = 'active' OR role = 'admin'", orFinding).applied, false);
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status = 'active' OR role = 'admin' AND enabled = true", orFinding).applied, false);
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE LOWER(status) = 'active' OR LOWER(status) = 'pending'", orFinding).applied, false);
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status = 'active' OR EXISTS (SELECT 1)", orFinding).applied, false);
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status::text = 'active' OR status::text = 'pending'", orFinding).applied, false);
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status = $1 OR status = $2", orFinding).applied, false);
});

test("NULL mixed chains are skipped and equality parser rejects ambiguous values", () => {
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status = NULL OR status = 'active'", orFinding).applied, false);
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status = NULL OR status = NULL", orFinding).applied, false);
  assert.equal(parseEqualityPredicate("status = 'active'::text"), null);
});

test("nested parentheses and no OR finding are skipped", () => {
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE (status = 'active' OR status = 'pending')", orFinding).applied, false);
  assert.equal(orEqualityToIn("SELECT * FROM users WHERE status = 'active' OR status = 'pending'", []).applied, false);
});

test("DISTINCT removal only applies with explicit supported metadata", () => {
  const supported = redundantDistinctRemoval(
    "SELECT DISTINCT id, name FROM users u WHERE u.active = true",
    { supported: true, primaryKeyColumns: ["id"] }
  );
  assert.equal(supported.applied, true);
  assert.match(supported.optimizedSql, /^SELECT id, name/);

  assert.equal(redundantDistinctRemoval("SELECT DISTINCT id FROM users", null).applied, false);
  assert.equal(redundantDistinctRemoval("SELECT DISTINCT ON (id) id FROM users", { supported: true, primaryKeyColumns: ["id"] }).applied, false);
});

test("distinct relation parser requires one identifiable base table", () => {
  assert.equal(parseSimpleDistinctRelation("SELECT DISTINCT id FROM users u")?.relationName, "users");
  assert.equal(parseSimpleDistinctRelation("SELECT DISTINCT u.id FROM public.users u")?.schemaName, "public");
  assert.equal(parseSimpleDistinctRelation("SELECT DISTINCT u.id FROM users u JOIN accounts a ON u.account_id = a.id"), null);
  assert.equal(parseSimpleDistinctRelation("SELECT DISTINCT ON (id) id FROM users"), null);
  assert.equal(parseSimpleDistinctRelation("SELECT DISTINCT id FROM users GROUP BY id"), null);
});

test("engine is deterministic and preserves original SQL without safe rewrites", () => {
  const original = "SELECT * FROM users WHERE role = 'admin' OR role = 'owner'";
  const first = optimizeSql(original, [{ id: "OR_FILTER_PREDICATE" }], null);
  const second = optimizeSql(original, [{ id: "OR_FILTER_PREDICATE" }], null);

  assert.deepEqual(first, second);
  assert.equal(first.originalQuery, original);
  assert.match(first.optimizedQuery, /role IN/);
  assert.equal(first.isOptimized, true);
  assert.equal(first.summary.totalApplied, 1);
});

test("no applicable transformation returns original SQL unchanged", () => {
  const original = "SELECT COUNT(*) FROM users";
  const result = optimizeSql(original, [], null);
  assert.equal(result.originalQuery, original);
  assert.equal(result.optimizedQuery, original);
  assert.equal(result.isOptimized, false);
  assert.equal(result.optimizationStatus, "unchanged");
});

test("validation failure discards partial rewrites and returns original SQL", () => {
  const original = "SELECT * FROM users WHERE status = 'active' OR status = 'pending'; SELECT 2";
  const result = optimizeSql(original, [{ id: "OR_FILTER_PREDICATE" }], null);
  assert.equal(result.optimizedQuery, original);
  assert.equal(result.isOptimized, false);
  assert.equal(result.optimizationStatus, "validation_failed");
  assert.equal(result.appliedTransformations.length, 0);
});

test("conflicting or duplicate transformations are not duplicated", () => {
  const original = "SELECT id FROM users WHERE status = 'active' OR status = 'pending'";
  const pipeline = applyOptimizationRules(original, [
    { id: "OR_FILTER_PREDICATE" },
    { id: "OR_FILTER_PREDICATE" },
  ], null);

  assert.equal(pipeline.applied.length, 1);
  assert.equal(new Set(pipeline.applied.map((item) => item.ruleId)).size, 1);
});
