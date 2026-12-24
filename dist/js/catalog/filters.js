// Les identifiants d’origine servent toujours aux scans, à la collection et aux classeurs.
const subsetParents = Object.freeze({
  "swsh12.5gg": "swsh12.5",
  swsh12tg: "swsh12",
  swsh11tg: "swsh11",
  swsh10tg: "swsh10",
  swsh9tg: "swsh9",
  "swsh4.5sv": "swsh4.5",
  cel25cc: "cel25",
  sma: "sm115",
  exu: "ex10",
});
function catalogSetId(id) {
  return subsetParents[id] || (id === "30th-c" ? "30th" : id);
}
function groupCatalogueSets(sets) {
  const byId = new Map(sets.map((s) => [s.id, s]));
  for (const [child, parent] of Object.entries(subsetParents)) {
    const subset = byId.get(child),
      series = byId.get(parent);
    if (!subset || !series) continue;
    const available = series.available + subset.available;
    byId.set(parent, {
      ...series,
      available,
      cardCount: { ...series.cardCount, total: available },
      subsets: [...(series.subsets || []), subset],
    });
    byId.delete(child);
  }
  return [...byId.values()];
}
function seriesKeywords(series) {
  return [
    series.name,
    series.jp,
    series.id,
    setLogos[series.id],
    series.serie?.name,
    ...(series.subsets || []).flatMap((s) => [s.name, s.id, setLogos[s.id]]),
  ].join(" ");
}
function cardSection(card) {
  if (
    subsetParents[card.setId] ||
    card.editionLabel === "Collection classique" ||
    (card.setId === "g1" && /^RC/i.test(card.localId))
  )
    return "subset";
  if (
    card.official > 0 &&
    /^\d+$/.test(card.localId) &&
    Number(card.localId) > card.official
  )
    return "secret";
  return "main";
}
const filterMetadata =
  typeof module !== "undefined" ? require("./rarities.js") : cardFilterMetadata;
const alternateCards = new Set(filterMetadata.alternates);
let rarityIndex;
function cardRarities() {
  if (rarityIndex) return rarityIndex;
  rarityIndex = new Map();
  for (const [raw, series] of Object.entries(filterMetadata.rarities)) {
    const rarity = canonicalRarity(raw);
    for (const [prefix, packed] of Object.entries(series)) {
      for (const token of packed.split(" ")) {
        const run = /^([a-z]*)(\d+)~(\d+)$/i.exec(token);
        if (run) {
          for (let i = Number(run[2]); i <= Number(run[3]); i++) {
            rarityIndex.set(
              prefix + "-" + run[1] + String(i).padStart(run[2].length, "0"),
              rarity,
            );
          }
        } else rarityIndex.set(prefix + "-" + token, rarity);
      }
    }
  }
  return rarityIndex;
}
// Cartes japonaises : leur rareté est écrite dans le catalogue
// (catalogue/import-japonais.py), pas dans rarities.js.
function indexRarities(cards) {
  const index = cardRarities();
  for (const card of cards)
    if (card.lang === "ja" && card.localDetails?.rarity)
      index.set(card.id, card.localDetails.rarity);
}
function newCardFilters() {
  return { ownership: "", set: "", section: "", rarity: "" };
}
// Les préférences sont enregistrées par type de liste, sur cet appareil.
function filterPreferenceKey(page, context) {
  if (["binders", "binder-slot", "inventory"].includes(context?.key))
    return null;
  return (
    {
      Catalogue: "catalogue",
      Extension: "extension",
      "Mes cartes": "collection",
      Illustrateur: "illustrateur",
      Souhaits: "souhaits",
      Doubles: "doubles",
    }[page] || null
  );
}
function readCardFilters(scope) {
  const defaults = { ...newCardFilters(), type: "", sort: "", order: "" };
  if (scope === "doubles")
    Object.assign(defaults, { sort: "doubleValue", order: "desc" });
  if (!scope) return defaults;
  const saved = DisplayPreferences.read()["filters:" + scope];
  if (!saved || typeof saved !== "object") return defaults;
  const ownership = ["", "owned", "missing", "bound", "wish", "doubles"]
    .filter(
      (key) => !(scope === "collection" && ["owned", "missing"].includes(key)),
    )
    .filter((key) => !(scope === "souhaits" && key === "wish"))
    .filter(
      (key) =>
        !(scope === "doubles" && ["owned", "missing", "doubles"].includes(key)),
    );
  const allowed = {
    ownership,
    section: ["", "main", "secret", "subset"],
    type: [
      "",
      ...Object.keys(typeRanges).filter((key) => !variantLabels.has(key)),
    ],
    sort: [
      "",
      "number",
      "name",
      "set",
      "date",
      "rarity",
      "price",
      ...(scope === "doubles" ? ["doubleValue"] : []),
    ],
    order: ["", "desc"],
  };
  for (const [key, options] of Object.entries(allowed))
    if (options.includes(saved[key])) defaults[key] = saved[key];
  if (
    scope !== "extension" &&
    typeof saved.set === "string" &&
    saved.set.length <= 100
  )
    defaults.set = saved.set;
  if (Array.isArray(saved.rarity)) {
    const rarity = [
      ...new Set(
        saved.rarity.filter(
          (key) =>
            typeof key === "string" &&
            (key === "art" || key === "alt" || rarityRank.has(key)),
        ),
      ),
    ];
    defaults.rarity = rarity.length ? rarity : "";
  }
  return defaults;
}
function saveCardFilters(scope, values) {
  if (!scope) return;
  const { ownership, set, section, rarity, type, sort, order } = values;
  DisplayPreferences.set("filters:" + scope, {
    ownership,
    set,
    section,
    rarity,
    type,
    sort,
    order,
  });
}
function playerHoldings() {
  const own = new Map(),
    bound = new Set();
  for (const r of state.cards) {
    if (r.cardId && r.binder) bound.add(r.cardId);
    if (r.cardId)
      own.set(r.cardId, (own.get(r.cardId) || 0) + Number(r.qty || 1));
  }
  const wishes = new Set(
    state.wishes.flatMap((w) => (w.entries || []).map((e) => e.cardId)),
  );
  return { own, wishes, bound };
}
function passesCardFilters(card, filters, qty, wish, holdings) {
  if (filters.ownership === "bound" && !holdings?.bound.has(card.id))
    return false;
  if (
    (filters.ownership === "owned" && !qty) ||
    (filters.ownership === "missing" && qty) ||
    (filters.ownership === "doubles" && qty < 2) ||
    (filters.ownership === "wish" && !wish)
  )
    return false;
  if (filters.version && !typesByCard.get(card.id)?.includes(filters.version))
    return false;
  if (filters.type && !typesByCard.get(card.id)?.includes(filters.type))
    return false;
  if (filters.set && catalogSetId(card.setId) !== filters.set) return false;
  if (filters.section) {
    if (!card.id) return false;
    const section = cardSection(card);
    if (
      filters.section === "extras"
        ? section === "main"
        : section !== filters.section
    )
      return false;
  }
  return matchesRarity(card, filters.rarity);
}
function matchesRarity(card, selected) {
  if (Array.isArray(selected))
    return selected.some((key) => matchesRarity(card, key));
  if (!selected) return true;
  const rarity = cardRarities().get(card.id);
  if (selected === "art")
    return (
      alternateCards.has(card.id) ||
      rarity === "Illustration rare" ||
      rarity === "Illustration spéciale rare"
    );
  if (selected === "alt") return alternateCards.has(card.id);
  return rarity === selected;
}
function filterCount(values) {
  return ["ownership", "set", "section", "rarity", "type", "version"].filter(
    (k) => values[k] !== undefined && values[k] !== "",
  ).length;
}
const energySymbols = {
  Plante: "G",
  Feu: "R",
  Eau: "W",
  Électrique: "L",
  Psy: "P",
  Combat: "F",
  Obscurité: "D",
  Métal: "M",
  Dragon: "N",
  Incolore: "C",
  Fée: "Y",
};
function typeButton(type, selected) {
  const code = energySymbols[type];
  return `<button type="button" data-choice="type" data-value="${esc(type)}" aria-label="${esc(type)}" title="${esc(type)}" aria-pressed="${selected === type}">${code ? `<svg class="energy-icon" aria-hidden="true"><use href="/assets/energy-symbols.svg?v=57#${code}"></use></svg>` : esc(type)}</button>`;
}
const rarityLevels = [
  ["Sans Rareté"],
  ["Commune"],
  ["Peu Commune"],
  ["Rare"],
  [
    "Holo Rare",
    "Radieux Rare",
    "Rare Prime",
    "Rare Holo LV.X",
    "Magnifique rare",
    "Magnifique",
  ],
  ["Double rare", "Holo Rare V", "Holo Rare VMAX", "Holo Rare VSTAR"],
  ["Illustration rare", "Shiny rare", "Character Rare"],
  [
    "Ultra Rare",
    "Dresseur Full Art",
    "LÉGENDE",
    "HIGH-TECH rare",
    "Chromatique ultra rare",
    "Shiny rare V",
    "Shiny rare VMAX",
    "Character Super Rare",
  ],
  ["Illustration spéciale rare", "Rare Noir Blanc", "Mega Attack Rare"],
  ["Hyper rare"],
  ["Méga Hyper Rare"],
  [
    "Promo",
    "Collection Classique",
    "Pikachu Rare",
    "Futuristic Rare",
    "RGB Rare",
  ],
  ["art", "alt"],
];
const rarityRank = new Map(
  rarityLevels.flatMap((group, rank) => group.map((key) => [key, rank])),
);
function compareRarities(a, b) {
  return (
    (rarityRank.get(a) ?? rarityLevels.length) -
      (rarityRank.get(b) ?? rarityLevels.length) ||
    String(a || "").localeCompare(String(b || ""), "fr")
  );
}
// Raretés : noms de la source → nom français affiché, symbole, couleur du
// badge et effet holo de la fiche. Une seule table pour toute l'appli.
const rarityAliases = { "Rare Holo": "Holo Rare" };
function canonicalRarity(raw) {
  return rarityAliases[raw] || raw;
}
// [nom affiché, symbole (récent), symbole (ancien), couleur, effet holo]
const rarityTable = {
  "Sans Rareté": ["Sans rareté", "", "", "", ""],
  Commune: ["Commune", "●", "●", "", ""],
  "Peu Commune": ["Peu commune", "◆", "◆", "", ""],
  Rare: ["Rare", "★", "★", "", ""],
  "Holo Rare": ["Rare holo", "★", "★", "", "rainbow"],
  "Radieux Rare": ["Radieuse", "✦", "✦", "silver", "rainbow"],
  "Rare Prime": ["Prime", "★", "★", "silver", "rainbow"],
  "Rare Holo LV.X": ["Rare holo LV.X", "★", "★", "silver", "rainbow"],
  "Magnifique rare": ["Rare secrète", "★", "★", "gold", "gold"],
  Magnifique: ["Magnifique", "★", "★", "silver", "rainbow"],
  "Double rare": ["Double rare", "★★", "★★", "", "rainbow"],
  "Holo Rare V": ["Rare holo V", "★", "★", "", "rainbow"],
  "Holo Rare VMAX": ["Rare holo VMAX", "★", "★", "", "rainbow"],
  "Holo Rare VSTAR": ["Rare holo VSTAR", "★", "★", "", "rainbow"],
  "Illustration rare": ["Illustration rare", "★", "★", "gold", "art"],
  "Shiny rare": ["Chromatique rare", "✦", "✦", "silver", "shiny"],
  // Raretés japonaises « CHR » et « CSR », sans nom officiel en français.
  "Character Rare": ["Character rare", "★", "★", "gold", "art"],
  "Character Super Rare": ["Character super rare", "★★", "★★", "gold", "art"],
  "Ultra Rare": ["Ultra rare", "★★", "☆", "silver", "rainbow"],
  "Dresseur Full Art": [
    "Dresseur pleine illustration",
    "★",
    "★",
    "silver",
    "rainbow",
  ],
  LÉGENDE: ["Légende", "★", "★", "silver", "rainbow"],
  "HIGH-TECH rare": ["High-tech", "★", "★", "silver", "rainbow"],
  "Chromatique ultra rare": [
    "Chromatique ultra rare",
    "✦✦",
    "✦✦",
    "silver",
    "shiny",
  ],
  "Shiny rare V": ["Chromatique rare V", "✦", "✦", "silver", "shiny"],
  "Shiny rare VMAX": ["Chromatique rare VMAX", "✦", "✦", "silver", "shiny"],
  "Illustration spéciale rare": [
    "Illustration spéciale rare",
    "★★",
    "★★",
    "gold",
    "art",
  ],
  "Rare Noir Blanc": ["Rare noir et blanc", "★★", "★★", "silver", "art"],
  "Mega Attack Rare": ["Rare attaque Méga", "★★", "★★", "mega-attack", "art"],
  "Hyper rare": ["Hyper rare", "★★★", "☆", "gold", "gold"],
  "Méga Hyper Rare": ["Gold", "★", "★", "mega-gold", "gold"],
  Promo: ["Promo", "★", "★", "", ""],
  "Collection Classique": [
    "Collection classique",
    "★",
    "★",
    "silver",
    "rainbow",
  ],
  "Pikachu Rare": ["Rare Pikachu", "★", "★", "gold", "rainbow"],
  "Futuristic Rare": ["Rare futuriste", "★", "★", "silver", "rainbow"],
  "RGB Rare": ["Rare RVB", "★", "★", "silver", "rainbow"],
};
function rarityLabel(key) {
  return rarityTable[canonicalRarity(key)]?.[0] || key;
}
function raritySymbol(key, setId = "sv") {
  const row = rarityTable[canonicalRarity(key)];
  if (!row) return "☆";
  return (/^(ja-SV|ja-M|sv|me)/.test(setId) ? row[1] : row[2]) || "☆";
}
function rarityTone(key) {
  return rarityTable[canonicalRarity(key)]?.[3] || "";
}
function rarityHolo(key) {
  return rarityTable[canonicalRarity(key)]?.[4] || "";
}
function cardFilterPanel(
  values,
  { series, personal, wishlist, doubles, search = "", lang = "" } = {},
) {
  function select(key, label, options) {
    return `<label class="filter-select">${label ? `<span>${label}</span>` : ""}<select data-filter="${key}" aria-label="${label || "Série"}">${options
      .map(
        ([value, text]) =>
          `<option value="${esc(value)}" ${values[key] === value ? "selected" : ""}>${esc(text)}</option>`,
      )
      .join("")}</select></label>`;
  }
  const ownership = [["", "Toutes"]];
  if (!personal && !doubles)
    ownership.push(["owned", "Possédées"], ["missing", "Manquantes"]);
  ownership.push(["bound", "Dans mes classeurs"]);
  if (!wishlist) ownership.push(["wish", "Souhaitées"]);
  if (!doubles) ownership.push(["doubles", "En double"]);
  const setOptions = [
    ["", "Toutes les séries"],
    ...catalog.sets
      .filter((s) => !lang || (s.lang || "fr") === lang)
      .map((s) => [s.id, s.name + (s.lang === "ja" ? " (Japon)" : "")]),
  ];
  const subset = series?.subsets
    ?.map((s) => s.name.replace(series.name, "").trim())
    .filter(Boolean)
    .join(" · ");
  const choices = (key, options) =>
    options
      .map(
        ([value, label, aria]) =>
          `<button type="button" data-choice="${key}" data-value="${esc(value)}" ${aria ? `aria-label="${esc(aria)}"` : ""} aria-pressed="${(values[key] || "") === value}">${esc(label)}</button>`,
      )
      .join("");
  const group = (title, body, extra = "") =>
    `<section class="filter-group"><div class="filter-group-head"><h3>${title}</h3>${extra}</div>${body}</section>`;
  // Un seul volet « Filtres » partout (catalogue, extension, mes cartes,
  // illustrateur, souhaits, doubles) : le tri en haut, puis les filtres ; la
  // liste derrière se met à jour en direct et le bouton du bas dit combien de
  // cartes s'afficheront.
  return `<div class="filter-ui"><div class="filter-tools">${search}
    <button type="button" class="filter-open" data-show="filters" aria-haspopup="dialog" aria-label="Filtres et tri"><svg class="nav-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h9m5 0h4M3 18h4m5 0h9"/><circle cx="14.5" cy="6" r="2.5"/><circle cx="9.5" cy="18" r="2.5"/></svg><span class="tool-label">Filtres</span><span data-filter-count></span></button></div>
    <div class="active-filter-chips" data-active-filters></div><dialog class="filter-sheet" data-sheet="filters" aria-label="Filtres et tri"><header><div><h2>Filtres</h2><p data-results></p></div><button type="button" data-dismiss aria-label="Fermer">×</button></header><div class="sheet-body">
    ${group(
      "Trier par",
      `<div class="chip-grid">${choices("sort", [
        ["", "Par défaut"],
        ...(doubles ? [["doubleValue", cardSortLabels.doubleValue]] : []),
        ...["number", "name", "price", "rarity", "date", "set"].map((key) => [
          key,
          cardSortLabels[key],
        ]),
      ])}</div>`,
      `<div class="order-toggle" role="group" aria-label="Ordre de tri">${choices(
        "order",
        [
          ["", "↑", "Croissant"],
          ["desc", "↓", "Décroissant"],
        ],
      )}</div>`,
    )}
    ${group("Ma collection", `<div class="chip-grid">${choices("ownership", ownership)}</div>`)}
    ${group("Rareté", '<div class="chip-grid" data-rarities></div>')}
    ${group(
      "Type",
      `<div class="chip-grid energy-grid">${choices("type", [["", "Tous"]])}${Object.keys(
        typeRanges,
      )
        .filter((t) => !variantLabels.has(t))
        .map((t) => typeButton(t, values.type))
        .join("")}</div>`,
    )}
    ${group(
      "Partie de la série",
      `<div class="chip-grid">${choices("section", [
        ["", "Toute"],
        ["main", "Principale"],
        ["secret", "Secrètes"],
        ["subset", subset || "Sous-collections"],
      ])}</div>`,
    )}
    ${series ? "" : group("Série", select("set", "", setOptions))}
    </div><footer><button type="button" data-reset>Réinitialiser</button><button type="button" data-accept>Afficher les cartes</button></footer></dialog></div>`;
}
// Noms courts des tris (volet Filtres et pastille du tri en cours).
const cardSortLabels = {
  number: "Numéro",
  name: "Nom",
  price: "Prix",
  rarity: "Rareté",
  date: "Date de sortie",
  set: "Extension",
  doubleValue: "Valeur des doubles",
};
const typesByCard = new Map();
// types.js range les cartes par position : celles qui portent leur type dans le
// catalogue (japonaises, promos ajoutées à la main) n'y comptent pas, sinon
// toutes les suivantes seraient décalées.
function indexTypes(cards) {
  typesByCard.clear();
  const positioned = [];
  for (const card of cards) {
    const { types, variants = {} } = card.localDetails || {};
    if (!types) positioned.push(card.id);
    else
      typesByCard.set(card.id, [
        ...types,
        ...Object.keys(variants).filter((key) => variants[key]),
      ]);
  }
  for (const [type, packed] of Object.entries(typeRanges)) {
    const bits = atob(packed);
    for (let i = 0; i < positioned.length; i++) {
      if (bits.charCodeAt(i >> 3) & (1 << (i % 8))) {
        const id = positioned[i];
        const list = typesByCard.get(id);
        if (list) list.push(type);
        else typesByCard.set(id, [type]);
      }
    }
  }
}
// Ordinateur (≥ 1 100 px) : sur une page (catalogue, extension, mes cartes,
// illustrateur, liste de souhaits, doubles), le volet « Filtres » reste
// ouvert dans la colonne de droite, comme la maquette. Chaque choix est
// appliqué et gardé tout de suite. Ailleurs : le volet habituel.
let cardFiltersDockMedia = null;
function dockCardFilters(panel, scope) {
  if (!cardFiltersDockMedia) {
    cardFiltersDockMedia = window.matchMedia("(min-width: 1100px)");
    cardFiltersDockMedia.addEventListener("change", () => {
      if (document.querySelector("#main .filter-ui")) render();
    });
  }
  const sheet = panel.querySelector('[data-sheet="filters"]');
  const docked =
    cardFiltersDockMedia.matches &&
    sheet &&
    panel.closest("#main") &&
    !panel.closest("dialog") &&
    // « Cartes à ranger » de la page Classeurs : la colonne de droite y est
    // déjà, le volet habituel suffit.
    scope !== "a-ranger";
  document.body.classList.toggle("avec-filtres", Boolean(docked));
  if (!docked) return false;
  sheet.classList.add("filter-dock");
  if (!sheet.open) {
    // Le volet s'ouvre tout seul : il ne prend pas le clavier, sinon un cadre
    // blanc se dessinait autour de sa liste.
    const before = document.activeElement;
    sheet.show();
    if (sheet.contains(document.activeElement)) {
      document.activeElement.blur();
      if (before?.isConnected) before.focus?.({ preventScroll: true });
    }
  }
  return true;
}
function bindCardFilters(root, values, change, scope = null) {
  const panel = root.querySelector(".filter-ui");
  if (!panel) return;
  const docked = dockCardFilters(panel, scope);
  let saved;
  function sync() {
    for (const b of panel.querySelectorAll("[data-choice]")) {
      b.setAttribute(
        "aria-pressed",
        String((values[b.dataset.choice] || "") === b.dataset.value),
      );
    }
    for (const field of panel.querySelectorAll("select"))
      field.value = values[field.dataset.filter] || "";
    change();
    if (docked) saveCardFilters(scope, values);
  }
  function cancel(dialog) {
    Object.keys(values).forEach((k) => delete values[k]);
    Object.assign(values, saved);
    dialog.close();
    sync();
  }
  for (const dialog of panel.querySelectorAll("dialog"))
    dialog.oncancel = (e) => {
      e.preventDefault();
      cancel(dialog);
    };
  panel.onchange = (e) => {
    if (e.target.dataset.filter) {
      values[e.target.dataset.filter] = e.target.value;
      sync();
    }
  };
  panel.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const dialog = b.closest(".filter-sheet");
    if (b.hasAttribute("data-clear-filters")) {
      Object.assign(values, newCardFilters(), { type: "", version: "" });
      sync();
      saveCardFilters(scope, values);
      panel.querySelector("[data-show]").focus();
      return;
    }
    if (b.dataset.removeFilter) {
      const key = b.dataset.removeFilter;
      if (key === "sort") {
        values.sort = scope === "doubles" ? "doubleValue" : "";
        values.order = scope === "doubles" ? "desc" : "";
      } else if (key === "rarity") {
        const remaining = values.rarity.filter(
          (item) => item !== b.dataset.value,
        );
        values.rarity = remaining.length ? remaining : "";
      } else values[key] = "";
      sync();
      saveCardFilters(scope, values);
      (
        panel.querySelector("[data-remove-filter]") ||
        panel.querySelector("[data-show]")
      ).focus();
      return;
    }
    if (b.dataset.show) {
      saved = {
        ...values,
        rarity: Array.isArray(values.rarity) ? [...values.rarity] : "",
      };
      panel.querySelector('[data-sheet="' + b.dataset.show + '"]').showModal();
      return;
    }
    if (b.hasAttribute("data-dismiss")) {
      cancel(dialog);
      return;
    }
    if (b.hasAttribute("data-accept")) {
      saveCardFilters(scope, values);
      dialog.close();
      return;
    }
    if (b.hasAttribute("data-reset")) {
      Object.assign(values, newCardFilters(), { type: "", version: "" });
      values.sort = scope === "doubles" ? "doubleValue" : "";
      values.order = scope === "doubles" ? "desc" : "";
    } else if (b.dataset.choice) {
      values[b.dataset.choice] = b.dataset.value;
      // Par prix, on veut d'abord les cartes qui valent le plus.
      if (
        b.dataset.choice === "sort" &&
        ["price", "doubleValue"].includes(b.dataset.value)
      ) {
        values.order = "desc";
        if (b.dataset.value === "price") loadAllTrends();
      }
    } else if (b.hasAttribute("data-rarity")) {
      const key = b.dataset.rarity;
      const selected = new Set(values.rarity || []);
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      values.rarity = key && selected.size ? [...selected] : "";
    }
    sync();
  };
}
function filterByAvailableRarity(root, cards, values, redraw = drawCards) {
  const field = root.querySelector("[data-rarities]");
  if (!field) return cards;
  const counts = new Map(),
    index = cardRarities();
  const add = (k) => counts.set(k, (counts.get(k) || 0) + 1);
  for (const c of cards) {
    const r = index.get(c.id);
    if (r) add(r);
    if (alternateCards.has(c.id)) add("alt");
    if (matchesRarity(c, "art")) add("art");
  }
  if (Array.isArray(values.rarity)) {
    // Une recherche ou une petite liste ne doit jamais effacer un filtre.
    for (const key of values.rarity) if (!counts.has(key)) counts.set(key, 0);
  }
  const labels = {
    art: "Illustrations rares et alternatives",
    alt: "Alternatives",
  };
  const symbols = { alt: "✧", art: "✦" };
  const focus = document.activeElement?.dataset.rarity;
  const rarityButton = (k) =>
    `<button type="button" data-rarity="${esc(k)}" aria-pressed="${k ? values.rarity.includes(k) : !values.rarity}">${k ? `<b aria-hidden="true">${symbols[k] || raritySymbol(k)}</b> ${esc(labels[k] || rarityLabel(k))} · ${counts.get(k)}` : "Toutes"}</button>`;
  field.innerHTML = ["", ...Array.from(counts.keys()).sort(compareRarities)]
    .map(rarityButton)
    .join("");
  if (focus != null)
    Array.from(root.querySelectorAll("[data-rarity]"))
      .find((b) => b.dataset.rarity === focus)
      ?.focus({ preventScroll: true });

  const chips = [];
  const addChip = (key, value, label) =>
    chips.push(
      `<button type="button" data-remove-filter="${key}" data-value="${esc(value)}" aria-label="Retirer le filtre ${esc(label)}">${esc(label)} <span aria-hidden="true">×</span></button>`,
    );
  for (const field of root.querySelectorAll(".filter-ui select")) {
    if (field.value)
      addChip(
        field.dataset.filter,
        field.value,
        field.selectedOptions[0].textContent,
      );
  }
  for (const b of root.querySelectorAll(
    '[data-choice="ownership"], [data-choice="type"], [data-choice="section"]',
  )) {
    if (b.dataset.value && values[b.dataset.choice] === b.dataset.value)
      addChip(
        b.dataset.choice,
        b.dataset.value,
        b.getAttribute("aria-label") || b.textContent,
      );
  }
  for (const key of values.rarity || [])
    addChip("rarity", key, labels[key] || rarityLabel(key));
  if (chips.length > 1)
    chips.push(
      '<button type="button" class="clear-filters" data-clear-filters>Tout effacer</button>',
    );
  if (
    values.sort &&
    values.sort !== "doubleValue" &&
    cardSortLabels[values.sort]
  )
    chips.unshift(
      `<button type="button" class="sort-chip" data-remove-filter="sort" data-value="" aria-label="Revenir au tri par défaut">${esc(cardSortLabels[values.sort])} ${values.order === "desc" ? "↓" : "↑"} <span aria-hidden="true">×</span></button>`,
    );
  root.querySelector("[data-active-filters]").innerHTML = chips.join("");
  root.querySelector("[data-filter-count]").textContent =
    filterCount(values) || "";
  const result = values.rarity
    ? cards.filter((c) => matchesRarity(c, values.rarity))
    : cards;
  if (values.sort === "price") {
    if (!allTrends)
      loadAllTrends().then(() => {
        if (
          allTrends &&
          field.isConnected &&
          root.querySelector("[data-rarities]") === field
        )
          redraw();
      });
    const sign = values.order === "desc" ? -1 : 1;
    // Les cartes sans cote vont toujours à la fin.
    result.sort((a, b) => {
      const x = cardTrend(a.id),
        y = cardTrend(b.id);
      if (x == null || y == null)
        return (x == null) - (y == null) || compareCardNumbers(a, b);
      return (x - y) * sign || compareCardNumbers(a, b);
    });
  } else if (!values.sort) {
    if (values.order === "desc") result.reverse();
  } else if (values.sort !== "doubleValue") {
    const key = (c) =>
      values.sort === "name"
        ? c.name
        : values.sort === "date"
          ? bySet.get(catalogSetId(c.setId))?.releaseDate || ""
          : values.sort === "set"
            ? bySet.get(catalogSetId(c.setId))?.name || c.setName || ""
            : index.get(c.id) || "";
    result.sort(
      (a, b) =>
        ((values.sort === "rarity"
          ? compareRarities(key(a), key(b))
          : values.sort && values.sort !== "number"
            ? cardNumberOrder.compare(key(a), key(b))
            : 0) || compareCardNumbers(a, b)) *
        (values.order === "desc" ? -1 : 1),
    );
  }
  return result;
}

function updateFilterResults(root, count) {
  const tally = root.querySelector("[data-results]");
  if (!tally) return;
  tally.textContent = count + (count > 1 ? " cartes" : " carte");
  root.querySelector('[data-sheet="filters"] [data-accept]').textContent =
    count === 0
      ? "Afficher 0 carte"
      : count === 1
        ? "Afficher la carte"
        : "Afficher les " + count + " cartes";
}
if (typeof module !== "undefined")
  module.exports = {
    catalogSetId,
    groupCatalogueSets,
    cardRarities,
    indexRarities,
    rarityHolo,
  };
