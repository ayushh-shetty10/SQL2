import { useCallback, useEffect, useRef, useState } from "react";
import * as connectionApi from "../api/connectionApi";

const normalizeTableName = (table) => table.table_name || table.name;

const fetchWithLimit = async (items, limit, operation) => {
  const results = new Array(items.length);
  let nextIndex = 0;

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const index = nextIndex++;
        try {
          results[index] = { status: "fulfilled", value: await operation(items[index], index) };
        } catch (error) {
          results[index] = { status: "rejected", error };
        }
      }
    }
  );

  await Promise.all(workers);
  return results;
};

export const useDatabaseWorkspace = (connectionId) => {
  const [schemas, setSchemas] = useState([]);
  const [selectedSchema, setSelectedSchema] = useState("");
  const [tables, setTables] = useState([]);
  const [metadata, setMetadata] = useState({});
  const [loadingSchemas, setLoadingSchemas] = useState(true);
  const [loadingTables, setLoadingTables] = useState(false);
  const [loadingMetadata, setLoadingMetadata] = useState(false);
  const [error, setError] = useState("");
  const [metadataErrors, setMetadataErrors] = useState({});
  const [selectedTable, setSelectedTable] = useState("");
  const [inspectorTab, setInspectorTab] = useState("columns");
  const [inspectorData, setInspectorData] = useState({
    columns: { status: "idle", data: [], error: "" },
    constraints: { status: "idle", data: [], error: "" },
    indexes: { status: "idle", data: [], error: "" },
    rows: { status: "idle", data: { columns: [], rows: [], pagination: null }, error: "" },
  });
  const requestVersion = useRef(0);
  const inspectorRequestVersion = useRef(0);
  const inspectorKeyRef = useRef("");
  const pendingInspectorRequests = useRef(new Set());
  const cache = useRef({});
  const inspectorCache = useRef({});

  const loadSchemas = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoadingSchemas(true);
    setError("");

    try {
      const data = await connectionApi.getDatabaseSchemas(connectionId);
      if (requestVersion.current !== version) return;

      const nextSchemas = data.schemas || [];
      setSchemas(nextSchemas);
      setSelectedSchema((current) =>
        current && nextSchemas.includes(current)
          ? current
          : nextSchemas.includes("public")
            ? "public"
            : nextSchemas[0] || ""
      );
    } catch (requestError) {
      if (requestVersion.current === version) {
        setSchemas([]);
        setSelectedSchema("");
        setError(requestError.message || "Unable to load database schemas.");
      }
    } finally {
      if (requestVersion.current === version) setLoadingSchemas(false);
    }
  }, [connectionId]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadSchemas();
    });
    return () => {
      active = false;
    };
  }, [loadSchemas]);

  const loadSchemaData = useCallback(async (schema, preserveSelectedTable = false) => {
    if (!schema) return;

    const version = ++requestVersion.current;
    setLoadingTables(true);
    setLoadingMetadata(false);
    setError("");
    if (!preserveSelectedTable) setSelectedTable("");
    setTables([]);
    setMetadata({});

    const cached = cache.current[`${connectionId}:${schema}`];
    if (cached) {
      setTables(cached.tables);
      setMetadata(cached.metadata);
      setMetadataErrors(cached.metadataErrors);
      setLoadingTables(false);
      if (!preserveSelectedTable) {
        setSelectedTable("");
      } else {
        setSelectedTable((current) =>
          cached.tables.some((table) => normalizeTableName(table) === current)
            ? current
            : ""
        );
      }
      return;
    }

    try {
      const data = await connectionApi.getDatabaseTables(connectionId, schema);
      if (requestVersion.current !== version) return;

      const nextTables = data.tables || [];
      setTables(nextTables);
      setLoadingTables(false);
      if (!preserveSelectedTable) {
        setSelectedTable("");
      } else {
        setSelectedTable((current) =>
          nextTables.some((table) => normalizeTableName(table) === current)
            ? current
            : ""
        );
      }

      if (nextTables.length === 0) {
        cache.current[`${connectionId}:${schema}`] = {
          tables: [],
          metadata: {},
          metadataErrors: {},
        };
        setLoadingMetadata(false);
        return;
      }

      setLoadingMetadata(true);
      const nextMetadata = {};
      const nextMetadataErrors = {};

      const results = await fetchWithLimit(nextTables, 4, async (table) => {
        const tableName = normalizeTableName(table);
        const [columnsResult, constraintsResult] = await Promise.allSettled([
          connectionApi.getTableColumns(connectionId, tableName, schema),
          connectionApi.getTableConstraints(connectionId, tableName, schema),
        ]);

        return {
          tableName,
          columns: columnsResult.status === "fulfilled" ? columnsResult.value.columns || [] : null,
          constraints: constraintsResult.status === "fulfilled" ? constraintsResult.value.constraints || [] : null,
          columnError: columnsResult.status === "rejected" ? columnsResult.reason?.message : null,
          constraintError: constraintsResult.status === "rejected" ? constraintsResult.reason?.message : null,
        };
      });

      if (requestVersion.current !== version) return;

      results.forEach((result) => {
        if (result.status === "fulfilled") {
          const value = result.value;
          nextMetadata[value.tableName] = {
            columns: value.columns,
            constraints: value.constraints,
          };
          if (value.columnError || value.constraintError) {
            nextMetadataErrors[value.tableName] = {
              columnError: value.columnError,
              constraintError: value.constraintError,
            };
          }
        }
      });

      setMetadata(nextMetadata);
      setMetadataErrors(nextMetadataErrors);
      setLoadingMetadata(false);
      cache.current[`${connectionId}:${schema}`] = {
        tables: nextTables,
        metadata: nextMetadata,
        metadataErrors: nextMetadataErrors,
      };
    } catch (requestError) {
      if (requestVersion.current === version) {
        setTables([]);
        setMetadata({});
        setLoadingTables(false);
        setLoadingMetadata(false);
        setError(requestError.message || "Unable to load database tables.");
      }
    }
  }, [connectionId]);

  useEffect(() => {
    if (!selectedSchema) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadSchemaData(selectedSchema);
    });
    return () => {
      active = false;
    };
  }, [selectedSchema, loadSchemaData]);

  const selectTable = useCallback((tableName) => {
    setSelectedTable((current) => current === tableName ? current : tableName);
  }, []);

  const closeTableInspector = useCallback(() => {
    inspectorRequestVersion.current += 1;
    inspectorKeyRef.current = "";
    setSelectedTable("");
  }, []);

  useEffect(() => {
    const version = ++inspectorRequestVersion.current;
    const key = selectedTable ? `${connectionId}:${selectedSchema}:${selectedTable}` : "";
    inspectorKeyRef.current = key;
    setInspectorTab("columns");
    setInspectorData({
      columns: { status: "idle", data: [], error: "" },
      constraints: { status: "idle", data: [], error: "" },
      indexes: { status: "idle", data: [], error: "" },
      rows: { status: "idle", data: { columns: [], rows: [], pagination: null }, error: "" },
    });
    if (!key) return;
    void version;
  }, [connectionId, selectedSchema, selectedTable]);

  const loadInspectorTab = useCallback(async (tab, { limit = 20, offset = 0, force = false } = {}) => {
    if (!selectedTable || !selectedSchema) return;

    const key = `${connectionId}:${selectedSchema}:${selectedTable}`;
    const requestKey = tab === "rows" ? `${key}:rows:${offset}:${limit}` : `${key}:${tab}`;
    if (pendingInspectorRequests.current.has(requestKey)) return;

    const cachedEntry = inspectorCache.current[key] || {};
    if (!force && tab !== "rows" && Array.isArray(cachedEntry[tab])) {
      setInspectorData((current) => ({
        ...current,
        [tab]: { status: "success", data: cachedEntry[tab], error: "" },
      }));
      return;
    }
    if (!force && tab === "rows" && cachedEntry.rows?.[`${offset}:${limit}`]) {
      setInspectorData((current) => ({
        ...current,
        rows: { status: "success", data: cachedEntry.rows[`${offset}:${limit}`], error: "" },
      }));
      return;
    }

    const version = inspectorRequestVersion.current;
    pendingInspectorRequests.current.add(requestKey);
    setInspectorData((current) => ({
      ...current,
      [tab]: { ...current[tab], status: "loading", error: "" },
    }));

    try {
      let response;
      if (tab === "columns") response = await connectionApi.getTableColumns(connectionId, selectedTable, selectedSchema);
      if (tab === "constraints") response = await connectionApi.getTableConstraints(connectionId, selectedTable, selectedSchema);
      if (tab === "indexes") response = await connectionApi.getTableIndexes(connectionId, selectedTable, selectedSchema);
      if (tab === "rows") response = await connectionApi.getTableRows(connectionId, selectedTable, selectedSchema, { limit, offset });

      if (inspectorRequestVersion.current !== version || inspectorKeyRef.current !== key) return;

      if (tab === "rows") {
        const rowData = {
          columns: response.columns || [],
          rows: response.rows || [],
          pagination: response.pagination || { limit, offset, hasMore: false },
        };
        const nextCache = inspectorCache.current[key] || {};
        nextCache.rows = { ...(nextCache.rows || {}), [`${offset}:${limit}`]: rowData };
        inspectorCache.current[key] = nextCache;
        setInspectorData((current) => ({
          ...current,
          rows: { status: "success", data: rowData, error: "" },
        }));
      } else {
        const data = response[tab] || [];
        inspectorCache.current[key] = { ...(inspectorCache.current[key] || {}), [tab]: data };
        setInspectorData((current) => ({
          ...current,
          [tab]: { status: "success", data, error: "" },
        }));
      }
    } catch (requestError) {
      if (inspectorRequestVersion.current === version && inspectorKeyRef.current === key) {
        setInspectorData((current) => ({
          ...current,
          [tab]: {
            ...current[tab],
            status: "error",
            error: requestError.message || `Unable to load table ${tab}.`,
          },
        }));
      }
    } finally {
      pendingInspectorRequests.current.delete(requestKey);
    }
  }, [connectionId, selectedSchema, selectedTable]);

  const refreshInspectorTab = useCallback(async (tab, options = {}) => {
    if (!selectedTable || !selectedSchema) return;
    const key = `${connectionId}:${selectedSchema}:${selectedTable}`;
    const nextCache = inspectorCache.current[key] || {};
    if (tab === "rows") delete nextCache.rows;
    else delete nextCache[tab];
    inspectorCache.current[key] = nextCache;
    await loadInspectorTab(tab, { ...options, force: true });
  }, [connectionId, selectedSchema, selectedTable, loadInspectorTab]);

  const refresh = useCallback(async () => {
    const version = requestVersion.current;
    if (selectedSchema) {
      delete cache.current[`${connectionId}:${selectedSchema}`];
      Object.keys(inspectorCache.current).forEach((key) => {
        if (key.startsWith(`${connectionId}:${selectedSchema}:`)) delete inspectorCache.current[key];
      });
      await loadSchemaData(selectedSchema, true);
    } else {
      await loadSchemas();
    }
    if (requestVersion.current === version) return;
  }, [connectionId, loadSchemaData, loadSchemas, selectedSchema]);

  return {
    schemas,
    selectedSchema,
    setSelectedSchema,
    tables,
    metadata,
    metadataErrors,
    loadingSchemas,
    loadingTables,
    loadingMetadata,
    error,
    selectedTable,
    setSelectedTable: selectTable,
    closeTableInspector,
    inspectorTab,
    setInspectorTab,
    inspectorData,
    loadInspectorTab,
    refreshInspectorTab,
    refresh,
  };
};
