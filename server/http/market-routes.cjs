const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const market = require("../market.cjs");
const { reportContent } = require("../moderation.cjs");
const { photoPosition, sendPhoto } = require("../post-photos.cjs");

// Marché (server/market.cjs). Ce routeur est monté sous /api/community, après
// la protection contre les envois d'un autre site et le contrôle d'accès aux
// comptes de test.
function marketRoutes(db, auth, session, { testers = null, report } = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.use(session.requireAccount);

  router.get("/", async (req, res) => {
    await auth.limit("market-read", req.user.id, 600, 3600);
    res.json(await market.feed(db, req.user.id, req.query, testers));
  });
  router.get("/:id", async (req, res) => {
    await auth.limit("market-read", req.user.id, 600, 3600);
    res.json(await market.detail(db, req.user.id, req.params.id, testers));
  });
  router.get("/:id/photo/:position", async (req, res) => {
    await auth.limit("market-photo", req.user.id, 1800, 3600);
    sendPhoto(
      res,
      await market.photo(
        db,
        req.user.id,
        req.params.id,
        photoPosition(req.params.position),
        testers,
      ),
    );
  });

  const reportListing = (db, me, body, allowed) =>
    reportContent(db, me, { ...body, kind: "listing" }, allowed);
  const actions = {
    create: [market.create, 20, 201],
    price: [market.price, 120, 200],
    sold: [market.sold, 120, 200],
    remove: [market.remove, 60, 200],
    report: [reportListing, 30, 200],
  };
  for (const [name, [action, perHour, status]] of Object.entries(actions))
    router.post(
      "/" + name,
      json({ limit: name === "create" ? "1200kb" : "8kb", strict: true }),
      async (req, res) => {
        if (!req.body || Array.isArray(req.body))
          throw new HttpError(400, "Requête invalide.");
        await auth.limit("market-" + name, req.user.id, perHour, 3600);
        const { alert, ...result } = await action(
          db,
          req.user.id,
          req.body,
          testers,
        );
        res.status(status).json(result);
        if (alert && report) report(alert).catch(() => {});
      },
    );
  return router;
}

module.exports = { marketRoutes };
