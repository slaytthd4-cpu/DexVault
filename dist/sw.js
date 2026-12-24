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
 *   même appli fermée, avec l'avatar du joueur ou la carte, et regroupées ;
 *   un appui ouvre la page indiquée (core/push.js).
 */
const VERSION = "myvault-10";
const APP = VERSION + "-app",
  ACCOUNT = "myvault-account",
  IMAGES = "myvault-images";
const IMAGE_HOSTS = [
  "assets.tcgdex.net",
  "tcgplayer-cdn.tcgplayer.com",
  "pokecardex-scans.b-cdn.net",
];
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
  const data = event.data;
  if (data === "clear-account")
    event.waitUntil(inTurn(() => caches.delete(ACCOUNT)));
  // L'appli a montré ces notifications : on les retire du téléphone.
  if (data?.type === "seen") event.waitUntil(inTurn(() => forget(data)));
  // Nombre exact de nouveautés, compté par l'appli (pastille de l'icône).
  if (data?.type === "badge")
    event.waitUntil(
      inTurn(async () => {
        const memory = await readMemory();
        memory.badge = Number(data.count) || 0;
        await writeMemory(memory);
      }),
    );
});

// ---------- Notifications ----------
// Ce qui n'a pas encore été vu, par « tag » (une conversation, une
// publication…) : { groups: { tag: { count, lines, names } }, badge }. Gardé
// avec les données du compte, donc effacé à la déconnexion.
const MEMORY = "/__notifications";
async function readMemory() {
  try {
    const saved = await (await caches.open(ACCOUNT)).match(MEMORY);
    const memory = saved && (await saved.json());
    if (memory?.groups) return memory;
  } catch {
    /* Illisible : on repart de zéro. */
  }
  return { groups: {}, badge: 0 };
}
async function writeMemory(memory) {
  try {
    await (
      await caches.open(ACCOUNT)
    ).put(MEMORY, new Response(JSON.stringify(memory)));
  } catch {
    /* Téléphone plein : la notification s'affiche quand même, sans groupe. */
  }
}
// Deux notifications arrivées ensemble sont traitées l'une après l'autre.
let turn = Promise.resolve();
function inTurn(task) {
  const result = turn.then(task);
  turn = result.catch(() => {});
  return result;
}
// seen : un tag précis, ou tout sauf les conversations (page Notifications).
async function forget({ tag = null }) {
  const memory = await readMemory();
  const seen = (t) => (tag ? t === tag : !/^(message|echange)-/.test(t));
  for (const t of Object.keys(memory.groups))
    if (seen(t)) delete memory.groups[t];
  await writeMemory(memory);
  for (const n of (await self.registration.getNotifications?.()) || [])
    if (seen(n.tag)) n.close();
}

// Titre et texte, une fois regroupés avec ce qui attend déjà :
// « Léa · 3 messages » et ses dernières lignes, « Jade et 2 autres joueurs ».
function grouped(data, group) {
  const title = String(data.title || "DexVault");
  const body = String(data.body || "");
  group.count++;
  if (data.lines) {
    group.lines = [...group.lines, body].slice(-4);
    return group.count > 1
      ? {
          title: `${title} · ${group.count} messages`,
          body: group.lines.join("\n"),
        }
      : { title, body };
  }
  if (data.many && data.from) {
    group.names = [...new Set([data.from, ...group.names])].slice(0, 50);
    const others = group.names.length - 1;
    if (others > 0)
      return {
        title: `${data.from} et ${others > 1 ? others + " autres joueurs" : "1 autre joueur"}`,
        body: data.many,
      };
  }
  return { title, body };
}

// Même couleur que le rond à initiale de l'appli (avatarTint, core/profile.js
// et --ds-avatar-… de verre.css).
const TINTS = [
  ["#ff9d4d", "#d51821"],
  ["#4fb8ff", "#1d4fd8"],
  ["#5bd98a", "#0f7a4a"],
  ["#ffcf47", "#d9560b"],
  ["#ff86cf", "#b0258f"],
  ["#b79cff", "#5a2cc0"],
  ["#63e6da", "#187fa8"],
  ["#f0bd7a", "#94511a"],
];
function avatarTint(name) {
  let hash = 2166136261;
  for (const ch of String(name || "")
    .trim()
    .toLowerCase())
    hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) % 8;
}
async function picture(src) {
  const url = new URL(src, self.location.origin);
  const own = url.origin === self.location.origin;
  if (!own && !IMAGE_HOSTS.includes(url.hostname)) throw Error("Image refusée");
  const response = await fetch(url.href, {
    mode: own ? "same-origin" : "cors",
    credentials: own ? "same-origin" : "omit",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Image absente");
  return createImageBitmap(await response.blob());
}
// Image à droite de la notification (Android, ordinateur ; l'iPhone montre
// toujours le logo) : la carte entière, ou l'avatar dans un rond.
async function drawIcon({ card, avatar, from }) {
  const size = 192;
  const canvas = new OffscreenCanvas(size, size);
  const g = canvas.getContext("2d");
  const image = await (card || avatar ? picture(card || avatar) : null)?.catch(
    () => null,
  );
  if (card && image) {
    const scale = size / Math.max(image.width, image.height);
    const w = image.width * scale,
      h = image.height * scale;
    g.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
  } else {
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    g.clip();
    if (image) {
      // Une carte (plus haute que large) : cadrée sur son illustration.
      const tall = image.height > image.width * 1.2;
      const side = Math.min(image.width, image.height) * (tall ? 0.8 : 1);
      const x = (image.width - side) / 2,
        y = tall ? image.height * 0.1 : (image.height - side) / 2;
      g.drawImage(image, x, y, side, side, 0, 0, size, size);
    } else {
      const [light, dark] = TINTS[avatarTint(from)];
      const fill = g.createLinearGradient(40, 0, size - 40, size);
      fill.addColorStop(0, light);
      fill.addColorStop(1, dark);
      g.fillStyle = fill;
      g.fillRect(0, 0, size, size);
      g.fillStyle = "#fff";
      g.font = "900 96px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(
        [...String(from).trim()][0]?.toUpperCase() || "?",
        size / 2,
        size / 2 + 6,
      );
    }
  }
  const bytes = new Uint8Array(
    await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer(),
  );
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return "data:image/png;base64," + btoa(text);
}

// Safari retire l'autorisation si une notification reçue n'est pas montrée.
const mustShow = () =>
  /AppleWebKit/.test(self.navigator.userAgent) &&
  !/Chrome|Chromium/.test(self.navigator.userAgent);

async function received(data) {
  const windows = await self.clients.matchAll({ type: "window" });
  const here = windows.filter((w) => w.visibilityState === "visible");
  // DexVault est à l'écran : ses pastilles se mettent à jour, sans sonner.
  for (const w of here) w.postMessage({ type: "news" });
  if (here.length && data.type !== "essai" && !mustShow()) return;

  const tag = String(data.tag || "myvault");
  const memory = await readMemory();
  const group = memory.groups[tag] || { count: 0, lines: [], names: [] };
  const { title, body } = grouped(data, group);
  if (data.type !== "essai") {
    memory.groups[tag] = group;
    // Une conversation compte une fois, comme les pastilles de l'appli.
    if (!data.lines || group.count === 1) memory.badge++;
    await writeMemory(memory);
    self.navigator.setAppBadge?.(memory.badge).catch(() => {});
  }
  const icon =
    data.from && !mustShow() ? await drawIcon(data).catch(() => null) : null;
  const url =
    typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";
  await self.registration.showNotification(title, {
    body,
    icon: icon || "/assets/dexvault-192.png",
    badge: "/assets/dexvault-monochrome-512.png",
    tag,
    renotify: true,
    lang: "fr",
    timestamp: Date.now(),
    actions: [
      ...(data.open ? [{ action: "open", title: String(data.open) }] : []),
      ...(data.read ? [{ action: "read", title: "Marquer comme lu" }] : []),
    ],
    data: { url, read: data.read || null },
  });
}

// Notification reçue (message chiffré par le serveur, déchiffré par le
// navigateur) : on l'affiche.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(inTurn(() => received(data || {})));
});

async function openApp(url) {
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const open = windows.find(
    (w) => new URL(w.url).origin === self.location.origin,
  );
  if (!open) return self.clients.openWindow(url);
  open.postMessage({ type: "open", url });
  return open.focus();
}
// « Marquer comme lu » : sans ouvrir DexVault.
async function markRead(id) {
  const session = await fetch("/api/auth/session", {
    credentials: "same-origin",
    cache: "no-store",
  });
  const { csrf } = await session.json();
  const response = await fetch("/api/messages/read", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: JSON.stringify({ id }),
  });
  if (!response.ok) throw Error("Pas marqué comme lu");
}

// Appui sur la notification : DexVault s'ouvre (ou revient au premier plan).
self.addEventListener("notificationclick", (event) => {
  const { notification, action } = event;
  notification.close();
  const { url = "/", read = null } = notification.data || {};
  const target = new URL(url, self.location.origin).href;
  event.waitUntil(
    (async () => {
      if (action !== "read" || !read) {
        // L'ouverture d'abord : le navigateur ne la permet que juste après
        // l'appui.
        await openApp(target);
        return inTurn(() => forget({ tag: notification.tag }));
      }
      try {
        await markRead(read);
      } catch {
        return openApp(target);
      }
      await inTurn(async () => {
        await forget({ tag: notification.tag });
        const memory = await readMemory();
        memory.badge = Math.max(0, memory.badge - 1);
        await writeMemory(memory);
        self.navigator.setAppBadge?.(memory.badge).catch(() => {});
      });
    })(),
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
