import { CheckCircle2, Database, Plus } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useConnections } from "../hooks/useConnections";

const Dashboard = () => {
  const { connections, loading } = useConnections();
  const location = useLocation();

  return (
    <main className="mx-auto min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {location.state?.connectionSaved && (
        <div className="mb-5 flex items-start gap-3 rounded-control border border-success/30 bg-success-surface px-3 py-3 text-small text-success-foreground" role="status">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>Database connection saved successfully.</span>
        </div>
      )}

      <div className="mb-6">
        <p className="mb-2 font-mono text-caption uppercase text-primary">Workspace</p>
        <h1 className="text-page-title font-semibold text-text-primary">Dashboard</h1>
      </div>

      {loading ? (
        <section className="grid min-h-64 place-items-center rounded-panel border border-border bg-surface">
          <div className="flex items-center gap-3 text-small text-text-secondary">
            <span className="session-spinner size-5" aria-hidden="true" /> Loading connections
          </div>
        </section>
      ) : connections.length === 0 ? (
        <section className="rounded-panel border border-border bg-surface p-5 shadow-panel sm:p-8">
          <div className="grid min-h-64 place-items-center text-center">
            <div className="max-w-md">
              <span className="mx-auto mb-5 grid size-12 place-items-center rounded-control border border-border bg-surface-raised text-primary">
                <Database className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mb-2 text-section-title font-semibold text-text-primary">Connect your PostgreSQL database</h2>
              <p className="mb-6 text-small leading-6 text-text-secondary">
                Add a database connection to begin preparing query and index analysis for your workspace.
              </p>
              <Link
                to="/connect-database"
                className="inline-flex h-control w-full items-center justify-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground hover:bg-primary-hover sm:w-auto"
              >
                <Plus className="size-4" aria-hidden="true" /> Connect Database
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <section className="grid gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-section-title font-semibold text-text-primary">Saved connections</h2>
              <p className="mt-1 text-small text-text-muted">{connections.length} configured database{connections.length === 1 ? "" : "s"}</p>
            </div>
            <Link
              to="/connect-database"
              className="inline-flex h-control items-center justify-center gap-2 rounded-control border border-border bg-surface px-4 text-small font-semibold text-text-primary hover:border-text-muted"
            >
              <Plus className="size-4" aria-hidden="true" /> Add connection
            </Link>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {connections.map((connection) => (
              <article key={connection.id} className="min-w-0 rounded-panel border border-border bg-surface p-4 shadow-panel">
                <div className="mb-4 flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-control border border-border bg-surface-raised text-primary">
                    <Database className="size-4.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-small font-semibold text-text-primary">{connection.name}</h3>
                    <p className="truncate font-mono text-caption text-text-muted">{connection.database}</p>
                  </div>
                </div>
                <dl className="grid gap-2 border-t border-divider pt-3 text-caption">
                  <div className="flex justify-between gap-3"><dt className="text-text-muted">Host</dt><dd className="max-w-[65%] truncate text-right text-text-secondary">{connection.host}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-text-muted">Port</dt><dd className="text-text-secondary">{connection.port}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
};

export default Dashboard;
