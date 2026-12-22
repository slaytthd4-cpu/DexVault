// Notifications sur le téléphone (Web Push), sans bibliothèque externe :
// chiffrement du message (RFC 8291, « aes128gcm ») et signature VAPID
// (RFC 8292) avec le module crypto de Node.js.
//
// Clés : VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (base64url) et VAPID_SUBJECT
// dans myvault.env, créées directement sur le serveur (jamais dans le dépôt).
// Sans clés, les notifications sont simplement désactivées.
const crypto = require("node:crypto");

const b64url = (buffer) => Buffer.from(buffer).toString("base64url");
const fromB64url = (text) => Buffer.from(String(text), "base64url");

// Services de notification des navigateurs : le serveur n'envoie qu'à eux
// (jamais à une adresse choisie librement, qui pourrait viser autre chose).
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];
function allowedEndpoint(endpoint) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    endpoint.length <= 1000 &&
    PUSH_HOSTS.some(
      (host) => url.hostname === host || url.hostname.endsWith("." + host),
    )
  );
}

function vapidKeys(env) {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = env;
  if (!pub || !priv) return null;
  const publicKey = fromB64url(pub),
    d = fromB64url(priv);
  if (publicKey.length !== 65 || publicKey[0] !== 4 || d.length !== 32)
    throw Error("Clés VAPID non valides dans myvault.env.");
  const privateKey = crypto.createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: b64url(d),
      x: b64url(publicKey.subarray(1, 33)),
      y: b64url(publicKey.subarray(33, 65)),
    },
    format: "jwk",
  });
  const subject = env.VAPID_SUBJECT || env.PUBLIC_ORIGIN;
  if (!/^(https:\/\/|mailto:)/.test(subject || ""))
    throw Error("VAPID_SUBJECT doit être une adresse https:// ou mailto:.");
  return { publicKey: b64url(publicKey), privateKey, subject };
}

// Jeton VAPID : prouve au service de notification que le message vient de
// DexVault (valable 12 heures).
function vapidToken(endpoint, keys, now = Date.now()) {
  const header = b64url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64url(
    JSON.stringify({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now / 1000) + 12 * 3600,
      sub: keys.subject,
    }),
  );
  const signature = crypto.sign("sha256", Buffer.from(header + "." + claims), {
    key: keys.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${claims}.${b64url(signature)}`;
}

// Chiffre le message pour un seul téléphone (clé p256dh et secret auth
// donnés par son navigateur). Seul ce téléphone peut le lire.
function encryptPayload(payload, p256dh, auth) {
  const receiverKey = fromB64url(p256dh),
    authSecret = fromB64url(auth);
  if (receiverKey.length !== 65 || authSecret.length < 16)
    throw Error("Clés de l'appareil non valides.");
  const ecdh = crypto.createECDH("prime256v1");
  const senderKey = ecdh.generateKeys();
  const shared = ecdh.computeSecret(receiverKey);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    receiverKey,
    senderKey,
  ]);
  const ikm = Buffer.from(
    crypto.hkdfSync("sha256", shared, authSecret, keyInfo, 32),
  );
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: aes128gcm\0"),
      16,
    ),
  );
  const nonce = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      ikm,
      salt,
      Buffer.from("Content-Encoding: nonce\0"),
      12,
    ),
  );
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = senderKey.length;
  return Buffer.concat([header, senderKey, body]);
}

// Envoie un message à un abonnement. Rend "sent", "gone" (abonnement expiré :
// à supprimer) ou "failed". `urgency` : "high" réveille un Android en veille
// (sinon la notification attend qu'il se rallume).
async function sendPush(
  subscription,
  message,
  keys,
  fetchImpl = fetch,
  urgency = "normal",
) {
  try {
    const response = await fetchImpl(subscription.endpoint, {
      method: "POST",
      headers: {
        TTL: "86400",
        Urgency: urgency,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        Authorization: `vapid t=${vapidToken(subscription.endpoint, keys)}, k=${keys.publicKey}`,
      },
      body: encryptPayload(
        JSON.stringify(message),
        subscription.p256dh,
        subscription.auth,
      ),
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404 || response.status === 410) return "gone";
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

module.exports = {
  allowedEndpoint,
  vapidKeys,
  vapidToken,
  encryptPayload,
  sendPush,
  PUSH_HOSTS,
};
