import { useCallback, useEffect, useRef, useState } from "react";
import { recommendDatabaseIndexes } from "../api/connectionApi";

const emptyState = (connectionId, query) => ({
  connectionId,
  query,
  result: null,
  loading: false,
  error: "",
  analyzedQuery: "",
});

export const useIndexAdvisor = (connectionId, query) => {
  const currentQuery = typeof query === "string" ? query.trim() : "";
  const [requestState, setRequestState] = useState(() => emptyState(connectionId, currentQuery));
  const requestVersion = useRef(0);
  const pendingRef = useRef(false);
  const hasCurrentState = requestState.connectionId === connectionId && requestState.query === currentQuery;

  useEffect(() => {
    requestVersion.current += 1;
    pendingRef.current = false;
    return () => {
      requestVersion.current += 1;
      pendingRef.current = false;
    };
  }, [connectionId, query]);

  const analyze = useCallback(async (queryText = query) => {
    const normalized = typeof queryText === "string" ? queryText.trim() : "";
    if (!connectionId || !normalized || pendingRef.current) return;

    const version = ++requestVersion.current;
    pendingRef.current = true;
    setRequestState({
      ...emptyState(connectionId, normalized),
      loading: true,
    });

    try {
      const response = await recommendDatabaseIndexes(connectionId, normalized);
      if (requestVersion.current !== version) return;
      if (!response || typeof response !== "object" || response.status !== "success") {
        throw new Error("The server returned an invalid index-advisor response.");
      }
      setRequestState({
        connectionId,
        query: normalized,
        result: response,
        loading: true,
        error: "",
        analyzedQuery: normalized,
      });
    } catch (requestError) {
      if (requestVersion.current !== version) return;
      setRequestState({
        ...emptyState(connectionId, normalized),
        loading: true,
        error: requestError.message || "Index analysis could not be completed.",
      });
    } finally {
      if (requestVersion.current === version) {
        pendingRef.current = false;
        setRequestState((current) => (
          current.connectionId === connectionId && current.query === normalized
            ? { ...current, loading: false }
            : current
        ));
      }
    }
  }, [connectionId, query]);

  const clear = useCallback(() => {
    requestVersion.current += 1;
    pendingRef.current = false;
    setRequestState(emptyState(connectionId, currentQuery));
  }, [connectionId, currentQuery]);

  return {
    result: hasCurrentState ? requestState.result : null,
    loading: hasCurrentState && requestState.loading,
    error: hasCurrentState ? requestState.error : "",
    analyzedQuery: hasCurrentState ? requestState.analyzedQuery : "",
    analyze,
    clear,
  };
};
