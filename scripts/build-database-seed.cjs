// Génère un import reproductible sans modifier les fichiers du site.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const catalog = JSON.parse(
  fs.readFileSync(path.join(root, "dist/data/catalog.json"), "utf8"),
);
// Les tables SQL du catalogue sont limitées au français (001_initial.sql) et ne
// servent pas aux collections : les cartes japonaises n'y vont pas.
for (const key of ["sets", "cards"])
  catalog[key] = catalog[key].filter((x) => x.lang !== "ja");
const quote = (value) => {
  if (value == null) return "NULL";
  const s = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (s.includes("\0")) throw Error("Caractère nul dans le catalogue");
  return "'" + s.replaceAll("'", "''") + "'";
};
const setIds = new Set(catalog.sets.map((s) => s.id));
const cardIds = new Set(catalog.cards.map((c) => c.id));
if (
  setIds.size !== catalog.sets.length ||
  cardIds.size !== catalog.cards.length
)
  throw Error("Identifiants en double");
const lines = [
  "-- Catalogue MyVault ; données publiques uniquement. Aucune variante inventée.",
  "BEGIN;",
  "SET LOCAL standard_conforming_strings = on;",
];
function inserts(table, columns, rows, conflict, update) {
  for (let i = 0; i < rows.length; i += 100) {
    lines.push(
      `INSERT INTO myvault.${table} (${columns.join(",")}) VALUES\n` +
        rows
          .slice(i, i + 100)
          .map((row) => "(" + row.map(quote).join(",") + ")")
          .join(",\n") +
        `\nON CONFLICT (${conflict}) DO UPDATE SET ` +
        update.map((k) => `${k}=EXCLUDED.${k}`).join(",") +
        ";",
    );
  }
}
inserts(
  "catalog_sets",
  ["id", "name", "series_id", "series_name", "release_date", "source"],
  catalog.sets.map((s) => [
    s.id,
    s.name,
    s.serie?.id,
    s.serie?.name,
    s.releaseDate || null,
    s,
  ]),
  "id",
  ["name", "series_id", "series_name", "release_date", "source"],
);
inserts(
  "catalog_cards",
  ["id", "set_id", "local_number", "name", "source"],
  catalog.cards.map((c) => {
    if (!setIds.has(c.setId)) throw Error("Extension inconnue: " + c.id);
    return [c.id, c.setId, c.localId, c.name, c];
  }),
  "id",
  ["set_id", "local_number", "name", "source"],
);
const aliases = Object.entries(catalog.aliases || {});
for (const [old, target] of aliases)
  if (old === target || !cardIds.has(target))
    throw Error("Alias invalide: " + old);
if (aliases.length)
  inserts("catalog_aliases", ["old_id", "card_id"], aliases, "old_id", [
    "card_id",
  ]);
lines.push("COMMIT;", "");
const dest = path.join(root, "database/seeds/002_catalog.sql");
fs.writeFileSync(dest, lines.join("\n"));
console.log(
  `Catalogue SQL : ${catalog.sets.length} extensions, ${catalog.cards.length} références, ${aliases.length} alias. Aucune donnée de compte.`,
);
