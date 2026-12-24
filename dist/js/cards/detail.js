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
  // Fiche en tuiles de verre : en haut le nom, la série, le numéro, la rareté
  // et l'illustrateur ; sous la carte deux boutons (＋ collection, ❤️ souhaits), la cote Cardmarket avec les
  // liens de vente, le partage, puis « Mes exemplaires » tout en bas.
  modal(
    `<div class="card-detail-heading">
      <h2 id="gallery-title" tabindex="-1">${esc(c.name)}</h2>
      ${isJapanese(c) ? `<p class="fc-japanese">${flagJa} ${c.jp ? `<span lang="ja">${esc(c.jp)}</span>` : "Japonaise"}</p>` : ""}
      <div class="fc-sub"><span>${esc(c.setName)}</span><span class="card-number">${cardNumber(c)}</span><span class="fc-meta" id="cardmeta" aria-live="polite">${detailFacts(c)}</span></div>
      ${c.editionLabel ? `<p>${esc(c.editionLabel)}</p>` : ""}
    </div>
    ${galleryStage(c, sequence)}
    <div class="card-detail-controls fiche-carte">
      ${place ? `<section class="detail-place${place.compact ? " compact" : ""}" aria-label="Où se trouve cette carte">${place.html}</section>` : ""}
      ${bulk ? '<button class="primary" id="pickbulk" type="button"></button>' : ""}
      <div class="fc-actions" id="fc-actions" aria-live="polite"></div>
      ${frenchVersionTile(c)}
      <section class="fc-tile fc-price" aria-label="Cote Cardmarket">
        <div id="detail-price" aria-live="polite">${priceBlock(c)}</div>
        ${marketLinks(c)}
      </section>
      ${bulk || typeof openPostComposer !== "function" ? "" : '<button class="detail-share" id="share-commu" type="button">Partager dans l’Espace Commu</button>'}
      <section class="fc-tile fc-owned" id="fc-owned" aria-label="Mes exemplaires" hidden></section>
      ${c.imageUnavailable ? '<p class="note">Le scan de cette version reste à vérifier.</p>' : ""}
      <p class="note fc-rights">Les illustrations appartiennent à leurs ayants droit.</p>
    </div>`,
    onBack,
  );
  $("#gallery-title").focus({ preventScroll: true });
  place?.bind?.();
  // La même carte en français ; le retour ramène à la japonaise.
  if ($("#french-version"))
    $("#french-version").onclick = () =>
      cardDetail(c.fr, [byCard.get(c.fr)], tab, () =>
        cardDetail(id, sequence, tab, onBack, placeFor),
      );
  // Partager la carte : la fenêtre Publier de l'Espace Commu, déjà remplie.
  if ($("#share-commu"))
    $("#share-commu").onclick = () =>
      openPostComposer(() => {}, {
        body: `${owned(id) ? "Nouvelle carte dans ma collection" : "Je cherche cette carte"} : ${c.name} (${c.setName} · ${cardNumber(c)}${japaneseNote(c)}) !`,
        cards: [id],
        back: () =>
          cardDetail(
            id,
            sequence,
            tab,
            onBack,
            typeof placeFor === "function" ? placeFor : null,
          ),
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
  drawDetailCollection(c);
  bindGallery(c, sequence, navigate);
  let d = {};
  loadMarketPrices([id]).then(() => {
    if (activeCard === id && $("#detail-price")?.isConnected)
      $("#detail-price").innerHTML = priceBlock(c, detailCache.get(id));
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
    if ($("#detail-price")) $("#detail-price").innerHTML = priceBlock(c, d);
  } catch {
    if (meta.isConnected && activeCard === id && !meta.hasChildNodes())
      meta.textContent = "Détails de la carte temporairement indisponibles.";
  }
}

// Sous la carte : deux boutons seulement, ＋ (ajouter à ma collection, avec
// le nombre possédé) et ❤️ (souhaits). Tout en bas de la fiche : la liste
// « Mes exemplaires » (version, classeur, ×N, −), seulement si on en a.
// effect : "own" (exemplaire ajouté), "wish" (cœur allumé) ou "unwish".
function drawDetailCollection(c, effect = "") {
  const actions = $("#fc-actions");
  if (!actions) return;
  const n = owned(c.id);
  const isWished = wished(c.id);
  actions.innerHTML = `${
    n
      ? '<button type="button" class="fc-btn fc-unown" id="unown" aria-label="Retirer un exemplaire de ma collection"><span aria-hidden="true">−</span> Retirer</button>'
      : ""
  }<button type="button" class="fc-btn fc-own" id="own" aria-haspopup="dialog" aria-label="Ajouter à ma collection${n ? ` (${n} possédée${n > 1 ? "s" : ""})` : ""}"><span aria-hidden="true">＋</span> Ajouter${n ? `<b class="fc-count" aria-hidden="true">${n}</b>` : ""}</button><button type="button" class="fc-btn fc-heart" id="wish" aria-pressed="${isWished}" aria-label="${isWished ? "Retirer de mes souhaits" : "Ajouter à mes souhaits"}"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg>${
    effect === "wish"
      ? `<span class="fc-burst" aria-hidden="true">${"<i></i>".repeat(8)}</span>`
      : ""
  }</button>`;
  if (effect === "own") $("#own").classList.add("added");
  if (effect === "unown") $("#own").classList.add("removed");
  // − Retirer (seulement si on a la carte) : retire un exemplaire, de
  // préférence un pas encore rangé, comme le − des tuiles.
  if ($("#unown"))
    $("#unown").onclick = async () => {
      const copies = state.cards.filter((x) => x.cardId === c.id);
      const record =
        copies.findLast((x) => !x.binder) || copies[copies.length - 1];
      if (!record) return;
      $("#unown").classList.add("press");
      if (await removeCopyFromDetail(c, record.id)) {
        toast("Un exemplaire a été retiré de ta collection.");
        if (activeCard === c.id && owned(c.id))
          drawDetailCollection(c, "unown");
      } else $("#unown")?.classList.remove("press");
    };
  if (effect === "wish" || effect === "unwish")
    $("#wish").classList.add(effect === "wish" ? "pop" : "unpop");
  $("#own").onclick = () => {
    const before = owned(c.id);
    openCopyForm(c, () => {
      if ($("#modal").open && activeCard === c.id)
        drawDetailCollection(c, owned(c.id) > before ? "own" : "");
    });
  };
  // ❤️ comme sur les tuiles : un appui ajoute (dans la liste ouverte, sinon
  // la fenêtre demande laquelle), un nouvel appui retire la carte de toutes
  // les listes de souhaits.
  $("#wish").onclick = async () => {
    $("#wish").classList.add("press");
    const ok = wished(c.id)
      ? await CollectionSync.change(() => {
          for (const list of state.wishes)
            list.entries = (list.entries || []).filter(
              (e) => e.cardId !== c.id,
            );
        })
      : await putWish(c, context?.key === "wishes" ? context.id : null);
    $("#wish")?.classList.remove("press");
    if (!ok) return;
    if (!wished(c.id)) toast(`${c.name} retirée des souhaits`);
    if ($("#modal").open && activeCard === c.id)
      drawDetailCollection(c, wished(c.id) ? "wish" : "unwish");
    if ($("#cardgrid")) drawCards();
  };
  const box = $("#fc-owned");
  const copies = state.cards.filter((x) => x.cardId === c.id);
  box.hidden = !copies.length;
  box.innerHTML = copies.length
    ? `<h3 class="fc-owned-title">Mes exemplaires <span>${n}</span></h3><ul class="fc-copies">${copies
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
    : "";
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
// details : fiche TCGdex, pour ne pas montrer un prix Reverse à une carte qui
// n'existe pas en Reverse (Cardmarket en donne quand même un).
function priceBlock(card, details = card.localDetails) {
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
    [
      "Reverse",
      price.trendHolo && details?.variants?.reverse !== false
        ? cardMarketValue(card.id, true)
        : null,
    ],
  ].filter(([, value]) => value);
  const trend =
    price.avg30 && price.avg7
      ? Math.round(((price.avg7 - price.avg30) / price.avg30) * 100)
      : null;
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(price.updated || "");
  return `<div class="detail-price-main"><small>${isJapanese(card) ? `${flagJa} Cote Cardmarket japonaise` : "Cote Cardmarket"}</small><strong>${main ? euros.format(main) : "—"}</strong>${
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
    // Une tendance absurde ne fait pas plonger la courbe.
    ["aujourd’hui", trendIsSound(price.trend, price.avg30) && price.trend],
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
        `<circle class="price-curve-dot${i === points.length - 1 ? " now" : ""}" cx="${x(i).toFixed(1)}" cy="${y(value).toFixed(1)}" r="4.5"/>${
          // Valeurs écrites au premier et au dernier point seulement : au
          // milieu, elles se cognaient à la courbe (les moyennes sont dessous).
          i === 0 || i === points.length - 1
            ? `<text class="price-curve-value${i ? " end" : " start"}" x="${x(i).toFixed(1)}" y="${(y(value) - 10).toFixed(1)}">${euros.format(value)}</text>`
            : ""
        }<text class="price-curve-label${i === 0 ? " start" : i === points.length - 1 ? " end" : ""}" x="${x(i).toFixed(1)}" y="${h - 8}">${label}</text>`,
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
  const query = encodeURIComponent(
    `${name} ${number} pokemon${isJapanese(card) ? " japonais" : ""}`,
  );
  return {
    cardmarket: card.cm
      ? "https://www.cardmarket.com/fr/Pokemon/Products?idProduct=" + card.cm
      : "https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=" +
        encodeURIComponent(name),
    vinted: "https://www.vinted.fr/catalog?search_text=" + query,
    ebay: "https://www.ebay.fr/sch/i.html?_nkw=" + query,
  };
}
function marketLinks(card, urls = marketUrls(card), what = "cette carte") {
  const { cardmarket, vinted, ebay } = urls;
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
  return `<nav class="market-links" aria-label="Acheter ou vendre ${what}"><p class="market-links-title">Acheter ou vendre</p><div class="market-links-row">${links
    .map(
      ([key, url, label, brand]) =>
        `<a class="market-link ${key}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${label} (nouvel onglet)">${brand}<svg class="market-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg></a>`,
    )
    .join("")}</div></nav>`;
}
