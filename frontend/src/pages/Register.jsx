import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthField from "../components/auth/AuthField";
import AuthLayout from "../components/auth/AuthLayout";
import { useAuth } from "../hooks/useAuth";

const Register = () => {
  const [form, setForm] = useState({ username: "", email: "", password: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const { signUp } = useAuth();

  const updateField = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    const username = form.username.trim();
    const email = form.email.trim().toLowerCase();
    if (username.length < 3 || username.length > 30 || !/^[A-Za-z0-9_-]+$/.test(username)) {
      setError("Username must be 3–30 characters and use only letters, numbers, underscores, or hyphens.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Enter a valid email address.");
      return;
    }
    if (form.password.length < 8 || form.password.length > 72) {
      setError("Password must be between 8 and 72 characters.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await signUp({ username, email, password: form.password });
      navigate("/", { replace: true });
    } catch (requestError) {
      setError(requestError.message || "Unable to create your account. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      mode="register"
      eyebrow="Start with a clear plan"
      title="Build a better view of your database."
      description="Create an account to keep your SQL performance work organized in one private workspace."
    >
      {error && <p className="mb-4 rounded-control border border-error/30 bg-error-surface px-3 py-2 text-small text-error-foreground" role="alert">{error}</p>}
      <form className="grid gap-4" onSubmit={handleSubmit}>
        <AuthField
          label="Username"
          name="username"
          autoComplete="username"
          minLength={3}
          maxLength={30}
          placeholder="analyst_name"
          value={form.username}
          onChange={updateField}
          required
          disabled={submitting}
        />
        <AuthField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          value={form.email}
          onChange={updateField}
          required
          disabled={submitting}
        />
        <AuthField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          placeholder="At least 8 characters"
          value={form.password}
          onChange={updateField}
          required
          disabled={submitting}
        />
        <AuthField
          label="Confirm password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          placeholder="Enter your password again"
          value={form.confirmPassword}
          onChange={updateField}
          required
          disabled={submitting}
        />
        <button
          className="mt-1 inline-flex h-control w-full items-center justify-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          type="submit"
          disabled={submitting}
        >
          {submitting && <span className="button-spinner" aria-hidden="true" />}
          {submitting ? "Creating account..." : "Create account"}
        </button>
      </form>
      <p className="mt-5 border-t border-divider pt-4 text-center text-small text-text-secondary">
        Already have an account? <Link className="font-semibold text-primary hover:text-primary-hover" to="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
};

export default Register;
