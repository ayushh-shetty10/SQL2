import { useState } from "react";
import Editor from "@monaco-editor/react";
import {
  Check,
  Copy,
  Database,
  Gauge,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import {
  getIndexAdvisorEmptyState,
  getIndexAdvisorSections,
} from "./indexAdvisorViewUtils";

const confidenceTone = {
  high: "border-success/35 bg-success-surface text-success-foreground",
  medium: "border-warning/35 bg-warning-surface text-warning-foreground",
  low: "border-border bg-surface-raised text-text-secondary",
};

const relationshipTone = {
  EXACT_DUPLICATE: "border-warning/40 bg-warning-surface text-warning-foreground",
  LEFT_PREFIX_OVERLAP: "border-info/40 bg-info-surface text-info-foreground",
  POSSIBLE_OVERLAP: "border-warning/40 bg-warning-surface text-warning-foreground",
  NO_OVERLAP: "border-border bg-surface-raised text-text-secondary",
  UNKNOWN: "border-border bg-surface-raised text-text-muted",
};

const SummaryCard = ({ label, value, tone = "text-text-primary" }) => (
  <div className="rounded-panel border border-border bg-background px-4 py-3 shadow-panel">
    <p className="text-caption text-text-muted">{label}</p>
    <p className={`mt-1 font-mono text-section-title font-semibold ${tone}`}>{value}</p>
  </div>
);

const CopySqlButton = ({ sql }) => {
  const [message, setMessage] = useState("");

  const copy = async () => {
    if (!navigator.clipboard?.writeText) {
      setMessage("Clipboard unavailable");
      return;
    }
    try {
      await navigator.clipboard.writeText(sql);
      setMessage("Copied");
    } catch {
      setMessage("Copy failed");
    }
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={copy}
        className="inline-flex h-control-sm items-center gap-2 rounded-control border border-border px-3 text-caption font-semibold text-text-secondary hover:bg-surface-raised hover:text-text-primary"
      >
        {message === "Copied" ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
        {message || "Copy SQL"}
      </button>
    </div>
  );
};

const CoverageDetails = ({ recommendation }) => {
  const coverage = recommendation.coverage;
  const indexes = Array.isArray(recommendation.existingIndexes) ? recommendation.existingIndexes : [];
  if (!coverage && indexes.length === 0) return null;

  return (
    <details className="group rounded-control border border-border bg-background">
      <summary className="cursor-pointer list-none px-3 py-2 text-caption font-semibold text-text-secondary marker:hidden">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span>Existing index coverage</span>
          {coverage?.status && (
            <span className="rounded-sm border border-border bg-surface-raised px-2 py-1 font-mono text-[0.6875rem] text-text-primary">
              {coverage.status}
            </span>
          )}
        </span>
      </summary>
      <div className="space-y-3 border-t border-divider px-3 py-3">
        {coverage?.reason && <p className="text-caption leading-5 text-text-secondary">{coverage.reason}</p>}
        {Array.isArray(coverage?.coveredBy) && coverage.coveredBy.length > 0 && (
          <p className="text-caption text-text-muted">Covered by: <span className="font-mono text-text-secondary">{coverage.coveredBy.join(", ")}</span></p>
        )}
        {Array.isArray(coverage?.consideredIndexes) && coverage.consideredIndexes.length > 0 && (
          <ul className="grid gap-2">
            {coverage.consideredIndexes.map((item, index) => (
              <li key={`${item.indexName || "index"}-${index}`} className="rounded-control border border-divider px-3 py-2">
                <p className="font-mono text-caption text-text-primary">{item.indexName || "Existing index"} <span className="text-text-muted">· {item.status || "UNKNOWN"}</span></p>
                {item.reason && <p className="mt-1 text-caption leading-5 text-text-muted">{item.reason}</p>}
              </li>
            ))}
          </ul>
        )}
        {indexes.length > 0 && (
          <div className="space-y-2">
            <p className="text-caption font-semibold text-text-secondary">Index metadata</p>
            {indexes.map((index) => (
              <div key={index.name} className="rounded-control border border-divider px-3 py-2">
                <p className="font-mono text-caption text-text-primary">{index.name}</p>
                <p className="mt-1 text-caption text-text-muted">
                  {(Array.isArray(index.columns) ? index.columns : []).join(", ") || "Key columns unavailable"}
                  {index.method ? ` · ${index.method}` : ""}
                  {index.isUnique ? " · unique" : ""}
                  {index.isPartial ? " · partial" : ""}
                </p>
                {Array.isArray(index.includeColumns) && index.includeColumns.length > 0 && (
                  <p className="mt-1 text-caption text-text-muted">INCLUDE: {index.includeColumns.join(", ")}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </details>
  );
};

const RecommendationCard = ({ recommendation }) => {
  const confidence = String(recommendation.confidence || "low").toLowerCase();
  const keyColumns = Array.isArray(recommendation.columns) ? recommendation.columns : [];
  const includeColumns = Array.isArray(recommendation.includeColumns) ? recommendation.includeColumns : [];
  const evidence = Array.isArray(recommendation.evidence) ? recommendation.evidence : [];
  const caveats = Array.isArray(recommendation.caveats) ? recommendation.caveats : [];
  const operations = Array.isArray(recommendation.operations) ? recommendation.operations : [];

  return (
    <article className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-caption text-primary">{recommendation.schema ? `${recommendation.schema}.` : ""}{recommendation.table || "Table unavailable"}</p>
          <h3 className="mt-1 text-small font-semibold text-text-primary">
            {recommendation.indexType || "Index"} recommendation
          </h3>
        </div>
        <span className={`rounded-sm border px-2.5 py-1 text-caption font-semibold capitalize ${confidenceTone[confidence] || confidenceTone.low}`}>
          {confidence} confidence
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {keyColumns.map((column, index) => (
          <span key={`${column.name || "key"}-${index}`} className="rounded-control border border-primary/25 bg-accent px-2.5 py-1 font-mono text-caption text-accent-foreground">
            {column.name || "expression"}{column.order && column.order !== "ASC" ? ` ${column.order}` : ""}
          </span>
        ))}
        {includeColumns.map((column) => (
          <span key={column} className="rounded-control border border-border px-2.5 py-1 font-mono text-caption text-text-muted">
            INCLUDE {column}
          </span>
        ))}
        {recommendation.indexName && (
          <span className="rounded-control border border-border px-2.5 py-1 font-mono text-caption text-text-muted">
            {recommendation.indexName}
          </span>
        )}
      </div>

      {recommendation.reason && <p className="mt-4 text-small leading-6 text-text-secondary">{recommendation.reason}</p>}
      {operations.length > 0 && <p className="mt-2 text-caption text-text-muted">Query patterns: {operations.join(" · ")}</p>}

      {evidence.length > 0 && (
        <section className="mt-4">
          <h4 className="text-caption font-semibold uppercase tracking-wide text-text-muted">Supporting evidence</h4>
          <ul className="mt-2 grid gap-1.5">
            {evidence.map((item, index) => <li key={`${index}-${item}`} className="flex gap-2 text-caption leading-5 text-text-secondary"><span className="mt-0.5 text-primary">•</span><span>{item}</span></li>)}
          </ul>
        </section>
      )}

      <div className="mt-4 grid gap-3">
        <CoverageDetails recommendation={recommendation} />
        {caveats.length > 0 && (
          <details className="rounded-control border border-warning/25 bg-warning-surface/40">
            <summary className="cursor-pointer px-3 py-2 text-caption font-semibold text-warning-foreground">Caveats and limitations ({caveats.length})</summary>
            <ul className="grid gap-1 px-3 pb-3">
              {caveats.map((item, index) => <li key={`${index}-${item}`} className="text-caption leading-5 text-text-secondary">• {item}</li>)}
            </ul>
          </details>
        )}
        {recommendation.sql && (
          <details className="rounded-control border border-border bg-background">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-caption font-semibold text-text-secondary">
              <span>Review generated SQL</span>
              <span aria-hidden="true">⌄</span>
            </summary>
            <div className="border-t border-divider">
              <div className="flex justify-end px-3 py-2"><CopySqlButton sql={recommendation.sql} /></div>
              <Editor
                height={`${Math.min(180, Math.max(70, recommendation.sql.split("\n").length * 22))}px`}
                language="sql"
                theme="vs-dark"
                value={recommendation.sql}
                options={{ readOnly: true, automaticLayout: true, fontSize: 12, lineNumbers: "off", minimap: { enabled: false }, scrollBeyondLastLine: false, wordWrap: "on", padding: { top: 8, bottom: 8 } }}
              />
              <p className="border-t border-divider px-3 py-2 text-caption text-text-muted">Review and run manually in your database tool. This advisor does not execute DDL.</p>
            </div>
          </details>
        )}
      </div>
    </article>
  );
};

const PotentialCandidateCard = ({ candidate }) => {
  const confidence = String(candidate.confidence || "low").toLowerCase();
  const columns = Array.isArray(candidate.columns) ? candidate.columns : [];
  const queryPattern = Array.isArray(candidate.queryPattern) ? candidate.queryPattern : [];
  const evidence = Array.isArray(candidate.evidence) ? candidate.evidence : [];
  const statistics = Array.isArray(candidate.plannerStatistics) ? candidate.plannerStatistics : [];
  const caveats = Array.isArray(candidate.caveats) ? candidate.caveats : [];
  const tableEvidence = candidate.tableEvidence || {};

  return (
    <article className="rounded-panel border border-info/25 bg-info-surface/35 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-caption text-info-foreground">{candidate.schema ? `${candidate.schema}.` : ""}{candidate.table || "Table unavailable"}</p>
          <h4 className="mt-1 text-small font-semibold text-text-primary">Potential {candidate.indexType || "index"} candidate</h4>
        </div>
        <span className={`rounded-sm border px-2.5 py-1 text-caption font-semibold capitalize ${confidenceTone[confidence] || confidenceTone.low}`}>
          {confidence} evidence confidence
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {columns.map((column, index) => (
          <span key={`${column.name || "key"}-${index}`} className="rounded-control border border-info/25 bg-surface px-2.5 py-1 font-mono text-caption text-text-primary">
            {column.name || "unresolved key"}{column.order && column.order !== "ASC" ? ` ${column.order}` : ""}
          </span>
        ))}
      </div>

      <p className="mt-3 rounded-control border border-info/25 bg-info-surface px-3 py-2 text-caption font-semibold leading-5 text-info-foreground">
        Potential candidate only — current table size or available evidence does not justify creating this index.
      </p>
      {candidate.relevanceReason && <p className="mt-3 text-small leading-6 text-text-secondary">{candidate.relevanceReason}</p>}
      {queryPattern.length > 0 && <p className="mt-2 text-caption text-text-muted">Query pattern: {queryPattern.join(" · ")}</p>}
      {candidate.notRecommendedReason && (
        <p className="mt-2 text-caption leading-5 text-text-secondary">
          Not promoted: {candidate.notRecommendedReason}
        </p>
      )}
      <p className="mt-2 text-caption text-text-muted">
        Table evidence: {tableEvidence.estimatedRows === null || tableEvidence.estimatedRows === undefined
          ? "row estimate unavailable"
          : `${Math.round(tableEvidence.estimatedRows).toLocaleString()} estimated rows`}
        {" · "}
        {tableEvidence.relationSizeBytes === null || tableEvidence.relationSizeBytes === undefined
          ? "size unavailable"
          : `${Number(tableEvidence.relationSizeBytes).toLocaleString()} bytes`}
      </p>

      {statistics.length > 0 && (
        <div className="mt-3 rounded-control border border-border bg-background/70 px-3 py-2">
          <p className="text-caption font-semibold text-text-secondary">Planner statistics</p>
          <ul className="mt-1 grid gap-1">
            {statistics.map((item) => (
              <li key={item.column} className="text-caption text-text-muted">
                <span className="font-mono text-text-secondary">{item.column}</span>
                {item.available
                  ? ` · n_distinct ${item.nDistinct}; null fraction ${item.nullFraction}`
                  : " · unavailable"}
              </li>
            ))}
          </ul>
        </div>
      )}
      {evidence.length > 0 && (
        <ul className="mt-3 grid gap-1">
          {evidence.map((item, index) => <li key={`${index}-${item}`} className="text-caption leading-5 text-text-secondary">• {item}</li>)}
        </ul>
      )}
      {caveats.length > 0 && <p className="mt-2 text-caption leading-5 text-text-muted">{caveats.join(" ")}</p>}

      {candidate.sql && (
        <div className="mt-3 rounded-control border border-border bg-background">
          <div className="flex items-center justify-between gap-2 border-b border-divider px-3 py-2">
            <p className="text-caption font-semibold text-text-secondary">Potential SQL (not executed)</p>
            <CopySqlButton sql={candidate.sql} />
          </div>
          <pre className="overflow-x-auto px-3 py-3 font-mono text-caption leading-5 text-text-primary">{candidate.sql}</pre>
        </div>
      )}
    </article>
  );
};

const SuppressedRecommendations = ({ recommendations, total, truncated }) => (
  <details className="rounded-panel border border-border bg-surface">
    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-small font-semibold text-text-primary">
      <span className="flex items-center gap-2"><ShieldAlert className="size-4 text-warning" aria-hidden="true" /> Suppressed recommendations</span>
      <span className="font-mono text-caption text-text-muted">{total}</span>
    </summary>
    <div className="border-t border-divider px-4 py-3">
      {recommendations.length === 0 ? (
        <p className="text-caption text-text-muted">{total > 0 ? "Suppression details were not included in this response." : "No candidates were suppressed by the coverage analysis."}</p>
      ) : (
        <ul className="grid gap-2">
          {recommendations.map((item, index) => (
            <li key={`${item.schema || ""}.${item.table || ""}-${index}`} className="rounded-control border border-divider px-3 py-3">
              <p className="font-mono text-caption text-text-primary">{item.schema ? `${item.schema}.` : ""}{item.table || "Table unavailable"} · {(Array.isArray(item.columns) ? item.columns : []).map((column) => column.name).filter(Boolean).join(", ") || "keys unavailable"}</p>
              <p className="mt-1 text-caption leading-5 text-text-secondary">{item.reason || "The backend marked this candidate as covered."}</p>
              {item.coveredBy?.length > 0 && <p className="mt-1 text-caption text-text-muted">Covered by: {item.coveredBy.join(", ")}</p>}
            </li>
          ))}
        </ul>
      )}
      {truncated && <p className="mt-3 text-caption text-warning-foreground">Only the first set of suppressed candidates is shown.</p>}
    </div>
  </details>
);

const IndexRelationships = ({ indexAnalysis }) => {
  const relationships = Array.isArray(indexAnalysis?.overlaps) ? indexAnalysis.overlaps : [];
  const count = indexAnalysis?.overlapPairCount;
  if (!relationships.length && !count) return null;

  return (
    <details className="rounded-panel border border-border bg-surface">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-small font-semibold text-text-primary">
        Existing index relationships
        <span className="font-mono text-caption font-normal text-text-muted">{Number.isFinite(count) ? `${count} pair${count === 1 ? "" : "s"}` : "details"}</span>
      </summary>
      <div className="grid gap-2 border-t border-divider px-4 py-3">
        {relationships.length === 0 ? (
          <p className="text-caption text-text-muted">No index pairs were returned for analysis.</p>
        ) : relationships.map((item, index) => {
          const label = item.relationship || "UNKNOWN";
          return (
            <article key={`${item.indexes?.[0]?.name || "index"}-${item.indexes?.[1]?.name || "pair"}-${index}`} className="rounded-control border border-divider px-3 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-sm border px-2 py-1 font-mono text-[0.6875rem] ${relationshipTone[label] || relationshipTone.UNKNOWN}`}>{label}</span>
                <span className="font-mono text-caption text-text-primary">{(item.indexes || []).map((entry) => entry.name).filter(Boolean).join(" ↔ ") || "Index pair"}</span>
              </div>
              {item.reason && <p className="mt-2 text-caption leading-5 text-text-secondary">{item.reason}</p>}
              {Array.isArray(item.caveats) && item.caveats.length > 0 && <p className="mt-1 text-caption leading-5 text-text-muted">{item.caveats.join(" ")}</p>}
            </article>
          );
        })}
        {indexAnalysis?.overlapAnalysisTruncated && <p className="text-caption text-text-muted">The backend limited the number of relationship details returned.</p>}
        <p className="text-caption text-text-muted">These classifications are advisory; they do not instruct you to drop an index.</p>
      </div>
    </details>
  );
};

const IndexAdvisorView = ({ state, query, connectionId, filter, onFilterChange, onAnalyze }) => {
  const result = state.result;
  const sections = getIndexAdvisorSections(result);
  const recommendations = sections.recommendations;
  const potentialRecommendations = sections.potentialRecommendations;
  const suppressed = sections.suppressedRecommendations;
  const summary = sections.summary;
  const diagnostics = result?.diagnostics || null;
  const totalRecommendations = sections.recommendedCount;
  const totalPotential = sections.potentialCount;
  const totalSuppressed = sections.suppressedCount;
  const confidenceCount = (level) =>
    recommendations.filter((item) => String(item.confidence).toLowerCase() === level).length;
  const filters = [
    { id: "all", label: `Recommended (${totalRecommendations})` },
    { id: "high", label: `High (${confidenceCount("high")})` },
    { id: "medium", label: `Medium (${confidenceCount("medium")})` },
    { id: "low", label: `Low (${confidenceCount("low")})` },
    { id: "potential", label: `Potential (${totalPotential})` },
    { id: "suppressed", label: `Suppressed (${totalSuppressed})` },
  ];

  const visibleRecommendations = recommendations.filter((item) =>
    filter === "all" || String(item.confidence).toLowerCase() === filter
  );

  if (!result && state.loading) {
    return <div className="grid min-h-80 place-items-center text-small text-text-muted"><span className="flex items-center gap-2"><RefreshCw className="size-4 animate-spin" aria-hidden="true" /> Checking existing indexes and query evidence...</span></div>;
  }

  if (!result && state.error) {
    return (
      <div className="grid min-h-80 place-items-center px-4 py-8">
        <div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-5 py-5 text-center">
          <TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" />
          <p className="mt-2 text-small font-semibold text-error-foreground">Index analysis failed</p>
          <p className="mt-1 text-small leading-5 text-text-secondary">{state.error}</p>
          <button type="button" onClick={() => onAnalyze(query)} disabled={!connectionId || !query.trim() || state.loading} className="mt-4 inline-flex h-control items-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:opacity-50">
            <RefreshCw className="size-4" aria-hidden="true" /> Retry
          </button>
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="grid min-h-80 place-items-center px-4 py-10 text-center">
        <div className="max-w-lg">
          <span className="mx-auto grid size-12 place-items-center rounded-control border border-border bg-surface-raised text-primary"><Database className="size-5" aria-hidden="true" /></span>
          <h2 className="mt-4 text-section-title font-semibold text-text-primary">Review index recommendations</h2>
          <p className="mt-2 text-small leading-6 text-text-secondary">Analyze the current SQL against PostgreSQL index metadata and its estimated plan. Recommendations are advisory and never execute DDL.</p>
          <button type="button" onClick={() => onAnalyze(query)} disabled={!connectionId || !query.trim() || state.loading} className="mt-5 inline-flex h-control items-center gap-2 rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:opacity-50">
            {state.loading ? <RefreshCw className="size-4 animate-spin" aria-hidden="true" /> : <Gauge className="size-4" aria-hidden="true" />}
            {state.loading ? "Analyzing indexes" : "Analyze indexes"}
          </button>
          {!query.trim() && <p className="mt-2 text-caption text-text-muted">Enter a query to begin.</p>}
        </div>
      </div>
    );
  }

  const stale = Boolean(state.analyzedQuery && state.analyzedQuery !== query.trim());
  const isSuppressedFilter = filter === "suppressed";
  const isPotentialFilter = filter === "potential";
  const showRecommendations = !isSuppressedFilter && !isPotentialFilter;
  const showPotential = !isSuppressedFilter && (filter === "all" || isPotentialFilter);
  const filteredRecommendations = showRecommendations ? visibleRecommendations : [];

  return (
    <div className="space-y-4 p-4 sm:p-5">
      {stale && <div className="rounded-control border border-warning/30 bg-warning-surface px-3 py-2 text-caption text-warning-foreground">These recommendations are for the previous query. Run analysis again to refresh them.</div>}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-caption uppercase tracking-wide text-primary">Index Advisor</p>
          <h2 className="mt-1 text-section-title font-semibold text-text-primary">Evidence-backed index candidates</h2>
          <p className="mt-1 text-caption text-text-muted">
            {result.queryAnalysis?.tablesAnalyzed ?? 0} table{result.queryAnalysis?.tablesAnalyzed === 1 ? "" : "s"} analyzed
            {result.queryAnalysis?.executionPlanAvailable ? " · estimated plan available" : " · plan evidence unavailable"}
          </p>
          <p className="mt-1 text-caption text-text-muted">Confidence reflects available evidence, not a guaranteed performance improvement.</p>
        </div>
        <button type="button" onClick={() => onAnalyze(query)} disabled={!connectionId || !query.trim() || state.loading} className="inline-flex h-control items-center gap-2 rounded-control border border-primary/35 px-3 text-small font-semibold text-primary hover:bg-accent disabled:opacity-50">
          {state.loading ? <RefreshCw className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
          {state.loading ? "Analyzing" : "Refresh analysis"}
        </button>
      </header>

      {state.error && <div role="alert" className="rounded-control border border-error/35 bg-error-surface px-3 py-2 text-caption text-error-foreground">Refresh failed: {state.error}. The displayed result is from the last successful analysis.</div>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <SummaryCard label="Recommendations" value={totalRecommendations} />
        <SummaryCard label="Potential only" value={totalPotential} tone="text-info" />
        <SummaryCard label="High confidence" value={confidenceCount("high")} tone="text-success" />
        <SummaryCard label="Medium confidence" value={confidenceCount("medium")} tone="text-warning" />
        <SummaryCard label="Low confidence" value={confidenceCount("low")} tone="text-text-secondary" />
        <SummaryCard label="Suppressed" value={totalSuppressed} tone="text-info" />
      </div>

      {Array.isArray(result.warnings) && result.warnings.length > 0 && (
        <div className="rounded-control border border-warning/30 bg-warning-surface px-4 py-3">
          <h3 className="text-caption font-semibold text-warning-foreground">Analysis notes</h3>
          <ul className="mt-1 grid gap-1">
            {result.warnings.map((warning, index) => <li key={`${index}-${warning}`} className="text-caption leading-5 text-text-secondary">• {warning}</li>)}
          </ul>
        </div>
      )}

      {diagnostics && (
        <details open={recommendations.length === 0 && potentialRecommendations.length === 0} className="rounded-panel border border-border bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-small font-semibold text-text-primary">Analysis diagnostics</summary>
          <div className="space-y-3 border-t border-divider px-4 py-3">
            {Array.isArray(diagnostics.reasons) && diagnostics.reasons.length > 0 ? (
              <ul className="grid gap-1">
                {diagnostics.reasons.map((reason) => (
                  <li key={reason.code} className="text-caption leading-5 text-text-secondary">
                    <span className="font-mono text-text-primary">{reason.code}</span>: {reason.message}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-caption text-text-muted">The advisor found candidates that passed its current eligibility checks.</p>
            )}
            <div className="grid gap-2 text-caption text-text-muted sm:grid-cols-2 lg:grid-cols-3">
              <p>Query patterns: {diagnostics.patternsExtracted?.filters ?? 0} filters · {diagnostics.patternsExtracted?.joins ?? 0} joins · {diagnostics.patternsExtracted?.orderBy ?? 0} sort keys · {diagnostics.patternsExtracted?.groupBy ?? 0} group keys</p>
              <p>Candidates: {diagnostics.candidatesConsidered ?? 0} considered · {diagnostics.candidatesGenerated ?? 0} generated · {diagnostics.finalRecommendations ?? totalRecommendations} recommended · {diagnostics.finalPotentialRecommendations ?? totalPotential} potential</p>
              <p>Promotion blockers: {diagnostics.rejected?.tableSize ?? 0} size · {diagnostics.rejected?.insufficientPlanEvidence ?? 0} evidence · {diagnostics.rejected?.incompleteStatistics ?? 0} missing statistics · {diagnostics.rejected?.metadataUnavailable ?? 0} metadata</p>
              <p>Coverage-suppressed: {diagnostics.suppressedByExistingIndexes ?? totalSuppressed}</p>
              <p>Metadata: {diagnostics.metadataStatus || "unknown"} · planner statistics: {diagnostics.plannerStatistics?.availability || diagnostics.plannerStatisticsAvailability || "unknown"} · stats query: {diagnostics.plannerStatistics?.queryStatus || "unknown"}</p>
              {Array.isArray(diagnostics.plannerStatistics?.missingColumns) && diagnostics.plannerStatistics.missingColumns.length > 0 && (
                <p className="sm:col-span-2 lg:col-span-3">Columns without visible statistics: <span className="font-mono text-text-secondary">{diagnostics.plannerStatistics.missingColumns.join(", ")}</span>{diagnostics.plannerStatistics.missingColumnsTruncated ? " …" : ""}</p>
              )}
              {Array.isArray(diagnostics.tablesIdentified) && diagnostics.tablesIdentified.length > 0 && (
                <p className="sm:col-span-2 lg:col-span-3">Tables identified: <span className="font-mono text-text-secondary">{diagnostics.tablesIdentified.join(", ")}</span>{diagnostics.tablesIdentifiedTruncated ? " …" : ""}</p>
              )}
            </div>
          </div>
        </details>
      )}

      <nav className="flex gap-1 overflow-x-auto border-b border-divider" aria-label="Filter index candidate categories">
        {filters.map((item) => (
          <button key={item.id} type="button" onClick={() => onFilterChange(item.id)} className={`shrink-0 border-b-2 px-3 py-2 text-caption font-medium ${filter === item.id ? "border-primary text-primary" : "border-transparent text-text-muted hover:text-text-primary"}`}>
            {item.label}
          </button>
        ))}
      </nav>

      {!isSuppressedFilter && showRecommendations && (
        <section className="space-y-3">
          <h3 className="text-small font-semibold text-text-primary">Recommended indexes</h3>
          {filteredRecommendations.length === 0 ? (
            <div className="rounded-panel border border-dashed border-border px-4 py-4">
              <p className="text-small font-semibold text-text-primary">
                {getIndexAdvisorEmptyState(result, sections, filter).title}
              </p>
              <p className="mt-1 text-caption leading-5 text-text-muted">
                {getIndexAdvisorEmptyState(result, sections, filter).message || summary.message}
              </p>
            </div>
          ) : (
            <div className="grid gap-3">
              {filteredRecommendations.map((recommendation, index) => (
                <RecommendationCard key={recommendation.id || `${recommendation.table}-${index}`} recommendation={recommendation} />
              ))}
            </div>
          )}
        </section>
      )}

      {showPotential && (
        <section className="space-y-3">
          <div>
            <h3 className="text-small font-semibold text-text-primary">Potential candidates ({totalPotential})</h3>
            <p className="mt-1 text-caption leading-5 text-text-muted">These candidates are structurally valid but are not recommendations to create an index.</p>
          </div>
          {potentialRecommendations.length > 0 ? (
            <div className="grid gap-3">
              {potentialRecommendations.map((candidate) => (
                <PotentialCandidateCard key={candidate.id} candidate={candidate} />
              ))}
            </div>
          ) : (
            <div className="rounded-panel border border-dashed border-border px-4 py-4">
              <p className="text-caption text-text-muted">
                {filter === "potential"
                  ? getIndexAdvisorEmptyState(result, sections, filter).message
                  : "No additional structurally valid candidates are awaiting evidence."}
              </p>
            </div>
          )}
          {sections.potentialTruncated && (
            <p className="text-caption text-text-muted">
              Showing {totalPotential} of {sections.potentialTotalCount} potential candidates.
            </p>
          )}
        </section>
      )}

      {isSuppressedFilter && (
        <SuppressedRecommendations
          recommendations={suppressed}
          total={totalSuppressed}
          truncated={Boolean(result.coverage?.suppressedRecommendationsTruncated)}
        />
      )}

      {!isSuppressedFilter && (
        <SuppressedRecommendations
          recommendations={suppressed}
          total={totalSuppressed}
          truncated={Boolean(result.coverage?.suppressedRecommendationsTruncated)}
        />
      )}
      <IndexRelationships indexAnalysis={result.indexAnalysis} />
      {result.indexAnalysis?.statisticsAvailability && (
        <p className="text-caption text-text-muted">
          Statistics availability · planner: {result.indexAnalysis.statisticsAvailability.planner || "unknown"} · index usage: {result.indexAnalysis.statisticsAvailability.indexUsage || "unknown"}
        </p>
      )}
      {result.indexAnalysis?.usageStatisticsNote && (
        <p className="flex items-start gap-2 px-1 text-caption leading-5 text-text-muted"><ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{result.indexAnalysis.usageStatisticsNote}</p>
      )}
    </div>
  );
};

export default IndexAdvisorView;
