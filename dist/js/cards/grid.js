function scanTile(c, n = owned(c.id)) {
  const code = setLogos[c.setId] || imageMap[c.setId] || c.setId.toUpperCase();
  const destination =
    context?.key === "wishes"
      ? "aux souhaits"
      : ["binders", "binder-slot"].includes(context?.key)
        ? "au classeur"
        : "à ma collection";
  return `<article class="cardtile scan-tile">
    <button class="scan-open" type="button" data-card="${esc(c.id)}" aria-label="Voir ${esc(c.name)}, ${cardNumber(c)}">
      ${art(c)}
      <span class="scan-fallback">${esc(c.name)}</span>
      <span class="scan-code">${esc(code)}</span>
      <span class="scan-control scan-zoom" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.6"/><path d="m15 15 6 6M7.4 10h5.2M10 7.4v5.2"/></svg></span>
    </button>
    ${n ? `<span class="scan-quantity" aria-label="${n} exemplaires possédés">✓ ${n}</span>` : ""}
    <button class="scan-control scan-add" type="button" data-quick="${esc(c.id)}" aria-label="Ajouter ${esc(c.name)} ${destination}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="11" height="15" rx="2"/><rect class="front-card" x="4" y="7" width="11" height="15" rx="2"/><path class="add-mark" d="M7 14.5h5m-2.5-2.5v5"/><path class="selected-mark" d="m6.5 14.5 2 2 4-5"/></svg>
    </button>
  </article>`;
}

function cardTile(c, n = owned(c.id), hasWish = wished(c.id)) {
  const price = cardMarketValue(c.id);
  return `<article class="cardtile${n ? " owned" : ""}">
    <button aria-label="Voir ${esc(c.name)}, ${cardNumber(c)}" class="cardopen" type="button" data-card="${esc(c.id)}">
      ${art(c)}
      <span class="card-caption">
        <span class="cardname">${esc(c.name)}</span>
        <span class="card-set">${esc(c.setName)}</span>
        <span class="card-number">${cardNumber(c)}</span>
        ${c.editionLabel ? `<span class="card-edition">${esc(c.editionLabel)}</span>` : ""}
      </span>
    </button>
    <span class="tile-price" data-tile-price="${esc(c.id)}" aria-label="Tendance Cardmarket" title="Tendance Cardmarket" ${price ? "" : "hidden"}>${price ? euros.format(price) : ""}</span>
    ${n ? `<span class="tile-owned" aria-label="${n} exemplaire(s) possédé(s)">✓ ${n}</span>` : ""}
    <div class="cardactions">
      <span class="card-status">${n ? `${n} exemplaire${n > 1 ? "s" : ""}` : "Non possédée"}</span>
      ${context || isBulkSelection() ? "" : `<button class="tile-heart" type="button" data-wish-card="${esc(c.id)}" aria-pressed="${hasWish}" aria-label="${hasWish ? "Voir les souhaits pour" : "Ajouter aux souhaits ·"} ${esc(c.name)}">${hasWish ? "♥" : "♡"}</button>`}
      <button type="button" data-quick="${esc(c.id)}" aria-label="Ajouter ${esc(c.name)} à ${context ? "la sélection" : "ma collection"}">＋</button>
    </div>
  </article>`;
}

function cardNumber(c) {
  return `${esc(c.localId)}${c.official ? "/" + esc(c.official) : ""}`;
}

async function handleCardGridClick(event) {
  const button = event.target.closest(
    "[data-card], [data-quick], [data-wish-card]",
  );
  if (!button) return;
  const { card: openId, quick, wishCard } = button.dataset;
  const card = byCard.get(openId || quick || wishCard);
  if (!card) return;
  if (isBulkSelection()) return bulkToggle(card.id);
  if (wishCard) {
    if (wished(card.id)) return cardDetail(card.id, displayedCards, "Souhaits");
    if (await putWish(card)) drawCards();
    return;
  }
  if (
    context?.key === "binder-slot" &&
    (quick || !button.closest(".scan-tile"))
  )
    return binderPlaceDialog(card, context.slot);
  const listId = button.closest("[data-wish-list]")?.dataset.wishList;
  if (openId)
    return cardDetail(
      card.id,
      galleryCards(card, button),
      "Collection",
      listId ? () => openList("wishes", listId) : null,
      listId ? (shown) => wishPlace(listId, shown) : null,
    );
  if (context?.key === "wishes") {
    if (await putWish(card, context.id)) drawCards();
    return;
  }
  openCopyForm(card, () => {
    if (listId && button.isConnected) openList("wishes", listId);
  });
}
