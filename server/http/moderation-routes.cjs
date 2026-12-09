const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const moderation = require("../moderation.cjs");
const { sendPhoto, photoPosition } = require("../post-photos.cjs");

// Page Modération (docs/COMMUNAUTE.md, « Brique Modération ») : réservée aux
// modérateurs, ce que la base vérifie elle-même (myvault.is_moderator()).
// Chaque action est limitée par heure et par compte.
function moderationRoutes(db, auth, session) {
  const router = Router();
  router.get("/", session.requireAccount, async (req, res) => {
    await auth.limit("moderation-read", req.user.id, 600, 3600);
    res.set("Cache-Control", "private, no-store");
    res.json(await moderation.queue(db, req.user.id));
  });
  router.get(
    "/reports/:id/photo/:position",
    session.requireAccount,
    async (req, res) => {
      res.set("Cache-Control", "private, no-store");
      await auth.limit("moderation-photo", req.user.id, 600, 3600);
      // Jusqu'à trois photos (authentification : recto, verso, gros plan).
      const position = photoPosition(req.params.position, 3);
      sendPhoto(
        res,
        await moderation.reportPhoto(db, req.user.id, req.params.id, position),
      );
    },
  );
  const actions = {
    decide: [moderation.decide, 600],
    unsuspend: [moderation.unsuspend, 120],
  };
  for (const [name, [action, perHour]] of Object.entries(actions))
    router.post(
      "/" + name,
      session.requireAccount,
      json({ limit: "4kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("moderation-" + name, req.user.id, perHour, 3600);
        res.json(await action(db, req.user.id, req.body));
      },
    );
  return router;
}

module.exports = { moderationRoutes };
