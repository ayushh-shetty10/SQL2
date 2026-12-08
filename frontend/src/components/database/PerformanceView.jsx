import {
  Activity,
  AlertCircle,
  Clock3,
  Rows3,
  TriangleAlert,
} from "lucide-react";
import { assessPerformance, formatDuration, formatMetricNumber } from "./sqlStudioUtils";

const statusTone = {
  Improved: "border-success/35 bg-success-surface text-success-foreground",
  Regressed: "border-error/35 bg-error-surface text-error-foreground",
  "No meaningful change": "border-info/35 bg-info-surface text-info-foreground",
  Inconclusive: "border-warning/35 bg-warning-surface text-warning-foreground",
  "Not measured": "border-border bg-surface-raised text-text-secondary",
};

const MetricCard = ({ label, value, note, icon: Icon }) => (
  <article className="min-w-0 rounded-panel border border-border bg-surface px-4 py-3 shadow-panel">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-caption text-text-muted">{label}</p>
        <p className="mt-1 truncate font-mono text-section-title font-semibold text-text-primary" title={value}>{value}</p>
        {note && <p className="mt-1 text-caption text-text-muted">{note}</p>}
      </div>
      {Icon && <span className="grid size-8 shrink-0 place-items-center rounded-control border border-border bg-surface-raised text-primary"><Icon className="size-4" aria-hidden="true" /></span>}
    </div>
  </article>
);

const ExecutionTimeChart = ({ originalTime, optimizedTime }) => {
  const measurements = [
    { label: "Original", value: originalTime, color: "bg-info" },
    { label: "Optimized", value: optimizedTime, color: "bg-primary" },
  ];
  const maxValue = Math.max(originalTime, optimizedTime);

  return (
    <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-small font-semibold text-text-primary">Measured execution time</h3>
          <p className="mt-1 text-caption text-text-muted">Bars share a zero baseline; labels show the measured values.</p>
        </div>
        <span className="rounded-control border border-border px-2.5 py-1 font-mono text-caption text-text-muted">milliseconds</span>
      </div>
      <div className="mt-5 grid gap-4">
        {measurements.map((measurement) => {
          const width = maxValue > 0 ? (measurement.value / maxValue) * 100 : 0;
          return (
            <div key={measurement.label} className="grid gap-1.5 sm:grid-cols-[100px_minmax(0,1fr)_100px] sm:items-center sm:gap-3">
              <span className="text-caption font-medium text-text-secondary">{measurement.label}</span>
              <div
                className="h-3 overflow-hidden rounded-sm bg-background"
                role="img"
                aria-label={`${measurement.label} execution time ${formatDuration(measurement.value)}`}
                title={`${measurement.label}: ${formatDuration(measurement.value)}`}
              >
                <div className={`h-full rounded-sm ${measurement.color}`} style={{ width: `${width}%` }} />
              </div>
              <span className="font-mono text-caption text-text-primary sm:text-right">{formatDuration(measurement.value)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
};

const PerformanceView = ({ comparisonState, onRun, originalQuery, optimizedQuery, stale = false }) => {
  if (comparisonState.loading) {
    return <div className="grid min-h-80 place-items-center text-small text-text-muted"><span className="flex items-center gap-2"><Activity className="size-4 animate-pulse" aria-hidden="true" /> Measuring both queries in a read-only comparison...</span></div>;
  }

  if (comparisonState.error) {
    return (
      <div className="grid min-h-80 place-items-center px-4 py-8">
        <div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-5 py-5 text-center">
          <TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" />
          <p className="mt-2 text-small font-semibold text-error-foreground">Performance comparison failed</p>
          <p className="mt-1 text-small leading-5 text-text-secondary">{comparisonState.error}</p>
          <button type="button" onClick={() => onRun(originalQuery, optimizedQuery)} disabled={!originalQuery.trim() || !optimizedQuery.trim() || stale} className="mt-4 h-control rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:opacity-50">
            Retry comparison
          </button>
        </div>
      </div>
    );
  }

  const comparison = comparisonState.comparison;
  const assessment = assessPerformance(comparison);
  const originalTime = comparison?.original?.executionTimeMs;
  const optimizedTime = comparison?.optimized?.executionTimeMs;
  const hasBothTimes = typeof originalTime === "number"
    && Number.isFinite(originalTime)
    && originalTime >= 0
    && typeof optimizedTime === "number"
    && Number.isFinite(optimizedTime)
    && optimizedTime >= 0;
  const delta = assessment.executionTimeChangeMs;
  const deltaLabel = delta === null
    ? null
    : `${delta > 0 ? "+" : ""}${formatDuration(delta)}`;
  const percentLabel = assessment.percentageChange === null
    ? null
    : `${assessment.percentageChange > 0 ? "+" : ""}${assessment.percentageChange.toFixed(1)}%`;

  if (!comparison) {
    return (
      <div className="space-y-4 p-4 sm:p-5">
        <header>
          <p className="font-mono text-caption uppercase tracking-wide text-primary">Performance</p>
          <h2 className="mt-1 text-section-title font-semibold text-text-primary">Original vs. optimized measurements</h2>
        </header>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="flex items-start gap-3 rounded-panel border border-border bg-surface p-4">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden="true" />
            <div><p className="text-small font-semibold text-text-primary">Not measured</p><p className="mt-1 text-caption leading-5 text-text-muted">Run a result comparison to collect actual execution times and row counts. No performance data is estimated here.</p></div>
          </div>
          <button type="button" onClick={() => onRun(originalQuery, optimizedQuery)} disabled={!originalQuery.trim() || !optimizedQuery.trim() || stale} className="h-control rounded-control bg-primary px-4 text-small font-semibold text-primary-foreground disabled:opacity-50">
            Compare performance
          </button>
        </div>
        {stale && <p className="text-caption text-warning-foreground">The editor query has changed since this optimized query was produced. Run Optimize again to compare a current query pair.</p>}
      </div>
    );
  }

  const metrics = [
    { label: "Original execution", value: formatDuration(originalTime), icon: Clock3 },
    { label: "Optimized execution", value: formatDuration(optimizedTime), icon: Clock3 },
    { label: "Execution-time difference", value: deltaLabel, note: percentLabel ? `${percentLabel} vs. original` : null, icon: Activity },
    { label: "Original rows returned", value: formatMetricNumber(comparison.original?.rowCount), icon: Rows3 },
    { label: "Optimized rows returned", value: formatMetricNumber(comparison.optimized?.rowCount), icon: Rows3 },
  ].filter((metric) => metric.value !== null);

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-caption uppercase tracking-wide text-primary">Performance</p>
          <h2 className="mt-1 text-section-title font-semibold text-text-primary">Original vs. optimized measurements</h2>
          <p className="mt-1 text-caption text-text-muted">Times are single executions from the comparison response; caching and database load can affect results.</p>
        </div>
        <span className={`rounded-control border px-3 py-1.5 text-caption font-semibold ${statusTone[assessment.status] || statusTone["Not measured"]}`}>
          {assessment.status}
        </span>
      </header>

      {comparison.explanation && (
        <div className={`rounded-control border px-3 py-2 text-caption leading-5 ${comparison.status === "Equivalent" ? "border-info/30 bg-info-surface text-info-foreground" : "border-warning/30 bg-warning-surface text-warning-foreground"}`}>
          <p className="font-semibold">Semantic result comparison: {comparison.status}</p>
          {comparison.explanation}
        </div>
      )}

      {metrics.length > 0 && <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{metrics.map((metric) => <MetricCard key={metric.label} {...metric} />)}</div>}
      {hasBothTimes && <ExecutionTimeChart originalTime={originalTime} optimizedTime={optimizedTime} />}

      {!hasBothTimes && (
        <div className="rounded-panel border border-dashed border-border px-4 py-5 text-center">
          <p className="text-small font-semibold text-text-primary">Execution-time chart unavailable</p>
          <p className="mt-1 text-caption text-text-muted">One or both execution measurements were not returned.</p>
        </div>
      )}

      {comparison.status !== "Equivalent" && (
        <div className="rounded-control border border-warning/30 bg-warning-surface px-3 py-2 text-caption leading-5 text-warning-foreground">
          Execution times are shown only as returned measurements. Because the result comparison is not equivalent, no performance improvement or regression is inferred.
        </div>
      )}
      {comparison.status === "Equivalent" && assessment.status === "No meaningful change" && (
        <div className="rounded-control border border-info/30 bg-info-surface px-3 py-2 text-caption leading-5 text-info-foreground">
          A difference within 5% is treated as no meaningful change in this single-run comparison; small timing differences are not a guaranteed improvement.
        </div>
      )}
      {comparison.status === "Equivalent" && ["Improved", "Regressed"].includes(assessment.status) && (
        <div className="rounded-control border border-warning/30 bg-warning-surface px-3 py-2 text-caption leading-5 text-warning-foreground">
          {assessment.status} describes this observed run only. Repeat measurements under representative workload and database conditions before drawing conclusions.
        </div>
      )}

      {stale && <p className="text-caption text-warning-foreground">This comparison was cleared when the query changed. Run a fresh comparison for the current query pair.</p>}

      <details className="rounded-panel border border-border bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-caption font-semibold text-text-secondary">Plan comparison availability</summary>
        <p className="border-t border-divider px-4 py-3 text-caption leading-5 text-text-muted">
          The comparison API returns measured execution times, row counts, and result-equivalence status, but does not include both query plans. Use the Execution Plan view to inspect a plan; plan metrics are not fabricated here.
        </p>
      </details>
    </div>
  );
};

export default PerformanceView;
