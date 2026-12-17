const { Router, json } = require("express");
const boosters = require("../boosters.cjs");

// Boosters de thème (server/boosters.cjs), pour tous les comptes.
function boostersRoutes(db, auth, session) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);
  router.get("/", async (req, res) => {
    await auth.limit("boosters-read", req.user.id, 600, 3600);
    res.json(await boosters.readBoosters(db, req.user.id));
  });
  router.post(
    "/open",
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      await auth.limit("boosters-open", req.user.id, 60, 3600);
      res.json(await boosters.openBooster(db, req.user.id, req.body));
    },
  );
  return router;
}

module.exports = { boostersRoutes };
