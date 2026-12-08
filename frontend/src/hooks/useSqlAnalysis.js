import { useCallback, useEffect, useRef, useState } from "react";
import {
  analyzeDatabaseQuery,
  optimizeDatabaseQuery,
} from "../api/connectionApi";

export const useSqlAnalysis = (connectionId) => {
  const [analysis, setAnalysis] = useState(null);
  const [optimization, setOptimization] = useState(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [optimizationLoading, setOptimizationLoading] = useState(false);
  const [error, setError] = useState("");
  const [analyzedQuery, setAnalyzedQuery] = useState("");
  const [optimizedSourceQuery, setOptimizedSourceQuery] = useState("");
  const version = useRef(0);
  const pending = useRef(new Set());

  useEffect(() => {
    version.current += 1;
  }, [connectionId]);

  const analyze = useCallback(async (query, analyzeExecution = false) => {
    const normalized = typeof query === "string" ? query.trim() : "";
    if (!connectionId || !normalized || pending.current.has("analysis")) return;

    const requestVersion = ++version.current;
    pending.current.add("analysis");
    setAnalysisLoading(true);
    setError("");
    setAnalysis(null);

    try {
      const response = await analyzeDatabaseQuery(connectionId, normalized, analyzeExecution);
      if (requestVersion !== version.current) return;
      setAnalysis(response);
      setAnalyzedQuery(normalized);
    } catch (requestError) {
      if (requestVersion !== version.current) return;
      setError(requestError.message || "SQL analysis could not be completed.");
    } finally {
      pending.current.delete("analysis");
      if (requestVersion === version.current) setAnalysisLoading(false);
    }
  }, [connectionId]);

  const optimize = useCallback(async (query) => {
    const normalized = typeof query === "string" ? query.trim() : "";
    if (!connectionId || !normalized || pending.current.has("optimization")) return;

    const requestVersion = ++version.current;
    pending.current.add("optimization");
    setOptimizationLoading(true);
    setError("");
    setOptimization(null);

    try {
      const response = await optimizeDatabaseQuery(connectionId, normalized);
      if (requestVersion !== version.current) return;

      if (!response || typeof response !== "object" || !Array.isArray(response.appliedTransformations)) {
        throw new Error("The server returned an invalid optimization response.");
      }

      setOptimization(response);
      setOptimizedSourceQuery(normalized);
      return response;
    } catch (requestError) {
      if (requestVersion !== version.current) return;
      setError(requestError.message || "SQL optimization could not be completed.");
    } finally {
      pending.current.delete("optimization");
      if (requestVersion === version.current) setOptimizationLoading(false);
    }
  }, [connectionId]);

  const clear = useCallback(() => {
    version.current += 1;
    pending.current.clear();
    setAnalysis(null);
    setOptimization(null);
    setAnalysisLoading(false);
    setOptimizationLoading(false);
    setError("");
    setAnalyzedQuery("");
    setOptimizedSourceQuery("");
  }, []);

  return {
    analysis,
    optimization,
    analysisLoading,
    optimizationLoading,
    error,
    analyzedQuery,
    optimizedSourceQuery,
    analyze,
    optimize,
    clear,
  };
};
