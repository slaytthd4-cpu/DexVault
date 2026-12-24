const cardNumberOrder = new Intl.Collator("fr", {
  numeric: true,
  sensitivity: "base",
});
function compareCardNumbers(a, b) {
  const x = String(a.localId || ""),
    y = String(b.localId || "");
  const nx = /^\d/.test(x),
    ny = /^\d/.test(y);
  return (
    (nx === ny ? 0 : nx ? -1 : 1) ||
    cardNumberOrder.compare(x, y) ||
    cardNumberOrder.compare(a.id, b.id)
  );
}
function sortCatalogueCards() {
  // Les extensions japonaises après les françaises, puis les plus récentes.
  catalog.sets.sort(
    (a, b) =>
      Number(isJapanese(a)) - Number(isJapanese(b)) ||
      (Date.parse(b.releaseDate) || 0) - (Date.parse(a.releaseDate) || 0),
  );
  const order = new Map(catalog.sets.map((s, i) => [s.id, i]));
  // Calculer une fois les clés, plutôt qu'à chaque comparaison du tri.
  catalog.cards = catalog.cards
    .map((card) => ({
      card,
      rank: order.get(catalogSetId(card.setId)) ?? Infinity,
      subset: Number(cardSection(card) === "subset"),
    }))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.subset - b.subset ||
        compareCardNumbers(a.card, b.card),
    )
    .map(({ card }) => card);
}
function setLogo(s) {
  if (!s) return "";
  if (isJapanese(s))
    return `<span class="set-logo set-logo-ja" aria-hidden="true"><span>${esc(s.abbr)}</span></span>`;
  const code = setLogos[s.id],
    url = code
      ? `assets/set-logos/${code}.png`
      : s.logo
        ? s.logo + ".webp"
        : "";
  return `<span class="set-logo" aria-hidden="true">${url ? `<img src="${esc(url)}" alt="" loading="lazy" data-on-error="fallback">` : ""}<span ${url ? "hidden" : ""}>${esc(code || imageMap[s.id] || s.id.toUpperCase())}</span></span>`;
}
const collectionBlockOrder = [
  "Méga-Évolution",
  "Écarlate et Violet",
  "Épée et Bouclier",
  "Soleil et Lune",
  "XY",
  "Noir et Blanc",
  "Appel des légendes",
  "HeartGold SoulSilver",
  "Platine",
  "Diamant et Perle",
  "EX",
  "Wizards",
  "Promos",
  "Ligue Pokémon",
  "Jumbos",
  "Kit du Dresseur",
  "World Championships",
  "McDonald's",
  "Divers",
  "Japon · Écarlate et Violet",
  "Japon · Épée et Bouclier",
];
const cardsBySeries = new Map();
async function loadCatalog() {
  loadError = false;
  ready = false;
  render();
  try {
    const r = await fetch("data/catalog.json", {
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw Error();
    catalog = await r.json();
    if (!Array.isArray(catalog.cards) || !Array.isArray(catalog.sets))
      throw Error();
    catalog.sets = groupCatalogueSets(catalog.sets);
    indexTypes(catalog.cards);
    indexRarities(catalog.cards);
    sortCatalogueCards();
    byCard = new Map();
    cardsBySeries.clear();
    for (const card of catalog.cards) {
      byCard.set(card.id, card);
      const id = catalogSetId(card.setId);
      if (!cardsBySeries.has(id)) cardsBySeries.set(id, []);
      cardsBySeries.get(id).push(card);
    }
    bySet = new Map(catalog.sets.map((s) => [s.id, s]));
    ready = true;
  } catch {
    loadError = true;
  }
  render();
}
