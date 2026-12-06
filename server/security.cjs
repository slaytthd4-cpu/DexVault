const crypto = require("node:crypto");
const { promisify } = require("node:util");
const scrypt = promisify(crypto.scrypt);
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
let hashing = 0;
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const digest = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");
const mac = (secret, value) =>
  crypto.createHmac("sha256", secret).update(value).digest("base64url");
function equal(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
async function derive(password, salt) {
  if (hashing >= 2)
    throw new HttpError(
      503,
      "Le serveur est occupé. Réessayez dans quelques instants.",
    );
  hashing++;
  try {
    return await scrypt(password, salt, 32, params);
  } finally {
    hashing--;
  }
}
function validatePassword(password) {
  if (
    typeof password !== "string" ||
    [...password].length < 6 ||
    [...password].length > 128 ||
    password.includes("\0")
  )
    throw new HttpError(
      400,
      "Choisissez un mot de passe de 6 à 128 caractères.",
    );
}
async function hashPassword(password) {
  validatePassword(password);
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await derive(password, salt);
  return `scrypt$32768$8$3$${salt}$${key.toString("hex")}`;
}
async function verifyPassword(password, encoded) {
  if (typeof password !== "string" || Buffer.byteLength(password) > 1024)
    return false;
  const match = /^scrypt\$32768\$8\$3\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(
    encoded || "",
  );
  // Même travail coûteux pour un compte inconnu ; aucun hachage rapide de secours.
  const key = await derive(password, match?.[1] || "0".repeat(32));
  return !!match && equal(key.toString("hex"), match[2]);
}
function emailAddress(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (
    email.length > 254 ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(
      email,
    )
  )
    throw new HttpError(400, "Indiquez une adresse e-mail valide.");
  return email;
}
function displayName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (
    [...name].length < 2 ||
    [...name].length > 70 ||
    /[\u0000-\u001f\u007f]/.test(name)
  )
    throw new HttpError(
      400,
      "Le pseudo doit contenir entre 2 et 70 caractères.",
    );
  return name;
}
module.exports = {
  HttpError,
  digest,
  randomToken,
  mac,
  equal,
  hashPassword,
  verifyPassword,
  validatePassword,
  emailAddress,
  displayName,
};
