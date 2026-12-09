const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const explorer = require("../explorer.cjs");

// Le routeur hérite de l'accès réservé de la Communauté et de sa protection
// CSRF. Les résultats personnels, même les tendances, restent hors cache.
function explorerRoutes(db, auth, session, { testers = null } = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);

  router.get("/", async (req, res) => {
    await auth.limit("explore-dashboard", req.user.id, 240, 3600);
    res.json(await explorer.dashboard(db, req.user.id, testers));
  });
  router.get("/dresseurs", async (req, res) => {
    await auth.limit("explore-trainers", req.user.id, 120, 3600);
    res.json(await explorer.trainers(db, req.user.id, testers));
  });
  router.get("/search", async (req, res) => {
    await auth.limit("explore-search", req.user.id, 600, 3600);
    res.json(await explorer.search(db, req.user.id, req.query.q, testers));
  });
  router.get("/doubles", async (req, res) => {
    await auth.limit("explore-doubles", req.user.id, 360, 3600);
    res.json(await explorer.doubles(db, req.user.id, req.query.card, testers));
  });
  router.get("/preferences", async (req, res) => {
    await auth.limit("explore-preferences-read", req.user.id, 240, 3600);
    res.json(await explorer.preferences(db, req.user.id));
  });
  router.post(
    "/preferences",
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      if (typeof req.body?.shareDoubles !== "boolean")
        throw new HttpError(400, "Choix de partage non valide.");
      // Couper le partage reste possible après avoir atteint la limite d'activation.
      const { shareDoubles } = req.body;
      const action = shareDoubles ? "enable" : "disable";
      await auth.limit("explore-preferences-" + action, req.user.id, 60, 3600);
      res.json(await explorer.preferences(db, req.user.id, shareDoubles));
    },
  );
  return router;
}

module.exports = { explorerRoutes };
