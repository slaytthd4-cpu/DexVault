// Notifications affichées par le service worker (dist/sw.js) : textes
// regroupés, pastille, boutons, appli déjà à l'écran, « Marquer comme lu ».
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { pushTrade } = require("../server/trades.cjs");
const { pushMessage } = require("../server/messages.cjs");

const CHROME = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140";
const IPHONE = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.5 Safari";

function phone(userAgent = CHROME) {
  const listeners = {};
  const saved = new Map();
  const state = { shown: [], windows: [], badge: null, opened: [], calls: [] };
  const cache = {
    match: async (key) => saved.get(key)?.clone(),
    put: async (key, response) => void saved.set(key, response),
    keys: async () => [],
  };
  const self = {
    location: { origin: "https://dexvault.test" },
    navigator: {
      userAgent,
      setAppBadge: async (n) => void (state.badge = n),
    },
    addEventListener: (type, run) => (listeners[type] = run),
    skipWaiting() {},
    registration: {
      showNotification: async (title, options) => {
        state.shown = state.shown.filter((n) => n.tag !== options.tag);
        const n = { title, ...options };
        n.close = () => (state.shown = state.shown.filter((x) => x !== n));
        state.shown.push(n);
      },
      getNotifications: async () => [...state.shown],
    },
    clients: {
      matchAll: async () => state.windows,
      openWindow: async (url) => void state.opened.push(url),
    },
  };
  const context = {
    self,
    URL,
    Response,
    Headers,
    AbortSignal,
    console,
    caches: {
      open: async () => cache,
      delete: async () => saved.clear(),
      keys: async () => [],
    },
    fetch: async (url, options = {}) => {
      state.calls.push([url, options.body]);
      if (state.offline) throw Error("hors ligne");
      return Response.json({ csrf: "jeton" });
    },
  };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(require.resolve("../dist/sw.js"), "utf8"),
    context,
  );
  const fire = async (type, event) => {
    let wait;
    listeners[type]({ ...event, waitUntil: (p) => (wait = p) });
    await wait;
  };
  return {
    state,
    context,
    push: (data) => fire("push", { data: { json: () => data } }),
    say: (data) => fire("message", { data }),
    click: (n, action = "") =>
      fire("notificationclick", { notification: n, action }),
  };
}

(async () => {
  const lea = { displayName: "Léa" };
  const says = (text) => pushMessage(lea, { conversation: "c1", text });

  // Messages d'une même conversation : empilés, une seule pastille.
  const p = phone();
  await p.push(says("Salut !"));
  assert.equal(p.state.shown[0].title, "Léa");
  assert.equal(p.state.shown[0].body, "Salut !");
  // Deux en même temps : aucun n'est perdu.
  await Promise.all([p.push(says("Je cherche")), p.push(says("Tu l’as ?"))]);
  assert.equal(p.state.shown.length, 1);
  assert.equal(p.state.shown[0].title, "Léa · 3 messages");
  assert.equal(p.state.shown[0].body, "Salut !\nJe cherche\nTu l’as ?");
  assert.deepEqual(
    Array.from(p.state.shown[0].actions, (a) => a.title),
    ["Ouvrir", "Marquer comme lu"],
  );
  assert.equal(p.state.badge, 1);
  // Sans dessin possible : le logo.
  assert.equal(p.state.shown[0].icon, "/assets/dexvault-192.png");

  // Abonnés : « Jade et 2 autres joueurs », sans compter deux fois le même.
  const follow = (from) => ({
    type: "abonnes",
    from,
    title: "Nouvel abonné",
    body: from + " s’est abonné à toi.",
    many: "se sont abonnés à toi.",
    tag: "abonnes",
    url: "/?vue=notifications",
  });
  const last = () => p.state.shown.at(-1);
  await p.push(follow("Tom"));
  await p.push(follow("Tom"));
  assert.equal(last().title, "Nouvel abonné");
  await p.push(follow("Max"));
  assert.equal(last().title, "Max et 1 autre joueur");
  await p.push(follow("Jade"));
  assert.equal(last().title, "Jade et 2 autres joueurs");
  assert.equal(last().body, "se sont abonnés à toi.");

  // Ouvrir la page Notifications retire tout, sauf les conversations.
  await p.say({ type: "seen" });
  assert.deepEqual(
    p.state.shown.map((n) => n.tag),
    ["message-c1"],
  );
  await p.push(follow("Kev"));
  assert.equal(last().title, "Nouvel abonné", "Le compte est reparti de zéro");
  await p.say({ type: "seen", tag: "message-c1" });
  await p.push(says("Re"));
  assert.equal(last().title, "Léa");

  // « Marquer comme lu » : sans ouvrir l'appli ; hors ligne, elle s'ouvre.
  await p.say({ type: "badge", count: 4 });
  await p.click(last(), "read");
  assert.deepEqual(p.state.calls.at(-1), [
    "/api/messages/read",
    JSON.stringify({ id: "c1" }),
  ]);
  assert.equal(p.state.badge, 3);
  assert.equal(p.state.opened.length, 0);
  await p.push(says("Encore"));
  p.state.offline = true;
  await p.click(last(), "read");
  assert.equal(
    p.state.opened[0],
    "https://dexvault.test/?vue=messages&conversation=c1",
  );
  p.state.offline = false;

  // DexVault à l'écran : pas de notification, sauf l'essai et sur iPhone.
  const news = [];
  const screen = {
    visibilityState: "visible",
    postMessage: (m) => news.push(m.type),
  };
  const count = p.state.shown.length;
  p.state.windows = [screen];
  await p.push(says("Tu me vois ?"));
  assert.equal(p.state.shown.length, count);
  assert.deepEqual(news, ["news"]);
  await p.push({ type: "essai", title: "DexVault", body: "Ok", tag: "essai" });
  assert.equal(last().tag, "essai");
  const iphone = phone(IPHONE);
  iphone.state.windows = [screen];
  await iphone.push(says("Coucou"));
  assert.equal(iphone.state.shown.length, 1);

  // Déconnexion : plus rien de gardé sur l'appareil.
  await p.say("clear-account");
  p.state.windows = [];
  await p.push(says("Un"));
  assert.equal(last().title, "Léa");

  // Même couleur de rond que dans l'appli.
  const app = { window: {} };
  const source = fs.readFileSync(
    require.resolve("../dist/js/core/profile.js"),
    "utf8",
  );
  vm.createContext(app);
  vm.runInContext(source.match(/function avatarTint[\s\S]*?\n}/)[0], app);
  for (const name of ["Léa", "Tom", "Jade", " max ", "", "Élise 🎴"])
    assert.equal(p.context.avatarTint(name), app.avatarTint(name), name);
  const css = fs.readFileSync("dist/css/verre.css", "utf8");
  vm.runInContext("TINTS", p.context).forEach(([light, dark], i) =>
    assert(
      css.includes(
        `--ds-avatar-${i}: linear-gradient(145deg, ${light}, ${dark});`,
      ),
      "Couleur " + i,
    ),
  );

  // Échanges : la carte offerte, puis la réponse.
  const trade = (action) =>
    pushTrade(lea, {
      conversation: "c1",
      trade: { action, give: ["sv04.5-029"], want: ["sv03.5-025"] },
    });
  assert.equal(trade("propose").title, "Léa te propose un échange");
  assert.match(trade("propose").body, /^Son .+ contre ton .+$/);
  assert.match(
    trade("propose").card,
    /^https:\/\/assets\.tcgdex\.net\/.+webp$/,
  );
  assert.equal(trade("accept").title, "Léa a accepté l’échange");
  assert.equal(trade("accept").card, undefined);
  console.log("PASS: notifications affichées sur le téléphone.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
