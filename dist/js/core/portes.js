/**
 * Écran d'accueil à deux portes (maquette validée) : « Ma collection » et
 * « Espace Commu », en carrousel qu'on fait glisser (téléphone) ou côte à
 * côte (ordinateur). Chaque porte ouvre son espace, avec sa barre du bas
 * (Espace.current, appliqué par applyNavigationLayout dans core/navigation.js).
 * Montré à chaque ouverture de l'appli pour les comptes qui ont l'Espace Commu
 * (newNavigation) ; le logo DexVault en haut des pages y ramène.
 */
const Espace = {
  current: "collection",
  set(espace) {
    this.current = espace === "commu" ? "commu" : "collection";
  },
};

/**
 * Passage d'un espace à l'autre : un glissement doux, comme une appli iPhone
 * (choix d'Evan, 23/12/2026). Ma collection est à gauche, l'Espace Commu à
 * droite et les portes entre les deux : on entre dans un espace en venant de
 * son côté, et on en ressort par le même côté. Le navigateur photographie
 * l'écran avant et après `change` puis fait glisser les deux images
 * (css/portes.css) ; sans cette fonction, l'écran change tout de suite.
 */
const Passage = {
  busy: false,
  // `sens` : « entre » ou « sort » ; `espace` : l'espace où l'on va, ou celui
  // que l'on quitte pour revenir aux portes.
  run(sens, espace, change) {
    // Deuxième appui avant que l'écran ait changé : déjà en route.
    if (this.busy) return;
    if (typeof document.startViewTransition !== "function") return change();
    const root = document.documentElement;
    const name = `${sens}-${espace}`;
    this.busy = true;
    root.dataset.passage = name;
    const transition = document.startViewTransition(() => {
      this.busy = false;
      change();
    });
    // Animation sautée (appli en arrière-plan…) : l'écran a changé quand même.
    transition.ready.catch(() => {});
    transition.finished
      .catch(() => {})
      .then(() => {
        if (this.last === transition) delete root.dataset.passage;
      });
    this.last = transition;
  },
  // Ouvre une page de `espace` ; ne glisse que si on change d'espace.
  vers(espace, open) {
    const change = () => {
      Espace.set(espace);
      open();
    };
    if (espace === Espace.current) change();
    else this.run("entre", espace, change);
  },
};

const PORTES = [
  {
    espace: "collection",
    title: "Ma collection",
    text: "Retrouve tes classeurs, tes souhaits, le scanner et les cotes.",
    page: "Accueil",
    art: `<span class="porte-cartes" aria-hidden="true"><span></span><span></span><span></span></span>`,
  },
  {
    espace: "commu",
    title: "Espace Commu",
    text: "Retrouve l’actualité, tes abonnés et les autres dresseurs.",
    page: "Communauté",
    art: `<svg class="porte-bulles" viewBox="0 0 170 140" aria-hidden="true">
      <path d="M34 12h66a24 24 0 0 1 24 24v28a24 24 0 0 1-24 24H52l-22 18 4-18a24 24 0 0 1-24-24V36a24 24 0 0 1 24-24z" fill="#1463e6" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="44" cy="50" r="6" fill="#fff"/><circle cx="64" cy="50" r="6" fill="#fff"/><circle cx="84" cy="50" r="6" fill="#fff"/>
      <path d="M80 50h56a24 24 0 0 1 24 24v26a24 24 0 0 1-24 24l4 14-20-14H80a24 24 0 0 1-24-24V74a24 24 0 0 1 24-24z" fill="#d51821" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>
      <path d="M108 112s-17-10-21.5-20.5C83 83 88.5 75 96.5 75c4.5 0 8 2.5 11.5 6.8 3.5-4.3 7-6.8 11.5-6.8 8 0 13.5 8 10 16.5C125 102 108 112 108 112z" fill="#fff"/>
      <path d="M150 10l3 7.5 7.5 3-7.5 3-3 7.5-3-7.5-7.5-3 7.5-3z" fill="#ffd84d"/>
    </svg>`,
  },
];

const Portes = {
  index: 0,
  after: null,
  element: null,
  open(after = null) {
    if (after) this.after = after;
    this.close(false);
    const root = document.createElement("div");
    root.id = "portes";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Choisir un espace");
    root.tabIndex = -1;
    root.innerHTML = `
      <div class="portes-logo"><img src="assets/dexvault-titre.webp" alt="DexVault"></div>
      <div class="portes-scene">
        <div class="portes-rail" tabindex="-1">${PORTES.map(
          (p, i) => `
          <button type="button" class="porte" data-porte="${i}" aria-label="Entrer dans ${p.title}">
            <span class="porte-apercu">${p.art}</span>
            <span class="porte-textes"><strong>${p.title}</strong><span>${p.text}</span></span>
            <span class="porte-entrer">Entrer <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
          </button>`,
        ).join("")}</div>
        <button type="button" class="portes-fleche precedente" aria-label="Porte précédente"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
        <button type="button" class="portes-fleche suivante" aria-label="Porte suivante"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
      </div>
      <div class="portes-points">${PORTES.map(
        (p, i) =>
          `<button type="button" data-point="${i}" aria-label="Aller à ${p.title}"><span></span></button>`,
      ).join("")}</div>`;
    document.body.append(root);
    document.body.classList.add("portes-ouvertes");
    this.element = root;
    const rail = root.querySelector(".portes-rail");
    for (const door of root.querySelectorAll(".porte"))
      door.onclick = () => {
        const i = Number(door.dataset.porte);
        // Sur téléphone, toucher la porte d'à côté la ramène au centre.
        if (this.carousel() && i !== this.index) return this.show(i);
        this.enter(PORTES[i]);
      };
    for (const dot of root.querySelectorAll("[data-point]"))
      dot.onclick = () => this.show(Number(dot.dataset.point));
    root.querySelector(".precedente").onclick = () => this.show(this.index - 1);
    root.querySelector(".suivante").onclick = () => this.show(this.index + 1);
    rail.addEventListener("scroll", () => this.follow(), { passive: true });
    root.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") this.show(this.index + 1);
      if (event.key === "ArrowLeft") this.show(this.index - 1);
    });
    const start = PORTES.findIndex((p) => p.espace === Espace.current);
    this.show(Math.max(0, start), false);
    requestAnimationFrame(() => root.focus({ preventScroll: true }));
  },
  carousel() {
    return !window.matchMedia("(min-width: 900px)").matches;
  },
  show(i, smooth = true) {
    this.index = Math.max(0, Math.min(PORTES.length - 1, i));
    const rail = this.element?.querySelector(".portes-rail");
    const door = rail?.querySelectorAll(".porte")[this.index];
    if (door && this.carousel())
      rail.scrollTo({
        left: door.offsetLeft - (rail.clientWidth - door.offsetWidth) / 2,
        behavior: smooth ? "smooth" : "auto",
      });
    this.paint();
  },
  // Porte au centre après un glissement du doigt.
  follow() {
    const rail = this.element?.querySelector(".portes-rail");
    if (!rail) return;
    const middle = rail.scrollLeft + rail.clientWidth / 2;
    let best = 0;
    let distance = Infinity;
    rail.querySelectorAll(".porte").forEach((door, i) => {
      const d = Math.abs(door.offsetLeft + door.offsetWidth / 2 - middle);
      if (d < distance) [best, distance] = [i, d];
    });
    if (best !== this.index) {
      this.index = best;
      this.paint();
    }
  },
  paint() {
    const root = this.element;
    if (!root) return;
    root.querySelectorAll(".porte").forEach((door, i) => {
      door.classList.toggle("active", i === this.index);
    });
    root.querySelectorAll("[data-point]").forEach((dot, i) => {
      if (i === this.index) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
    root.querySelector(".precedente").hidden = this.index === 0;
    root.querySelector(".suivante").hidden = this.index === PORTES.length - 1;
  },
  enter(porte) {
    Passage.run("entre", porte.espace, () => {
      Espace.set(porte.espace);
      this.close();
      sectionTrail.length = 0;
      go(porte.page);
      const after = this.after;
      this.after = null;
      if (after) after();
    });
  },
  // Retour aux portes depuis un espace.
  back() {
    Passage.run("sort", Espace.current, () => {
      this.open();
      // Elles arrivent déjà en glissant : pas de fondu en plus.
      if (document.documentElement.dataset.passage)
        this.element.style.animation = "none";
    });
  },
  close(restoreFocus = true) {
    if (!this.element) return;
    this.element.remove();
    this.element = null;
    document.body.classList.remove("portes-ouvertes");
    if (restoreFocus) $("#title")?.focus?.({ preventScroll: true });
  },
};
document
  .getElementById("portes-button")
  ?.addEventListener("click", () => Portes.back());
