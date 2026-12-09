const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const posts = require("../posts.cjs");
const { reportContent } = require("../moderation.cjs");
const { photoPosition, sendPhoto } = require("../post-photos.cjs");
const { pushEvent } = require("../notifications.cjs");

// Ce routeur est monté sous /api/community, après la protection contre les
// envois d'un autre site et le contrôle d'accès aux comptes de test.
function postsRoutes(
  db,
  auth,
  session,
  { testers = null, report, push = null } = {},
) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);

  router.get("/", async (req, res) => {
    await auth.limit("posts-read", req.user.id, 600, 3600);
    res.json(await posts.feed(db, req.user.id, req.query, testers));
  });
  // Avant « /:id » : compteur « Publications » du haut du profil.
  router.get("/count", async (req, res) => {
    await auth.limit("posts-read", req.user.id, 600, 3600);
    res.json(await posts.count(db, req.user.id, req.query.author, testers));
  });
  router.get("/:id", async (req, res) => {
    await auth.limit("posts-read", req.user.id, 600, 3600);
    res.json(await posts.detail(db, req.user.id, req.params.id, testers));
  });
  router.get("/:id/replies", async (req, res) => {
    await auth.limit("posts-read", req.user.id, 600, 3600);
    res.json(
      await posts.replies(
        db,
        req.user.id,
        req.params.id,
        req.query.before,
        testers,
      ),
    );
  });
  router.get("/:id/photo/:position", async (req, res) => {
    await auth.limit("posts-photo", req.user.id, 1800, 3600);
    sendPhoto(
      res,
      await posts.photo(
        db,
        req.user.id,
        req.params.id,
        photoPosition(req.params.position),
        testers,
      ),
    );
  });

  const actions = {
    create: [posts.create, 20, 201],
    reply: [posts.reply, 120, 201],
    like: [posts.like, 300, 200],
    vote: [posts.vote, 120, 200],
    remove: [posts.remove, 60, 200],
    "remove-reply": [posts.removeReply, 60, 200],
    report: [reportContent, 30, 200],
  };
  for (const [name, [action, perHour, status]] of Object.entries(actions))
    router.post(
      "/" + name,
      json({ limit: name === "create" ? "1200kb" : "8kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("posts-" + name, req.user.id, perHour, 3600);
        const { alert, ...result } = await action(
          db,
          req.user.id,
          req.body,
          testers,
        );
        res.status(status).json(result);
        if (alert && report) report(alert).catch(() => {});
        // Réponse ou @mention : le joueur concerné est prévenu sur son
        // téléphone, sans faire attendre (migration 035).
        const kind =
          name === "reply"
            ? "reply"
            : name === "create" && /@/.test(req.body.body || "")
              ? "mention"
              : null;
        if (kind && push && result.id)
          push
            .notifyEvent(
              req.user.id,
              kind,
              result.id,
              testers,
              pushEvent(kind, req.user, {
                text: req.body.body,
                postId: kind === "reply" ? req.body.id : result.id,
              }),
            )
            .catch(() => {});
      },
    );
  return router;
}

module.exports = { postsRoutes };
