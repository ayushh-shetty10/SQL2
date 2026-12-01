const mongoose = require("mongoose");
const sqlAnalysisService = require("../services/sqlAnalysisService");

const sendError = (res, error) => {
  const statusCode = error.statusCode || (error.message === "SQL query is required" ? 400 : 500);
  return res.status(statusCode).json({
    message: statusCode >= 500
      ? "The SQL analysis could not be completed"
      : error.message,
  });
};

const analyze = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }

  if (typeof req.body?.query !== "string" || req.body.query.trim() === "") {
    return res.status(400).json({ message: "Query is required" });
  }

  if (req.body.analyze !== undefined && typeof req.body.analyze !== "boolean") {
    return res.status(400).json({ message: "Analyze must be a boolean" });
  }

  try {
    const result = await sqlAnalysisService.analyzeSql(
      req.user.id,
      req.params.id,
      req.body.query,
      req.body.analyze === true
    );
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = { analyze };
