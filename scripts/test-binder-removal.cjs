// Supprimer un classeur sans perdre de cartes : elles retournent dans « Cartes à ranger ».
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const { validateCollection } = require("../server/collection-validation.cjs");

const context = { console, structuredClone, Error };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync("dist/js/binders/model.js", "utf8") + ";this.M=BinderModel",
  context,
);
const M = context.M;
const plain = (value) => JSON.parse(JSON.stringify(value));
const owned = (state) =>
  JSON.stringify(
    state.cards
      .map((r) => [r.id, r.cardId, r.variant, Number(r.qty || 1)])
      .sort(),
  );
const card = (id, binder = "", qty = 1) => ({
  id,
  cardId: "sv03.5-" + id.replace(/\D/g, "").padStart(3, "0"),
  name: "Carte " + id,
  variant: "Normale",
  binder,
  qty,
});
const slot = (record) => ({
  recordId: record.id,
  cardId: record.cardId,
  name: record.name,
  variant: record.variant,
  reserved: false,
});

const a = card("a1", "b1"),
  grouped = card("g2", "b1", 3),
  other = card("o3", "b2"),
  loose = card("u4");
const state = {
  cards: [a, grouped, other, loose],
  binders: [
    { id: "b1", name: "À supprimer", pageSize: 9, pageCount: 2, slots: [] },
    { id: "b2", name: "Autre", pageSize: 12, pageCount: 1, slots: [] },
  ],
  wishes: [{ id: "w", name: "À trouver", entries: [{ cardId: "exu-!" }] }],
  lists: [],
};
state.binders[0].slots[0] = slot(a);
state.binders[0].slots[4] = slot(grouped);
state.binders[0].slots[10] = {
  cardId: "exu-%3F",
  name: "Zarbi",
  reserved: true,
};
state.binders[1].slots[0] = slot(other);
validateCollection(plain(state));
const before = owned(state),
  wishes = JSON.stringify(state.wishes),
  otherBinder = JSON.stringify(state.binders[1]);

const result = M.removeBinder(state, "b1");
assert.deepEqual(plain(result), { copies: 4, reserved: 1, pages: 2 });
assert.equal(
  owned(state),
  before,
  "aucune carte supprimée, fusionnée ou ajoutée",
);
assert.deepEqual(
  state.cards.filter((r) => !r.binder).map((r) => r.id),
  ["a1", "g2", "u4"],
  "les cartes du classeur deviennent à ranger",
);
assert.equal(other.binder, "b2", "les autres classeurs ne bougent pas");
assert.equal(JSON.stringify(state.binders[0]), otherBinder);
assert.equal(state.binders.length, 1);
assert.equal(JSON.stringify(state.wishes), wishes, "souhaits intacts");
validateCollection(plain(state));

assert.throws(() => M.removeBinder(state, "b1"), /n’existe plus/);
assert.equal(owned(state), before);

// --- Supprimer une page ------------------------------------------------
for (const size of [9, 12]) {
  const p1 = card("p1", "pb"),
    p2 = card("p2", "pb", 2),
    p3 = card("p3", "pb"),
    elsewhere = card("e4", "autre");
  const pages = {
    cards: [p1, p2, p3, elsewhere],
    binders: [
      { id: "pb", name: "Pages", pageSize: size, pageCount: 3, slots: [] },
      { id: "autre", name: "Autre", pageSize: 9, pageCount: 1, slots: [] },
    ],
    wishes: [],
    lists: [],
  };
  const b = pages.binders[0];
  b.slots[0] = slot(p1); // page 1
  b.slots[size + 2] = slot(p2); // page 2
  b.slots[size + 4] = { cardId: "exu-!", name: "Zarbi", reserved: true };
  b.slots[2 * size + 1] = slot(p3); // page 3
  pages.binders[1].slots[0] = slot(elsewhere);
  validateCollection(plain(pages));
  const total = owned(pages);
  assert.deepEqual(plain(M.pageContent(b, 1)), { cards: 1, reserved: 1 });

  // Page 2 (une carte, une réservation) : la carte va dans « Cartes à ranger ».
  assert.deepEqual(plain(M.removePage(pages, b, 1)), {
    copies: 2,
    reserved: 1,
  });
  assert.equal(b.pageCount, 2);
  assert.equal(owned(pages), total, "aucune carte perdue");
  assert.equal(p2.binder, "", "carte de la page supprimée à ranger");
  assert.equal(p1.binder, "pb");
  assert.equal(p3.binder, "pb");
  assert.equal(b.slots[0].recordId, "p1", "page 1 inchangée");
  assert.equal(b.slots[size + 1].recordId, "p3", "la page 3 avance d'une page");
  assert.equal(elsewhere.binder, "autre", "autre classeur intact");
  assert(!b.slots.some((s) => s?.reserved), "réservation retirée");
  validateCollection(plain(pages));

  // Page vide, en dernière position.
  b.slots[size + 1] = null;
  p3.binder = "";
  assert.deepEqual(plain(M.removePage(pages, b, 1)), {
    copies: 0,
    reserved: 0,
  });
  assert.equal(b.pageCount, 1);
  validateCollection(plain(pages));

  // Un classeur garde toujours au moins une page ; page inexistante refusée.
  assert.throws(() => M.removePage(pages, b, 0), /au moins une page/);
  b.pageCount = 2;
  assert.throws(() => M.removePage(pages, b, 5), /n’existe plus/);
}

// Le menu n'a plus de mode « Intervertir / Terminer le déplacement ».
const view = fs.readFileSync("dist/js/binders/view.js", "utf8");
assert.doesNotMatch(view, /Terminer le déplacement|binderReorder/);
assert.match(view, /row\(\s*"removebinder"/);
assert.match(view, /row\(\s*"removepage"/);

console.log(
  "PASS: suppression d'un classeur ou d'une page — cartes conservées et remises à ranger, réservations et pages retirées, autres classeurs et souhaits intacts ; plus de mode « Terminer le déplacement ».",
);
