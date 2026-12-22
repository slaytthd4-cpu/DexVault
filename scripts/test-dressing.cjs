const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const listeners = {};
const context = {
  window: { addEventListener: (key, fn) => (listeners[key] = fn) },
  document: {
    baseURI: "https://example.test/",
    documentElement: {
      dataset: {},
      style: { setProperty() {}, removeProperty() {} },
    },
    querySelectorAll: () => [],
    querySelector: () => null,
  },
  URL,
  Theme: { night: () => false },
  Players: { mine: {} },
  PLAYER_BANNERS: ["jardin"],
  PREMIER_LANCEMENT_DECORS: { jardin: "Jardin" },
  coverPatterns: { johto: "Johto", kanto: "Kanto" },
  Account: { user: { id: "a" } },
  Offline: { canWrite: () => true },
  // Prix lus sur le serveur par la Boutique (core/boutique.js).
  Boutique: { data: { items: [{ item: "frame:arc-en-ciel", price: 800 }] } },
  AbortController,
  setTimeout: () => 0,
  clearTimeout: () => {},
};
const d = vm.runInNewContext(
  fs.readFileSync("dist/js/core/boosters.js", "utf8") +
    "\n" +
    fs.readFileSync("dist/js/core/dressing.js", "utf8") +
    "\nDressing",
  context,
);
const result = {
  fresh: ["cover:johto", "cover:johto"],
  unlocked: ["cover:johto"],
};
const reply = (data) => ({ ok: true, json: async () => data });
(async () => {
  const express = require("express");
  const { rewardsRoutes } = require("../server/http/rewards-routes.cjs");
  const app = express();
  app.use(
    rewardsRoutes(null, null, {
      requireAccount(req, res, next) {
        req.user = { id: "b" };
        next();
      },
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await require("node:events").once(server, "listening");
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/vu",
      { method: "POST", headers: { "X-DexVault-Account": "a" } },
    );
    assert.equal(response.status, 409);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  } finally {
    server.close();
  }
  let finish,
    count = 0;
  d.pop = (_, done) => {
    count++;
    finish = done;
  };
  context.fetch = async (_, options) => {
    assert.equal(options.headers["X-DexVault-Account"], "a");
    return reply(result);
  };
  await Promise.all([d.load(), d.load()]);
  assert.equal(count, 1);
  context.fetch = async () => {
    throw Error("hors ligne");
  };
  finish();
  await d.flushingSeen;
  assert.equal(d.pendingSeen.size, 1);
  context.fetch = async (url) =>
    reply(url.endsWith("/vu") ? { ok: true } : result);
  listeners.online();
  await d.flushingSeen;
  await d.load();
  assert.equal(d.pendingSeen.size, 0);
  assert.equal(count, 1);
  // Plusieurs titres et couvertures gagnés d'un coup : une seule annonce,
  // le cadre garde sa fête à lui.
  const [first, second] = Object.keys(
    vm.runInNewContext("DRESSING_TITLES", context),
  );
  let shown = [],
    parties = 0;
  d.pop = (rewards, done) => shown.push(rewards) && done();
  d.party = (_, __, done) => ++parties && done();
  d.queue = [
    "title:" + first,
    "frame:arc-en-ciel",
    "cover:kanto",
    "title:" + second,
  ];
  d.next();
  assert.equal(shown.length, 1);
  assert.equal(shown[0].length, 3);
  assert.deepEqual(d.queue, ["frame:arc-en-ciel"]);
  d.next();
  assert.equal(parties, 1);
  assert.equal(d.queue.length, 0);
  assert.equal(d.popText(shown[0]).title, "3 nouvelles récompenses !");
  assert.equal(d.popText(shown[0]).kind, "title");
  assert.match(d.popText(shown[0]).detail, / et 1 autre$/);
  assert.equal(d.popText(["title:" + first]).title, "Nouveau titre !");
  assert.equal(
    d.popText(["cover:johto", "cover:kanto"]).title,
    "2 nouvelles couvertures !",
  );
  assert.equal(
    d.popText(["cover:johto", "cover:kanto"]).detail,
    "Johto et Kanto",
  );
  d.pendingSeen.clear();
  d.tab = "frame";
  d.data = { ...result, bestStreak: 29, currentStreak: 4, level: 12, sets: 1 };
  const rainbow = d.items().find((it) => it.id === "arc-en-ciel");
  // Les cadres s'achètent : un prix, plus de série à atteindre.
  assert.equal(d.progress(rainbow), null);
  assert.equal(rainbow.lock, "800");
  assert.equal(d.items().find((it) => it.id === "prisme").lock, "Boutique");
  // Une seule liste : ce qu'on a d'abord, puis ce qui reste à débloquer.
  const frames = d.items();
  assert.equal(frames.length, 15);
  assert.ok(
    frames.findIndex((it) => !it.owned) >=
      frames.filter((it) => it.owned).length,
  );
  d.tab = "cover";
  assert.equal(d.progress({ id: "evoli" }), null);
  assert.equal(d.progress({ id: "johto", owned: true }), null);
  d.tab = "theme";
  assert.equal(d.progress({ id: "legende-cosmos", legend: true })[1], 20);
  assert.equal(d.decorImage("jardin", true), "img/entetes/jardin-nuit.webp");
  assert.equal(d.decorImage("jardin", false), "img/entetes/jardin.webp");
  const themes = vm.runInNewContext("Boosters", context);
  themes.data = { themes: ["spectre"], closed: [] };
  const items = d.items();
  assert.ok(items.find((it) => it.id === "spectre").owned);
  assert.ok(!items.find((it) => it.id === "jungle").owned);
  assert.equal(items.filter((it) => it.legend).length, 5);
  themes.accept("spectre");
  const root = context.document.documentElement.dataset;
  themes.visit("legende-hooh");
  assert.equal(root.customTheme, "legende-hooh");
  assert.equal(themes.current(), "spectre");
  themes.visit(null);
  assert.equal(root.decorTheme, "spectre");
  assert.equal(root.customTheme, undefined);
  context.fetch = async () => {
    throw Error("hors ligne");
  };
  await assert.rejects(themes.use("jardin"), /hors ligne/);
  assert.equal(themes.current(), "spectre");
  context.fetch = async () => reply({ theme: "jardin" });
  await themes.refreshTheme();
  assert.equal(themes.current(), "jardin");
  let resolve;
  context.fetch = () => new Promise((r) => (resolve = r));
  const old = d.load();
  context.Account.user = { id: "b" };
  assert.equal(d.has("cover:johto"), false);
  resolve(reply(result));
  await assert.rejects(old, /Compte/);
  assert.equal(d.data, null);
  assert.equal(themes.current(), "dexvault");
  assert.equal(d.announced.size, 0);
  finish();
  assert.equal(d.pendingSeen.size, 0);
  console.log("Dressing : réseau, doublons et changement de compte OK");
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
