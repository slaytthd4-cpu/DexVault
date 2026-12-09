const { Router } = require("express");
const { HttpError } = require("../security.cjs");

function authRoutes(auth, session, config, devAccess, isModerator = null) {
  const router = Router();
  router.use((req, res, next) => {
    if (req.method === "POST" && (!req.body || Array.isArray(req.body)))
      return res.status(415).json({ error: "Requête JSON attendue." });
    next();
  });
  router.get("/session", async (req, res) => {
    await auth.limit("session-ip", req.ip, 120, 60);
    const csrf = session.csrfToken(req, res);
    const user = await session.currentUser(req, res);
    // devAccess : nouveautés en cours ouvertes à ce compte (server/dev-access.cjs).
    // moderator : entrée « Modération » dans Mon compte (migration 016).
    res.json({
      user,
      csrf,
      emailAvailable: !!config.mailer,
      devAccess: !!user && (await devAccess.allowed(user.id)),
      moderator:
        !!user &&
        !!isModerator &&
        (await isModerator(user.id).catch(() => false)),
    });
  });
  for (const action of ["register", "login"])
    router.post("/" + action, async (req, res) => {
      const { user, token } = await auth[action](
        req.body,
        req.ip,
        session.sessionToken(req),
      );
      session.setSession(req, res, token);
      res.status(action === "register" ? 201 : 200).json({ user });
    });
  router.post("/logout", async (req, res) => {
    await auth.logout(session.sessionToken(req));
    session.clearSession(res);
    res.json({ ok: true });
  });
  router.post("/delete-account", async (req, res) => {
    const user = await session.currentUser(req, res);
    if (!user) throw new HttpError(401, "Reconnectez-vous pour continuer.");
    if (req.body.confirm !== true || typeof req.body.password !== "string")
      throw new HttpError(
        400,
        "Confirmez la suppression définitive du compte.",
      );
    await auth.deleteAccount(user.id, req.body.password);
    session.clearSession(res);
    res.json({ message: "Votre compte et vos données ont été supprimés." });
  });
  router.post("/forgot", async (req, res) =>
    res.json(await auth.forgot(req.body, req.ip)),
  );
  router.post("/resend", async (req, res) => {
    const user = await session.currentUser(req, res);
    if (!user) throw new HttpError(401, "Reconnectez-vous pour continuer.");
    await auth.limit("resend", user.id, 3, 3600);
    await auth.issueMail(user.id, "verify");
    res.json({ message: "Le lien de confirmation a été envoyé." });
  });
  // Moins de 15 ans : renvoyer l'e-mail d'accord au parent.
  router.post("/resend-parent", async (req, res) => {
    const user = await session.currentUser(req, res);
    if (!user) throw new HttpError(401, "Reconnectez-vous pour continuer.");
    if (!user.parentPending)
      return res.json({ message: "Ton compte est déjà activé." });
    await auth.limit("resend-parent", user.id, 3, 3600);
    await auth.issueMail(user.id, "parent");
    res.json({ message: "L’e-mail a été renvoyé à ton parent." });
  });
  // Date de naissance d'un compte qui n'en a pas, à l'entrée de l'Espace
  // Commu (migration 038).
  router.post("/age", async (req, res) => {
    const user = await session.currentUser(req, res);
    if (!user) throw new HttpError(401, "Reconnectez-vous pour continuer.");
    res.json(await auth.declareAge(user.id, req.body));
  });
  // Moins de 15 ans, Espace Commu : renvoyer l'e-mail d'accord au parent.
  router.post("/resend-parent-commu", async (req, res) => {
    const user = await session.currentUser(req, res);
    if (!user) throw new HttpError(401, "Reconnectez-vous pour continuer.");
    if (user.commuAge !== "parent")
      return res.json({ message: "Rien à renvoyer." });
    await auth.limit("resend-parent", user.id, 3, 3600);
    await auth.issueMail(user.id, "parent");
    res.json({ message: "L’e-mail a été renvoyé à ton parent." });
  });
  // Lien de l'e-mail du parent : il donne son accord.
  router.post("/parent", async (req, res) => {
    await auth.limit("parent-ip", req.ip, 20, 900);
    await auth.consumeToken(req.body.token, "parent");
    res.json({
      message: "Merci ! Votre accord est enregistré.",
    });
  });
  router.post("/verify", async (req, res) => {
    await auth.limit("verify-ip", req.ip, 20, 900);
    await auth.consumeToken(req.body.token, "verify");
    res.json({ message: "Votre adresse e-mail est confirmée." });
  });
  router.post("/reset", async (req, res) => {
    await auth.limit("reset-ip", req.ip, 10, 900);
    if (req.body.password !== req.body.confirmPassword)
      throw new HttpError(400, "Les mots de passe ne correspondent pas.");
    await auth.consumeToken(req.body.token, "reset", req.body.password);
    session.clearSession(res);
    res.json({
      message: "Mot de passe modifié. Vous pouvez vous reconnecter.",
    });
  });
  return router;
}

module.exports = { authRoutes };
