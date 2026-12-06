// Issue #8 : identifiants publics du catalogue acceptés partout où une
// collection référence une carte, identifiants internes toujours stricts.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const {
  validateCollection,
  catalogId,
} = require("../server/collection-validation.cjs");

const catalog = JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8"));
const rejected = (state) =>
  assert.throws(() => validateCollection(state), /données non valides/);

// 1. Chaque identifiant réel du catalogue (et des alias) est accepté.
const refused = catalog.cards.map((c) => c.id).filter((id) => !catalogId(id));
assert.deepEqual(refused, [], "identifiants du catalogue refusés");
for (const [oldId, newId] of Object.entries(catalog.aliases || {}))
  assert(catalogId(oldId) && catalogId(newId), oldId);
const special = catalog.cards.filter((c) => !/^[A-Za-z0-9_-]+$/.test(c.id));
assert.equal(special.length, 2122, "références avec point ou Zarbi");

// 2. Toute la collection du catalogue, en exemplaires et souhaits, passe.
validateCollection({
  cards: catalog.cards.map((c, i) => ({
    id: "copy-" + i,
    cardId: c.id,
    name: c.name,
    variant: "non précisée",
    binder: "",
    qty: 1,
  })),
  binders: [],
  wishes: [
    {
      id: "w",
      name: "Toutes les références",
      entries: catalog.cards.map((c) => ({ cardId: c.id, name: c.name })),
    },
  ],
  lists: [],
});

// 3. Cas explicites : collection, case occupée, réservation, souhait, liste.
const explicit = [
  "sv03.5-001",
  "sv04.5-001",
  "swsh12.5-001",
  "me02.5-001",
  "exu-!",
  "exu-%3F",
];
for (const ref of explicit) {
  assert(
    catalog.cards.some((c) => c.id === ref),
    "présent au catalogue : " + ref,
  );
  const state = () => ({
    cards: [
      { id: "unsorted", cardId: ref, name: "Carte", binder: "", qty: 3 },
      { id: "placed", cardId: ref, name: "Carte", binder: "b", qty: 1 },
    ],
    binders: [
      {
        id: "b",
        name: "Classeur",
        pageSize: 9,
        pageCount: 1,
        slots: [
          { recordId: "placed", cardId: ref, name: "Carte", reserved: false },
          { cardId: ref, name: "Carte", variant: "Reverse", reserved: true },
        ],
      },
    ],
    wishes: [{ id: "w", name: "À trouver", entries: [{ cardId: ref }] }],
    lists: [{ id: "l", name: "Liste", entries: [{ cardId: ref }] }],
  });
  const valid = state();
  assert.equal(validateCollection(valid), valid, ref);
  // La case occupée doit toujours désigner la même carte que l'exemplaire.
  const mismatch = state();
  mismatch.binders[0].slots[0].cardId = ref === "exu-!" ? "exu-%3F" : "exu-!";
  rejected(mismatch);
}

// 4. Références malformées, dangereuses ou trop longues refusées.
// "" est traité comme une fiche sans référence (comportement existant), voir plus bas.
const malformed = [
  " ",
  "sv03.5-001 ",
  " sv03.5-001",
  ".sv03",
  "-sv03",
  "!",
  "%3F",
  "sv03..5-001",
  "../catalog",
  "a/b",
  "a\\b",
  "a b",
  "a\nb",
  "a\0b",
  'a"b',
  "a'b",
  "a<b",
  "a>b",
  "a&b",
  "a?b",
  "a#b",
  "exu-%",
  "exu-%3",
  "exu-%3f",
  "exu-%GG",
  // Seule la séquence %3F existe dans le catalogue : les autres sont refusées.
  "exu-%2F",
  "exu-%00",
  "exu-%3C",
  "exu-%3E",
  "exu-%22",
  "exu-%27",
  "exu-%25",
  "exu-%2E%2E",
  "exu-%3F%2F",
  "é-1",
  "a".repeat(121),
  "<img src=x onerror=alert(1)>",
];
assert(catalogId("a".repeat(120)), "120 caractères restent acceptés");
for (const ref of ["exu-%3F", "exu-%3F%3F", "a%3Fb"])
  assert(catalogId(ref), "séquence %3F acceptée : " + ref);
for (const ref of malformed) {
  assert(!catalogId(ref), JSON.stringify(ref));
  rejected({
    cards: [{ id: "x", cardId: ref, name: "Carte", qty: 1 }],
    binders: [],
    wishes: [],
    lists: [],
  });
  rejected({
    cards: [],
    binders: [
      {
        id: "b",
        name: "Classeur",
        pageSize: 9,
        pageCount: 1,
        slots: [{ cardId: ref, reserved: true }],
      },
    ],
    wishes: [],
    lists: [],
  });
  rejected({
    cards: [],
    binders: [],
    wishes: [{ id: "w", name: "Liste", entries: [{ cardId: ref }] }],
    lists: [],
  });
}
for (const value of [null, undefined, 12, ["sv03.5-001"], { id: "x" }, true])
  assert(!catalogId(value), String(value));
// Réservation sans référence : toujours refusée.
for (const cardId of [null, undefined, ""])
  rejected({
    cards: [],
    binders: [
      {
        id: "b",
        name: "Classeur",
        pageSize: 9,
        pageCount: 1,
        slots: [{ cardId, reserved: true }],
      },
    ],
    wishes: [],
    lists: [],
  });
// Les anciennes fiches manuelles sans référence restent acceptées.
assert(!catalogId(""));
validateCollection({
  cards: [
    { id: "manual", name: "Saisie manuelle", set: "Ancien", qty: 2 },
    { id: "manual-2", cardId: "", name: "Saisie vide", qty: 1 },
  ],
  binders: [],
  wishes: [{ id: "w", name: "Liste", entries: [{ name: "Sans référence" }] }],
  lists: [],
});

// 5. Identifiants internes inchangés : point, ! ou % toujours refusés.
const base = () => ({
  cards: [
    { id: "c", cardId: "sv03.5-001", name: "Carte", binder: "b", qty: 1 },
  ],
  binders: [
    {
      id: "b",
      name: "Classeur",
      pageSize: 9,
      pageCount: 1,
      slots: [{ recordId: "c", cardId: "sv03.5-001", reserved: false }],
    },
  ],
  wishes: [{ id: "w", name: "Liste", entries: [] }],
  lists: [],
});
validateCollection(base());
for (const bad of ["c.1", "c!", "c%3F", "c/1", ""]) {
  const card = base();
  card.cards[0].id = bad;
  card.binders[0].slots[0].recordId = bad;
  rejected(card);
  const binder = base();
  binder.binders[0].id = bad;
  binder.cards[0].binder = bad;
  rejected(binder);
  const list = base();
  list.wishes[0].id = bad;
  rejected(list);
}

console.log(
  `PASS: ${catalog.cards.length} identifiants du catalogue acceptés (dont ${special.length} avec point ou Zarbi) ; collection, cases, réservations, souhaits ; références malformées et identifiants internes refusés.`,
);
