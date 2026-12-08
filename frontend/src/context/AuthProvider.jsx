import { useEffect, useState } from "react";
import * as authApi from "../api/authApi";
import { AuthContext } from "./AuthContext";

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState("initializing");

  useEffect(() => {
    let active = true;

    authApi.getCurrentUser()
      .then(({ user: currentUser }) => {
        if (active) {
          setUser(currentUser);
          setStatus("authenticated");
        }
      })
      .catch(() => {
        if (active) {
          setUser(null);
          setStatus("unauthenticated");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const signIn = async (credentials) => {
    const { user: authenticatedUser } = await authApi.login(credentials);
    setUser(authenticatedUser);
    setStatus("authenticated");
    return authenticatedUser;
  };

  const signUp = async (credentials) => {
    const { user: authenticatedUser } = await authApi.register(credentials);
    setUser(authenticatedUser);
    setStatus("authenticated");
    return authenticatedUser;
  };

  const signOut = async () => {
    try {
      await authApi.logout();
      return true;
    } catch {
      return false;
    } finally {
      setUser(null);
      setStatus("unauthenticated");
    }
  };

  return (
    <AuthContext.Provider value={{ user, status, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};
