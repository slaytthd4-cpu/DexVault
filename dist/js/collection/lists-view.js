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
    ["eevee", "Évoli"],
    ["umbreon", "Noctali"],
    ["jigglypuff", "Rondoudou"],
    ["snorlax", "Ronflex"],
    ["gengar", "Ectoplasma"],
    ["mew", "Mew"],
    ["mewtwo", "Mewtwo"],
    ["lugia", "Lugia"],
    ["rayquaza", "Rayquaza"],
    ["darkrai", "Darkrai"],
    ["lucario", "Lucario"],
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

function collections() {
  const key = page === "Classeurs" ? "binders" : "wishes";
  const expanded =
    $("#unfiled-toggle")?.getAttribute("aria-expanded") === "true";
  const count = state[key].length;
  const label = key === "binders" ? "classeur" : "liste de souhaits";
  const plural = key === "binders" ? "classeurs" : "listes de souhaits";
  if (key === "wishes") {
    renderWishLists();
    // Souhaits se range dans Mon compte : sur téléphone, il n'est plus dans
    // la barre du bas, d'où ce bouton retour (caché sur ordinateur).
    if (newNavigation()) {
      $("#main").insertAdjacentHTML(
        "afterbegin",
        '<div class="catalog-selection-tools mobile-only"><button class="back" id="back" type="button">← Mon compte</button></div>',
      );
      $("#back").onclick = () => go("Compte");
    }
    $("#new").onclick = () => createList();
    document
      .querySelectorAll("[data-list]")
      .forEach((b) => (b.onclick = () => openList(key, b.dataset.list)));
    return;
  }
  $("#main").innerHTML =
    `<div class="sectionhead"><p class="note">${count} ${count > 1 ? plural : label}</p><button class="primary" id="new">＋ ${key === "binders" ? "Créer un classeur" : "Créer une liste"}</button></div>${state[key].length ? state[key].map((b) => `<button class="collectionitem" ${key === "binders" && b.cover ? `data-color="${esc(b.cover.color)}" data-pattern="${esc(b.cover.pattern)}"` : ""} data-list="${esc(b.id)}">${key === "binders" ? binderListContent(b) : `<span class="symbol" aria-hidden="true">♡</span><div><h3>${esc(b.name)}</h3><small>${(b.entries || []).length} ${b.entries?.length > 1 ? "cartes" : "carte"}</small></div>`}<span class="arrow">›</span></button>`).join("") : `<div class="empty"><strong>${key === "binders" ? "Aucun classeur pour le moment." : "Aucune liste de souhaits pour le moment."}</strong>Crée ${key === "binders" ? "un classeur" : "une liste de souhaits"} pour commencer.</div>`}`;
  $("#new").onclick = () => createList();
  if (key === "binders") showBinderValues();
  function createList(onBinderCreated = openBinder) {
    modal(
      `<h2>${key === "binders" ? "Nouveau classeur" : "Nouvelle liste de souhaits"}</h2><form id="newform"><label for="listname">Nom</label><input id="listname" name="name" required maxlength="70" placeholder="${key === "binders" ? "Nouveau classeur" : "À trouver"}">${key === "binders" ? '<label for="newpagesize">Format des pages</label><select id="newpagesize"><option value="9">9 cartes · 3 × 3</option><option value="12">12 cartes · 4 × 3</option></select>' : ""}${key === "binders" ? binderAppearanceEditor() : ""}<button class="primary">Créer</button></form>`,
    );
    if (key === "binders") bindAppearanceEditor($("#newform"));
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
                  pageSize: Number($("#newpagesize").value),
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
  if (key === "binders") renderUnfiledCards(expanded, createList);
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
              <span class="wish-fan count-${fan.length}" aria-hidden="true">${fan.length ? fan.map((c) => `<img src="${esc(c.image)}/low.webp" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">`).join("") : '<span class="wish-heart">♡</span>'}</span>
              <span class="wish-info"><strong>${esc(list.name)}</strong>
              <small>${total} carte${total > 1 ? "s" : ""}${found ? ` · <em>${found} trouvée${found > 1 ? "s" : ""}</em>` : ""}</small>
              <span class="wish-value" data-wish-value="${esc(list.id)}"></span>
              <span class="wish-progress"><i style="width:${total ? (found / total) * 100 : 0}%"></i></span></span>
              <span class="arrow" aria-hidden="true">›</span></button>`;
          })
          .join("")}</div>`
      : `<div class="wish-empty"><span class="wish-empty-heart" aria-hidden="true">♡</span><strong>Aucune liste de souhaits</strong><p>Touche le cœur ♡ d’une carte pour l’ajouter à « À trouver », ou crée une liste pour organiser tes recherches.</p><button class="primary" id="new-empty" type="button">Créer ma première liste</button></div>`
  }`;
  if ($("#new-empty")) $("#new-empty").onclick = () => $("#new").click();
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
