const { Router, json } = require("express");
const notifications = require("../notifications.cjs");

// Le routeur hérite de l'accès réservé de la Communauté et de sa protection
// CSRF. Les notifications sont personnelles : jamais en cache.
function notificationsRoutes(db, auth, session, { testers = null } = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);
  router.get("/", async (req, res) => {
    await auth.limit("notifications-read", req.user.id, 600, 3600);
    res.json(await notifications.list(db, req.user.id, testers));
  });
  router.post(
    "/vues",
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      await auth.limit("notifications-seen", req.user.id, 240, 3600);
      res.json(await notifications.markSeen(db, req.user.id));
    },
  );
  return router;
}

module.exports = { notificationsRoutes };
