const { withSavedPostgresConnection } = require("./postgresConnection");

const throwNotFound = (message) => {
  const error = new Error(message);
  error.statusCode = 404;
  throw error;
};

const quoteIdentifier = (identifier) => `"${identifier.replace(/"/g, '""')}"`;

const assertSchemaExists = async (pool, schema) => {
  const result = await pool.query(
    `SELECT schema_name
     FROM information_schema.schemata
     WHERE schema_name = $1
       AND schema_name NOT IN ('pg_catalog', 'information_schema')
       AND schema_name NOT LIKE 'pg_%'`,
    [schema]
  );

  if (result.rowCount === 0) {
    throwNotFound("Schema not found");
  }
};

const assertTableExists = async (pool, schema, tableName) => {
  const result = await pool.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = $1
       AND table_name = $2
         AND table_schema NOT IN ('pg_catalog', 'information_schema')
         AND table_schema NOT LIKE 'pg_%'
       AND table_type IN ('BASE TABLE', 'VIEW')`,
    [schema, tableName]
  );

  if (result.rowCount === 0) {
    throwNotFound("Table or view not found in the selected schema");
  }
};

const getSchemas = (userId, connectionId) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    const result = await pool.query(
      `SELECT schema_name
       FROM information_schema.schemata
       WHERE schema_name NOT IN ('pg_catalog', 'information_schema')
         AND schema_name NOT LIKE 'pg_%'
       ORDER BY schema_name`
    );
    return result.rows.map((row) => row.schema_name);
  });

const getTables = (userId, connectionId, schema) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    await assertSchemaExists(pool, schema);

    const result = await pool.query(
      `SELECT table_schema AS schema_name,
              table_name,
              CASE table_type WHEN 'VIEW' THEN 'view' ELSE 'table' END AS object_type
       FROM information_schema.tables
       WHERE table_schema = $1
         AND table_type IN ('BASE TABLE', 'VIEW')
         AND table_schema NOT IN ('pg_catalog', 'information_schema')
         AND table_schema NOT LIKE 'pg_%'
       ORDER BY table_name`,
      [schema]
    );
    return result.rows;
  });

const getColumns = (userId, connectionId, schema, tableName) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    await assertTableExists(pool, schema, tableName);

    const result = await pool.query(
      `SELECT column_info.column_name,
              format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
              column_info.data_type AS information_schema_type,
              column_info.udt_name,
              (column_info.is_nullable = 'YES') AS is_nullable,
              COALESCE(pg_get_expr(defaults.adbin, defaults.adrelid), column_info.column_default) AS column_default,
              column_info.character_maximum_length,
              column_info.numeric_precision,
              column_info.numeric_scale,
              (column_info.is_generated <> 'NEVER') AS is_generated,
              (column_info.is_identity = 'YES') AS is_identity
       FROM information_schema.columns AS column_info
       JOIN pg_namespace AS namespace
         ON namespace.nspname = column_info.table_schema
       JOIN pg_class AS relation
         ON relation.relnamespace = namespace.oid
        AND relation.relname = column_info.table_name
       JOIN pg_attribute AS attribute
         ON attribute.attrelid = relation.oid
        AND attribute.attname = column_info.column_name
        AND attribute.attnum > 0
        AND NOT attribute.attisdropped
       LEFT JOIN pg_attrdef AS defaults
         ON defaults.adrelid = relation.oid
        AND defaults.adnum = attribute.attnum
       WHERE column_info.table_schema = $1
         AND column_info.table_name = $2
       ORDER BY column_info.ordinal_position`,
      [schema, tableName]
    );
    return result.rows;
  });

const getConstraints = (userId, connectionId, schema, tableName) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    await assertTableExists(pool, schema, tableName);

    const result = await pool.query(
      `SELECT constraint_row.conname AS constraint_name,
              CASE constraint_row.contype
                WHEN 'p' THEN 'PRIMARY KEY'
                WHEN 'f' THEN 'FOREIGN KEY'
                WHEN 'u' THEN 'UNIQUE'
                WHEN 'c' THEN 'CHECK'
              END AS constraint_type,
              ARRAY(
                SELECT source_attribute.attname
                FROM unnest(constraint_row.conkey) WITH ORDINALITY AS source_key(attnum, position)
                JOIN pg_attribute AS source_attribute
                  ON source_attribute.attrelid = constraint_row.conrelid
                 AND source_attribute.attnum = source_key.attnum
                ORDER BY source_key.position
              ) AS columns,
              referenced_namespace.nspname AS referenced_schema,
              referenced_relation.relname AS referenced_table,
              ARRAY(
                SELECT referenced_attribute.attname
                FROM unnest(constraint_row.confkey) WITH ORDINALITY AS referenced_key(attnum, position)
                JOIN pg_attribute AS referenced_attribute
                  ON referenced_attribute.attrelid = constraint_row.confrelid
                 AND referenced_attribute.attnum = referenced_key.attnum
                ORDER BY referenced_key.position
              ) AS referenced_columns,
              pg_get_constraintdef(constraint_row.oid, true) AS definition
       FROM pg_constraint AS constraint_row
       JOIN pg_class AS relation
         ON relation.oid = constraint_row.conrelid
       JOIN pg_namespace AS namespace
         ON namespace.oid = relation.relnamespace
       LEFT JOIN pg_class AS referenced_relation
         ON referenced_relation.oid = constraint_row.confrelid
       LEFT JOIN pg_namespace AS referenced_namespace
         ON referenced_namespace.oid = referenced_relation.relnamespace
       WHERE namespace.nspname = $1
         AND relation.relname = $2
         AND constraint_row.contype IN ('p', 'f', 'u', 'c')
       ORDER BY constraint_row.conname`,
      [schema, tableName]
    );
    return result.rows;
  });

const getIndexes = (userId, connectionId, schema, tableName) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    await assertTableExists(pool, schema, tableName);

    const result = await pool.query(
      `SELECT index_relation.relname AS index_name,
              pg_get_indexdef(index_data.indexrelid) AS definition,
              index_data.indisunique AS is_unique,
              index_data.indisprimary AS is_primary,
              access_method.amname AS method,
              ARRAY(
                SELECT pg_get_indexdef(index_data.indexrelid, key_position.position, true)
                FROM generate_series(1, index_data.indnkeyatts) AS key_position(position)
                ORDER BY key_position.position
              ) AS columns
       FROM pg_index AS index_data
       JOIN pg_class AS table_relation
         ON table_relation.oid = index_data.indrelid
       JOIN pg_namespace AS namespace
         ON namespace.oid = table_relation.relnamespace
       JOIN pg_class AS index_relation
         ON index_relation.oid = index_data.indexrelid
       JOIN pg_am AS access_method
         ON access_method.oid = index_relation.relam
       WHERE namespace.nspname = $1
         AND table_relation.relname = $2
       ORDER BY index_relation.relname`,
      [schema, tableName]
    );
    return result.rows;
  });

const getRows = (userId, connectionId, schema, tableName, { limit = 20, offset = 0 } = {}) =>
  withSavedPostgresConnection(userId, connectionId, async (pool) => {
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > 100) {
      const error = new Error("Limit must be a non-negative integer no greater than 100");
      error.statusCode = 400;
      throw error;
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      const error = new Error("Offset must be a non-negative integer");
      error.statusCode = 400;
      throw error;
    }

    await assertTableExists(pool, schema, tableName);

    const relation = `${quoteIdentifier(schema)}.${quoteIdentifier(tableName)}`;
    const result = await pool.query(
      `SELECT * FROM ${relation} LIMIT $1 OFFSET $2`,
      [limit + 1, offset]
    );
    const hasMore = result.rows.length > limit;

    return {
      columns: result.fields.map((field) => field.name),
      rows: result.rows.slice(0, limit),
      pagination: { limit, offset, hasMore },
    };
  });

module.exports = {
  getSchemas,
  getTables,
  getColumns,
  getConstraints,
  getIndexes,
  getRows,
  quoteIdentifier,
};
