// Cartes japonaises : catalogue cohérent, séparées des françaises au Catalogue
// et au Scanner, réunies dans la collection.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const catalog = JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8"));
const isJa = (x) => x.lang === "ja";
const sets = catalog.sets.filter(isJa),
  cards = catalog.cards.filter(isJa);
assert(sets.length >= 34 && cards.length >= 4080);

// Les japonaises suivent les françaises.
const first = catalog.cards.findIndex(isJa);
assert(catalog.cards.slice(first).every(isJa), "cartes japonaises à la fin");
// Le préfixe et la langue disent toujours la même chose.
for (const x of [...catalog.sets, ...catalog.cards])
  assert.equal(isJa(x), x.id.startsWith("ja-"), x.id);

const ctx = {
  console,
  document: { addEventListener() {} },
  window: {},
  localStorage: { getItem: () => null, setItem() {} },
  atob,
  catalog,
  norm: (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase(),
};
vm.createContext(ctx);
for (const file of [
  "core/preferences",
  "catalog/rarities",
  "catalog/types",
  "catalog/filters",
  "catalog/set-logos",
  "catalog/images",
  "catalog/langues",
  "catalog/fuzzy-search",
  "cards/details-data",
  "scanner/card-hash",
  "scanner/matcher",
])
  vm.runInContext(fs.readFileSync(`dist/js/${file}.js`, "utf8"), ctx, {
    filename: file,
  });
const run = (code, values = {}) => {
  Object.assign(ctx, values);
  return vm.runInContext(code, ctx);
};

const byId = new Map(catalog.cards.map((c) => [c.id, c]));
const setById = new Map(sets.map((s) => [s.id, s]));
const rarities = run("rarityTable"),
  types = run("Object.keys(typeRanges)");
const products = new Set();
for (const c of cards) {
  assert(setById.has(c.setId), "extension absente : " + c.id);
  assert.equal(c.setName, setById.get(c.setId).name);
  assert(c.name && c.jp, "nom manquant : " + c.id);
  assert(
    !/[\u3040-\u30ff\u4e00-\u9fff]/.test(c.name),
    "nom à traduire : " + c.id,
  );
  assert(
    c.image?.startsWith("https://assets.tcgdex.net/ja/") || c.imageUnavailable,
  );
  const { rarity } = c.localDetails;
  if (rarity) {
    assert(rarities[rarity], "rareté inconnue : " + rarity);
    assert(run("rarityRank.has(r)", { r: rarity }), rarity);
  }
  assert(
    c.localDetails.types.every((t) => types.includes(t)),
    c.id,
  );
  if (c.cm) {
    assert(!products.has(c.cm), "produit Cardmarket en double : " + c.id);
    products.add(c.cm);
  }
  if (c.fr) {
    const french = byId.get(c.fr);
    assert(french && !isJa(french), "version française absente : " + c.id);
    assert.notEqual(french.cm, c.cm, "même cote pour deux langues : " + c.id);
  }
}
assert(products.size / cards.length > 0.95, "cotes manquantes");

// Types : types.js range les cartes par position. Une carte ajoutée sans son
// type décalait toutes les suivantes (Dracaufeu devenait « Incolore »).
run("indexTypes(cards); indexRarities(cards)", { cards: catalog.cards });
for (const [id, type] of Object.entries({
  "base1-4": "Feu",
  "base1-58": "Électrique",
  "neo1-9": "Incolore",
  "bw1-5": "Plante",
  "xy1-1": "Plante",
  "swsh7-215": "Obscurité",
  "sv03.5-006": "Feu",
  "sv03.5-150": "Psy",
  "mep-117": "Eau",
  "svp-044": "Feu",
}))
  assert.equal(run("typesByCard.get(id)[0]", { id }), type, id);
assert.deepEqual([...run('typesByCard.get("ja-SV2a-006")')], ["Feu", "holo"]);
assert.equal(run('cardRarities().get("ja-SV2a-006")'), "Double rare");
assert.equal(run('raritySymbol("Double rare", "ja-SV2a")'), "★★");

// Dracaufeu-ex 151 : retrouvé en français et en japonais, relié à sa version.
const charizard = byId.get("ja-SV2a-006");
assert.equal(charizard.fr, "sv03.5-006");
for (const text of ["dracaufeu ex", "リザードン", "SV2a 006"])
  assert(
    run("matchesWords(card, searchSplit(text))", { card: charizard, text }),
    "recherche : " + text,
  );

// Langue affichée : une à la fois au Catalogue, les deux dans Mes cartes, dont
// le choix n'apparaît qu'avec une carte japonaise.
run("byCard = map", { map: byId });
const page = (name, owned, mine = "") => {
  run("page = name; state = { cards: owned.map((cardId) => ({ cardId })) }", {
    name,
    owned,
  });
  run(`mineLang = "${mine}"`);
  return run("pageLang()");
};
assert.equal(page("Catalogue", []), "fr");
assert.equal(page("Mes cartes", ["sv03.5-006"], "ja"), "");
assert.equal(page("Mes cartes", ["sv03.5-006", "ja-SV2a-006"], "ja"), "ja");
assert.equal(page("Extension", ["ja-SV2a-006"], "ja"), "");
run('setCatalogLang("ja")');
assert.equal(page("Catalogue", []), "ja");
assert.equal(run('japaneseFlag(byCard.get("sv03.5-006"))'), "");
assert.match(run('japaneseFlag(byCard.get("ja-SV2a-006"))'), /Japonaise/);

// Scanner : la même illustration existe dans les deux langues ; chaque
// reconnaissance ne propose que la sienne. Le code « SV2a » est lu en majuscules.
const index = JSON.parse(fs.readFileSync("dist/data/card-hashes.json", "utf8"));
assert(
  cards.filter((c) => c.image).every((c) => index.ids.includes(c.id)),
  "empreinte manquante",
);
run(
  'fr = createCardMatcher(catalog, index); ja = createCardMatcher(catalog, index, "ja")',
  { catalog, index },
);
const at = index.ids.indexOf("ja-SV2a-006") * 64;
const hash = Uint8Array.from(
  Buffer.from(index.hashes, "base64").subarray(at, at + 64),
);
const japanese = run("ja.identifyCard({ hash })", { hash });
assert.equal(japanese.status, "sure");
assert.equal(japanese.card.id, "ja-SV2a-006");
assert(run("ja.nearest(hash)").every((n) => isJa(n.card)));
assert(run("fr.nearest(hash)").every((n) => !isJa(n.card)));
const read = run('ja.identifyCard({ text: "SV2A 201/165" })');
assert.equal(read.card.id, "ja-SV2a-201");
assert.equal(run('ja.setCode("ja-SV2a")'), "SV2a");

// Badges et niveaux : le serveur connaît aussi ces cartes et leurs raretés.
const { verifiedKeys } = require("../server/reward-proof.cjs");
const complete = cards
  .filter((c) => c.setId === "ja-SVLS")
  .map((c, i) => ({ id: "r" + i, cardId: c.id, qty: 1, variant: "Normale" }));
const source = { cards: complete, binders: [], wishes: [] };
assert.deepEqual(verifiedKeys(["s:ja-SVLS"], source), ["s:ja-SVLS"]);

console.log(
  `PASS: cartes japonaises — ${sets.length} extensions, ${cards.length} cartes, ${products.size} cotes, langues séparées au Catalogue et au Scanner.`,
);
