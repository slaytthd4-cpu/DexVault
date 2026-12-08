/**
 * Mes doubles : la même carte dans la même version, en plus d'un exemplaire.
 * L'exemplaire rangé dans un classeur est gardé en priorité : on retire
 * d'abord ceux qui ne sont pas rangés, et on demande confirmation avant de
 * retirer une carte d'un classeur.
 */
const versionKey = (variant) =>
  (variant || "non précisée").trim().toLocaleLowerCase("fr");
let doublesFilters;
let doublesQuery = "";

// Ordre de retrait : d'abord les exemplaires non rangés, puis ceux des classeurs.
function removalOrder(group) {
  return [
    ...group.records.filter((r) => !r.binder),
    ...group.records.filter((r) => r.binder).reverse(),
  ];
}

function doubleGroups() {
  const groups = new Map();
  for (const record of state.cards) {
    if (!record.cardId) continue;
    const key = record.cardId + "|" + versionKey(record.variant);
    let group = groups.get(key);
    if (!group)
      groups.set(
        key,
        (group = {
          key,
          cardId: record.cardId,
          variant: record.variant,
          records: [],
          qty: 0,
        }),
      );
    group.records.push(record);
    group.qty += Number(record.qty || 1);
  }
  const result = [];
  for (const group of groups.values()) {
    group.card = byCard.get(group.cardId);
    if (group.qty < 2 || !group.card) continue;
    group.extra = group.qty - 1;
    // Valeur des exemplaires en trop : ceux qui seraient retirés en premier.
    let cents = 0,
      priced = 0,
      left = group.extra;
    for (const record of removalOrder(group)) {
      const take = Math.min(left, Number(record.qty || 1));
      const unit = recordUnitValue(record, (id) => marketPrices.get(id));
      if (unit !== null) {
        cents += Math.round(unit * 100) * take;
        priced += take;
      }
      left -= take;
      if (!left) break;
    }
    group.value = cents / 100;
    group.priced = priced;
    result.push(group);
  }
  return result;
}

function doublesSummary() {
  const groups = doubleGroups();
  return {
    groups,
    extra: groups.reduce((n, g) => n + g.extra, 0),
    value: groups.reduce((n, g) => n + g.value, 0),
  };
}

const plainVersion = (variant) =>
  variant && versionKey(variant) !== "non précisée" ? variant : "";

// Texte prêt à coller dans un groupe d'échange ou un message.
function doublesText(groups) {
  const lines = groups.map((g) => {
    const rarity = cardRarities().get(g.cardId);
    const version = plainVersion(g.variant);
    return `• ${g.card.name} — ${g.card.setName} ${g.card.localId}${g.card.official ? "/" + g.card.official : ""}${rarity && rarity !== "Sans Rareté" ? " — " + rarityLabel(rarity) : ""}${version ? " — " + version : ""} — ${g.extra} en trop`;
  });
  const total = groups.reduce((n, g) => n + g.extra, 0);
  return `Mes doubles Pokémon (${total} carte${total > 1 ? "s" : ""}) :\n${lines.join("\n")}`;
}

async function copyDoublesList(groups) {
  const text = doublesText(groups);
  try {
    await navigator.clipboard.writeText(text);
    toast("Liste de doubles copiée");
  } catch {
    // Copie impossible (navigateur ancien) : on affiche le texte à copier.
    modal(
      `<h2>Ma liste de doubles</h2><p class="note">Sélectionne le texte puis copie-le.</p><textarea class="doubles-text" readonly rows="10"></textarea>`,
    );
    const area = $("#modal .doubles-text");
    area.value = text;
    area.select();
  }
}

function doublesView() {
  doublesFilters = readCardFilters("doubles");
  const ids = [
    ...new Set(state.cards.filter((r) => r.cardId).map((r) => r.cardId)),
  ];
  const loaded = ids.every((id) => marketPrices.has(id));
  const refreshPrices = drawDoubles(!loaded);
  if (!loaded)
    loadMarketPrices(ids).then(() => {
      if (page === "Doubles") refreshPrices?.();
    });
}

function drawDoubles(pricesLoading) {
  let { groups, extra, value } = doublesSummary();
  const main = $("#main");
  if (!groups.length) {
    main.innerHTML = `<div class="empty doubles-empty">Aucun double pour l’instant.</div>`;
    return;
  }
  const money = (n) =>
    pricesLoading
      ? '<span class="skeleton skeleton-text"></span>'
      : euros.format(n);
  const plural = (n, word) => `${word}${n > 1 ? "s" : ""}`;
  main.innerHTML = `<section class="dbl-summary" aria-label="Mes cartes en trop">
      <div class="dbl-stats">
        <div><b>${extra.toLocaleString("fr-FR")}</b><small>${plural(extra, "Carte")} en trop</small></div>
        <div><b>${groups.length.toLocaleString("fr-FR")}</b><small>${plural(groups.length, "Différente")}</small></div>
        <div><b data-doubles-value>${money(value)}</b><small>Valeur</small></div>
      </div>
      <button type="button" class="dbl-copy" id="doubles-copy"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8"/></svg>Copier ma liste</button>
    </section>
    ${cardFilterPanel(doublesFilters, {
      doubles: true,
      search: `<div class="search"><input id="doubles-search" placeholder="Rechercher dans mes doubles" aria-label="Rechercher dans mes doubles" value="${esc(doublesQuery)}"></div>`,
    })}
    <ul class="dbl-list"></ul>`;
  const draw = () => {
    if (page !== "Doubles" || !main.querySelector(".dbl-list")) return;
    const holdings = playerHoldings();
    const search = cardSearch(doublesQuery);
    const filters = { ...doublesFilters, rarity: "" };
    const candidates = groups.filter(
      (g) =>
        search.test(g.card) &&
        passesCardFilters(
          g.card,
          filters,
          g.qty,
          holdings.wishes.has(g.cardId),
          holdings,
        ),
    );
    const unique = [
      ...new Map(candidates.map((g) => [g.cardId, g.card])).values(),
    ];
    const cards = filterByAvailableRarity(main, unique, doublesFilters, draw);
    const ranks = new Map(cards.map((c, i) => [c.id, i]));
    const list = candidates
      .filter((g) => ranks.has(g.cardId))
      .sort((a, b) => ranks.get(a.cardId) - ranks.get(b.cardId));
    if (doublesFilters.sort === "doubleValue") {
      const sign = doublesFilters.order === "desc" ? -1 : 1;
      list.sort(
        (a, b) =>
          (a.value - b.value) * sign ||
          a.card.name.localeCompare(b.card.name, "fr"),
      );
    }
    updateFilterResults(main, list.length);
    main.querySelector(".dbl-list").innerHTML =
      list
        .map((g) => {
          const card = g.card,
            urls = marketUrls(card),
            rarity = cardRarities().get(card.id),
            version = plainVersion(g.variant),
            placed = g.records.filter((r) => r.binder).length;
          return `<li class="dbl-row">
          <button type="button" class="dbl-art" data-double-card="${esc(card.id)}" aria-label="Voir ${esc(card.name)}">${art(card)}<span class="dbl-qty" aria-hidden="true">×${g.qty}</span></button>
          <div class="dbl-info">
            <b>${esc(card.name)}</b>
            <small>${esc(card.setName)} · ${cardNumber(card)}${version ? " · " + esc(version) : ""}</small>
            ${rarity && rarity !== "Sans Rareté" ? `<small class="dbl-rarity">${raritySymbol(rarity, card.setId)} ${esc(rarityLabel(rarity))}</small>` : ""}
            <span class="dbl-tags"><span class="dbl-extra">${g.extra} en trop</span>${placed ? `<span class="dbl-placed">${placed} en classeur</span>` : ""}</span>
          </div>
          <div class="dbl-value">${g.priced ? `<b>${money(g.value)}</b>` : '<span class="muted">Sans cote</span>'}${g.extra > 1 && g.priced && !pricesLoading ? `<small>${euros.format(g.value / g.priced)} l’unité</small>` : ""}</div>
          <div class="dbl-actions">
            <div class="dbl-markets" role="group" aria-label="Vendre sur">
              <a class="cardmarket" href="${esc(urls.cardmarket)}" target="_blank" rel="noopener noreferrer" aria-label="Cardmarket (nouvel onglet)">Cardmarket</a>
              <a class="vinted" href="${esc(urls.vinted)}" target="_blank" rel="noopener noreferrer" aria-label="Vinted (nouvel onglet)">Vinted</a>
              <a class="ebay" href="${esc(urls.ebay)}" target="_blank" rel="noopener noreferrer" aria-label="eBay (nouvel onglet)">eBay</a>
            </div>
            <button type="button" class="dbl-sold" data-double-sold="${esc(g.key)}">Vendue / échangée</button>
          </div>
        </li>`;
        })
        .join("") ||
      '<li class="empty">Aucun double ne correspond à ta recherche.</li>';
    $("#doubles-copy").onclick = () => copyDoublesList(list);
    main.querySelectorAll("[data-double-card]").forEach(
      (b) =>
        (b.onclick = () =>
          cardDetail(
            b.dataset.doubleCard,
            list.map((g) => g.card),
            "Collection",
          )),
    );
    main
      .querySelectorAll("[data-double-sold]")
      .forEach(
        (b) => (b.onclick = () => markDoubleSold(b, groups, pricesLoading)),
      );
  };
  bindCardFilters(main, doublesFilters, draw, "doubles");
  $("#doubles-search").oninput = (event) => {
    doublesQuery = event.target.value;
    draw();
  };
  draw();
  const hero = main.querySelector(".dbl-summary");
  return () => {
    if (!hero.isConnected) return;
    pricesLoading = false;
    ({ groups, value } = doublesSummary());
    hero.querySelector("[data-doubles-value]").textContent =
      euros.format(value);
    draw();
  };
}

// « Vendue / échangée » : un premier appui demande de confirmer (3 s),
// et une carte rangée dans un classeur demande une confirmation explicite.
async function markDoubleSold(button, groups, pricesLoading) {
  const group = groups.find((g) => g.key === button.dataset.doubleSold);
  if (!group) return;
  const record = removalOrder(group)[0];
  if (record.binder) {
    const binder = state.binders.find((b) => b.id === record.binder);
    const index = binder?.slots.findIndex((s) => s?.recordId === record.id);
    const where = binder
      ? `du classeur « ${esc(binder.name)} »${index >= 0 ? `, page ${Math.floor(index / binder.pageSize) + 1}` : ""}`
      : "de son classeur";
    modal(`<div class="auth-panel"><h2>Retirer une carte d’un classeur ?</h2>
      <p>Tous tes exemplaires de <strong>${esc(group.card.name)}</strong> sont rangés. Celui ${where} sera retiré de ta collection.</p>
      <button class="secondary" id="sold-cancel" type="button">Annuler</button>
      <button class="secondary reset-link" id="sold-confirm" type="button">Retirer du classeur</button></div>`);
    $("#sold-cancel").onclick = closeModal;
    $("#sold-confirm").onclick = async () => {
      closeModal();
      await finishSold(group, record, pricesLoading);
    };
    return;
  }
  if (button.dataset.confirm !== "1") {
    button.dataset.confirm = "1";
    button.textContent = "Confirmer ?";
    button.classList.add("confirm");
    setTimeout(() => {
      if (!button.isConnected) return;
      button.dataset.confirm = "";
      button.textContent = "Vendue / échangée";
      button.classList.remove("confirm");
    }, 3000);
    return;
  }
  await finishSold(group, record, pricesLoading);
}

async function finishSold(group, record, pricesLoading) {
  if (!(await removeOneCopy(record.id))) return;
  const left = group.qty - 1;
  toast(`Un exemplaire de ${group.card.name} retiré. Il t’en reste ${left}.`);
  if (page === "Doubles") drawDoubles(pricesLoading);
}

if (typeof module !== "undefined")
  module.exports = { doubleGroups, removalOrder, doublesText, versionKey };
