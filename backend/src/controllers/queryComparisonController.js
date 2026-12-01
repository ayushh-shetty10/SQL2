const mongoose = require("mongoose");
const queryComparisonService = require("../services/queryComparison");

const sendError = (res, error) => {
  const statusCode = error.statusCode || 500;
  return res.status(statusCode).json({
    message: statusCode >= 500
      ? "The query comparison could not be completed"
      : error.message,
  });
};

const compare = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }

  if (typeof req.body?.originalQuery !== "string" || req.body.originalQuery.trim() === "") {
    return res.status(400).json({ message: "Original query is required" });
  }

  if (typeof req.body?.optimizedQuery !== "string" || req.body.optimizedQuery.trim() === "") {
    return res.status(400).json({ message: "Optimized query is required" });
  }

  try {
    const result = await queryComparisonService.compareQueries(
      req.user.id,
      req.params.id,
      req.body.originalQuery,
      req.body.optimizedQuery
    );
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = { compare };
