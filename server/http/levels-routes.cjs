const { Router, json } = require("express");
const levels = require("../levels.cjs");

// Niveaux et objectifs du jour (server/levels.cjs), pour tous les comptes.
function levelsRoutes(db, auth, session, priceService) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);
  router.get("/", async (req, res) => {
    await auth.limit("levels-read", req.user.id, 1200, 3600);
    res.json(await levels.readLevel(db, req.user.id));
  });
  router.post(
    "/progres",
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      await auth.limit("levels-progress", req.user.id, 600, 3600);
      res.json(await levels.addProgress(db, req.user.id, req.body));
    },
  );
  router.post(
    "/badges",
    json({ limit: "4kb", strict: true }),
    async (req, res) => {
      await auth.limit("levels-badges", req.user.id, 300, 3600);
      res.json(
        await levels.addBadges(
          db,
          req.user.id,
          req.body,
          priceService?.current()?.priceOf,
        ),
      );
    },
  );
  router.get("/joueur/:id", async (req, res) => {
    await auth.limit("levels-player", req.user.id, 1200, 3600);
    res.json(await levels.playerLevel(db, req.user.id, req.params.id));
  });
  return router;
}

module.exports = { levelsRoutes };
