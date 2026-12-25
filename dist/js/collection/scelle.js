/**
 * Rubrique « Scellé » (demande d'Evan du 24 décembre 2026) : boosters,
 * displays, coffrets Dresseur d'élite, coffrets, Pokébox, blisters et decks.
 *
 * - Liste des produits : data/scelle.json (catalogue/import-scelle.py),
 *   chargée seulement quand on en a besoin.
 * - Ce que le joueur possède : state.sealed, une ligne par exemplaire
 *   { id, productId, qty, state, language, details }. Ses souhaits :
 *   state.sealedWishes, une liste de produits. Les deux sont enregistrés avec
 *   la collection et vérifiés par server/collection-validation.cjs.
 * - Le scellé n'entre jamais dans les classeurs. Sa valeur s'ajoute à celle
 *   des cartes (valuation-core.js) ; un produit ouvert n'est pas compté.
 * - Les boîtes sont dessinées par scelle-dessins.js.
 */
const SEALED_TYPES = [
  ["tous", "Tous", null],
  ["boosters", "Boosters", ["booster", "blister"]],
  ["displays", "Displays", ["display"]],
  ["etb", "ETB", ["etb"]],
  ["coffrets", "Coffrets", ["coffret", "bundle", "kit"]],
  ["pokebox", "Pokébox", ["tin", "minitin"]],
  ["decks", "Decks", ["deck"]],
];
const SEALED_TABS = [
  ["produits", "Mes produits"],
  ["catalogue", "Catalogue"],
  ["souhaits", "Souhaits"],
];
const SEALED_SORTS = [
  ["prix", "Prix décroissant"],
  ["prix-bas", "Prix croissant"],
  ["serie", "Série"],
  ["nom", "Nom"],
];
const SEALED_STATES = [
  ["scelle", "Scellé"],
  ["abime", "Boîte abîmée"],
  ["ouvert", "Ouvert"],
];
const SEALED_LANGUAGES = [
  ["fr", "Français", flagFr],
  ["en", "Anglais", ""],
  ["ja", "Japonais", flagJa],
];
const SEALED_RAIL = 12; // produits montrés par série dans le catalogue
const SEALED_GRID = 60; // produits montrés d'un coup dans une grille

const sealedLabel = (list, value) =>
  list.find(([key]) => key === value)?.[1] || "";
const sealedRecords = () => state.sealed || [];
const sealedCount = () =>
  sealedRecords().reduce((n, record) => n + record.qty, 0);
const sealedOwned = (id) =>
  sealedRecords().reduce(
    (n, record) => n + (record.productId === id ? record.qty : 0),
    0,
  );
const sealedWished = (id) => (state.sealedWishes || []).includes(id);
const sealedPrice = (id) => sealedUnitValue(marketPrices.get(id));
const sealedPlural = (n) =>
  `${n.toLocaleString("fr-FR")} produit${n > 1 ? "s" : ""}`;

const Sealed = {
  ready: false,
  failed: false,
  loading: null,
  products: [],
  byId: new Map(),
  bySeries: new Map(), // série ou groupe → { id, name, logo, lang, products }
  tab: "",
  type: "tous",
  query: "",
  series: "",
  limit: SEALED_GRID,
  scroll: 0,
  sort: DisplayPreferences.get(
    "triScelle",
    SEALED_SORTS.map(([key]) => key),
    "prix",
  ),
  open: "", // produit dont la fiche est ouverte
  observer: null,

  load() {
    this.loading ||= fetch("data/scelle.json", {
      signal: AbortSignal.timeout(30000),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data) => {
        this.failed = false;
        this.index(data);
        this.ready = true;
      })
      .catch(() => {
        this.failed = true;
        this.loading = null;
      });
    return this.loading;
  },
  index(data) {
    const byId = new Map(),
      bySeries = new Map();
    for (const product of data.products) {
      const set = data.groups[product.set]
        ? null
        : bySet.get(catalogSetId(product.set));
      const key = set ? set.id : product.set;
      if (!set && !data.groups[key]) continue;
      if (!bySeries.has(key))
        bySeries.set(
          key,
          set ? this.setSeries(set) : this.groupSeries(key, data.groups[key]),
        );
      bySeries.get(key).products.push(product);
      byId.set(product.id, product);
    }
    this.byId = byId;
    this.bySeries = new Map(
      [...bySeries].sort((a, b) => a[1].order - b[1].order),
    );
    this.products = [...this.bySeries.values()].flatMap((s) => s.products);
  },
  setSeries(set) {
    const code = setLogos[set.id];
    return {
      id: set.id,
      name: set.name,
      set,
      lang: isJapanese(set) ? "ja" : "fr",
      logo: isJapanese(set)
        ? ""
        : code
          ? `assets/set-logos/${code}.png`
          : set.logo
            ? set.logo + ".webp"
            : "",
      art: [setCode(set)],
      order: catalog.sets.indexOf(set),
      products: [],
    };
  },
  // Coffrets vendus sans série précise : après les séries de leur époque.
  groupSeries(id, name) {
    const era = id.slice(2);
    const last = catalog.sets.findLastIndex((s) => s.serie?.id === era);
    const french = catalog.sets.filter((s) => !isJapanese(s)).length;
    return {
      id,
      name,
      set: null,
      lang: "fr",
      logo: "",
      art: name.includes("Pokébox")
        ? ["Pokémon"]
        : name.replace("Coffrets ", "").split(/ (?=et )/),
      order: (last < 0 ? french : last) + 0.5,
      products: [],
    };
  },
  seriesOf(product) {
    const group = this.bySeries.get(product.set);
    return group || this.bySeries.get(catalogSetId(product.set));
  },
};

// Total du scellé possédé, avec les cotes déjà chargées : à part de la valeur
// des cartes (demande d'Evan, 24 décembre 2026).
function sealedValuation() {
  const priceOf = (id) => marketPrices.get(id);
  const result = {
    ...sealedTotals(sealedRecords(), priceOf),
    spent: 0,
    spentValue: 0,
    withPurchase: 0,
  };
  for (const record of sealedRecords()) {
    const paid = record.details?.purchasePriceCents;
    const unit =
      record.state === "ouvert"
        ? null
        : sealedUnitValue(priceOf(record.productId));
    if (!Number.isInteger(paid) || unit === null) continue;
    result.spent += (paid / 100) * record.qty;
    result.spentValue += unit * record.qty;
    result.withPurchase += record.qty;
  }
  return result;
}

// ---------- Page ----------
function openSealed(tab = "") {
  Sealed.tab = tab;
  Sealed.type = "tous";
  Sealed.query = "";
  Sealed.series = "";
  Sealed.limit = SEALED_GRID;
}
function sealedView() {
  Sealed.observer?.disconnect();
  if (!ready || !Sealed.ready) {
    const failed = loadError || Sealed.failed;
    $("#main").innerHTML =
      `<div class="page-retour">${backButton("Retour à l’accueil", { to: "Accueil" })}</div>${
        failed
          ? '<div class="empty"><strong>Les produits n’ont pas pu être chargés.</strong><button class="primary" id="sealed-retry">Réessayer</button></div>'
          : skeleton("rows")
      }`;
    const load = () =>
      Sealed.load().then(() => {
        if (page === "Scellé") render();
      });
    if (failed)
      $("#sealed-retry").onclick = () => {
        Sealed.failed = false;
        if (loadError) loadCatalog();
        else {
          sealedView();
        }
      };
    else if (ready) load();
    return;
  }
  // On arrive sur ses produits ; sans aucun produit, sur le catalogue.
  Sealed.tab ||= sealedCount() ? "produits" : "catalogue";
  const series = Sealed.bySeries.get(Sealed.series);
  if (series) $("#title").textContent = series.name;
  // Le catalogue suit l'ordre des séries : rien à trier.
  const sorted = series || Sealed.tab !== "catalogue";
  $("#main").innerHTML =
    `<div class="page-retour">${backButton(series ? "Retour au catalogue du scellé" : "Retour à l’accueil")}</div>
    ${
      series
        ? ""
        : `<div class="view-switch sc-onglets" role="group" aria-label="Scellé">${SEALED_TABS.map(([key, label]) => `<button type="button" data-sc-tab="${key}" aria-pressed="${key === Sealed.tab}">${label}</button>`).join("")}</div>`
    }
    ${Sealed.tab === "produits" && !series ? '<button type="button" class="hero-summary sc-total" id="sc-total" aria-haspopup="dialog"></button>' : ""}
    ${Sealed.tab === "catalogue" && !series ? langSwitch(catalogLang) : ""}
    <div class="filter-ui"><div class="filter-tools"><div class="search"><input type="search" id="sc-query" aria-label="Rechercher un produit scellé" placeholder="Produit ou série…" value="${esc(Sealed.query)}"></div>${sorted ? `<button type="button" class="filter-open" id="sc-sort" aria-haspopup="dialog" aria-label="Trier"><svg class="nav-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h9m5 0h4M3 18h4m5 0h9"/><circle cx="14.5" cy="6" r="2.5"/><circle cx="9.5" cy="18" r="2.5"/></svg><span class="tool-label">Trier</span></button>` : ""}</div></div>
    <div class="sc-types" role="group" aria-label="Type de produit">${SEALED_TYPES.map(([key, label]) => `<button type="button" data-sc-type="${key}" aria-pressed="${key === Sealed.type}">${label}</button>`).join("")}</div>
    <div id="sc-list"></div>`;
  $("#back").onclick = () => {
    if (!series) return go("Accueil");
    const scroll = Sealed.scroll;
    Sealed.series = "";
    Sealed.limit = SEALED_GRID;
    render();
    window.scrollTo(0, scroll);
  };
  for (const button of document.querySelectorAll("[data-sc-tab]"))
    button.onclick = () => {
      if (button.dataset.scTab === Sealed.tab) return;
      openSealed(button.dataset.scTab);
      sealedView();
    };
  for (const button of document.querySelectorAll("#main [data-lang]"))
    button.onclick = () => {
      setCatalogLang(button.dataset.lang);
      pressLang($("#main .lang-switch"), catalogLang);
      drawSealedList();
    };
  for (const button of document.querySelectorAll("[data-sc-type]"))
    button.onclick = () => {
      Sealed.type = button.dataset.scType;
      Sealed.limit = SEALED_GRID;
      for (const other of document.querySelectorAll("[data-sc-type]"))
        other.setAttribute("aria-pressed", String(other === button));
      drawSealedList();
    };
  $("#sc-query").oninput = (event) => {
    Sealed.query = event.target.value;
    Sealed.limit = SEALED_GRID;
    drawSealedList();
  };
  if (sorted) $("#sc-sort").onclick = openSealedSort;
  $("#sc-list").onclick = sealedListClick;
  drawSealedTotal();
  drawSealedList();
}

// « Valeur du scellé », en haut de Mes produits. Tout ce qui touche à cette
// valeur reste dans la rubrique (demande d'Evan, 24 décembre 2026) : ni
// l'Accueil ni les Statistiques ne la montrent. La tuile a la petite courbe des
// 30 derniers jours et ouvre le détail.
// Le même bloc que « Ma collection » sur l'Accueil (catalog/home.js).
function drawSealedTotal() {
  const box = $("#sc-total");
  if (!box) return;
  const count = sealedCount(),
    owned = sealedRecords(),
    series = new Set(
      owned.map(
        ({ productId }) => Sealed.seriesOf(Sealed.byId.get(productId)).id,
      ),
    ).size;
  box.hidden = !count; // comme l'Accueil sans carte
  if (!count) return;
  box.onclick = openSealedValue;
  box.innerHTML = `<span class="hero-label">Valeur du scellé</span>
    <span class="hero-value"><span class="skeleton skeleton-text"></span></span>
    <span class="hero-facts"><b>${count.toLocaleString("fr-FR")}</b> produit${count > 1 ? "s" : ""} · <b>${series}</b> série${series > 1 ? "s" : ""}</span>
    <span class="hero-trend"></span>
    <span class="hero-more" aria-hidden="true">Détails ›</span>`;
  const value = box.querySelector(".hero-value"),
    trend = box.querySelector(".hero-trend");
  const draw = (ok) => {
    value.textContent = ok ? euros.format(sealedValuation().value) : "—";
    if (!ok) return;
    loadSealedHistory()
      .then(({ points, today }) => {
        const recent = pointsInPeriod(points, "30", today);
        if (recent.length > 1) trend.innerHTML = historyTrend(recent);
      })
      .catch(() => {});
  };
  const ids = owned.map((record) => record.productId);
  if (ids.every((id) => marketPrices.has(id))) return draw(true);
  loadMarketPrices(ids).then(draw);
}

// Valeur du scellé jour par jour, à partir du premier jour où il y en a.
async function loadSealedHistory() {
  const { points, today } = await loadValueHistory();
  const from = points.findIndex((p) => p.sealed > 0);
  return {
    today,
    points:
      from < 0
        ? []
        : points
            .slice(from)
            .filter((p) => p.sealed !== null)
            .map((p) => ({ day: p.day, value: p.sealed })),
  };
}

function openSealedValue() {
  const valuation = sealedValuation();
  modal(`<div class="pop sc-valeur"><h2>Valeur du scellé</h2>
    <strong>${euros.format(valuation.value)}</strong>
    ${purchaseHtml(valuation, "produit")}
    <section class="value-history" id="sc-historique"><span class="skeleton skeleton-row history-skeleton"></span></section></div>`);
  const section = $("#sc-historique");
  loadSealedHistory()
    .then((data) => section.isConnected && drawValueHistory(section, data))
    .catch(() => {
      if (section.isConnected)
        section.innerHTML =
          '<p class="note">L’historique est momentanément indisponible.</p>';
    });
}

// Les produits de la page : type, recherche (nom, série, « etb »…), onglet.
function sealedFiltered() {
  const types = SEALED_TYPES.find(([key]) => key === Sealed.type)[2];
  const words = norm(Sealed.query).split(/\s+/).filter(Boolean);
  const inTab = Sealed.series
    ? (product) => Sealed.seriesOf(product).id === Sealed.series
    : Sealed.tab === "produits"
      ? (product) => sealedOwned(product.id)
      : Sealed.tab === "souhaits"
        ? (product) => sealedWished(product.id)
        : (product) => Sealed.seriesOf(product).lang === catalogLang;
  return Sealed.products.filter((product) => {
    if (!inTab(product) || (types && !types.includes(product.type)))
      return false;
    if (!words.length) return true;
    const series = Sealed.seriesOf(product);
    const text = norm(
      `${product.name} ${series.name} ${product.type} ${series.set ? setCode(series.set) : ""}`,
    );
    return words.every((word) => text.includes(word));
  });
}
function sealedSorted(products) {
  if (Sealed.sort === "serie") return products; // ordre du catalogue
  if (Sealed.sort === "nom")
    return [...products].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const way = Sealed.sort === "prix" ? -1 : 1;
  // Sans cote : toujours à la fin.
  return [...products].sort((a, b) => {
    const x = sealedPrice(a.id),
      y = sealedPrice(b.id);
    if (x === null || y === null) return (x === null) - (y === null);
    return way * (x - y);
  });
}

function drawSealedList() {
  const list = $("#sc-list");
  if (!list) return;
  Sealed.observer?.disconnect();
  const products = sealedFiltered();
  if (Sealed.tab === "catalogue" && !Sealed.series)
    return drawSealedCatalogue(list, products);
  if (!products.length) {
    list.innerHTML = `<div class="empty"><strong>${
      Sealed.query || Sealed.type !== "tous"
        ? "Aucun produit trouvé."
        : Sealed.tab === "souhaits"
          ? "Aucun produit dans tes souhaits."
          : "Aucun produit scellé."
    }</strong>${Sealed.query || Sealed.type !== "tous" ? "" : '<button type="button" class="primary" data-sc-browse>Voir le catalogue</button>'}</div>`;
    return;
  }
  const draw = () => {
    const sorted = sealedSorted(products);
    const more = sorted.length - Sealed.limit;
    list.innerHTML = `<div class="sc-grille">${sorted.slice(0, Sealed.limit).map(sealedTile).join("")}</div>${more > 0 ? `<button type="button" class="secondary sc-plus" data-sc-more>Afficher plus</button>` : ""}`;
  };
  // Le tri par prix attend les cotes, sinon la grille changerait d'ordre.
  const ids = products.map((product) => product.id);
  if (ids.every((id) => marketPrices.has(id))) return draw();
  list.innerHTML = skeleton("cards", Math.min(ids.length, 6));
  const query = Sealed.query,
    type = Sealed.type;
  loadMarketPrices(ids).then(() => {
    if (list.isConnected && query === Sealed.query && type === Sealed.type)
      draw();
  });
}

// Catalogue : une tuile de verre par série, ses produits sur une rangée. Les
// séries sont remplies quand elles approchent de l'écran.
function drawSealedCatalogue(list, products) {
  const found = new Map();
  for (const product of products) {
    const { id } = Sealed.seriesOf(product);
    if (!found.has(id)) found.set(id, []);
    found.get(id).push(product);
  }
  if (!found.size) {
    list.innerHTML =
      '<div class="empty"><strong>Aucun produit trouvé.</strong></div>';
    return;
  }
  list.innerHTML = [...found.keys()]
    .map((id) => {
      const series = Sealed.bySeries.get(id);
      return `<section class="sc-serie" data-sc-serie="${esc(id)}"><button type="button" class="sc-serie-titre" data-sc-open="${esc(id)}">${series.set ? setLogo(series.set) : ""}<b>${esc(series.name)}</b><span aria-hidden="true">›</span></button><div class="sc-rangee"></div></section>`;
    })
    .join("");
  const fill = (section) => {
    const all = found.get(section.dataset.scSerie);
    const shown = all.slice(0, SEALED_RAIL);
    section.querySelector(".sc-rangee").innerHTML =
      shown.map(sealedRailItem).join("") +
      (all.length > shown.length
        ? `<button type="button" class="sc-article sc-tout" data-sc-open="${esc(section.dataset.scSerie)}"><b>Tout voir</b><span>${all.length}</span></button>`
        : "");
    requestMarketPrices(
      shown.map((product) => product.id),
      drawSealedPrices,
    );
  };
  Sealed.observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          Sealed.observer.unobserve(entry.target);
          fill(entry.target);
        }
    },
    { rootMargin: "600px 0px" },
  );
  for (const section of list.children) Sealed.observer.observe(section);
}
function drawSealedPrices() {
  for (const el of document.querySelectorAll("[data-sc-price]"))
    el.textContent = sealedPriceText(el.dataset.scPrice);
}
function sealedPriceText(id) {
  if (!marketPrices.has(id)) return "";
  const price = sealedPrice(id);
  return price === null ? "—" : euros.format(price);
}

const sealedHeart =
  '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg>';
function sealedTile(product) {
  const n = sealedOwned(product.id),
    wished = sealedWished(product.id),
    series = Sealed.seriesOf(product),
    name = `${product.name}, ${series.name}`;
  return `<article class="sc-tuile" data-sc-tuile="${product.id}"><button type="button" class="sc-ouvrir" data-sc-fiche="${product.id}" aria-label="${esc(name)}">${sealedArt(product)}<b>${esc(product.name)}</b><small>${japaneseFlag(series.set)}${esc(series.name)}</small><em data-sc-price="${product.id}">${sealedPriceText(product.id)}</em></button>${n ? `<span class="sc-nombre">×${n}</span>` : ""}<button type="button" class="sc-rond sc-coeur" data-sc-wish="${product.id}" aria-pressed="${wished}" aria-label="${wished ? "Retirer des souhaits" : "Ajouter aux souhaits"} : ${esc(name)}">${sealedHeart}</button>${n ? `<button type="button" class="sc-rond sc-moins" data-sc-less="${product.id}" aria-label="Retirer un exemplaire : ${esc(name)}">−</button>` : ""}<button type="button" class="sc-rond sc-ajout" data-sc-add="${product.id}" aria-haspopup="dialog" aria-label="Ajouter à ma collection : ${esc(name)}">＋</button></article>`;
}
function sealedRailItem(product) {
  const n = sealedOwned(product.id);
  return `<button type="button" class="sc-article" data-sc-article="${product.id}" data-sc-fiche="${product.id}">${n ? `<i>×${n}</i>` : ""}${sealedArt(product)}<b>${esc(product.name)}</b><em data-sc-price="${product.id}">${sealedPriceText(product.id)}</em></button>`;
}

function sealedListClick(event) {
  const button = event.target.closest("button");
  if (!button) return;
  const d = button.dataset;
  if (d.scFiche) openSealedSheet(d.scFiche);
  else if (d.scAdd) openSealedForm(Sealed.byId.get(d.scAdd));
  else if (d.scLess) removeSealed(sealedLastRecord(d.scLess));
  else if (d.scWish) toggleSealedWish(d.scWish);
  else if (d.scOpen) {
    Sealed.scroll = window.scrollY;
    Sealed.series = d.scOpen;
    Sealed.limit = SEALED_GRID;
    render();
    window.scrollTo(0, 0);
  } else if (d.scMore !== undefined) {
    Sealed.limit += SEALED_GRID;
    drawSealedList();
  } else if (d.scBrowse !== undefined) {
    openSealed("catalogue");
    sealedView();
  }
}

// Après un ajout, un retrait ou un souhait : la page et la fiche ouverte.
function refreshSealed(id) {
  if (page !== "Scellé") return;
  drawSealedTotal();
  const product = Sealed.byId.get(id);
  if (Sealed.tab === "catalogue") {
    // Sur place, pour ne pas perdre sa position dans les rangées.
    for (const tile of document.querySelectorAll(`[data-sc-tuile="${id}"]`))
      tile.outerHTML = sealedTile(product);
    for (const item of document.querySelectorAll(`[data-sc-article="${id}"]`))
      item.outerHTML = sealedRailItem(product);
  } else drawSealedList();
}

// Fenêtre « Trier ».
function openSealedSort() {
  modal(
    `<div class="pop"><h2>Trier</h2><div class="pop-list">${SEALED_SORTS.map(
      ([key, label]) =>
        `<button type="button" class="pop-row" data-sc-sort="${key}" aria-pressed="${key === Sealed.sort}"><span class="pop-label">${label}</span><i aria-hidden="true">${key === Sealed.sort ? "✓" : ""}</i></button>`,
    ).join("")}</div></div>`,
  );
  for (const button of document.querySelectorAll("[data-sc-sort]"))
    button.onclick = () => {
      Sealed.sort = button.dataset.scSort;
      DisplayPreferences.set("triScelle", Sealed.sort);
      closeModal();
      drawSealedList();
    };
}

// ---------- Ajouter, retirer, souhaiter ----------
async function addSealed(product, { qty, condition, language, details }) {
  const ok = await CollectionSync.change(() => {
    state.sealed ||= [];
    // Mêmes exemplaires, sans détail d'achat : une seule ligne « ×N ».
    const same =
      !details &&
      state.sealed.find(
        (record) =>
          record.productId === product.id &&
          record.state === condition &&
          record.language === language &&
          !record.details &&
          record.qty + qty <= 100000,
      );
    if (same) same.qty += qty;
    else
      state.sealed.push({
        id: crypto.randomUUID(),
        productId: product.id,
        qty,
        state: condition,
        language,
        ...(details ? { details } : {}),
      });
  });
  if (!ok) return false;
  await loadMarketPrices([product.id]);
  refreshSealed(product.id);
  toast(qty > 1 ? `${qty} produits ajoutés` : `${product.name} ajouté`);
  return true;
}
const sealedLastRecord = (productId) =>
  sealedRecords().findLast((record) => record.productId === productId)?.id;
async function removeSealed(recordId) {
  const productId = sealedRecords().find(
    (record) => record.id === recordId,
  )?.productId;
  if (!productId) return false;
  const ok = await CollectionSync.change(() => {
    const record = state.sealed.find((item) => item.id === recordId);
    if (!record) throw Error("Ce produit n’est plus disponible.");
    if (--record.qty > 0) return;
    state.sealed = state.sealed.filter((item) => item !== record);
  });
  if (!ok) return false;
  refreshSealed(productId);
  toast("Un exemplaire a été retiré de ta collection.");
  return true;
}
async function toggleSealedWish(productId) {
  const ok = await CollectionSync.change(() => {
    const wishes = state.sealedWishes || [];
    state.sealedWishes = wishes.includes(productId)
      ? wishes.filter((id) => id !== productId)
      : [...wishes, productId];
  });
  if (!ok) return false;
  refreshSealed(productId);
  const { name } = Sealed.byId.get(productId);
  toast(
    sealedWished(productId)
      ? `${name} : ajouté aux souhaits`
      : `${name} : retiré des souhaits`,
  );
  return true;
}

// Fenêtre « Ajouter à ma collection », la même que celle des cartes
// (cards/copy-form.js, css/ajout.css).
function openSealedForm(product, onSaved) {
  const dialog = $("#copy-dialog");
  if (dialog.open || !product) return;
  const series = Sealed.seriesOf(product);
  const chips = (name, title, choices, checked) =>
    `<div class="ca-tile" role="radiogroup" aria-label="${title}"><span class="ca-title">${title}</span><div class="ca-chips">${choices
      .map(
        ([value, label, flag = ""]) =>
          `<label class="ca-chip"><input type="radio" name="${name}" value="${value}" ${value === checked ? "checked" : ""}><span>${flag.replace('role="img"', 'aria-hidden="true"')}${label}</span></label>`,
      )
      .join("")}</div></div>`;
  dialog.innerHTML = `<form id="copy-form" class="ca ca-scelle">
    <div class="ca-head"><div class="ca-bar">
      <button type="button" class="ca-round ca-close" aria-label="Fermer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 id="copy-title" tabindex="-1" autofocus>Ajouter à ma collection</h2>
    </div></div>
    <div class="ca-body">
      <div class="ca-tile ca-card">
        ${sealedArt(product)}
        <div class="ca-card-side">
          <p id="copy-card"><b>${esc(product.name)}</b><span>${japaneseFlag(series.set)}${esc(series.name)}</span></p>
          <div class="ca-stepper" role="group" aria-label="Quantité">
            <button type="button" class="ca-round" data-step="-1" aria-label="Un de moins">−</button>
            <input name="quantity" type="number" inputmode="numeric" min="1" max="100000" step="1" value="1" required aria-label="Quantité">
            <button type="button" class="ca-round" data-step="1" aria-label="Un de plus">+</button>
          </div>
        </div>
      </div>
      ${chips("state", "État", SEALED_STATES, "scelle")}
      ${chips("language", "Langue", SEALED_LANGUAGES, series.lang)}
      <div class="ca-tile"><span class="ca-title">Achat</span>
        <div class="ca-grid">
          <label>Prix payé / produit<input name="purchasePrice" type="text" inputmode="decimal" maxlength="13" pattern="[0-9]+([,.][0-9]{1,2})?" placeholder="59,99"></label>
          <label>Date d’achat<input name="purchaseDate" type="date" max="9999-12-31"></label>
        </div>
      </div>
      <p id="copy-error" class="ca-error" role="alert" hidden></p>
    </div>
    <div class="ca-foot">
      <button type="submit" class="ca-add"><span aria-hidden="true">＋</span> <span class="ca-add-text">Ajouter</span></button>
    </div>
  </form>`;
  const form = dialog.querySelector("form"),
    submit = form.querySelector('[type="submit"]'),
    close = form.querySelector(".ca-close"),
    error = form.querySelector('[role="alert"]'),
    quantity = form.elements.quantity,
    less = form.querySelector('[data-step="-1"]');
  const amount = () => Math.floor(Number(quantity.value)) || 1;
  const sync = () => {
    less.disabled = amount() <= 1;
    form.querySelector(".ca-add-text").textContent =
      amount() > 1 ? `Ajouter ${amount()} produits` : "Ajouter";
  };
  for (const button of form.querySelectorAll("[data-step]"))
    button.onclick = () => {
      quantity.value = Math.min(
        100000,
        Math.max(1, amount() + Number(button.dataset.step)),
      );
      sync();
    };
  quantity.oninput = sync;
  sync();
  close.onclick = () => dialog.close();
  dialog.oncancel = (event) => {
    if (submit.disabled) event.preventDefault();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const values = new FormData(form),
      details = {};
    const price = values.get("purchasePrice");
    if (price) {
      const [whole, cents = ""] = price.replace(",", ".").split(".");
      details.purchasePriceCents =
        Number(whole) * 100 + Number(cents.padEnd(2, "0"));
    }
    if (values.get("purchaseDate"))
      details.purchaseDate = values.get("purchaseDate");
    submit.disabled = close.disabled = true;
    error.hidden = true;
    try {
      const saved = await addSealed(product, {
        qty: amount(),
        condition: values.get("state"),
        language: values.get("language"),
        details: Object.keys(details).length ? details : undefined,
      });
      if (saved) {
        dialog.close();
        onSaved?.();
      } else {
        error.textContent =
          $("#toast .toast-text")?.textContent ||
          "L’ajout n’a pas pu être confirmé.";
        error.hidden = false;
      }
    } finally {
      submit.disabled = close.disabled = false;
    }
  };
  dialog.showModal();
  dialog.scrollTop = 0;
}

// ---------- Fiche d'un produit ----------
function openSealedSheet(id) {
  const product = Sealed.byId.get(id);
  if (!product) return;
  const series = Sealed.seriesOf(product);
  const type = SEALED_TYPES.find(([, , types]) =>
    types?.includes(product.type),
  )[1];
  modal(`<div class="card-detail-heading">
      <h2 id="gallery-title" tabindex="-1">${esc(product.name)}</h2>
      <div class="fc-sub"><span>${japaneseFlag(series.set)}${esc(series.name)}</span><span class="card-number">${type}</span>${product.boosters > 1 ? `<span class="card-number">${product.boosters} boosters</span>` : ""}</div>
    </div>
    <div class="card-stage sc-scene">${sealedArt(product)}</div>
    <div class="card-detail-controls fiche-carte">
      <div class="fc-actions" id="sc-actions" aria-live="polite"></div>
      <section class="fc-tile fc-price" aria-label="Cote Cardmarket">
        <div id="sc-cote" aria-live="polite">${sealedPriceBlock(product)}</div>
        <div id="sc-courbe"></div>
        ${marketLinks(product, sealedMarketUrls(product), "ce produit")}
      </section>
      ${typeof openPostComposer === "function" ? '<button class="detail-share" id="sc-share" type="button">Partager dans l’Espace Commu</button>' : ""}
      <section class="fc-tile fc-owned" id="sc-owned" aria-label="Mes exemplaires" hidden></section>
    </div>`);
  Sealed.open = id;
  sharpenSealedArt($("#modal .sc-scene"));
  const isOpen = () =>
    Sealed.open === id && $("#modal").open && $("#sc-actions");
  $("#gallery-title").focus({ preventScroll: true });
  if ($("#sc-share"))
    $("#sc-share").onclick = () =>
      openPostComposer(() => {}, {
        body: `${sealedOwned(id) ? "Dans ma collection" : "Je cherche"} : ${product.name} (${series.name}${japaneseNote(series.set)}) !`,
        back: () => openSealedSheet(id),
      });
  drawSealedOwned(product);
  loadMarketPrices([id]).then(() => {
    if (isOpen()) $("#sc-cote").innerHTML = sealedPriceBlock(product);
  });
  sealedQuotes(id).then((points) => {
    if (!isOpen() || points.length < 2) return;
    $("#sc-courbe").innerHTML =
      '<b class="sc-courbe-titre">Évolution du prix</b><div class="history-chart"></div>';
    drawHistoryChart($("#sc-courbe .history-chart"), points);
  });
}
// Cotes notées chaque jour par DexVault (server/value-history.cjs).
const sealedQuotes = (id) =>
  fetch("/api/prices/scelle/" + id, {
    credentials: "same-origin",
    signal: AbortSignal.timeout(20000),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((data) => data.points || [])
    .catch(() => []);

function sealedPriceBlock(product) {
  if (!marketPrices.has(product.id))
    return '<p class="detail-price-wait">Prix Cardmarket…</p>';
  const price = marketPrices.get(product.id);
  const main = sealedUnitValue(price);
  const rows = [
    ["Prix moyen", price?.avg],
    ["Prix le plus bas", price?.low],
  ].filter(([, value]) => value);
  if (!main && !rows.length)
    return '<p class="detail-price-wait">Pas de cote Cardmarket pour ce produit.</p>';
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(price.updated || "");
  return `<div class="detail-price-main"><small>Cote Cardmarket</small><strong>${main ? euros.format(main) : "—"}</strong></div>${
    rows.length
      ? `<dl class="detail-price-grid">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${euros.format(value)}</dd></div>`).join("")}</dl>`
      : ""
  }${date ? `<p class="detail-price-date">Mis à jour le ${date[3]}/${date[2]}/${date[1]}</p>` : ""}`;
}
function sealedMarketUrls(product) {
  const series = Sealed.seriesOf(product);
  const name = product.name.replace("Coffret Dresseur d’élite", "ETB");
  const query = encodeURIComponent(
    `pokemon ${name} ${series.set ? series.name : ""}${series.lang === "ja" ? " japonais" : ""}`
      .replace(/[«»’()-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return {
    cardmarket:
      "https://www.cardmarket.com/fr/Pokemon/Products?idProduct=" + product.cm,
    vinted: "https://www.vinted.fr/catalog?search_text=" + query,
    ebay: "https://www.ebay.fr/sch/i.html?_nkw=" + query,
  };
}

// Boutons de la fiche et « Mes exemplaires ».
function drawSealedOwned(product, effect = "") {
  const actions = $("#sc-actions");
  if (!actions || Sealed.open !== product.id) return;
  const n = sealedOwned(product.id),
    wished = sealedWished(product.id);
  actions.innerHTML = `${n ? '<button type="button" class="fc-btn fc-unown" id="sc-less" aria-label="Retirer un exemplaire de ma collection"><span aria-hidden="true">−</span> Retirer</button>' : ""}<button type="button" class="fc-btn fc-own${effect === "own" ? " added" : effect === "unown" ? " removed" : ""}" id="sc-own" aria-haspopup="dialog" aria-label="Ajouter à ma collection${n ? ` (${n} possédé${n > 1 ? "s" : ""})` : ""}"><span aria-hidden="true">＋</span> Ajouter${n ? `<b class="fc-count" aria-hidden="true">${n}</b>` : ""}</button><button type="button" class="fc-btn fc-heart${effect === "wish" ? " pop" : effect === "unwish" ? " unpop" : ""}" id="sc-wish" aria-pressed="${wished}" aria-label="${wished ? "Retirer de mes souhaits" : "Ajouter à mes souhaits"}">${sealedHeart}${effect === "wish" ? `<span class="fc-burst" aria-hidden="true">${"<i></i>".repeat(8)}</span>` : ""}</button>`;
  $("#sc-own").onclick = () =>
    openSealedForm(product, () => drawSealedOwned(product, "own"));
  const remove = async (recordId) => {
    if (await removeSealed(recordId)) drawSealedOwned(product, "unown");
  };
  if ($("#sc-less"))
    $("#sc-less").onclick = () => remove(sealedLastRecord(product.id));
  $("#sc-wish").onclick = async () => {
    if (await toggleSealedWish(product.id))
      drawSealedOwned(product, sealedWished(product.id) ? "wish" : "unwish");
  };
  const box = $("#sc-owned");
  const records = sealedRecords().filter(
    (record) => record.productId === product.id,
  );
  box.hidden = !records.length;
  box.innerHTML = `<h3 class="fc-owned-title">Mes exemplaires <span>${n}</span></h3><ul class="fc-copies">${records
    .map((record) => {
      const condition = sealedLabel(SEALED_STATES, record.state),
        language = sealedLabel(SEALED_LANGUAGES, record.language);
      return `<li class="fc-copy"><div class="fc-copy-text"><b>${condition}</b><small>${language}</small>${copyFacts(record.details)}</div><span class="fc-qty">×${record.qty}</span><button class="fc-minus" type="button" data-minus="${esc(record.id)}" aria-label="Retirer un exemplaire (${condition}, ${language})">−</button></li>`;
    })
    .join("")}</ul>`;
  for (const button of box.querySelectorAll("[data-minus]"))
    button.onclick = () => remove(button.dataset.minus);
}
