const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const authRoutes = require("./routes/authRoutes");
const connectionRoutes = require("./routes/connectionRoutes");

const app = express();

app.use(cors({
	origin: process.env.FRONTEND_URL || "http://localhost:5173",
	credentials: true,
}));
app.use(express.json());
app.use(cookieParser());

app.use("/api/auth", authRoutes);
app.use("/api/connections", connectionRoutes);
app.use((_req, res) => res.status(404).json({ message: "Route not found!" }));

module.exports = { app };