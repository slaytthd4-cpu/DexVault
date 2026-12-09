const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const messages = require("../messages.cjs");

// Messagerie (docs/COMMUNAUTE.md) : chaque action est limitée par heure et
// par compte. `options.allowed(id)` : le destinataire a-t-il accès à la
// messagerie (comptes de test pendant le développement) ; `options.testers` :
// pseudos autorisés pour lire les publications envoyées (comme /api/posts) ; `options.report`
// prévient le propriétaire d'un signalement (e-mail), s'il est configuré.
function messagesRoutes(db, auth, session, push = null, options = {}) {
  const router = Router();
  const allowed = options.allowed || (async () => true);
  const read = (path, name, perHour, handler) =>
    router.get(path, session.requireAccount, async (req, res) => {
      await auth.limit("messages-" + name, req.user.id, perHour, 3600);
      res.set("Cache-Control", "private, no-store");
      res.json(await handler(req));
    });
  read("/", "inbox", 1200, (req) => messages.inbox(db, req.user.id));
  read("/unread", "unread", 1200, (req) => messages.unread(db, req.user.id));
  const testers = options.testers ?? null;
  read("/c/:id", "thread", 3000, (req) =>
    messages.thread(
      db,
      req.user.id,
      req.params.id,
      {
        before:
          typeof req.query.before === "string" ? req.query.before : undefined,
        after:
          typeof req.query.after === "string" ? req.query.after : undefined,
      },
      testers,
    ),
  );
  const actions = {
    target: [(db, me, body) => messages.target(db, me, body, allowed), 120],
    start: [(db, me, body) => messages.start(db, me, body, allowed), 30],
    send: [messages.send, 300],
    share: [
      (db, me, body) => messages.share(db, me, body, allowed, testers),
      40,
    ],
    read: [messages.markRead, 1200],
    react: [messages.react, 600],
    accept: [messages.accept, 120],
    remove: [messages.remove, 120],
    block: [messages.block, 60],
    report: [messages.report, 30],
    settings: [messages.saveSetting, 30],
  };
  for (const [name, [action, perHour]] of Object.entries(actions))
    router.post(
      "/" + name,
      session.requireAccount,
      json({ limit: "8kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("messages-" + name, req.user.id, perHour, 3600);
        const { notify, alert, ...result } = await action(
          db,
          req.user.id,
          req.body,
        );
        res.json(result);
        // Sans faire attendre : notification au destinataire, e-mail au
        // propriétaire pour un signalement.
        // « Envoyer à… » : une notification par conversation.
        if (notify && push)
          for (const one of [notify].flat())
            push
              .notifyConversation(
                req.user.id,
                one.conversation,
                messages.pushMessage(req.user, one),
              )
              .catch(() => {});
        if (alert && options.report) options.report(alert).catch(() => {});
      },
    );
  return router;
}

module.exports = { messagesRoutes };
