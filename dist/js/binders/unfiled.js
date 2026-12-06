function renderUnfiledCards(expanded, createList) {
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
    ${groups.size ? '<div id="unfiled-series"></div>' : '<p class="note">Aucune carte à ranger pour le moment.</p>'}
    ${groups.size > 6 ? '<button id="unfiled-toggle" type="button" aria-controls="unfiled-series"></button>' : ""}`;
  $("#main").append(section);
  if (!groups.size) return;

  const seriesList = section.querySelector("#unfiled-series");
  const toggle = section.querySelector("#unfiled-toggle");
  function cardTile(item) {
    const number = item.card?.localId;
    const caption = number ? "#" + number : "";
    return `<button type="button" class="unfiled-card" data-unfiled="${esc(item.key)}" aria-haspopup="dialog"
      aria-label="${esc([item.name, item.series, caption, item.quantity + " à ranger"].filter(Boolean).join(", "))}">
      <div class="unfiled-image">${item.card ? art(item.card) : '<span class="unfiled-placeholder" aria-hidden="true">◇</span>'}<b>×${item.quantity}</b></div>
      <strong>${esc(item.name)}</strong>${caption ? `<small>${esc(caption)}</small>` : ""}</button>`;
  }
  function draw() {
    let remaining = expanded ? groups.size : 6;
    const sections = [];
    for (const set of series) {
      const visible = set.cards.slice(0, remaining);
      sections.push(`<section class="unfiled-set"><h3>${esc(set.name)}</h3>
        <div class="unfiled-grid">${visible.map(cardTile).join("")}</div></section>`);
      remaining -= visible.length;
      if (!remaining) break;
    }
    seriesList.innerHTML = sections.join("");
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.textContent = expanded ? "Voir moins" : "Tout voir";
    }
  }
  if (toggle)
    toggle.onclick = () => {
      expanded = !expanded;
      draw();
      if (expanded) seriesList.querySelectorAll("[data-unfiled]")[6]?.focus();
      else toggle.focus();
    };
  seriesList.onclick = (event) => {
    const button = event.target.closest("[data-unfiled]");
    const group = button && groups.get(button.dataset.unfiled);
    if (group) openUnfiledCard(group.records[0]);
  };
  draw();
}
