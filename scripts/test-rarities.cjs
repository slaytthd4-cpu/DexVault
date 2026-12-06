// Raretés : chaque rareté du catalogue a un nom français, un symbole et un
// effet holo connus ; les doublons de la source sont fusionnés.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const context = { console, document: {}, window: {} };
vm.createContext(context);
for (const file of [
  "dist/js/catalog/rarities.js",
  "dist/js/catalog/filters.js",
])
  vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
const run = (code) => vm.runInContext(code, context);
const raw = run("Object.keys(cardFilterMetadata.rarities)");
const table = run("rarityTable");
for (const name of raw) {
  const key = run(`canonicalRarity(${JSON.stringify(name)})`);
  assert(table[key], "rareté sans nom français : " + name);
  assert(
    run(`rarityRank.has(${JSON.stringify(key)})`),
    "rareté non classée : " + key,
  );
}
assert.equal(run('canonicalRarity("Rare Holo")'), "Holo Rare");
assert.equal(run('rarityLabel("Rare Holo")'), "Rare holo");
const index = run("cardRarities()");
assert(
  ![...index.values()].includes("Rare Holo"),
  "doublon Rare Holo fusionné",
);
assert.equal(run('raritySymbol("Hyper rare", "sv03")'), "★★★");
assert.equal(run('rarityHolo("Commune")'), "");
assert.equal(run('rarityHolo("Shiny rare")'), "shiny");
assert.equal(run('rarityHolo("Hyper rare")'), "gold");
const css = fs.readFileSync("dist/css/card-gallery.css", "utf8");
for (const tier of new Set(
  Object.values(table)
    .map((r) => r[4])
    .filter(Boolean),
))
  assert.match(
    css,
    new RegExp(`\\.holo-${tier} \\.holo-shine`),
    "effet sans style : " + tier,
  );
// Préférences : réouverture, validation et séparation des listes.
run(`var typeRanges = { Feu: "", Eau: "" };
var variantLabels = new Map();
var stored = {};
var DisplayPreferences = {read: () => stored, set: (k,v) => stored[k] = v};`);
run(
  `saveCardFilters("catalogue", {ownership:"missing", rarity:["Commune"], type:"Feu", sort:"price", order:"desc", set:"sv01", section:"main"})`,
);
assert.equal(run('readCardFilters("catalogue").ownership'), "missing");
assert.equal(run('readCardFilters("catalogue").sort'), "price");
assert.equal(run('readCardFilters("catalogue").rarity[0]'), "Commune");
assert.equal(run('readCardFilters("catalogue").type'), "Feu");
assert.equal(run('readCardFilters("souhaits").ownership'), "");
assert.equal(
  run('filterPreferenceKey("Catalogue", {key:"binder-slot"})'),
  null,
);
run(
  `saveCardFilters("collection", {ownership:"missing", sort:"invalid", rarity:["fake"]})`,
);
assert.equal(run('readCardFilters("collection").ownership'), "");
assert.equal(run('readCardFilters("collection").sort'), "");
assert.equal(run('readCardFilters("collection").rarity'), "");
console.log(
  `PASS: raretés — ${raw.length} noms de la source, ${new Set(raw.map((r) => run(`canonicalRarity(${JSON.stringify(r)})`))).size} raretés en français, effets holo stylés.`,
);

// Dans une liste de souhaits ajoutés dans le désordre, le tri numérique
// diffère de l'ordre de la liste. Le choix doit survivre à la réouverture.
run(`saveCardFilters("souhaits", {sort:"number", order:"desc"});
const esc = String;
const cardNumberOrder = new Intl.Collator("fr", {numeric:true});
const compareCardNumbers = (a,b) => cardNumberOrder.compare(a.localId,b.localId);
const fixture = [{id:"test-8",localId:"8"}, {id:"test-10",localId:"10"}, {id:"test-2",localId:"2"}];
const root = {querySelector:()=>({}), querySelectorAll:()=>[]};
const sorted = (sort, order) => filterByAvailableRarity(root, [...fixture],
  {...newCardFilters(), sort, order}, ()=>{}).map(c=>c.localId).join(",");`);
assert.equal(
  run(
    'sorted(readCardFilters("souhaits").sort, readCardFilters("souhaits").order)',
  ),
  "10,8,2",
);
assert.equal(run('sorted("number", "")'), "2,8,10");
assert.equal(run('sorted("", "")'), "8,10,2");
assert.equal(run('sorted("", "desc")'), "2,10,8");
