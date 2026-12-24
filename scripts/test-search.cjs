// Recherche de cartes (dist/js/catalog/fuzzy-search.js) sur le vrai catalogue :
// mots dans n'importe quel ordre, accents et tirets ignorés, puis recherche
// approchante quand rien ne correspond exactement.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");

const catalog = JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8"));
const ctx = {
  catalog,
  ready: true,
  norm: (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase(),
};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync("dist/js/catalog/fuzzy-search.js", "utf8") +
    "\nthis.cardSearch = cardSearch; this.typoDistance = typoDistance;",
  ctx,
);
let checks = 0;
const find = (query) => {
  const search = ctx.cardSearch(query);
  let found = catalog.cards.filter((c) => search.test(c));
  if (!found.length && search.relax())
    found = catalog.cards.filter((c) => search.test(c));
  return { search, names: [...new Set(found.map((c) => c.name))], found };
};
const expect = (query, fuzzy, name, label) => {
  const { search, names } = find(query);
  assert.equal(search.fuzzy, fuzzy, label + " (approchante ?)");
  assert(
    names.some((n) => n === name || n.startsWith(name)),
    `${label} : ${name} attendu, trouvé ${names.slice(0, 5).join(", ")}`,
  );
  checks++;
  return search;
};

expect("dracaufeu ex", false, "Dracaufeu-ex", "Tiret ignoré");
expect("ex dracaufeu", false, "Dracaufeu-ex", "Mots dans n'importe quel ordre");
expect("evoli", false, "Évoli", "Accents ignorés");
expect("PIKACHU", false, "Pikachu", "Majuscules ignorées");
const s1 = expect("dracofeu", true, "Dracaufeu", "Lettre remplacée");
assert.match(s1.suggestion, /Dracaufeu/);
checks++;
expect("pikahcu", true, "Pikachu", "Lettres inversées");
expect("mewtow", true, "Mewtwo", "Lettres inversées (Mewtwo)");
expect("salamech", false, "Salamèche", "Début du nom suffit");
expect("slameche", true, "Salamèche", "Lettre en moins");
expect("dracofeu ex", true, "Dracaufeu-ex", "Faute + autre mot exact");
expect("ronflexx", true, "Ronflex", "Lettre en trop");

const none = find("xqzwvk");
assert.equal(none.found.length, 0, "Mot inventé : aucun résultat");
assert.equal(none.search.fuzzy, false);
checks++;
assert.equal(
  find("abc").search.fuzzy,
  false,
  "Mot court : pas d'approximation",
);
checks++;
// Le numéro reste exact : « 125 » ne devient pas « 126 ».
const numbers = find("125").found;
assert(numbers.length && numbers.every((c) => /125/.test(c.localId + c.id)));
checks++;
assert.equal(ctx.typoDistance("pikachu", "pikahcu", 2), 1);
assert.equal(ctx.typoDistance("dracaufeu", "dracofeu", 2), 2);
checks += 2;
// Comparer l'algorithme à trois lignes à l'ancien calcul pour les
// insertions, suppressions, substitutions, inversions et seuils.
function referenceDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(
        rows[i - 1][j] + 1,
        row[j - 1] + 1,
        rows[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, rows[i - 2][j - 2] + 1);
      row.push(d);
      best = Math.min(best, d);
    }
    if (best > max) return max + 1;
    rows.push(row);
  }
  return rows[a.length][b.length];
}
const words = [
  "",
  "a",
  "ab",
  "ba",
  "abc",
  "acb",
  "pikachu",
  "pikahcu",
  "dracaufeu",
  "dracofeu",
  "ronflex",
  "ronflexx",
];
for (const a of words)
  for (const b of words)
    for (const max of [0, 1, 2, 3])
      assert.equal(ctx.typoDistance(a, b, max), referenceDistance(a, b, max));
// Vérifier que le tri pré-calculé conserve exactement l'ordre d'origine.
const orderCtx = {
  catalog: { sets: [...catalog.sets], cards: [...catalog.cards] },
  catalogSetId: (id) => (id === "30th-c" ? "30th" : id),
  cardSection: (card) =>
    card.editionLabel === "Collection classique" ? "subset" : "main",
  isJapanese: (x) => x.lang === "ja",
  Intl,
};
vm.createContext(orderCtx);
vm.runInContext(
  fs.readFileSync("dist/js/catalog/catalog.js", "utf8"),
  orderCtx,
);
const expected = vm.runInContext(
  `
  (() => {
    const sets = [...catalog.sets].sort((a,b) => (a.lang === "ja") - (b.lang === "ja") || (Date.parse(b.releaseDate)||0) - (Date.parse(a.releaseDate)||0));
    const order = new Map(sets.map((s,i) => [s.id,i]));
    return [...catalog.cards].sort((a,b) =>
      (order.get(catalogSetId(a.setId)) ?? Infinity) -
      (order.get(catalogSetId(b.setId)) ?? Infinity) ||
      Number(cardSection(a) === "subset") - Number(cardSection(b) === "subset") ||
      compareCardNumbers(a,b)
    ).map(c => c.id);
  })()
`,
  orderCtx,
);
vm.runInContext("sortCatalogueCards()", orderCtx);
assert.deepEqual(
  Array.from(orderCtx.catalog.cards, (c) => c.id),
  Array.from(expected),
);

// Rapide : recherche approchante sur tout le catalogue.
const start = process.hrtime.bigint();
find("dracofeu salamech pikahcu");
const ms = Number(process.hrtime.bigint() - start) / 1e6;
assert(ms < 1500, `trop lent : ${ms} ms`);
checks++;
console.log(
  `PASS: recherche — ${checks} contrôles (ordre des mots, accents, tirets, fautes de frappe, mots inventés, numéros exacts, ${Math.round(ms)} ms sur ${catalog.cards.length} cartes).`,
);
