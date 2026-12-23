let bulkTarget = null;
const selectedCards = new Set();
function isBulkSelection() {
  return bulkTarget !== null;
}
function setBulkTarget(target) {
  selectedCards.clear();
  bulkTarget = target;
}
function chooseBinderCards() {
  const b = currentBinder();
  binderTarget = binderPage * b.pageSize;
  closeModal();
  openCatalog(
    "",
    {
      key: "binder-slot",
      id: b.id,
      name: b.name,
      slot: binderTarget,
      multiple: true,
    },
    "Cartes",
  );
}
// Ajout multiple : on passe tout de suite en sélection (plus de fenêtre au
// départ). La destination se choisit dans la barre du bas ; la dernière
// choisie est reprise la fois suivante, le temps de la visite.
let lastBulkDestination = null;
function bulkDestinations() {
  const targets = [
    { key: "inventory", name: "Cartes à ranger" },
    ...state.binders.map(({ id, name, icon }) => ({
      key: "binder-slot",
      id,
      name,
      icon,
      slot: 0,
    })),
    ...state.wishes.map(({ id, name }) => ({ key: "wishes", id, name })),
  ];
  if (!state.wishes.length) targets.push({ key: "wishes", name: "À trouver" });
  return targets;
}
function sameDestination(a, b) {
  return !!a && !!b && a.key === b.key && (a.id || "") === (b.id || "");
}
function startBulkSelection() {
  function begin(target) {
    if (page === "Mes cartes") openCatalog("", null, "Cartes");
    setBulkTarget(target);
    render();
  }
  if (context) return begin(context);
  const targets = bulkDestinations();
  begin(
    targets.find((t) => sameDestination(t, lastBulkDestination)) || targets[0],
  );
}
// Barre du bas de la sélection (catalog/view.js).
function bulkBar() {
  const locked = !!context?.multiple && bulkTarget === context;
  const icon = (target) =>
    target.key === "binder-slot"
      ? `<img src="${binderIconSrc(binderIcons.has(target.icon) ? target.icon : "poke-ball")}" alt="" width="28" height="28">`
      : `<span class="bulk-dest-icon${target.key === "wishes" ? " coeur-bille" : ""}" aria-hidden="true">${target.key === "wishes" ? '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg>' : "▤"}</span>`;
  const dest = `${icon(bulkTarget)}<span class="bulk-dest-name">${esc(bulkTarget.name)}</span>`;
  return `<div class="bulk-bar"><div class="bulk-row"><strong id="bulkcount" role="status"></strong><button type="button" id="bulkclear">Tout retirer</button></div><div class="bulk-row">${
    locked
      ? `<span class="bulk-dest locked">${dest}</span>`
      : `<button type="button" class="bulk-dest" id="bulkdest" aria-label="Changer la destination : ${esc(bulkTarget.name)}">${dest}<span class="bulk-dest-caret" aria-hidden="true">▾</span></button>`
  }<button class="primary" type="button" id="bulkconfirm">Ajouter</button></div></div>`;
}
function bindBulkBar() {
  if (!$(".bulk-bar")) return;
  $("#bulkclear").onclick = () => {
    selectedCards.clear();
    updateBulkSelection();
  };
  $("#bulkconfirm").onclick = confirmBulkSelection;
  if ($("#bulkdest")) $("#bulkdest").onclick = chooseBulkDestination;
  updateBulkSelection();
}
function chooseBulkDestination() {
  const targets = bulkDestinations();
  const option = (target, i) =>
    `<button type="button" class="dest-option" data-dest="${i}" aria-pressed="${sameDestination(target, bulkTarget)}">${
      target.key === "binder-slot"
        ? `<img src="${binderIconSrc(binderIcons.has(target.icon) ? target.icon : "poke-ball")}" alt="" width="32" height="32">`
        : `<span class="bulk-dest-icon${target.key === "wishes" ? " coeur-bille" : ""}" aria-hidden="true">${target.key === "wishes" ? '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg>' : "▤"}</span>`
    }<span>${esc(target.name)}</span></button>`;
  const group = (key, title) => {
    const items = targets
      .map((t, i) => (t.key === key ? option(t, i) : ""))
      .join("");
    return items
      ? `<section class="dest-group"><h3>${title}</h3><div class="dest-list">${items}</div></section>`
      : "";
  };
  modal(
    `<div class="pop"><h2>Ajouter dans…</h2><div class="dest-picker">${group("inventory", "Ma collection")}${group("binder-slot", "Classeurs")}${group("wishes", "Souhaits")}</div></div>`,
  );
  document.querySelectorAll("[data-dest]").forEach(
    (button) =>
      (button.onclick = () => {
        const target = targets[Number(button.dataset.dest)];
        // Changer de destination garde les cartes déjà choisies.
        bulkTarget = target;
        lastBulkDestination = target;
        closeModal();
        $(".bulk-bar")?.replaceWith(
          document.createRange().createContextualFragment(bulkBar()),
        );
        bindBulkBar();
      }),
  );
}
function bulkToggle(id) {
  if (selectedCards.has(id)) selectedCards.delete(id);
  else selectedCards.add(id);
  updateBulkSelection(id);
}
function updateBulkSelection(id) {
  if (!isBulkSelection()) return;
  const selector = id ? `[data-quick="${CSS.escape(id)}"]` : "[data-quick]";
  document.querySelectorAll(selector).forEach((el) => {
    const cardId = el.dataset.quick;
    const selected = selectedCards.has(cardId);
    const label =
      (selected ? "Désélectionner " : "Sélectionner ") +
      (byCard.get(cardId)?.name || "la carte");
    if (!el.classList.contains("scan-add"))
      el.textContent = selected ? "✓" : "＋";
    const tile = el.closest(".cardtile");
    tile.classList.toggle("selected-card", selected);
    for (const control of [el, tile.querySelector("[data-card]")]) {
      control.setAttribute("aria-pressed", String(selected));
      control.setAttribute("aria-label", label);
    }
  });
  const size = selectedCards.size;
  const count = $("#bulkcount");
  if (count)
    count.textContent = size
      ? size + (size > 1 ? " cartes choisies" : " carte choisie")
      : "Aucune carte choisie";
  if ($("#bulkconfirm")) {
    $("#bulkconfirm").disabled = size === 0;
    $("#bulkconfirm").textContent = size ? `Ajouter (${size})` : "Ajouter";
  }
  if ($("#bulkclear")) $("#bulkclear").hidden = size === 0;
}
function finishBulkSelection() {
  setBulkTarget(null);
  if (context?.multiple) {
    const origin = context;
    context = null;
    if (origin.key === "wishes") {
      go("Souhaits");
      openList("wishes", origin.id);
      return;
    }
    page = "Classeur";
  }
  render();
}
async function confirmBulkSelection() {
  if (!bulkTarget || CollectionSync.busy || !ready || !selectedCards.size)
    return;
  if (bulkTarget !== context) lastBulkDestination = bulkTarget;
  const cards = [...selectedCards].map((id) => byCard.get(id));
  if (cards.some((c) => !c))
    return toast("Le catalogue a changé. Rouvre la sélection.");
  if (bulkTarget.key === "binder-slot") return confirmBinderSelection(cards);
  const wishes = bulkTarget.key === "wishes";
  const list =
    wishes &&
    (bulkTarget.id
      ? state.wishes.find((w) => w.id === bulkTarget.id)
      : defaultWishList());
  if (wishes && bulkTarget.id && !list)
    return toast("Cette liste de souhaits n’est plus disponible.");
  const existing = new Set(list ? list.entries.map((e) => e.cardId) : []);
  const additions = wishes ? cards.filter((c) => !existing.has(c.id)) : cards;
  if (wishes && (list?.entries.length || 0) + additions.length > 40000)
    return toast("Cette liste ne peut pas contenir autant de cartes.");
  const duplicates = cards.length - additions.length;
  if (!additions.length) {
    finishBulkSelection();
    return toast("Ces cartes sont déjà dans cette liste.");
  }
  const before = wishes ? null : celebrationSnapshot(cards);
  const saved = await CollectionSync.change(() => {
    if (wishes) appendWishes(additions, list);
    else for (const card of cards) addInventoryCopy(card, "non précisée");
  });
  if (!saved) return;
  finishBulkSelection();
  const count = additions.length;
  if (!wishes) return celebrateAdd(cards, 1, before);
  toast(
    count +
      (count === 1 ? " carte ajoutée" : " cartes ajoutées") +
      (wishes ? " aux souhaits" : " à l’inventaire") +
      (duplicates ? ` · ${duplicates} déjà dans la liste` : ""),
  );
}
// Vers un classeur : les cartes sont ajoutées à la collection (+1 exemplaire,
// version non précisée, modifiable ensuite) et rangées tout de suite dans les
// places libres à partir de la page ouverte. Les retirer du classeur les
// renvoie dans « Cartes à ranger ».
async function confirmBinderSelection(cards) {
  const target = bulkTarget;
  const b = state.binders.find((binder) => binder.id === target.id);
  if (!b) return toast("Ce classeur n’est plus disponible.");
  const plan = BinderModel.bulkPlan(b, cards.length, target.slot);
  if (plan.pages > 5000) return toast("Ce classeur n’a plus assez de places.");
  if (state.cards.length + cards.length > 40000)
    return toast("Ta collection a atteint sa capacité maximale.");
  const before = celebrationSnapshot(cards);
  const saved = await CollectionSync.change(() =>
    BinderModel.putMany(
      state,
      b,
      cards,
      target.slot,
      "non précisée",
      "new",
      () => crypto.randomUUID(),
    ),
  );
  if (!saved) return;
  if (context?.multiple)
    binderPage = Math.floor(plan.positions[0] / b.pageSize);
  finishBulkSelection();
  celebrateAdd(cards, 1, before, { place: "Rangées dans « " + b.name + " »" });
}

// Glisser le doigt pour cocher plusieurs cartes, comme dans Photos sur
// iPhone : un geste qui part sur le côté depuis une carte coche (ou décoche,
// si elle l'était) toutes les cartes entre elle et le doigt, dans l'ordre de
// la grille ; revenir en arrière rend aux autres leur état d'avant. Un geste
// vers le haut ou le bas reste un défilement (touch-action: pan-y). Au doigt,
// appuyer un instant sur une carte lance aussi le geste, dans tous les sens.
// Près du haut ou du bas de l'écran, la page défile toute seule.
const dragSelect = {
  pointer: null,
  start: null,
  tiles: [],
  startIndex: -1,
  adding: true,
  before: null,
  active: false,
  last: null,
  frame: 0,
  hold: 0,
  justDragged: false,
};
function dragTileCard(tile) {
  return tile?.querySelector("[data-quick]")?.dataset.quick || null;
}
function dragApply(x, y) {
  const tile = document.elementFromPoint(x, y)?.closest("#cardgrid .cardtile");
  const index = tile ? dragSelect.tiles.indexOf(tile) : -1;
  if (index < 0) return;
  const low = Math.min(index, dragSelect.startIndex),
    high = Math.max(index, dragSelect.startIndex);
  dragSelect.tiles.forEach((t, i) => {
    const id = dragTileCard(t);
    if (!id) return;
    const want =
      i >= low && i <= high ? dragSelect.adding : dragSelect.before.has(id);
    if (want) selectedCards.add(id);
    else selectedCards.delete(id);
  });
  updateBulkSelection();
}
function dragLoop() {
  dragSelect.frame = 0;
  if (!dragSelect.active || !dragSelect.last) return;
  const { x, y } = dragSelect.last;
  const bar = $(".bulk-bar")?.getBoundingClientRect().top ?? innerHeight;
  const edge = 70;
  const speed =
    y < edge
      ? -Math.ceil((edge - y) / 4)
      : y > bar - edge
        ? Math.ceil((y - (bar - edge)) / 4)
        : 0;
  if (speed) window.scrollBy(0, speed);
  dragApply(x, y);
  if (speed) dragSelect.frame = requestAnimationFrame(dragLoop);
}
// Début, suite et fin d'un geste, communs à la souris et au doigt.
function dragBegin(target, x, y, pointer) {
  if (!isBulkSelection() || dragSelect.pointer !== null) return false;
  const tile = target?.closest?.("#cardgrid .cardtile");
  const id = dragTileCard(tile);
  if (!id) return false;
  dragSelect.pointer = pointer;
  dragSelect.start = { x, y };
  dragSelect.tiles = [...document.querySelectorAll("#cardgrid .cardtile")];
  dragSelect.startIndex = dragSelect.tiles.indexOf(tile);
  dragSelect.adding = !selectedCards.has(id);
  dragSelect.before = new Set(selectedCards);
  dragSelect.active = false;
  return true;
}
function dragActivate() {
  dragSelect.active = true;
  document.body.classList.add("drag-selecting");
}
// Renvoie false si le geste est un défilement (on laisse faire la page).
function dragMove(x, y) {
  const dx = x - dragSelect.start.x,
    dy = y - dragSelect.start.y;
  if (!dragSelect.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
      dragFinish(); // c'est un défilement
      return false;
    }
    if (Math.abs(dx) < 10) return true;
    dragActivate();
  }
  dragSelect.last = { x, y };
  if (!dragSelect.frame) dragSelect.frame = requestAnimationFrame(dragLoop);
  return true;
}
function dragFinish() {
  clearTimeout(dragSelect.hold);
  if (dragSelect.active) dragSelect.justDragged = true;
  dragSelect.pointer = null;
  dragSelect.active = false;
  dragSelect.last = null;
  cancelAnimationFrame(dragSelect.frame);
  dragSelect.frame = 0;
  document.body.classList.remove("drag-selecting");
  setTimeout(() => (dragSelect.justDragged = false), 400);
}
// Souris et stylet.
document.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch" || event.button > 0) return;
  dragBegin(event.target, event.clientX, event.clientY, event.pointerId);
});
document.addEventListener(
  "pointermove",
  (event) => {
    if (event.pointerType === "touch") return;
    if (event.pointerId !== dragSelect.pointer) return;
    if (dragMove(event.clientX, event.clientY) && dragSelect.active)
      event.preventDefault();
  },
  { passive: false },
);
function dragEnd(event) {
  if (event.pointerType === "touch") return;
  if (event.pointerId !== dragSelect.pointer) return;
  dragFinish();
}
document.addEventListener("pointerup", dragEnd);
document.addEventListener("pointercancel", dragEnd);
// Doigt (iPhone compris) : glisser sur le côté, ou appuyer un instant puis
// glisser dans n'importe quel sens. Une fois le geste lancé, la page ne
// défile plus que toute seule, près des bords.
document.addEventListener(
  "touchstart",
  (event) => {
    if (event.touches.length !== 1) {
      if (dragSelect.pointer === "touch") dragFinish();
      return;
    }
    const touch = event.touches[0];
    if (!dragBegin(event.target, touch.clientX, touch.clientY, "touch")) return;
    dragSelect.hold = setTimeout(() => {
      if (dragSelect.pointer !== "touch" || dragSelect.active) return;
      dragActivate();
      navigator.vibrate?.(10);
      dragApply(dragSelect.start.x, dragSelect.start.y);
    }, 300);
  },
  { passive: true },
);
document.addEventListener(
  "touchmove",
  (event) => {
    if (dragSelect.pointer !== "touch") return;
    const touch = event.touches[0];
    if (!touch) return;
    if (!dragSelect.active) {
      const dx = touch.clientX - dragSelect.start.x,
        dy = touch.clientY - dragSelect.start.y;
      if (Math.hypot(dx, dy) > 6) clearTimeout(dragSelect.hold);
    }
    if (dragMove(touch.clientX, touch.clientY) && dragSelect.active)
      if (event.cancelable) event.preventDefault();
  },
  { passive: false },
);
for (const type of ["touchend", "touchcancel"])
  document.addEventListener(type, () => {
    if (dragSelect.pointer === "touch") dragFinish();
  });
// Le toucher qui termine un glissé ne doit pas recocher la dernière carte.
document.addEventListener(
  "click",
  (event) => {
    if (dragSelect.justDragged && event.target.closest("#cardgrid")) {
      event.stopPropagation();
      event.preventDefault();
      dragSelect.justDragged = false;
    }
  },
  true,
);
