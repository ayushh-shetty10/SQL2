const mongoose = require("mongoose");
const queryExecution = require("../services/queryExecution");

const sendError = (res, error) => {
  const statusCode = error.statusCode || 500;
  return res.status(statusCode).json({
    message: statusCode >= 500
      ? "The PostgreSQL request could not be completed"
      : error.message,
  });
};

const execute = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }

  try {
    const result = await queryExecution.executeQuery(
      req.user.id,
      req.params.id,
      req.body?.query
    );
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = { execute };
