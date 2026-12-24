// Cotes (serveur) et valeur de la collection (interface), sans appeler TCGdex.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  express = require("express");
const {
  createPriceService,
  pickPrice,
  priceRoutes,
  catalogProducts,
} = require("../server/http/prices.cjs");

(async () => {
  // --- Lecture d'une ligne du fichier Cardmarket -----------------------
  const line = {
    idProduct: 733601,
    trend: 7.861,
    avg7: 8.07,
    avg30: 0,
    "trend-holo": 2.5,
    "avg7-holo": null,
  };
  const picked = pickPrice(line, "2026-11-19");
  assert.equal(picked.trend, 7.86);
  assert.equal(picked.avg7, 8.07);
  assert.equal(picked.avg30, null, "0 = pas de cote");
  assert.equal(picked.trendHolo, 2.5);
  assert.equal(picked.updated, "2026-11-19");
  assert.equal(pickPrice(null), null);
  assert.equal(pickPrice({ idProduct: 1, trend: 0 }), null);

  // --- Le vrai catalogue porte les numéros Cardmarket ---------------------
  const products = catalogProducts("dist/data/catalog.json");
  assert(products.size > 20100, "plus de 20 100 cartes liées à Cardmarket");
  assert.equal(products.get("sv03.5-006"), 733601);
  // Chaque version d'une carte a son propre produit (jamais le prix d'une autre version).
  const owners = new Map();
  for (const [cardId, product] of products) {
    if (cardId === "2018sm-fr-38") continue; // ancien identifiant, alias de 2018sm-fr-39
    assert(
      !owners.has(product),
      `${cardId} et ${owners.get(product)} partagent un produit`,
    );
    owners.set(product, cardId);
  }
  assert.equal(products.get("me06-084"), 918912, "Méga-Rayquaza-ex normale");
  // Liens corrigés le 23/12/2026 (catalogue/HISTORIQUE.md) : ils doivent rester.
  for (const [id, product] of [
    ["ecard2-41", 275113], // Noctali normal, pas la H29 à 1 000 €
    ["ecard2-H29", 275070],
    ["col1-12", 279655], // Kyogre normal, pas le brillant SL6
    ["col1-SL6", 279638],
    ["sm12-66", 407979], // Pikachu simple, pas l'illustration spéciale
    ["sm12-241", 398534],
    ["sm115-9", 394737], // Dracaufeu-GX, pas le SV49
    ["xyp-XY20", 281310], // promo française, pas la japonaise
    ["ex12-90", 276967], // Regice ☆ : n'avait pas de cote
  ])
    assert.equal(products.get(id), product, id);
  assert.equal(
    products.get("me06-138"),
    918982,
    "Méga-Rayquaza-ex illustration spéciale",
  );

  // --- Fichier Cardmarket : chargé une fois, renouvelé, panne tolérée -----
  let downloads = 0,
    clock = 0,
    broken = false;
  const service = createPriceService({
    products: new Map([
      ["sv01-001", 10],
      ["exu-!", 20],
      ["sans-cote-1", 30],
    ]),
    now: () => clock,
    loadGuide: async () => {
      downloads++;
      if (broken) throw Error("panne");
      return {
        createdAt: "2026-11-19T02:48:38+0100",
        priceGuides: [
          { idProduct: 10, trend: 2 + downloads, "trend-holo": 5 },
          { idProduct: 20, trend: 1.5 },
          { idProduct: 30, trend: 0 },
          { idProduct: 999, trend: 50 },
        ],
      };
    },
  });
  const first = await service.prices([
    "sv01-001",
    "exu-!",
    "sans-cote-1",
    "x-1",
  ]);
  assert.equal(first["sv01-001"].trend, 3);
  assert.equal(first["sv01-001"].trendHolo, 5);
  assert.equal(first["sv01-001"].product, 10);
  assert.equal(first["exu-!"].trend, 1.5);
  assert.equal(first["sans-cote-1"], null, "produit sans cote");
  assert.equal(first["x-1"], null, "carte non liée à Cardmarket");
  await Promise.all([service.prices(["sv01-001"]), service.prices(["exu-!"])]);
  assert.equal(downloads, 1, "fichier gardé en mémoire");
  clock += 7 * 60 * 60 * 1000;
  broken = true;
  const stale = await service.prices(["sv01-001"]);
  assert.equal(
    stale["sv01-001"].trend,
    3,
    "cotes précédentes pendant le renouvellement",
  );
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(downloads, 2, "renouvellement tenté en arrière-plan");
  broken = false;
  clock += 11 * 60 * 1000;
  await service.prices(["sv01-001"]);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((await service.prices(["sv01-001"]))["sv01-001"].trend, 5);
  const down = createPriceService({
    products: new Map(),
    loadGuide: async () => {
      throw Error("panne");
    },
  });
  await assert.rejects(down.prices(["sv01-001"]), /indisponibles/);

  // --- Route : compte requis, liste validée ----------------------------
  const app = express();
  let logged = true;
  app.use(
    "/api/prices",
    priceRoutes(
      {
        requireAccount: (req, res, next) =>
          logged ? next() : res.status(401).end(),
      },
      createPriceService({
        products: new Map([["sv03.5-001", 1]]),
        loadGuide: async () => ({ priceGuides: [{ idProduct: 1, trend: 5 }] }),
      }),
    ),
  );
  app.use((err, req, res, next) => res.status(err.status || 500).end());
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/prices`;
  // Les identifiants sont encodés comme le fait l’interface (exu-%3F → exu-%253F).
  const ok = await fetch(
    base +
      "?ids=" +
      ["sv03.5-001", "exu-%3F"].map(encodeURIComponent).join(","),
  );
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.prices["sv03.5-001"].trend, 5);
  assert.equal(body.prices["exu-%3F"], null);
  for (const bad of ["", "?ids=", "?ids=../etc", "?ids=a%20b"])
    assert.equal((await fetch(base + bad)).status, 400, bad);
  const many = Array.from({ length: 101 }, (_, i) => "sv01-" + i).join(",");
  assert.equal((await fetch(base + "?ids=" + many)).status, 400);
  const all = await fetch(base + "/all");
  assert.equal(all.status, 200);
  assert.deepEqual((await all.json()).trends, { "sv03.5-001": 5 });
  // Courbe d'un produit scellé (détails : test-scelle.cjs).
  assert.deepEqual(await (await fetch(base + "/scelle/sc-1")).json(), {
    points: [],
  });
  assert.equal((await fetch(base + "/scelle/sv01-001")).status, 400);
  logged = false;
  assert.equal((await fetch(base + "/scelle/sc-1")).status, 401);
  assert.equal((await fetch(base + "?ids=sv01-001")).status, 401);
  assert.equal((await fetch(base + "/all")).status, 401);
  server.close();

  // --- Valeur de la collection (interface) ------------------------------
  const ctx = {
    state: { cards: [] },
    byCard: new Map([
      ["c1", { id: "c1", setId: "s1" }],
      ["c2", { id: "c2", setId: "s2" }],
    ]),
    catalogSetId: (id) => id,
    Intl,
    Map,
    Set,
  };
  vm.createContext(ctx);
  vm.runInContext(
    fs.readFileSync("dist/js/collection/valuation-core.js", "utf8") +
      fs.readFileSync("dist/js/collection/value.js", "utf8") +
      ";this.marketPrices = marketPrices;",
    ctx,
  );
  ctx.marketPrices.set("c1", { trend: 10, trendHolo: 25 });
  ctx.marketPrices.set("c2", null);
  // Tendance absurde de Cardmarket : la moyenne 30 jours la remplace.
  const unit = (price, reverse) => ctx.marketUnitValue(price, reverse);
  assert.equal(unit({ trend: 0.02, avg7: 16.83, avg30: 51 }), 51);
  assert.equal(unit({ trend: 16, avg30: 4.88 }), 4.88);
  assert.equal(unit({ trend: 60, avg30: 40 }), 60, "écart normal : tendance");
  assert.equal(unit({ trend: 3 }), 3, "pas de moyenne : tendance");
  assert.equal(unit({ trend: null, avg30: null, avg7: 2 }), 2);
  assert.equal(unit({ trend: null, avg30: null, avg7: null }), null);
  assert.equal(
    unit({ trend: 5, trendHolo: 0.02, avg30Holo: 9 }, true),
    9,
    "même règle pour le prix Reverse",
  );
  assert.equal(unit({ trend: 5, trendHolo: null }, true), 5);
  const records = [
    { id: "a", cardId: "c1", qty: 2, variant: "Normale" },
    {
      id: "b",
      cardId: "c1",
      qty: 1,
      variant: "Reverse",
      details: { purchasePriceCents: 1500 },
    },
    {
      id: "c",
      cardId: "c2",
      qty: 1,
      details: { estimatedValueCents: 4000, purchasePriceCents: 5000 },
    },
    { id: "d", cardId: "c2", qty: 3 },
    { id: "m", name: "Manuelle", qty: 1 },
  ];
  const v = ctx.collectionValuation(records);
  assert.equal(v.value, 2 * 10 + 25 + 40, "cote, cote reverse, valeur saisie");
  assert.equal(v.valued, 4);
  assert.equal(v.unvalued, 4, "sans cote : 3 × c2 et la fiche manuelle");
  assert.equal(v.spent, 15 + 50);
  assert.equal(v.spentValue, 25 + 40);
  assert.equal(v.withPurchase, 2);
  assert.equal(v.cards.get("c1").value, 45);
  assert.equal(v.cards.get("c1").qty, 3);
  assert.equal(v.sets.get("s1"), 45);
  assert.equal(v.sets.get("s2"), 40);
  // Valeur d'un classeur : seulement ses cartes.
  ctx.state.cards = [
    { id: "x", cardId: "c1", qty: 2, binder: "b1" },
    { id: "y", cardId: "c1", qty: 1, binder: "b2", variant: "Reverse" },
    { id: "z", cardId: "c1", qty: 5, binder: "" },
  ];
  assert.equal(ctx.binderValue("b1"), 20);
  assert.equal(ctx.binderValue("b2"), 25);
  assert.equal(ctx.binderValue("b3"), 0);

  // Requêtes partagées, maximum de trois lots, taille limitée et reprise.
  let active = 0,
    peak = 0,
    brokenClient = false;
  const requested = new Map();
  ctx.AbortSignal = AbortSignal;
  ctx.fetch = async (url) => {
    const ids = new URL(url, "https://test.invalid").searchParams
      .get("ids")
      .split(",");
    assert(ids.length <= 100);
    active++;
    peak = Math.max(peak, active);
    for (const id of ids) requested.set(id, (requested.get(id) || 0) + 1);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    return {
      ok: !brokenClient,
      json: async () => ({
        prices: Object.fromEntries(ids.map((id) => [id, { trend: 7 }])),
      }),
    };
  };
  const lots = Array.from({ length: 450 }, (_, i) => "perf-" + i);
  const progress = [];
  const [firstLoad, overlapping] = await Promise.all([
    ctx.loadMarketPrices(lots, (done, total) => progress.push([done, total])),
    ctx.loadMarketPrices(lots.slice(50, 300)),
  ]);
  assert(firstLoad && overlapping);
  assert.equal(peak, 3);
  assert.equal(requested.size, 450);
  assert([...requested.values()].every((n) => n === 1));
  assert.deepEqual(progress.at(-1), [450, 450]);
  assert(progress.length <= 6, "une mise à jour de progression par lot");
  assert.equal(ctx.marketPrices.get("perf-449").trend, 7);
  assert(await ctx.loadMarketPrices(lots));
  assert(
    [...requested.values()].every((n) => n === 1),
    "cache réutilisé",
  );
  brokenClient = true;
  assert.equal(await ctx.loadMarketPrices(["retry-price"]), false);
  assert(!ctx.marketPrices.has("retry-price"));
  brokenClient = false;
  assert(await ctx.loadMarketPrices(["retry-price"]));
  assert.equal(requested.get("retry-price"), 2);
  console.log(
    "PASS: prix — trois requêtes simultanées au plus, aucun doublon, progression et reprise après échec.",
  );

  {
    const ids = JSON.parse(
      fs.readFileSync("catalogue/cardmarket-ids.json", "utf8"),
    );
    const cards = new Map(
      JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8")).cards.map(
        (c) => [c.id, c],
      ),
    );
    // Liens faux retirés en novembre, remplacés depuis par le bon produit.
    for (const [id, product] of [
      ["xyp-XY101", 289821],
      ["ex4-9", 275986],
      ["pl3-9", 278700],
      ["tk-hs-g-2", 279126],
    ]) {
      assert.equal(ids[id], product, "bon produit : " + id);
      assert.equal(cards.get(id).cm, product, "bon produit : " + id);
    }
    // Aucun produit certain : pas de prix plutôt qu'un prix faux.
    assert.equal(ids["xyp-XY66"], null);
    assert.equal(cards.get("xyp-XY66").cm, undefined);
  }
  console.log(
    "PASS: cotes — fichier officiel Cardmarket (lecture, numéros du catalogue, mémoire, renouvellement, panne), route protégée et validée ; valeur de la collection (cote, reverse, valeur saisie prioritaire, dépensé, plus-value, par carte, extension et classeur).",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
