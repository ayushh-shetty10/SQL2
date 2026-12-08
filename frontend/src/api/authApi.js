const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

const request = async (path, body) => {
  const response = await fetch(`${API_BASE_URL}/auth${path}`, {
    method: body ? "POST" : "GET",
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || "The request could not be completed.");
  }
  return data;
};

export const register = (credentials) => request("/register", credentials);
export const login = (credentials) => request("/login", credentials);
export const logout = () => request("/logout", {});
export const getCurrentUser = () => request("/me");
