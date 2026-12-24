const filters = require("../dist/js/catalog/filters.js");
const {
  badgeMetrics,
  badgeEntries,
} = require("../dist/js/collection/badges.js");
const {
  recordUnitValue,
  valueTotals,
} = require("../dist/js/collection/valuation-core.js");

let index;
function catalogIndex() {
  if (index) return index;
  const { cards, sets } = require("../dist/data/catalog.json");
  filters.indexRarities(cards);
  index = {
    ...filters,
    byCard: new Map(cards.map((c) => [c.id, c])),
    bySet: new Map(filters.groupCatalogueSets(sets).map((s) => [s.id, s])),
  };
  return index;
}

// Les annonces du client ne sont que des demandes. Le serveur vérifie
// chaque seuil sur le dernier état enregistré dans la même transaction.
// minTier : premier niveau de badge de famille vérifié (2 = Or pour les
// titres du Dressing, 0 = Bronze pour l'XP des niveaux).
function verifiedKeys(keys, source, priceOf = () => null, minTier = 2) {
  if (!source) return [];
  const catalog = catalogIndex();
  const cards = source.cards.filter((c) => catalog.byCard.has(c.cardId));
  const records = new Set(cards.map((c) => c.id));
  const metrics = badgeMetrics({
    catalog,
    cards,
    binders: source.binders.map((b) => ({
      capacity: b.pageSize * b.pageCount,
      filled: b.slots.filter((s) => records.has(s?.recordId)).length,
    })),
    filed: cards.reduce((n, c) => n + (c.binder ? c.qty : 0), 0),
    wished: source.wishes.flatMap((w) =>
      (w.entries || []).map((e) => e.cardId),
    ),
    value: valueTotals(cards, priceOf).value,
    topValue: cards.reduce(
      (n, c) => Math.max(n, recordUnitValue(c, priceOf) ?? 0),
      0,
    ),
  });
  const allowed = new Set();
  for (const entry of badgeEntries(metrics)) {
    if (entry.found) allowed.add(entry.key);
    if (entry.kind === "family" && entry.tier >= minTier)
      for (let tier = minTier; tier <= entry.tier; tier++)
        allowed.add(entry.key + ":" + tier);
  }
  for (const [id, count] of metrics.sets) {
    const total = catalog.bySet.get(id)?.available;
    if (total && count >= total) allowed.add("s:" + id);
  }
  return keys.filter((key) => allowed.has(key));
}
module.exports = { verifiedKeys };
