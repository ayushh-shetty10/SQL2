import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  KeyRound,
  Link2,
  RefreshCw,
  Rows3,
  TableProperties,
  X,
} from "lucide-react";

const PAGE_SIZE = 20;

const normalizeArray = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];

  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return [];

  return trimmed
    .slice(1, -1)
    .split(",")
    .map((item) => item.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
};

const formatValue = (value) => {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};

const StateBlock = ({ status, error, onRetry, emptyText, children }) => {
  if (status === "loading" || status === "idle") {
    return (
      <div className="grid min-h-48 place-items-center text-small text-text-muted">
        <span className="flex items-center gap-2"><RefreshCw className="size-4 animate-spin" aria-hidden="true" /> Loading...</span>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="grid min-h-48 place-items-center px-4 text-center">
        <div>
          <p className="text-small text-error">{error}</p>
          <button type="button" onClick={onRetry} className="mt-4 inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-primary">
            <RefreshCw className="size-4" aria-hidden="true" /> Retry
          </button>
        </div>
      </div>
    );
  }

  if (children) return children;

  return (
    <div className="grid min-h-48 place-items-center text-center text-small text-text-muted">
      {emptyText}
    </div>
  );
};

const ColumnsTab = ({ state, constraints, onRetry }) => {
  const constraintRows = Array.isArray(constraints?.data) ? constraints.data : [];
  const primaryColumns = new Set();
  const foreignColumns = new Set();

  constraintRows.forEach((constraint) => {
    const type = String(constraint.constraint_type || "").toUpperCase();
    const columns = normalizeArray(constraint.columns);
    if (type.includes("PRIMARY")) columns.forEach((column) => primaryColumns.add(column));
    if (type.includes("FOREIGN")) columns.forEach((column) => foreignColumns.add(column));
  });

  const rows = Array.isArray(state.data) ? state.data : [];
  const content = rows.length ? (
    <div className="overflow-x-auto">
      <table className="w-full min-w-175 border-collapse text-small">
        <thead>
          <tr className="border-b border-divider text-left text-caption text-text-muted">
            <th className="sticky left-0 z-10 bg-surface px-3 py-3 font-medium">Column</th>
            <th className="px-3 py-3 font-medium">Data type</th>
            <th className="px-3 py-3 font-medium">Nullable</th>
            <th className="px-3 py-3 font-medium">Default</th>
            <th className="px-3 py-3 font-medium">Key</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((column) => {
            const name = column.column_name;
            return (
              <tr key={name} className="border-b border-divider last:border-b-0">
                <td className="sticky left-0 max-w-56 bg-surface px-3 py-3 font-mono text-text-primary">
                  <span className="block truncate" title={name}>{name}</span>
                </td>
                <td className="max-w-64 px-3 py-3 font-mono text-caption text-text-secondary">
                  <span className="block truncate" title={column.data_type || column.information_schema_type}>{column.data_type || column.information_schema_type || "-"}</span>
                </td>
                <td className="px-3 py-3 text-text-secondary">{column.is_nullable ? "YES" : column.is_nullable === false ? "NO" : "-"}</td>
                <td className="max-w-72 px-3 py-3 font-mono text-caption text-text-secondary">
                  <span className="block truncate" title={column.column_default == null ? "NULL" : String(column.column_default)}>{column.column_default == null ? "NULL" : String(column.column_default)}</span>
                </td>
                <td className="px-3 py-3">
                  <div className="flex gap-1.5">
                    {primaryColumns.has(name) && <span className="inline-flex items-center gap-1 rounded-sm bg-accent px-2 py-1 text-caption font-semibold text-accent-foreground"><KeyRound className="size-3" aria-hidden="true" />PK</span>}
                    {foreignColumns.has(name) && <span className="inline-flex items-center gap-1 rounded-sm border border-info/40 px-2 py-1 text-caption font-semibold text-info"><Link2 className="size-3" aria-hidden="true" />FK</span>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  ) : null;

  return (
    <StateBlock
      status={state.status}
      error={state.error}
      onRetry={onRetry}
      emptyText="No columns returned for this table"
      children={content}
    />
  );
};

const ConstraintsTab = ({ state, onRetry }) => {
  const rows = Array.isArray(state.data) ? state.data : [];
  const content = rows.length ? (
    <div className="divide-y divide-divider">
      {rows.map((constraint) => {
        const type = String(constraint.constraint_type || "UNKNOWN");
        const columns = normalizeArray(constraint.columns);
        const referencedColumns = normalizeArray(constraint.referenced_columns);
        const tone = type.includes("PRIMARY")
          ? "border-primary/40 bg-accent text-accent-foreground"
          : type.includes("FOREIGN")
            ? "border-info/40 bg-info/10 text-info"
            : type.includes("UNIQUE")
              ? "border-success/40 bg-success/10 text-success"
              : "border-border bg-surface-raised text-text-secondary";

        return (
          <article key={constraint.constraint_name} className="px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-all font-mono text-small font-semibold text-text-primary">{constraint.constraint_name || "Unnamed constraint"}</p>
                <span className={`mt-2 inline-flex rounded-sm border px-2 py-1 text-caption font-semibold ${tone}`}>{type}</span>
              </div>
              {columns.length > 0 && (
                <span className="rounded-sm bg-surface-raised px-2 py-1 font-mono text-caption text-text-muted">{columns.length} column{columns.length === 1 ? "" : "s"}</span>
              )}
            </div>

            <dl className="mt-4 grid gap-3 text-small sm:grid-cols-2">
              {columns.length > 0 && (
                <div>
                  <dt className="text-caption text-text-muted">Source column(s)</dt>
                  <dd className="mt-1 wrap-break-word font-mono text-text-primary">{columns.join(", ")}</dd>
                </div>
              )}
              {constraint.referenced_table && (
                <div>
                  <dt className="text-caption text-text-muted">Referenced table</dt>
                  <dd className="mt-1 wrap-break-word font-mono text-text-primary">{constraint.referenced_schema ? `${constraint.referenced_schema}.${constraint.referenced_table}` : constraint.referenced_table}</dd>
                </div>
              )}
              {referencedColumns.length > 0 && (
                <div>
                  <dt className="text-caption text-text-muted">Referenced column(s)</dt>
                  <dd className="mt-1 wrap-break-word font-mono text-text-primary">{referencedColumns.join(", ")}</dd>
                </div>
              )}
              {constraint.definition && (
                <div className="sm:col-span-2">
                  <dt className="text-caption text-text-muted">Definition</dt>
                  <dd className="mt-1 wrap-break-word font-mono text-caption leading-5 text-text-secondary">{constraint.definition}</dd>
                </div>
              )}
            </dl>
          </article>
        );
      })}
    </div>
  ) : null;

  return <StateBlock status={state.status} error={state.error} onRetry={onRetry} emptyText="No constraints returned for this table" children={content} />;
};

const IndexesTab = ({ state, onRetry }) => {
  const rows = Array.isArray(state.data) ? state.data : [];
  const content = rows.length ? (
    <div className="overflow-x-auto">
      <table className="w-full min-w-190 border-collapse text-small">
        <thead>
          <tr className="border-b border-divider text-left text-caption text-text-muted">
            <th className="px-4 py-3 font-medium">Index</th>
            <th className="px-4 py-3 font-medium">Columns</th>
            <th className="px-4 py-3 font-medium">Unique</th>
            <th className="px-4 py-3 font-medium">Method</th>
            <th className="px-4 py-3 font-medium">Definition</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((index) => {
            const columns = normalizeArray(index.columns);
            return (
              <tr key={index.index_name} className="border-b border-divider align-top last:border-b-0">
                <td className="max-w-56 px-4 py-3">
                  <span className="block break-all font-mono font-semibold text-text-primary">{index.index_name || "Unnamed index"}</span>
                  {index.is_primary && <span className="mt-1 inline-flex items-center gap-1 rounded-sm bg-accent px-2 py-1 text-caption text-accent-foreground"><Check className="size-3" aria-hidden="true" />Primary</span>}
                </td>
                <td className="max-w-72 px-4 py-3 font-mono text-caption text-text-secondary">{columns.length ? columns.join(", ") : "-"}</td>
                <td className="px-4 py-3"><span className={`rounded-sm border px-2 py-1 text-caption font-semibold ${index.is_unique ? "border-success/40 bg-success/10 text-success" : "border-border text-text-muted"}`}>{index.is_unique ? "Unique" : "Non-unique"}</span></td>
                <td className="px-4 py-3 font-mono text-caption text-text-secondary">{index.method || "-"}</td>
                <td className="max-w-96 px-4 py-3 font-mono text-caption leading-5 text-text-secondary"><span className="block max-h-24 overflow-y-auto wrap-break-word">{index.definition || "-"}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  ) : null;

  return <StateBlock status={state.status} error={state.error} onRetry={onRetry} emptyText="No indexes returned for this table" children={content} />;
};

const DataTab = ({ state, onRetry, offset, setOffset }) => {
  const rowData = state.data || { columns: [], rows: [], pagination: null };
  const rows = Array.isArray(rowData.rows) ? rowData.rows : [];
  const columns = Array.isArray(rowData.columns) ? rowData.columns : (rows[0] ? Object.keys(rows[0]) : []);
  const pagination = rowData.pagination || {};
  const limit = Number(pagination.limit || PAGE_SIZE);
  const currentOffset = Number(pagination.offset ?? offset);
  const hasMore = Boolean(pagination.hasMore);
  const page = Math.floor(currentOffset / limit) + 1;

  const content = rows.length ? (
    <>
      <div className="overflow-x-auto border-b border-divider">
        <table className="w-full min-w-max border-collapse text-small">
          <thead>
            <tr className="border-b border-divider text-left text-caption text-text-muted">
              {columns.map((column) => <th key={column} className="max-w-72 px-3 py-3 font-mono font-medium">{column}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={`${currentOffset}-${rowIndex}`} className="border-b border-divider last:border-b-0">
                {columns.map((column) => {
                  const value = row[column];
                  return (
                    <td key={column} className="max-w-72 px-3 py-3 align-top font-mono text-caption text-text-secondary">
                      {value === null || value === undefined
                        ? <span className="rounded-sm bg-surface-raised px-1.5 py-0.5 text-text-muted">NULL</span>
                        : <span className="block max-h-20 overflow-hidden wrap-break-word" title={formatValue(value)}>{formatValue(value)}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <p className="text-caption text-text-muted">Page {page} · Rows {currentOffset + 1}-{currentOffset + rows.length}</p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setOffset(Math.max(0, currentOffset - limit))} disabled={state.status === "loading" || currentOffset === 0} className="h-control-sm rounded-control border border-border px-3 text-caption font-semibold text-text-primary disabled:cursor-not-allowed disabled:opacity-50">Previous</button>
          <button type="button" onClick={() => setOffset(currentOffset + limit)} disabled={state.status === "loading" || !hasMore} className="h-control-sm rounded-control border border-border px-3 text-caption font-semibold text-text-primary disabled:cursor-not-allowed disabled:opacity-50">Next</button>
        </div>
      </div>
    </>
  ) : null;

  return (
    <>
      <StateBlock status={state.status} error={state.error} onRetry={onRetry} emptyText={currentOffset === 0 ? "This table has no rows" : "No rows on this page"} children={content} />
    </>
  );
};

const TableInspector = ({ tableName, schema, tab, onTabChange, data, onLoadTab, onRefreshTab, onClose, refreshingTab }) => {
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (tab === "rows") onLoadTab("rows", { limit: PAGE_SIZE, offset });
    else onLoadTab(tab);
  }, [tab, tableName, schema, offset, onLoadTab]);

  const tabs = useMemo(() => [
    { id: "columns", label: "Columns", icon: TableProperties },
    { id: "constraints", label: "Constraints", icon: Link2 },
    { id: "indexes", label: "Indexes", icon: KeyRound },
    { id: "rows", label: "Data", icon: Rows3 },
  ], []);

  const retry = () => {
    if (tab === "rows") onRefreshTab("rows", { limit: PAGE_SIZE, offset });
    else onRefreshTab(tab);
  };

  return (
    <aside className="fixed inset-0 z-40 flex min-w-0 flex-col border-l border-divider bg-surface shadow-popover lg:absolute lg:left-auto lg:right-0 lg:top-0 lg:h-full lg:w-[min(560px,56vw)]" aria-label="Table inspector">
      <header className="shrink-0 border-b border-divider bg-surface">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-5">
          <button type="button" onClick={onClose} className="inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-border text-text-secondary hover:text-text-primary" aria-label="Close table inspector">
            <ArrowLeft className="size-4 lg:hidden" aria-hidden="true" /><X className="hidden size-4 lg:block" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-caption text-primary">{schema}</p>
            <h2 className="truncate font-mono text-section-title font-semibold text-text-primary" title={tableName}>{tableName}</h2>
          </div>
          <button type="button" onClick={retry} disabled={refreshingTab} className="inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-border text-text-secondary hover:text-text-primary disabled:opacity-50" aria-label="Refresh selected table metadata">
            <RefreshCw className={`size-4 ${refreshingTab ? "animate-spin" : ""}`} aria-hidden="true" />
          </button>
        </div>

        <nav className="flex overflow-x-auto border-t border-divider px-2" aria-label="Table inspector tabs">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => onTabChange(id)} className={`flex h-12 shrink-0 items-center gap-2 border-b-2 px-3 text-small font-medium ${tab === id ? "border-primary text-primary" : "border-transparent text-text-secondary hover:text-text-primary"}`}>
              <Icon className="size-4" aria-hidden="true" />{label}
            </button>
          ))}
        </nav>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-surface">
        {tab === "columns" && <ColumnsTab state={data.columns} constraints={data.constraints} onRetry={retry} />}
        {tab === "constraints" && <ConstraintsTab state={data.constraints} onRetry={retry} />}
        {tab === "indexes" && <IndexesTab state={data.indexes} onRetry={retry} />}
        {tab === "rows" && <DataTab state={data.rows} onRetry={retry} offset={offset} setOffset={setOffset} />}
      </div>
    </aside>
  );
};

export default TableInspector;

