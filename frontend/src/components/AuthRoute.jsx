import { Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

const SessionLoading = () => (
  <main className="session-loading" aria-label="Checking your session">
    <span className="session-spinner" />
    <span>Checking secure session</span>
  </main>
);

export const ProtectedRoute = ({ children }) => {
  const { status } = useAuth();
  if (status === "initializing") return <SessionLoading />;
  if (status !== "authenticated") return <Navigate to="/login" replace />;
  return children;
};

export const GuestRoute = ({ children }) => {
  const { status } = useAuth();
  if (status === "initializing") return <SessionLoading />;
  if (status === "authenticated") return <Navigate to="/" replace />;
  return children;
};
