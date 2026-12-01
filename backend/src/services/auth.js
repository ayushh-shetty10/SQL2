const bcrypt = require("bcrypt");
const User = require("../models/User");
const Blacklist = require("../models/Blacklist");
const jwt = require("jsonwebtoken");
const { createToken } = require("../utils/createToken");

const register = async ({ username, email, password }) => {
  const existingUser = await User.findOne({ $or: [{ email }, { username }] });
  if (existingUser) {
    const error = new Error(
      existingUser.email === email
        ? "An account with that email already exists"
        : "An account with that username already exists"
    );
    error.statusCode = 409;
    throw error;
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await User.create({ username, email, password: hashedPassword });
  return { user, token: createToken(user._id) };
};

const login = async ({ identifier, password }) => {
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  const query = isEmail
    ? { email: identifier.toLowerCase() }
    : { username: identifier };
  const user = await User.findOne(query).select("+password");
  if (!user || !(await bcrypt.compare(password, user.password))) {
    const error = new Error("Invalid credentials");
    error.statusCode = 401;
    throw error;
  }

  return { user, token: createToken(user._id) };
};

const logout = async (token) => {
  if (!token) return;

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET_KEY);
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") return;
    throw error;
  }

  await Blacklist.updateOne(
    { token },
    { $setOnInsert: { token, expiresAt: new Date(payload.exp * 1000) } },
    { upsert: true }
  );
};

module.exports = { register, login, logout };
