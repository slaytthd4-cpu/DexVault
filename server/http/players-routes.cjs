const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const players = require("../players.cjs");
const { friendMessage } = require("./push-routes.cjs");

// Profils publics et abonnements (docs/COMMUNAUTE.md, « Brique Profils
// publics », « Abonnés et vitrine »). Chaque action est limitée par heure et
// par compte.
function playersRoutes(db, auth, session, push = null) {
  const router = Router();
  router.get("/:handle", session.requireAccount, async (req, res) => {
    await auth.limit("players-read", req.user.id, 1200, 3600);
    res.set("Cache-Control", "private, no-store");
    res.json(await players.readPlayer(db, req.user.id, req.params.handle));
  });
  // Abonnés ou abonnements d'un profil (« me » : le sien).
  router.get("/:handle/:list", session.requireAccount, async (req, res) => {
    await auth.limit("players-lists", req.user.id, 600, 3600);
    res.set("Cache-Control", "private, no-store");
    res.json(
      await players.followList(
        db,
        req.user.id,
        req.params.handle,
        req.params.list,
      ),
    );
  });
  // Photo de profil importée (JPEG de 450 Ko au plus, en data: URL).
  router.post(
    "/avatar",
    session.requireAccount,
    json({ limit: "700kb", strict: true }),
    async (req, res) => {
      if (!req.body || Array.isArray(req.body))
        throw new HttpError(400, "Requête invalide.");
      await auth.limit("players-avatar", req.user.id, 20, 3600);
      res.json(await players.saveAvatarPhoto(db, req.user.id, req.body));
    },
  );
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
        const { notify, ...result } = await action(db, req.user.id, req.body);
        res.json(result);
        // Prévient le joueur suivi sur son téléphone, sans faire attendre.
        if (notify && push)
          push
            .notify(
              req.user.id,
              notify.to,
              friendMessage(notify.kind, req.user),
            )
            .catch(() => {});
      },
    );
  return router;
}

module.exports = { playersRoutes };
