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
  const found = catalog.sets.filter((set) =>
    norm(seriesKeywords(set)).includes(search),
  );
  $("#resultcount").textContent =
    found.length + (found.length > 1 ? " séries" : " série");
  $("#cardgrid").innerHTML =
    found
      .map(
        (
          set,
        ) => `<button type="button" class="series-row" data-series="${esc(set.id)}">
    ${setLogo(set)}<span class="series-identity"><strong>${esc(set.name)}</strong><small>${esc(set.serie?.name || "Pokémon")}</small></span>
    <span class="series-code">${esc(setLogos[set.id] || set.id.toUpperCase())}</span><span aria-hidden="true">›</span></button>`,
      )
      .join("") || '<div class="empty">Aucune série trouvée.</div>';
  $("#cardgrid")
    .querySelectorAll("[data-series]")
    .forEach(
      (button) => (button.onclick = () => openSet(button.dataset.series)),
    );
}
function seriesOverview(s) {
  const total = s.available,
    have = countsBySet().get(s.id) || 0;
  const percent = total ? Math.round((have * 100) / total) : 0;
  const date = s.releaseDate?.split("-").reverse().join("/");
  return `<section class="series-overview" aria-label="Progression dans la série">
    ${setLogo(s)}<div><span class="series-code">${esc(setLogos[s.id] || s.id.toUpperCase())}</span>
    <strong>${esc(s.serie?.name || "Pokémon")}</strong>${date ? `<small>Sortie le ${esc(date)}</small>` : ""}</div>
    <div class="series-progress"><span><b>${have} / ${total}</b> cartes possédées</span><strong>${percent} %</strong>
    <progress aria-label="Cartes possédées" max="${total || 1}" value="${have}"></progress></div></section>`;
}
function catalogView() {
  const s = page === "Extension" && bySet.get(currentSet);
  const series = page === "Catalogue" && catalogTab === "Séries";
  const searchLabel = series
    ? "Rechercher une série"
    : "Rechercher par nom ou numéro";
  const search = `<div class="search"><input type="search" id="catalogquery" aria-label="${searchLabel}" placeholder="${series ? "Nom de la série" : "Nom ou numéro"}…" value="${esc(query)}"></div>`;
  $("#main").innerHTML =
    `<div class="catalog-selection-tools"><button class="back" id="back">← ${page === "Illustrateur" ? "Retour aux illustrateurs" : s && setReturn?.page === "Catalogue" ? "Retour au catalogue" : context?.key === "inventory" ? "Retour au classeur" : context ? "Retour" : catalogHome === "Scan" ? "Retour au scanner" : "Retour à l’accueil"}</button>
      <button type="button" class="bulk-mode-button" id="bulk-mode" ${isBulkSelection() ? 'aria-label="Annuler la sélection"' : ""}>${isBulkSelection() ? "Annuler" : "Ajout multiple"}</button></div>
    ${s ? `<div id="setprogress" data-revision="${CollectionSync.revision}">${seriesOverview(s)}</div>` : ""}
    ${page === "Illustrateur" ? `<div id="illustratorprogress" data-revision="${CollectionSync.revision}">${illustratorOverview()}</div>` : ""}
    ${context && !isBulkSelection() ? `<p class="selectionnotice">Ajouter à <strong>${esc(context.name)}</strong></p>` : ""}
    ${page === "Catalogue" ? choiceButtons("Parcourir le catalogue français", ["Cartes", "Séries"], catalogTab, "data-catalog-tab") : ""}
    ${
      series
        ? `<div class="catalogtools">${search}</div>`
        : cardFilterPanel(filter, {
            series: s,
            personal: page === "Mes cartes",
            search,
          })
    }
    ${series ? "" : choiceButtons("Présentation des cartes", cardLayouts, cardLayout, "data-layout")}
    <p class="note result-total" id="resultcount" aria-live="polite"></p><div id="cardgrid" class="${series ? "series-directory" : "cardgrid"}">${ready ? "" : loading()}</div><div id="more"></div>
    ${isBulkSelection() ? `<div class="bulk-bar"><div class="bulk-summary"><strong>${esc(bulkTarget.name)}</strong><span id="bulkcount" role="status"></span></div><button id="bulkclear">Tout désélectionner</button><button class="primary" id="bulkconfirm">${{ "binder-slot": "Ajouter au classeur", wishes: "Ajouter aux souhaits", inventory: "Ajouter à l’inventaire" }[bulkTarget.key]}</button></div>` : ""}${page === "Mes cartes" ? '<div id="legacy"></div>' : ""}`;
  $("#bulk-mode").onclick = isBulkSelection()
    ? finishBulkSelection
    : startBulkSelection;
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
  if (isBulkSelection()) {
    $("#bulkclear").onclick = () => {
      selectedCards.clear();
      updateBulkSelection();
    };
    $("#bulkconfirm").onclick = confirmBulkSelection;
  }
  if (ready) drawCards();
  if (isBulkSelection() && (!ready || series)) updateBulkSelection();
  if ($("#retry")) $("#retry").onclick = loadCatalog;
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
  const pick = () =>
    source.filter(
      (c) =>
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
      : '<div class="empty"><strong>Aucune carte trouvée.</strong>Essaie un autre nom ou modifie les filtres.</div>');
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
