const { validateQuery } = require("../queryExecution");
const { orEqualityToIn, redundantDistinctRemoval } = require("./sqlRewriteRules");

const createSkipped = (ruleId, name, reason) => ({
  ruleId,
  name,
  reason,
});

const applyOptimizationRules = (originalSql, findings, distinctMetadata) => {
  let workingSql = originalSql;
  const applied = [];
  const skipped = [];

  const orResult = orEqualityToIn(workingSql, findings);
  if (orResult.applied) {
    workingSql = orResult.optimizedSql;
    applied.push(orResult.transformation);
  } else {
    skipped.push(createSkipped(
      "OR_EQUALITY_TO_IN",
      "OR to IN Conversion",
      orResult.skippedReason
    ));
  }

  const distinctResult = redundantDistinctRemoval(workingSql, distinctMetadata);
  if (distinctResult.applied) {
    workingSql = distinctResult.optimizedSql;
    applied.push(distinctResult.transformation);
  } else {
    skipped.push(createSkipped(
      "REDUNDANT_DISTINCT_REMOVAL",
      "Redundant DISTINCT Removal",
      distinctResult.skippedReason
    ))
  }

  return {
    optimizedSql: workingSql,
    applied,
    skipped,
  };
};

const optimizeSql = (originalSql, findings, distinctMetadata) => {
  if (typeof originalSql !== "string" || originalSql.trim() === "") {
    return {
      optimizationStatus: "validation_failed",
      originalQuery: typeof originalSql === "string" ? originalSql : "",
      optimizedQuery: typeof originalSql === "string" ? originalSql : "",
      isOptimized: false,
      appliedTransformations: [],
      skippedTransformations: [{ ruleId: "VALIDATION", name: "SQL validation", reason: "Original SQL query is empty or invalid." }],
      remainingFindings: Array.isArray(findings) ? findings : [],
      summary: { totalApplied: 0, totalSkipped: 1, message: "Optimization was not applied because the original SQL could not be validated." },
    };
  }

  let originalValidated;
  try {
    originalValidated = validateQuery(originalSql);
  } catch (_error) {
    return {
      optimizationStatus: "validation_failed",
      originalQuery: originalSql,
      optimizedQuery: originalSql,
      isOptimized: false,
      appliedTransformations: [],
      skippedTransformations: [{ ruleId: "VALIDATION", name: "SQL validation", reason: "Original SQL failed existing read-only and single-statement validation." }],
      remainingFindings: Array.isArray(findings) ? findings : [],
      summary: { totalApplied: 0, totalSkipped: 1, message: "The original SQL did not pass safety validation." },
    };
  }

  const pipeline = applyOptimizationRules(originalValidated, findings, distinctMetadata);

  let finalValidated;
  try {
    finalValidated = validateQuery(pipeline.optimizedSql);
  } catch (_error) {
    return {
      optimizationStatus: "validation_failed",
      originalQuery: originalSql,
      optimizedQuery: originalSql,
      isOptimized: false,
      appliedTransformations: [],
      skippedTransformations: [{ ruleId: "VALIDATION", name: "Final SQL validation", reason: "The rewritten SQL failed existing read-only and single-statement validation." }],
      remainingFindings: Array.isArray(findings) ? findings : [],
      summary: { totalApplied: 0, totalSkipped: 1, message: "The rewrite was discarded because the final SQL failed validation." },
    };
  }

  const isOptimized = pipeline.applied.length > 0 && finalValidated !== originalValidated;

  return {
    optimizationStatus: isOptimized ? "optimized" : "unchanged",
    originalQuery: originalSql,
    optimizedQuery: isOptimized ? pipeline.optimizedSql : originalSql,
    isOptimized,
    appliedTransformations: isOptimized ? pipeline.applied : [],
    skippedTransformations: pipeline.skipped,
    remainingFindings: Array.isArray(findings) ? findings : [],
    summary: {
      totalApplied: isOptimized ? pipeline.applied.length : 0,
      totalSkipped: pipeline.skipped.length,
      message: isOptimized
        ? `${pipeline.applied.length} safe SQL transformation${pipeline.applied.length === 1 ? " was" : "s were"} applied.`
        : "No safe SQL transformation was applied.",
    },
  };
};

module.exports = {
  optimizeSql,
  applyOptimizationRules,
};
