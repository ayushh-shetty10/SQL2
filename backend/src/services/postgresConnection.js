const { Pool } = require("pg");
const Connection = require("../models/Connection");
const { decryptPassword } = require("../utils/credentialEncryption");

const getConnectionError = (error) => {
  const connectionError = new Error("The PostgreSQL request could not be completed");
  connectionError.statusCode = 400;

  if (error.code === "28P01" || error.code === "28000") {
    connectionError.message = "PostgreSQL rejected the supplied username or password";
  } else if (error.code === "3D000") {
    connectionError.message = "The specified PostgreSQL database was not found";
  } else if (["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "EHOSTUNREACH"].includes(error.code)) {
    connectionError.message = "Could not reach PostgreSQL at the supplied host and port";
  } else if (error.code === "ETIMEDOUT" || error.code === "57014") {
    connectionError.message = "The PostgreSQL connection timed out";
    connectionError.statusCode = 504;
  } else if (error.code?.startsWith("08")) {
    connectionError.message = "Could not connect to the PostgreSQL database";
    connectionError.statusCode = 502;
  }

  return connectionError;
};

const withTemporaryPool = async (connection, operation) => {
  const pool = new Pool({
    host: connection.host,
    port: connection.port || 5432,
    database: connection.database,
    user: connection.username,
    password: connection.password,
    max: 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 1000,
    query_timeout: 5000,
    statement_timeout: 5000,
    allowExitOnIdle: true,
  });

  try {
    return await operation(pool);
  } catch (error) {
    if (Number.isInteger(error.statusCode)) {
      throw error;
    }
    throw getConnectionError(error);
  } finally {
    try {
      await pool.end();
    } catch (_error) {
      // Do not replace the connection result with a pool cleanup error.
    }
  }
};

const testPostgresConnection = async (connection) =>
  withTemporaryPool(connection, (pool) => pool.query("SELECT 1"));

const withSavedPostgresConnection = async (userId, connectionId, operation) => {
  const connection = await Connection.findOne({ _id: connectionId, userId })
    .select("+encryptedPassword");

  if (!connection) {
    const error = new Error("Connection not found");
    error.statusCode = 404;
    throw error;
  }

  const password = decryptPassword(connection.encryptedPassword);
  return withTemporaryPool({ ...connection.toObject(), password }, operation);
};

module.exports = { testPostgresConnection, withSavedPostgresConnection };
