/**
 * Valeur de la collection : cotes Cardmarket (via le serveur, /api/prices) et
 * valeurs saisies à la main dans les exemplaires, qui restent prioritaires.
 */
const marketPrices = new Map(); // cardId → cote Cardmarket, ou null (pas de cote)
let marketPricesDown = false; // le serveur n'a pas pu fournir les cotes

// Les demandes concurrentes partagent les mêmes cotes en cours.
// Au plus trois lots réseau simultanés, 100 références par lot.
const priceInFlight = new Map();
const priceQueue = [];
let priceActive = 0;
function pumpPriceQueue() {
  while (priceActive < 3 && priceQueue.length) {
    const batch = priceQueue.splice(0, 100);
    priceActive++;
    (async () => {
      try {
        const response = await fetch(
          "/api/prices?ids=" +
            batch.map(({ id }) => encodeURIComponent(id)).join(","),
          { credentials: "same-origin", signal: AbortSignal.timeout(90000) },
        );
        if (!response.ok) throw Error();
        const { prices } = await response.json();
        if (!prices || typeof prices !== "object") throw Error();
        for (const { id } of batch) marketPrices.set(id, prices[id] ?? null);
        for (const item of batch) item.resolve(true);
      } catch {
        for (const item of batch) item.resolve(false);
      } finally {
        for (const { id } of batch) priceInFlight.delete(id);
        priceActive--;
        pumpPriceQueue();
      }
    })();
  }
}
async function loadMarketPrices(ids, onProgress = () => {}) {
  const all = [...new Set(ids)];
  const missing = all.filter((id) => !marketPrices.has(id));
  let done = all.length - missing.length;
  onProgress(done, all.length);
  let reportPending = false;
  const pending = missing.map((id) => {
    if (!priceInFlight.has(id)) {
      const promise = new Promise((resolve) =>
        priceQueue.push({ id, resolve }),
      );
      priceInFlight.set(id, promise);
    }
    return priceInFlight.get(id).then((ok) => {
      if (ok) {
        done++;
        if (!reportPending) {
          reportPending = true;
          // Une seule mise à jour de la progression pour un lot terminé.
          return Promise.resolve().then(() => {
            reportPending = false;
            onProgress(done, all.length);
            return ok;
          });
        }
      }
      return ok;
    });
  });
  pumpPriceQueue();
  const results = await Promise.all(pending);
  const ok = results.every(Boolean);
  if (missing.length) marketPricesDown = !ok;
  return ok;
}

// Tendance de toutes les cartes (tri par prix), chargée une seule fois.
let allTrends = null,
  allTrendsLoading = null;
function loadAllTrends() {
  allTrendsLoading ||= fetch("/api/prices/all", {
    credentials: "same-origin",
    signal: AbortSignal.timeout(60000),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((data) => (allTrends = new Map(Object.entries(data.trends))))
    .catch(() => {
      allTrendsLoading = null;
      toast("Les prix Cardmarket sont momentanément indisponibles.", "warning");
    });
  return allTrendsLoading;
}
function cardTrend(cardId) {
  return allTrends?.get(cardId) ?? cardMarketValue(cardId);
}

// Regroupe les demandes des vignettes visibles en une seule requête.
const pendingPrices = new Set();
let pendingTimer = null;
const pendingPriceCallbacks = new Set();
function requestMarketPrices(ids, onReady) {
  for (const id of ids) if (!marketPrices.has(id)) pendingPrices.add(id);
  pendingPriceCallbacks.add(onReady);
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    const batch = [...pendingPrices];
    pendingPrices.clear();
    const callbacks = [...pendingPriceCallbacks];
    pendingPriceCallbacks.clear();
    if (batch.length)
      loadMarketPrices(batch).then(() => {
        for (const callback of callbacks) callback(batch);
      });
  }, 120);
}

// Cote affichée pour une carte : tendance Cardmarket si elle est plausible,
// sinon moyenne 30 puis 7 jours.
// (calcul commun avec le serveur : valuation-core.js)
function cardMarketValue(cardId, reverse = false) {
  return marketUnitValue(marketPrices.get(cardId), reverse);
}

// Cotes à charger pour la valeur totale : les cartes et le scellé.
const collectionPriceIds = () => [
  ...state.cards.filter((r) => r.cardId).map((r) => r.cardId),
  ...(state.sealed || []).map((r) => r.productId),
];

// Sans `records` : toute la collection, produits scellés compris. Avec (un
// classeur, la collection d'un abonné) : seulement ces cartes.
function collectionValuation(
  records = state.cards,
  sealed = records === state.cards ? state.sealed : null,
) {
  const result = {
    value: 0,
    valued: 0,
    unvalued: 0,
    spent: 0,
    spentValue: 0,
    withPurchase: 0,
    cards: new Map(),
    sets: new Map(),
    sealed: sealedTotals(sealed, (id) => marketPrices.get(id)),
  };
  result.value += result.sealed.value;
  for (const record of sealed || []) {
    const paid = record.details?.purchasePriceCents;
    const unit =
      record.state === "ouvert"
        ? null
        : sealedUnitValue(marketPrices.get(record.productId));
    if (!Number.isInteger(paid) || unit === null) continue;
    result.spent += (paid / 100) * record.qty;
    result.spentValue += unit * record.qty;
    result.withPurchase += record.qty;
  }
  for (const record of records) {
    const qty = Number(record.qty || 1),
      details = record.details || {};
    const unit = recordUnitValue(record, (id) => marketPrices.get(id));
    if (unit === null) {
      result.unvalued += qty;
      continue;
    }
    const total = unit * qty;
    result.value += total;
    result.valued += qty;
    if (Number.isInteger(details.purchasePriceCents)) {
      result.spent += (details.purchasePriceCents / 100) * qty;
      result.spentValue += total;
      result.withPurchase += qty;
    }
    const key = record.cardId || "record:" + record.id;
    const entry = result.cards.get(key) || {
      key,
      cardId: record.cardId,
      name: record.name,
      qty: 0,
      value: 0,
      unit: 0,
    };
    entry.qty += qty;
    entry.value += total;
    entry.unit = Math.max(entry.unit, unit);
    result.cards.set(key, entry);
    const card = byCard.get(record.cardId);
    const setId = card ? catalogSetId(card.setId) : "";
    if (setId) result.sets.set(setId, (result.sets.get(setId) || 0) + total);
  }
  return result;
}

// Valeur estimée des cartes rangées dans un classeur.
function binderValue(binderId) {
  return collectionValuation(state.cards.filter((r) => r.binder === binderId))
    .value;
}

const euros = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

const VALUE_TOP_SHOWN = 5;
// Valeur de la collection (en-tête) ; avec `hosts`, remplit aussi le top des
// cartes et la valeur des extensions de la page Statistiques.
function renderCollectionValue(section, hosts = {}) {
  const ids = collectionPriceIds();
  const draw = () => {
    if (!section.isConnected) return;
    const v = collectionValuation();
    const gain = v.spentValue - v.spent;
    section.innerHTML = `<div class="value-hero">
      <small>Valeur estimée</small>
      <strong>${euros.format(v.value)}</strong>
      <span>${v.valued.toLocaleString("fr-FR")} exemplaire${v.valued > 1 ? "s" : ""} évalué${v.valued > 1 ? "s" : ""}${v.unvalued ? ` · ${v.unvalued.toLocaleString("fr-FR")} sans cote` : ""}${v.sealed.copies ? ` · ${v.sealed.copies.toLocaleString("fr-FR")} produit${v.sealed.copies > 1 ? "s" : ""} scellé${v.sealed.copies > 1 ? "s" : ""}` : ""}</span>
    </div>
    ${
      v.withPurchase
        ? `<div class="value-pair">
      <div><small>Total dépensé</small><b>${euros.format(v.spent)}</b><span>${v.withPurchase} exemplaire${v.withPurchase > 1 ? "s" : ""} avec un prix d’achat</span></div>
      <div class="${gain >= 0 ? "up" : "down"}"><small>${gain >= 0 ? "Plus-value" : "Moins-value"}</small><b>${gain >= 0 ? "▲ +" : "▼ −"}${euros.format(Math.abs(gain))}</b><span>${v.spent ? `${gain >= 0 ? "+" : "−"}${Math.abs(Math.round((gain / v.spent) * 100))} % sur ces exemplaires` : "valeur actuelle de ces exemplaires"}</span></div>
    </div>`
        : ""
    }`;
    if (hosts.top) drawValueTop(hosts.top, v);
    if (hosts.sets) drawStatsSets(hosts.sets, v.sets);
  };
  if (ids.every((id) => marketPrices.has(id))) return draw();
  if (hosts.top)
    hosts.top.innerHTML =
      '<h3>Mes cartes les plus chères</h3><span class="skeleton skeleton-row"></span>';
  section.innerHTML = `<div class="value-hero loading"><small>Valeur estimée</small><strong><span class="skeleton skeleton-text"></span></strong><span id="value-progress">Récupération des cotes…</span><span class="value-progress"><i></i></span></div>`;
  loadMarketPrices(ids, (done, total) => {
    const label = section.querySelector("#value-progress");
    const bar = section.querySelector(".value-progress i");
    if (label) label.textContent = `Récupération des cotes… ${done} / ${total}`;
    if (bar) bar.style.width = (total ? (done / total) * 100 : 100) + "%";
  }).then((ok) => {
    if (ok) return draw();
    if (hosts.top) hosts.top.innerHTML = "";
    if (section.isConnected)
      section.innerHTML = `<div class="value-hero"><small>Valeur estimée</small><strong>—</strong><span>Les cotes Cardmarket sont momentanément indisponibles. Réessaie dans quelques minutes.</span></div>`;
  });
}

// « Mes cartes les plus chères » : 5 visibles, jusqu'à 10 sur demande.
function drawValueTop(host, v) {
  const top = [...v.cards.values()]
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  if (!top.length) return (host.innerHTML = "");
  const open = host.dataset.open === "1";
  host.innerHTML = `<h3>Mes cartes les plus chères</h3><ol class="value-top">${top
    .map((entry, i) => {
      const card = byCard.get(entry.cardId);
      return `<li ${i >= VALUE_TOP_SHOWN && !open ? "hidden" : ""}><button type="button" class="value-row" ${card ? `data-value-card="${esc(card.id)}"` : "disabled"}><span class="value-rank">${i + 1}</span>${card ? art(card) : '<span class="cardart"></span>'}<span class="value-name"><b>${esc(card?.name || entry.name || "Carte")}</b><small>${card ? `${japaneseFlag(card)}${esc(card.setName)} · ${cardNumber(card)}` : "Fiche manuelle"}${entry.qty > 1 ? ` · ×${entry.qty}` : ""}</small></span><span class="value-amount">${euros.format(entry.value)}${entry.qty > 1 ? `<small>${euros.format(entry.unit)} l’unité</small>` : ""}</span></button></li>`;
    })
    .join("")}</ol>${
    top.length > VALUE_TOP_SHOWN
      ? `<button type="button" class="stats-more" data-more-top>${open ? "Voir moins" : `Voir le top ${top.length}`}</button>`
      : ""
  }`;
  host
    .querySelectorAll("[data-value-card]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          cardDetail(b.dataset.valueCard, undefined, "Collection")),
    );
  const more = host.querySelector("[data-more-top]");
  if (more)
    more.onclick = () => {
      host.dataset.open = open ? "" : "1";
      drawValueTop(host, v);
    };
}
