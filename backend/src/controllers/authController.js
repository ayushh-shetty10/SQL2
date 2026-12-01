const authService = require("../services/auth");

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  path: "/",
  maxAge: 3 * 24 * 60 * 60 * 1000,
};
const clearCookieOptions = {
  httpOnly: cookieOptions.httpOnly,
  secure: cookieOptions.secure,
  sameSite: cookieOptions.sameSite,
  path: cookieOptions.path,
};

const sendError = (res, error) => {
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0];
    return res.status(409).json({
      message: field === "username"
        ? "An account with that username already exists"
        : "An account with that email already exists",
    });
  }

  const status = error.statusCode || 500;
  return res.status(status).json({
    message: status === 500 ? "Internal server error!" : error.message,
  });
};

const register = async (req, res) => {
  try {
    let { username, email, password } = req.body || {};
    if (
      typeof username !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({ message: "Please enter all the required credentials!" });
    }

    username = username.trim();
    email = email.trim().toLowerCase();

    if (username.length < 3 || username.length > 30 || !/^[A-Za-z0-9_-]+$/.test(username)) {
      return res.status(400).json({ message: "Please enter a valid username" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }
    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({ message: "Password must be between 8 and 72 characters" });
    }

    const { user, token } = await authService.register({ username, email, password });
    res.cookie("token", token, cookieOptions);
    return res.status(201).json({
      message: "User registered successfully!",
      user: { username: user.username, email: user.email },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const login = async (req, res) => {
  try {
    let { identifier, password } = req.body || {};
    if (
      typeof identifier!== "string" || typeof password !== "string" ||
      !identifier.trim() ||
      !password
    ) {
      return res.status(400).json({ message: "Please enter all the required credentials!" });
    }

    identifier = identifier.trim();
    const { user, token } = await authService.login({ identifier, password });
    res.cookie("token", token, cookieOptions);
    return res.status(200).json({
      message: "User logged in successfully!",
      user: { username: user.username, email: user.email },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const logout = async (req, res) => {
  const token = req.cookies?.token;
  try {
    await authService.logout(token);
  } catch (error) {
    if (error.name !== "JsonWebTokenError" && error.name !== "TokenExpiredError") {
      res.clearCookie("token", clearCookieOptions);
      return sendError(res, error);
    }
  }

  res.clearCookie("token", clearCookieOptions);
  return res.status(200).json({ message: "User logged out successfully!" });
};

const me = (req, res) => {
  return res.status(200).json({
    message: "User profile fetched successfully!",
    user: req.user,
  });
};

module.exports = { register, login, logout, me };
