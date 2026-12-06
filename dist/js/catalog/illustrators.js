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

function illustratorsView() {
  $("#main").innerHTML =
    `<div class="catalog-selection-tools"><button class="back" id="back">← Retour à l’accueil</button></div>
    <p class="note">Les artistes qui dessinent les cartes Pokémon, par ordre alphabétique. Touche un nom pour voir toutes ses cartes.</p>
    <div class="search"><input type="search" id="illustratorsearch" aria-label="Rechercher un illustrateur" placeholder="Nom de l’illustrateur…" value="${esc(query)}"></div>
    <p class="note result-total" id="resultcount" aria-live="polite"></p>
    <div id="groups">${illustrators ? "" : loading()}</div>`;
  $("#back").onclick = () => go("Accueil");
  $("#illustratorsearch").oninput = (e) => {
    query = e.target.value;
    drawIllustrators();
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

function drawIllustrators() {
  const term = norm(query).trim();
  const { own } = playerHoldings();
  const found = illustrators.filter((entry) => norm(entry.name).includes(term));
  $("#resultcount").textContent =
    found.length + (found.length > 1 ? " illustrateurs" : " illustrateur");
  $("#groups").className = "";
  $("#groups").innerHTML = found.length
    ? `<div class="illustrator-grid">${found
        .map((entry) => {
          const total = entry.cards.length,
            have = entry.cards.filter((c) => own.has(c.id)).length;
          return `<button type="button" class="illustrator-tile${have ? " owned" : ""}" data-illustrator="${esc(entry.name)}">${illustratorFan(entry)}${have ? `<span class="illustrator-owned" aria-label="${have} carte(s) possédée(s)">✓ ${have}</span>` : ""}<span class="illustrator-name">${esc(entry.name)}</span><span class="illustrator-count">${total} carte${total > 1 ? "s" : ""}</span><span class="illustrator-progress" aria-hidden="true"><i style="width:${Math.min(100, (have / total) * 100)}%"></i></span></button>`;
        })
        .join("")}</div>`
    : '<div class="empty">Aucun illustrateur trouvé.</div>';
  document
    .querySelectorAll("[data-illustrator]")
    .forEach((b) => (b.onclick = () => openIllustrator(b.dataset.illustrator)));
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
