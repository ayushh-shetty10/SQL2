const mongoose = require("mongoose");
const explorer = require("../services/databaseExplorer");

const createInputError = (message) => {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
};

const sendError = (res, error) => {
  const statusCode = error.statusCode || 500;
  return res.status(statusCode).json({
    message: statusCode >= 500 ? "The PostgreSQL request could not be completed" : error.message,
  });
};

const validateIdentifier = (value, label) => {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.includes("\0") ||
    Buffer.byteLength(value, "utf8") > 63
  ) {
    throw createInputError(`${label} must be a valid PostgreSQL identifier`);
  }
  return value;
};

const getSchema = (req) => {
  const schema = req.query.schema === undefined ? "public" : req.query.schema;
  return validateIdentifier(schema, "Schema");
};

const getTableName = (req) => validateIdentifier(req.params.tableName, "Table name");

const parseNonNegativeInteger = (value, label, defaultValue, maximum = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined) return defaultValue;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw createInputError(`${label} must be a non-negative integer`);
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw createInputError(`${label} must be no greater than ${maximum}`);
  }
  return parsed;
};

const run = async (req, res, action) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }

  try {
    return await action(req.user.id, req.params.id);
  } catch (error) {
    return sendError(res, error);
  }
};

const getSchemas = (req, res) =>
  run(req, res, async (userId, connectionId) => {
    const schemas = await explorer.getSchemas(userId, connectionId);
    return res.status(200).json({ schemas });
  });

const getTables = (req, res) =>
  run(req, res, async (userId, connectionId) => {
    const tables = await explorer.getTables(userId, connectionId, getSchema(req));
    return res.status(200).json({ tables });
  });

const getColumns = (req, res) =>
  run(req, res, async (userId, connectionId) => {
    const columns = await explorer.getColumns(
      userId,
      connectionId,
      getSchema(req),
      getTableName(req)
    );
    return res.status(200).json({ columns });
  });

const getConstraints = (req, res) =>
  run(req, res, async (userId, connectionId) => {
    const constraints = await explorer.getConstraints(
      userId,
      connectionId,
      getSchema(req),
      getTableName(req)
    );
    return res.status(200).json({ constraints });
  });

const getIndexes = (req, res) =>
  run(req, res, async (userId, connectionId) => {
    const indexes = await explorer.getIndexes(
      userId,
      connectionId,
      getSchema(req),
      getTableName(req)
    );
    return res.status(200).json({ indexes });
  });

const getRows = (req, res) =>
  run(req, res, async (userId, connectionId) => {
    const limit = parseNonNegativeInteger(req.query.limit, "Limit", 20, 100);
    const offset = parseNonNegativeInteger(req.query.offset, "Offset", 0);
    const preview = await explorer.getRows(
      userId,
      connectionId,
      getSchema(req),
      getTableName(req),
      { limit, offset }
    );
    return res.status(200).json(preview);
  });

module.exports = { getSchemas, getTables, getColumns, getConstraints, getIndexes, getRows };
