import { ArrowLeft, Database, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";

const WorkspaceHeader = ({ connection, schemas, selectedSchema, onSchemaChange, onRefresh, refreshing, loadingSchemas, view, onViewChange, search, onSearch }) => (
  <header className="border-b border-divider bg-surface">
    <div className="px-4 py-4 sm:px-6 lg:px-8">
      <div className="mb-4 flex min-w-0 items-center gap-3">
        <Link to="/databases" className="inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-border text-text-secondary hover:text-text-primary" aria-label="Back to databases">
          <ArrowLeft className="size-4.5" aria-hidden="true" />
        </Link>
        <span className="grid size-11 shrink-0 place-items-center rounded-control border border-border bg-surface-raised text-primary">
          <Database className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="mb-1 font-mono text-caption uppercase text-primary">PostgreSQL</p>
          <h1 className="truncate text-section-title font-semibold text-text-primary">{connection.name}</h1>
          <p className="truncate text-caption text-text-muted">{connection.database} · {connection.host}:{connection.port}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
          <label className="flex items-center gap-2 text-small text-text-secondary">
            <span className="shrink-0 font-medium">Schema</span>
            <select
              value={selectedSchema}
              onChange={(event) => onSchemaChange(event.target.value)}
              disabled={loadingSchemas || schemas.length === 0}
              className="h-control min-w-0 flex-1 rounded-control border border-border bg-surface-raised px-3 text-small text-text-primary outline-none focus:border-focus focus:ring-2 focus:ring-focus/20 sm:w-44"
            >
              {schemas.length === 0 && <option value="">No schemas</option>}
              {schemas.map((schema) => <option key={schema} value={schema}>{schema}</option>)}
            </select>
          </label>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex h-control items-center justify-center gap-2 rounded-control border border-border bg-surface-raised px-3 text-small font-semibold text-text-primary hover:border-text-muted disabled:opacity-60"
          >
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-3 rounded-control border border-border bg-surface-raised p-1">
          {["Schema Diagram", "Tables", "SQL"].map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => onViewChange(label)}
              className={`h-9 rounded-[5px] px-3 text-small font-medium ${view === label ? "bg-accent text-accent-foreground" : "text-text-secondary hover:text-text-primary"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {view !== "SQL" && <div className="mt-3">
        <input
          type="search"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Search tables"
          className="h-control w-full rounded-control border border-border bg-surface-raised px-3 text-small text-text-primary outline-none placeholder:text-text-muted focus:border-focus focus:ring-2 focus:ring-focus/20 sm:max-w-xs"
          aria-label="Search tables"
        />
      </div>}
    </div>
  </header>
);

export default WorkspaceHeader;
