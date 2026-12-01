const mongoose = require("mongoose");

const encryptedPasswordSchema = new mongoose.Schema(
  {
    ciphertext: {
      type: String,
      required: true,
    },
    iv: {
      type: String,
      required: true,
    },
    authTag: {
      type: String,
      required: true,
    },
  },
  { _id: false }
);

const connectionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    host: {
      type: String,
      required: true,
      trim: true,
    },
    port: {
      type: Number,
      required: true,
      default: 5432,
      min: 1,
      max: 65535,
    },
    database: {
      type: String,
      required: true,
      trim: true,
    },
    username: {
      type: String,
      required: true,
      trim: true,
    },
    encryptedPassword: {
      type: encryptedPasswordSchema,
      required: true,
      select: false,
    },
  },
  { timestamps: true, versionKey: false }
);

module.exports = mongoose.model("Connection", connectionSchema);
