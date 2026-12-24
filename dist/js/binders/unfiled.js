let unfiledFilters;
function renderUnfiledCards() {
  const groups = new Map();
  for (const record of unfiledRecords()) {
    const key = record.cardId ? "card:" + record.cardId : "record:" + record.id;
    if (!groups.has(key)) {
      const card = byCard.get(record.cardId);
      const set = bySet.get(catalogSetId(card?.setId || record.set));
      groups.set(key, {
        key,
        card,
        name: card?.name || record.name || "Carte",
        seriesId: set?.id || catalogSetId(card?.setId || record.set) || "",
        series:
          set?.name || card?.setName || record.set || "Série non renseignée",
        records: [],
        quantity: 0,
      });
    }
    const group = groups.get(key);
    group.records.push(record);
    group.quantity += Number(record.qty);
  }
  const seriesById = new Map();
  let total = 0;
  for (const item of groups.values()) {
    if (!seriesById.has(item.seriesId)) {
      seriesById.set(item.seriesId, {
        id: item.seriesId,
        name: item.series,
        cards: [],
      });
    }
    seriesById.get(item.seriesId).cards.push(item);
    total += item.quantity;
  }
  const series = [...seriesById.values()].sort(
    (a, b) =>
      Number(!a.id) - Number(!b.id) || cardNumberOrder.compare(a.name, b.name),
  );
  for (const set of series) {
    set.cards.sort((a, b) => {
      if (a.card && b.card) return compareCardNumbers(a.card, b.card);
      return (
        Number(!a.card) - Number(!b.card) ||
        cardNumberOrder.compare(a.name, b.name)
      );
    });
  }
  const section = document.createElement("section");
  section.className = "unfiled-section";
  section.setAttribute("aria-labelledby", "unfiled-title");
  // Le même volet « Filtres » que partout (tri, Ma collection, rareté,
  // type, partie de la série, série), à la place du nombre d'exemplaires.
  unfiledFilters = readCardFilters("a-ranger");
  section.innerHTML = `<div class="unfiled-head"><h2 id="unfiled-title">Cartes à ranger</h2>
    ${groups.size ? cardFilterPanel(unfiledFilters, { personal: true }) : ""}</div>
    ${groups.size ? '<div id="unfiled-series" class="unfiled-rail"></div>' : '<p class="unfiled-empty">Aucune carte à ranger.</p>'}`;
  $("#main").append(section);
  if (!groups.size) return;

  const seriesList = section.querySelector("#unfiled-series");
  function cardTile(item) {
    const number = item.card?.localId;
    const caption = number ? "#" + number : "";
    return `<button type="button" class="unfiled-card" data-unfiled="${esc(item.key)}" aria-haspopup="dialog"
      aria-label="${esc([item.name, item.series, caption, item.quantity + " à ranger"].filter(Boolean).join(", "))}">
      <div class="unfiled-image">${item.card ? art(item.card) : '<span class="unfiled-placeholder" aria-hidden="true">◇</span>'}<b>×${item.quantity}</b></div>
      <strong>${esc(item.name)}</strong>${caption ? `<small>${japaneseFlag(item.card)}${esc(caption)}</small>` : ""}</button>`;
  }
  // Toutes les cartes sur une seule rangée qu'on fait défiler sur le côté,
  // comme « Cartes à ranger » dans un classeur ouvert (extension puis numéro).
  function draw() {
    if (!seriesList.isConnected) return;
    const holdings = playerHoldings();
    const filters = { ...unfiledFilters, rarity: "" };
    const items = series.flatMap((set) => set.cards);
    const byCardId = new Map(
      items.filter((item) => item.card).map((item) => [item.card.id, item]),
    );
    const candidates = items
      .filter(
        (item) =>
          item.card &&
          passesCardFilters(
            item.card,
            filters,
            holdings.own.get(item.card.id) || 0,
            holdings.wishes.has(item.card.id),
            holdings,
          ),
      )
      .map((item) => item.card);
    const cards = filterByAvailableRarity(
      section,
      candidates,
      unfiledFilters,
      draw,
    );
    const list = cards.map((card) => byCardId.get(card.id));
    // Les cartes saisies à la main (hors catalogue) restent visibles sans filtre.
    if (!filterCount(unfiledFilters) && !unfiledFilters.sort)
      list.push(...items.filter((item) => !item.card));
    updateFilterResults(section, list.length);
    seriesList.innerHTML =
      list.map(cardTile).join("") ||
      '<p class="unfiled-empty">Aucune carte ne correspond aux filtres.</p>';
  }
  seriesList.onclick = (event) => {
    const button = event.target.closest("[data-unfiled]");
    const group = button && groups.get(button.dataset.unfiled);
    if (group) openUnfiledCard(group.records[0]);
  };
  bindCardFilters(section, unfiledFilters, draw, "a-ranger");
  draw();
}
