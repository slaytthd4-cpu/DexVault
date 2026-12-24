// Doubles : même carte et même version ; classeur gardé en priorité ; valeur
// des exemplaires en trop ; texte de la liste ; retrait d'un exemplaire.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");

const card = (id, name, setName, localId, official) => ({
  id,
  name,
  setName,
  setId: id.split("-")[0],
  localId,
  official,
});
const cards = [
  card("sv03-125", "Dracaufeu-ex", "Flammes Obsidiennes", "125", "197"),
  card("sv08.5-027", "Pikachu", "Évolutions Prismatiques", "027", "131"),
  card("sv01-001", "Pomdepik", "Écarlate et Violet", "001", "198"),
];
const ctx = {
  console,
  state: {
    cards: [
      // Dracaufeu : 1 rangé + 2 non rangés (même version) → 2 en trop
      {
        id: "a",
        cardId: "sv03-125",
        variant: "non précisée",
        binder: "b1",
        qty: 1,
      },
      {
        id: "b",
        cardId: "sv03-125",
        variant: "Non précisée",
        binder: "",
        qty: 2,
      },
      // Pikachu normal ×1 et Reverse ×1 → pas un double
      { id: "c", cardId: "sv08.5-027", variant: "Normale", binder: "", qty: 1 },
      { id: "d", cardId: "sv08.5-027", variant: "Reverse", binder: "", qty: 1 },
      // Pomdepik : 2 exemplaires, tous rangés → 1 en trop (valeur saisie)
      { id: "e", cardId: "sv01-001", variant: "", binder: "b1", qty: 1 },
      {
        id: "f",
        cardId: "sv01-001",
        variant: "",
        binder: "b1",
        qty: 1,
        details: { estimatedValueCents: 150 },
      },
    ],
    binders: [
      {
        id: "b1",
        name: "Feu",
        pageSize: 9,
        slots: [{ recordId: "a" }, { recordId: "e" }, { recordId: "f" }],
      },
    ],
  },
  byCard: new Map(cards.map((c) => [c.id, c])),
  marketPrices: new Map([
    ["sv03-125", { trend: 20 }],
    ["sv01-001", { trend: 0.1 }],
  ]),
  cardRarities: () => new Map([["sv03-125", "Ultra Rare"]]),
};
vm.createContext(ctx);
for (const file of [
  "dist/js/collection/valuation-core.js",
  "dist/js/catalog/rarities.js",
  "dist/js/catalog/filters.js",
  "dist/js/core/preferences.js",
  "dist/js/catalog/langues.js",
  "dist/js/collection/doubles.js",
])
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: file });
ctx.cardRarities = () => new Map([["sv03-125", "Ultra Rare"]]);
const run = (code) => vm.runInContext(code, ctx);

const groups = run("doubleGroups()");
assert.equal(groups.length, 2, "Reverse et normale ne sont pas des doubles");
const dracaufeu = groups.find((g) => g.cardId === "sv03-125");
assert.equal(dracaufeu.qty, 3);
assert.equal(
  dracaufeu.extra,
  2,
  "versions « non précisée » regroupées malgré la casse",
);
assert.equal(dracaufeu.value, 40, "valeur des 2 exemplaires en trop");
assert.deepEqual(
  run(
    "removalOrder(doubleGroups().find((g) => g.cardId === 'sv03-125')).map((r) => r.id).join()",
  ).split(","),
  ["b", "a"],
  "les exemplaires non rangés partent en premier",
);
const pomdepik = groups.find((g) => g.cardId === "sv01-001");
assert.equal(pomdepik.extra, 1);
assert.equal(
  pomdepik.value,
  1.5,
  "le dernier rangé part en premier, avec sa valeur saisie",
);
const text = run("doublesText(doubleGroups())");
assert.match(text, /^Mes doubles Pokémon \(3 cartes\) :/);
assert.match(
  text,
  /• Dracaufeu-ex — Flammes Obsidiennes 125\/197 — Ultra rare — 2 en trop/,
);
console.log(
  "PASS: doubles — même version seulement, classeur gardé en priorité, valeur des cartes en trop, liste à copier.",
);
