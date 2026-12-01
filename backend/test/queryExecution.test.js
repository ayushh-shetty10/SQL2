const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateQuery,
  MAX_RESULT_ROWS,
  STATEMENT_TIMEOUT_MS,
  mapPostgresError,
} = require("../src/services/queryExecution");

test("allows SELECT statements", () => {
  assert.equal(validateQuery("SELECT * FROM users LIMIT 10"), "SELECT * FROM users LIMIT 10");
});

test("allows read-only CTEs", () => {
  const query = "WITH active_users AS (SELECT * FROM users) SELECT * FROM active_users";
  assert.equal(validateQuery(query), query);
});

test("allows a trailing semicolon", () => {
  assert.equal(validateQuery("SELECT 1;"), "SELECT 1");
});

test("rejects multiple statements", () => {
  assert.throws(
    () => validateQuery("SELECT 1; SELECT 2"),
    /Only one SQL statement/
  );
});

test("rejects write and administrative statements", () => {
  const forbidden = [
    "INSERT INTO users(name) VALUES ('Ada')",
    "UPDATE users SET name = 'Ada'",
    "DELETE FROM users",
    "DROP TABLE users",
    "ALTER TABLE users ADD COLUMN active boolean",
    "CREATE TABLE users(id integer)",
    "TRUNCATE users",
    "GRANT SELECT ON users TO public",
  ];

  for (const query of forbidden) {
    assert.throws(() => validateQuery(query), /read-only CTEs/);
  }
});

test("ignores keywords inside comments and string literals", () => {
  assert.equal(
    validateQuery("SELECT 'DROP TABLE users' AS label /* DELETE FROM users */"),
    "SELECT 'DROP TABLE users' AS label /* DELETE FROM users */"
  );
});

test("rejects data-modifying CTEs", () => {
  assert.throws(
    () => validateQuery("WITH removed AS (DELETE FROM users RETURNING *) SELECT * FROM removed"),
    /read-only CTEs/
  );
});

test("rejects empty and oversized queries", () => {
  assert.throws(() => validateQuery("  "), /Query is required/);
  assert.throws(() => validateQuery("SELECT '" + "x".repeat(50001)), /must not exceed/);
});

test("passes malformed SQL to PostgreSQL for authoritative syntax validation", () => {
  const malformed = [
    "SELECT",
    "SELECT FROM",
    "SELECT * FROM",
    "SELECT WHERE",
    "SELECT 1 FROM",
    "SELECT (",
    "SELECT * FORM users",
    "SELECT 1 WHERE 1 = 1",
  ];

  for (const query of malformed) {
    assert.doesNotThrow(() => validateQuery(query));
  }

  assert.equal(validateQuery("SELECT 1 AS value"), "SELECT 1 AS value");
  assert.equal(validateQuery("WITH active AS (SELECT 1) SELECT * FROM active"), "WITH active AS (SELECT 1) SELECT * FROM active");
});

test("maps PostgreSQL syntax and timeout errors safely", () => {
  const syntaxError = { code: "42601", message: "syntax error at or near FROM" };
  const timeoutError = { code: "57014", message: "canceling statement due to statement timeout" };

  assert.equal(mapPostgresError(syntaxError).statusCode, 400);
  assert.match(mapPostgresError(syntaxError).message, /syntax error/);
  assert.equal(mapPostgresError(timeoutError).statusCode, 504);
  assert.match(mapPostgresError(timeoutError).message, /statement timeout/);
});

test("uses bounded row and timeout constants", () => {
  assert.equal(MAX_RESULT_ROWS, 1000);
  assert.equal(STATEMENT_TIMEOUT_MS, 5000);
});
