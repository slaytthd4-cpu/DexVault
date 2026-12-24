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

  // Autour des souhaits : même Pokémon (nom sans « -ex », « V »…), dans la
  // langue des cartes souhaitées.
  const base = (card) =>
    cardLang(card) +
    card.name
      .replace(/[‐-―-]?\s*(ex|EX|GX|V|VMAX|VSTAR|LV\.X|☆|δ)$/u, "")
      .trim()
      .toLocaleLowerCase("fr");
  const names = new Set(
    [...wished]
      .map((id) => byCard.get(id))
      .filter(Boolean)
      .map(base),
  );
  if (names.size) {
    const around = catalog.cards
      .filter((c) => fresh(c) && names.has(base(c)))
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
              <div class="wl-foot">${japaneseFlag(c)}<span class="wl-price">${value ? euros.format(value) : ""}</span><button type="button" class="suggest-wish" data-suggest-wish="${esc(c.id)}" aria-label="Ajouter ${esc(c.name)} aux souhaits"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg></button></div>
            </div>`;
          })
          .join("")}</div></div>`,
      )
      .join("")}`;
    section.querySelectorAll(".suggest-rail").forEach(autoScrollRail);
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

/**
 * Défilement automatique d'une rangée de suggestions : lent, continu et en
 * boucle (les cartes sont recopiées une fois à la suite). Il s'arrête dès que
 * le joueur touche, glisse, survole à la souris ou parcourt au clavier, et
 * repart tout seul quelques secondes après. Rien ne bouge si le téléphone
 * demande moins d'animations, ni quand la rangée n'est pas à l'écran.
 */
const SUGGEST_SPEED = 26; // pixels par seconde
const SUGGEST_RESUME = 2500; // millisecondes de calme avant de repartir

function autoScrollRail(rail) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cards = [...rail.children];
  if (cards.length < 2 || rail.scrollWidth <= rail.clientWidth + 4) return;
  // Copie des cartes pour boucler sans à-coup ; cachée aux lecteurs d'écran.
  for (const card of cards) {
    const copy = card.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    copy.querySelectorAll("button").forEach((b) => (b.tabIndex = -1));
    rail.append(copy);
  }
  rail.classList.add("auto-defile");
  const loop = () =>
    rail.children[cards.length].offsetLeft - cards[0].offsetLeft;
  let pos = rail.scrollLeft;
  let held = false; // doigt, souris ou clavier dessus
  let visible = false;
  let calmUntil = 0;
  let last = 0;
  let frame = 0;

  const wrap = () => {
    const width = loop();
    if (width > 0 && rail.scrollLeft >= width) rail.scrollLeft -= width;
  };
  const tick = (now) => {
    frame = 0;
    if (!rail.isConnected) return io.disconnect();
    if (!visible) return;
    if (held || now < calmUntil) {
      last = 0;
      frame = requestAnimationFrame(tick);
      return;
    }
    if (!last) pos = rail.scrollLeft;
    const step = last ? Math.min(now - last, 100) : 0;
    last = now;
    pos += (SUGGEST_SPEED * step) / 1000;
    const width = loop();
    if (width > 0 && pos >= width) pos -= width;
    rail.scrollLeft = pos;
    frame = requestAnimationFrame(tick);
  };
  const start = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const hold = () => {
    held = true;
  };
  const release = () => {
    held = false;
    calmUntil = performance.now() + SUGGEST_RESUME;
  };

  rail.addEventListener("touchstart", hold, { passive: true });
  rail.addEventListener("touchend", release, { passive: true });
  rail.addEventListener("touchcancel", release, { passive: true });
  rail.addEventListener("pointerdown", hold);
  rail.addEventListener("pointerup", release);
  rail.addEventListener("pointercancel", release);
  rail.addEventListener(
    "pointerenter",
    (e) => e.pointerType === "mouse" && hold(),
  );
  rail.addEventListener(
    "pointerleave",
    (e) => e.pointerType === "mouse" && release(),
  );
  rail.addEventListener("focusin", hold);
  rail.addEventListener("focusout", release);
  rail.addEventListener("wheel", release, { passive: true });
  // Pendant l'élan du doigt, on attend la fin avant de repartir.
  rail.addEventListener(
    "scroll",
    () => {
      if (last) return; // c'est nous qui faisons défiler
      wrap();
      if (!held) calmUntil = performance.now() + SUGGEST_RESUME;
    },
    { passive: true },
  );
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
    if (visible) start();
  });
  io.observe(rail);
}
