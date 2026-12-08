import { useState } from "react";
import { CheckCircle2, LockKeyhole, XCircle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import Field from "../components/database/Field";
import { testDatabaseConnection, saveDatabaseConnection } from "../api/connectionApi";
import { useConnections } from "../hooks/useConnections";

const initialForm = {
  name: "",
  host: "",
  port: "5432",
  database: "",
  username: "",
  password: "",
};

const snapshot = (form) => JSON.stringify({
  name: form.name.trim(),
  host: form.host.trim(),
  port: Number(form.port),
  database: form.database.trim(),
  username: form.username.trim(),
  password: form.password,
});

const ConnectDatabase = () => {
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testedSnapshot, setTestedSnapshot] = useState(null);
  const navigate = useNavigate();
  const { refreshConnections } = useConnections();

  const updateField = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setTestedSnapshot(null);
    setError("");
    setSuccess("");
  };

  const validate = () => {
    if (!form.name.trim() || !form.host.trim() || !form.database.trim() || !form.username.trim() || !form.password) {
      throw new Error("Connection name, host, database, username, and password are required.");
    }
    const port = Number(form.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Port must be an integer between 1 and 65535.");
    }
    if (form.name.trim().length > 80) {
      throw new Error("Connection name must be 80 characters or fewer.");
    }
  };

  const payload = () => ({
    name: form.name.trim(),
    host: form.host.trim(),
    port: Number(form.port),
    database: form.database.trim(),
    username: form.username.trim(),
    password: form.password,
  });

  const handleTest = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    try {
      validate();
    } catch (validationError) {
      setError(validationError.message);
      return;
    }

    setTesting(true);
    try {
      const result = await testDatabaseConnection(payload());
      setTestedSnapshot(snapshot(form));
      setSuccess(result.message || "PostgreSQL connection successful.");
    } catch (requestError) {
      setTestedSnapshot(null);
      setError(requestError.message);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    try {
      validate();
    } catch (validationError) {
      setError(validationError.message);
      return;
    }

    if (testedSnapshot !== snapshot(form)) {
      setError("Test the current connection values successfully before saving.");
      return;
    }

    setSaving(true);
    try {
      await saveDatabaseConnection(payload());
      await refreshConnections();
      navigate("/dashboard", { replace: true, state: { connectionSaved: true } });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const busy = testing || saving;

  return (
    <main className="mx-auto min-w-0 max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="mb-6">
        <p className="mb-2 font-mono text-caption uppercase text-primary">Database setup</p>
        <h1 className="text-page-title font-semibold text-text-primary">Connect Database</h1>
        <p className="mt-2 max-w-2xl text-small leading-6 text-text-secondary">
          Test and save a PostgreSQL connection for this workspace.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="min-w-0 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6">
          {error && (
            <div className="mb-5 flex items-start gap-3 rounded-control border border-error/30 bg-error-surface px-3 py-3 text-small text-error-foreground" role="alert">
              <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="wrap-break-word">{error}</span>
            </div>
          )}
          {success && (
            <div className="mb-5 flex items-start gap-3 rounded-control border border-success/30 bg-success-surface px-3 py-3 text-small text-success-foreground" role="status">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{success}</span>
            </div>
          )}

          <form className="grid min-w-0 gap-5" onSubmit={handleSave}>
            <Field
              label="Connection name"
              name="name"
              maxLength={80}
              placeholder="Production PostgreSQL"
              helper="A label only you use to identify this connection."
              value={form.name}
              onChange={updateField}
              required
              disabled={busy}
            />

            <div className="grid min-w-0 gap-5 sm:grid-cols-[minmax(0,1fr)_140px]">
              <Field
                label="Host"
                name="host"
                placeholder="db.example.internal"
                value={form.host}
                onChange={updateField}
                required
                disabled={busy}
              />
              <Field
                label="Port"
                name="port"
                type="number"
                inputMode="numeric"
                min="1"
                max="65535"
                value={form.port}
                onChange={updateField}
                required
                disabled={busy}
              />
            </div>

            <div className="grid min-w-0 gap-5 sm:grid-cols-2">
              <Field
                label="Database name"
                name="database"
                placeholder="analytics"
                value={form.database}
                onChange={updateField}
                required
                disabled={busy}
              />
              <Field
                label="Username"
                name="username"
                autoComplete="username"
                placeholder="readonly_analyst"
                value={form.username}
                onChange={updateField}
                required
                disabled={busy}
              />
            </div>

            <Field
              label="Password"
              name="password"
              type="password"
              password
              autoComplete="new-password"
              placeholder="Database password"
              value={form.password}
              onChange={updateField}
              required
              disabled={busy}
            />

            <div className="grid gap-3 border-t border-divider pt-5 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleTest}
                disabled={busy}
                className="inline-flex h-control items-center justify-center rounded-control border border-border bg-surface-raised px-4 text-small font-semibold text-text-primary hover:border-text-muted disabled:cursor-not-allowed disabled:opacity-60"
              >
                {testing ? "Testing connection..." : "Test Connection"}
              </button>
              <button
                type="submit"
                disabled={busy || testedSnapshot !== snapshot(form)}
                className="inline-flex h-control items-center justify-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? "Connecting..." : "Connect Database"}
              </button>
            </div>
          </form>
        </section>

        <aside className="rounded-panel border border-border bg-surface p-5 lg:h-fit">
          <span className="mb-4 grid size-10 place-items-center rounded-control border border-border bg-surface-raised text-primary">
            <LockKeyhole className="size-4.5" aria-hidden="true" />
          </span>
          <h2 className="mb-2 text-small font-semibold text-text-primary">Credential handling</h2>
          <p className="text-caption leading-5 text-text-muted">
            Database passwords are sent securely and stored encrypted. They are never returned by the application API.
          </p>
        </aside>
      </div>
    </main>
  );
};

export default ConnectDatabase;
