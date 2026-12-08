export const diffSqlLines = (originalQuery = "", optimizedQuery = "") => {
  const original = String(originalQuery).split(/\r?\n/);
  const optimized = String(optimizedQuery).split(/\r?\n/);
  let prefix = 0;

  while (
    prefix < original.length
    && prefix < optimized.length
    && original[prefix] === optimized[prefix]
  ) prefix += 1;

  let suffix = 0;
  while (
    suffix < original.length - prefix
    && suffix < optimized.length - prefix
    && original[original.length - suffix - 1] === optimized[optimized.length - suffix - 1]
  ) suffix += 1;

  return {
    changed: originalQuery !== optimizedQuery,
    removed: original.slice(prefix, original.length - suffix),
    added: optimized.slice(prefix, optimized.length - suffix),
  };
};

export const assessPerformance = (comparison) => {
  if (!comparison) {
    return { status: "Not measured", executionTimeChangeMs: null, percentageChange: null };
  }

  if (comparison.status !== "Equivalent") {
    return {
      status: comparison.status === "Execution Failed" ? "Not measured" : "Inconclusive",
      executionTimeChangeMs: null,
      percentageChange: null,
    };
  }

  const originalTime = comparison.original?.executionTimeMs;
  const optimizedTime = comparison.optimized?.executionTimeMs;
  if (
    typeof originalTime !== "number"
    || !Number.isFinite(originalTime)
    || originalTime < 0
    || typeof optimizedTime !== "number"
    || !Number.isFinite(optimizedTime)
    || optimizedTime < 0
  ) {
    return { status: "Not measured", executionTimeChangeMs: null, percentageChange: null };
  }

  const executionTimeChangeMs = optimizedTime - originalTime;
  if (originalTime === 0) {
    return {
      status: optimizedTime === 0 ? "No meaningful change" : "Inconclusive",
      executionTimeChangeMs,
      percentageChange: null,
    };
  }

  const percentageChange = (executionTimeChangeMs / originalTime) * 100;
  if (Math.abs(percentageChange) <= 5) {
    return { status: "No meaningful change", executionTimeChangeMs, percentageChange };
  }

  return {
    status: executionTimeChangeMs < 0 ? "Improved" : "Regressed",
    executionTimeChangeMs,
    percentageChange,
  };
};

export const formatDuration = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value < 1000
    ? `${value.toFixed(value < 10 ? 2 : 0)} ms`
    : `${(value / 1000).toFixed(2)} s`;
};

export const formatMetricNumber = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
};
