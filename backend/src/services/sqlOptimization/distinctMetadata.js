const { withSavedPostgresConnection } = require("../postgresConnection");

const identifierPattern = '(?:"(?:""|[^"])+"|[A-Za-z_][A-Za-z0-9_$]*)';

const parseIdentifier = (identifier) => {
  if (identifier.startsWith('"') && identifier.endsWith('"')) {
    return identifier.slice(1, -1).replace(/""/g, '"');
  }
  return identifier.toLowerCase();
};

const splitQualifiedIdentifier = (identifier) => {
  const parts = [];
  let start = 0;
  let quoted = false;

  for (let index = 0; index < identifier.length; index += 1) {
    if (identifier[index] === '"') {
      if (quoted && identifier[index + 1] === '"') {
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (identifier[index] === "." && !quoted) {
      parts.push(identifier.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(identifier.slice(start));
  return parts;
};

const parseSimpleDistinctRelation = (query) => {
  if (typeof query !== "string") return null;
  const cleaned = query.replace(/--[^\n]*(?:\n|$)/g, " ").replace(/\/\*[^]*?\*\//g, " ").replace(/'[^']*(?:''[^']*)*'/g, " '' ");

  if (/\bDISTINCT\s+ON\b/i.test(cleaned)) return null;
  if (/\b(JOIN|GROUP\s+BY|HAVING|WINDOW|UNION|INTERSECT|EXCEPT)\b/i.test(cleaned)) return null;
  if (/\b(COUNT|SUM|AVG|MIN|MAX|STRING_AGG|ARRAY_AGG)\s*\(/i.test(cleaned)) return null;

  const selectMatch = cleaned.match(/^\s*SELECT\s+DISTINCT\s+(.*?)\s+FROM\s+(.+?)(?:\s+WHERE\b|\s+ORDER\s+BY\b|\s+LIMIT\b|\s+OFFSET\b|\s+FETCH\b|\s*;?\s*$)/is);
  if (!selectMatch) return null;

  const projection = selectMatch[1];
  const fromPart = selectMatch[2].trim().replace(/;\s*$/, "").trim();
  const relationMatch = fromPart.match(new RegExp(`^(${identifierPattern}(?:\\.${identifierPattern})?)(?:\\s+(?:AS\\s+)?(${identifierPattern}))?$`, "i"));
  if (!relationMatch) return null;

  const relationParts = splitQualifiedIdentifier(relationMatch[1]);
  const relationName = parseIdentifier(relationParts.pop());
  const schemaName = relationParts.length ? parseIdentifier(relationParts.pop()) : null;
  const alias = relationMatch[2] ? parseIdentifier(relationMatch[2]) : relationName;

  return {
    projection,
    relationName,
    schemaName,
    alias,
    relationReference: relationMatch[1],
  };
};

const getDistinctPrimaryKeyMetadataFromPool = async (pool, query) => {
  const relation = parseSimpleDistinctRelation(query);
  if (!relation) {
    return { supported: false, primaryKeyColumns: [], reason: "DISTINCT removal requires a simple single-base-table SELECT with a clear relation and alias." };
  }

  const result = await pool.query(
    `SELECT namespace.nspname AS schema_name,
              relation.relname AS table_name,
              ARRAY(
                SELECT source_attribute.attname::text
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
         AND relation.oid = to_regclass($1)::oid`,
    [relation.relationReference]
  );

  if (result.rows.length !== 1) {
    return { supported: false, primaryKeyColumns: [], reason: "Primary-key metadata was unavailable or the relation was ambiguous." };
  }

  const primaryKeyColumns = result.rows[0].primary_key_columns;
  if (!Array.isArray(primaryKeyColumns) || primaryKeyColumns.length === 0) {
    return { supported: false, primaryKeyColumns: [], reason: "The relation has no confirmed primary key." };
  }

  const projectionParts = relation.projection.split(",");
  const projectedColumns = projectionParts.map((part) => {
    const columnMatch = part.trim().match(new RegExp(`^(${identifierPattern})(?:\\.(${identifierPattern}))?$`, "i"));
    if (!columnMatch) return null;
    return columnMatch[2]
      ? { qualifier: parseIdentifier(columnMatch[1]), column: parseIdentifier(columnMatch[2]) }
      : { qualifier: null, column: parseIdentifier(columnMatch[1]) };
  });

  if (projectedColumns.some((column) => !column)) {
    return { supported: false, primaryKeyColumns, reason: "The projection contains unsupported or ambiguous expressions." };
  }
  if (projectedColumns.some((column) => column.qualifier && column.qualifier !== relation.alias)) {
    return { supported: false, primaryKeyColumns, reason: "The projection references an unresolved relation qualifier." };
  }

  const completeProjection = primaryKeyColumns.every((primaryKeyColumn) =>
    projectedColumns.some((projected) =>
      (!projected.qualifier || projected.qualifier === relation.alias)
      && projected.column === primaryKeyColumn
    )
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
};

const getDistinctPrimaryKeyMetadata = async (userId, connectionId, query) => {
  return withSavedPostgresConnection(userId, connectionId, (pool) =>
    getDistinctPrimaryKeyMetadataFromPool(pool, query)
  );
};

module.exports = {
  parseSimpleDistinctRelation,
  getDistinctPrimaryKeyMetadata,
  getDistinctPrimaryKeyMetadataFromPool,
};
