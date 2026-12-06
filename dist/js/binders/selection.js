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
function startBulkSelection() {
  function begin(target) {
    if (page === "Mes cartes") openCatalog("", null, "Cartes");
    setBulkTarget(target);
    render();
  }
  if (context) return begin(context);
  const targets = [
    { key: "inventory", name: "Inventaire" },
    ...state.wishes.map(({ id, name }) => ({ key: "wishes", id, name })),
    ...state.binders.map(({ id, name }) => ({
      key: "binder-slot",
      id,
      name,
      slot: 0,
    })),
  ];
  if (!state.wishes.length) targets.push({ key: "wishes", name: "À trouver" });
  const group = (key, label) => {
    const options = targets
      .map((target, i) =>
        target.key === key
          ? `<option value="${i}">${esc(target.name)}</option>`
          : "",
      )
      .join("");
    return options ? `<optgroup label="${label}">${options}</optgroup>` : "";
  };
  modal(`<h2>Ajout multiple</h2><label for="bulk-destination">Où ajouter les cartes ?</label>
    <select id="bulk-destination"><option value="0">Inventaire</option>${group("wishes", "Listes de souhaits")}${group("binder-slot", "Classeurs")}</select>
    <button class="primary" type="button" id="bulk-start">Choisir les cartes</button>`);
  $("#bulk-start").onclick = () => {
    const target = targets[Number($("#bulk-destination").value)];
    closeModal();
    begin(target);
  };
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
    count.textContent =
      size + (size > 1 ? " cartes sélectionnées" : " carte sélectionnée");
  if ($("#bulkconfirm")) $("#bulkconfirm").disabled = size === 0;
  if ($("#bulkclear")) $("#bulkclear").disabled = size === 0;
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
  modal(
    `<h2>Ajouter ${quantity}</h2><p class="note">${esc(b.name)} · Dans l’ordre de sélection, à partir de la page ${Math.floor(target.slot / b.pageSize) + 1}.${plan.extraPages ? " Pages supplémentaires : " + plan.extraPages + "." : ""}</p><label for="bulkkind">Ajouter comme</label><select id="bulkkind"><option value="new">Exemplaires possédés (+1 par carte)</option><option value="existing" ${allOwned ? "" : "disabled"}>Ranger depuis mon inventaire${allOwned ? "" : " (cartes indisponibles)"}</option><option value="reserve">Cartes manquantes · réserver les places</option></select><label for="bulkvariant">Version pour cette sélection</label><select id="bulkvariant"><option value="non précisée">Non précisée</option><option>Normale</option><option>Holographique</option><option>Reverse</option></select><button class="primary" id="bulkplace">Placer ${quantity} dans le classeur</button><button class="secondary" id="bulkcancel">Revenir à la sélection</button>`,
  );
  $("#bulkkind").onchange = () => {
    $("#bulkvariant").disabled = $("#bulkkind").value === "existing";
  };
  $("#bulkcancel").onclick = closeModal;
  $("#bulkplace").onclick = async () => {
    if (CollectionSync.busy) return;
    const kind = $("#bulkkind").value,
      variant = $("#bulkvariant").value;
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
