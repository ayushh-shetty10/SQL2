const crypto = require("crypto");

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

const getEncryptionKey = () => {
  const key = process.env.DB_CREDENTIALS_ENCRYPTION_KEY;
  if (!key || !/^[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error("DB_CREDENTIALS_ENCRYPTION_KEY must be a 64-character hexadecimal value");
  }
  return Buffer.from(key, "hex");
};

const encryptPassword = (password) => {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("A database password is required");
  }

  const key = getEncryptionKey();
  try {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(password, "utf8"),
      cipher.final(),
    ]);

    return {
      ciphertext: ciphertext.toString("base64"),
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
    };
  } catch (_error) {
    throw new Error("Unable to encrypt database credentials");
  }
};

const decryptPassword = ({ ciphertext, iv, authTag }) => {
  if (![ciphertext, iv, authTag].every((value) => typeof value === "string" && value.length > 0)) {
    throw new Error("Encrypted database credentials are invalid");
  }

  const key = getEncryptionKey();
  try {
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      key,
      Buffer.from(iv, "base64")
    );
    decipher.setAuthTag(Buffer.from(authTag, "base64"));

    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch (_error) {
    throw new Error("Unable to decrypt database credentials");
  }
};

module.exports = { encryptPassword, decryptPassword };
