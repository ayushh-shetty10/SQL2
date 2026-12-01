const { withSavedPostgresConnection } = require("../postgresConnection");

const parseSimpleDistinctRelation = (query) => {
  if (typeof query !== "string") return null;
  const cleaned = query.replace(/--[^\n]*(?:\n|$)/g, " ").replace(/\/\*[^]*?\*\//g, " ").replace(/'[^']*(?:''[^']*)*'/g, " '' ");

  if (/\bDISTINCT\s+ON\b/i.test(cleaned)) return null;
  if (/\b(JOIN|GROUP\s+BY|HAVING|WINDOW|UNION|INTERSECT|EXCEPT)\b/i.test(cleaned)) return null;
  if (/\b(COUNT|SUM|AVG|MIN|MAX|STRING_AGG|ARRAY_AGG)\s*\(/i.test(cleaned)) return null;

  const selectMatch = cleaned.match(/^\s*(SELECT\s+(?:ALL\s+|DISTINCT\s+))(.*?)\s+FROM\s+(.+?)(?:\s+WHERE\b|\s+GROUP\s+BY\b|\s+HAVING\b|\s+ORDER\s+BY\b|\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|\s*$)/is);
  if (!selectMatch) return null;

  const projection = selectMatch[2];
  const fromPart = selectMatch[3].trim();
  if (!/^((?:[A-Za-z_]\w*\.)?(?:[A-Za-z_]\w*))(?:\s+(?:AS\s+)?([A-Za-z_]\w*))?$/i.test(fromPart)) return null;
  if (/[,]/.test(fromPart) || /\bJOIN\b/i.test(fromPart)) return null;

  const relationMatch = fromPart.match(/^((?:[A-Za-z_]\w*\.)?(?:[A-Za-z_]\w*))(?:\s+(?:AS\s+)?([A-Za-z_]\w*))?$/i);
  if (!relationMatch) return null;

  const relationParts = relationMatch[1].split(".");
  const relationName = relationParts.pop();
  const schemaName = relationParts.pop() || null;
  const alias = relationMatch[2] || relationName;

  return {
    projection,
    relationName,
    schemaName,
    alias,
  };
};

const getDistinctPrimaryKeyMetadata = async (userId, connectionId, query) => {
  const relation = parseSimpleDistinctRelation(query);
  if (!relation) {
    return { supported: false, primaryKeyColumns: [], reason: "DISTINCT removal requires a simple single-base-table SELECT with a clear relation and alias." };
  }

  return withSavedPostgresConnection(userId, connectionId, async (pool) => {
    const result = await pool.query(
      `SELECT namespace.nspname AS schema_name,
              relation.relname AS table_name,
              ARRAY(
                SELECT source_attribute.attname
                FROM unnest(primary_key.conkey) WITH ORDINALITY AS primary_key_column(attnum, position)
                JOIN pg_attribute AS source_attribute
                  ON source_attribute.attrelid = primary_key.conrelid
                 AND source_attribute.attnum = primary_key_column.attnum
                ORDER BY primary_key_column.position
              ) AS primary_key_columns
       FROM pg_constraint AS primary_key
       JOIN pg_class AS relation
         ON relation.oid = primary_key.conrelid
       JOIN pg_namespace AS namespace
         ON namespace.oid = relation.relnamespace
       WHERE primary_key.contype = 'p'
         AND relation.relkind = 'r'
         AND namespace.nspname = COALESCE($1, current_schema())
         AND relation.relname = $2`,
      [relation.schemaName, relation.relationName]
    );

    if (result.rowCount !== 1) {
      return { supported: false, primaryKeyColumns: [], reason: "Primary-key metadata was unavailable or the relation was ambiguous." };
    }

    const primaryKeyColumns = Array.isArray(result.rows[0].primary_key_columns)
      ? result.rows[0].primary_key_columns
      : [];

    const projectionText = relation.projection;
    const projectedColumns = [...projectionText.matchAll(/(?:([A-Za-z_]\w*)\.)?([A-Za-z_]\w*)/g)]
      .map((match) => ({ alias: match[1] || null, column: match[2] }));

    const completeProjection = primaryKeyColumns.every((primaryKeyColumn) =>
      projectedColumns.some((projected) => {
        if (projected.alias && projected.alias !== relation.alias) return false;
        return projected.column === primaryKeyColumn;
      })
    );

    if (!completeProjection) {
      return { supported: false, primaryKeyColumns, reason: "The projection does not include every column of the confirmed primary key." };
    }

    return {
      supported: true,
      primaryKeyColumns,
      schemaName: result.rows[0].schema_name,
      tableName: result.rows[0].table_name,
      relationAlias: relation.alias,
      reason: "The complete primary key of the single base table is projected.",
    };
  });
};

module.exports = {
  parseSimpleDistinctRelation,
  getDistinctPrimaryKeyMetadata,
};
