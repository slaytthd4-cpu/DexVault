const fs = require("node:fs"),
  assert = require("node:assert/strict");
const catalog = JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8"));
assert.equal(
  new Set(catalog.cards.map((c) => c.id)).size,
  catalog.cards.length,
);
for (const set of catalog.sets)
  assert.equal(
    set.available,
    catalog.cards.filter((c) => c.setId === set.id).length,
  );
assert.equal(
  catalog.cards.filter(
    (c) => c.setId === "2018sm-fr" && c.name === "Passerouge",
  ).length,
  1,
);
assert.equal(
  catalog.cards.filter((c) => c.setId === "2018sm-fr" && c.name === "Ponchiot")
    .length,
  1,
);
assert.equal(
  catalog.cards.filter(
    (c) => c.setId === "2019sm-fr" && c.name === "Taupiqueur d'Alola",
  ).length,
  2,
);
assert.equal(
  catalog.cards.filter(
    (c) => c.lang !== "ja" && (c.imageUnavailable || (!c.image && !c.scanUrl)),
  ).length,
  1,
);
console.log(
  "PASS: catalogue — identifiants uniques, comptes par extension, Passerouge/Ponchiot/Taupiqueur corrigés, une seule image française manquante.",
);
