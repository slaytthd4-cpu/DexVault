const express = require("express");
const path = require("node:path");
const { AuthService } = require("./auth-service.cjs");
const { HttpError } = require("./security.cjs");
const { createHttpSession } = require("./http/session.cjs");
const { authRoutes } = require("./http/auth-routes.cjs");
const { collectionRoutes } = require("./http/collection-routes.cjs");
const { catalogueRoute } = require("./http/catalogue.cjs");
const { priceRoutes, createPriceService } = require("./http/prices.cjs");
const { createValueHistory } = require("./value-history.cjs");
const { profileRoutes } = require("./http/profile-routes.cjs");
const { friendsRoutes } = require("./http/friends-routes.cjs");
const { communityRoutes } = require("./http/community-routes.cjs");
const { messagesRoutes } = require("./http/messages-routes.cjs");
const { moderationRoutes } = require("./http/moderation-routes.cjs");
const { playersRoutes } = require("./http/players-routes.cjs");
const { boostersRoutes } = require("./http/boosters-routes.cjs");
const { levelsRoutes } = require("./http/levels-routes.cjs");
const { rewardsRoutes } = require("./http/rewards-routes.cjs");
const { boutiqueRoutes } = require("./http/boutique-routes.cjs");
const players = require("./players.cjs");
const { publicProfilePage } = require("./public-profile.cjs");
const moderation = require("./moderation.cjs");
const { uuid: postIdIsValid } = require("./posts.cjs");
const { createPushService, pushRoutes } = require("./http/push-routes.cjs");
const { createDevAccess } = require("./dev-access.cjs");
const { staticCompression } = require("./http/compression.cjs");
const { assetLinks } = require("./android.cjs");

// Règle de sécurité du navigateur (Content-Security-Policy) : DexVault ne
// charge que ses propres fichiers, les images des cartes (TCGdex, TCGplayer,
// Pokécardex) et les détails de cartes TCGdex. Le reste est bloqué, ce qui
// empêche du code étranger de s'exécuter sur le site.
// - 'wasm-unsafe-eval' et worker-src blob: : lecture du numéro par le scanner
//   (Tesseract, fichiers servis par DexVault).
// - style-src 'unsafe-inline' : les styles écrits dans les pages (pas de code).
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob: https://assets.tcgdex.net https://tcgplayer-cdn.tcgplayer.com https://pokecardex-scans.b-cdn.net",
  "connect-src 'self' https://api.tcgdex.net https://assets.tcgdex.net https://tcgplayer-cdn.tcgplayer.com https://pokecardex-scans.b-cdn.net",
  "media-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// « www. » + le nom de l'adresse publique, sauf si elle commence déjà par www,
// ou n'est pas un vrai nom de domaine (aperçu local, adresse IP).
function wwwHostOf(origin) {
  let host;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (
    host.startsWith("www.") ||
    !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host)
  )
    return null;
  return "www." + host;
}

// Site d'essai (beta.dexvault.fr, docs/BETA.md) : jamais dans les moteurs de
// recherche, pour ne pas faire concurrence au vrai site ni montrer de faux
// joueurs dans Google.
function isTestSite(origin) {
  try {
    return new URL(origin).hostname.toLowerCase().startsWith("beta.");
  } catch {
    return false;
  }
}

function createApp(db, config) {
  const app = express();
  const auth = new AuthService(db, config);
  const session = createHttpSession(auth, config);
  const priceService = config.priceService || createPriceService();
  const history = createValueHistory(db, priceService, {
    now: config.now || (() => new Date()),
  });
  // Nouveautés en cours (Espace Commu, messagerie, profils) : réservées à
  // config.devTesters (server/dev-access.cjs). Sans liste, ouvertes à tous.
  const devAccess = createDevAccess(db, config.devTesters ?? null);

  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy || false);
  // Une seule adresse pour Google et les autres moteurs : « www.dexvault.fr »
  // renvoie définitivement vers « dexvault.fr » (même page, même paramètres).
  // 301 pour les pages ; 308 pour un envoi de formulaire, qui reste un envoi.
  const wwwHost = wwwHostOf(config.origin);
  if (wwwHost)
    app.use((req, res, next) => {
      if (req.hostname?.toLowerCase() !== wwwHost) return next();
      const status = req.method === "GET" || req.method === "HEAD" ? 301 : 308;
      res.redirect(status, new URL(config.origin).origin + req.originalUrl);
    });
  const testSite = isTestSite(config.origin);
  if (testSite)
    app.get("/robots.txt", (req, res) => {
      res.set("X-Robots-Tag", "noindex, nofollow");
      res.type("text/plain").send("User-agent: *\nDisallow: /\n");
    });
  app.use((req, res, next) => {
    if (testSite) res.set("X-Robots-Tag", "noindex, nofollow");
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    });
    if (session.secure)
      res.set("Strict-Transport-Security", "max-age=31536000");
    next();
  });

  app.use("/api", session.readAuthCookies);
  app.use("/api/auth", express.json({ limit: "8kb", strict: true }));
  app.use("/api", session.protectWrite);
  app.use("/api", session.requireParentConsent);
  app.use("/api/collection", collectionRoutes(db, session, history));
  app.use("/api/prices", priceRoutes(session, priceService, history));
  app.use("/api/profile", profileRoutes(db, auth, session));
  app.use("/api/boosters", boostersRoutes(db, auth, session));
  app.use("/api/niveaux", levelsRoutes(db, auth, session, priceService));
  app.use("/api/recompenses", rewardsRoutes(db, auth, session, priceService));
  app.use("/api/boutique", boutiqueRoutes(db, auth, session));
  const push = createPushService(db, config.push);
  app.use("/api/push", pushRoutes(db, auth, session, push));
  // La collection d'un abonné fait partie de l'Espace Commu (âge, migration
  // 038) ; sa propre liste d'abonnés et ses blocages restent ouverts.
  app.get("/api/friends/:id/collection", session.requireCommuAge);
  app.use("/api/friends", friendsRoutes(db, auth, session));
  // Un signalement (message ou nouveauté du fil) prévient le propriétaire
  // par e-mail (SIGNALEMENTS_EMAIL).
  const reportMail =
    config.mailer && config.reportEmail
      ? (alert) =>
          config.mailer({
            to: config.reportEmail,
            purpose: "report",
            report: alert,
            url: config.origin,
          })
      : null;
  app.use(
    "/api/community",
    devAccess.guard(session, "La Communauté est en développement."),
    session.requireCommuAge,
    communityRoutes(db, auth, session, push, {
      report: reportMail,
      testers: config.devTesters ?? null,
    }),
  );
  // Messagerie : le destinataire doit lui aussi y avoir accès.
  app.use(
    "/api/messages",
    devAccess.guard(session, "La messagerie est en développement."),
    session.requireCommuAge,
    messagesRoutes(db, auth, session, push, {
      allowed: (id) => devAccess.allowed(id),
      report: reportMail,
      testers: config.devTesters ?? null,
    }),
  );
  // Modération : réservée aux modérateurs (vérifié dans la base).
  app.use("/api/moderation", moderationRoutes(db, auth, session));
  // Photo de profil importée (migration 034) : lue par les comptes connectés,
  // ou par tout le monde si le profil est « Tout le monde » (page /@pseudo).
  // Le jeton change à chaque nouvelle photo : l'image peut rester en cache.
  app.get("/api/avatars/:token", async (req, res) => {
    const user = await session.currentUser(req, res);
    await auth.limit("avatars", user?.id || req.ip, 3000, 3600);
    const bytes = await players.avatarPhoto(db, user?.id, req.params.token);
    if (!bytes) return res.status(404).json({ error: "Photo introuvable." });
    const data = Buffer.from(bytes);
    res.type("image/jpeg").set({
      "Cache-Control": "private, max-age=604800, immutable",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Length": String(data.length),
    });
    res.end(data);
  });
  // Profils publics et abonnements (docs/COMMUNAUTE.md).
  app.use(
    "/api/players",
    devAccess.guard(session, "Les profils sont en développement."),
    // Son propre profil (Mon compte) reste ouvert ; ceux des autres et les
    // abonnements demandent l'âge de l'Espace Commu (migration 038).
    (req, res, next) =>
      (
        req.method === "GET"
          ? /^\/me(\/[^/]+)?\/?$/.test(req.path)
          : ["/settings", "/avatar", "/block", "/unfollow"].includes(req.path)
      )
        ? next()
        : session.requireCommuAge(req, res, next),
    playersRoutes(db, auth, session, push),
  );
  app.use(
    "/api/auth",
    authRoutes(auth, session, config, devAccess, (id) =>
      moderation.isModerator(db, id),
    ),
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "Ressource inconnue." }),
  );
  app.get(["/", "/index.html"], session.readAuthCookies, async (req, res) => {
    const user = await session.currentUser(req, res);
    if (!user) {
      // Lien d'invitation d'un ami : le pseudo suit la personne jusqu'à la
      // connexion (pseudo valide seulement).
      const ami = typeof req.query.ami === "string" ? req.query.ami : "";
      if (/^@?[A-Za-z0-9_]{3,20}$/.test(ami))
        return res.redirect(
          "/connexion?ami=" +
            encodeURIComponent(ami.replace(/^@/, "").toLowerCase()),
        );
      if (req.query.vue === "communaute" && postIdIsValid(req.query.post))
        return res.redirect("/connexion?post=" + req.query.post);
      // Lien vers un écran de l'appli (notification, « ?vue=compte »…) :
      // la connexion, comme avant.
      if (Object.keys(req.query).length) return res.redirect("/connexion");
      // Visiteur sans compte : page de présentation publique. Le service
      // worker ne la garde pas comme page de l'appli (en-tête ci-dessous).
      res.set("X-DexVault-Public", "1");
      return res.sendFile("presentation.html", {
        root: path.join(__dirname, "../dist"),
      });
    }
    res.sendFile("collection.html", { root: __dirname });
  });
  // Profil « Tout le monde » : dexvault.fr/@pseudo, sans compte. Pendant le
  // développement, seulement pour les comptes de test (server/dev-access.cjs).
  app.get(
    /^\/@([A-Za-z0-9_]{3,20})$/,
    session.readAuthCookies,
    async (req, res) => {
      const user = await session.currentUser(req, res);
      const player = await players.publicPlayer(db, req.params[0], user?.id);
      if (!player || !(await devAccess.allowed(player.id)))
        return res.redirect(302, "/");
      res.set({
        "Cache-Control": "private, no-store",
        "X-DexVault-Public": "1",
      });
      res.type("html").send(publicProfilePage(player, config.origin));
    },
  );
  // Lien de confiance avec l'appli Android (server/android.cjs). Le dossier
  // .well-known est caché : express.static le refuse, d'où cette route.
  const androidLinks = assetLinks(config.android);
  app.get("/.well-known/assetlinks.json", (req, res) => {
    if (!androidLinks)
      return res.status(404).json({ error: "Ressource inconnue." });
    res.set("Cache-Control", "public, max-age=3600");
    res.json(androidLinks);
  });
  // Pages publiques exigées par Google Play (docs/APPLI-ANDROID.md) :
  // politique de confidentialité et explication de la suppression du compte.
  for (const page of ["confidentialite", "supprimer-compte"])
    app.get("/" + page, (req, res) => {
      res.sendFile(page + ".html", { root: path.join(__dirname, "../dist") });
    });
  app.get(["/connexion", "/inscription"], (req, res) => {
    res.sendFile("index.html", { root: path.join(__dirname, "../dist") });
  });
  for (const name of [
    "catalog.json",
    "illustrators.json",
    "card-hashes.json",
    "scelle.json",
  ])
    app.get(
      "/data/" + name,
      catalogueRoute(path.join(__dirname, "../dist/data", name)),
    );
  // Mise en mémoire : un fichier avec son numéro de version (« ?v=12 ») ne
  // change jamais, le téléphone le garde un an ; les autres sont revérifiés à
  // chaque fois (réponse « inchangé » très légère).
  app.use((req, res, next) => {
    res.set(
      "Cache-Control",
      typeof req.query.v === "string" && /^\d+$/.test(req.query.v)
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    );
    next();
  });
  // Fichiers texte compressés (Brotli ou gzip) avant l'envoi.
  app.use(staticCompression(path.join(__dirname, "../dist")));
  app.use(
    express.static(path.join(__dirname, "../dist"), {
      dotfiles: "deny",
      cacheControl: false,
      index: "index.html",
    }),
  );
  // Adresse inconnue : une page DexVault avec un bouton vers l'accueil,
  // plutôt que le « Cannot GET » du serveur. Un fichier manquant (image,
  // script) garde une réponse courte.
  app.use((req, res) => {
    res.status(404).set({
      "Cache-Control": "no-store",
      "X-DexVault-Public": "1",
      "X-Robots-Tag": "noindex",
    });
    if (!["GET", "HEAD"].includes(req.method) || path.extname(req.path))
      return res.type("txt").send("Introuvable.");
    res.sendFile("introuvable.html", { root: path.join(__dirname, "../dist") });
  });
  app.use(async (err, req, res, next) => {
    // Refus de la base pour un compte suspendu (migration 016) : un message
    // clair plutôt qu'une panne.
    if (
      (err?.code === "42501" || err?.rls) &&
      req.user?.id &&
      (await moderation.isSuspended(db, req.user.id).catch(() => false))
    )
      err = new HttpError(403, moderation.SUSPENDED_MESSAGE);
    const status = err.status || 500;
    // Ne pas journaliser les corps, cookies, adresses ou secrets de connexion.
    if (status >= 500) config.onError?.(err.code || "internal_error");
    if (status === 429 || status === 503)
      res.set("Retry-After", status === 429 ? "900" : "5");
    res.status(status).json({
      error:
        err instanceof HttpError
          ? err.message
          : status === 413
            ? "La requête est trop volumineuse."
            : status === 400
              ? "Requête invalide."
              : "Le service est momentanément indisponible.",
    });
  });
  return { app, auth, history, push, devAccess };
}
module.exports = { createApp, CONTENT_SECURITY_POLICY };
