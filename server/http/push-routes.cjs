const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const { collectionTransaction } = require("../collection.cjs");
const { allowedEndpoint, sendPush } = require("../push.cjs");
const { catalogCard } = require("../players.cjs");

const MAX_DEVICES = 10;
const deviceKey = (value, min, max) =>
  typeof value === "string" &&
  value.length >= min &&
  value.length <= max &&
  /^[A-Za-z0-9_-]+$/.test(value);

// Types que le joueur peut couper (migration 049, profiles.push_off).
const PUSH_TYPES = [
  "messages",
  "echanges",
  "abonnes",
  "publications",
  "authentification",
];
// Ceux qui réveillent un téléphone en veille ; les autres peuvent attendre.
const URGENT = ["messages", "echanges", "essai"];

// Image de l'avatar d'un joueur : sa photo, ou la carte qu'il a choisie.
function avatarImage(id) {
  const photo = /^photo-([0-9a-f]{32})$/.exec(id || "");
  if (photo) return "/api/avatars/" + photo[1];
  const card = id && catalogCard(id);
  return card?.image ? card.image + "/low.webp" : null;
}

// Notifications : abonnement des appareils et envoi des messages.
// `settings` : { keys } (clés VAPID), ou null si le serveur n'en a pas.
//
// Un message : { type, title, body, url, tag } et, au choix :
// - from : nom du joueur (son avatar est ajouté ici, dessiné par sw.js) ;
// - card : image d'une carte, à la place de l'avatar ;
// - lines : les messages non lus d'une même conversation s'empilent ;
// - many : phrase quand plusieurs joueurs ont fait la même chose ;
// - open : texte du bouton qui ouvre ; read : conversation à marquer lue.
function createPushService(db, settings) {
  const keys = settings?.keys || null;
  const fetchImpl = settings?.fetch || fetch;
  const endpointOk = settings?.allowEndpoint || allowedEndpoint;

  async function deliver(owner, rows, message) {
    const urgency = URGENT.includes(message.type) ? "high" : "normal";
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
  // Appareils donnés par la base, moins ceux qui ont coupé ce type, avec
  // l'avatar de l'expéditeur.
  async function send(sender, sql, params, message) {
    if (!keys) return 0;
    const { rows, avatar } = await collectionTransaction(
      db,
      sender,
      async (tx) => {
        const { rows: devices } = await tx.query(sql, params);
        if (!devices.length) return { rows: [] };
        const { rows: wanted } = await tx.query(
          "SELECT endpoint FROM myvault.push_wanted($1,$2)",
          [devices.map((d) => d.endpoint), message.type],
        );
        const keep = new Set(wanted.map((d) => d.endpoint));
        const { rows: profile } = await tx.query(
          "SELECT avatar_card_id FROM myvault.profiles WHERE user_id=$1",
          [sender],
        );
        return {
          rows: devices.filter((d) => keep.has(d.endpoint)),
          avatar: avatarImage(profile[0]?.avatar_card_id),
        };
      },
    );
    return deliver(sender, rows, avatar ? { ...message, avatar } : message);
  }

  return {
    keys,
    endpointOk,
    // Prévient un autre joueur (lié par une demande ou une amitié).
    notify: (sender, target, message) =>
      send(
        sender,
        "SELECT endpoint,p256dh,auth FROM myvault.push_targets($1)",
        [target],
        message,
      ),
    // Prévient l'autre joueur d'une conversation : nouveau message
    // (server/messages.cjs) ou échange (server/trades.cjs).
    notifyConversation: (sender, conversation, message) =>
      send(
        sender,
        "SELECT endpoint,p256dh,auth FROM myvault.message_push_targets($1)",
        [conversation],
        message,
      ),
    // Prévient le joueur concerné par ce que `sender` vient d'écrire : une
    // réponse, une @mention, un avis (migration 036, event_push_targets).
    notifyEvent: (sender, kind, ref, allowed, message) =>
      send(
        sender,
        "SELECT endpoint,p256dh,auth FROM myvault.event_push_targets($1,$2,$3)",
        [kind, ref, allowed],
        message,
      ),
    // Message d'essai vers ses propres appareils.
    async notifySelf(owner, message) {
      if (!keys) return 0;
      const { rows } = await collectionTransaction(db, owner, (tx) =>
        tx.query(
          "SELECT endpoint,p256dh,auth FROM myvault.push_subscriptions WHERE user_id=$1",
          [owner],
        ),
      );
      return deliver(owner, rows, message);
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
  // Types coupés par le joueur (Paramètres → Notifications).
  router.get("/settings", session.requireAccount, async (req, res) => {
    await auth.limit("push-settings-read", req.user.id, 600, 3600);
    const { rows } = await collectionTransaction(db, req.user.id, (tx) =>
      tx.query("SELECT push_off FROM myvault.profiles WHERE user_id=$1", [
        req.user.id,
      ]),
    );
    res.set("Cache-Control", "private, no-store");
    res.json({ off: rows[0]?.push_off || [] });
  });
  router.post(
    "/settings",
    session.requireAccount,
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      await auth.limit("push-settings", req.user.id, 120, 3600);
      const off = req.body?.off;
      if (
        !Array.isArray(off) ||
        off.length > PUSH_TYPES.length ||
        !off.every((type) => PUSH_TYPES.includes(type))
      )
        throw new HttpError(400, "Réglage non valide.");
      const kept = PUSH_TYPES.filter((type) => off.includes(type));
      await collectionTransaction(db, req.user.id, (tx) =>
        tx.query(
          `INSERT INTO myvault.profiles(user_id,push_off) VALUES ($1,$2)
          ON CONFLICT (user_id) DO UPDATE SET push_off=EXCLUDED.push_off`,
          [req.user.id, kept],
        ),
      );
      res.json({ off: kept });
    },
  );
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
        type: "essai",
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

// Nouvel abonné. Plusieurs à la suite : « Jade et 2 autres joueurs ».
function friendMessage(kind, sender) {
  const name = sender.displayName || "Un joueur";
  return {
    type: "abonnes",
    from: name,
    title: "Nouvel abonné",
    body:
      kind === "request"
        ? `${name} s’est abonné à toi.`
        : `${name} s’est abonné à toi en retour : vous vous suivez.`,
    many: "se sont abonnés à toi.",
    url: "/?vue=notifications",
    tag: "abonnes",
  };
}

module.exports = { createPushService, pushRoutes, friendMessage };
