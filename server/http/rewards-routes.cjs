const { Router, json } = require("express");
const rewards = require("../rewards.cjs");
const { BANNERS } = require("../players.cjs");

// Récompenses et Dressing (server/rewards.cjs), pour tous les comptes.
function rewardsRoutes(db, auth, session, priceService) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);
  // Un autre onglet peut avoir changé le cookie depuis le dernier affichage.
  router.use((req, res, next) => {
    const expected = req.get("X-DexVault-Account");
    if (expected !== undefined && expected !== req.user.id)
      return res
        .status(409)
        .json({ error: "Le compte actif a changé. Rechargez DexVault." });
    next();
  });
  router.get("/theme", async (req, res) => {
    await auth.limit("rewards-read", req.user.id, 1200, 3600);
    res.json(await rewards.readTheme(db, req.user.id));
  });
  router.get("/", async (req, res) => {
    await auth.limit("rewards-read", req.user.id, 1200, 3600);
    res.json(await rewards.readRewards(db, req.user.id));
  });
  router.post(
    "/badges",
    json({ limit: "8kb", strict: true }),
    async (req, res) => {
      await auth.limit("rewards-badges", req.user.id, 300, 3600);
      res.json(
        await rewards.addBadges(
          db,
          req.user.id,
          req.body,
          priceService?.current()?.priceOf,
        ),
      );
    },
  );
  router.post("/vu", json({ limit: "8kb", strict: true }), async (req, res) => {
    await auth.limit("rewards-seen", req.user.id, 300, 3600);
    res.json(await rewards.markSeen(db, req.user.id, req.body));
  });
  router.post(
    "/porter",
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      await auth.limit("rewards-wear", req.user.id, 600, 3600);
      res.json(await rewards.wear(db, req.user.id, req.body, BANNERS));
    },
  );
  router.get("/joueur/:id", async (req, res) => {
    await auth.limit("rewards-player", req.user.id, 1200, 3600);
    res.json(await rewards.playerLook(db, req.user.id, req.params.id));
  });
  return router;
}

module.exports = { rewardsRoutes };
