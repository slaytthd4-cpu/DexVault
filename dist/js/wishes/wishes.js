function wished(id) {
  return state.wishes.some((w) =>
    (w.entries || []).some((e) => e.cardId === id),
  );
}
function defaultWishList() {
  return state.wishes.find((w) => w.name === "À trouver");
}
function appendWishes(cards, list) {
  if (!list) {
    list = { id: crypto.randomUUID(), name: "À trouver", entries: [] };
    state.wishes.push(list);
  }
  const existing = new Set(list.entries.map((entry) => entry.cardId));
  let added = 0;
  for (const card of cards) {
    if (existing.has(card.id)) continue;
    existing.add(card.id);
    list.entries.push({ cardId: card.id, name: card.name });
    added++;
  }
  return added;
}
async function putWish(c, listId) {
  const list = state.wishes.find((w) => w.id === listId) || defaultWishList();
  if (list?.entries.some((e) => e.cardId === c.id)) {
    toast("Cette carte est déjà dans cette liste");
    return false;
  }
  const saved = await CollectionSync.change(() => appendWishes([c], list));
  if (saved)
    celebrateAdd([c], 1, celebrationSnapshot([c]), {
      wish: (list || defaultWishList())?.name || "À trouver",
    });
  return saved;
}
function openList(key, id) {
  if (key === "binders") {
    openBinder(id);
    return;
  }
  const list = state[key].find((b) => b.id === id);
  if (!list) return;
  const scope = filterPreferenceKey("Souhaits");
  const wishFilters = readCardFilters(scope);
  let wishQuery = "";
  const entries = list.entries || [];
  modal(`<h2>${esc(list.name)}</h2>${cardFilterPanel(wishFilters, { wishlist: true, search: '<div class="search"><input type="search" data-wish-search aria-label="Rechercher dans la liste" placeholder="Nom ou numéro…"></div>' })}
    <p class="note" data-wish-count aria-live="polite"></p><div class="bindergrid scan-grid" data-wish-list="${esc(id)}"></div>
    <div data-wish-manual></div><button class="primary" id="addentry">＋ Ajouter plusieurs cartes</button>
    <button class="secondary" id="renamelist" type="button">Renommer la liste</button>
    <div class="danger-zone" role="group" aria-labelledby="wishdanger"><p class="note" id="wishdanger">Suppression · une confirmation sera demandée</p><button class="secondary danger" id="removelist" type="button">Supprimer la liste</button></div>`);
  $("#renamelist").onclick = () => renameWishList(id);
  $("#removelist").onclick = () => confirmRemoveWishList(id);
  const root = $("#modalbody");
  const draw = () => {
    const holdings = playerHoldings();
    const { own } = holdings;
    const otherFilters = { ...wishFilters, rarity: "" };
    const search = cardSearch(wishQuery);
    const candidates = [...new Set(entries.map((e) => e.cardId))]
      .map((cardId) => byCard.get(cardId))
      .filter(
        (c) =>
          c &&
          search.test(c) &&
          passesCardFilters(
            c,
            otherFilters,
            own.get(c.id) || 0,
            true,
            holdings,
          ),
      );
    const cards = filterByAvailableRarity(root, candidates, wishFilters, draw);
    const manual = entries.filter(
      (e) =>
        !e.cardId &&
        norm(e.name || "").includes(norm(wishQuery)) &&
        passesCardFilters({ setId: e.set }, wishFilters, 0, true),
    );
    const count = cards.length + manual.length;
    updateFilterResults(root, count);
    root.querySelector("[data-wish-count]").textContent =
      count + (count > 1 ? " cartes" : " carte");
    root.querySelector("[data-wish-list]").innerHTML = cards
      .map((c) => scanTile(c, own.get(c.id) || 0))
      .join("");
    root.querySelector("[data-wish-manual]").innerHTML = count
      ? manual.map((e) => `<div class="cardrow">${esc(e.name)}</div>`).join("")
      : `<div class="empty">${entries.length ? "Aucune carte ne correspond aux filtres." : "Choisissez vos cartes dans le catalogue."}</div>`;
    root.querySelector("[data-wish-list]").onclick = handleCardGridClick;
  };
  bindCardFilters(root, wishFilters, draw, scope);
  root.querySelector("[data-wish-search]").oninput = (event) => {
    wishQuery = event.target.value;
    draw();
  };
  draw();
  $("#addentry").onclick = () => {
    closeModal();
    openCatalog("", { key, id, name: list.name, multiple: true }, "Cartes");
  };
}

// Gestion des listes : ne touche jamais aux cartes possédées ni aux classeurs.
const WishModel = {
  rename(state, id, name) {
    const list = state.wishes.find((w) => w.id === id);
    if (!list) throw Error("Cette liste de souhaits n’existe plus.");
    list.name = name;
  },
  removeList(state, id) {
    const index = state.wishes.findIndex((w) => w.id === id);
    if (index < 0) throw Error("Cette liste de souhaits n’existe plus.");
    state.wishes.splice(index, 1);
  },
  removeCard(state, id, cardId) {
    const list = state.wishes.find((w) => w.id === id);
    if (!list) throw Error("Cette liste de souhaits n’existe plus.");
    list.entries = (list.entries || []).filter((e) => e.cardId !== cardId);
  },
};

// Encadré de la fiche quand on vient d'une liste de souhaits.
function wishPlace(listId, card) {
  const list = state.wishes.find((w) => w.id === listId);
  if (!list) return null;
  const inList = (list.entries || []).some((e) => e.cardId === card.id);
  return {
    html: `<h3 class="detail-place-title">Dans « ${esc(list.name)} »</h3>${
      inList
        ? '<button class="secondary" id="wishremove" type="button">Retirer de cette liste</button>'
        : '<p class="detail-place-where">Retirée de cette liste.</p>'
    }`,
    bind: () => {
      const button = $("#wishremove");
      if (!button) return;
      button.onclick = async () => {
        if (
          await CollectionSync.change(() =>
            WishModel.removeCard(state, listId, card.id),
          )
        ) {
          toast(`Retirée de « ${list.name} »`);
          openList("wishes", listId);
        }
      };
    },
  };
}

function renameWishList(id) {
  const list = state.wishes.find((w) => w.id === id);
  if (!list) return;
  modal(
    `<h2>Renommer la liste</h2><form id="renameform"><label for="wishname">Nom</label><input id="wishname" required maxlength="70" value="${esc(list.name)}"><button class="primary">Enregistrer</button><button class="secondary" type="button" id="renamecancel">Annuler</button></form>`,
  );
  $("#renamecancel").onclick = () => openList("wishes", id);
  $("#renameform").onsubmit = async (event) => {
    event.preventDefault();
    const name = $("#wishname").value.trim();
    if (!name) return;
    if (await CollectionSync.change(() => WishModel.rename(state, id, name))) {
      toast("Liste renommée");
      openList("wishes", id);
    }
  };
}

function confirmRemoveWishList(id) {
  const list = state.wishes.find((w) => w.id === id);
  if (!list) return;
  const count = (list.entries || []).length;
  modal(
    `<h2>Supprimer « ${esc(list.name)} » ?</h2><ul class="remove-summary"><li><b>${count}</b> souhait${count > 1 ? "s" : ""} retiré${count > 1 ? "s" : ""} avec la liste.</li><li>Tes cartes, tes classeurs et tes autres listes ne changent pas.</li></ul><p class="note">Cette suppression ne peut pas être annulée ensuite.</p><button class="primary" id="removecancel">Annuler</button><button class="secondary danger" id="removeconfirm">Supprimer la liste</button>`,
  );
  $("#removecancel").onclick = () => openList("wishes", id);
  $("#removeconfirm").onclick = async () => {
    if (await CollectionSync.change(() => WishModel.removeList(state, id))) {
      closeModal();
      render();
      toast(`« ${list.name} » supprimée`);
    }
  };
}
