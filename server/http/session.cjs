const { REMEMBER_SECONDS } = require("../auth-service.cjs");
const { HttpError, randomToken, mac, equal } = require("../security.cjs");

const csrfLifetime = 7200000;
const COMMU_AGE_ERRORS = {
  missing: "Indique ta date de naissance pour entrer dans l’Espace Commu.",
  too_young: "L’Espace Commu est ouvert à partir de 13 ans.",
  parent: "Un parent doit d’abord accepter que tu rejoignes l’Espace Commu.",
};

function createHttpSession(auth, config) {
  const secure = new URL(config.origin).protocol === "https:";
  const sessionName = secure ? "__Host-myvault_session" : "myvault_dev_session";
  const csrfName = secure ? "__Host-myvault_csrf" : "myvault_dev_csrf";
  const cookieOptions = { httpOnly: true, secure, sameSite: "lax", path: "/" };
  const rememberedCookie = {
    ...cookieOptions,
    maxAge: REMEMBER_SECONDS * 1000,
  };

  async function currentUser(req, res) {
    // Une seule lecture de la session par requête.
    if (req.sessionUser !== undefined) return req.sessionUser;
    const token = req.cookies[sessionName];
    const session = await auth.session(token);
    if (session?.rememberMe) res.cookie(sessionName, token, rememberedCookie);
    else if (!session && token) clearSession(res);
    req.sessionUser = session?.user || null;
    return req.sessionUser;
  }
  // Compte de moins de 15 ans sans l'accord d'un parent : seules les routes
  // de compte (/api/auth) répondent.
  async function requireParentConsent(req, res, next) {
    if (req.path.startsWith("/auth/")) return next();
    const user = await currentUser(req, res);
    if (user?.parentPending)
      return res.status(403).json({
        error: "Un parent doit d’abord accepter ton inscription.",
        parentPending: true,
      });
    next();
  }
  // Espace Commu fermé selon l'âge (migration 038) : date de naissance
  // jamais donnée (ancien compte), moins de 13 ans, ou 13-14 ans sans l'accord
  // d'un parent. La collection reste ouverte.
  async function requireCommuAge(req, res, next) {
    const user = await currentUser(req, res);
    const commuAge = user?.commuAge || "ok";
    if (commuAge !== "ok")
      return res.status(403).json({
        error: COMMU_AGE_ERRORS[commuAge] || COMMU_AGE_ERRORS.missing,
        commuAge,
      });
    next();
  }
  function readAuthCookies(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (secure && !req.secure)
      return res
        .status(400)
        .json({ error: "Une connexion HTTPS est requise." });
    req.cookies = {};
    for (const item of (req.headers.cookie || "").split(";")) {
      const at = item.indexOf("=");
      if (at < 0) continue;
      const name = item.slice(0, at).trim(),
        value = item.slice(at + 1).trim();
      if (name === sessionName || name === csrfName) {
        if (req.cookies[name] !== undefined)
          return res
            .status(400)
            .json({ error: "Cookies ambigus. Rechargez la page." });
        req.cookies[name] = value;
      }
    }
    next();
  }

  function validCsrf(value) {
    if (typeof value !== "string") return false;
    const parts = value.split(".");
    return (
      parts.length === 3 &&
      /^\d{13}$/.test(parts[0]) &&
      /^[\w-]{43}$/.test(parts[1]) &&
      Number(parts[0]) <= Date.now() &&
      Date.now() - Number(parts[0]) < csrfLifetime &&
      equal(parts[2], mac(config.secret, parts[0] + "." + parts[1]))
    );
  }
  function protectWrite(req, res, next) {
    if (req.method === "GET" || req.method === "HEAD") return next();
    if (
      req.get("origin") !== config.origin ||
      req.get("sec-fetch-site") === "cross-site"
    )
      return res.status(403).json({ error: "Origine de la requête refusée." });
    const token = req.cookies[csrfName];
    if (!validCsrf(token) || !equal(req.get("x-csrf-token"), token))
      return res
        .status(403)
        .json({ error: "La page a expiré. Rechargez-la puis réessayez." });
    if (!req.is("application/json"))
      return res.status(415).json({ error: "Requête JSON attendue." });
    next();
  }

  function csrfToken(req, res) {
    const token = req.cookies[csrfName];
    if (validCsrf(token)) return token;
    const value = Date.now() + "." + randomToken();
    const newToken = value + "." + mac(config.secret, value);
    res.cookie(csrfName, newToken, { ...cookieOptions, maxAge: csrfLifetime });
    return newToken;
  }
  const sessionToken = (req) => req.cookies[sessionName];
  function setSession(req, res, token) {
    res.cookie(
      sessionName,
      token,
      req.body.rememberMe === true ? rememberedCookie : cookieOptions,
    );
  }
  function clearSession(res) {
    res.clearCookie(sessionName, cookieOptions);
  }

  async function requireAccount(req, res, next) {
    req.user = await currentUser(req, res);
    if (!req.user) throw new HttpError(401, "Reconnectez-vous pour continuer.");
    next();
  }
  return {
    secure,
    readAuthCookies,
    protectWrite,
    currentUser,
    requireAccount,
    requireParentConsent,
    requireCommuAge,
    csrfToken,
    sessionToken,
    setSession,
    clearSession,
  };
}

module.exports = { createHttpSession };
