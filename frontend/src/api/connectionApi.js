const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || "/api";

const request = async (path, options = {}) => {
  const response = await fetch(`${API_BASE_URL}/connections${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "The request could not be completed.");
  }
  return data;
};

export const testDatabaseConnection = (connection) =>
  request("/test", { method: "POST", body: JSON.stringify(connection) });

export const saveDatabaseConnection = (connection) =>
  request("", { method: "POST", body: JSON.stringify(connection) });

export const getDatabaseConnections = () => request("");

export const deleteDatabaseConnection = (connectionId) =>
  request(`/${connectionId}`, { method: "DELETE" });

const connectionPath = (connectionId) => `/${encodeURIComponent(connectionId)}`;

export const getDatabaseSchemas = (connectionId) =>
  request(`${connectionPath(connectionId)}/schemas`);

export const getDatabaseTables = (connectionId, schema) =>
  request(`${connectionPath(connectionId)}/tables?schema=${encodeURIComponent(schema)}`);

export const getTableColumns = (connectionId, tableName, schema) =>
  request(`${connectionPath(connectionId)}/tables/${encodeURIComponent(tableName)}/columns?schema=${encodeURIComponent(schema)}`);

export const getTableConstraints = (connectionId, tableName, schema) =>
  request(`${connectionPath(connectionId)}/tables/${encodeURIComponent(tableName)}/constraints?schema=${encodeURIComponent(schema)}`);

export const getTableIndexes = (connectionId, tableName, schema) =>
  request(`${connectionPath(connectionId)}/tables/${encodeURIComponent(tableName)}/indexes?schema=${encodeURIComponent(schema)}`);

export const analyzeDatabaseQuery = (connectionId, query, analyze = false) =>
  request(`${connectionPath(connectionId)}/query/analyze`, {
    method: "POST",
    body: JSON.stringify({ query, analyze }),
  });

export const optimizeDatabaseQuery = (connectionId, query) =>
  request(`${connectionPath(connectionId)}/query/optimize`, {
    method: "POST",
    body: JSON.stringify({ query }),
  });

export const compareDatabaseQueries = (connectionId, originalQuery, optimizedQuery) =>
  request(`${connectionPath(connectionId)}/query/compare`, {
    method: "POST",
    body: JSON.stringify({ originalQuery, optimizedQuery }),
  });

export const recommendDatabaseIndexes = (connectionId, query) =>
  request(`${connectionPath(connectionId)}/query/index-advisor`, {
    method: "POST",
    body: JSON.stringify({ query }),
  });

export const getDatabaseQueryPlan = (connectionId, query, analyze = false) =>
  request(`${connectionPath(connectionId)}/query/plan`, {
    method: "POST",
    body: JSON.stringify({ query, analyze }),
  });

export const executeDatabaseQuery = (connectionId, query) =>
  request(`${connectionPath(connectionId)}/query/execute`, {
    method: "POST",
    body: JSON.stringify({ query }),
  });

export const getTableRows = (connectionId, tableName, schema, { limit = 20, offset = 0 } = {}) => {
  const params = new URLSearchParams({
    schema,
    limit: String(limit),
    offset: String(offset),
  });
  return request(`${connectionPath(connectionId)}/tables/${encodeURIComponent(tableName)}/rows?${params.toString()}`);
};
