// Sprites Pokémon et objets distribués par https://github.com/PokeAPI/sprites.
const binderIconGroups = {
  "Poké Balls": [
    ["poke-ball", "Poké Ball"],
    ["great-ball", "Super Ball"],
    ["ultra-ball", "Hyper Ball"],
    ["master-ball", "Master Ball"],
    ["premier-ball", "Honor Ball"],
    ["luxury-ball", "Luxe Ball"],
  ],
  // Sprites animés (Pokémon Noir et Blanc) : dist/assets/binder-anim-<id>.gif
  Pokémon: [
    ["pikachu", "Pikachu"],
    ["charizard", "Dracaufeu"],
    ["charmander", "Salamèche"],
    ["bulbasaur", "Bulbizarre"],
    ["squirtle", "Carapuce"],
    ["piplup", "Tiplouf"],
    ["psyduck", "Psykokwak"],
    ["meowth", "Miaouss"],
    ["magikarp", "Magicarpe"],
    ["togepi", "Togepi"],
    ["jigglypuff", "Rondoudou"],
    ["snorlax", "Ronflex"],
    ["eevee", "Évoli"],
    ["vaporeon", "Aquali"],
    ["jolteon", "Voltali"],
    ["flareon", "Pyroli"],
    ["espeon", "Mentali"],
    ["umbreon", "Noctali"],
    ["leafeon", "Phyllali"],
    ["glaceon", "Givrali"],
    ["gengar", "Ectoplasma"],
    ["arcanine", "Arcanin"],
    ["lapras", "Lokhlass"],
    ["gyarados", "Léviator"],
    ["dragonite", "Dracolosse"],
    ["gardevoir", "Gardevoir"],
    ["absol", "Absol"],
    ["lucario", "Lucario"],
    ["zoroark", "Zoroark"],
    ["tyranitar", "Tyranocif"],
    ["garchomp", "Carchacrok"],
    ["mew", "Mew"],
    ["mewtwo", "Mewtwo"],
    ["celebi", "Celebi"],
    ["jirachi", "Jirachi"],
    ["lugia", "Lugia"],
    ["rayquaza", "Rayquaza"],
    ["kyogre", "Kyogre"],
    ["groudon", "Groudon"],
    ["darkrai", "Darkrai"],
    ["reshiram", "Reshiram"],
    ["zekrom", "Zekrom"],
  ],
};
const animatedBinderIcons = new Set(
  binderIconGroups["Pokémon"].map(([id]) => id),
);
function binderIconSrc(id) {
  return animatedBinderIcons.has(id)
    ? `/assets/binder-anim-${id}.gif`
    : `/assets/binder-${id}.webp`;
}
const binderIcons = new Map(Object.values(binderIconGroups).flat());

function binderIconPicker(current) {
  const selected = binderIcons.has(current) ? current : "poke-ball";
  return `<fieldset class="binder-icon-picker"><legend>Icône du classeur</legend>${Object.entries(
    binderIconGroups,
  )
    .map(
      ([group, icons]) =>
        `<div class="binder-icon-group"><strong>${group}</strong><div>${icons
          .map(
            ([id, name]) =>
              `<label><input type="radio" name="binderIcon" value="${id}" ${id === selected ? "checked" : ""}><span><img src="${binderIconSrc(id)}" width="36" height="36" alt="" loading="lazy">${name}</span></label>`,
          )
          .join("")}</div></div>`,
    )
    .join("")}</fieldset>`;
}

function binderListContent(binder) {
  const icon = binderIcons.has(binder.icon) ? binder.icon : "poke-ball";
  const filled = binder.slots.filter((slot) => slot?.recordId).length;
  const capacity = binder.pageSize * binder.pageCount;
  return `<img class="binder-avatar${animatedBinderIcons.has(icon) ? " animated" : ""}" src="${binderIconSrc(icon)}" width="50" height="50" alt="${binderIcons.get(icon)}"><div><h3>${esc(binder.name)}</h3><small>${filled} / ${capacity} cartes · ${binder.pageCount} ${binder.pageCount === 1 ? "page" : "pages"}</small>${binder.id ? `<span class="binder-value" data-binder-value="${esc(binder.id)}"></span>` : ""}</div>`;
}

// Page Classeurs : chaque classeur en tuile aux couleurs de sa couverture
// (couleur, logo, effet), avec une barre de remplissage. Le même contenu sert
// d'aperçu dans la création d'un classeur et l'éditeur de couverture.
function binderTileContent(binder) {
  const icon = binderIcons.has(binder.icon) ? binder.icon : "poke-ball";
  const filled = binder.slots.filter((slot) => slot?.recordId).length;
  const capacity = binder.pageSize * binder.pageCount;
  const percent = capacity ? Math.round((filled / capacity) * 100) : 0;
  return `<span class="binder-tile-top">${binder.id ? `<span class="binder-value" data-binder-value="${esc(binder.id)}"></span>` : ""}</span><span class="binder-tile-title"><img class="binder-avatar${animatedBinderIcons.has(icon) ? " animated" : ""}" src="${binderIconSrc(icon)}" width="30" height="30" alt="${binderIcons.get(icon)}"><strong class="binder-tile-name">${esc(binder.name)}</strong></span><span class="binder-tile-count">${filled} / ${capacity} cartes · ${binder.pageCount} ${binder.pageCount === 1 ? "page" : "pages"}</span><span class="binder-fill" role="img" aria-label="Rempli à ${percent} %"><i style="width:${percent}%"></i></span>`;
}
function binderTile(binder) {
  return `<button type="button" class="binder-tile" data-color="${esc(binder.cover?.color || "classic")}" data-pattern="${esc(binder.cover?.pattern || "plain")}" data-list="${esc(binder.id)}">${binderTileContent(binder)}</button>`;
}

function collections() {
  const key = page === "Classeurs" ? "binders" : "wishes";
  const count = state[key].length;
  const label = key === "binders" ? "classeur" : "liste de souhaits";
  const plural = key === "binders" ? "classeurs" : "listes de souhaits";
  if (key === "wishes") {
    renderWishLists();
    $("#new").onclick = () => createList();
    document
      .querySelectorAll("[data-list]")
      .forEach((b) => (b.onclick = () => openList(key, b.dataset.list)));
    return;
  }
  $("#main").innerHTML =
    `<div class="sectionhead"><p class="note">${count} ${count > 1 ? plural : label}</p><button class="primary" id="new">＋ ${key === "binders" ? "Créer un classeur" : "Créer une liste"}</button></div>${state[key].length ? `<div class="binder-shelf${count === 1 ? " single" : ""}">${state[key].map(binderTile).join("")}</div>` : `<div class="empty"><strong>${key === "binders" ? "Aucun classeur pour le moment." : "Aucune liste de souhaits pour le moment."}</strong></div>`}`;
  $("#new").onclick = () => createList();
  if (key === "binders") showBinderValues();
  function createList(onBinderCreated = openBinder) {
    modal(
      key === "binders"
        ? `<h2>Nouveau classeur</h2><form id="newform" class="binder-create">${binderCoverPreview()}<input id="listname" name="name" required maxlength="70" placeholder="Nom du classeur" aria-label="Nom du classeur" autocomplete="off">${binderPageFormat()}${binderAppearanceEditor(null, false)}<div class="cover-actions"><button class="primary">Créer</button></div></form>`
        : `<div class="pop"><h2>Nouvelle liste</h2><form id="newform"><input id="listname" name="name" required maxlength="70" placeholder="Nom de la liste" aria-label="Nom de la liste" autocomplete="off"><div class="pop-actions"><button type="button" class="pop-btn" id="newcancel">Annuler</button><button class="pop-btn primary">Créer</button></div></form></div>`,
    );
    if (key === "binders") bindAppearanceEditor($("#newform"));
    else $("#newcancel").onclick = closeModal;
    $("#newform").onsubmit = async (e) => {
      e.preventDefault();
      const form = new FormData(e.target);
      const cover = key === "binders" && selectedBinderCover(e.currentTarget);
      const name = form.get("name").trim();
      if (!name) return;
      const id = crypto.randomUUID();
      if (
        !(await CollectionSync.change(() => {
          state[key].push({
            id,
            name,
            entries: [],
            ...(key === "binders"
              ? {
                  icon: form.get("binderIcon"),
                  ...(cover ? { cover } : {}),
                  pageSize: Number(form.get("pageSize")),
                  pageCount: 1,
                  slots: [],
                }
              : {}),
          });
        }))
      )
        return;
      closeModal();
      if (key === "binders") onBinderCreated(id);
      else render();
    };
  }
  document
    .querySelectorAll("[data-list]")
    .forEach((b) => (b.onclick = () => openList(key, b.dataset.list)));
  if (key === "binders") renderUnfiledCards();
}

// Valeur de chaque classeur (cotes Cardmarket ou valeurs saisies), affichée
// dès que les cotes sont connues.
function showBinderValues() {
  const ids = state.cards
    .filter((r) => r.binder && r.cardId)
    .map((r) => r.cardId);
  loadMarketPrices(ids).then(() => {
    for (const el of document.querySelectorAll("[data-binder-value]")) {
      const value = binderValue(el.dataset.binderValue);
      el.textContent = value ? euros.format(value) : "";
    }
  });
}

// Page Souhaits : chaque liste en carte, avec un aperçu de ses cartes.
function renderWishLists() {
  const { own } = playerHoldings();
  const lists = state.wishes;
  $("#main").innerHTML =
    `<div class="wish-head"><p class="note">${lists.length} liste${lists.length > 1 ? "s" : ""}</p><button class="wish-new" id="new" type="button"><span aria-hidden="true">＋</span> Nouvelle liste</button></div>
  ${
    lists.length
      ? `<div class="wish-lists">${lists
          .map((list) => {
            const cards = (list.entries || [])
              .map((e) => byCard.get(e.cardId))
              .filter(Boolean);
            const found = cards.filter((c) => own.has(c.id)).length;
            const total = (list.entries || []).length;
            const pictured = cards.filter(
              (c) => c.image && !c.imageUnavailable,
            );
            const fan = pictured.slice(0, 3);
            return `<button class="wish-list-card" type="button" data-list="${esc(list.id)}">
              <span class="wish-fan count-${fan.length || 3}" aria-hidden="true">${fan.length ? fan.map((c) => `<img src="${esc(c.image)}/low.webp" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">`).join("") : '<i class="wish-blank"></i><i class="wish-blank"></i><i class="wish-blank"><svg class="nav-icon" viewBox="0 0 24 24"><use href="#nav-icon-heart"></use></svg></i>'}</span>
              <span class="wish-info"><strong>${esc(list.name)}</strong>
              <small>${total} carte${total > 1 ? "s" : ""}${found ? ` · <em>${found} trouvée${found > 1 ? "s" : ""}</em>` : ""}</small>
              <span class="wish-value" data-wish-value="${esc(list.id)}"></span>
              <span class="wish-progress"><i style="width:${total ? (found / total) * 100 : 0}%"></i></span></span>
              <span class="arrow" aria-hidden="true">›</span></button>`;
          })
          .join("")}</div>`
      : `<div class="wish-empty"><span class="wish-empty-heart coeur-bille bat" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg></span><strong>Aucune liste de souhaits</strong></div>`
  }`;
  if (ready) drawWishSuggestions($("#main"));
  const ids = lists
    .flatMap((l) => (l.entries || []).map((e) => e.cardId))
    .filter(Boolean);
  loadMarketPrices(ids).then(() => {
    for (const el of document.querySelectorAll("[data-wish-value]")) {
      const list = state.wishes.find((w) => w.id === el.dataset.wishValue);
      const value = (list?.entries || []).reduce(
        (sum, e) => sum + (cardMarketValue(e.cardId) || 0),
        0,
      );
      el.textContent = value ? "Valeur " + euros.format(value) : "";
    }
  });
}
