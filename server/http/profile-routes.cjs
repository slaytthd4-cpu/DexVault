const { Router, json } = require("express");
const { HttpError } = require("../security.cjs");
const { readProfile, writeProfile } = require("../profile.cjs");

// Profil du compte connecté (et de lui seul).
function profileRoutes(db, auth, session) {
  const router = Router();
  router.get("/", session.requireAccount, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json(await readProfile(db, req.user.id));
  });
  router.post(
    "/",
    session.requireAccount,
    json({ limit: "4kb", strict: true }),
    async (req, res) => {
      if (!req.body || Array.isArray(req.body))
        throw new HttpError(400, "Profil non valide.");
      await auth.limit("profile", req.user.id, 30, 3600);
      res.json(await writeProfile(db, req.user.id, req.body));
    },
  );
  return router;
}

module.exports = { profileRoutes };
