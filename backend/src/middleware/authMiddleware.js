const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Blacklist = require("../models/Blacklist");

const authMiddleware = async (req, res, next) => {
  const token = req.cookies?.token;
  if (!token) {
    return res.status(401).json({ message: "No token, unauthorized access!" });
  }

  try {
    const blacklisted = await Blacklist.findOne({ token });
    if (blacklisted) {
      return res.status(401).json({ message: "Blacklisted token, unauthorized access!" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);
    const user = await User.findById(decoded.id).select("username email");
    if (!user) {
      return res.status(401).json({ message: "User not found, unauthorized access!" });
    }

    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
    };
    return next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Wrong or expired token, unauthorized access!" });
    }
    return res.status(500).json({ message: "Internal server error!" });
  }
};

module.exports = { authMiddleware };
