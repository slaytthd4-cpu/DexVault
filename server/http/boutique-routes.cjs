const { Router, json } = require("express");
const boutique = require("../boutique.cjs");

// Boutique (server/boutique.cjs), pour tous les comptes.
function boutiqueRoutes(db, auth, session) {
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
  router.get("/", async (req, res) => {
    await auth.limit("boutique-read", req.user.id, 600, 3600);
    res.json(await boutique.readShop(db, req.user.id));
  });
  router.post(
    "/acheter",
    json({ limit: "1kb", strict: true }),
    async (req, res) => {
      await auth.limit("boutique-buy", req.user.id, 60, 3600);
      res.json(await boutique.buy(db, req.user.id, req.body));
    },
  );
  return router;
}

module.exports = { boutiqueRoutes };
