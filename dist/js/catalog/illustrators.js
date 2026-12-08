/**
 * Illustrateurs : liste alphabétique, puis les cartes d'un illustrateur.
 * Données : data/illustrators.json (catalogue/import-illustrators.py), chargé à la demande.
 */
let illustrators = null,
  illustratorsLoading = null,
  currentIllustrator = "",
  illustratorReturnScroll = 0;

function loadIllustrators() {
  illustratorsLoading ||= fetch("data/illustrators.json", {
    signal: AbortSignal.timeout(30000),
  })
    .then((r) => {
      if (!r.ok) throw Error();
      return r.json();
    })
    .then((data) => {
      illustrators = data.illustrators
        .map((entry) => ({
          name: entry.name,
          cards: entry.cards.map((id) => byCard.get(id)).filter(Boolean),
        }))
        .filter((entry) => entry.cards.length);
      for (const entry of illustrators) {
        entry.cards.sort(
          (a, b) =>
            catalogOrder(a) - catalogOrder(b) || compareCardNumbers(a, b),
        );
      }
      illustrators.sort((a, b) =>
        sortableName(a.name).localeCompare(sortableName(b.name), "fr", {
          sensitivity: "base",
        }),
      );
      return illustrators;
    })
    .catch((error) => {
      illustratorsLoading = null;
      throw error;
    });
  return illustratorsLoading;
}

let catalogOrderCache = null;
function catalogOrder(card) {
  if (!catalogOrderCache)
    catalogOrderCache = new Map(catalog.sets.map((s, i) => [s.id, i]));
  return catalogOrderCache.get(catalogSetId(card.setId)) ?? Infinity;
}

// Tri et initiale sans les guillemets ou signes en tête (« "Big Mama" Tagawa »).
function sortableName(name) {
  return name.replace(/^[^\p{L}\p{N}]+/u, "");
}

// Trois cartes en éventail (début, milieu, fin de sa carrière) ; sinon l'initiale.
function illustratorFan(entry) {
  const thumb = (c) =>
    c.imageUnavailable ? "" : c.image ? c.image + "/low.webp" : c.scanUrl || "";
  // Images TCGdex (légères) en priorité, scans Pokécardex en complément.
  const light = entry.cards.filter((c) => c.image && !c.imageUnavailable);
  const pictured = light.length >= 3 ? light : entry.cards.filter(thumb);
  const picks = [...new Set([0, pictured.length >> 1, pictured.length - 1])]
    .filter((i) => i >= 0 && i < pictured.length)
    .map((i) => pictured[i]);
  const initial = `<span class="illustrator-initial">${esc(sortableName(entry.name).charAt(0).toUpperCase() || "?")}</span>`;
  if (!picks.length)
    return `<span class="illustrator-fan" aria-hidden="true">${initial}</span>`;
  return `<span class="illustrator-fan count-${picks.length}" aria-hidden="true">${picks
    .map(
      (c) =>
        `<img src="${esc(thumb(c))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-on-error="remove">`,
    )
    .join("")}${initial}</span>`;
}

function illustratorCards() {
  return illustrators?.find((entry) => entry.name === currentIllustrator)
    ?.cards;
}

// Filtre et tri de la liste, gardés le temps de la visite.
let illustratorFilter = "all",
  illustratorSort = "progress";
const illustratorFilters = [
  ["all", "Tous"],
  ["started", "Commencés"],
  ["complete", "Complétés"],
  ["new", "À découvrir"],
];
const illustratorSorts = [
  ["progress", "Les plus complétés"],
  ["owned", "Le plus de cartes à moi"],
  ["size", "Le plus de cartes"],
  ["az", "A à Z"],
];

function illustratorStats(entry, own) {
  const total = entry.cards.length,
    have = entry.cards.filter((c) => own.has(c.id)).length;
  return { total, have, ratio: total ? have / total : 0 };
}

// Pourcentage affiché : jamais 100 % tant qu'il manque une carte.
function illustratorPercent({ have, total }) {
  if (!have) return "0 %";
  const percent = Math.floor((have * 100) / total);
  return percent < 1 ? "<1 %" : percent + " %";
}

function illustratorRing(stats, size = "") {
  const complete = stats.total && stats.have === stats.total;
  return `<span class="illu-ring${complete ? " complete" : ""}${size ? " " + size : ""}" style="--p:${(stats.ratio * 100).toFixed(1)}" aria-hidden="true"><b>${complete ? "✓" : illustratorPercent(stats)}</b></span>`;
}

function illustratorMatches(stats) {
  if (illustratorFilter === "started")
    return stats.have > 0 && stats.have < stats.total;
  if (illustratorFilter === "complete") return stats.have === stats.total;
  if (illustratorFilter === "new") return stats.have === 0;
  return true;
}

function illustratorsView() {
  const chips = (key, options) =>
    options
      .map(
        ([value, label]) =>
          `<button type="button" data-illu="${key}" data-value="${value}" aria-pressed="false">${label}${key === "filter" ? ` <span data-illu-filter-count="${value}"></span>` : ""}</button>`,
      )
      .join("");
  // Même barre et même volet que les filtres des cartes (catalog/filters.js).
  $("#main").innerHTML =
    `<div class="filter-ui"><div class="filter-tools"><button type="button" class="illu-back" id="back" aria-label="Retour à l’accueil"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button><div class="search"><input type="search" id="illustratorsearch" aria-label="Rechercher un illustrateur" placeholder="Rechercher un illustrateur" value="${esc(query)}"></div><button type="button" class="filter-open" data-show="filters" aria-haspopup="dialog" aria-label="Filtres et tri"><svg class="nav-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h9m5 0h4M3 18h4m5 0h9"/><circle cx="14.5" cy="6" r="2.5"/><circle cx="9.5" cy="18" r="2.5"/></svg><span class="tool-label">Filtres</span><span data-filter-count></span></button></div>
    <div class="active-filter-chips" data-active-filters></div>
    <dialog class="filter-sheet" aria-label="Filtres et tri"><header><div><h2>Filtres</h2><p data-results></p></div><button type="button" data-dismiss aria-label="Fermer">×</button></header><div class="sheet-body">
    <section class="filter-group"><div class="filter-group-head"><h3>Trier par</h3></div><div class="chip-grid">${chips("sort", illustratorSorts)}</div></section>
    <section class="filter-group"><div class="filter-group-head"><h3>Afficher</h3></div><div class="chip-grid">${chips("filter", illustratorFilters)}</div></section>
    </div><footer><button type="button" data-reset>Réinitialiser</button><button type="button" data-accept>Afficher</button></footer></dialog></div>
    <p class="note result-total" id="resultcount" aria-live="polite"></p>
    <div id="groups">${illustrators ? "" : loading()}</div>`;
  $("#back").onclick = () => go("Accueil");
  $("#illustratorsearch").oninput = (e) => {
    query = e.target.value;
    drawIllustrators();
  };
  const panel = $("#main .filter-ui");
  const sheet = panel.querySelector("dialog");
  let saved = null;
  const cancel = () => {
    if (saved) [illustratorFilter, illustratorSort] = saved;
    sheet.close();
    drawIllustrators();
  };
  sheet.oncancel = (e) => {
    e.preventDefault();
    cancel();
  };
  panel.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.show) {
      saved = [illustratorFilter, illustratorSort];
      sheet.showModal();
    } else if (b.hasAttribute("data-dismiss")) cancel();
    else if (b.hasAttribute("data-accept")) sheet.close();
    else if (b.hasAttribute("data-reset")) {
      illustratorFilter = "all";
      illustratorSort = "progress";
    } else if (b.dataset.illu === "sort") illustratorSort = b.dataset.value;
    else if (b.dataset.illu === "filter") illustratorFilter = b.dataset.value;
    else if (b.dataset.removeFilter === "filter") illustratorFilter = "all";
    else if (b.dataset.removeFilter === "sort") illustratorSort = "progress";
    else return;
    if (illustrators) drawIllustrators();
  };
  if (illustrators) drawIllustrators();
  else
    loadIllustrators()
      .then(() => page === "Illustrateurs" && drawIllustrators())
      .catch(() => {
        if (page !== "Illustrateurs") return;
        $("#groups").innerHTML =
          '<p role="alert">Impossible de charger les illustrateurs.</p><button class="primary" id="illustratorsretry">Réessayer</button>';
        $("#illustratorsretry").onclick = illustratorsView;
      });
}

// Pastilles des filtres actifs, nombre sur le bouton, état du volet.
function syncIllustratorFilters(count) {
  for (const b of document.querySelectorAll("[data-illu]"))
    b.setAttribute(
      "aria-pressed",
      String(
        b.dataset.value ===
          (b.dataset.illu === "sort" ? illustratorSort : illustratorFilter),
      ),
    );
  const label = (list, key) => list.find(([k]) => k === key)?.[1] || "";
  const active = [];
  if (illustratorSort !== "progress")
    active.push(
      `<button type="button" class="sort-chip" data-remove-filter="sort" aria-label="Revenir au tri par défaut">${label(illustratorSorts, illustratorSort)} <span aria-hidden="true">×</span></button>`,
    );
  if (illustratorFilter !== "all")
    active.push(
      `<button type="button" data-remove-filter="filter" aria-label="Retirer le filtre ${label(illustratorFilters, illustratorFilter)}">${label(illustratorFilters, illustratorFilter)} <span aria-hidden="true">×</span></button>`,
    );
  $("[data-active-filters]").innerHTML = active.join("");
  $("[data-filter-count]").textContent = illustratorFilter !== "all" ? "1" : "";
  const word = count > 1 ? "illustrateurs" : "illustrateur";
  $("[data-results]").textContent = `${count} ${word}`;
  $(".filter-sheet [data-accept]").textContent = count
    ? count > 1
      ? `Afficher les ${count}`
      : "Afficher"
    : "Aucun illustrateur";
}

function drawIllustrators() {
  const term = norm(query).trim();
  const { own } = playerHoldings();
  const named = illustrators
    .filter((entry) => norm(entry.name).includes(term))
    .map((entry) => ({ entry, stats: illustratorStats(entry, own) }));
  for (const [key] of illustratorFilters) {
    const saved = illustratorFilter;
    illustratorFilter = key;
    const count = named.filter((x) => illustratorMatches(x.stats)).length;
    illustratorFilter = saved;
    const badge = document.querySelector(`[data-illu-filter-count="${key}"]`);
    if (badge) badge.textContent = count;
  }
  const byName = (a, b) =>
    sortableName(a.entry.name).localeCompare(sortableName(b.entry.name), "fr", {
      sensitivity: "base",
    });
  const order = {
    progress: (a, b) =>
      b.stats.ratio - a.stats.ratio || b.stats.have - a.stats.have,
    owned: (a, b) => b.stats.have - a.stats.have,
    size: (a, b) => b.stats.total - a.stats.total,
    az: () => 0,
  }[illustratorSort];
  const found = named
    .filter((x) => illustratorMatches(x.stats))
    .sort((a, b) => order(a, b) || byName(a, b));
  $("#resultcount").textContent =
    found.length + (found.length > 1 ? " illustrateurs" : " illustrateur");
  syncIllustratorFilters(found.length);
  $("#groups").className = "";
  $("#groups").innerHTML = found.length
    ? `<div class="illu-grid">${found
        .map(({ entry, stats }) => {
          const complete = stats.have === stats.total;
          return `<button type="button" class="illu-tile${stats.have ? " owned" : ""}${complete ? " complete" : ""}" data-illustrator="${esc(entry.name)}"><span class="illu-art">${illustratorFan(entry)}${illustratorRing(stats)}</span><span class="illu-name">${esc(entry.name)}</span><span class="illu-count"><b>${stats.have}</b> / ${stats.total} carte${stats.total > 1 ? "s" : ""}</span><span class="illu-bar" aria-hidden="true"><i style="width:${(stats.ratio * 100).toFixed(1)}%"></i></span><span class="visually-hidden">${illustratorPercent(stats)} de ses cartes possédées</span></button>`;
        })
        .join("")}</div>`
    : '<div class="empty"><strong>Aucun illustrateur trouvé.</strong></div>';
  document
    .querySelectorAll("[data-illustrator]")
    .forEach((b) => (b.onclick = () => openIllustrator(b.dataset.illustrator)));
}

// En haut de la page d'un illustrateur : son taux de complétion.
function illustratorOverview() {
  const entry = illustrators?.find((x) => x.name === currentIllustrator);
  if (!entry) return "";
  const stats = illustratorStats(entry, playerHoldings().own);
  const sets = new Set(entry.cards.map((c) => c.setId)).size;
  return `<section class="illu-overview" aria-label="Progression chez cet illustrateur">${illustratorRing(stats, "large")}<div><strong><b>${stats.have}</b> / ${stats.total} cartes</strong><small>${sets} extension${sets > 1 ? "s" : ""}</small><span class="illu-bar" aria-hidden="true"><i style="width:${(stats.ratio * 100).toFixed(1)}%"></i></span></div></section>`;
}

function openIllustrator(name) {
  if (page === "Illustrateurs") illustratorReturnScroll = window.scrollY;
  setBulkTarget(null);
  context = null;
  catalogHome = "Accueil";
  page = "Illustrateur";
  currentIllustrator = name;
  query = "";
  filter = readCardFilters(filterPreferenceKey(page, context));
  limit = 60;
  if (illustrators) {
    render();
    window.scrollTo(0, 0);
    return;
  }
  loadIllustrators()
    .then(() => {
      if (page !== "Illustrateur") return;
      render();
      window.scrollTo(0, 0);
    })
    .catch(() => toast("Impossible de charger les illustrateurs."));
}

function closeIllustrator() {
  page = "Illustrateurs";
  currentIllustrator = "";
  query = "";
  filter = newCardFilters();
  limit = 60;
  render();
  window.scrollTo(0, illustratorReturnScroll);
}

// Depuis la fiche d'une carte : le nom fourni par TCGdex peut différer en casse.
function openIllustratorNamed(name) {
  const wanted = norm(name).replace(/\s+/g, " ").trim();
  loadIllustrators()
    .then((list) => {
      const entry = list.find(
        (item) => norm(item.name).replace(/\s+/g, " ").trim() === wanted,
      );
      if (!entry)
        return toast("Aucune autre carte connue pour cet illustrateur.");
      closeModal();
      openIllustrator(entry.name);
    })
    .catch(() => toast("Impossible de charger les illustrateurs."));
}
