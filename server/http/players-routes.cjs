const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const players = require("../players.cjs");

// Profils publics et abonnements (docs/COMMUNAUTE.md, « Brique Profils
// publics »). Chaque action est limitée par heure et par compte.
function playersRoutes(db, auth, session) {
  const router = Router();
  router.get("/:handle", session.requireAccount, async (req, res) => {
    await auth.limit("players-read", req.user.id, 1200, 3600);
    res.set("Cache-Control", "private, no-store");
    res.json(await players.readPlayer(db, req.user.id, req.params.handle));
  });
  const actions = {
    settings: [players.savePlayer, 60],
    follow: [players.follow, 200],
    unfollow: [players.unfollow, 200],
    block: [players.block, 60],
  };
  for (const [name, [action, perHour]] of Object.entries(actions))
    router.post(
      "/" + name,
      session.requireAccount,
      json({ limit: "4kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("players-" + name, req.user.id, perHour, 3600);
        res.json(await action(db, req.user.id, req.body));
      },
    );
  return router;
}

module.exports = { playersRoutes };
