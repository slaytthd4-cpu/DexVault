/**
 * Suggestions de la page Souhaits, calculées à partir de la collection :
 * - « Pour compléter … » : cartes manquantes des extensions les plus avancées,
 *   de la moins chère à la plus chère ;
 * - « Les plus belles qu'il te manque » : illustrations rares et spéciales,
 *   cartes dorées et chromatiques des extensions commencées ;
 * - « Autour de tes souhaits » : autres cartes des mêmes Pokémon.
 * Jamais une carte déjà possédée ou déjà souhaitée.
 */
const SUGGEST_LIMIT = 18;

function wishSuggestions() {
  const owned = new Set(state.cards.map((r) => r.cardId));
  const wished = new Set(
    state.wishes.flatMap((l) => (l.entries || []).map((e) => e.cardId)),
  );
  const fresh = (card) => card && !owned.has(card.id) && !wished.has(card.id);
  // Prix pour trier ; une carte sans cote passe toujours en dernier.
  const cheapest = (a, b) =>
    (cardTrend(a.id) ?? Infinity) - (cardTrend(b.id) ?? Infinity);
  const dearest = (a, b) => (cardTrend(b.id) ?? -1) - (cardTrend(a.id) ?? -1);
  const rails = [];

  // Extensions les plus avancées (commencées, pas encore complètes).
  const counts = countsBySet();
  const started = [...counts]
    .map(([id, have]) => ({ set: bySet.get(id), have }))
    .filter((x) => x.set?.available && x.have < x.set.available)
    .sort((a, b) => b.have / b.set.available - a.have / a.set.available);
  for (const { set, have } of started.slice(0, 2)) {
    const missing = (cardsBySeries.get(set.id) || []).filter(fresh);
    if (!missing.length) continue;
    rails.push({
      title: `Pour compléter ${set.name}`,
      note: `${have} / ${set.available} · les moins chères d’abord`,
      cards: missing.sort(cheapest).slice(0, SUGGEST_LIMIT),
    });
  }

  // Les plus belles : raretés à effet (illustrations, dorées, chromatiques).
  const rarities = cardRarities();
  const beautiful = started
    .flatMap(({ set }) => cardsBySeries.get(set.id) || [])
    .filter(
      (c) =>
        fresh(c) &&
        ["art", "gold", "shiny"].includes(rarityHolo(rarities.get(c.id) || "")),
    )
    .sort(dearest);
  if (beautiful.length)
    rails.push({
      title: "Les plus belles qu’il te manque",
      note: "Illustrations rares, dorées et chromatiques de tes extensions",
      cards: beautiful.slice(0, SUGGEST_LIMIT),
    });

  // Autour des souhaits : même Pokémon (nom sans « -ex », « V »…).
  const base = (name) =>
    name
      .replace(/[‐-―-]?\s*(ex|EX|GX|V|VMAX|VSTAR|LV\.X|☆|δ)$/u, "")
      .trim()
      .toLocaleLowerCase("fr");
  const names = new Set(
    [...wished]
      .map((id) => byCard.get(id))
      .filter(Boolean)
      .map((c) => base(c.name)),
  );
  if (names.size) {
    const around = catalog.cards
      .filter((c) => fresh(c) && names.has(base(c.name)))
      .sort(dearest);
    if (around.length)
      rails.push({
        title: "Autour de tes souhaits",
        note: "D’autres cartes des mêmes Pokémon",
        cards: around.slice(0, SUGGEST_LIMIT),
      });
  }
  return rails;
}

function drawWishSuggestions(host) {
  const section = document.createElement("section");
  section.className = "wish-suggest";
  section.setAttribute("aria-label", "Suggestions");
  host.append(section);
  const draw = () => {
    if (!section.isConnected) return;
    const rails = wishSuggestions();
    if (!rails.length) return section.remove();
    section.innerHTML = `<h2>Suggestions pour toi</h2>${rails
      .map(
        (rail, i) => `<div class="suggest-rail-block">
        <h3>${esc(rail.title)}</h3><p class="note">${esc(rail.note)}</p>
        <div class="suggest-rail">${rail.cards
          .map((c) => {
            const value = cardTrend(c.id);
            return `<div class="suggest-card">
              <button type="button" class="suggest-art" data-suggest="${esc(c.id)}" data-rail="${i}" aria-label="${esc(c.name)}, ${esc(c.setName)}">${art(c)}</button>
              <div class="wl-foot"><span class="wl-price">${value ? euros.format(value) : ""}</span><button type="button" class="suggest-wish" data-suggest-wish="${esc(c.id)}" aria-label="Ajouter ${esc(c.name)} aux souhaits"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg></button></div>
            </div>`;
          })
          .join("")}</div></div>`,
      )
      .join("")}`;
    section
      .querySelectorAll("[data-suggest]")
      .forEach(
        (b) =>
          (b.onclick = () =>
            cardDetail(
              b.dataset.suggest,
              rails[b.dataset.rail].cards,
              "Souhaits",
            )),
      );
    section.querySelectorAll("[data-suggest-wish]").forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          if (await putWish(byCard.get(b.dataset.suggestWish))) {
            b.closest(".suggest-card").classList.add("taken");
            setTimeout(() => page === "Souhaits" && renderWishLists(), 650);
          } else b.disabled = false;
        }),
    );
  };
  // Les prix (une seule demande pour tout le catalogue) servent à trier.
  draw();
  loadAllTrends().then(draw);
}
