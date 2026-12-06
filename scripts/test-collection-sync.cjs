// Échecs de sauvegarde : on simule le réseau et le stockage, sans compte réel.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");

const source = fs.readFileSync("dist/js/core/collection-sync.js", "utf8");
const empty = () => ({ cards: [], binders: [], wishes: [], lists: [] });
function scenario() {
  const saved = new Map();
  const messages = [];
  const controls = { inert: false, classList: { remove() {} } };
  const ctx = vm.createContext({
    structuredClone,
    crypto: { randomUUID },
    state: empty(),
    ready: true,
    binderMove: null,
    document: { hidden: false },
    navigator: { onLine: true },
    Account: { user: { id: "alice" } },
    Offline: { fromCache: false },
    $: (selector) =>
      selector === "dialog[open], .is-dragging" ? null : controls,
    closeModal() {},
    render() {},
    isBulkSelection: () => false,
    toast: (...args) => messages.push(args),
  });
  vm.runInContext(source, ctx);
  const { sync, store } = vm.runInContext(
    "({ sync: CollectionSync, store: PendingCollection })",
    ctx,
  );
  store.get = async (id) => structuredClone(saved.get(id) || null);
  store.add = async (record) => {
    if (saved.has(record.accountId)) throw Error("déjà en attente");
    saved.set(record.accountId, structuredClone(record));
  };
  store.remove = async (record) => {
    if (saved.get(record.accountId)?.id === record.id)
      saved.delete(record.accountId);
  };
  let remote = { revision: 0, state: empty() };
  let attempts = 0;
  let fault = "";
  sync.send = async (record) => {
    attempts++;
    if (fault === "network") throw Error("réseau");
    if (fault === "conflict")
      throw Object.assign(Error("conflit"), { status: 409 });
    if (remote.revision === record.revision) {
      remote = {
        revision: remote.revision + 1,
        state: structuredClone(record.state),
      };
    } else {
      assert.equal(remote.revision, record.revision + 1);
      assert.deepEqual(remote.state, record.state);
    }
    if (fault === "lost") throw Error("réponse perdue");
    return { revision: remote.revision };
  };
  sync.request = async () => structuredClone(remote);
  const add = () =>
    sync.change(() => ctx.state.cards.push({ id: randomUUID(), qty: 1 }));
  return {
    ctx,
    sync,
    store,
    saved,
    messages,
    add,
    fault: (value) => (fault = value),
    attempts: () => attempts,
    remote: () => remote,
  };
}

(async () => {
  {
    const s = scenario();
    assert.equal(await s.add(), true);
    assert.equal(s.saved.size, 0);
    assert.equal(s.messages.length, 0, "aucun message de sauvegarde normale");
    assert.equal(s.ctx.state.cards.length, 1);
  }
  {
    const s = scenario();
    s.fault("network");
    assert.equal(await s.add(), false);
    assert.equal(s.ctx.state.cards.length, 0);
    const pending = s.saved.get("alice");
    assert.equal(pending.state.cards.length, 1);
    assert.equal(s.messages.length, 0, "premier échec silencieux");
    // Simule une nouvelle ouverture de l'application.
    s.sync.pending = null;
    s.sync.retryAt = 0;
    s.fault("");
    assert.equal(await s.sync.retry(), true);
    assert.equal(s.ctx.state.cards[0].id, pending.state.cards[0].id);
    assert.equal(s.saved.size, 0);
  }
  {
    const s = scenario();
    s.fault("lost");
    assert.equal(await s.add(), false);
    const pending = s.saved.get("alice");
    assert.equal(s.remote().state.cards.length, 1);
    s.fault("");
    assert.equal(await s.sync.retry(true), true);
    assert.equal(s.remote().revision, 1, "aucun doublon après réponse perdue");
    assert.equal(s.remote().state.cards[0].id, pending.state.cards[0].id);
  }
  {
    const s = scenario();
    s.ctx.navigator.onLine = false;
    assert.equal(await s.add(), false);
    assert.equal(s.attempts(), 0);
    assert.equal(s.saved.size, 1);
    s.ctx.navigator.onLine = true;
    assert.equal(await s.sync.retry(true), true);
    assert.equal(s.ctx.state.cards.length, 1);
  }
  {
    const s = scenario();
    s.fault("conflict");
    assert.equal(await s.add(), false);
    assert.equal(s.sync.blocked, true);
    assert.equal(s.saved.size, 1, "conflit conservé");
    assert.equal(s.messages.length, 1);
    assert.equal(await s.sync.retry(), false);
    assert.equal(s.attempts(), 1, "aucun écrasement automatique");
    s.ctx.Account.user.id = "bob";
    assert.equal(await s.sync.loadPending(), null);
    assert.equal(s.saved.has("alice"), true, "isolation des comptes");
  }
  {
    const s = scenario();
    s.store.add = async () => {
      throw Error("quota");
    };
    assert.equal(await s.add(), false);
    assert.equal(s.attempts(), 0, "pas d'envoi sans copie locale");
    assert.equal(s.ctx.state.cards.length, 0);
    assert.equal(s.messages.length, 1);
  }
  {
    const s = scenario();
    s.fault("network");
    assert.equal(await s.add(), false);
    const pending = s.saved.get("alice");
    assert.equal(await s.add(), false);
    assert.equal(s.saved.get("alice").id, pending.id);
    assert.equal(s.attempts(), 1, "une seule modification en attente");
  }
  console.log(
    "PASS: sauvegardes, reprises, conflits et isolation des comptes.",
  );
})();
