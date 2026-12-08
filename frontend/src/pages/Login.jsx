import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import AuthField from "../components/auth/AuthField";
import AuthLayout from "../components/auth/AuthLayout";
import { useAuth } from "../hooks/useAuth";

const Login = () => {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn } = useAuth();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      await signIn({ identifier: identifier.trim(), password });
      navigate("/", { replace: true });
    } catch (requestError) {
      setError(requestError.message || "Unable to sign in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      mode="login"
      eyebrow="SQL performance · index advisor"
      title="Find the work hiding inside every query."
      description="Sign in to review execution plans, understand database bottlenecks, and make optimization work measurable."
    >
      {location.state?.notice && <p className="mb-4 rounded-control border border-warning/30 bg-warning-surface px-3 py-2 text-small text-warning-foreground" role="status">{location.state.notice}</p>}
      {error && <p className="mb-4 rounded-control border border-error/30 bg-error-surface px-3 py-2 text-small text-error-foreground" role="alert">{error}</p>}
      <form className="grid gap-5" onSubmit={handleSubmit}>
        <AuthField
          label="Email or username"
          name="identifier"
          type="text"
          autoComplete="username"
          placeholder="you@company.com or username"
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          required
          disabled={submitting}
        />
        <AuthField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          disabled={submitting}
        />
        <button
          className="mt-1 inline-flex h-control w-full items-center justify-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          type="submit"
          disabled={submitting}
        >
          {submitting && <span className="button-spinner" aria-hidden="true" />}
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
      <p className="mt-6 border-t border-divider pt-5 text-center text-small text-text-secondary">
        New to QueryBench? <Link className="font-semibold text-primary hover:text-primary-hover" to="/register">Create an account</Link>
      </p>
    </AuthLayout>
  );
};

export default Login;
