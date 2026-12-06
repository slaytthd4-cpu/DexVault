/**
 * Calcul de la valeur, partagé par l'appli (value.js) et par le serveur
 * (historique de la valeur, server/value-history.cjs) : les deux donnent
 * exactement le même résultat.
 *
 * - Valeur saisie à la main dans l'exemplaire : prioritaire.
 * - Sinon cote Cardmarket : prix Reverse (« trend-holo ») pour une version
 *   Reverse, sinon tendance, puis moyenne 30 jours, puis 7 jours.
 * - Pas de cote : l'exemplaire n'est pas compté (jamais de fausse valeur).
 */
function marketUnitValue(price, reverse = false) {
  if (!price) return null;
  if (reverse && price.trendHolo) return price.trendHolo;
  return price.trend ?? price.avg30 ?? price.avg7 ?? null;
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

if (typeof module !== "undefined")
  module.exports = { marketUnitValue, recordUnitValue, valueTotals };
