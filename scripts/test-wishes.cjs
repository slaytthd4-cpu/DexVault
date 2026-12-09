// Listes de souhaits : renommer, supprimer une liste, retirer une carte,
// sans jamais toucher aux cartes possédées ni aux classeurs.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const { validateCollection } = require("../server/collection-validation.cjs");

const context = { console, Error, crypto: { randomUUID: () => "w-new" } };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync("dist/js/wishes/wishes.js", "utf8") +
    ";this.WishModel = WishModel;",
  context,
);
const { WishModel } = context;
const plain = (value) => JSON.parse(JSON.stringify(value));

const state = {
  cards: [
    {
      id: "r1",
      cardId: "me06-138",
      name: "Méga-Rayquaza-ex",
      qty: 2,
      variant: "",
      binder: "b1",
    },
  ],
  binders: [
    {
      id: "b1",
      name: "Classeur",
      pageSize: 9,
      pageCount: 1,
      slots: [
        {
          recordId: "r1",
          cardId: "me06-138",
          name: "Méga-Rayquaza-ex",
          variant: "",
          reserved: false,
        },
      ],
    },
  ],
  wishes: [
    {
      id: "w1",
      name: "À trouver",
      entries: [
        { cardId: "me06-138", name: "Méga-Rayquaza-ex" },
        { cardId: "exu-!", name: "Zarbi" },
      ],
    },
    {
      id: "w2",
      name: "Cadeaux",
      entries: [{ cardId: "exu-!", name: "Zarbi" }],
    },
  ],
  lists: [],
};
validateCollection(plain(state));
const cards = JSON.stringify(state.cards),
  binders = JSON.stringify(state.binders);

WishModel.rename(state, "w2", "Pour Noël");
assert.equal(state.wishes[1].name, "Pour Noël");

WishModel.removeCard(state, "w1", "exu-!");
assert.deepEqual(
  plain(state.wishes[0].entries.map((e) => e.cardId)),
  ["me06-138"],
  "seule la carte demandée est retirée",
);
assert.equal(
  state.wishes[1].entries.length,
  1,
  "les autres listes ne bougent pas",
);

WishModel.removeList(state, "w1");
assert.deepEqual(plain(state.wishes.map((w) => w.id)), ["w2"]);
assert.equal(JSON.stringify(state.cards), cards, "cartes possédées intactes");
assert.equal(JSON.stringify(state.binders), binders, "classeurs intacts");
validateCollection(plain(state));

for (const action of [
  () => WishModel.rename(state, "w1", "x"),
  () => WishModel.removeList(state, "w1"),
  () => WishModel.removeCard(state, "w1", "exu-!"),
])
  assert.throws(action, /n’existe plus/);

const ui = fs.readFileSync("dist/js/wishes/wishes.js", "utf8");
assert.match(ui, /id="renamelist"/);
assert.match(ui, /id="removelist"/);
assert.match(ui, /data-unwish/);
// La fiche ouverte depuis une liste n'a plus son propre « Retirer de la liste » :
// le ♥ de la liste et celui de la fiche suffisent.
assert.doesNotMatch(ui, /id="wishremove"/);

console.log(
  "PASS: souhaits — renommer, supprimer une liste, retirer une carte ; cartes, classeurs et autres listes intacts.",
);
