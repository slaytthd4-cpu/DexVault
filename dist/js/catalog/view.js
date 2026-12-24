function loading(kind = "cards") {
  return loadError
    ? '<div class="empty"><strong>Le catalogue n’a pas pu être chargé.</strong><button class="primary" id="retry">Réessayer</button></div>'
    : skeleton(kind);
}
// Silhouettes scintillantes pendant un chargement (cartes ou lignes).
function skeleton(kind = "cards", count = kind === "cards" ? 8 : 5) {
  const item =
    kind === "cards"
      ? '<span class="skeleton skeleton-card"></span>'
      : '<span class="skeleton skeleton-row"></span>';
  return `<div class="skeleton-${kind === "cards" ? "grid" : "list"}" role="status" aria-label="Chargement…">${item.repeat(count)}</div>`;
}
function choiceButtons(label, choices, value, attribute) {
  return `<div class="view-switch" role="group" aria-label="${esc(label)}">${choices
    .map(
      (item) =>
        `<button type="button" ${attribute}="${esc(item)}" aria-pressed="${item === value}">${esc(item)}</button>`,
    )
    .join("")}</div>`;
}
function seriesRows(text) {
  const search = norm(text).trim();
  const found = catalog.sets.filter(
    (set) =>
      inLang(set, catalogLang) && norm(seriesKeywords(set)).includes(search),
  );
  // Maquette : une tuile de verre par ère, chaque extension avec sa
  // progression (cartes possédées / cartes de la série).
  $("#resultcount").textContent = "";
  const counts = countsBySet();
  const eras = [];
  for (const set of found) {
    const era = set.serie?.name || "Pokémon";
    if (eras.at(-1)?.name !== era) eras.push({ name: era, sets: [] });
    eras.at(-1).sets.push(set);
  }
  $("#cardgrid").innerHTML = eras.length
    ? eras
        .map(
          (era) =>
            `<section class="series-era"><h2>${esc(era.name)}</h2>${era.sets
              .map((set) => {
                const total = set.available || 0,
                  have = counts.get(set.id) || 0;
                return `<button type="button" class="series-row" data-series="${esc(set.id)}">
    ${setLogo(set)}<span class="series-identity"><span class="series-line"><strong>${esc(set.name)}${set.jp ? `<em lang="ja">${esc(set.jp)}</em>` : ""}</strong><small>${have} / ${total}</small></span><span class="series-bar" aria-hidden="true"><i style="width:${total ? Math.min(100, (have * 100) / total) : 0}%"></i></span></span><span aria-hidden="true">›</span></button>`;
              })
              .join("")}</section>`,
        )
        .join("") +
      `<p class="series-credits">Catalogue TCGdex · scans ${catalogLang === "ja" ? "TCGplayer et Pokécardex" : "Pokécardex"}</p>`
    : '<div class="empty">Aucune série trouvée.</div>';
  $("#cardgrid")
    .querySelectorAll("[data-series]")
    .forEach(
      (button) => (button.onclick = () => openSet(button.dataset.series)),
    );
}
function seriesOverview(s) {
  const total = s.available,
    have = countsBySet().get(s.id) || 0;
  // Arrondi vers le bas, comme l'Accueil et les Statistiques : 100 % veut
  // dire « complète ».
  const percent = total ? Math.floor((have * 100) / total) : 0;
  const date = s.releaseDate?.split("-").reverse().join("/");
  return `<section class="series-overview" aria-label="Progression dans la série">
    ${setLogo(s)}<div><span class="series-code">${esc(setCode(s))}</span>
    <strong>${isJapanese(s) ? `${flagJa} <span lang="ja">${esc(s.jp)}</span>` : esc(s.serie?.name || "Pokémon")}</strong>${date ? `<small>Sortie le ${esc(date)}</small>` : ""}</div>
    <div class="series-progress"><span><b>${have} / ${total}</b> cartes possédées</span><strong>${percent} %</strong>
    <progress aria-label="Cartes possédées" max="${total || 1}" value="${have}"></progress></div></section>`;
}
function catalogView() {
  const s = page === "Extension" && bySet.get(currentSet);
  const series = page === "Catalogue" && catalogTab === "Séries";
  const searchLabel = series
    ? "Rechercher une série"
    : "Rechercher par nom ou numéro";
  const lang = pageLang();
  // Filtre « Série » d'une autre langue que celle affichée : il ne sert plus.
  if (filter.set && lang && !inLang(bySet.get(filter.set), lang))
    filter.set = "";
  const languages =
    page === "Catalogue"
      ? langSwitch(catalogLang)
      : page === "Mes cartes" && ownsJapanese()
        ? langSwitch(mineLang, true)
        : "";
  const search = `<div class="search"><input type="search" id="catalogquery" aria-label="${searchLabel}" placeholder="${series ? "Nom de la série" : "Nom ou numéro"}…" value="${esc(query)}"></div>`;
  $("#main").innerHTML = `<div class="catalog-selection-tools">${
    isBulkSelection()
      ? '<button type="button" class="bulk-mode-button bulk-cancel" id="bulk-mode" aria-label="Annuler la sélection"><span aria-hidden="true">✕</span> Annuler</button>'
      : `${backButton(page === "Illustrateur" ? "Retour aux illustrateurs" : s && setReturn?.page === "Catalogue" ? "Retour au catalogue" : context?.key === "inventory" ? "Retour au classeur" : context ? "Retour" : catalogHome === "Scan" ? "Retour au scanner" : "Retour à l’accueil")}<button type="button" class="bulk-mode-button" id="bulk-mode">Ajout multiple</button>`
  }</div>
    ${s ? `<div id="setprogress" data-revision="${CollectionSync.revision}">${seriesOverview(s)}</div>` : ""}
    ${page === "Illustrateur" ? `<div id="illustratorprogress" data-revision="${CollectionSync.revision}">${illustratorOverview()}</div>` : ""}
    ${context && !isBulkSelection() ? `<p class="selectionnotice">Ajouter à <strong>${esc(context.name)}</strong></p>` : ""}
    ${languages}
    ${page === "Catalogue" ? choiceButtons("Parcourir le catalogue", ["Cartes", "Séries"], catalogTab, "data-catalog-tab") : ""}
    ${
      series
        ? `<div class="catalogtools">${search}</div>`
        : cardFilterPanel(filter, {
            series: s,
            personal: page === "Mes cartes",
            search,
            lang,
          })
    }
    ${series ? "" : choiceButtons("Présentation des cartes", cardLayouts, cardLayout, "data-layout")}
    <p class="note result-total" id="resultcount" aria-live="polite"></p><div id="cardgrid" class="${series ? "series-directory" : "cardgrid"}">${ready ? "" : loading()}</div><div id="more"></div>
    ${isBulkSelection() ? bulkBar() : ""}${page === "Mes cartes" ? '<div id="legacy"></div>' : ""}`;
  $("#bulk-mode").onclick = isBulkSelection()
    ? finishBulkSelection
    : startBulkSelection;
  document.querySelectorAll("#main .lang-switch [data-lang]").forEach(
    (button) =>
      (button.onclick = () => {
        const chosen = button.dataset.lang;
        if (chosen === lang) return;
        if (page === "Catalogue") setCatalogLang(chosen);
        else mineLang = chosen;
        limit = 60;
        catalogView();
        document
          .querySelector('.lang-switch [aria-pressed="true"]')
          .focus({ preventScroll: true });
      }),
  );
  document.querySelectorAll("[data-catalog-tab]").forEach(
    (button) =>
      (button.onclick = () => {
        if (catalogTab === button.dataset.catalogTab) return;
        catalogTab = button.dataset.catalogTab;
        query = "";
        limit = 60;
        filter = readCardFilters(filterPreferenceKey(page, context));
        catalogView();
        document
          .querySelector('[data-catalog-tab][aria-pressed="true"]')
          .focus();
      }),
  );
  document.querySelectorAll("[data-layout]").forEach(
    (button) =>
      (button.onclick = () => {
        cardLayout = button.dataset.layout;
        DisplayPreferences.set("cardLayout", cardLayout);
        document
          .querySelectorAll("[data-layout]")
          .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
        drawCards();
      }),
  );
  if ($("#back"))
    $("#back").onclick = () => {
      if (page === "Illustrateur") return closeIllustrator();
      if (s && setReturn) {
        const previous = setReturn;
        setReturn = null;
        if (previous.page !== "Catalogue") setBulkTarget(null);
        page = previous.page;
        query = previous.query;
        filter = previous.filter;
        catalogTab = previous.tab;
        currentSet = "";
        limit = 60;
        render();
        window.scrollTo(0, previous.scroll);
        return;
      }
      setBulkTarget(null);
      if (context) {
        const ctx = context;
        if (ctx.key === "binder-slot" || ctx.key === "inventory") {
          context = null;
          page = "Classeur";
          render();
          return;
        }
        context = null;
        page = ctx.key === "binders" ? "Classeurs" : "Souhaits";
        render();
        openList(ctx.key, ctx.id);
      } else go(catalogHome);
    };
  $("#catalogquery").oninput = (e) => {
    query = e.target.value;
    limit = 60;
    drawCards();
  };
  bindCardFilters(
    $("#main"),
    filter,
    () => {
      limit = 60;
      drawCards();
    },
    filterPreferenceKey(page, context),
  );
  if (isBulkSelection()) bindBulkBar();
  if (ready) drawCards();
  if (isBulkSelection() && (!ready || series)) updateBulkSelection();
  if ($("#retry")) $("#retry").onclick = loadCatalog;
}
// Les cartes hors de l'écran ne sont dessinées qu'en y arrivant
// (content-visibility dans card-gallery.css) : une extension de 250 cartes
// et leurs boutons en verre ne coûtent plus rien tant qu'on ne les voit pas.
// En attendant, chaque carte prend la place d'une carte déjà vue (--tile-h-…).
// Quand la grille est redessinée (♡, ＋…), la carte en haut de l'écran reste
// exactement au même endroit, comme avant.
function tilePlace(grid) {
  const tiles = grid.children;
  let index = -1;
  for (let i = 0; i < tiles.length; i++)
    if (tiles[i].getBoundingClientRect().bottom > 0) {
      index = i;
      break;
    }
  const tile = tiles[index];
  if (!tile?.classList.contains("cardtile")) return () => {};
  const { top, height } = tile.getBoundingClientRect();
  const layout = grid.classList.contains("compact-tiles") ? "mini" : "grande";
  const box = getComputedStyle(tile);
  const inside =
    height -
    ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"]
      .map((side) => parseFloat(box[side]) || 0)
      .reduce((a, b) => a + b, 0);
  if (height) grid.style.setProperty("--tile-h-" + layout, inside + "px");
  const id = tile.querySelector("[data-card]")?.dataset.card;
  return () => {
    const same = grid.children[index];
    if (!id || same?.querySelector("[data-card]")?.dataset.card !== id) return;
    const shift = same.getBoundingClientRect().top - top;
    if (Math.abs(shift) >= 1) window.scrollBy(0, shift);
  };
}
function drawCards() {
  if (!ready) return;
  if (page === "Catalogue" && catalogTab === "Séries") {
    displayedCards = [];
    seriesRows(query);
    return;
  }
  const term = norm(query).trim();
  const search = cardSearch(query);
  const holdings = playerHoldings();
  const { own, wishes } = holdings;
  const artistProgress = $("#illustratorprogress");
  if (
    artistProgress &&
    Number(artistProgress.dataset.revision) !== CollectionSync.revision
  ) {
    artistProgress.innerHTML = illustratorOverview();
    artistProgress.dataset.revision = String(CollectionSync.revision);
  }
  const progress = $("#setprogress");
  if (
    progress &&
    Number(progress.dataset.revision) !== CollectionSync.revision
  ) {
    progress.innerHTML = seriesOverview(bySet.get(currentSet));
    progress.dataset.revision = String(CollectionSync.revision);
  }
  const otherFilters = { ...filter, rarity: "" };
  const seriesId = page === "Extension" ? currentSet : filter.set;
  const artistCards = page === "Illustrateur" ? illustratorCards() || [] : null;
  const inSeries = seriesId && new Set(cardsBySeries.get(seriesId) || []);
  const source = artistCards
    ? inSeries
      ? artistCards.filter((c) => inSeries.has(c))
      : artistCards
    : seriesId
      ? cardsBySeries.get(seriesId) || []
      : catalog.cards;
  const lang = pageLang();
  const pick = () =>
    source.filter(
      (c) =>
        inLang(c, lang) &&
        (page !== "Mes cartes" || own.has(c.id)) &&
        search.test(c) &&
        passesCardFilters(
          c,
          otherFilters,
          own.get(c.id) || 0,
          wishes.has(c.id),
          holdings,
        ),
    );
  let candidates = pick();
  // Rien trouvé : on réessaie en tolérant les fautes de frappe.
  if (!candidates.length && search.relax()) candidates = pick();
  const results = filterByAvailableRarity($("#main"), candidates, filter);
  const manual =
    page === "Mes cartes"
      ? state.cards.filter(
          (entry) =>
            !entry.cardId &&
            norm([entry.name, entry.set].join(" ")).includes(term) &&
            passesCardFilters(
              { setId: entry.set },
              filter,
              Number(entry.qty || 1),
              false,
            ),
        )
      : [];
  const count = results.length + manual.length;
  updateFilterResults($("#main"), count);
  $("#resultcount").textContent =
    count.toLocaleString("fr-FR") + " carte" + (count > 1 ? "s" : "");
  // Recherche approchante : on montre ce que l'appli a compris.
  let typoNote = $("#search-typo");
  if (search.fuzzy && results.length) {
    if (!typoNote) {
      typoNote = document.createElement("p");
      typoNote.id = "search-typo";
      typoNote.className = "search-typo";
      $("#cardgrid").before(typoNote);
    }
    typoNote.innerHTML = `Aucune carte ne contient exactement « ${esc(query.trim())} ». Résultats pour <b>${esc(search.suggestion)}</b> et les noms proches.`;
  } else typoNote?.remove();
  displayedCards = results;
  const place = tilePlace($("#cardgrid"));
  // Galerie : grandes cartes et leurs informations. Mosaïque : petites images seules.
  $("#cardgrid").className =
    "cardgrid " +
    (cardLayout === "Mosaïque" ? "compact-tiles" : "art-tiles") +
    (page === "Extension" ? " in-set" : "");
  const visibleCards = page === "Extension" ? results : results.slice(0, limit);
  $("#cardgrid").innerHTML =
    visibleCards
      .map((c) => cardTile(c, own.get(c.id) || 0, wishes.has(c.id)))
      .join("") ||
    (manual.length
      ? ""
      : page === "Mes cartes" && !state.cards.length
        ? // Collection encore vide : rien à chercher ni à filtrer.
          '<div class="empty"><strong>Aucune carte pour l’instant.</strong></div>'
        : '<div class="empty"><strong>Aucune carte trouvée.</strong>Essaie un autre nom ou modifie les filtres.</div>');
  place();
  $("#more").innerHTML =
    visibleCards.length < results.length
      ? '<button class="primary" id="loadmore">Afficher les cartes suivantes</button>'
      : "";
  if ($("#loadmore"))
    $("#loadmore").onclick = () => {
      limit += 60;
      drawCards();
    };
  $("#cardgrid").onclick = handleCardGridClick;
  observeTilePrices();
  updateBulkSelection();

  if ($("#legacy")) {
    const entries = manual;
    $("#legacy").innerHTML = entries.length
      ? '<h2>Anciennes saisies manuelles</h2><p class="note">Conservées séparément pour éviter d’associer une saisie à la mauvaise carte.</p>' +
        entries
          .map(
            (c) =>
              `<div class="cardrow"><div>${esc(c.name)}<br><small>${esc(c.set)} · × ${c.qty}</small></div></div>`,
          )
          .join("")
      : "";
  }
}
