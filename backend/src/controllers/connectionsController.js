const mongoose = require("mongoose");
const connectionService = require("../services/connections");

const validateConnectionInput = (body, requireName = false) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    const error = new Error("A connection request body is required");
    error.statusCode = 400;
    throw error;
  }

  const { host, database, username, password } = body;
  if (
    typeof host !== "string" || !host.trim() ||
    typeof database !== "string" || !database.trim() ||
    typeof username !== "string" || !username.trim() ||
    typeof password !== "string" || !password
  ) {
    const error = new Error("Host, database, username, and password are required");
    error.statusCode = 400;
    throw error;
  }

  let name;
  if (requireName || body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 80) {
      const error = new Error("A connection name of 1 to 80 characters is required");
      error.statusCode = 400;
      throw error;
    }
    name = body.name.trim();
  }

  const port = body.port === undefined || body.port === "" ? 5432 : Number(body.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    const error = new Error("Port must be an integer between 1 and 65535");
    error.statusCode = 400;
    throw error;
  }

  return {
    ...(name ? { name } : {}),
    host: host.trim(),
    port,
    database: database.trim(),
    username: username.trim(),
    password,
  };
};

const sendError = (res, error) => {
  const statusCode = error.statusCode || 500;
  return res.status(statusCode).json({
    message: statusCode === 500 ? "Internal server error!" : error.message,
  });
};

const testConnection = async (req, res) => {
  try {
    const details = validateConnectionInput(req.body);
    await connectionService.testConnection(details);
    return res.status(200).json({ message: "PostgreSQL connection successful" });
  } catch (error) {
    return sendError(res, error);
  }
};

const saveConnection = async (req, res) => {
  try {
    const details = validateConnectionInput(req.body, true);
    const connection = await connectionService.saveConnection(req.user.id, details);
    return res.status(201).json({ message: "Connection saved successfully", connection });
  } catch (error) {
    return sendError(res, error);
  }
};

const getConnections = async (req, res) => {
  try {
    const connections = await connectionService.getConnections(req.user.id);
    return res.status(200).json({ connections });
  } catch (error) {
    return sendError(res, error);
  }
};

const getConnection = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }

  try {
    const connection = await connectionService.getConnection(req.user.id, req.params.id);
    if (!connection) {
      return res.status(404).json({ message: "Connection not found" });
    }
    return res.status(200).json({ connection });
  } catch (error) {
    return sendError(res, error);
  }
};

const deleteConnection = async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ message: "Invalid connection ID" });
  }

  try {
    const connection = await connectionService.deleteConnection(req.user.id, req.params.id);
    if (!connection) {
      return res.status(404).json({ message: "Connection not found" });
    }
    return res.status(200).json({ message: "Connection deleted successfully" });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = {
  testConnection,
  saveConnection,
  getConnections,
  getConnection,
  deleteConnection,
};
