import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock3,
  Gauge,
  GitBranch,
  Layers3,
  Table2,
  TriangleAlert,
} from "lucide-react";

const formatNumber = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(value);
};

const detailEntries = (node) => {
  const entries = [
    ["Node Type", node.nodeType],
    ["Relation Name", node.relationName],
    ["Schema", node.schemaName],
    ["Alias", node.alias],
    ["Index Name", node.indexName],
    ["Join Type", node.joinType],
    ["Estimated Startup Cost", formatNumber(node.startupCost)],
    ["Estimated Total Cost", formatNumber(node.totalCost)],
    ["Estimated Rows", formatNumber(node.planRows)],
    ["Estimated Width", formatNumber(node.planWidth)],
    ["Actual Rows", formatNumber(node.actualRows)],
    ["Actual Loops", formatNumber(node.actualLoops)],
    ["Actual Startup Time", typeof node.actualStartupTime === "number" ? `${formatNumber(node.actualStartupTime)} ms` : null],
    ["Actual Total Time", typeof node.actualTotalTime === "number" ? `${formatNumber(node.actualTotalTime)} ms` : null],
    ["Filter", node.filter],
    ["Index Condition", node.indexCondition],
    ["Join Condition", node.joinCondition],
    ["Sort Key", Array.isArray(node.sortKey) ? node.sortKey.join(", ") : node.sortKey],
    ["Rows Removed by Filter", formatNumber(node.rowsRemovedByFilter)],
    ["Rows Removed by Index Recheck", formatNumber(node.rowsRemovedByIndexRecheck)],
    ["Shared Hit Blocks", formatNumber(node.sharedHitBlocks)],
    ["Shared Read Blocks", formatNumber(node.sharedReadBlocks)],
    ["Shared Dirtied Blocks", formatNumber(node.sharedDirtiedBlocks)],
    ["Shared Written Blocks", formatNumber(node.sharedWrittenBlocks)],
    ["Local Hit Blocks", formatNumber(node.localHitBlocks)],
    ["Local Read Blocks", formatNumber(node.localReadBlocks)],
    ["Temp Read Blocks", formatNumber(node.tempReadBlocks)],
    ["Temp Written Blocks", formatNumber(node.tempWrittenBlocks)],
  ];

  return entries.filter(([, value]) => value !== null && value !== undefined && value !== "");
};

const PlanMetrics = ({ response }) => {
  const summary = response.summary || {};
  const metrics = [
    { label: "Planning time", value: typeof response.planningTimeMs === "number" ? `${formatNumber(response.planningTimeMs)} ms` : null, icon: Clock3 },
    { label: "Execution time", value: response.analyze && typeof response.executionTimeMs === "number" ? `${formatNumber(response.executionTimeMs)} ms` : null, icon: Clock3 },
    { label: "Root node", value: summary.rootNodeType || null, icon: GitBranch },
    { label: "Plan nodes", value: formatNumber(summary.nodeCount), icon: Layers3 },
    { label: "Scan nodes", value: formatNumber(summary.scanCount), icon: Table2 },
    { label: "Join nodes", value: formatNumber(summary.joinCount), icon: GitBranch },
    { label: "Sort nodes", value: formatNumber(summary.sortCount), icon: Gauge },
    { label: "Estimated cost", value: formatNumber(summary.estimatedCost), icon: Gauge },
  ].filter((metric) => metric.value !== null);

  return (
    <div className="grid grid-cols-2 border-b border-divider md:grid-cols-4">
      {metrics.map(({ label, value, icon: Icon }) => (
        <div key={label} className="flex min-w-0 items-center gap-3 border-b border-divider px-4 py-3 odd:border-r md:border-b-0 md:border-r md:last:border-r-0">
          <span className="grid size-8 shrink-0 place-items-center rounded-control border border-border bg-surface-raised text-primary"><Icon className="size-4" aria-hidden="true" /></span>
          <div className="min-w-0">
            <p className="text-caption text-text-muted">{label}</p>
            <p className="truncate font-mono text-small font-semibold text-text-primary" title={value}>{value}</p>
          </div>
        </div>
      ))}
    </div>
  );
};

const neutralInsights = (nodes) => {
  if (!Array.isArray(nodes)) return [];

  const types = nodes.map((node) => node.nodeType).filter(Boolean);
  const insights = [];
  if (types.some((type) => /Seq Scan/i.test(type))) insights.push("A sequential scan is present in the plan.");
  if (types.some((type) => /Index.*Scan|Bitmap.*Scan/i.test(type))) insights.push("An index-based scan is present in the plan.");
  if (types.some((type) => /Nested Loop/i.test(type))) insights.push("A nested-loop join is present in the plan.");
  if (types.some((type) => /Sort/i.test(type))) insights.push("A sort operation is present in the plan.");
  if (types.some((type) => /Aggregate/i.test(type))) insights.push("An aggregation operation is present in the plan.");

  const discrepancies = nodes.filter((node) =>
    typeof node.planRows === "number" &&
    typeof node.actualRows === "number" &&
    node.planRows > 0 &&
    node.actualRows / node.planRows >= 10
  );
  if (discrepancies.length > 0) insights.push("At least one analyzed node has an actual row count substantially above its estimate.");

  const actualBelowEstimate = nodes.filter((node) =>
    typeof node.planRows === "number" &&
    typeof node.actualRows === "number" &&
    node.actualRows > 0 &&
    node.planRows / node.actualRows >= 10
  );
  if (actualBelowEstimate.length > 0) insights.push("At least one analyzed node has an actual row count substantially below its estimate.");

  return insights;
};

const PlanTree = ({ nodes, selectedIndex, onSelect }) => {
  const [collapsed, setCollapsed] = useState(new Set());

  const { childrenByParent, parentByIndex } = useMemo(() => {
    const childrenMap = new Map();
    const parentMap = new Array(nodes.length).fill(-1);
    const stack = [];

    nodes.forEach((node, index) => {
      while (stack.length > node.depth) stack.pop();
      const parentIndex = node.depth > 0 ? stack[node.depth - 1] : -1;
      parentMap[index] = parentIndex;
      if (parentIndex >= 0) {
        const siblings = childrenMap.get(parentIndex) || [];
        siblings.push(index);
        childrenMap.set(parentIndex, siblings);
      }
      stack[node.depth] = index;
    });

    return { childrenByParent: childrenMap, parentByIndex: parentMap };
  }, [nodes]);

  const toggle = (event, index) => {
    event.stopPropagation();
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const isHiddenByCollapsedAncestor = (index) => {
    let parentIndex = parentByIndex[index];
    while (parentIndex >= 0) {
      if (collapsed.has(parentIndex)) return true;
      parentIndex = parentByIndex[parentIndex];
    }
    return false;
  };

  return (
    <div className="min-w-0 overflow-y-auto border-r-0 border-divider md:border-r">
      {nodes.map((node, index) => {
        if (isHiddenByCollapsedAncestor(index)) return null;
        const children = childrenByParent.get(index) || [];
        const hasChildren = children.length > 0;

        return (
          <button
            key={`${node.nodeType}-${index}`}
            type="button"
            onClick={() => onSelect(index)}
            className={`block w-full border-b border-divider px-3 py-3 text-left ${selectedIndex === index ? "bg-accent" : "hover:bg-surface-raised"}`}
            style={{ paddingLeft: `${12 + Math.min(node.depth, 8) * 16}px` }}
          >
            <div className="flex min-w-0 items-start gap-2">
              {hasChildren
                ? <span onClick={(event) => toggle(event, index)} className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-sm text-text-muted">{collapsed.has(index) ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}</span>
                : <span className="w-5 shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-small font-semibold text-text-primary">{node.nodeType || "Plan node"}</p>
                {(node.relationName || node.indexName) && (
                  <p className="mt-1 truncate font-mono text-caption text-text-muted">{node.relationName || node.indexName}</p>
                )}
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-caption text-text-muted">
                  {typeof node.planRows === "number" && <span>Est. {formatNumber(node.planRows)} rows</span>}
                  {typeof node.actualRows === "number" && <span>Actual {formatNumber(node.actualRows)} rows</span>}
                  {typeof node.actualTotalTime === "number" && <span>{formatNumber(node.actualTotalTime)} ms</span>}
                  {typeof node.totalCost === "number" && <span>Cost {formatNumber(node.totalCost)}</span>}
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

const QueryPlanView = ({ planState, currentQuery }) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (planState.loading) {
    return (
      <div className="grid h-72 place-items-center text-small text-text-muted">
        <span className="flex items-center gap-2"><Gauge className="size-4 animate-spin" aria-hidden="true" /> Generating query plan...</span>
      </div>
    );
  }

  if (planState.error) {
    return (
      <div className="grid min-h-72 place-items-center px-4 py-8">
        <div className="max-w-xl rounded-panel border border-error/35 bg-error-surface px-4 py-4 text-center">
          <TriangleAlert className="mx-auto size-5 text-error" aria-hidden="true" />
          <p className="mt-2 text-small font-semibold text-error-foreground">Query plan failed</p>
          <p className="mt-1 text-small leading-5 text-text-secondary">{planState.error}</p>
        </div>
      </div>
    );
  }

  if (!planState.plan) {
    return (
      <div className="grid h-72 place-items-center px-4 text-center text-small text-text-muted">
        Use Explain or Analyze to inspect the query execution plan.
      </div>
    );
  }

  const nodes = Array.isArray(planState.plan.nodes) ? planState.plan.nodes : [];
  const selectedNode = nodes[selectedIndex] || nodes[0] || null;
  const changedAfterAnalysis = Boolean(planState.analyzedQuery && currentQuery.trim() !== planState.analyzedQuery);
  const insights = neutralInsights(nodes);

  return (
    <>
      {changedAfterAnalysis && (
        <div className="border-b border-divider bg-surface-raised px-4 py-2 text-caption text-text-muted">
          Showing the plan for the previously analyzed query.
        </div>
      )}
      <PlanMetrics response={planState.plan} />

      {insights.length > 0 && (
        <div className="border-b border-divider px-4 py-3">
          <p className="mb-2 text-caption font-semibold text-text-secondary">Plan observations</p>
          <ul className="grid gap-1 text-caption text-text-muted md:grid-cols-2">
            {insights.map((insight) => <li key={insight}>• {insight}</li>)}
          </ul>
        </div>
      )}

      <div className="grid min-h-72 md:grid-cols-[minmax(280px,1fr)_minmax(260px,0.75fr)]">
        <PlanTree nodes={nodes} selectedIndex={selectedIndex} onSelect={setSelectedIndex} />
        <div className="min-w-0 px-4 py-4">
          {selectedNode ? (
            <dl className="grid gap-3">
              {detailEntries(selectedNode).map(([label, value]) => (
                <div key={label} className="min-w-0 border-b border-divider pb-2 last:border-b-0">
                  <dt className="text-caption text-text-muted">{label}</dt>
                  <dd className="mt-1 wrap-break-word font-mono text-caption text-text-primary">{String(value)}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-small text-text-muted">Select a plan node to inspect it.</p>
          )}
        </div>
      </div>
    </>
  );
};

export default QueryPlanView;
