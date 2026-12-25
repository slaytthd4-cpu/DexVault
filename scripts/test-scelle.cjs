// Rubrique « Scellé » : liste des produits, vérification de la collection,
// valeur, cotes notées chaque jour et accès réservé aux comptes.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const {
  sealedTotals,
  sealedUnitValue,
} = require("../dist/js/collection/valuation-core.js");
const { validateCollection } = require("../server/collection-validation.cjs");
const { createPriceService } = require("../server/http/prices.cjs");
const { createValueHistory } = require("../server/value-history.cjs");

(async () => {
  // --- Liste des produits ---
  const data = JSON.parse(fs.readFileSync("dist/data/scelle.json", "utf8"));
  const catalog = JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8"));
  const sets = new Set(catalog.sets.map((s) => s.id));
  const source = fs.readFileSync("dist/js/collection/scelle.js", "utf8");
  const shown = new Set(
    [...source.matchAll(/\["\w+", "[^"]+", \[([^\]]+)\]\]/g)].flatMap((m) =>
      JSON.parse(`[${m[1]}]`),
    ),
  );
  assert(data.products.length > 2000, "plus de 2 000 produits");
  const ids = new Set(),
    names = new Set();
  for (const p of data.products) {
    assert.equal(p.id, "sc-" + p.cm);
    assert(!ids.has(p.id), p.id + " en double");
    ids.add(p.id);
    assert(sets.has(p.set) || data.groups[p.set], p.id + " : série inconnue");
    assert(shown.has(p.type), p.id + " : type sans pastille");
    const name = p.set + "|" + p.name;
    assert(!names.has(name), name + " en double");
    names.add(name);
    // Numéro de la photo TCGplayer (catalogue/photos-scelle.py), facultatif.
    assert(p.tcg === undefined || Number.isInteger(p.tcg), p.id + " : photo");
    // Aucun nom anglais : ces mots ne restent jamais après la traduction.
    assert(
      !/\b(Elite Trainer|Booster Box|Theme Deck|Checklane|Collection Box|Pack)\b/.test(
        p.name,
      ),
      p.name,
    );
  }
  assert(
    data.products.filter((p) => p.tcg).length > data.products.length * 0.75,
    "la plupart des produits ont leur photo",
  );
  const find = (set, name) =>
    data.products.find((p) => p.set === set && p.name === name);
  assert.equal(find("me06", "Display 36 boosters").boosters, 36);
  assert.equal(find("sv03.5", "Coffret Dresseur d’élite").boosters, 9);

  // --- Collection enregistrée ---
  const base = () => ({ cards: [], binders: [], wishes: [], lists: [] });
  const record = (extra = {}) => ({
    id: "a1",
    productId: "sc-10",
    qty: 2,
    state: "scelle",
    language: "fr",
    ...extra,
  });
  validateCollection(base()); // les collections d'avant restent valables
  validateCollection({
    ...base(),
    sealed: [
      record({
        details: { purchasePriceCents: 5999, purchaseDate: "2026-10-06" },
      }),
      record({ id: "a2", state: "ouvert", language: "ja" }),
    ],
    sealedWishes: ["sc-10", "sc-11"],
  });
  for (const bad of [
    { sealed: {} },
    { sealed: null },
    { sealed: [record({ productId: "sv01-001" })] },
    { sealed: [record({ productId: 'sc-1"><b>' })] },
    { sealed: [record({ qty: 0 })] },
    { sealed: [record({ qty: 1.5 })] },
    { sealed: [record({ state: "neuf" })] },
    { sealed: [record({ language: "de" })] },
    { sealed: [record(), record()] },
    { sealed: [record({ details: { purchasePriceCents: -1 } })] },
    { sealedWishes: ["sc-10", "sc-10"] },
    { sealedWishes: [10] },
  ])
    assert.throws(
      () => validateCollection({ ...base(), ...bad }),
      /non valides/,
      JSON.stringify(bad),
    );

  // --- Cote d'un produit ---
  assert.equal(sealedUnitValue(null), null);
  assert.equal(sealedUnitValue({ trend: 60, avg: 70, low: 40 }), 60);
  assert.equal(sealedUnitValue({ trend: null, avg: 70, low: 40 }), 70);
  assert.equal(sealedUnitValue({ trend: null, avg: null, low: 40 }), null);
  // Tendance absurde : le prix du milieu, ou le prix moyen seul.
  assert.equal(sealedUnitValue({ trend: 289, avg: 90, low: 144 }), 144);
  assert.equal(sealedUnitValue({ trend: 10, avg: 400, low: null }), 400);
  const prices = { "sc-10": { trend: 60.55, avg: 61 } };
  const priceOf = (id) => prices[id] || null;
  assert.deepEqual(
    sealedTotals(
      [
        record(),
        record({ state: "abime", qty: 1 }),
        record({ state: "ouvert", qty: 5 }),
        record({ productId: "sc-99", qty: 3 }),
      ],
      priceOf,
    ),
    { cents: 18165, value: 181.65, copies: 11, unvalued: 8 },
  );
  assert.equal(sealedTotals(undefined, priceOf).cents, 0);

  // --- Service des cotes et historique ---
  const db = new PGlite();
  await db.exec(`CREATE ROLE myvault_authapp NOLOGIN;
    CREATE SCHEMA myvault; GRANT USAGE ON SCHEMA myvault TO myvault_authapp;
    CREATE TABLE myvault.schema_migrations(version integer PRIMARY KEY);
    CREATE TABLE myvault.users(id uuid);
    GRANT SELECT ON myvault.users TO myvault_authapp;`);
  await db.exec(
    fs.readFileSync("database/migrations/050_cotes_scelle.sql", "utf8"),
  );
  await db.exec("SET ROLE myvault_authapp");
  let trend = 60.55,
    clock = 0,
    day = new Date("2026-12-24T10:00:00Z");
  const service = createPriceService({
    products: new Map([["sv01-001", 1]]),
    sealed: new Map([
      ["sc-10", 10],
      ["sc-11", 11],
    ]),
    now: () => clock,
    loadGuide: async () => ({
      createdAt: day.toISOString(),
      priceGuides: [
        { idProduct: 1, trend: 2 },
        { idProduct: 10, trend, avg: 61, low: 40 },
        { idProduct: 12, trend: 5 },
      ],
    }),
  });
  const answer = await service.prices(["sc-10", "sc-11", "sv01-001"]);
  assert.equal(answer["sc-10"].trend, 60.55);
  assert.equal(answer["sc-10"].low, 40);
  assert.equal(answer["sc-11"], null);
  assert.equal(answer["sv01-001"].trend, 2);
  assert.deepEqual(await service.trends(), { "sv01-001": 2 }, "cartes seules");
  assert.deepEqual(service.current().sealedQuotes(), { 10: 6055 });

  const history = createValueHistory(
    { query: (q, p) => db.query(q, p) },
    service,
    { now: () => day },
  );
  await history.recordAll();
  trend = 62;
  day = new Date("2026-12-25T10:00:00Z");
  clock += 2 * 60 * 60 * 1000;
  await service.refresh();
  await history.recordAll();
  await history.recordAll(); // même jour : rien de plus
  assert.deepEqual(await history.readSealedQuotes("10"), [
    { day: "2026-12-24", value: 60.55 },
    { day: "2026-12-25", value: 62 },
  ]);
  assert.deepEqual(await history.readSealedQuotes("11"), []);
  await assert.rejects(
    db.query("DELETE FROM myvault.sealed_quotes"),
    /permission denied/,
  );
  await db.close();
  console.log(
    `Scellé : ${data.products.length} produits, collection, valeur et courbe vérifiées.`,
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
