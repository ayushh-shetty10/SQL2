import { useEffect, useState } from "react";
import * as connectionApi from "../api/connectionApi";
import { useAuth } from "../hooks/useAuth";
import { ConnectionContext } from "./ConnectionContext";

export const ConnectionProvider = ({ children }) => {
  const { status } = useAuth();
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refreshConnections = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await connectionApi.getDatabaseConnections();
      setConnections(data.connections || []);
      return data.connections || [];
    } catch (requestError) {
      setError(requestError.message || "Unable to load saved connections.");
      throw requestError;
    } finally {
      setLoading(false);
    }
  };

  const removeConnection = (connectionId) => {
    setConnections((current) =>
      current.filter((connection) => connection.id !== connectionId)
    );
  };

  useEffect(() => {
    if (status !== "authenticated") return;

    let active = true;

    connectionApi.getDatabaseConnections()
      .then((data) => {
        if (active) setConnections(data.connections || []);
      })
      .catch((requestError) => {
        if (active) {
          setConnections([]);
          setError(requestError.message || "Unable to load saved connections.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [status]);

  return (
    <ConnectionContext.Provider value={{ connections, loading, error, refreshConnections, removeConnection, setConnections }}>
      {children}
    </ConnectionContext.Provider>
  );
};
