/**
 * Calcul de la valeur, partagé par l'appli (value.js) et par le serveur
 * (historique de la valeur, server/value-history.cjs) : les deux donnent
 * exactement le même résultat.
 *
 * - Valeur saisie à la main dans l'exemplaire : prioritaire.
 * - Sinon cote Cardmarket : prix Reverse (champs « -holo ») pour une version
 *   Reverse. C'est la tendance, puis la moyenne 30 jours, puis 7 jours.
 * - La tendance de Cardmarket est parfois absurde (0,02 € pour une carte à
 *   50 €) : à plus du double ou à moins de la moitié de la moyenne 30 jours,
 *   c'est cette moyenne qui sert de cote (steadyPrice).
 * - Pas de cote : l'exemplaire n'est pas compté (jamais de fausse valeur).
 *
 * Scellé (boosters, displays, coffrets) : Cardmarket ne donne que la tendance,
 * le prix moyen et le prix le plus bas. La tendance sert de cote, sauf si elle
 * s'écarte de plus du double du prix moyen : c'est alors le prix du milieu des
 * trois. Un produit ouvert ne vaut plus le prix du neuf : il n'est pas compté.
 */
const TREND_MAX_GAP = 2;
function trendIsSound(trend, avg30) {
  if (!trend) return false;
  if (!avg30) return true;
  return Math.max(trend / avg30, avg30 / trend) <= TREND_MAX_GAP;
}
function steadyPrice(trend, avg30, avg7) {
  if (trendIsSound(trend, avg30)) return trend;
  return avg30 || avg7 || null;
}

function marketUnitValue(price, reverse = false) {
  if (!price) return null;
  const holo =
    reverse && steadyPrice(price.trendHolo, price.avg30Holo, price.avg7Holo);
  return holo || steadyPrice(price.trend, price.avg30, price.avg7);
}

// priceOf(cardId) → cote Cardmarket de la carte (objet du serveur) ou null.
function recordUnitValue(record, priceOf) {
  const details = record.details || {};
  if (Number.isInteger(details.estimatedValueCents))
    return details.estimatedValueCents / 100;
  if (!record.cardId) return null;
  return marketUnitValue(
    priceOf(record.cardId),
    /reverse/i.test(record.variant || ""),
  );
}

// Totaux d'une liste d'exemplaires : valeur (en euros), exemplaires évalués
// ou non. Les montants sont additionnés en centimes pour éviter les arrondis.
function valueTotals(records, priceOf) {
  let cents = 0,
    valued = 0,
    unvalued = 0;
  for (const record of records) {
    const qty = Number(record.qty || 1);
    const unit = recordUnitValue(record, priceOf);
    if (unit === null) unvalued += qty;
    else {
      cents += Math.round(unit * 100) * qty;
      valued += qty;
    }
  }
  return {
    value: cents / 100,
    cents,
    valued,
    unvalued,
    copies: valued + unvalued,
  };
}

function sealedUnitValue(price) {
  if (!price) return null;
  const { trend, avg, low } = price;
  if (!trend || !avg) return trend || avg || null;
  if (trendIsSound(trend, avg)) return trend;
  return low ? [trend, avg, low].sort((a, b) => a - b)[1] : avg;
}

// Total des produits scellés d'une collection (state.sealed), en centimes.
function sealedTotals(records, priceOf) {
  let cents = 0,
    copies = 0,
    unvalued = 0;
  for (const record of records || []) {
    const qty = Number(record.qty || 1);
    copies += qty;
    const unit =
      record.state === "ouvert"
        ? null
        : sealedUnitValue(priceOf(record.productId));
    if (unit === null) unvalued += qty;
    else cents += Math.round(unit * 100) * qty;
  }
  return { cents, value: cents / 100, copies, unvalued };
}

if (typeof module !== "undefined")
  module.exports = {
    marketUnitValue,
    recordUnitValue,
    sealedTotals,
    sealedUnitValue,
    trendIsSound,
    valueTotals,
  };
