const mongoose = require("mongoose");
const queryPlan = require("../services/queryPlan");

const sendError = (res, error) => {
  const statusCode = error.statusCode || 500;
  return res.status(statusCode).json({
    message: statusCode >= 500
      ? "The PostgreSQL query plan could not be generated"
      : error.message,
  });
};

const getPlan = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }

  if (typeof req.body?.analyze !== "boolean") {
    return res.status(400).json({ message: "Analyze must be a boolean" });
  }

  try {
    const result = await queryPlan.getQueryPlan(
      req.user.id,
      req.params.id,
      req.body?.query,
      req.body.analyze
    );
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = { getPlan };
