import { useCallback, useEffect, useRef, useState } from "react";
import { executeDatabaseQuery } from "../api/connectionApi";

export const useQueryExecution = (connectionId) => {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [executedQuery, setExecutedQuery] = useState("");
  const requestVersion = useRef(0);
  const executingRef = useRef(false);

  useEffect(() => {
    requestVersion.current += 1;
  }, [connectionId]);

  const execute = useCallback(async (text = query) => {
    const normalized = typeof text === "string" ? text.trim() : "";
    if (!connectionId || !normalized || executingRef.current) return;

    const version = ++requestVersion.current;
    executingRef.current = true;
    setLoading(true);
    setError("");
    setResult(null);
    setExecutedQuery("");

    try {
      const response = await executeDatabaseQuery(connectionId, normalized);
      if (requestVersion.current !== version) return;

      if (
        !response ||
        typeof response !== "object" ||
        !Array.isArray(response.columns) ||
        !Array.isArray(response.rows) ||
        response.status !== "success"
      ) {
        throw new Error("The server returned an invalid query result.");
      }

      setResult(response);
      setExecutedQuery(normalized);
    } catch (requestError) {
      if (requestVersion.current !== version) return;
      setError(requestError.message || "The query could not be executed.");
    } finally {
      if (requestVersion.current === version) {
        executingRef.current = false;
        setLoading(false);
      }
    }
  }, [connectionId, query]);

  const clearQuery = useCallback(() => setQuery(""), []);

  const clearResults = useCallback(() => {
    requestVersion.current += 1;
    executingRef.current = false;
    setLoading(false);
    setResult(null);
    setError("");
    setExecutedQuery("");
  }, []);

  return {
    query,
    setQuery,
    result,
    error,
    loading,
    executedQuery,
    execute,
    clearQuery,
    clearResults,
  };
};
