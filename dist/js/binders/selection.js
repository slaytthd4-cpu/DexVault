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
    { key: "inventory", name: "Inventaire" },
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
      : `<span class="bulk-dest-icon" aria-hidden="true">${target.key === "wishes" ? "♡" : "▤"}</span>`;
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
        : `<span class="bulk-dest-icon" aria-hidden="true">${target.key === "wishes" ? "♡" : "▤"}</span>`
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
    `<h2>Ajouter dans…</h2><div class="dest-picker">${group("inventory", "Ma collection")}${group("binder-slot", "Classeurs")}${group("wishes", "Souhaits")}</div>`,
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
function confirmBinderSelection(cards) {
  const target = bulkTarget;
  const b = state.binders.find((binder) => binder.id === target.id);
  if (!b) return toast("Ce classeur n’est plus disponible.");
  const plan = BinderModel.bulkPlan(b, cards.length, target.slot);
  if (plan.pages > 5000) return toast("Ce classeur n’a plus assez de places.");
  const available = new Map();
  for (const copy of state.cards)
    if (!copy.binder && copy.qty > 0 && !available.has(copy.cardId))
      available.set(copy.cardId, copy);
  const allOwned = cards.every((card) => available.has(card.id));
  const quantity = cards.length + (cards.length === 1 ? " carte" : " cartes");
  let kind = "new",
    variant = "non précisée";
  const chips = (name, options, current) =>
    options
      .map(
        ([value, label, disabled]) =>
          `<button type="button" class="bulk-choice" data-${name}="${esc(value)}" aria-pressed="${value === current}" ${disabled ? "disabled" : ""}>${label}</button>`,
      )
      .join("");
  modal(
    `<h2>Ajouter ${quantity}</h2><div class="dest-picker"><p class="bulk-place-note">${esc(b.name)} · page ${Math.floor(target.slot / b.pageSize) + 1}${plan.extraPages ? ` · +${plan.extraPages} page${plan.extraPages > 1 ? "s" : ""}` : ""}</p>
    <section class="dest-group"><h3>Ces cartes</h3><div class="bulk-choices stacked">${chips(
      "kind",
      [
        [
          "new",
          "<strong>Je les ai</strong><small>+1 exemplaire par carte</small>",
        ],
        [
          "existing",
          `<strong>Ranger mes cartes à ranger</strong><small>${allOwned ? "Sans en ajouter" : "Pas toutes dans mes cartes à ranger"}</small>`,
          !allOwned,
        ],
        [
          "reserve",
          "<strong>Je les cherche</strong><small>Réserver les places</small>",
        ],
      ],
      kind,
    )}</div></section>
    <section class="dest-group" id="bulkversion"><h3>Version</h3><div class="bulk-choices">${chips(
      "variant",
      [
        ["non précisée", "Non précisée"],
        ["Normale", "Normale"],
        ["Holographique", "Holo"],
        ["Reverse", "Reverse"],
      ],
      variant,
    )}</div></section>
    <button class="primary" id="bulkplace">Placer ${quantity}</button></div>`,
  );
  $(".dest-picker").onclick = (e) => {
    const chip = e.target.closest(".bulk-choice");
    if (!chip || chip.disabled) return;
    if (chip.dataset.kind) kind = chip.dataset.kind;
    if (chip.dataset.variant) variant = chip.dataset.variant;
    for (const b of document.querySelectorAll(".bulk-choice"))
      b.setAttribute(
        "aria-pressed",
        String(
          b.dataset.kind
            ? b.dataset.kind === kind
            : b.dataset.variant === variant,
        ),
      );
    $("#bulkversion").hidden = kind === "existing";
  };
  $("#bulkplace").onclick = async () => {
    if (CollectionSync.busy) return;
    if (kind === "new" && state.cards.length + cards.length > 40000)
      return toast("Ta collection a atteint sa capacité maximale.");
    const before = celebrationSnapshot(cards);
    const saved = await CollectionSync.change(() => {
      if (kind === "existing") {
        cards.forEach((card, index) => {
          const copy = available.get(card.id);
          BinderModel.put(
            state,
            b,
            plan.positions[index],
            card,
            copy.variant,
            "existing:" + copy.id,
            crypto.randomUUID(),
          );
        });
        b.pageCount = plan.pages;
      } else
        BinderModel.putMany(state, b, cards, target.slot, variant, kind, () =>
          crypto.randomUUID(),
        );
    });
    if (!saved) return;
    if (context?.multiple)
      binderPage = Math.floor(plan.positions[0] / b.pageSize);
    closeModal();
    finishBulkSelection();
    if (kind === "new")
      celebrateAdd(cards, 1, before, {
        place: "Rangées dans « " + b.name + " »",
      });
    else
      toast(
        quantity +
          (kind === "reserve" ? " en réservation" : " dans le classeur"),
      );
  };
}

// Glisser le doigt pour cocher plusieurs cartes, comme dans Photos sur
// iPhone : un geste qui part sur le côté depuis une carte coche (ou décoche,
// si elle l'était) toutes les cartes entre elle et le doigt, dans l'ordre de
// la grille ; revenir en arrière rend aux autres leur état d'avant. Un geste
// vers le haut ou le bas reste un défilement (touch-action: pan-y). Près du
// haut ou du bas de l'écran, la page défile toute seule.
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
document.addEventListener("pointerdown", (event) => {
  if (!isBulkSelection() || event.button > 0 || dragSelect.pointer !== null)
    return;
  const tile = event.target.closest("#cardgrid .cardtile");
  const id = dragTileCard(tile);
  if (!id) return;
  dragSelect.pointer = event.pointerId;
  dragSelect.start = { x: event.clientX, y: event.clientY };
  dragSelect.tiles = [...document.querySelectorAll("#cardgrid .cardtile")];
  dragSelect.startIndex = dragSelect.tiles.indexOf(tile);
  dragSelect.adding = !selectedCards.has(id);
  dragSelect.before = new Set(selectedCards);
  dragSelect.active = false;
});
document.addEventListener(
  "pointermove",
  (event) => {
    if (event.pointerId !== dragSelect.pointer) return;
    const dx = event.clientX - dragSelect.start.x,
      dy = event.clientY - dragSelect.start.y;
    if (!dragSelect.active) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        dragSelect.pointer = null; // c'est un défilement
        return;
      }
      if (Math.abs(dx) < 12) return;
      dragSelect.active = true;
      document.body.classList.add("drag-selecting");
    }
    event.preventDefault();
    dragSelect.last = { x: event.clientX, y: event.clientY };
    if (!dragSelect.frame) dragSelect.frame = requestAnimationFrame(dragLoop);
  },
  { passive: false },
);
function dragEnd(event) {
  if (event.pointerId !== dragSelect.pointer) return;
  if (dragSelect.active) dragSelect.justDragged = true;
  dragSelect.pointer = null;
  dragSelect.active = false;
  dragSelect.last = null;
  cancelAnimationFrame(dragSelect.frame);
  dragSelect.frame = 0;
  document.body.classList.remove("drag-selecting");
  setTimeout(() => (dragSelect.justDragged = false), 400);
}
document.addEventListener("pointerup", dragEnd);
document.addEventListener("pointercancel", dragEnd);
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
