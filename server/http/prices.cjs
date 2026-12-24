const fs = require("node:fs");
const path = require("node:path");
const { Router } = require("express");
const { HttpError } = require("../security.cjs");
const { catalogId } = require("../collection-validation.cjs");
const {
  marketUnitValue,
  sealedUnitValue,
} = require("../../dist/js/collection/valuation-core.js");

// Cotes officielles de Cardmarket : le fichier quotidien de tous les prix Pokémon
// (price_guide_6.json), téléchargé par le serveur et gardé en mémoire. Chaque carte du
// catalogue porte son numéro de produit Cardmarket (champ « cm » de catalog.json).
const GUIDE_URL =
    "https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json",
  // Cardmarket publie le fichier une fois par jour (vers 2 h 45, heure de Paris) :
  // vérifier chaque heure le récupère au plus tard une heure après.
  REFRESH = 60 * 60 * 1000,
  RETRY = 10 * 60 * 1000,
  MAX_IDS = 100;

const number = (value) =>
  Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;

// Produits scellés (boosters, displays, coffrets) : catalogue/import-scelle.py.
const SEALED_ID = /^sc-\d{1,9}$/;

// Une ligne du fichier Cardmarket → la cote utilisée par l'appli.
// Les champs « -holo » de Cardmarket sont les prix des versions Reverse.
function pickPrice(entry, updated = null) {
  if (!entry) return null;
  const price = {
    trend: number(entry.trend),
    avg: number(entry.avg),
    low: number(entry.low),
    avg1: number(entry.avg1),
    avg7: number(entry.avg7),
    avg30: number(entry.avg30),
    trendHolo: number(entry["trend-holo"]),
    lowHolo: number(entry["low-holo"]),
    avg1Holo: number(entry["avg1-holo"]),
    avg7Holo: number(entry["avg7-holo"]),
    avg30Holo: number(entry["avg30-holo"]),
    updated,
  };
  return Object.entries(price).some(
    ([key, value]) => key !== "updated" && value !== null,
  )
    ? price
    : null;
}

function catalogProducts(file) {
  const catalog = JSON.parse(fs.readFileSync(file, "utf8"));
  const products = new Map();
  for (const card of catalog.cards)
    if (Number.isInteger(card.cm)) products.set(card.id, card.cm);
  for (const [oldId, newId] of Object.entries(catalog.aliases || {}))
    if (products.has(newId)) products.set(oldId, products.get(newId));
  return products;
}

function sealedProducts(file) {
  const { products } = JSON.parse(fs.readFileSync(file, "utf8"));
  return new Map(products.map((product) => [product.id, product.cm]));
}

async function downloadGuide() {
  const response = await fetch(GUIDE_URL, {
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw Error("Fichier Cardmarket indisponible");
  return response.json();
}

function createPriceService({
  products = catalogProducts(
    path.join(__dirname, "../../dist/data/catalog.json"),
  ),
  sealed = sealedProducts(path.join(__dirname, "../../dist/data/scelle.json")),
  loadGuide = downloadGuide,
  now = Date.now,
} = {}) {
  let guide = null, // Map idProduct → cote
    guideDate = null, // date du fichier Cardmarket (createdAt)
    loadedAt = -Infinity,
    failedAt = -Infinity,
    loading = null;
  const wanted = new Set([...products.values(), ...sealed.values()]);
  const productOf = (id) => products.get(id) ?? sealed.get(id);
  function refresh() {
    loading ||= loadGuide()
      .then((data) => {
        const updated =
          typeof data?.createdAt === "string" ? data.createdAt : null;
        const next = new Map();
        for (const entry of data?.priceGuides || [])
          if (wanted.has(entry.idProduct))
            next.set(entry.idProduct, pickPrice(entry, updated));
        if (!next.size) throw Error("Fichier Cardmarket vide");
        guide = next;
        guideDate = updated;
        loadedAt = now();
      })
      .catch(() => {
        failedAt = now(); // on garde les cotes précédentes
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  }
  async function prices(ids) {
    const stale = now() - loadedAt > REFRESH && now() - failedAt > RETRY;
    if (!guide) {
      if (stale || loading) await refresh();
    } else if (stale) refresh(); // en arrière-plan : on répond avec les cotes actuelles
    if (!guide) throw new HttpError(503, "Cotes Cardmarket indisponibles.");
    const result = {};
    for (const id of ids) {
      const product = productOf(id);
      result[id] = product ? { ...(guide.get(product) || {}), product } : null;
      if (result[id] && result[id].trend === undefined) result[id] = null;
    }
    return result;
  }
  // Cote de toutes les cartes, pour trier une liste par prix (même calcul que
  // l'appli : une tendance absurde est remplacée par la moyenne 30 jours).
  async function trends() {
    await prices([]);
    const result = {};
    for (const [id, product] of products) {
      const value = marketUnitValue(guide.get(product));
      if (value) result[id] = value;
    }
    return result;
  }
  // Cotes déjà en mémoire, sans téléchargement (historique de la valeur).
  // null tant que le fichier Cardmarket n'a pas été chargé.
  function current() {
    if (!guide) return null;
    const table = guide;
    return {
      updated: guideDate,
      priceOf: (cardId) => {
        const product = productOf(cardId);
        return product ? table.get(product) || null : null;
      },
      // Numéro Cardmarket → cote en centimes, pour l'historique du scellé.
      sealedQuotes: () => {
        const quotes = {};
        for (const product of sealed.values()) {
          const value = sealedUnitValue(table.get(product));
          if (value) quotes[product] = Math.round(value * 100);
        }
        return quotes;
      },
    };
  }
  return { prices, trends, refresh, current, loaded: () => !!guide };
}

function priceRoutes(session, service = createPriceService(), history = null) {
  const router = Router();
  // Courbe d'un produit scellé : les cotes notées chaque jour par DexVault.
  router.get("/scelle/:id", session.requireAccount, async (req, res) => {
    if (!SEALED_ID.test(req.params.id))
      throw new HttpError(400, "Produit non valide.");
    res.set("Cache-Control", "private, max-age=600");
    res.json({
      points: history
        ? await history.readSealedQuotes(req.params.id.slice(3))
        : [],
    });
  });
  router.get("/all", session.requireAccount, async (req, res) => {
    res.set("Cache-Control", "private, max-age=3600");
    res.json({ trends: await service.trends() });
  });
  router.get("/", session.requireAccount, async (req, res) => {
    const raw = typeof req.query.ids === "string" ? req.query.ids : "";
    const ids = [...new Set(raw.split(",").filter(Boolean))];
    if (!ids.length || ids.length > MAX_IDS || !ids.every(catalogId))
      throw new HttpError(400, "Liste de cartes non valide.");
    res.set("Cache-Control", "private, max-age=600");
    res.json({ prices: await service.prices(ids) });
  });
  return router;
}

module.exports = {
  priceRoutes,
  createPriceService,
  pickPrice,
  catalogProducts,
  sealedProducts,
  SEALED_ID,
  MAX_IDS,
};
