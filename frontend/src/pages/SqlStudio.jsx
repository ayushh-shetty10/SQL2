import { useCallback, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Editor from "@monaco-editor/react";
import {
  CheckCircle2,
  Database,
  Eraser,
  GitBranch,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useConnections } from "../hooks/useConnections";
import { useQueryExecution } from "../hooks/useQueryExecution";
import { useQueryPlan } from "../hooks/useQueryPlan";
import { useSqlAnalysis } from "../hooks/useSqlAnalysis";
import { useQueryComparison } from "../hooks/useQueryComparison";
import { useIndexAdvisor } from "../hooks/useIndexAdvisor";
import QueryPlanView from "../components/database/QueryPlanView";
import StudioOptimizationView from "../components/database/StudioOptimizationView";
import IndexAdvisorView from "../components/database/IndexAdvisorView";
import PerformanceView from "../components/database/PerformanceView";

const formatDuration = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return value < 1000 ? `${value.toFixed(value < 10 ? 2 : 0)} ms` : `${(value / 1000).toFixed(2)} s`;
};

const severityTone = (severity) => {
  if (severity === "HIGH") return "border-error/40 bg-error-surface text-error-foreground";
  if (severity === "MEDIUM") return "border-warning/40 bg-warning-surface text-warning-foreground";
  return "border-border bg-surface-raised text-text-secondary";
};

const AnalysisView = ({ state, currentQuery }) => {
  if (state.analysisLoading) {
    return <div className="grid h-72 place-items-center text-small text-text-muted"><span className="flex items-center gap-2"><RefreshCw className="size-4 animate-spin" aria-hidden="true" /> Analyzing SQL...</span></div>;
  }
  if (state.error) {
    return <div className="grid min-h-72 place-items-center px-4 py-8"><div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-4 py-4 text-center"><TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" /><p className="mt-2 text-small font-semibold text-error-foreground">Analysis failed</p><p className="mt-1 text-small leading-5 text-text-secondary">{state.error}</p></div></div>;
  }
  if (!state.analysis) {
    return <div className="grid h-72 place-items-center px-4 text-center text-small text-text-muted">Analyze a query to inspect optimization opportunities.</div>;
  }

  const findings = Array.isArray(state.analysis.findings) ? state.analysis.findings : [];
  const changed = Boolean(state.analyzedQuery && currentQuery.trim() !== state.analyzedQuery);

  return (
    <div>
      {changed && <div className="border-b border-divider bg-surface-raised px-4 py-2 text-caption text-text-muted">Showing findings for the previously analyzed query.</div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3">
        <div><p className="text-small font-semibold text-text-primary">{state.analysis.summary?.overallAssessment || "Analysis complete"}</p><p className="mt-1 text-caption text-text-muted">{findings.length} finding{findings.length === 1 ? "" : "s"}</p></div>
        <div className="flex gap-2 text-caption"><span className="rounded-sm border border-error/40 px-2 py-1 text-error">High {state.analysis.summary?.highPriority || 0}</span><span className="rounded-sm border border-warning/40 px-2 py-1 text-warning">Medium {state.analysis.summary?.mediumPriority || 0}</span><span className="rounded-sm border border-border px-2 py-1 text-text-muted">Low {state.analysis.summary?.lowPriority || 0}</span></div>
      </div>
      {findings.length === 0 ? <div className="grid h-64 place-items-center px-4 text-center text-small text-text-muted">No optimization findings were detected.</div> : (
        <div className="divide-y divide-divider">
          {findings.map((finding) => (
            <article key={`${finding.id}:${JSON.stringify(finding.evidence || {})}`} className="px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-caption text-primary">{finding.id}</p><h3 className="mt-1 text-small font-semibold text-text-primary">{finding.ruleName || finding.title}</h3></div><div className="flex gap-2"><span className={`rounded-sm border px-2 py-1 text-caption font-semibold ${severityTone(finding.severity)}`}>{finding.severity || "LOW"}</span>{finding.confidence && <span className="rounded-sm border border-border px-2 py-1 text-caption text-text-muted">{finding.confidence} confidence</span>}</div></div>
              {finding.description && <p className="mt-3 text-caption leading-5 text-text-secondary">{finding.description}</p>}
              {finding.reason && <p className="mt-2 text-caption leading-5 text-text-muted">Reason: {finding.reason}</p>}
              {finding.suggestion && <p className="mt-2 text-caption leading-5 text-text-primary">Suggestion: {finding.suggestion}</p>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

const MetricRow = ({ label, original, optimized }) => (
  <div className="grid grid-cols-[minmax(120px,1fr)_minmax(100px,1fr)_minmax(100px,1fr)] gap-3 border-b border-divider px-4 py-3 text-caption last:border-b-0">
    <span className="text-text-muted">{label}</span><span className="wrap-break-word font-mono text-text-primary">{original ?? "Not available"}</span><span className="wrap-break-word font-mono text-text-primary">{optimized ?? "Not available"}</span>
  </div>
);

const ComparisonView = ({ comparisonState, originalQuery, optimizedQuery, stale, onRun }) => {
  if (comparisonState.loading) return <div className="grid h-72 place-items-center text-small text-text-muted"><span className="flex items-center gap-2"><RefreshCw className="size-4 animate-spin" aria-hidden="true" /> Comparing queries...</span></div>;
  if (comparisonState.error) return <div className="grid min-h-72 place-items-center px-4 py-8"><div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-4 py-4 text-center"><TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" /><p className="mt-2 text-small font-semibold text-error-foreground">Comparison failed</p><p className="mt-1 text-small leading-5 text-text-secondary">{comparisonState.error}</p><button type="button" onClick={() => onRun(originalQuery, optimizedQuery)} disabled={!originalQuery.trim() || !optimizedQuery.trim() || stale} className="mt-4 h-control rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:opacity-50">Retry comparison</button></div></div>;

  const comparison = comparisonState.comparison;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3"><div><p className="text-small font-semibold text-text-primary">Original vs. optimized</p><p className="mt-1 text-caption text-text-muted">Executes both read-only queries in a consistent transaction snapshot.</p></div><button type="button" onClick={() => onRun(originalQuery, optimizedQuery)} disabled={!originalQuery.trim() || !optimizedQuery.trim() || comparisonState.loading || stale} className="inline-flex h-control items-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:opacity-50"><ShuffleIcon /> Run comparison</button></div>
      {stale && <div className="border-b border-warning/30 bg-warning-surface px-4 py-2 text-caption text-warning-foreground">The editor now contains a different query than this optimization pair. Optimize the current query before comparing it.</div>}
      {!comparison ? <div className="grid h-64 place-items-center px-4 text-center text-small text-text-muted">Run a comparison to measure both queries and compare their returned rows.</div> : (
        <>
          <div className="border-b border-divider px-4 py-4"><p className="text-caption text-text-muted">Result comparison</p><p className={`mt-1 text-section-title font-semibold ${comparison.status === "Equivalent" ? "text-success" : comparison.status === "Inconclusive" ? "text-warning" : "text-error"}`}>{comparison.status}</p><p className="mt-2 text-caption leading-5 text-text-secondary">{comparison.explanation}</p></div>
          <div className="overflow-x-auto"><div className="min-w-155"><div className="grid grid-cols-[minmax(120px,1fr)_minmax(100px,1fr)_minmax(100px,1fr)] gap-3 border-b border-divider bg-surface-raised px-4 py-2 text-caption font-semibold text-text-secondary"><span>Metric</span><span>Original</span><span>Optimized</span></div><MetricRow label="Execution time" original={formatDuration(comparison.original?.executionTimeMs)} optimized={formatDuration(comparison.optimized?.executionTimeMs)} /><MetricRow label="Rows returned" original={String(comparison.original?.rowCount ?? "-")} optimized={String(comparison.optimized?.rowCount ?? "-")} /><MetricRow label="Columns" original={String(comparison.original?.columns?.length ?? "-")} optimized={String(comparison.optimized?.columns?.length ?? "-")} /><MetricRow label="Status" original={comparison.original?.status || "-"} optimized={comparison.optimized?.status || "-"} /><MetricRow label="Capped" original={typeof comparison.original?.capped === "boolean" ? (comparison.original.capped ? "Yes" : "No") : null} optimized={typeof comparison.optimized?.capped === "boolean" ? (comparison.optimized.capped ? "Yes" : "No") : null} /></div></div>
        </>
      )}
    </div>
  );
};

const ShuffleIcon = () => <GitBranch className="size-4" aria-hidden="true" />;

const ResultsView = ({ queryState, currentQuery }) => {
  if (queryState.loading) return <div className="grid h-72 place-items-center text-small text-text-muted"><span className="flex items-center gap-2"><RefreshCw className="size-4 animate-spin" aria-hidden="true" /> Executing query...</span></div>;
  if (queryState.error) return <div className="grid min-h-72 place-items-center px-4 py-8"><div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-4 py-4 text-center"><TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" /><p className="mt-2 text-small font-semibold text-error-foreground">Query execution failed</p><p className="mt-1 text-small leading-5 text-text-secondary">{queryState.error}</p></div></div>;
  if (!queryState.result) return <div className="grid h-72 place-items-center px-4 text-center text-small text-text-muted">Run a query to view results.</div>;

  const rows = Array.isArray(queryState.result.rows) ? queryState.result.rows : [];
  const columns = Array.isArray(queryState.result.columns) ? queryState.result.columns : [];
  const names = columns.map((column) => typeof column === "string" ? column : column.name).filter(Boolean);
  const stale = Boolean(queryState.executedQuery && currentQuery.trim() !== queryState.executedQuery);

  return (
    <div>
      {stale && <div className="border-b border-divider bg-surface-raised px-4 py-2 text-caption text-text-muted">Showing results for the previously executed query.</div>}
      {queryState.result.isCapped && <div className="border-b border-warning/30 bg-warning-surface px-4 py-2 text-caption text-warning-foreground">{queryState.result.message || `Only the first ${rows.length} returned rows are shown.`}</div>}
      {rows.length === 0 ? <div className="grid h-64 place-items-center text-small text-text-muted">No rows returned.</div> : names.length === 0 ? <div className="grid h-64 place-items-center text-small text-text-muted">No result columns returned.</div> : (
        <div className="overflow-x-auto"><table className="w-full min-w-max border-collapse text-small"><thead className="sticky top-0 bg-surface-raised"><tr className="border-b border-divider text-left text-caption text-text-muted"><th className="px-3 py-3 text-right">#</th>{names.map((name) => <th key={name} className="max-w-72 px-3 py-3 font-mono font-medium">{name}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className="border-b border-divider"><td className="px-3 py-3 text-right font-mono text-caption text-text-muted">{rowIndex + 1}</td>{names.map((name) => { const value = row[name]; return <td key={name} className="max-w-72 px-3 py-3 align-top font-mono text-caption text-text-secondary">{value === null || value === undefined ? <span className="rounded-sm bg-surface-raised px-1.5 py-0.5 text-text-muted">NULL</span> : <span className="block max-h-20 overflow-hidden wrap-break-word">{typeof value === "object" ? JSON.stringify(value) : String(value)}</span>}</td>; })}</tr>)}</tbody></table></div>
      )}
    </div>
  );
};

const SqlStudio = () => {
  const { connections, loading: loadingConnections, error: connectionError } = useConnections();
  const [searchParams] = useSearchParams();
  const preferredConnection = searchParams.get("connection");
  const [connectionId, setConnectionId] = useState(preferredConnection || "");
  const effectiveConnectionId = connectionId && connections.some((item) => item.id === connectionId)
    ? connectionId
    : preferredConnection && connections.some((item) => item.id === preferredConnection)
      ? preferredConnection
      : connections[0]?.id || "";

  const [tab, setTab] = useState("results");
  const [optimizedText, setOptimizedText] = useState("");
  const [indexAdvisorFilter, setIndexAdvisorFilter] = useState("all");

  const queryState = useQueryExecution(effectiveConnectionId);
  const planState = useQueryPlan(effectiveConnectionId);
  const studioState = useSqlAnalysis(effectiveConnectionId);
  const comparisonState = useQueryComparison(effectiveConnectionId);
  const indexAdvisorState = useIndexAdvisor(effectiveConnectionId, queryState.query);
  const editorRef = useRef(null);

  const selectedConnection = useMemo(() => connections.find((connection) => connection.id === effectiveConnectionId) || null, [connections, effectiveConnectionId]);
  const canRun = Boolean(effectiveConnectionId && queryState.query.trim() && !queryState.loading);
  const canAnalyze = canRun && !planState.loading && !studioState.analysisLoading && !studioState.optimizationLoading;
  const comparisonOriginalQuery = studioState.optimization?.originalQuery || queryState.query;
  const comparisonIsStale = Boolean(
    studioState.optimization
    && queryState.query.trim() !== comparisonOriginalQuery.trim()
    && queryState.query.trim() !== optimizedText.trim()
  );

  const execute = useCallback(() => void queryState.execute(editorRef.current?.getValue() ?? queryState.query), [queryState]);
  const analyze = () => { setTab("analysis"); void studioState.analyze(editorRef.current?.getValue() ?? queryState.query, false); };
  const explain = () => { setTab("plan"); void planState.analyze(editorRef.current?.getValue() ?? queryState.query, false); };
  const optimize = async () => {
    setTab("optimization");
    comparisonState.invalidate();
    indexAdvisorState.clear();
    setOptimizedText("");
    const response = await studioState.optimize(editorRef.current?.getValue() ?? queryState.query);
    setOptimizedText(response?.optimizedQuery || "");
  };
  const analyzeIndexes = () => {
    setTab("index-advisor");
    setIndexAdvisorFilter("all");
    void indexAdvisorState.analyze(editorRef.current?.getValue() ?? queryState.query);
  };

  const handleOriginalChange = (value) => {
    queryState.setQuery(value || "");
    comparisonState.invalidate();
    indexAdvisorState.clear();
    setIndexAdvisorFilter("all");
  };

  const handleOptimizedChange = (value) => {
    setOptimizedText(value || "");
    comparisonState.invalidate();
  };

  const clearResults = () => {
    queryState.clearResults();
    planState.clear();
    studioState.clear();
    comparisonState.invalidate();
    indexAdvisorState.clear();
    setIndexAdvisorFilter("all");
    setOptimizedText("");
  };
  const clearQuery = () => {
    queryState.clearQuery();
    comparisonState.invalidate();
    indexAdvisorState.clear();
    setIndexAdvisorFilter("all");
  };

  const handleEditorMount = (editor, monaco) => {
    editorRef.current = editor;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => execute());
  };

  if (loadingConnections) return <main className="grid min-h-[calc(100vh-64px)] place-items-center text-small text-text-muted">Loading database connections...</main>;

  if (!loadingConnections && connections.length === 0) {
    return <main className="mx-auto max-w-3xl px-4 py-12 text-center"><span className="mx-auto grid size-12 place-items-center rounded-control border border-border bg-surface text-primary"><Database className="size-5" /></span><h1 className="mt-4 text-page-title font-semibold text-text-primary">No database connections</h1><p className="mt-2 text-small text-text-secondary">Connect a PostgreSQL database before opening SQL Studio.</p><Link to="/connect-database" className="mt-5 inline-flex h-control items-center rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground">Connect database</Link></main>;
  }

  return (
    <main className="min-w-0 bg-background">
      <header className="border-b border-divider bg-surface px-4 py-5 sm:px-6 lg:px-8"><div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"><div><p className="mb-1 font-mono text-caption uppercase text-primary">SQL Studio</p><h1 className="text-page-title font-semibold text-text-primary">Write, analyze, optimize and understand SQL</h1></div><label className="flex min-w-0 items-center gap-3 text-small text-text-secondary"><span className="shrink-0 font-medium">Database</span><select value={effectiveConnectionId} onChange={(event) => { setConnectionId(event.target.value); setTab("results"); setOptimizedText(""); setIndexAdvisorFilter("all"); queryState.clearResults(); planState.clear(); studioState.clear(); comparisonState.invalidate(); indexAdvisorState.clear(); }} className="h-control min-w-0 rounded-control border border-border bg-surface-raised px-3 text-text-primary sm:w-72"><option value="">Select a connection</option>{connections.map((connection) => <option key={connection.id} value={connection.id}>{connection.name} · {connection.database}</option>)}</select></label></div>{selectedConnection && <p className="mt-3 font-mono text-caption text-text-muted">{selectedConnection.database} · {selectedConnection.host}:{selectedConnection.port}</p>}{connectionError && <p className="mt-2 text-caption text-error">{connectionError}</p>}</header>

      <section className="min-h-[calc(100vh-180px)] bg-surface">
        <div className="border-b border-divider bg-surface"><div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"><div><p className="font-mono text-caption text-primary">Editor</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" onClick={clearQuery} disabled={!queryState.query || queryState.loading} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary disabled:opacity-50"><Eraser className="size-4" aria-hidden="true" /> Clear</button><button type="button" onClick={clearResults} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary"><Trash2 className="size-4" aria-hidden="true" /> Clear results</button><button type="button" onClick={explain} disabled={!canAnalyze} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary disabled:opacity-50"><GitBranch className="size-4" aria-hidden="true" /> Explain</button><button type="button" onClick={analyze} disabled={!canAnalyze} className="inline-flex h-control items-center gap-2 rounded-control border border-primary/40 px-3 text-small font-semibold text-primary disabled:opacity-50"><CheckCircle2 className="size-4" aria-hidden="true" /> {studioState.analysisLoading ? "Analyzing" : "Analyze"}</button><button type="button" onClick={optimize} disabled={!canAnalyze} className="inline-flex h-control items-center gap-2 rounded-control border border-primary/40 px-3 text-small font-semibold text-primary disabled:opacity-50"><Sparkles className="size-4" aria-hidden="true" /> {studioState.optimizationLoading ? "Optimizing" : "Optimize"}</button><button type="button" onClick={analyzeIndexes} disabled={!canRun || indexAdvisorState.loading} className="inline-flex h-control items-center gap-2 rounded-control border border-primary/40 px-3 text-small font-semibold text-primary disabled:opacity-50"><Database className="size-4" aria-hidden="true" /> {indexAdvisorState.loading ? "Indexing" : "Index advisor"}</button><button type="button" onClick={execute} disabled={!canRun} className="inline-flex h-control items-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:opacity-50"><Play className="size-4" aria-hidden="true" /> {queryState.loading ? "Running" : "Run"}</button></div></div><div className="h-72 border-t border-divider sm:h-80"><Editor height="100%" language="sql" theme="vs-dark" value={queryState.query} onChange={handleOriginalChange} onMount={handleEditorMount} loading={<div className="grid h-full place-items-center text-small text-text-muted">Loading SQL editor...</div>} options={{ automaticLayout: true, fontSize: 13, lineNumbers: "on", minimap: { enabled: false }, wordWrap: "on", scrollBeyondLastLine: false, padding: { top: 12, bottom: 12 }, tabSize: 2, insertSpaces: true }} /></div></div>

        <section className="min-h-105 bg-surface">
          <nav className="flex h-12 overflow-x-auto border-b border-divider px-2" aria-label="SQL Studio output views">
            {[
              { id: "results", label: "Results" },
              { id: "analysis", label: "Analysis" },
              { id: "plan", label: "Execution Plan" },
              { id: "optimization", label: "Optimization" },
              { id: "comparison", label: "Comparison" },
              { id: "index-advisor", label: "Index Advisor" },
              { id: "performance", label: "Performance" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={tab === item.id ? "page" : undefined}
                className={`shrink-0 border-b-2 px-3 text-small font-medium ${tab === item.id ? "border-primary text-primary" : "border-transparent text-text-secondary hover:text-text-primary"}`}
              >
                {item.label}
              </button>
            ))}
          </nav>
          {tab === "plan" && <QueryPlanView planState={planState} currentQuery={queryState.query} />}
          {tab === "analysis" && <AnalysisView state={studioState} currentQuery={queryState.query} />}
          {tab === "optimization" && (
            <StudioOptimizationView
              optimization={studioState.optimization}
              loading={studioState.optimizationLoading}
              error={studioState.error && studioState.optimizationLoading === false ? studioState.error : ""}
              optimizedText={optimizedText}
              currentQuery={queryState.query}
              onOptimizedTextChange={handleOptimizedChange}
              onReplaceMainEditor={(text) => { handleOriginalChange(text); setOptimizedText(text); }}
              onInvalidateComparison={comparisonState.invalidate}
            />
          )}
          {tab === "comparison" && (
            <ComparisonView
              comparisonState={comparisonState}
              originalQuery={comparisonOriginalQuery}
              optimizedQuery={optimizedText}
              stale={comparisonIsStale}
              onRun={comparisonState.runComparison}
            />
          )}
          {tab === "index-advisor" && (
            <IndexAdvisorView
              state={indexAdvisorState}
              query={queryState.query}
              connectionId={effectiveConnectionId}
              filter={indexAdvisorFilter}
              onFilterChange={setIndexAdvisorFilter}
              onAnalyze={indexAdvisorState.analyze}
            />
          )}
          {tab === "performance" && (
            <PerformanceView
              comparisonState={comparisonState}
              originalQuery={comparisonOriginalQuery}
              optimizedQuery={optimizedText}
              stale={comparisonIsStale}
              onRun={comparisonState.runComparison}
            />
          )}
          {tab === "results" && <ResultsView queryState={queryState} currentQuery={queryState.query} />}
        </section>
      </section>
    </main>
  );
};

export default SqlStudio;
