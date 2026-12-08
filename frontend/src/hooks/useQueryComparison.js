import { useCallback, useEffect, useRef, useState } from "react";
import { compareDatabaseQueries } from "../api/connectionApi";

export const useQueryComparison = (connectionId) => {
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  const pending = useRef(false);

  useEffect(() => {
    version.current += 1;
  }, [connectionId]);

  const runComparison = useCallback(async (originalQuery, optimizedQuery) => {
    const original = typeof originalQuery === "string" ? originalQuery.trim() : "";
    const optimized = typeof optimizedQuery === "string" ? optimizedQuery.trim() : "";
    if (!connectionId || !original || !optimized || pending.current) return;

    const requestVersion = ++version.current;
    pending.current = true;
    setLoading(true);
    setError("");
    setComparison(null);

    try {
      const response = await compareDatabaseQueries(connectionId, original, optimized);
      if (requestVersion !== version.current) return;
      setComparison(response);
    } catch (requestError) {
      if (requestVersion !== version.current) return;
      setError(requestError.message || "The query comparison could not be completed.");
    } finally {
      pending.current = false;
      if (requestVersion === version.current) setLoading(false);
    }
  }, [connectionId]);

  const invalidate = useCallback(() => {
    version.current += 1;
    pending.current = false;
    setLoading(false);
    setComparison(null);
    setError("");
  }, []);

  return { comparison, loading, error, runComparison, invalidate };
};
