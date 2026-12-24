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
// ♡ d'une carte : sans liste ouverte, une petite fenêtre demande dans
// quelle(s) liste(s) la mettre (pastilles à cocher, « ＋ Nouvelle liste »).
// Depuis une liste ouverte, la carte y va directement.
async function putWish(c, listId) {
  if (!c) return false;
  if (!listId) return chooseWishList(c);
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

// Fenêtre « Ajouter aux souhaits » : même pop-up en verre que « Ajouter à
// ma collection » (#copy-dialog, css/ajout.css). La carte, puis les listes
// en pastilles (celles qui ont déjà la carte sont cochées et grisées), la
// dernière liste choisie cochée d'office, et le bouton rouge ♥ Ajouter.
// Répond true une fois la carte ajoutée, false si la fenêtre est fermée.
function chooseWishList(card) {
  const dialog = $("#copy-dialog");
  if (dialog.open) return Promise.resolve(false);
  const lists = state.wishes.length
    ? state.wishes
    : [{ id: "", name: "À trouver", entries: [] }];
  const has = (list) => (list.entries || []).some((e) => e.cardId === card.id);
  const free = lists.filter((list) => !has(list));
  const last = DisplayPreferences.get(
    "listeSouhaits",
    free.map((list) => list.id),
    null,
  );
  const picked =
    last ??
    (free.find((list) => list.name === "À trouver") || free[0])?.id ??
    null;
  const chip = (list) =>
    `<label class="ca-chip${has(list) ? " ca-chip-done" : ""}"><input type="checkbox" name="list" value="${esc(list.id)}" ${has(list) || list.id === picked ? "checked" : ""} ${has(list) ? "disabled" : ""}><span>${has(list) ? "✓ " : ""}${esc(list.name)}</span></label>`;
  dialog.innerHTML = `<form class="ca ca-wish" novalidate>
    <div class="ca-head"><div class="ca-bar">
      <button type="button" class="ca-round ca-close" aria-label="Fermer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 id="copy-title" tabindex="-1" autofocus>Ajouter aux souhaits</h2>
    </div></div>
    <div class="ca-body">
      <div class="ca-tile ca-card">
        ${art(card)}
        <div class="ca-card-side"><p id="copy-card"><b>${esc(card.name)}</b><span>${japaneseFlag(card)}${esc(card.setName)} · ${cardNumber(card)}</span></p></div>
      </div>
      <div class="ca-tile" role="group" aria-labelledby="wish-pick-title">
        <span class="ca-title" id="wish-pick-title">Liste</span>
        <div class="ca-chips">${lists.map(chip).join("")}<label class="ca-chip ca-chip-new"><input type="checkbox" name="new" ${free.length ? "" : "checked"}><span>＋ Nouvelle liste</span></label></div>
        <input class="ca-new-name" name="newName" type="text" maxlength="70" placeholder="Nom de la liste" aria-label="Nom de la nouvelle liste" autocomplete="off" ${free.length ? "hidden" : ""}>
      </div>
      <p class="ca-error" role="alert" hidden></p>
    </div>
    <div class="ca-foot">
      <button type="submit" class="ca-add ca-add-wish"><span aria-hidden="true">♥</span> <span>Ajouter</span></button>
    </div>
  </form>`;
  const form = dialog.querySelector("form");
  const submit = form.querySelector('[type="submit"]');
  const cancel = form.querySelector(".ca-close");
  const error = form.querySelector('[role="alert"]');
  const fresh = form.elements.new;
  const name = form.elements.newName;
  const chosen = () => [
    ...form.querySelectorAll('input[name="list"]:checked:not(:disabled)'),
  ];
  const sync = () => {
    name.hidden = !fresh.checked;
    submit.disabled = !chosen().length && !fresh.checked;
  };
  fresh.onchange = () => {
    sync();
    if (fresh.checked) name.focus();
  };
  form.onchange = sync;
  sync();
  return new Promise((resolve) => {
    let saved = false;
    cancel.onclick = () => dialog.close();
    dialog.oncancel = (event) => {
      if (cancel.disabled) event.preventDefault();
    };
    dialog.addEventListener("close", () => resolve(saved), { once: true });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      const title = name.value.trim();
      if (fresh.checked && !title) {
        error.textContent = "Donne un nom à la nouvelle liste.";
        error.hidden = false;
        name.focus();
        return;
      }
      const ids = chosen().map((input) => input.value);
      // Un nom déjà pris : la carte va dans cette liste, sans doublon.
      const same =
        fresh.checked &&
        state.wishes.find(
          (w) =>
            w.name.toLocaleLowerCase("fr") === title.toLocaleLowerCase("fr"),
        );
      if (same && !ids.includes(same.id)) ids.push(same.id);
      const before = celebrationSnapshot([card]);
      const newId = fresh.checked && !same ? crypto.randomUUID() : null;
      submit.disabled = cancel.disabled = true;
      error.hidden = true;
      const ok = await CollectionSync.change(() => {
        const targets = ids.map(
          (id) => state.wishes.find((w) => w.id === id) || null,
        );
        if (newId) {
          const list = { id: newId, name: title, entries: [] };
          state.wishes.push(list);
          targets.push(list);
        }
        for (const list of targets) appendWishes([card], list);
      });
      submit.disabled = cancel.disabled = false;
      if (!ok) {
        error.textContent =
          $("#toast .toast-text")?.textContent ||
          "L’ajout n’a pas pu être confirmé.";
        error.hidden = false;
        return;
      }
      const names = state.wishes
        .filter((w) => w.id === newId || ids.includes(w.id))
        .map((w) => w.name);
      const remembered = newId || same?.id || ids.find(Boolean);
      if (remembered) DisplayPreferences.set("listeSouhaits", remembered);
      saved = true;
      dialog.close();
      celebrateAdd([card], 1, before, {
        wish: names.length ? names : "À trouver",
      });
    };
    dialog.showModal();
    dialog.scrollTop = 0;
  });
}
// Page d'une liste de souhaits (maquette) : sur le décor, les listes en
// pastilles de verre, la recherche et les filtres communs, puis la mosaïque
// des cartes. Sous chaque carte, une petite tuile en verre : la cote et le ♥
// rouge qui retire la carte de cette liste. Rien n'est posé sur les cartes.
let wishListId = null,
  wishQuery = "",
  wishRedraw = null;
function openList(key, id) {
  if (key === "binders") {
    openBinder(id);
    return;
  }
  if (!state.wishes.some((w) => w.id === id)) return;
  if (wishListId !== id) wishQuery = "";
  wishListId = id;
  context = null;
  page = "Souhait";
  closeModal();
  render();
  window.scrollTo(0, 0);
}
function currentWishList() {
  return state.wishes.find((w) => w.id === wishListId);
}
function renderWishList() {
  const list = currentWishList();
  wishRedraw = null;
  if (!list) return go("Souhaits");
  const id = list.id;
  const entries = list.entries || [];
  const scope = filterPreferenceKey("Souhaits");
  const wishFilters = readCardFilters(scope);
  $("#title").textContent = list.name;
  $("#main").innerHTML = `<div class="wl-top">
      ${backButton("Retour aux listes de souhaits")}
      <div class="wl-tabs"><span class="wl-tab"><b>${esc(list.name)}</b><span>${entries.length}</span></span></div>
      <button type="button" id="wishmenu" class="wl-round" aria-label="Options de la liste" aria-haspopup="dialog"><span aria-hidden="true">···</span></button>
    </div>
    ${cardFilterPanel(wishFilters, { wishlist: true, search: `<div class="search"><input type="search" data-wish-search aria-label="Rechercher dans la liste" placeholder="Nom ou numéro…" value="${esc(wishQuery)}"></div>` })}
    <p class="wl-sum" aria-live="polite"><span data-wish-count></span><b data-wish-total></b></p>
    <div class="wl-grid" data-wish-list="${esc(id)}"></div>
    <div class="wl-manual" data-wish-manual></div>
    <button class="primary wl-add" id="addentry" type="button">＋ Ajouter plusieurs cartes</button>`;
  const root = $("#main");
  $("#back").onclick = () => go("Souhaits");
  $("#wishmenu").onclick = () => wishListMenu(id);
  let shown = [];
  const draw = () => {
    if (!root.querySelector(`[data-wish-list="${CSS.escape(id)}"]`)) return;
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
    shown = filterByAvailableRarity(root, candidates, wishFilters, draw);
    const manual = entries.filter(
      (e) =>
        !e.cardId &&
        norm(e.name || "").includes(norm(wishQuery)) &&
        passesCardFilters({ setId: e.set }, wishFilters, 0, true),
    );
    const count = shown.length + manual.length;
    updateFilterResults(root, count);
    root.querySelector("[data-wish-count]").textContent =
      count + (count > 1 ? " cartes" : " carte");
    root.querySelector("[data-wish-list]").innerHTML = shown
      .map((c) => wishTile(c, own.has(c.id)))
      .join("");
    root.querySelector("[data-wish-manual]").innerHTML = count
      ? manual.map((e) => `<div class="wl-row">${esc(e.name)}</div>`).join("")
      : `<div class="empty"><strong>${entries.length ? "Aucune carte ne correspond aux filtres." : "Cette liste est vide."}</strong></div>`;
    showWishPrices(root, list);
  };
  wishRedraw = draw;
  bindCardFilters(root, wishFilters, draw, scope);
  root.querySelector("[data-wish-search]").oninput = (event) => {
    wishQuery = event.target.value;
    draw();
  };
  root.querySelector("[data-wish-list]").onclick = async (event) => {
    const button = event.target.closest("[data-card], [data-unwish]");
    const card =
      button && byCard.get(button.dataset.card || button.dataset.unwish);
    if (!card) return;
    if (button.dataset.card) return cardDetail(card.id, shown, "Collection");
    // ♥ rouge : la carte quitte cette liste (les autres listes ne bougent pas).
    button.disabled = true;
    const tile = button.closest(".wl-card");
    tile?.classList.add("leaving");
    if (
      await CollectionSync.change(() =>
        WishModel.removeCard(state, id, card.id),
      )
    ) {
      toast(`${card.name} retirée de « ${list.name} »`);
      render();
    } else {
      button.disabled = false;
      tile?.classList.remove("leaving");
    }
  };
  draw();
  $("#addentry").onclick = () =>
    openCatalog(
      "",
      { key: "wishes", id, name: list.name, multiple: true },
      "Cartes",
    );
}
function wishTile(c, found) {
  const price = cardMarketValue(c.id);
  return `<div class="wl-card${found ? " found" : ""}">
    <button type="button" class="wl-art" data-card="${esc(c.id)}" aria-label="Voir ${esc(c.name)}, ${cardNumber(c)}">${art(c)}</button>
    <div class="wl-foot">${found ? '<span class="wl-found" role="img" aria-label="Déjà dans ta collection">✓</span>' : ""}${japaneseFlag(c)}<span class="wl-price" data-wl-price="${esc(c.id)}">${price ? euros.format(price) : ""}</span><button type="button" class="wl-heart" data-unwish="${esc(c.id)}" aria-label="Retirer ${esc(c.name)} de la liste"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg></button></div>
  </div>`;
}
// Cotes Cardmarket sous chaque carte et valeur de la liste, dès qu'elles
// sont connues.
function showWishPrices(root, list) {
  const ids = (list.entries || []).map((e) => e.cardId).filter(Boolean);
  loadMarketPrices(ids).then(() => {
    if (!root.isConnected) return;
    for (const el of root.querySelectorAll("[data-wl-price]")) {
      const value = cardMarketValue(el.dataset.wlPrice);
      // Carte sans cote Cardmarket : on le dit, plutôt qu'une case vide.
      el.textContent = value ? euros.format(value) : "Pas de cote";
      el.classList.toggle("sans-cote", !value);
    }
    const total = ids.reduce(
      (sum, cardId) => sum + (cardMarketValue(cardId) || 0),
      0,
    );
    const el = root.querySelector("[data-wish-total]");
    if (el) el.textContent = total ? euros.format(total) : "";
  });
}
// Fiche fermée (carte ajoutée, cœur éteint…) : la mosaïque se met à jour.
globalThis.document?.getElementById("modal")?.addEventListener("close", () => {
  if (page === "Souhait" && wishRedraw && !$("#modal").open) wishRedraw();
});

function wishListMenu(id) {
  const list = state.wishes.find((w) => w.id === id);
  if (!list) return;
  modal(
    `<div class="pop"><h2>${esc(list.name)}</h2><div class="pop-list"><button type="button" class="pop-row" id="renamelist"><span class="pop-ico" aria-hidden="true">✎</span><span class="pop-label">Renommer la liste</span><i aria-hidden="true">›</i></button></div><div class="pop-list"><button type="button" class="pop-row danger" id="removelist"><span class="pop-ico" aria-hidden="true">🗑</span><span class="pop-label">Supprimer la liste</span><i aria-hidden="true">›</i></button></div></div>`,
  );
  $("#renamelist").onclick = () => renameWishList(id);
  $("#removelist").onclick = () => confirmRemoveWishList(id);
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

function renameWishList(id) {
  const list = state.wishes.find((w) => w.id === id);
  if (!list) return;
  modal(
    `<div class="pop"><h2>Renommer la liste</h2><form id="renameform"><input id="wishname" required maxlength="70" value="${esc(list.name)}" aria-label="Nom de la liste" autocomplete="off"><div class="pop-actions"><button class="pop-btn" type="button" id="renamecancel">Annuler</button><button class="pop-btn primary">Enregistrer</button></div></form></div>`,
  );
  $("#renamecancel").onclick = closeModal;
  $("#renameform").onsubmit = async (event) => {
    event.preventDefault();
    const name = $("#wishname").value.trim();
    if (!name) return;
    if (await CollectionSync.change(() => WishModel.rename(state, id, name))) {
      closeModal();
      render();
      toast("Liste renommée");
    }
  };
}

function confirmRemoveWishList(id) {
  const list = state.wishes.find((w) => w.id === id);
  if (!list) return;
  const count = (list.entries || []).length;
  modal(
    `<div class="pop"><h2>Supprimer « ${esc(list.name)} » ?</h2>${count ? `<p class="pop-text">${count} souhait${count > 1 ? "s" : ""} ${count > 1 ? "partent" : "part"} avec la liste.</p>` : ""}<div class="pop-actions"><button class="pop-btn" id="removecancel">Annuler</button><button class="pop-btn danger" id="removeconfirm">Supprimer</button></div></div>`,
  );
  $("#removecancel").onclick = closeModal;
  $("#removeconfirm").onclick = async () => {
    if (await CollectionSync.change(() => WishModel.removeList(state, id))) {
      closeModal();
      go("Souhaits");
      toast(`« ${list.name} » supprimée`);
    }
  };
}
