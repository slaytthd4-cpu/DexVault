const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const community = require("../community.cjs");
const moderation = require("../moderation.cjs");
const { postsRoutes } = require("./posts-routes.cjs");
const { marketRoutes } = require("./market-routes.cjs");
const { tradesRoutes } = require("./trades-routes.cjs");
const { legitRoutes } = require("./legit-routes.cjs");
const { explorerRoutes } = require("./explorer-routes.cjs");
const { notificationsRoutes } = require("./notifications-routes.cjs");

// Communauté (docs/COMMUNAUTE.md) : fil d'actu, réactions, « Coucou ! »,
// signalement d'une nouveauté. Chaque action est limitée par heure et par
// compte. `options.report` prévient le propriétaire d'un signalement
// (e-mail), s'il est configuré.
function communityRoutes(db, auth, session, push = null, options = {}) {
  const router = Router();
  router.use("/posts", postsRoutes(db, auth, session, { ...options, push }));
  router.use("/market", marketRoutes(db, auth, session, options));
  router.use("/trades", tradesRoutes(db, auth, session, push, options));
  router.use("/legit", legitRoutes(db, auth, session, { ...options, push }));
  router.use("/explore", explorerRoutes(db, auth, session, options));
  router.use("/notifications", notificationsRoutes(db, auth, session, options));
  router.get("/feed", session.requireAccount, async (req, res) => {
    await auth.limit("community-feed", req.user.id, 600, 3600);
    res.set("Cache-Control", "private, no-store");
    const before =
      typeof req.query.before === "string" ? req.query.before : undefined;
    res.json(await community.readFeed(db, req.user.id, before));
  });
  const actions = {
    news: [community.shareNews, 240],
    react: [community.react, 300],
    forget: [community.forget, 60],
    poke: [community.poke, 60],
    report: [moderation.reportActivity, 30],
  };
  for (const [name, [action, perHour]] of Object.entries(actions))
    router.post(
      "/" + name,
      session.requireAccount,
      json({ limit: "4kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("community-" + name, req.user.id, perHour, 3600);
        const { notify, alert, ...result } = await action(
          db,
          req.user.id,
          req.body,
        );
        res.json(result);
        if (alert && options.report) options.report(alert).catch(() => {});
        // Coucou : prévient l'ami sur son téléphone, sans faire attendre.
        if (notify && push)
          push
            .notify(req.user.id, notify.to, community.pokeMessage(req.user))
            .catch(() => {});
      },
    );
  return router;
}

module.exports = { communityRoutes };
