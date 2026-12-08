import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthProvider";
import { ConnectionProvider } from "./context/ConnectionProvider";
import { GuestRoute, ProtectedRoute } from "./components/AuthRoute";
import DashboardLayout from "./components/DashboardLayout";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import ConnectDatabase from "./pages/ConnectDatabase";
import ViewDatabases from "./pages/ViewDatabases";
import DatabaseWorkspace from "./pages/DatabaseWorkspace";
import SqlStudio from "./pages/SqlStudio";

const App = () => {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ConnectionProvider>
          <Routes>
            <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
            <Route path="/register" element={<GuestRoute><Register /></GuestRoute>} />
            <Route
              element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}
            >
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/databases" element={<ViewDatabases />} />
              <Route path="/databases/:id" element={<DatabaseWorkspace />} />
              <Route path="/sql-studio" element={<SqlStudio />} />
              <Route path="/connect-database" element={<ConnectDatabase />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </ConnectionProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;