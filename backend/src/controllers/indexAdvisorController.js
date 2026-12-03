const mongoose = require("mongoose");
const indexAdvisorService = require("../services/indexAdvisorService");

const sendError = (res, error) => {
  const statusCode = error.statusCode || 500;
  return res.status(statusCode).json({
    message: statusCode >= 500
      ? "The PostgreSQL index recommendations could not be generated"
      : error.message,
  });
};

const recommend = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }
  if (typeof req.body?.query !== "string" || req.body.query.trim() === "") {
    return res.status(400).json({ message: "Query is required" });
  }

  try {
    const result = await indexAdvisorService.recommendIndexesForConnection(
      req.user.id,
      req.params.id,
      req.body.query
    );
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = { recommend };
