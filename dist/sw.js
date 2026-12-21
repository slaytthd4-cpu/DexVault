/**
 * Service worker de DexVault : ouverture rapide et consultation hors ligne.
 *
 * - Fichiers avec numéro de version (« ?v=12 ») : gardés et servis directement.
 * - Page de l'appli, catalogue, empreintes du scanner, autres fichiers du site :
 *   réseau d'abord, copie gardée pour l'utiliser sans réseau.
 * - Ma collection, ma session, mon profil, mes cotes et mon historique (GET /api/…) : réseau
 *   d'abord ; sans réseau, la dernière copie (en-tête « X-MyVault-Offline »).
 *   Effacées à la déconnexion (message « clear-account » de l'appli).
 * - Images des cartes déjà vues : gardées (les 800 dernières).
 * - Les modifications (POST) passent toujours par le réseau.
 * - Lectures audio ou vidéo par morceaux (en-tête Range) : toujours le réseau.
 * - Notifications (messages, abonnés, réponses, @mentions, avis) : affichées
 *   même appli fermée ; un appui ouvre la page indiquée (core/push.js).
 */
const VERSION = "myvault-8";
const APP = VERSION + "-app",
  ACCOUNT = "myvault-account",
  IMAGES = "myvault-images";
const IMAGE_HOSTS = ["assets.tcgdex.net", "pokecardex-scans.b-cdn.net"];
const IMAGE_LIMIT = 800;
const ACCOUNT_API =
  /^\/api\/(auth\/session|collection(\/history)?|prices(\/all)?|profile|friends)$/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP)
      .then((cache) =>
        cache
          .addAll(["/manifest.webmanifest", "/assets/dexvault-64.png"])
          .catch(() => {}),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                k.startsWith("myvault-") && k.endsWith("-app") && k !== APP,
            )
            .map((k) => caches.delete(k)),
        ),
      )
      // Ouverture plus rapide : le téléphone demande la page au serveur en
      // même temps qu'il réveille ce service worker (« navigation preload »).
      .then(() => self.registration.navigationPreload?.enable())
      .catch(() => {})
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "clear-account") event.waitUntil(caches.delete(ACCOUNT));
});

// Notification reçue (message chiffré par le serveur, déchiffré par le
// navigateur) : on l'affiche.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const url =
    typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";
  event.waitUntil(
    self.registration.showNotification(String(data.title || "DexVault"), {
      body: String(data.body || ""),
      icon: "/assets/dexvault-180.png",
      badge: "/assets/dexvault-monochrome-512.png",
      tag: String(data.tag || "myvault"),
      renotify: true,
      data: { url },
    }),
  );
});

// Appui sur la notification : DexVault s'ouvre (ou revient au premier plan).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin)
    .href;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        const open = windows.find(
          (w) => new URL(w.url).origin === self.location.origin,
        );
        if (open) {
          open.postMessage({ type: "open", url });
          return open.focus();
        }
        return self.clients.openWindow(url);
      }),
  );
});

// Réseau d'abord ; en cas d'échec, la copie gardée (marquée hors ligne).
async function networkFirst(request, cacheName, key = request, early = null) {
  const cache = await caches.open(cacheName);
  try {
    // Page déjà demandée pendant le réveil du service worker : on la reprend.
    const response = (await early?.catch(() => null)) || (await fetch(request));
    // La page de présentation (visiteur sans compte, en-tête
    // X-DexVault-Public) n'est jamais gardée à la place de l'appli.
    if (
      response.ok &&
      !response.redirected &&
      !response.headers.has("X-DexVault-Public")
    )
      cache.put(key, response.clone());
    return response;
  } catch (error) {
    const saved = await cache.match(key, { ignoreVary: true });
    if (!saved) throw error;
    const headers = new Headers(saved.headers);
    headers.set("X-MyVault-Offline", "1");
    return new Response(saved.body, {
      status: saved.status,
      statusText: saved.statusText,
      headers,
    });
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    // Les anciennes versions du même fichier ne servent plus.
    const path = new URL(request.url).pathname;
    for (const old of await cache.keys()) {
      const u = new URL(old.url);
      if (u.pathname === path && old.url !== request.url)
        await cache.delete(old);
    }
  }
  return response;
}

// Images des cartes : lues en CORS pour pouvoir les garder (sinon, réseau seul).
// Un site qui refuse la lecture CORS est retenu : ses images passent ensuite
// directement par le réseau, sans être téléchargées deux fois.
const corsRefused = new Set();
let imageWrites = 0;
async function trimImages(cache) {
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - IMAGE_LIMIT)))
    await cache.delete(old);
}
async function cardImage(request) {
  const cache = await caches.open(IMAGES);
  const saved = await cache.match(request.url);
  if (saved) return saved;
  const host = new URL(request.url).hostname;
  if (corsRefused.has(host)) return fetch(request);
  let response;
  try {
    response = await fetch(request.url, { mode: "cors", credentials: "omit" });
  } catch {
    corsRefused.add(host);
    return fetch(request);
  }
  if (response.ok) {
    // Rangement en arrière-plan : l'image s'affiche sans attendre.
    const copy = response.clone();
    cache
      .put(request.url, copy)
      .then(() => (++imageWrites % 40 === 0 ? trimImages(cache) : null))
      .catch(() => {});
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (IMAGE_HOSTS.includes(url.hostname) && request.destination === "image")
    return event.respondWith(cardImage(request));
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/api/")) {
    if (ACCOUNT_API.test(url.pathname))
      event.respondWith(networkFirst(request, ACCOUNT));
    return;
  }

  // Pages : l'appli (« / ») et la connexion.
  if (request.mode === "navigate") {
    const key =
      url.pathname === "/" || url.pathname === "/index.html"
        ? "/"
        : url.pathname;
    return event.respondWith(
      networkFirst(request, APP, key, event.preloadResponse),
    );
  }
  if (url.pathname === "/sw.js") return;
  // Lecture audio ou vidéo par morceaux (en-tête Range, Safari sur iPhone) :
  // un morceau ne peut pas être mis en cache, on laisse passer par le réseau.
  if (request.headers.has("range")) return;
  if (/^\d+$/.test(url.searchParams.get("v") || ""))
    return event.respondWith(cacheFirst(request, APP));
  event.respondWith(networkFirst(request, APP));
});
