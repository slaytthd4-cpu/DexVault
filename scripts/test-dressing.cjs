const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const listeners = {};
const context = {
  window: { addEventListener: (key, fn) => (listeners[key] = fn) },
  document: { querySelectorAll: () => [], querySelector: () => null },
  Account: { user: { id: "a" } },
  Offline: { canWrite: () => true },
  AbortController,
  setTimeout: () => 0,
  clearTimeout: () => {},
};
const d = vm.runInNewContext(
  fs.readFileSync("dist/js/core/dressing.js", "utf8") + "\nDressing",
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
  d.pop = (_, __, done) => {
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
  d.tab = "frame";
  d.data = { ...result, bestStreak: 29, currentStreak: 4, level: 12, sets: 1 };
  const rainbow = d.items().find((it) => it.id === "arc-en-ciel");
  assert.equal(d.progress(rainbow)[0], 4);
  assert.equal(d.progress(rainbow)[1], 30);
  d.filter = "locked";
  assert.ok(d.matches(rainbow));
  d.filter = "owned";
  assert.ok(!d.matches(rainbow));
  d.tab = "cover";
  assert.equal(d.progress({ id: "evoli" })[1], 2);
  assert.equal(d.progress({ id: "johto", owned: true }), null);
  d.tab = "decor";
  assert.equal(d.progress({ id: "legende-cosmos", legend: true })[1], 20);
  assert.equal(d.decorImage("jardin", true), "img/entetes/jardin-nuit.webp");
  assert.equal(d.decorImage("jardin", false), "img/entetes/jardin.webp");
  let resolve;
  context.fetch = () => new Promise((r) => (resolve = r));
  const old = d.load();
  context.Account.user = { id: "b" };
  assert.equal(d.has("cover:johto"), false);
  resolve(reply(result));
  await assert.rejects(old, /Compte/);
  assert.equal(d.data, null);
  assert.equal(d.announced.size, 0);
  finish();
  assert.equal(d.pendingSeen.size, 0);
  console.log("Dressing : réseau, doublons et changement de compte OK");
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
