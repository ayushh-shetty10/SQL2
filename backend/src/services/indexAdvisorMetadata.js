const toNumberOrNull = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatBytes = (value) => {
  if (value === null || value === undefined) return null;
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = value;
  let unitIndex = -1;
  do {
    amount /= 1024;
    unitIndex += 1;
  } while (amount >= 1024 && unitIndex < units.length - 1);
  return `${amount.toFixed(amount >= 10 ? 0 : 1)} ${units[unitIndex]}`;
};

const getIndexAdvisorMetadata = async (pool, relations) => {
  const relationReferences = [...new Set(relations.map((relation) => relation.relationReference))];
  if (!relationReferences.length) return new Map();

  const tableResult = await pool.query(
    `WITH requested AS (
       SELECT unnest($1::text[]) AS relation_reference
     ),
     resolved AS (
       SELECT relation_reference, to_regclass(relation_reference)::oid AS relation_oid
       FROM requested
     )
     SELECT resolved.relation_reference,
            relation.oid AS relation_oid,
            namespace.nspname AS schema_name,
            relation.relname AS table_name,
            relation.relkind AS relation_kind,
            EXISTS (
              SELECT 1
              FROM pg_inherits AS inheritance
              WHERE inheritance.inhparent = relation.oid
            ) AS has_descendants,
            relation.reltuples AS estimated_rows,
            pg_total_relation_size(relation.oid) AS relation_size_bytes
     FROM resolved
     JOIN pg_class AS relation
       ON relation.oid = resolved.relation_oid
     JOIN pg_namespace AS namespace
       ON namespace.oid = relation.relnamespace
     WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema')
       AND namespace.nspname NOT LIKE 'pg_%'`,
    [relationReferences]
  );

  const tableRows = tableResult.rows.map((row) => ({
    ...row,
    relationOid: String(row.relation_oid),
    estimatedRows: toNumberOrNull(row.estimated_rows),
    relationSizeBytes: toNumberOrNull(row.relation_size_bytes),
    relationKind: row.relation_kind,
    hasDescendants: row.has_descendants === true,
    columns: [],
    indexes: [],
  }));
  if (!tableRows.length) return new Map();

  const relationOids = [...new Set(tableRows.map((table) => table.relationOid))];
  const columnResult = await pool.query(
    `SELECT relation.oid AS relation_oid,
            attribute.attname AS column_name,
            format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
            NOT attribute.attnotnull AS is_nullable,
            attribute.attnum AS ordinal_position,
            EXISTS (
              SELECT 1
              FROM pg_constraint AS constraint_row
              WHERE constraint_row.conrelid = relation.oid
                AND constraint_row.contype = 'p'
                AND attribute.attnum = ANY(constraint_row.conkey)
            ) AS is_primary_key,
            EXISTS (
              SELECT 1
              FROM pg_constraint AS constraint_row
              WHERE constraint_row.conrelid = relation.oid
                AND constraint_row.contype IN ('p', 'u')
                AND attribute.attnum = ANY(constraint_row.conkey)
            ) AS is_unique_constraint_member,
            EXISTS (
              SELECT 1
              FROM pg_opclass AS operator_class
              JOIN pg_am AS access_method
                ON access_method.oid = operator_class.opcmethod
              WHERE access_method.amname = 'btree'
                AND operator_class.opcdefault
                AND operator_class.opcintype = attribute.atttypid
            ) AS has_btree_opclass,
            (
              SELECT operator_class_namespace.nspname || '.' || operator_class.opcname
              FROM pg_opclass AS operator_class
              JOIN pg_am AS access_method
                ON access_method.oid = operator_class.opcmethod
              JOIN pg_namespace AS operator_class_namespace
                ON operator_class_namespace.oid = operator_class.opcnamespace
              WHERE access_method.amname = 'btree'
                AND operator_class.opcdefault
                AND operator_class.opcintype = attribute.atttypid
              ORDER BY operator_class_namespace.nspname, operator_class.opcname
              LIMIT 1
            ) AS default_btree_opclass,
            CASE WHEN attribute.attcollation = 0 THEN NULL
                 ELSE column_collation_namespace.nspname || '.' || column_collation.collname
            END AS column_collation
     FROM pg_class AS relation
     JOIN pg_attribute AS attribute
       ON attribute.attrelid = relation.oid
      AND attribute.attnum > 0
      AND NOT attribute.attisdropped
     LEFT JOIN pg_namespace AS namespace
       ON namespace.oid = relation.relnamespace
     LEFT JOIN pg_collation AS column_collation
       ON column_collation.oid = attribute.attcollation
     LEFT JOIN pg_namespace AS column_collation_namespace
       ON column_collation_namespace.oid = column_collation.collnamespace
     WHERE relation.oid = ANY($1::oid[])
     ORDER BY relation.oid, attribute.attnum`,
    [relationOids]
  );

  let columnStatisticsRows = [];
  let columnStatisticsAvailable = true;
  const columnStatisticsWarnings = [];
  try {
    const statisticsResult = await pool.query(
      `SELECT relation.oid AS relation_oid,
              statistics.attname AS column_name,
              statistics.inherited AS inherited_statistics,
              statistics.n_distinct,
              statistics.null_frac,
              statistics.correlation
       FROM pg_stats AS statistics
       JOIN pg_class AS relation
         ON relation.relname = statistics.tablename
       JOIN pg_namespace AS namespace
         ON namespace.oid = relation.relnamespace
        AND namespace.nspname = statistics.schemaname
       WHERE relation.oid = ANY($1::oid[])`,
      [relationOids]
    );
    columnStatisticsRows = statisticsResult.rows;
  } catch (_error) {
    columnStatisticsAvailable = false;
    columnStatisticsWarnings.push("Planner column statistics could not be retrieved through pg_stats; table, column, and index metadata remain available.");
  }

  const indexResult = await pool.query(
    `SELECT index_data.indexrelid AS index_oid,
            index_data.indrelid AS relation_oid,
            index_relation.relname AS index_name,
            index_namespace.nspname AS index_schema,
            table_relation.relname AS table_name,
            table_namespace.nspname AS table_schema,
            access_method.amname AS index_method,
            index_data.indisunique AS is_unique,
            index_data.indisprimary AS is_primary,
            index_data.indisvalid AS is_valid,
            index_data.indisready AS is_ready,
            index_data.indislive AS is_live,
            index_data.indpred IS NOT NULL AS is_partial,
            index_data.indexprs IS NOT NULL AS has_expression,
            COALESCE(pg_get_indexdef(index_data.indexrelid) ~* 'NULLS NOT DISTINCT', false) AS nulls_not_distinct,
            EXISTS (
              SELECT 1
              FROM pg_constraint AS index_constraint
              WHERE index_constraint.conindid = index_data.indexrelid
            ) AS is_constraint_index,
            (
              SELECT index_constraint.contype
              FROM pg_constraint AS index_constraint
              WHERE index_constraint.conindid = index_data.indexrelid
              ORDER BY index_constraint.oid
              LIMIT 1
            ) AS constraint_type,
            (
              SELECT index_constraint.condeferrable
              FROM pg_constraint AS index_constraint
              WHERE index_constraint.conindid = index_data.indexrelid
              ORDER BY index_constraint.oid
              LIMIT 1
            ) AS is_deferrable,
            (
              SELECT index_constraint.condeferred
              FROM pg_constraint AS index_constraint
              WHERE index_constraint.conindid = index_data.indexrelid
              ORDER BY index_constraint.oid
              LIMIT 1
            ) AS is_initially_deferred,
            (
              SELECT string_agg(
                operator_namespace.nspname || '.' || exclusion_operator.oprname,
                ',' ORDER BY exclusion_operator_position.position
              )
              FROM pg_constraint AS index_constraint
              CROSS JOIN LATERAL unnest(index_constraint.conexclop)
                WITH ORDINALITY AS exclusion_operator_position(operator_oid, position)
              JOIN pg_operator AS exclusion_operator
                ON exclusion_operator.oid = exclusion_operator_position.operator_oid
              JOIN pg_namespace AS operator_namespace
                ON operator_namespace.oid = exclusion_operator.oprnamespace
              WHERE index_constraint.conindid = index_data.indexrelid
                AND index_constraint.contype = 'x'
            ) AS exclusion_operators,
            pg_get_expr(index_data.indpred, index_data.indrelid) AS predicate,
            pg_get_expr(index_data.indexprs, index_data.indrelid) AS expression_definition,
            pg_get_indexdef(index_data.indexrelid) AS index_definition,
            pg_relation_size(index_data.indexrelid) AS index_size_bytes,
            index_relation.reloptions AS storage_options,
            tablespace.spcname AS tablespace_name,
            index_data.indnkeyatts AS key_column_count,
            index_data.indnatts AS attribute_count,
            key.position AS attribute_position,
            key.position <= index_data.indnkeyatts AS is_key_column,
            attribute.attname AS column_name,
            pg_get_indexdef(index_data.indexrelid, key.position::integer, true) AS attribute_definition,
            operator_class_namespace.nspname AS operator_class_schema,
            operator_class.opcname AS operator_class_name,
            operator_class.opcdefault AS operator_class_default,
            index_collation_namespace.nspname AS collation_schema,
            index_collation.collname AS collation_name,
            CASE WHEN access_method.amname = 'btree'
                       AND key.position <= index_data.indnkeyatts
                 THEN COALESCE((sort_option.option & 1) = 1, false)
                 ELSE NULL
            END AS is_descending,
            CASE WHEN access_method.amname = 'btree'
                       AND key.position <= index_data.indnkeyatts
                 THEN COALESCE((sort_option.option & 2) = 2, false)
                 ELSE NULL
            END AS nulls_first
     FROM pg_index AS index_data
     JOIN pg_class AS index_relation
       ON index_relation.oid = index_data.indexrelid
     JOIN pg_namespace AS index_namespace
       ON index_namespace.oid = index_relation.relnamespace
     LEFT JOIN pg_tablespace AS tablespace
       ON tablespace.oid = index_relation.reltablespace
     JOIN pg_class AS table_relation
       ON table_relation.oid = index_data.indrelid
     JOIN pg_namespace AS table_namespace
       ON table_namespace.oid = table_relation.relnamespace
     JOIN pg_am AS access_method
       ON access_method.oid = index_relation.relam
     CROSS JOIN LATERAL unnest(index_data.indkey::smallint[])
       WITH ORDINALITY AS key(attnum, position)
     LEFT JOIN pg_attribute AS attribute
       ON attribute.attrelid = index_data.indrelid
      AND attribute.attnum = key.attnum
      AND key.attnum > 0
     LEFT JOIN LATERAL unnest(index_data.indclass::oid[])
       WITH ORDINALITY AS operator_class_key(operator_class_oid, position)
       ON operator_class_key.position = key.position
     LEFT JOIN pg_opclass AS operator_class
       ON operator_class.oid = operator_class_key.operator_class_oid
     LEFT JOIN pg_namespace AS operator_class_namespace
       ON operator_class_namespace.oid = operator_class.opcnamespace
     LEFT JOIN LATERAL unnest(index_data.indcollation::oid[])
       WITH ORDINALITY AS collation_key(collation_oid, position)
       ON collation_key.position = key.position
     LEFT JOIN pg_collation AS index_collation
       ON index_collation.oid = collation_key.collation_oid
     LEFT JOIN pg_namespace AS index_collation_namespace
       ON index_collation_namespace.oid = index_collation.collnamespace
     LEFT JOIN LATERAL unnest(index_data.indoption::smallint[])
       WITH ORDINALITY AS sort_option(option, position)
       ON sort_option.position = key.position
     WHERE index_data.indrelid = ANY($1::oid[])
       AND key.position <= index_data.indnatts
     ORDER BY index_data.indrelid, index_relation.relname, key.position`,
    [relationOids]
  );

  const indexesByRelation = new Map();
  for (const row of indexResult.rows) {
    const relationOid = String(row.relation_oid);
    const indexOid = String(row.index_oid);
    const indexKey = `${relationOid}:${indexOid}`;
    if (!indexesByRelation.has(indexKey)) {
      indexesByRelation.set(indexKey, {
        relationOid,
        oid: indexOid,
        name: row.index_name,
        schemaName: row.index_schema,
        tableName: row.table_name,
        tableSchema: row.table_schema,
        method: row.index_method,
        isUnique: row.is_unique,
        isPrimary: row.is_primary,
        isValid: row.is_valid,
        isReady: row.is_ready,
        isLive: row.is_live,
        isPartial: row.is_partial,
        hasExpression: row.has_expression,
        nullsNotDistinct: row.nulls_not_distinct,
        isConstraintIndex: row.is_constraint_index,
        constraintType: row.constraint_type,
        isDeferrable: row.is_deferrable,
        isInitiallyDeferred: row.is_initially_deferred,
        exclusionOperators: row.exclusion_operators,
        predicate: row.predicate,
        expressionDefinition: row.expression_definition,
        definition: row.index_definition,
        sizeBytes: toNumberOrNull(row.index_size_bytes),
        size: formatBytes(toNumberOrNull(row.index_size_bytes)),
        storageOptions: row.storage_options || [],
        tablespace: row.tablespace_name || null,
        keyColumnCount: Number(row.key_column_count),
        attributeCount: Number(row.attribute_count),
        keyColumns: [],
        includeColumns: [],
      });
    }
    const index = indexesByRelation.get(indexKey);
    const attribute = {
      name: row.column_name || null,
      definition: row.attribute_definition,
      position: Number(row.attribute_position),
      operatorClass: row.operator_class_name
        ? `${row.operator_class_schema}.${row.operator_class_name}`
        : null,
      isDefaultOperatorClass: row.operator_class_default,
      collation: row.collation_name
        ? `${row.collation_schema}.${row.collation_name}`
        : null,
      direction: row.is_descending === null ? null : row.is_descending ? "DESC" : "ASC",
      nulls: row.nulls_first === null ? null : row.nulls_first ? "FIRST" : "LAST",
    };
    if (row.is_key_column) {
      index.keyColumns.push(attribute);
      if (!row.column_name) index.hasExpression = true;
    } else {
      index.includeColumns.push(attribute);
    }
  }

  for (const index of indexesByRelation.values()) {
    index.columns = index.keyColumns;
    index.includedColumnCount = index.includeColumns.length;
    index.coverageKnown = !index.hasExpression;
    index.idxScan = null;
    index.idxTupRead = null;
    index.idxTupFetch = null;
  }

  let indexUsageAvailable = false;
  const indexUsageWarnings = [];
  try {
    const usageResult = await pool.query(
      `SELECT indexrelid AS index_oid,
              idx_scan,
              idx_tup_read,
              idx_tup_fetch
       FROM pg_stat_user_indexes
       WHERE indexrelid = ANY($1::oid[])`,
      [[...indexesByRelation.values()].map((index) => index.oid)]
    );
    indexUsageAvailable = true;
    const usageByOid = new Map(usageResult.rows.map((row) => [String(row.index_oid), row]));
    for (const index of indexesByRelation.values()) {
      const usage = usageByOid.get(index.oid);
      if (!usage) continue;
      index.idxScan = toNumberOrNull(usage.idx_scan);
      index.idxTupRead = toNumberOrNull(usage.idx_tup_read);
      index.idxTupFetch = toNumberOrNull(usage.idx_tup_fetch);
    }
    if (indexesByRelation.size && usageByOid.size < indexesByRelation.size) {
      indexUsageWarnings.push("Usage statistics were missing for one or more indexes and may be incomplete.");
    }
  } catch (_error) {
    indexUsageWarnings.push("PostgreSQL index usage statistics are unavailable; usage is not used to infer that an index is unnecessary.");
  }

  const tablesByOid = new Map(tableRows.map((table) => [table.relationOid, table]));
  for (const row of columnResult.rows) {
    const table = tablesByOid.get(String(row.relation_oid));
    if (!table) continue;
    table.columns.push({
      name: row.column_name,
      dataType: row.data_type,
      isNullable: row.is_nullable,
      ordinalPosition: row.ordinal_position,
      isPrimaryKey: row.is_primary_key,
      isUniqueConstraintMember: row.is_unique_constraint_member,
      hasBtreeOpclass: row.has_btree_opclass,
      defaultBtreeOpclass: row.default_btree_opclass,
      collation: row.column_collation || null,
      nDistinct: null,
      nullFraction: null,
      correlation: null,
    });
  }
  const columnsByKey = new Map();
  for (const table of tablesByOid.values()) {
    for (const column of table.columns) {
      columnsByKey.set(`${table.relationOid}:${column.name}`, column);
    }
  }
  let columnsWithStatistics = 0;
  const statisticsByColumn = new Map();
  for (const row of columnStatisticsRows) {
    const key = `${String(row.relation_oid)}:${row.column_name}`;
    const table = tablesByOid.get(String(row.relation_oid));
    if (!table || Boolean(row.inherited_statistics) !== table.hasDescendants) continue;
    statisticsByColumn.set(key, row);
  }
  for (const [key, row] of statisticsByColumn) {
    const column = columnsByKey.get(key);
    if (!column) continue;
    column.nDistinct = toNumberOrNull(row.n_distinct);
    column.nullFraction = toNumberOrNull(row.null_frac);
    column.correlation = toNumberOrNull(row.correlation);
    if (column.nDistinct !== null && column.nullFraction !== null) columnsWithStatistics += 1;
  }
  for (const table of tablesByOid.values()) {
    const columnsWithTableStatistics = table.columns.filter((column) =>
      column.nDistinct !== null && column.nullFraction !== null
    ).length;
    table.statisticsAvailability = !columnStatisticsAvailable || columnsWithTableStatistics === 0
      ? "unavailable"
      : columnsWithTableStatistics === table.columns.length
        ? "available"
        : "partial";
    table.missingStatisticsColumns = table.columns
      .filter((column) => column.nDistinct === null || column.nullFraction === null)
      .map((column) => column.name);
  }
  for (const index of indexesByRelation.values()) {
    const table = tablesByOid.get(index.relationOid);
    if (table) table.indexes.push(index);
  }

  const metadataByReference = new Map();
  for (const table of tableRows) {
    metadataByReference.set(table.relation_reference, tablesByOid.get(table.relationOid));
  }
  metadataByReference.indexUsageAvailable = indexUsageAvailable;
  metadataByReference.indexUsageWarnings = indexUsageWarnings;
  metadataByReference.columnStatisticsAvailable = columnStatisticsAvailable && columnsWithStatistics > 0;
  metadataByReference.columnStatisticsStatus = !columnStatisticsAvailable || columnsWithStatistics === 0
    ? "unavailable"
    : columnsWithStatistics === tableRows.reduce((count, table) => count + table.columns.length, 0)
      ? "available"
      : "partial";
  metadataByReference.columnStatisticsWarnings = columnStatisticsWarnings;
  return metadataByReference;
};

module.exports = { getIndexAdvisorMetadata, formatBytes };
