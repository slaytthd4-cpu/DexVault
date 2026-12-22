function galleryCards(card, button) {
  if (
    button?.closest("#cardgrid") &&
    displayedCards.some((c) => c.id === card.id)
  )
    return displayedCards;
  const container = button?.closest(".bindergrid");
  if (container)
    return [...container.querySelectorAll("[data-card]")]
      .map((b) => byCard.get(b.dataset.card))
      .filter(Boolean);
  if (page === "Classeur") {
    const ids = new Set(currentBinder()?.slots.map((slot) => slot?.cardId));
    if (ids.has(card.id))
      return [...ids].map((id) => byCard.get(id)).filter(Boolean);
  }
  return catalog.cards.filter(
    (c) => catalogSetId(c.setId) === catalogSetId(card.setId),
  );
}
function galleryStage(card, sequence) {
  const index = sequence.findIndex((c) => c.id === card.id);
  const neighbor = (step, label) => {
    const next = sequence[index + step];
    if (!next) return "";
    return `<button type="button" class="gallery-step ${step < 0 ? "previous" : "next"}" data-step="${step}" aria-label="${label} · ${esc(next.name)}">
      <span class="neighbor-art" aria-hidden="true">${art(next)}</span><span class="step-arrow" aria-hidden="true">${step < 0 ? "‹" : "›"}</span></button>`;
  };
  return `<div class="card-stage">
    <div class="gallery-track">${neighbor(-1, "Carte précédente")}
    <div class="gallery-current holo-card holo-intro${holoClass(card)}" title="Appuie pour voir la carte en grand">${art(card, true).replace(/<\/div>$/, '<span class="holo-shine" aria-hidden="true"></span></div>')}</div>${neighbor(1, "Carte suivante")}</div>
    <p class="gallery-index">${index + 1} <span>/ ${sequence.length}</span></p></div>`;
}
// Changer de carte : la voisine vient au centre en grandissant, la carte
// quittée part derrière, à la place d'en face. La fiche est redessinée tout de
// suite (navigate) ; on part ensuite des anciennes positions, donc rien
// n'attend et on peut enchaîner vite. Le trajet est court : on le garde, plus
// bref, quand les animations sont réduites sur l'appareil.
function slideGallery(step, navigate) {
  const side = (way) =>
    $(`.card-stage ${way < 0 ? ".previous" : ".next"} .neighbor-art`);
  // Place et aspect (assombrie, transparente) d'une voisine.
  const look = (el) => {
    const { opacity, filter } = getComputedStyle(el);
    return {
      box: el.getBoundingClientRect(),
      opacity,
      filter: filter === "none" ? "brightness(1)" : filter,
    };
  };
  // Déplacement et taille pour aller de la place a à la place b.
  const move = (a, b) =>
    `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(${b.width / a.width})`;
  const old = $(".card-stage .gallery-current");
  const from = old.getBoundingClientRect();
  const incoming = side(step);
  const start = incoming && look(incoming);
  const small = incoming?.querySelector("img");
  navigate();
  const track = $(".card-stage .gallery-track");
  const current = track?.querySelector(".gallery-current");
  if (!current?.animate || !start) return;

  // La petite image de la voisine, déjà affichée, couvre la grande le temps
  // que celle-ci soit prête.
  const large = current.querySelector(".cardart > img");
  if (large && small?.naturalWidth) {
    small.className = "gallery-wait";
    small.alt = "";
    large.before(small);
    const clear = () => small.remove();
    large.decode().then(clear, clear);
  }

  const timing = {
    duration: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 320
      : 460,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  };
  const plain = { transform: "none", opacity: 1, filter: "brightness(1)" };
  const { box: startBox, ...startLook } = start;
  current.animate(
    [
      {
        ...startLook,
        transform: move(current.getBoundingClientRect(), startBox),
      },
      plain,
    ],
    timing,
  );

  const ghost = old.cloneNode(true);
  const area = track.getBoundingClientRect();
  ghost.classList.remove("holo-intro", "tilting");
  ghost.classList.add("gallery-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.left = from.left - area.left + "px";
  ghost.style.top = from.top - area.top + "px";
  ghost.style.width = from.width + "px";
  track.prepend(ghost);
  const away = side(-step);
  const { box: endBox, ...endLook } = away ? look(away) : { opacity: 0 };
  ghost.animate(
    [
      plain,
      { ...endLook, transform: endBox ? move(from, endBox) : "scale(0.84)" },
    ],
    { ...timing, fill: "forwards" },
  ).onfinish = () => ghost.remove();
  away?.animate([{ opacity: 0 }, { opacity: 0 }], timing.duration);
  side(step)?.animate([{ opacity: 0 }, {}], {
    duration: 300,
    delay: 160,
    fill: "backwards",
  });
  $("#modalbody > .card-detail-heading").animate([{ opacity: 0.2 }, {}], 260);
  $("#modalbody > .card-detail-controls").animate(
    [{ transform: `translateX(${step * 16}px)` }, {}],
    timing,
  );
}
function bindGallery(card, sequence, navigate) {
  const stage = $(".card-stage");
  const image = stage.querySelector(".gallery-current img");
  const colorFromScan = () => {
    if (image.naturalWidth)
      stage.style.setProperty(
        "--scan",
        "url(" + JSON.stringify(image.currentSrc || image.src) + ")",
      );
  };
  if (image) {
    image.addEventListener("load", colorFromScan);
    colorFromScan();
  }
  const index = sequence.findIndex((c) => c.id === card.id);
  const advance = (step) => {
    const next = sequence[index + step];
    if (!next || activeCard !== card.id || CollectionSync.busy) return;
    slideGallery(step, () => navigate(next));
  };
  stage
    .querySelectorAll("[data-step]")
    .forEach((b) => (b.onclick = () => advance(Number(b.dataset.step))));
  $("#modal").onkeydown = (event) => {
    if (
      activeCard !== card.id ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.target.closest("input,textarea,select,form")
    )
      return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      advance(event.key === "ArrowRight" ? 1 : -1);
    }
  };
  const surface = stage.querySelector(".gallery-current");
  bindHoloTilt(surface);
  let start;
  surface.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    start = [event.clientX, event.clientY];
    surface.setPointerCapture(event.pointerId);
  };
  surface.onpointercancel = () => {
    start = null;
  };
  surface.onpointerup = (event) => {
    if (!start) return;
    const dx = event.clientX - start[0],
      dy = event.clientY - start[1];
    start = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.4 * Math.abs(dy))
      advance(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) openCardZoom(card);
  };
  surface.ondragstart = (event) => event.preventDefault();
}
// Le catalogue complet reste local. Seules les vignettes visibles demandent leur cote,
// regroupées en une seule requête vers le serveur (cotes officielles Cardmarket).
let priceObserver;
function observeTilePrices() {
  priceObserver?.disconnect();
  if (!("IntersectionObserver" in window)) return;
  priceObserver = new IntersectionObserver((entries) => {
    const ids = [];
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      const id = target.querySelector("[data-tile-price]")?.dataset.tilePrice;
      if (id && !marketPrices.has(id)) ids.push(id);
      priceObserver.unobserve(target);
    }
    if (ids.length) requestMarketPrices(ids, showTilePrices);
  });
  document
    .querySelectorAll("[data-tile-price]")
    .forEach((node) => priceObserver.observe(node.closest(".cardtile")));
}
function showTilePrices(ids) {
  for (const id of ids) {
    const price = cardMarketValue(id);
    const badge = document.querySelector(
      '[data-tile-price="' + CSS.escape(id) + '"]',
    );
    if (price && badge) {
      badge.textContent = euros.format(price);
      badge.hidden = false;
      badge.closest(".tile-price")?.removeAttribute("hidden");
    }
  }
}

// Effet « carte holographique » : la carte penche en 3D sous le doigt et un reflet
// suit le doigt. Le reflet dépend de la rareté : simple pour les cartes
// courantes, arc-en-ciel, paillettes (chromatiques), irisé (illustrations) ou doré.
function holoClass(card) {
  const tier = rarityHolo(cardRarities().get(card.id) || "");
  return tier ? " holo-" + tier : "";
}
function bindHoloTilt(surface, strength = 1) {
  if (!surface || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  const move = (event) => {
    const box = surface.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    surface.classList.remove("holo-intro");
    surface.classList.add("tilting");
    surface.style.setProperty(
      "--rx",
      ((0.5 - y) * 18 * strength).toFixed(2) + "deg",
    );
    surface.style.setProperty(
      "--ry",
      ((x - 0.5) * 22 * strength).toFixed(2) + "deg",
    );
    surface.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
    surface.style.setProperty("--my", (y * 100).toFixed(1) + "%");
  };
  const reset = () => {
    surface.classList.remove("tilting");
    surface.style.setProperty("--rx", "0deg");
    surface.style.setProperty("--ry", "0deg");
  };
  surface.addEventListener("pointermove", move);
  surface.addEventListener("pointerdown", move);
  for (const name of ["pointerleave", "pointercancel", "pointerup"])
    surface.addEventListener(name, reset);
}

// Carte en grand, plein écran : elle flotte doucement, penche en 3D sous le
// doigt avec le reflet de sa rareté. Un appui à côté, ✕ ou Échap ferme.
function openCardZoom(card) {
  let zoom = document.getElementById("card-zoom");
  if (!zoom) {
    zoom = document.createElement("dialog");
    zoom.id = "card-zoom";
    zoom.setAttribute("aria-label", "Carte en grand");
    zoom.addEventListener("click", (event) => {
      if (!event.target.closest(".zoom-card")) zoom.close();
    });
    zoom.addEventListener("close", () => (zoom.innerHTML = ""));
    document.body.append(zoom);
  }
  zoom.innerHTML = `<button type="button" class="zoom-close" aria-label="Fermer">×</button>
    <div class="zoom-card holo-card${holoClass(card)}">${art(card, true).replace(/<\/div>$/, '<span class="holo-shine" aria-hidden="true"></span></div>')}</div>`;
  zoom.showModal();
  const surface = zoom.querySelector(".zoom-card");
  surface.ondragstart = (event) => event.preventDefault();
  bindHoloTilt(surface, 1.5);
  // Décor : l'illustration de la carte en très grand et floutée derrière
  // elle, une fois l'image chargée (même adresse, donc déjà en cache). Sans
  // image, le fond bleu nuit habituel reste.
  const image = surface.querySelector("img");
  const showDecor = () => {
    if (!zoom.open || !image.isConnected || !image.naturalWidth) return;
    const decor = document.createElement("img");
    decor.className = "zoom-decor";
    decor.alt = "";
    decor.setAttribute("aria-hidden", "true");
    decor.referrerPolicy = "no-referrer";
    decor.decoding = "async";
    decor.src = image.currentSrc || image.src;
    zoom.prepend(decor);
  };
  if (image?.complete) showDecor();
  else image?.addEventListener("load", showDecor, { once: true });
}

// Comme une appli : pas de menu au clic droit ni à l'appui long, sauf dans
// les champs de saisie (copier / coller y reste possible).
document.addEventListener("contextmenu", (event) => {
  if (!event.target.closest?.("input, textarea, [contenteditable='true']"))
    event.preventDefault();
});
