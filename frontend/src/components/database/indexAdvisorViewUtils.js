const asArray = (value) => Array.isArray(value) ? value : [];

const candidateKey = (candidate) => {
  const columns = asArray(candidate.columns).map((column) => {
    if (typeof column === "string") return `${column}:ASC`;
    return `${column?.name || ""}:${column?.order || column?.direction || "ASC"}`;
  });
  if (!columns.length) return null;
  return JSON.stringify([candidate.schema || "", candidate.table || "", columns]);
};

const uniqueCandidates = (candidates, seen) => asArray(candidates).filter((candidate) => {
  const key = candidateKey(candidate);
  if (!key) return false;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

export const getIndexAdvisorSections = (result) => {
  const seen = new Set();
  const recommendations = uniqueCandidates(result?.recommendations, seen);
  const potentialRecommendations = uniqueCandidates(result?.potentialRecommendations, seen);
  const suppressedRecommendations = uniqueCandidates(result?.suppressedRecommendations, seen);
  const summary = result?.summary || {};
  const classificationSummary = result?.classificationSummary || {};

  return {
    recommendations,
    potentialRecommendations,
    suppressedRecommendations,
    recommendedCount: recommendations.length,
    potentialCount: potentialRecommendations.length,
    potentialTotalCount: Number.isFinite(classificationSummary.potentialTotalCount)
      ? classificationSummary.potentialTotalCount
      : potentialRecommendations.length,
    potentialTruncated: Boolean(
      classificationSummary.potentialRecommendationsTruncated
      ?? summary.potentialRecommendationsTruncated
    ),
    suppressedCount: Number.isFinite(summary.suppressedRecommendationsCount)
      ? summary.suppressedRecommendationsCount
      : Number.isFinite(classificationSummary.suppressedTotalCount)
        ? classificationSummary.suppressedTotalCount
        : suppressedRecommendations.length,
    summary,
  };
};

export const getIndexAdvisorEmptyState = (result, sections, filter) => {
  if (filter === "potential") {
    return {
      title: "No potential candidates",
      message: "No structurally valid candidates remain in the potential category.",
    };
  }
  if (filter !== "all") {
    return {
      title: `No ${filter} confidence recommendations`,
      message: "Try another recommendation filter or review the potential and suppressed sections.",
    };
  }
  if (sections.potentialRecommendations.length > 0) {
    return {
      title: "No indexes currently meet recommendation thresholds",
      message: "Potential candidates are listed separately below; current evidence does not justify creating them.",
    };
  }
  if (sections.suppressedCount > 0) {
    return {
      title: "Candidates already covered by existing indexes",
      message: "The advisor suppressed covered candidates; review the suppression details below.",
    };
  }
  const patterns = Object.values(result?.diagnostics?.patternsExtracted || {})
    .reduce((total, count) => total + (Number.isFinite(count) ? count : 0), 0);
  if (patterns > 0 || (result?.diagnostics?.candidatesConsidered || 0) > 0) {
    return {
      title: "Candidates identified but not justified",
      message: "Candidates could not be safely constructed or promoted with the available evidence. Review diagnostics.",
    };
  }
  return {
    title: "No relevant index candidates found",
    message: result?.summary?.message || "No supported index pattern was identified in this query.",
  };
};
