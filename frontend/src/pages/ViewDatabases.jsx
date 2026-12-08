import { useState } from "react";
import { Database, ExternalLink, Plus, RefreshCw, Trash2, User, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { deleteDatabaseConnection } from "../api/connectionApi";
import { useConnections } from "../hooks/useConnections";

const SkeletonCard = () => (
  <div className="min-w-0 rounded-panel border border-border bg-surface p-5" aria-hidden="true">
    <div className="mb-5 h-10 w-10 animate-pulse rounded-control bg-surface-raised" />
    <div className="mb-3 h-5 w-2/3 animate-pulse rounded bg-surface-raised" />
    <div className="mb-5 h-4 w-1/2 animate-pulse rounded bg-surface-raised" />
    <div className="grid gap-3 border-t border-divider pt-4">
      <div className="h-4 animate-pulse rounded bg-surface-raised" />
      <div className="h-4 w-3/4 animate-pulse rounded bg-surface-raised" />
    </div>
  </div>
);

const ViewDatabases = () => {
  const { connections, loading, error, refreshConnections, removeConnection } = useConnections();
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const navigate = useNavigate();

  const handleRefresh = async () => {
    setActionError("");
    setNotice("");
    try {
      await refreshConnections();
    } catch {
      // Context exposes the safe fetch error in the shared error state.
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;

    setDeleting(true);
    setActionError("");
    setNotice("");

    try {
      await deleteDatabaseConnection(deleteTarget.id);
      removeConnection(deleteTarget.id);
      setNotice(`${deleteTarget.name} was deleted.`);
      setDeleteTarget(null);
    } catch (requestError) {
      setActionError(requestError.message || "Unable to delete this connection.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <main className="mx-auto min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-2 font-mono text-caption uppercase text-primary">Database registry</p>
          <h1 className="text-page-title font-semibold text-text-primary">Your Databases</h1>
          <p className="mt-2 max-w-2xl text-small leading-6 text-text-secondary">
            Manage and open your saved PostgreSQL connections.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:justify-end">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="inline-flex h-control items-center justify-center gap-2 rounded-control border border-border bg-surface px-3 text-small font-semibold text-text-primary hover:border-text-muted disabled:cursor-not-allowed disabled:opacity-60 sm:px-4"
          >
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <Link
            to="/connect-database"
            className="inline-flex h-control items-center justify-center gap-2 rounded-control bg-primary px-3 text-small font-semibold text-primary-foreground hover:bg-primary-hover sm:px-4"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Connect Database</span>
          </Link>
        </div>
      </div>

      {notice && (
        <div className="mb-5 rounded-control border border-success/30 bg-success-surface px-3 py-3 text-small text-success-foreground" role="status">
          {notice}
        </div>
      )}
      {actionError && (
        <div className="mb-5 rounded-control border border-error/30 bg-error-surface px-3 py-3 text-small text-error-foreground" role="alert">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((item) => <SkeletonCard key={item} />)}
        </div>
      ) : error ? (
        <section className="rounded-panel border border-error/30 bg-surface p-5 sm:p-8">
          <div className="grid min-h-48 place-items-center text-center">
            <div className="max-w-md">
              <h2 className="mb-2 text-section-title font-semibold text-text-primary">Couldn&apos;t load your databases</h2>
              <p className="mb-5 text-small leading-6 text-text-secondary">{error}</p>
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex h-control items-center justify-center gap-2 rounded-control border border-border bg-surface-raised px-4 text-small font-semibold text-text-primary hover:border-text-muted"
              >
                <RefreshCw className="size-4" aria-hidden="true" /> Retry
              </button>
            </div>
          </div>
        </section>
      ) : connections.length === 0 ? (
        <section className="rounded-panel border border-border bg-surface p-5 sm:p-8">
          <div className="grid min-h-64 place-items-center text-center">
            <div className="max-w-md">
              <span className="mx-auto mb-5 grid size-12 place-items-center rounded-control border border-border bg-surface-raised text-primary">
                <Database className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mb-2 text-section-title font-semibold text-text-primary">No databases connected</h2>
              <p className="mb-6 text-small leading-6 text-text-secondary">
                Save a PostgreSQL connection to make it available in your SQL workspace.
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
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {connections.map((connection) => (
            <article key={connection.id} className="min-w-0 rounded-panel border border-border bg-surface p-5 shadow-panel transition-colors hover:border-text-muted">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-control border border-border bg-surface-raised text-primary">
                    <Database className="size-4.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-small font-semibold text-text-primary">{connection.name}</h2>
                    <p className="mt-1 font-mono text-caption text-text-muted">PostgreSQL</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(connection)}
                  disabled={deleting && deleteTarget?.id === connection.id}
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-control border border-border text-text-muted hover:border-error/50 hover:text-error disabled:opacity-60"
                  aria-label={`Delete ${connection.name}`}
                  title="Delete connection"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>

              <dl className="grid gap-2 border-t border-divider pt-4 text-caption">
                <div className="flex justify-between gap-3"><dt className="text-text-muted">Database</dt><dd className="max-w-[65%] truncate text-right text-text-secondary">{connection.database}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-text-muted">Host</dt><dd className="max-w-[65%] truncate text-right text-text-secondary">{connection.host}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-text-muted">Port</dt><dd className="text-text-secondary">{connection.port}</dd></div>
                {connection.username && (
                  <div className="flex justify-between gap-3"><dt className="flex items-center gap-1 text-text-muted"><User className="size-3" aria-hidden="true" /> User</dt><dd className="max-w-[65%] truncate text-right text-text-secondary">{connection.username}</dd></div>
                )}
              </dl>

              <button
                type="button"
                onClick={() => navigate(`/databases/${connection.id}`)}
                className="mt-5 inline-flex h-control w-full items-center justify-center gap-2 rounded-control border border-border bg-surface-raised px-4 text-small font-semibold text-text-primary hover:border-primary hover:text-primary"
              >
                View Database <ExternalLink className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => navigate(`/sql-studio?connection=${encodeURIComponent(connection.id)}`)}
                className="mt-2 inline-flex h-control w-full items-center justify-center gap-2 rounded-control border border-border px-4 text-small font-semibold text-text-secondary hover:border-primary hover:text-primary"
              >
                Open in SQL Studio
              </button>
            </article>
          ))}
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="presentation">
          <div className="w-full max-w-md rounded-panel border border-border bg-surface p-5 shadow-popover sm:p-6" role="dialog" aria-modal="true" aria-labelledby="delete-title">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="mb-1 font-mono text-caption uppercase text-error">Delete connection</p>
                <h2 id="delete-title" className="text-section-title font-semibold text-text-primary">Delete {deleteTarget.name}?</h2>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-surface-raised hover:text-text-primary disabled:opacity-60"
                aria-label="Close delete confirmation"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-small leading-6 text-text-secondary">
              The saved database configuration will be removed from this workspace.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                autoFocus
                className="h-control rounded-control border border-border bg-surface-raised text-small font-semibold text-text-primary hover:border-text-muted disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="h-control rounded-control bg-error text-small font-semibold text-white hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

export default ViewDatabases;
