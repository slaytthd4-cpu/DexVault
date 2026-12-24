const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const { readCollection, writeCollection } = require("../collection.cjs");
const { validateCollection } = require("../collection-validation.cjs");

function collectionRoutes(db, session, history) {
  const router = Router();
  // Historique de la valeur du compte connecté (un point par jour).
  router.get("/history", session.requireAccount, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await history.read(req.user.id));
  });
  router.get("/", session.requireAccount, async (req, res) => {
    const revision = req.query.revision;
    const knownRevision =
      typeof revision === "string" &&
      /^\d{1,10}$/.test(revision) &&
      Number(revision) <= 2147483647
        ? Number(revision)
        : null;
    res.json({
      accountId: req.user.id,
      ...(await readCollection(db, req.user.id, knownRevision)),
    });
  });
  // « Importer ma collection » : vérifie un fichier exporté avant de remplacer
  // la collection (rien n'est enregistré ici ; l'appli enregistre ensuite
  // par la route habituelle, qui refait la même vérification).
  router.post(
    "/verifier",
    session.requireAccount,
    json({ limit: "8mb", strict: true }),
    async (req, res) => {
      const state = validateCollection(req.body?.state);
      res.json({
        ok: true,
        cards: state.cards.reduce((n, card) => n + card.qty, 0),
        binders: state.binders.length,
        wishes: state.wishes.length,
        sealed: (state.sealed || []).reduce((n, item) => n + item.qty, 0),
      });
    },
  );
  router.post(
    "/",
    session.requireAccount,
    json({ limit: "8mb", strict: true }),
    async (req, res) => {
      if (!req.body || Array.isArray(req.body))
        throw new HttpError(400, "Collection non valide.");
      const result = await writeCollection(db, req.user.id, req.body);
      res.json(result);
      // Met à jour le point du jour, sans faire attendre la réponse.
      history?.record(req.user.id, req.body.state).catch(() => {});
    },
  );
  return router;
}

module.exports = { collectionRoutes };
