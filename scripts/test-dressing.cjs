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
  let finish,
    count = 0;
  d.pop = (_, __, done) => {
    count++;
    finish = done;
  };
  context.fetch = async () => reply(result);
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
