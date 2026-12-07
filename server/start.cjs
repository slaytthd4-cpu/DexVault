const { database } = require("./database.cjs");
const { createApp } = require("./app.cjs");
const nodemailer = require("nodemailer");
const { emailMessage } = require("./emails.cjs");
const { vapidKeys } = require("./push.cjs");
const { devTesters } = require("./dev-access.cjs");
const { emailAddress } = require("./security.cjs");

// Adresse qui reçoit les signalements de la messagerie (SIGNALEMENTS_EMAIL
// dans myvault.env). Absente ou mal écrite : pas d'e-mail, le site démarre.
function reportEmail(value) {
  if (!value) return null;
  try {
    return emailAddress(value);
  } catch {
    console.error("SIGNALEMENTS_EMAIL non valide : signalements sans e-mail.");
    return null;
  }
}
async function main() {
  const env = process.env;
  if (env.PGPASSWORD_B64)
    env.PGPASSWORD = Buffer.from(env.PGPASSWORD_B64, "base64").toString("utf8");
  for (const key of [
    "PUBLIC_ORIGIN",
    "AUTH_SECRET",
    "PGHOST",
    "PGDATABASE",
    "PGUSER",
    "PGPASSWORD",
  ])
    if (!env[key]) throw Error("Configuration manquante : " + key);
  if (!/^[a-f0-9]{64,}$/.test(env.AUTH_SECRET))
    throw Error(
      "AUTH_SECRET doit contenir au moins 32 octets aléatoires, encodés en hexadécimal.",
    );
  const origin = new URL(env.PUBLIC_ORIGIN);
  if (origin.origin !== env.PUBLIC_ORIGIN || origin.protocol !== "https:")
    throw Error(
      "PUBLIC_ORIGIN doit être une origine HTTPS, sans chemin final.",
    );
  let mailer = null;
  if (env.SMTP_HOST) {
    const trustedRelay = env.SMTP_TRUSTED_RELAY === "1";
    const required = ["SMTP_PORT", "MAIL_FROM"];
    if (!trustedRelay) required.push("SMTP_USER", "SMTP_PASSWORD");
    for (const key of required)
      if (!env[key]) throw Error("Configuration manquante : " + key);
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT),
      secure: env.SMTP_PORT === "465",
      requireTLS: true,
      auth: trustedRelay
        ? undefined
        : { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
      connectionTimeout: 10000,
      socketTimeout: 15000,
    });
    mailer = (message) =>
      transport.sendMail({
        from: env.MAIL_FROM,
        to: message.to,
        ...emailMessage(message),
      });
  }
  const db = database();
  const {
    rows: [role],
  } =
    await db.query(`SELECT r.rolsuper,r.rolbypassrls,pg_has_role(current_user,n.nspowner,'MEMBER') AS owns_schema,
    has_table_privilege(current_user,'myvault.owned_copies','SELECT') AS reads_collection,
    has_schema_privilege(current_user,'myvault','CREATE') AS creates_objects
    FROM pg_roles r,pg_namespace n WHERE r.rolname=current_user AND n.nspname='myvault_auth'`);
  if (
    !role ||
    role.rolsuper ||
    role.rolbypassrls ||
    role.owns_schema ||
    role.reads_collection ||
    role.creates_objects
  )
    throw Error(
      "Utilisez le rôle applicatif dédié, sans droits de propriétaire.",
    );
  await db.query("SELECT revision FROM myvault.collection_snapshots LIMIT 0");
  // Notifications : désactivées (sans bloquer le site) si les clés manquent
  // ou sont illisibles.
  let push = null;
  try {
    const keys = vapidKeys(env);
    if (keys) push = { keys };
  } catch {
    console.error("Notifications désactivées : clés VAPID illisibles.");
  }
  const { app, auth, history } = createApp(db, {
    push,
    origin: env.PUBLIC_ORIGIN,
    secret: env.AUTH_SECRET,
    mailer,
    trustProxy: env.TRUST_PROXY === "1" ? 1 : false,
    devTesters: devTesters(env.ACCES_DEVELOPPEMENT),
    reportEmail: reportEmail(env.SIGNALEMENTS_EMAIL),
    onError: (code) => console.error("Erreur serveur : " + code),
  });
  await auth.cleanup();
  const timer = setInterval(
    () => auth.cleanup().catch(() => console.error("Nettoyage différé.")),
    3600000,
  );
  timer.unref();
  // Historique de la valeur : point du jour de chaque compte, vérifié chaque heure.
  const recordValues = () =>
    history.recordAll().catch(() => console.error("Historique différé."));
  setTimeout(recordValues, 60000).unref();
  const historyTimer = setInterval(recordValues, 3600000);
  historyTimer.unref();
  const server = app.listen(
    Number(env.PORT || 3000),
    env.IP || "127.0.0.1",
    () => console.log("DexVault : serveur démarré."),
  );
  server.requestTimeout = 15000;
  server.headersTimeout = 20000;
  for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => {
      clearInterval(timer);
      clearInterval(historyTimer);
      server.close(() => db.close().then(() => process.exit(0)));
    });
}
main().catch((error) => {
  // La cause (code et message PostgreSQL ou de configuration, jamais un mot
  // de passe) va dans le journal du site pour le diagnostic.
  console.error(
    "Démarrage impossible : vérifiez les paramètres privés, les droits PostgreSQL et les migrations.",
    [error?.code, error?.message].filter(Boolean).join(" "),
  );
  process.exit(1);
});
