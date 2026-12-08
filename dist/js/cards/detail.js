async function cardDetail(
  id,
  sequence,
  initialTab = "Collection",
  onBack = null,
  placeFor = null, // { html, bind() } ou (carte) => { … } : options selon l'endroit
) {
  const c = byCard.get(id);
  if (!c) return;
  const place = typeof placeFor === "function" ? placeFor(c) : placeFor;
  sequence ||= galleryCards(c);
  const tab = initialTab;
  const bulk = isBulkSelection();
  // Fiche en tuiles de verre : la carte, ses infos (rareté, illustrateur),
  // « Ma collection » (nombre, ＋, exemplaires avec −), « Mes souhaits »,
  // la cote Cardmarket avec les liens de vente, puis le partage.
  modal(
    `<div class="card-detail-heading">
      <h2 id="gallery-title" tabindex="-1">${esc(c.name)}</h2>
      <div class="detail-shortcuts">
        <button type="button" id="gallery-wish" aria-label="Souhaiter cette carte" title="Souhaiter cette carte"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg></button>
      </div>
      <p>${esc(c.setName)} <span class="card-number">${cardNumber(c)}</span></p>
      ${c.editionLabel ? `<p>${esc(c.editionLabel)}</p>` : ""}
    </div>
    ${galleryStage(c, sequence)}
    <div class="card-detail-controls fiche-carte">
      <div class="card-facts fc-facts" id="cardmeta" aria-live="polite">${detailFacts(c)}</div>
      ${place ? `<section class="detail-place${place.compact ? " compact" : ""}" aria-label="Où se trouve cette carte">${place.html}</section>` : ""}
      ${bulk ? '<button class="primary" id="pickbulk" type="button"></button>' : ""}
      <section class="fc-tile fc-collection" id="fc-collection" aria-label="Ma collection" aria-live="polite"></section>
      <section class="fc-tile fc-wishes" id="fc-wishes" aria-label="Mes souhaits"></section>
      <section class="fc-tile fc-price" aria-label="Cote Cardmarket">
        <div id="detail-price" aria-live="polite">${priceBlock(c)}</div>
        ${marketLinks(c)}
      </section>
      ${bulk || typeof openPostComposer !== "function" ? "" : '<button class="detail-share" id="share-commu" type="button">Partager dans l’Espace Commu</button>'}
      ${c.imageUnavailable ? '<p class="note">Le scan de cette version reste à vérifier.</p>' : ""}
      <p class="note fc-rights">Les illustrations appartiennent à leurs ayants droit.</p>
    </div>`,
    onBack,
  );
  $("#gallery-title").focus({ preventScroll: true });
  place?.bind?.();
  // Partager la carte : la fenêtre Publier de l'Espace Commu, déjà remplie.
  if ($("#share-commu"))
    $("#share-commu").onclick = () =>
      openPostComposer(() => {}, {
        body: `${owned(id) ? "Nouvelle carte dans ma collection" : "Je cherche cette carte"} : ${c.name} (${c.setName} · ${cardNumber(c)}) !`,
        cards: [id],
      });
  activeCard = id;
  const meta = $("#cardmeta");
  function navigate(next) {
    cardDetail(
      next.id,
      sequence,
      tab,
      onBack,
      typeof placeFor === "function" ? placeFor : null,
    );
  }
  if ($("#pickbulk")) {
    const pick = $("#pickbulk");
    pick.textContent = selectedCards.has(id)
      ? "Retirer de la sélection"
      : "Sélectionner cette carte";
    pick.onclick = () => {
      bulkToggle(id);
      closeModal();
    };
  }
  // La liste où ajoute le ♡ : celle qu'on regarde, sinon « À trouver ».
  const wishTarget = () =>
    context?.key === "wishes"
      ? state.wishes.find((w) => w.id === context.id)
      : defaultWishList();
  const addWish = async () => {
    if (await putWish(c, context?.key === "wishes" ? context.id : null)) {
      if (activeCard === id) showWishes();
      if ($("#cardgrid")) drawCards();
    }
  };
  function showWishes() {
    const box = $("#fc-wishes");
    if (!box) return;
    $("#gallery-wish").setAttribute("aria-pressed", String(wished(id)));
    $("#gallery-wish").setAttribute(
      "aria-label",
      wished(id)
        ? "Voir mes souhaits pour cette carte"
        : "Souhaiter cette carte",
    );
    const lists = state.wishes.filter((w) =>
      w.entries?.some((entry) => entry.cardId === id),
    );
    const target = wishTarget();
    const targetName = target?.name || "À trouver";
    const canAdd = !target || !lists.includes(target);
    box.innerHTML = `<div class="fc-head"><span class="fc-icon wish${lists.length ? " on" : ""}" aria-hidden="true"><svg class="nav-icon" viewBox="0 0 24 24"><use href="#nav-icon-heart"></use></svg></span><div class="fc-title"><h3>Mes souhaits</h3><p>${
      lists.length
        ? `Dans ${lists.length > 1 ? lists.length + " listes" : "1 liste"}`
        : "Pas dans tes souhaits"
    }</p></div>${
      canAdd
        ? `<button type="button" class="fc-add" id="wish" aria-label="Ajouter à « ${esc(targetName)} »"><span aria-hidden="true">♡</span> ${lists.length ? esc(targetName) : "Souhaiter"}</button>`
        : ""
    }</div>${
      lists.length
        ? `<div class="fc-chips">${lists
            .map(
              (w) =>
                `<span class="fc-chip">${esc(w.name)}<button type="button" data-remove-wish="${esc(w.id)}" aria-label="Retirer de ${esc(w.name)}">×</button></span>`,
            )
            .join("")}</div>`
        : ""
    }`;
    if ($("#wish")) $("#wish").onclick = addWish;
    box.querySelectorAll("[data-remove-wish]").forEach(
      (button) =>
        (button.onclick = async () => {
          const list = state.wishes.find(
            (w) => w.id === button.dataset.removeWish,
          );
          const ok = await CollectionSync.change(() => {
            if (list)
              list.entries = list.entries.filter((e) => e.cardId !== id);
          });
          if (ok) toast(`Retirée de « ${list?.name || "la liste"} »`);
          if (ok && activeCard === id) {
            showWishes();
            if ($("#cardgrid")) drawCards();
          }
        }),
    );
  }
  showWishes();
  drawDetailCollection(c);
  bindGallery(c, sequence, navigate);
  $("#gallery-wish").onclick = () => {
    if (!wished(id)) return addWish();
    $("#fc-wishes").scrollIntoView({ behavior: "smooth", block: "center" });
  };
  if (tab === "Souhaits")
    requestAnimationFrame(() =>
      $("#fc-wishes")?.scrollIntoView({ block: "center" }),
    );
  let d = {};
  loadMarketPrices([id]).then(() => {
    if (activeCard === id && $("#detail-price")?.isConnected)
      $("#detail-price").innerHTML = priceBlock(c);
  });
  function bindIllustrator() {
    const artist = meta.querySelector("[data-open-illustrator]");
    if (artist)
      artist.onclick = () =>
        openIllustratorNamed(artist.dataset.openIllustrator);
  }
  try {
    d = await fetchCardDetails(c, 18000);
    if (activeCard !== id || !$("#modal").open || !meta.isConnected) return;
    meta.innerHTML = detailFacts(c, d);
    bindIllustrator();
  } catch {
    if (meta.isConnected && activeCard === id && !meta.hasChildNodes())
      meta.textContent = "Détails de la carte temporairement indisponibles.";
  }
}

// Tuile « Ma collection » de la fiche : nombre d'exemplaires, bouton ＋
// (fenêtre d'ajout) et un exemplaire par ligne (version, où il est, ×N, −).
function drawDetailCollection(c) {
  const box = $("#fc-collection");
  if (!box) return;
  const n = owned(c.id);
  const copies = state.cards.filter((x) => x.cardId === c.id);
  box.innerHTML = `<div class="fc-head"><span class="fc-icon own${n ? " on" : ""}" aria-hidden="true">${n ? "✓" : "＋"}</span><div class="fc-title"><h3>Ma collection</h3><p>${
    n ? `${n} exemplaire${n > 1 ? "s" : ""}` : "Pas encore possédée"
  }</p></div><button type="button" class="fc-add${n ? "" : " main"}" id="own" aria-haspopup="dialog"><span aria-hidden="true">＋</span> Ajouter</button></div>${
    copies.length
      ? `<ul class="fc-copies">${copies
          .map((x) => {
            const where =
              state.binders.find((b) => b.id === x.binder)?.name ||
              "Cartes à ranger";
            const version =
              x.variant && x.variant !== "non précisée"
                ? x.variant
                : "Version non précisée";
            return `<li class="fc-copy"><div class="fc-copy-text"><b>${esc(version)}</b><small>${esc(where)}</small>${copyFacts(x.details)}</div><span class="fc-qty">×${x.qty}</span><button class="fc-minus" type="button" data-minus="${esc(x.id)}" aria-label="Retirer un exemplaire (${esc(version)}, ${esc(where)})">−</button></li>`;
          })
          .join("")}</ul>`
      : ""
  }`;
  $("#own").onclick = () =>
    openCopyForm(c, () => {
      if ($("#modal").open && activeCard === c.id) drawDetailCollection(c);
    });
  box.querySelectorAll("[data-minus]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (await removeCopyFromDetail(c, b.dataset.minus))
          toast("Un exemplaire a été retiré de ta collection.");
      }),
  );
}

function detailFacts(card, details = {}) {
  const facts = [];
  const rarity = canonicalRarity(
    cardRarities().get(card.id) || details.rarity || "",
  );
  if (rarity && rarity !== "Sans Rareté")
    facts.push(
      `<span class="rarity-mark ${rarityTone(rarity)}"><b aria-hidden="true">${raritySymbol(rarity, card.setId)}</b>${esc(rarityLabel(rarity))}</span>`,
    );
  if (details.illustrator)
    facts.push(
      `<button type="button" class="illustrator-link" data-open-illustrator="${esc(details.illustrator)}" title="Voir toutes les cartes de cet illustrateur"><i role="img" aria-label="Illustration de">✒️</i>${esc(details.illustrator)}</button>`,
    );
  return facts.join("");
}

// Encadré des prix : uniquement le fichier officiel de Cardmarket.
function priceBlock(card) {
  const price = marketPrices.get(card.id);
  if (!marketPrices.has(card.id))
    return '<p class="detail-price-wait">Prix Cardmarket…</p>';
  if (!price)
    return '<p class="detail-price-wait">Pas de cote Cardmarket pour cette carte.</p>';
  const main = cardMarketValue(card.id);
  const rows = [
    ["Moyenne 7 jours", price.avg7],
    ["Moyenne 30 jours", price.avg30],
    ["Prix le plus bas", price.low],
    ["Reverse", price.trendHolo],
  ].filter(([, value]) => value);
  const trend =
    price.avg30 && price.avg7
      ? Math.round(((price.avg7 - price.avg30) / price.avg30) * 100)
      : null;
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(price.updated || "");
  return `<div class="detail-price-main"><small>Cote Cardmarket</small><strong>${main ? euros.format(main) : "—"}</strong>${
    trend !== null && Math.abs(trend) >= 1
      ? `<span class="price-change ${trend > 0 ? "up" : "down"}">${trend > 0 ? "▲ +" : "▼ −"}${Math.abs(trend)} % sur 7 j</span>`
      : ""
  }</div>${priceCurve(price)}${
    rows.length
      ? `<dl class="detail-price-grid">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${euros.format(value)}</dd></div>`).join("")}</dl>`
      : ""
  }${date ? `<p class="detail-price-date">Mis à jour le ${date[3]}/${date[2]}/${date[1]}</p>` : ""}`;
}

// Courbe des moyennes Cardmarket : il y a 30 jours, 7 jours, hier, aujourd'hui
// (tendance). Cardmarket ne donne pas d'historique jour par jour : ce sont les
// seuls points disponibles. Il en faut au moins deux.
function priceCurve(price) {
  const points = [
    ["il y a 30 j", price.avg30],
    ["il y a 7 j", price.avg7],
    ["hier", price.avg1],
    ["aujourd’hui", price.trend],
  ].filter(([, value]) => value);
  if (points.length < 2) return "";
  const w = 320,
    h = 120,
    top = 22,
    bottom = 26,
    values = points.map(([, value]) => value);
  const min = Math.min(...values),
    max = Math.max(...values),
    range = max - min || max || 1;
  const x = (i) => 18 + (i * (w - 36)) / (points.length - 1);
  const y = (value) =>
    top + (1 - (value - min) / range) * (h - top - bottom) * 0.9 + 4;
  const line = points
    .map(
      ([, value], i) =>
        `${i ? "L" : "M"}${x(i).toFixed(1)},${y(value).toFixed(1)}`,
    )
    .join("");
  const area = `${line}L${x(points.length - 1).toFixed(1)},${h - bottom}L${x(0).toFixed(1)},${h - bottom}Z`;
  const first = values[0],
    last = values[values.length - 1],
    change = Math.round(((last - first) / first) * 100);
  const period = { "il y a 30 j": "30 j", "il y a 7 j": "7 j", hier: "1 j" }[
    points[0][0]
  ];
  return `<div class="price-curve"><div class="price-curve-head"><b>Évolution du prix</b>${
    Math.abs(change) >= 1
      ? `<span class="price-change ${change > 0 ? "up" : "down"}">${change > 0 ? "▲ +" : "▼ −"}${Math.abs(change)} % sur ${period}</span>`
      : ""
  }</div><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(points.map(([label, value]) => `${label} : ${euros.format(value)}`).join(", "))}"><defs><linearGradient id="price-curve-line" x1="0" x2="1"><stop offset="0" stop-color="#4fb4ff"/><stop offset="1" stop-color="#3ff0a8"/></linearGradient><linearGradient id="price-curve-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3ff0a8" stop-opacity=".28"/><stop offset="1" stop-color="#3ff0a8" stop-opacity="0"/></linearGradient></defs><line class="price-curve-base" x1="0" x2="${w}" y1="${h - bottom}" y2="${h - bottom}"/><path class="price-curve-area" d="${area}"/><path class="price-curve-line" d="${line}"/>${points
    .map(
      ([label, value], i) =>
        `<circle class="price-curve-dot${i === points.length - 1 ? " now" : ""}" cx="${x(i).toFixed(1)}" cy="${y(value).toFixed(1)}" r="4.5"/><text class="price-curve-value" x="${x(i).toFixed(1)}" y="${(y(value) - 10).toFixed(1)}">${euros.format(value)}</text><text class="price-curve-label" x="${x(i).toFixed(1)}" y="${h - 8}">${label}</text>`,
    )
    .join("")}</svg></div>`;
}

// Liens de vente (nouvel onglet) : page exacte de la version sur Cardmarket,
// recherches Vinted et eBay avec le nom et le numéro de la carte.
// Adresses de vente d'une carte (fiche et page des doubles).
function marketUrls(card) {
  // TCGdex écrit certains tirets avec des caractères spéciaux (« Rayquaza‑ex ») :
  // les sites de vente cherchent mieux avec de simples espaces.
  const name = card.name
    .replace(/[\u2010-\u2015\u2212-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const number = card.official
    ? `${card.localId}/${card.official}`
    : card.localId;
  const query = encodeURIComponent(`${name} ${number} pokemon`);
  return {
    cardmarket: card.cm
      ? "https://www.cardmarket.com/fr/Pokemon/Products?idProduct=" + card.cm
      : "https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=" +
        encodeURIComponent(name),
    vinted: "https://www.vinted.fr/catalog?search_text=" + query,
    ebay: "https://www.ebay.fr/sch/i.html?_nkw=" + query,
  };
}
function marketLinks(card) {
  const { cardmarket, vinted, ebay } = marketUrls(card);
  const links = [
    [
      "cardmarket",
      cardmarket,
      card.cm ? "Voir sur Cardmarket" : "Chercher sur Cardmarket",
      '<span class="brand-name">Cardmarket</span>',
    ],
    [
      "vinted",
      vinted,
      "Chercher sur Vinted",
      '<span class="brand-name">Vinted</span>',
    ],
    [
      "ebay",
      ebay,
      "Chercher sur eBay",
      '<span class="brand-name" aria-hidden="true"><b class="e">e</b><b class="b">b</b><b class="a">a</b><b class="y">y</b></span>',
    ],
  ];
  return `<nav class="market-links" aria-label="Acheter ou vendre cette carte"><p class="market-links-title">Acheter ou vendre</p><div class="market-links-row">${links
    .map(
      ([key, url, label, brand]) =>
        `<a class="market-link ${key}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${label} (nouvel onglet)">${brand}<svg class="market-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg></a>`,
    )
    .join("")}</div></nav>`;
}
