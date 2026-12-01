const jwt = require("jsonwebtoken");

const createToken = (id) =>
  jwt.sign({ id: id.toString() }, process.env.JWT_SECRET_KEY, { expiresIn: "3d" });

module.exports = { createToken };