const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const friends = require("../friends.cjs");
const { friendMessage } = require("./push-routes.cjs");

// Amis du compte connecté. Chaque action est limitée par heure et par compte.
function friendsRoutes(db, auth, session, push = null) {
  const router = Router();
  router.get("/", session.requireAccount, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await friends.listFriends(db, req.user.id));
  });
  router.get("/:id/collection", session.requireAccount, async (req, res) => {
    await auth.limit("friends-collection", req.user.id, 300, 3600);
    res.set("Cache-Control", "private, no-store");
    res.json(await friends.friendCollection(db, req.user.id, req.params.id));
  });
  const actions = {
    request: [friends.requestFriend, 30],
    respond: [friends.respondFriend, 120],
    remove: [friends.removeFriend, 120],
    block: [friends.blockPlayer, 60],
    unblock: [friends.unblockPlayer, 60],
  };
  for (const [name, [action, perHour]] of Object.entries(actions))
    router.post(
      "/" + name,
      session.requireAccount,
      json({ limit: "2kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("friends-" + name, req.user.id, perHour, 3600);
        const { notify, ...result } = await action(db, req.user.id, req.body);
        res.json(result);
        // Prévient l'autre joueur sur son téléphone, sans faire attendre.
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

module.exports = { friendsRoutes };
