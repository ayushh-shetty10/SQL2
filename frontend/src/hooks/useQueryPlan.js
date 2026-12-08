import { useCallback, useEffect, useRef, useState } from "react";
import { getDatabaseQueryPlan } from "../api/connectionApi";

export const useQueryPlan = (connectionId) => {
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingType, setLoadingType] = useState(null);
  const [error, setError] = useState("");
  const [analyzedQuery, setAnalyzedQuery] = useState("");
  const requestVersion = useRef(0);
  const pendingRef = useRef(false);

  useEffect(() => {
    requestVersion.current += 1;
  }, [connectionId]);

  const analyze = useCallback(async (query, analyzeExecution = false) => {
    const normalized = typeof query === "string" ? query.trim() : "";
    if (!connectionId || !normalized || pendingRef.current) return;

    const version = ++requestVersion.current;
    pendingRef.current = true;
    setLoading(true);
    setLoadingType(analyzeExecution ? "analyze" : "explain");
    setError("");
    setPlan(null);

    try {
      const response = await getDatabaseQueryPlan(connectionId, normalized, analyzeExecution);
      if (requestVersion.current !== version) return;

      if (
        !response ||
        typeof response !== "object" ||
        response.status !== "success" ||
        !Array.isArray(response.nodes) ||
        !response.summary
      ) {
        throw new Error("The server returned an invalid query plan.");
      }

      setPlan(response);
      setAnalyzedQuery(normalized);
    } catch (requestError) {
      if (requestVersion.current !== version) return;
      setError(requestError.message || "The query plan could not be generated.");
    } finally {
      if (requestVersion.current === version) {
        pendingRef.current = false;
        setLoading(false);
        setLoadingType(null);
      }
    }
  }, [connectionId]);

  const clear = useCallback(() => {
    requestVersion.current += 1;
    pendingRef.current = false;
    setLoading(false);
    setLoadingType(null);
    setPlan(null);
    setError("");
    setAnalyzedQuery("");
  }, []);

  return {
    plan,
    loading,
    loadingType,
    error,
    analyzedQuery,
    analyze,
    clear,
  };
};
