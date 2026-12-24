// Icônes des raccourcis de l'accueil (thème clair ; le thème sombre garde son image).
const HOME_TILE_ICONS = {
  "Mes cartes":
    '<rect x="3" y="5" width="11" height="15" rx="2" transform="rotate(-10 8.5 12.5)"/><rect x="9" y="3.5" width="11" height="15" rx="2" transform="rotate(8 14.5 11)"/><circle cx="14.6" cy="11" r="2.4"/>',
  Scellé:
    '<path d="M4 8.5 12 4l8 4.5v8L12 21l-8-4.5z"/><path d="M4 8.5 12 13l8-4.5M12 13v8"/><path d="m8 6.3 8 4.5"/>',
  Statistiques:
    '<path d="M4 20h16"/><rect x="5" y="12" width="3" height="6" rx="1"/><rect x="10.5" y="8" width="3" height="10" rx="1"/><rect x="16" y="4" width="3" height="14" rx="1"/>',
  Illustrateurs:
    '<path d="M14.5 3.5l6 6-9 9H5.5v-6z"/><path d="M12 6l6 6"/><circle cx="9.5" cy="14.5" r="1.4"/>',
};
function collectionBlock(s) {
  if (isJapanese(s)) return s.serie.name;
  if (s.id === "jumbo") return "Jumbos";
  if (s.id === "np") return "Promos";
  const names = {
    me: "Méga-Évolution",
    sv: "Écarlate et Violet",
    swsh: "Épée et Bouclier",
    sm: "Soleil et Lune",
    xy: "XY",
    bw: "Noir et Blanc",
    col: "Appel des légendes",
    hgss: "HeartGold SoulSilver",
    pl: "Platine",
    dp: "Diamant et Perle",
    ex: "EX",
    base: "Wizards",
    neo: "Wizards",
    ecard: "Wizards",
    pop: "Ligue Pokémon",
    tk: "Kit du Dresseur",
    mc: "McDonald's",
  };
  return names[s.serie?.id] || "Divers";
}

function home() {
  $("#main").innerHTML =
    `<form class="search" id="globalsearch"><input id="cardsearch" placeholder="Rechercher une carte" aria-label="Rechercher une carte dans le catalogue"><button type="submit" class="searchgo" aria-label="Lancer la recherche">→</button></form><section class="home-hero" id="home-hero" aria-label="Ma collection en bref">${ready ? "" : '<span class="skeleton skeleton-row"></span>'}</section><div class="home-image-tiles home-raccourcis">${[
      "Mes cartes",
      "Scellé",
      "Statistiques",
      "Illustrateurs",
    ]
      .map(
        (name) =>
          `<button type="button" aria-label="${name}" data-tile="${name}"><svg class="tile-icon" viewBox="0 0 24 24" aria-hidden="true">${HOME_TILE_ICONS[name]}</svg><span class="tile-name" aria-hidden="true">${name}</span></button>`,
      )
      .join(
        "",
      )}</div><section class="lv-tile" id="level-tile" aria-label="Objectifs du jour" hidden></section><div class="sectionhead"><h2>Collection</h2><button class="browse-sets" id="browsesets">Parcourir les séries →</button></div>${choiceButtons("Présentation des séries", ["Liste", "Grille"], mode, "data-mode")}<div class="search"><input id="setsearch" placeholder="Rechercher une extension" aria-label="Rechercher une extension"></div><div id="groups">${ready ? "" : loading("rows")}</div>`;
  drawLangButton();
  $("#browsesets").onclick = () => openCatalog();
  if (typeof Levels !== "undefined") Levels.mountTile($("#level-tile"));
  if (ready) drawHomeHero($("#home-hero"));
  $("#globalsearch").onsubmit = (e) => {
    e.preventDefault();
    openCatalog($("#cardsearch").value);
  };
  document.querySelectorAll("[data-tile]").forEach(
    (b) =>
      (b.onclick = () => {
        if (b.dataset.tile === "Scellé") openSealed();
        go(b.dataset.tile);
      }),
  );
  document.querySelectorAll("[data-mode]").forEach((b) => {
    b.onclick = () => {
      mode = b.dataset.mode;
      document
        .querySelectorAll("[data-mode]")
        .forEach((x) =>
          x.setAttribute("aria-pressed", String(x.dataset.mode === mode)),
        );
      drawGroups($("#setsearch").value);
    };
  });
  $("#setsearch").oninput = (e) => drawGroups(e.target.value);
  if (ready) drawGroups("");
  if ($("#retry")) $("#retry").onclick = loadCatalog;
}
// Drapeau de la barre du haut, à côté du caddie (demande d'Evan, 24 décembre
// 2026) : passe tout le catalogue en français ou en japonais (extensions de
// l'Accueil, Catalogue, recherche de cartes et Scanner).
function drawLangButton() {
  const button = $("#langue-button");
  const japanese = catalogLang === "ja";
  button.innerHTML = japanese ? flagJa : flagFr;
  button.title = `Catalogue ${japanese ? "japonais" : "français"}`;
  button.setAttribute(
    "aria-label",
    `${button.title} : passer au ${japanese ? "français" : "japonais"}`,
  );
  button.onclick = () => {
    setCatalogLang(japanese ? "fr" : "ja");
    drawLangButton();
    drawGroups($("#setsearch").value);
    toast(button.title);
  };
}
function drawGroups(q) {
  if (!ready) return;
  q = norm(q);
  const counts = countsBySet();
  const grouped = new Map();
  for (const s of catalog.sets) {
    if (!inLang(s, catalogLang)) continue;
    const group = collectionBlock(s);
    if (!grouped.has(group)) grouped.set(group, []);
    grouped.get(group).push(s);
  }
  $("#groups").className = mode === "Grille" ? "grid" : "";
  $("#groups").innerHTML =
    [...grouped]
      .sort(
        (a, b) =>
          collectionBlockOrder.indexOf(a[0]) -
          collectionBlockOrder.indexOf(b[0]),
      )
      .map(([name, sets]) => {
        const found = sets.filter((s) =>
          norm(seriesKeywords(s) + " " + name).includes(q),
        );
        if (!found.length) return "";
        // Grille : toutes les extensions visibles d'un coup, sous le nom de la série.
        const [open, close] =
          mode === "Grille"
            ? [
                `<section class="group group-grid"><h3>${esc(name)}</h3>`,
                "</section>",
              ]
            : [
                `<details class="group" ${q ? "open" : ""}><summary>${esc(name)}</summary>`,
                "</details>",
              ];
        return `${open}<div class="series">${found
          .map((s) => {
            const n = counts.get(s.id) || 0,
              total = s.available;
            return `<button class="set${total && n >= total ? " complete" : ""}" data-set="${esc(s.id)}"><div class="row">${setLogo(s)}<span class="code">${esc(setCode(s))}</span><span class="setname">${esc(s.name)}</span><span class="count"><b>${n}</b>/${total} │ <b>${total ? Math.floor((n / total) * 100) : 0}%</b></span></div><div class="bar"><i style="width:${total ? Math.min(100, (n / total) * 100) : 0}%"></i></div></button>`;
          })
          .join("")}</div>${close}`;
      })
      .join("") || '<div class="empty">Aucune extension trouvée.</div>';
  document
    .querySelectorAll("[data-set]")
    .forEach((b) => (b.onclick = () => openSet(b.dataset.set)));
}

// Tuiles « Ta meilleure extension » et « Mes doubles », au même format que
// les raccourcis Mes cartes / Statistiques / Illustrateurs.
function homeDuoTiles(best) {
  const { extra } = doublesSummary();
  const tiles = [];
  if (best) {
    const percent = Math.floor(best.ratio * 100);
    tiles.push(
      `<button type="button" class="duo-tile" data-duo="best" data-set="${esc(best.set.id)}" aria-label="Ta meilleure extension : ${esc(best.set.name)}, ${percent} %"><span class="duo-art">${setLogo(best.set)}</span><span class="tile-name">Meilleure extension</span><span class="duo-sub">${best.have} / ${best.set.available} · ${percent} %</span><span class="duo-bar"><i style="width:${Math.min(100, best.ratio * 100)}%"></i></span></button>`,
    );
  }
  if (extra) {
    tiles.push(
      `<button type="button" class="duo-tile" data-duo="doubles" aria-label="Mes doubles : ${extra} en trop"><svg class="tile-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-3.5-3.5"/><path d="M20 16H6l3.5 3.5"/></svg><span class="tile-name">Mes doubles</span><span class="duo-sub">${extra} en trop</span></button>`,
    );
  }
  return tiles.length
    ? `<div class="home-image-tiles home-duo${tiles.length === 1 ? " single" : ""}">${tiles.join("")}</div>`
    : "";
}

// Les dernières cartes ajoutées, sans répétition (Accueil et colonne de
// droite de l'Espace Commu).
function recentCards(limit) {
  const recent = [];
  const seen = new Set();
  for (let i = state.cards.length - 1; i >= 0 && recent.length < limit; i--) {
    const card = byCard.get(state.cards[i].cardId);
    if (card && !seen.has(card.id)) {
      seen.add(card.id);
      recent.push(card);
    }
  }
  return recent;
}

// Haut de l'accueil : la collection en bref, les dernières cartes ajoutées et
// l'extension la plus avancée.
function drawHomeHero(section) {
  const copies = state.cards.reduce((n, r) => n + Number(r.qty || 1), 0);
  const sealed = sealedCount();
  if (!copies && !sealed) {
    section.innerHTML = "";
    return;
  }
  const counts = countsBySet();
  let best = null;
  for (const [id, have] of counts) {
    const set = bySet.get(id);
    if (!set?.available) continue;
    const ratio = have / set.available;
    if (!best || ratio > best.ratio) best = { set, have, ratio };
  }
  const recent = recentCards(12);
  section.innerHTML = `<button class="hero-summary" type="button" id="hero-stats">
      <span class="hero-label">Ma collection</span>
      <span class="hero-value" id="hero-value"><span class="skeleton skeleton-text"></span></span>
      <span class="hero-facts"><b>${copies.toLocaleString("fr-FR")}</b> carte${copies > 1 ? "s" : ""} · ${
        sealed
          ? `<b>${sealed.toLocaleString("fr-FR")}</b> produit${sealed > 1 ? "s scellés" : " scellé"}`
          : `<b>${counts.size}</b> extension${counts.size > 1 ? "s" : ""} commencée${counts.size > 1 ? "s" : ""}`
      }</span>
      <span class="hero-trend" id="hero-trend"></span>
      <span class="hero-more" aria-hidden="true">Statistiques ›</span>
    </button>
    ${
      recent.length
        ? `<div class="hero-recent"><h2>Ajoutées récemment</h2><div class="hero-rail">${recent
            .map(
              (c) =>
                `<button type="button" class="hero-card" data-hero-card="${esc(c.id)}" aria-label="${esc(c.name)}">${art(c)}</button>`,
            )
            .join("")}</div></div>`
        : ""
    }
    ${homeDuoTiles(best)}`;
  $("#hero-stats").onclick = () => go("Statistiques");
  const doublesTile = section.querySelector("[data-duo='doubles']");
  if (doublesTile) doublesTile.onclick = () => go("Doubles");
  section
    .querySelectorAll("[data-hero-card]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          cardDetail(b.dataset.heroCard, recent, "Collection")),
    );
  const bestButton = section.querySelector("[data-duo='best']");
  if (bestButton) bestButton.onclick = () => openSet(bestButton.dataset.set);
  loadMarketPrices(collectionPriceIds()).then((ok) => {
    const el = $("#hero-value");
    if (el)
      el.textContent = ok ? euros.format(collectionValuation().value) : "—";
  });
  // Petite courbe des 30 derniers jours, dès qu'il y a deux points.
  loadValueHistory()
    .then((data) => {
      const trend = $("#hero-trend");
      const points = pointsInPeriod(data.points, "30", data.today);
      if (!trend || points.length < 2) return;
      const change = historyChange(points);
      trend.innerHTML = `${historySparkline(points)}<span class="${change.up ? "up" : "down"}">${changeText(change)} <small>sur ${Math.round((dayDate(points.at(-1).day) - dayDate(points[0].day)) / 86400000)} j</small></span>`;
    })
    .catch(() => {});
}
