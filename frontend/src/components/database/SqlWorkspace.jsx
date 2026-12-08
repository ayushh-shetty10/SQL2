import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryExecution } from "../../hooks/useQueryExecution";
import { useQueryPlan } from "../../hooks/useQueryPlan";
import QueryPlanView from "./QueryPlanView";
import Editor from "@monaco-editor/react";
import {
  CheckCircle2,
  Clock3,
  Columns3,
  GitBranch,
  Eraser,
  Play,
  RefreshCw,
  Rows3,
  Trash2,
  TriangleAlert,
} from "lucide-react";

const formatValue = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

const formatDuration = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return value < 1000 ? `${value.toFixed(value < 10 ? 2 : 0)} ms` : `${(value / 1000).toFixed(2)} s`;
};

const Metrics = ({ result }) => {
  if (!result) return null;

  const metrics = [
    { label: "Execution time", value: formatDuration(result.executionTimeMs), icon: Clock3 },
    { label: "Rows", value: Number.isInteger(result.rowCount) ? String(result.rowCount) : "-", icon: Rows3 },
    { label: "Columns", value: Number.isInteger(result.columnCount) ? String(result.columnCount) : String(result.columns?.length ?? 0), icon: Columns3 },
    { label: "Status", value: result.status || "success", icon: CheckCircle2 },
  ];

  return (
    <div className="grid grid-cols-2 border-b border-divider md:grid-cols-4">
      {metrics.map(({ label, value, icon: Icon }) => (
        <div key={label} className="flex min-w-0 items-center gap-3 border-b border-divider px-4 py-3 odd:border-r md:border-b-0 md:border-r md:last:border-r-0">
          <span className="grid size-8 shrink-0 place-items-center rounded-control border border-border bg-surface-raised text-primary"><Icon className="size-4" aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="text-caption text-text-muted">{label}</p>
            <p className="truncate font-mono text-small font-semibold capitalize text-text-primary" title={value}>{value}</p>
          </div>
        </div>
      ))}
    </div>
  );
};

const QueryResults = ({ result, loading, error, executedQuery, currentQuery }) => {
  const [copyLabel, setCopyLabel] = useState("Copy SQL");
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const columns = Array.isArray(result?.columns) ? result.columns : [];
  const columnNames = columns.map((column) => typeof column === "string" ? column : column.name).filter(Boolean);

  useEffect(() => {
    if (copyLabel !== "Copied") return;
    const timeout = window.setTimeout(() => setCopyLabel("Copy SQL"), 1200);
    return () => window.clearTimeout(timeout);
  }, [copyLabel]);

  const copySql = async () => {
    if (!executedQuery || !navigator.clipboard) return;
    await navigator.clipboard.writeText(executedQuery);
    setCopyLabel("Copied");
  };

  if (loading) {
    return (
      <div className="grid h-72 place-items-center text-small text-text-muted">
        <span className="flex items-center gap-2"><RefreshCw className="size-4 animate-spin" aria-hidden="true" /> Executing query...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid min-h-72 place-items-center px-4 py-8">
        <div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-4 py-4 text-center">
          <TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" />
          <p className="mt-2 text-small font-semibold text-error-foreground">Query execution failed</p>
          <p className="mt-1 text-small leading-5 text-text-secondary">{error}</p>
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="grid h-72 place-items-center px-4 text-center text-small text-text-muted">
        Run a query to view results.
      </div>
    );
  }

  const changedAfterExecution = Boolean(executedQuery && currentQuery.trim() !== executedQuery);

  return (
    <>
      {changedAfterExecution && (
        <div className="border-b border-divider bg-surface-raised px-4 py-2 text-caption text-text-muted">
          Showing results for the previously executed query.
        </div>
      )}
      {result.isCapped && (
        <div className="border-b border-warning/30 bg-warning-surface px-4 py-2 text-caption text-warning-foreground">
          {result.message || `Only the first ${rows.length} returned rows are shown.`}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="grid h-64 place-items-center px-4 text-center">
          <div>
            <Rows3 className="mx-auto size-5 text-text-muted" aria-hidden="true" />
            <p className="mt-2 text-small font-medium text-text-primary">No rows returned</p>
            <p className="mt-1 text-caption text-text-muted">The query completed successfully.</p>
          </div>
        </div>
      ) : columnNames.length === 0 ? (
        <div className="grid h-64 place-items-center text-small text-text-muted">No result columns returned</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-max border-collapse text-small">
            <thead className="sticky top-0 z-10 bg-surface-raised">
              <tr className="border-b border-divider text-left text-caption text-text-muted">
                <th className="w-14 px-3 py-3 text-right font-medium">#</th>
                {columnNames.map((column) => (
                  <th key={column} className="max-w-72 px-3 py-3 font-mono font-medium text-text-secondary">{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-divider last:border-b-0">
                  <td className="px-3 py-3 text-right font-mono text-caption text-text-muted">{rowIndex + 1}</td>
                  {columnNames.map((column) => {
                    const value = row[column];
                    const formatted = formatValue(value);
                    return (
                      <td key={column} className="max-w-72 px-3 py-3 align-top font-mono text-caption text-text-secondary">
                        {formatted === null
                          ? <span className="rounded-sm bg-surface-raised px-1.5 py-0.5 text-text-muted">NULL</span>
                          : <span className="block max-h-20 overflow-hidden wrap-break-word" title={formatted}>{formatted}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {executedQuery && (
        <div className="flex items-center justify-between border-t border-divider px-4 py-2">
          <p className="truncate pr-3 font-mono text-caption text-text-muted">{executedQuery}</p>
          <button type="button" onClick={copySql} className="h-control-sm shrink-0 rounded-control border border-border px-3 text-caption font-semibold text-text-primary hover:bg-surface-raised">
            {copyLabel}
          </button>
        </div>
      )}
    </>
  );
};

const SqlWorkspace = ({ connectionId }) => {
  const queryState = useQueryExecution(connectionId);
  const planState = useQueryPlan(connectionId);
  const editorRef = useRef(null);
  const workspaceRef = useRef(null);
  const dragRef = useRef(null);
  const [editorReady, setEditorReady] = useState(false);
  const [editorHeight, setEditorHeight] = useState(280);
  const [resizing, setResizing] = useState(false);
  const [resultView, setResultView] = useState("results");

  const execute = useCallback(() => {
    void queryState.execute(editorRef.current?.getValue() ?? queryState.query);
  }, [queryState]);

  const handleEditorMount = (editor, monaco) => {
    editorRef.current = editor;
    setEditorReady(true);
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
      () => execute()
    );
  };

  const handleEditorChange = (value) => {
    queryState.setQuery(value || "");
  };

  const canRun = Boolean(queryState.query.trim()) && !queryState.loading;
  const canAnalyze = Boolean(queryState.query.trim()) && !queryState.loading && !planState.loading;

  const explain = () => {
    setResultView("plan");
    void planState.analyze(editorRef.current?.getValue() ?? queryState.query, false);
  };

  const analyze = () => {
    setResultView("plan");
    void planState.analyze(editorRef.current?.getValue() ?? queryState.query, true);
  };

  const handleResizeStart = (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    event.preventDefault();
    setResizing(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: editorHeight,
    };
  };

  const handleResizeMove = (event) => {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;

    event.preventDefault();
    const workspaceHeight = workspaceRef.current?.clientHeight || window.innerHeight;
    const minimumEditor = 220;
    const minimumResults = 220;
    const dividerHeight = 12;
    const maximumEditor = Math.max(minimumEditor, workspaceHeight - minimumResults - dividerHeight);
    const nextHeight = dragRef.current.startHeight + event.clientY - dragRef.current.startY;
    setEditorHeight(Math.min(maximumEditor, Math.max(minimumEditor, nextHeight)));
  };

  const handleResizeKeyDown = (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const workspaceHeight = workspaceRef.current?.clientHeight || window.innerHeight;
    const maximumEditor = Math.max(220, workspaceHeight - 220 - 12);
    const delta = event.key === "ArrowUp" ? -24 : 24;
    setEditorHeight((current) =>
      Math.min(maximumEditor, Math.max(220, current + delta))
    );
  };

  useEffect(() => {
    if (!resizing) return;

    const handleWindowMove = (event) => {
      if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;

      event.preventDefault();
      const workspaceHeight = workspaceRef.current?.clientHeight || window.innerHeight;
      const minimumEditor = 220;
      const minimumResults = 220;
      const nextHeight = dragRef.current.startHeight + event.clientY - dragRef.current.startY;
      const maximumEditor = Math.max(minimumEditor, workspaceHeight - minimumResults - 12);
      setEditorHeight(Math.min(maximumEditor, Math.max(minimumEditor, nextHeight)));
    };

    const handleWindowEnd = (event) => {
      if (dragRef.current && event.pointerId !== undefined && dragRef.current.pointerId !== event.pointerId) return;
      dragRef.current = null;
      setResizing(false);
    };

    window.addEventListener("pointermove", handleWindowMove, { passive: false });
    window.addEventListener("pointerup", handleWindowEnd);
    window.addEventListener("pointercancel", handleWindowEnd);

    return () => {
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowEnd);
      window.removeEventListener("pointercancel", handleWindowEnd);
    };
  }, [resizing]);

  const handleResizeEnd = (event) => {
    setResizing(false);
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  };

  return (
    <div ref={workspaceRef} className={`flex h-auto min-h-180 flex-col bg-background lg:h-full lg:min-h-0 ${resizing ? "select-none" : ""}`}>
      <section className="flex shrink-0 flex-col border-b border-divider bg-surface lg:min-h-0" style={{ height: `${editorHeight}px` }}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div>
            <p className="font-mono text-caption text-primary">SQL</p>
            <h2 className="text-small font-semibold text-text-primary">Query editor</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={queryState.clearQuery} disabled={!queryState.query || queryState.loading} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50">
              <Eraser className="size-4" aria-hidden="true" /> Clear query
            </button>
            <button type="button" onClick={() => { setResultView("results"); queryState.clearResults(); planState.clear(); }} disabled={queryState.loading || planState.loading || (!queryState.result && !queryState.error && !planState.plan && !planState.error)} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50">
              <Trash2 className="size-4" aria-hidden="true" /> Clear results
            </button>
            <button type="button" onClick={explain} disabled={!canAnalyze} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50">
              <GitBranch className="size-4" aria-hidden="true" /> Explain
            </button>
            <button type="button" onClick={analyze} disabled={!canAnalyze} className="inline-flex h-control items-center gap-2 rounded-control border border-primary/40 px-3 text-small font-semibold text-primary hover:bg-accent disabled:opacity-50">
              {planState.loadingType === "analyze" ? <RefreshCw className="size-4 animate-spin" aria-hidden="true" /> : <GitBranch className="size-4" aria-hidden="true" />}
              {planState.loadingType === "analyze" ? "Analyzing" : "Analyze"}
            </button>
            <button type="button" onClick={execute} disabled={!canRun} className="inline-flex h-control items-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
              {queryState.loading ? <RefreshCw className="size-4 animate-spin" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {queryState.loading ? "Running" : "Run query"}
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 border-t border-divider">
          <Editor
            height="100%"
            language="sql"
            theme="vs-dark"
            value={queryState.query}
            onChange={handleEditorChange}
            onMount={handleEditorMount}
            loading={<div className="grid h-full place-items-center text-small text-text-muted">Loading SQL editor...</div>}
            options={{
              automaticLayout: true,
              fontSize: 13,
              lineNumbers: "on",
              minimap: { enabled: false },
              wordWrap: "on",
              scrollBeyondLastLine: false,
              padding: { top: 12, bottom: 12 },
              tabSize: 2,
              insertSpaces: true,
              overviewRulerBorder: false,
              renderLineHighlight: "line",
              suggestOnTriggerCharacters: true,
            }}
          />
        </div>
        <div className="flex items-center justify-between border-t border-divider px-4 py-2 text-caption text-text-muted">
          <span>{editorReady ? "SQL" : "Starting editor"}</span>
          <span>Ctrl + Enter to run</span>
        </div>
      </section>

      <div
        role="separator"
        aria-label="Resize SQL editor and results"
        aria-orientation="horizontal"
        tabIndex={0}
        onPointerDown={handleResizeStart}
        onPointerMove={handleResizeMove}
        onPointerUp={handleResizeEnd}
        onPointerCancel={handleResizeEnd}
        onKeyDown={handleResizeKeyDown}
        onLostPointerCapture={() => {
          dragRef.current = null;
          setResizing(false);
        }}
        className="relative z-20 h-3 shrink-0 touch-none cursor-row-resize select-none border-y border-divider bg-surface-raised"
      >
        <span className="absolute left-1/2 top-1/2 h-1 w-10 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-text-muted/70" />
      </div>

      <section className="min-h-90 flex-1 overflow-visible border-t border-divider bg-surface lg:min-h-55 lg:overflow-y-auto">
        <nav className="flex h-11 overflow-x-auto border-b border-divider px-2" aria-label="SQL output views">
          {[{ id: "results", label: "Results" }, { id: "plan", label: "Execution Plan" }].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setResultView(tab.id)}
              className={`shrink-0 border-b-2 px-3 text-small font-medium ${resultView === tab.id ? "border-primary text-primary" : "border-transparent text-text-secondary hover:text-text-primary"}`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {resultView === "plan" ? (
          <QueryPlanView
            key={`${planState.analyzedQuery}:${planState.plan?.executionTimeMs ?? "estimated"}`}
            planState={planState}
            currentQuery={queryState.query}
          />
        ) : (
          <>
            <Metrics result={queryState.result} />
            <QueryResults
          result={queryState.result}
          loading={queryState.loading}
          error={queryState.error}
          executedQuery={queryState.executedQuery}
          currentQuery={queryState.query}
            />
          </>
        )}
      </section>
    </div>
  );
};

export default SqlWorkspace;
