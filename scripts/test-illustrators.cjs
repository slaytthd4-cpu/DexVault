// Fichier des illustrateurs : cohérent avec le catalogue et lisible par l'écran Illustrateurs.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const catalog = JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8"));
const data = JSON.parse(fs.readFileSync("dist/data/illustrators.json", "utf8"));
const known = new Set(catalog.cards.map((c) => c.id));
const names = new Set(),
  seen = new Set();
assert(Array.isArray(data.illustrators) && data.illustrators.length > 300);
for (const entry of data.illustrators) {
  assert.equal(typeof entry.name, "string");
  assert(entry.name.trim(), "nom vide");
  const key = entry.name.toLocaleLowerCase("fr").replace(/[\W_]+/gu, "");
  assert(!names.has(key), "illustrateur en double : " + entry.name);
  names.add(key);
  assert(entry.cards.length > 0, "illustrateur sans carte : " + entry.name);
  for (const id of entry.cards) {
    assert(known.has(id), "carte absente du catalogue : " + id);
    assert(!seen.has(id), "carte attribuée deux fois : " + id);
    seen.add(id);
  }
}
assert(seen.size / known.size > 0.9, "moins de 90 % des cartes attribuées");
const script = fs.readFileSync("dist/js/catalog/illustrators.js", "utf8");
assert.match(script, /data\/illustrators\.json/);
console.log(
  `PASS: illustrateurs — ${data.illustrators.length} noms uniques, ${seen.size} cartes du catalogue, aucune en double.`,
);
