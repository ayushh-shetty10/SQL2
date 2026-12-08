import { useState } from "react";
import Editor from "@monaco-editor/react";
import { Check, Copy, RefreshCw, Shuffle, TriangleAlert } from "lucide-react";
import { diffSqlLines } from "./sqlStudioUtils";

const StudioOptimizationView = ({ optimization, loading, error, optimizedText, currentQuery, onOptimizedTextChange, onReplaceMainEditor, onInvalidateComparison }) => {
  const [copyMessage, setCopyMessage] = useState("");

  const copySql = async (text, label) => {
    if (!text || !navigator.clipboard?.writeText) {
      setCopyMessage("Clipboard unavailable");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage(`Copied ${label}`);
    } catch {
      setCopyMessage("Copy failed");
    }
  };

  if (loading) {
    return (
      <div className="grid h-72 place-items-center text-small text-text-muted">
        <span className="flex items-center gap-2"><RefreshCw className="size-4 animate-spin" aria-hidden="true" /> Optimizing query...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid min-h-72 place-items-center px-4 py-8">
        <div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-4 py-4 text-center">
          <TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" />
          <p className="mt-2 text-small font-semibold text-error-foreground">Optimization failed</p>
          <p className="mt-1 text-small leading-5 text-text-secondary">{error}</p>
        </div>
      </div>
    );
  }

  if (!optimization) {
    return (
      <div className="grid h-72 place-items-center px-4 text-center text-small text-text-muted">
        Optimize a query to review safe SQL transformations.
      </div>
    );
  }

  const applied = Array.isArray(optimization.appliedTransformations) ? optimization.appliedTransformations : [];
  const skipped = Array.isArray(optimization.skippedTransformations) ? optimization.skippedTransformations : [];
  const originalQuery = optimization.originalQuery || "";
  const diff = diffSqlLines(originalQuery, optimizedText);
  const current = currentQuery.trim();
  const isStale = current !== originalQuery.trim() && current !== optimizedText.trim();

  return (
    <div className="divide-y divide-divider">
      {isStale && <div className="border-b border-warning/30 bg-warning-surface px-4 py-2 text-caption text-warning-foreground">This optimization belongs to a previous query. Run Optimize again before using it as the current query’s result.</div>}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <p className="text-small font-semibold text-text-primary">
            {optimization.isOptimized ? "Safe transformation applied" : "No safe optimization applied"}
          </p>
          <p className="mt-1 text-caption text-text-muted">
            {optimization.summary?.message || "The optimization result is unchanged."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => copySql(originalQuery, "original SQL")} disabled={!originalQuery} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50">
            {copyMessage === "Copied original SQL" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} Copy original
          </button>
          <button type="button" onClick={() => copySql(optimizedText, "rewritten SQL")} disabled={!optimizedText} className="inline-flex h-control items-center gap-2 rounded-control border border-border px-3 text-small font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50">
            {copyMessage === "Copied rewritten SQL" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} Copy rewritten SQL
          </button>
          {optimization.isOptimized && (
            <button type="button" onClick={() => { onInvalidateComparison(); onReplaceMainEditor(optimizedText); }} className="inline-flex h-control items-center gap-2 rounded-control border border-primary/40 px-3 text-small font-semibold text-primary hover:bg-accent">
              <Shuffle className="size-4" aria-hidden="true" /> Replace main query
            </button>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-2">
        <section className="min-w-0 border-b border-divider lg:border-b-0 lg:border-r">
          <div className="border-b border-divider px-4 py-2"><p className="text-caption font-semibold text-text-secondary">Original query</p></div>
          <Editor height="260px" language="sql" theme="vs-dark" value={originalQuery} options={{ readOnly: true, automaticLayout: true, fontSize: 13, lineNumbers: "on", minimap: { enabled: false }, scrollBeyondLastLine: false, wordWrap: "on" }} />
        </section>
        <section className="min-w-0">
          <div className="border-b border-divider px-4 py-2"><p className="text-caption font-semibold text-text-secondary">Rewritten query</p></div>
          <Editor
            height="260px"
            language="sql"
            theme="vs-dark"
            value={optimizedText}
            onChange={(value) => onOptimizedTextChange(value || "")}
            options={{ readOnly: false, automaticLayout: true, fontSize: 13, lineNumbers: "on", minimap: { enabled: false }, scrollBeyondLastLine: false, wordWrap: "on" }}
          />
        </section>
      </div>

      <details className="px-4 py-3">
        <summary className="cursor-pointer text-small font-semibold text-text-primary">SQL diff</summary>
        {!diff.changed ? (
          <p className="mt-3 rounded-control border border-divider bg-background px-3 py-3 text-caption text-text-muted">The rewritten SQL is unchanged from the original query.</p>
        ) : (
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <section className="min-w-0 overflow-hidden rounded-control border border-error/25 bg-error-surface/40">
              <h3 className="border-b border-divider px-3 py-2 text-caption font-semibold text-error-foreground">Removed lines ({diff.removed.length})</h3>
              <pre className="max-h-72 overflow-auto p-3 font-mono text-caption leading-5 text-error-foreground">{diff.removed.length ? diff.removed.map((line, index) => <span key={`${index}-${line}`} className="block whitespace-pre-wrap break-words"><span aria-hidden="true">− </span>{line || " "}</span>) : <span className="text-text-muted">No removed lines</span>}</pre>
            </section>
            <section className="min-w-0 overflow-hidden rounded-control border border-success/25 bg-success-surface/40">
              <h3 className="border-b border-divider px-3 py-2 text-caption font-semibold text-success-foreground">Added lines ({diff.added.length})</h3>
              <pre className="max-h-72 overflow-auto p-3 font-mono text-caption leading-5 text-success-foreground">{diff.added.length ? diff.added.map((line, index) => <span key={`${index}-${line}`} className="block whitespace-pre-wrap break-words"><span aria-hidden="true">+ </span>{line || " "}</span>) : <span className="text-text-muted">No added lines</span>}</pre>
            </section>
          </div>
        )}
      </details>

      {copyMessage && <p role="status" className="px-4 py-2 text-caption text-text-muted">{copyMessage}</p>}

      {applied.length > 0 && (
        <section className="px-4 py-4">
          <p className="mb-3 text-small font-semibold text-text-primary">Applied transformations</p>
          <div className="grid gap-3">
            {applied.map((rule) => (
              <article key={rule.ruleId} className="border-l-2 border-primary pl-3">
                <p className="font-mono text-caption text-primary">{rule.ruleId}</p>
                <p className="mt-1 text-small font-semibold text-text-primary">{rule.name}</p>
                <p className="mt-1 text-caption leading-5 text-text-secondary">{rule.description}</p>
                {rule.reason && <p className="mt-1 text-caption leading-5 text-text-secondary">Reason: {rule.reason}</p>}
                {rule.benefit && <p className="mt-1 text-caption leading-5 text-text-muted">{rule.benefit}</p>}
              </article>
            ))}
          </div>
        </section>
      )}

      {skipped.length > 0 && (
        <section className="px-4 py-4">
          <p className="mb-2 text-small font-semibold text-text-primary">Skipped or requiring further inspection</p>
          <div className="grid gap-2">
            {skipped.map((item) => (
              <p key={`${item.ruleId}:${item.reason}`} className="text-caption leading-5 text-text-muted">
                <span className="font-mono text-text-secondary">{item.ruleId}</span>: {item.reason}
              </p>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default StudioOptimizationView;
