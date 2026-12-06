const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync("dist/js/binders/model.js", "utf8") +
    ";this.model=BinderModel",
  ctx,
);
const M = ctx.model;
const state = {
    cards: [
      {
        id: "a",
        cardId: "c",
        name: "Carte",
        qty: 3,
        binder: "b",
        variant: "Reverse",
      },
      {
        id: "old",
        cardId: "d",
        name: "Autre",
        qty: 2,
        binder: "",
        variant: "Holographique",
      },
      { id: "manual", name: "Saisie", qty: 1, binder: "b" },
    ],
  },
  b = { id: "b", name: "Mon classeur" },
  card = { id: "d", name: "Autre", setId: "s" };
M.ensure(state, b);
assert.equal(b.slots.length, 2);
assert.equal(state.cards[0].qty, 3);
let snap = JSON.stringify(b);
M.ensure(state, b);
assert.equal(JSON.stringify(b), snap);
M.put(state, b, 2, card, "Reverse", "reserve", "unused");
assert.equal(state.cards.length, 3);
assert.equal(b.slots[2].reserved, true);
M.put(state, b, 3, card, "Normale", "existing:old", "split");
assert.equal(state.cards.find((x) => x.id === "old").qty, 1);
assert.equal(
  state.cards.find((x) => x.id === "split").variant,
  "Holographique",
);
assert.equal(
  state.cards.reduce((n, r) => n + r.qty, 0),
  6,
);
b.pageCount = 2;
M.swap(b, 0, 12);
assert.equal(b.slots[12].recordId, "a");
assert.equal(b.slots[0], null);
M.swap(b, 12, 3);
assert.equal(b.slots[3].recordId, "a");
assert.equal(b.slots[12].recordId, "split");
M.resize(b, 12);
assert.equal(b.slots[3].recordId, "a");
assert.equal(b.pageCount, 2);
M.clear(state, b, 3);
assert.equal(state.cards.find((r) => r.id === "a").binder, "");
assert.equal(state.cards.find((r) => r.id === "a").qty, 3);
M.ensure(state, b);
assert.equal(b.slots[3], null);
assert.throws(() => M.put(state, b, 2, card, "Normale", "new", "bad"));
assert.throws(() => M.swap(b, -1, 0));
const restored = JSON.parse(JSON.stringify(b));
M.ensure(state, restored);
assert.equal(restored.slots[2].reserved, true);
assert.equal(restored.slots[12].recordId, "split");
console.log(
  "PASS: legacy migration, quantities, manual cards, reservation, existing-copy split, cross-page moves, swaps, resize, removal and JSON reload.",
);
const multi = {
    id: "bulk",
    pageSize: 9,
    pageCount: 1,
    slots: Array(9).fill(null),
  },
  bulkState = { cards: [] };
multi.slots[7] = { cardId: "keep", reserved: true };
const incoming = Array.from({ length: 4 }, (_, i) => ({
  id: "new" + i,
  name: "Carte " + i,
  setId: "set",
}));
let uid = 0;
const positions = M.putMany(
  bulkState,
  multi,
  incoming,
  6,
  "Reverse",
  "new",
  () => String(++uid),
);
assert.equal(JSON.stringify(positions), "[6,8,9,10]");
assert.equal(multi.slots[7].cardId, "keep");
assert.equal(multi.pageCount, 2);
assert.equal(bulkState.cards.length, 4);
assert.equal(
  bulkState.cards.reduce((n, r) => n + r.qty, 0),
  4,
);
assert.equal(multi.slots[10].cardId, "new3");
const reload = JSON.parse(JSON.stringify(multi));
M.ensure(bulkState, reload);
assert.equal(reload.slots[7].reserved, true);
assert.equal(reload.slots[10].cardId, "new3");
M.putMany(
  bulkState,
  multi,
  incoming.slice(0, 2),
  0,
  "non précisée",
  "reserve",
  () => String(++uid),
);
assert.equal(bulkState.cards.length, 4);
assert.equal(multi.slots[0].reserved, true);
assert.equal(multi.slots[1].cardId, "new1");
console.log(
  "PASS: batch adds preserve occupied slots, selection order, page growth, reservations and saved reload.",
);
