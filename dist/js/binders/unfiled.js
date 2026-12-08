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
  section.innerHTML = `<div class="unfiled-head"><h2 id="unfiled-title">Cartes à ranger</h2>
    <span>${total} exemplaire${total > 1 ? "s" : ""}</span></div>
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
      <strong>${esc(item.name)}</strong>${caption ? `<small>${esc(caption)}</small>` : ""}</button>`;
  }
  // Toutes les cartes sur une seule rangée qu'on fait défiler sur le côté,
  // comme « Cartes à ranger » dans un classeur ouvert (extension puis numéro).
  function draw() {
    seriesList.innerHTML = series
      .flatMap((set) => set.cards)
      .map(cardTile)
      .join("");
  }
  seriesList.onclick = (event) => {
    const button = event.target.closest("[data-unfiled]");
    const group = button && groups.get(button.dataset.unfiled);
    if (group) openUnfiledCard(group.records[0]);
  };
  draw();
}
