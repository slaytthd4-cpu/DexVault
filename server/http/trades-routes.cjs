const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const trades = require("../trades.cjs");
const messages = require("../messages.cjs");
const { pushEvent } = require("../notifications.cjs");

// Échanges et avis (server/trades.cjs). Ce routeur est monté sous
// /api/community, après la protection contre les envois d'un autre site et le
// contrôle d'accès aux comptes de test. Une proposition, une réponse ou une
// clôture écrit aussi dans la conversation : le destinataire en est prévenu
// comme pour un message.
function tradesRoutes(db, auth, session, push = null, { testers = null } = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);

  const read = (path, handler) =>
    router.get(path, async (req, res) => {
      await auth.limit("trades-read", req.user.id, 1200, 3600);
      res.json(await handler(req));
    });
  const query = (req) =>
    Object.fromEntries(
      Object.entries(req.query).filter(([, v]) => typeof v === "string"),
    );
  read("/", (req) => trades.offers(db, req.user.id, query(req), testers));
  read("/mine", (req) => trades.mine(db, req.user.id, query(req), testers));
  read("/with/:id", (req) => trades.withPlayer(db, req.user.id, req.params.id));
  read("/reviews/:id", (req) =>
    trades.reviews(db, req.user.id, req.params.id, query(req), testers),
  );

  const actions = {
    publish: [trades.createOffer, 20],
    withdraw: [trades.removeOffer, 60],
    propose: [trades.propose, 30],
    answer: [trades.answer, 120],
    review: [trades.review, 30],
  };
  for (const [name, [action, perHour]] of Object.entries(actions))
    router.post(
      "/" + name,
      json({ limit: "8kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("trades-" + name, req.user.id, perHour, 3600);
        const { notify, ...result } = await action(
          db,
          req.user.id,
          req.body,
          testers,
        );
        res.status(name === "publish" ? 201 : 200).json(result);
        if (notify && push)
          push
            .notifyConversation(
              req.user.id,
              notify.conversation,
              messages.pushMessage(req.user, notify),
            )
            .catch(() => {});
        // Avis après l'échange : le joueur noté est prévenu (migration 035).
        if (name === "review" && push && result.done)
          push
            .notifyEvent(
              req.user.id,
              "trade_review",
              req.body.id,
              testers,
              pushEvent("trade_review", req.user, { stars: req.body.stars }),
            )
            .catch(() => {});
      },
    );
  return router;
}

module.exports = { tradesRoutes };
