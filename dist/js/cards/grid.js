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

// Cœur d'une tuile qu'on vient de toucher : au dessin suivant de la tuile,
// il rebondit s'il s'est allumé, il se dégonfle s'il s'est éteint (comme le
// ❤️ de la fiche de la carte). Le souvenir ne dure que quelques secondes.
let tileHeartTouch = null;
document.addEventListener(
  "click",
  (event) => {
    const heart = event.target.closest?.("[data-wish-card]");
    if (heart)
      tileHeartTouch = {
        id: heart.dataset.wishCard,
        was: heart.getAttribute("aria-pressed") === "true",
        at: Date.now(),
      };
  },
  true,
);
function heartPopClass(id, hasWish) {
  const touch = tileHeartTouch;
  if (!touch || touch.id !== id || Date.now() - touch.at > 8000) return "";
  if (touch.was === hasWish) return "";
  tileHeartTouch = null;
  return hasWish ? " pop" : " unpop";
}

// Tuile d'une carte (Galerie) : ♡ en haut à gauche, − et ＋ en haut à
// droite, posés sur l'image ; en bas de l'image, le numéro (point vert si on
// l'a) et ×N, Poké Ball si un exemplaire est rangé dans un classeur ;
// dessous, le nom et la cote. Toucher l'image ouvre la fiche de la carte.
// Pendant une sélection, seul le rond ＋ / ✓ reste en haut à droite.
// En Mosaïque, tout ce qui est posé sur l'image est caché (CSS).
function cardTile(c, n = owned(c.id), hasWish = wished(c.id)) {
  const price = cardMarketValue(c.id);
  const picking = context || isBulkSelection();
  const filed = n > 0 && state.cards.some((x) => x.cardId === c.id && x.binder);
  const label = `${esc(c.name)}, ${cardNumber(c)}`;
  return `<article class="cardtile${n ? " owned" : ""}">
    <div class="tile-visual">
      <button aria-label="Voir ${label}" class="cardopen" type="button" data-card="${esc(c.id)}">
        ${art(c)}
      </button>
      ${
        picking
          ? `<button class="tile-round tile-pick" type="button" data-quick="${esc(c.id)}" aria-label="Ajouter ${esc(c.name)} à la sélection">＋</button>`
          : `<button class="tile-heart tile-round${heartPopClass(c.id, hasWish)}" type="button" data-wish-card="${esc(c.id)}" aria-pressed="${hasWish}" aria-label="${hasWish ? "Retirer des souhaits ·" : "Ajouter aux souhaits ·"} ${esc(c.name)}"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg></button>
      <div class="tile-qty-buttons">${n ? `<button class="tile-round" type="button" data-minus-card="${esc(c.id)}" aria-label="Retirer un exemplaire de ${esc(c.name)}">−</button>` : ""}<button class="tile-round" type="button" data-quick="${esc(c.id)}" aria-label="Ajouter ${esc(c.name)} à ma collection">＋</button></div>`
      }
      <span class="tile-meta">
        <span class="tile-number"><i class="tile-dot" aria-hidden="true"></i>${esc(c.localId)}</span>
        ${n ? `<span class="tile-count" aria-label="${n} exemplaire${n > 1 ? "s" : ""} possédé${n > 1 ? "s" : ""}">×${n}</span>` : ""}
      </span>
      ${filed ? `<span class="tile-ball" role="img" aria-label="Rangée dans un classeur" title="Rangée dans un classeur"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="ball-top" d="M2.5 12a9.5 9.5 0 0 1 19 0h-6.2a3.3 3.3 0 0 0-6.6 0Z"/><path class="ball-bottom" d="M2.5 12h6.2a3.3 3.3 0 0 0 6.6 0h6.2a9.5 9.5 0 0 1-19 0Z"/><circle class="ball-ring" cx="12" cy="12" r="9.5"/><circle class="ball-center" cx="12" cy="12" r="2.2"/></svg></span>` : ""}
    </div>
    <button class="card-caption" type="button" data-card="${esc(c.id)}" tabindex="-1" aria-hidden="true">
      <span class="cardname">${esc(c.name)}</span>
      <span class="card-set">${esc(c.setName)}</span>
      ${c.editionLabel ? `<span class="card-edition">${esc(c.editionLabel)}</span>` : ""}
    </button>
    <span class="tile-price" title="Tendance Cardmarket" ${price ? "" : "hidden"}><svg class="flag-fr" viewBox="0 0 3 2" aria-hidden="true"><rect width="1" height="2" fill="#0055a4"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#ef4135"/></svg><span data-tile-price="${esc(c.id)}" aria-label="Tendance Cardmarket">${price ? euros.format(price) : ""}</span></span>
  </article>`;
}

// Bouton − d'une tuile : retire un exemplaire, de préférence un exemplaire
// pas encore rangé, pour ne pas vider une case de classeur sans raison.
async function removeOneFromTile(card) {
  const copies = state.cards.filter((x) => x.cardId === card.id);
  const record = copies.findLast((x) => !x.binder) || copies[copies.length - 1];
  if (!record) return;
  if (!(await removeOneCopy(record.id))) return;
  if ($("#cardgrid")) drawCards();
  else render();
  toast(`Un exemplaire de ${card.name} retiré`);
}

// Cœur rouge d'une tuile : retire la carte de toutes les listes de souhaits.
async function removeWishFromTile(card) {
  const ok = await CollectionSync.change(() => {
    for (const list of state.wishes)
      list.entries = (list.entries || []).filter((e) => e.cardId !== card.id);
  });
  if (!ok) return;
  if ($("#cardgrid")) drawCards();
  else render();
  toast(`${card.name} retirée des souhaits`);
}

function cardNumber(c) {
  return `${esc(c.localId)}${c.official ? "/" + esc(c.official) : ""}`;
}

async function handleCardGridClick(event) {
  const button = event.target.closest(
    "[data-card], [data-quick], [data-wish-card], [data-minus-card]",
  );
  if (!button) return;
  const { card: openId, quick, wishCard, minusCard } = button.dataset;
  const card = byCard.get(openId || quick || wishCard || minusCard);
  if (!card) return;
  if (isBulkSelection()) return bulkToggle(card.id);
  if (minusCard) return removeOneFromTile(card);
  if (wishCard) {
    // ♥ rouge : un nouvel appui retire la carte de toutes les listes de souhaits.
    if (wished(card.id)) return removeWishFromTile(card);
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
    );
  if (context?.key === "wishes") {
    if (await putWish(card, context.id)) drawCards();
    return;
  }
  openCopyForm(card, () => {
    if (listId && button.isConnected) openList("wishes", listId);
  });
}
