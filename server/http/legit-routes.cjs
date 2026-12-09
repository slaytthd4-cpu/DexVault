const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const legit = require("../legit.cjs");
const { reportContent } = require("../moderation.cjs");
const { photoPosition, sendPhoto } = require("../post-photos.cjs");
const { pushEvent } = require("../notifications.cjs");

// Authentification de cartes (server/legit.cjs). Ce routeur est monté sous
// /api/community/legit, après la protection contre les envois d'un autre site
// et le contrôle d'accès aux comptes de test.
function legitRoutes(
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
    await auth.limit("legit-read", req.user.id, 600, 3600);
    res.json(await legit.feed(db, req.user.id, req.query, testers));
  });
  router.get("/:id", async (req, res) => {
    await auth.limit("legit-read", req.user.id, 600, 3600);
    res.json(await legit.detail(db, req.user.id, req.params.id, testers));
  });
  router.get("/:id/photo/:position", async (req, res) => {
    await auth.limit("legit-photo", req.user.id, 1800, 3600);
    sendPhoto(
      res,
      await legit.photo(
        db,
        req.user.id,
        req.params.id,
        photoPosition(req.params.position, 3),
        testers,
      ),
    );
  });

  // Signaler une demande (kind « legit ») ou un avis (« legit_review »).
  const reportLegit = (db, me, body, allowed) => {
    if (body.kind !== "legit" && body.kind !== "legit_review")
      throw new HttpError(400, "Contenu inconnu.");
    return reportContent(db, me, body, allowed);
  };
  const actions = {
    create: [legit.create, 20, 201],
    vote: [legit.vote, 600, 200],
    review: [legit.review, 120, 201],
    remove: [legit.remove, 60, 200],
    "remove-review": [legit.removeReview, 120, 200],
    report: [reportLegit, 30, 200],
  };
  for (const [name, [action, perHour, status]] of Object.entries(actions))
    router.post(
      "/" + name,
      json({ limit: name === "create" ? "1800kb" : "8kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("legit-" + name, req.user.id, perHour, 3600);
        const { alert, ...result } = await action(
          db,
          req.user.id,
          req.body,
          testers,
        );
        res.status(status).json(result);
        if (alert && report) report(alert).catch(() => {});
        // Avis sur une demande : son auteur est prévenu sur son téléphone.
        if (name === "review" && push && result.id)
          push
            .notifyEvent(
              req.user.id,
              "legit_review",
              result.id,
              testers,
              pushEvent("legit_review", req.user, {
                text: req.body.body,
                checkId: req.body.id,
              }),
            )
            .catch(() => {});
      },
    );
  return router;
}

module.exports = { legitRoutes };
