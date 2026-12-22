const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const { collectionTransaction } = require("../collection.cjs");
const { allowedEndpoint, sendPush } = require("../push.cjs");

const MAX_DEVICES = 10;
const deviceKey = (value, min, max) =>
  typeof value === "string" &&
  value.length >= min &&
  value.length <= max &&
  /^[A-Za-z0-9_-]+$/.test(value);

// Notifications : abonnement des appareils et envoi des messages.
// `settings` : { keys } (clés VAPID), ou null si le serveur n'en a pas.
function createPushService(db, settings) {
  const keys = settings?.keys || null;
  const fetchImpl = settings?.fetch || fetch;
  const endpointOk = settings?.allowEndpoint || allowedEndpoint;

  async function deliver(owner, rows, message, urgency) {
    let sent = 0;
    for (const row of rows) {
      const result = await sendPush(row, message, keys, fetchImpl, urgency);
      if (result === "sent") sent++;
      if (result === "gone")
        await collectionTransaction(db, owner, (tx) =>
          tx.query("SELECT myvault.forget_push_subscription($1)", [
            row.endpoint,
          ]),
        ).catch(() => {});
    }
    return sent;
  }

  return {
    keys,
    endpointOk,
    // Prévient un autre joueur (lié par une demande ou une amitié).
    async notify(sender, target, message) {
      if (!keys) return 0;
      const { rows } = await collectionTransaction(db, sender, (tx) =>
        tx.query("SELECT endpoint,p256dh,auth FROM myvault.push_targets($1)", [
          target,
        ]),
      );
      return deliver(sender, rows, message);
    },
    // Prévient l'autre joueur d'une conversation d'un nouveau message
    // (server/messages.cjs) : il doit arriver tout de suite.
    async notifyConversation(sender, conversation, message) {
      if (!keys) return 0;
      const { rows } = await collectionTransaction(db, sender, (tx) =>
        tx.query(
          "SELECT endpoint,p256dh,auth FROM myvault.message_push_targets($1)",
          [conversation],
        ),
      );
      return deliver(sender, rows, message, "high");
    },
    // Prévient le joueur concerné par ce que `sender` vient d'écrire : une
    // réponse, une @mention, un avis (migration 036, event_push_targets).
    async notifyEvent(sender, kind, ref, allowed, message) {
      if (!keys) return 0;
      const { rows } = await collectionTransaction(db, sender, (tx) =>
        tx.query(
          "SELECT endpoint,p256dh,auth FROM myvault.event_push_targets($1,$2,$3)",
          [kind, ref, allowed],
        ),
      );
      return deliver(sender, rows, message);
    },
    // Message d'essai vers ses propres appareils.
    async notifySelf(owner, message) {
      if (!keys) return 0;
      const { rows } = await collectionTransaction(db, owner, (tx) =>
        tx.query(
          "SELECT endpoint,p256dh,auth FROM myvault.push_subscriptions WHERE user_id=$1",
          [owner],
        ),
      );
      return deliver(owner, rows, message, "high");
    },
  };
}

function pushRoutes(db, auth, session, push) {
  const router = Router();
  const unavailable = () =>
    new HttpError(
      503,
      "Les notifications ne sont pas encore activées sur le serveur.",
    );
  router.get("/key", session.requireAccount, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json({ publicKey: push.keys?.publicKey || null });
  });
  router.post(
    "/subscribe",
    session.requireAccount,
    json({ limit: "4kb", strict: true }),
    async (req, res) => {
      if (!push.keys) throw unavailable();
      await auth.limit("push-subscribe", req.user.id, 30, 3600);
      const { endpoint, keys } = req.body || {};
      if (
        typeof endpoint !== "string" ||
        !push.endpointOk(endpoint) ||
        !deviceKey(keys?.p256dh, 80, 100) ||
        !deviceKey(keys?.auth, 16, 44)
      )
        throw new HttpError(
          400,
          "Appareil non reconnu pour les notifications.",
        );
      await collectionTransaction(db, req.user.id, async (tx) => {
        // Le navigateur a pu servir à un autre compte : il passe à celui-ci.
        await tx.query("SELECT myvault.forget_push_subscription($1)", [
          endpoint,
        ]);
        await tx.query(
          "INSERT INTO myvault.push_subscriptions(endpoint,user_id,p256dh,auth) VALUES ($1,$2,$3,$4)",
          [endpoint, req.user.id, keys.p256dh, keys.auth],
        );
        // Au plus 10 appareils par compte : les plus anciens sont retirés.
        await tx.query(
          `DELETE FROM myvault.push_subscriptions WHERE user_id=$1 AND endpoint NOT IN
          (SELECT endpoint FROM myvault.push_subscriptions WHERE user_id=$1 ORDER BY created_at DESC, endpoint LIMIT $2)`,
          [req.user.id, MAX_DEVICES],
        );
      });
      res.json({ ok: true });
    },
  );
  router.post(
    "/unsubscribe",
    session.requireAccount,
    json({ limit: "4kb", strict: true }),
    async (req, res) => {
      await auth.limit("push-unsubscribe", req.user.id, 60, 3600);
      const endpoint = req.body?.endpoint;
      if (typeof endpoint !== "string" || endpoint.length > 1000)
        throw new HttpError(400, "Appareil non reconnu.");
      await collectionTransaction(db, req.user.id, (tx) =>
        tx.query(
          "DELETE FROM myvault.push_subscriptions WHERE user_id=$1 AND endpoint=$2",
          [req.user.id, endpoint],
        ),
      );
      res.json({ ok: true });
    },
  );
  router.post(
    "/test",
    session.requireAccount,
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      if (!push.keys) throw unavailable();
      await auth.limit("push-test", req.user.id, 10, 3600);
      const sent = await push.notifySelf(req.user.id, {
        title: "DexVault",
        body: "Les notifications fonctionnent sur cet appareil 🎉",
        url: "/?vue=compte",
        tag: "essai",
      });
      res.json({ sent });
    },
  );
  return router;
}

// Messages envoyés aux amis.
function friendMessage(kind, sender) {
  const name = sender.displayName || "Un joueur";
  return kind === "request"
    ? {
        title: "＋ Nouvel abonné",
        body: `${name} s’est abonné à toi.`,
        url: "/?vue=notifications",
        tag: "abonnes",
      }
    : {
        title: "＋ Nouvel abonné",
        body: `${name} s’est abonné à toi en retour : vous vous suivez.`,
        url: "/?vue=notifications",
        tag: "abonnes",
      };
}

module.exports = { createPushService, pushRoutes, friendMessage };
