require("dotenv").config();

const { app } = require("./src/app");
const connectDB = require("./src/db/db");

const startServer = async () => {
  try {
    if (!process.env.MONGODB_URI || !process.env.JWT_SECRET_KEY) {
      throw new Error("MONGODB_URI and JWT_SECRET_KEY must be configured");
    }

    await connectDB();

    const PORT = process.env.PORT || 8000;
    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error(`Startup failed: ${error.message}`);
    process.exit(1);
  }
};

startServer();
