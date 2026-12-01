const Connection = require("../models/Connection");
const { encryptPassword } = require("../utils/credentialEncryption");
const { testPostgresConnection } = require("./postgresConnection");

const toSafeConnection = (connection) => ({
  id: connection._id.toString(),
  name: connection.name,
  host: connection.host,
  port: connection.port,
  database: connection.database,
  username: connection.username,
  createdAt: connection.createdAt,
  updatedAt: connection.updatedAt,
});

const testConnection = async (credentials) => {
  await testPostgresConnection(credentials);
};

const saveConnection = async (userId, details) => {
  await testPostgresConnection(details);

  const connection = await Connection.create({
    userId,
    name: details.name,
    host: details.host,
    port: details.port,
    database: details.database,
    username: details.username,
    encryptedPassword: encryptPassword(details.password),
  });

  return toSafeConnection(connection);
};

const getConnections = async (userId) => {
  const connections = await Connection.find({ userId }).sort({ updatedAt: -1 });
  return connections.map(toSafeConnection);
};

const getConnection = async (userId, connectionId) => {
  const connection = await Connection.findOne({ _id: connectionId, userId });
  return connection ? toSafeConnection(connection) : null;
};

const deleteConnection = async (userId, connectionId) => {
  const connection = await Connection.findOneAndDelete({ _id: connectionId, userId });
  return connection ? toSafeConnection(connection) : null;
};

module.exports = {
  testConnection,
  saveConnection,
  getConnections,
  getConnection,
  deleteConnection,
};
