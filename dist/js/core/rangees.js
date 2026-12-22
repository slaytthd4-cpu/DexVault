/**
 * Rangées qui défilent sur le côté, à la souris : au survol d'une rangée plus
 * large que sa place (classeurs, cartes à ranger, suggestions, pastilles…),
 * deux flèches de verre ‹ › se posent sur ses bords ; un clic avance presque
 * d'une largeur. Au doigt, rien ne change. Un seul couple de flèches sert pour
 * tout le site : aucun écran n'a de code à ajouter (docs/ARCHITECTURE.md).
 */
const Rangees = {
  rail: null,
  buttons: null,
  frame: 0,

  // La rangée qui défile sur le côté sous la souris, s'il y en a une.
  find(target) {
    for (
      let el = target instanceof Element ? target : null;
      el && el !== document.body;
      el = el.parentElement
    ) {
      if (el.scrollWidth - el.clientWidth < 8 || el.clientHeight < 28) continue;
      const mode = getComputedStyle(el).overflowX;
      if ((mode === "auto" || mode === "scroll") && !el.matches("textarea"))
        return el;
    }
    return null;
  },

  create() {
    this.buttons = [-1, 1].map((way) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "rangee-fleche";
      button.tabIndex = -1;
      // Le clavier et les lecteurs d'écran parcourent déjà la rangée.
      button.setAttribute("aria-hidden", "true");
      button.innerHTML = `<svg viewBox="0 0 24 24"><path d="${way < 0 ? "m15 5-7 7 7 7" : "m9 5 7 7-7 7"}" /></svg>`;
      // La fenêtre ou la liste dessous ne doit pas recevoir ce clic.
      for (const type of ["pointerdown", "mousedown", "pointerup"])
        button.addEventListener(type, (e) => e.stopPropagation());
      button.addEventListener("click", (e) => {
        e.stopPropagation();
        this.move(way);
      });
      return button;
    });
  },

  move(way) {
    const rail = this.rail;
    if (!rail?.isConnected) return this.hide();
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    rail.scrollBy({
      left: way * Math.max(80, rail.clientWidth * 0.8),
      behavior: calm ? "auto" : "smooth",
    });
  },

  show(rail) {
    if (!this.buttons) this.create();
    if (this.rail !== rail) {
      this.hide();
      this.rail = rail;
      this.onScroll = () => this.later();
      rail.addEventListener("scroll", this.onScroll, { passive: true });
      // Dans une fenêtre, les flèches doivent être dedans pour passer devant.
      const host = rail.closest("dialog[open]") || document.body;
      host.append(...this.buttons);
    }
    this.place();
  },

  hide() {
    if (!this.rail) return;
    this.rail.removeEventListener("scroll", this.onScroll);
    this.rail = null;
    for (const button of this.buttons) button.remove();
  },

  later() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.rail) this.place();
    });
  },

  place() {
    const rail = this.rail;
    if (!rail.isConnected) return this.hide();
    const box = rail.getBoundingClientRect();
    const left = Math.max(box.left, 0);
    const right = Math.min(box.right, window.innerWidth);
    const end = rail.scrollWidth - rail.clientWidth;
    const size = box.height < 60 ? 30 : 44;
    this.buttons.forEach((button, i) => {
      button.hidden = i ? rail.scrollLeft > end - 8 : rail.scrollLeft < 8;
      if (button.hidden) return;
      button.style.width = button.style.height = size + "px";
      button.style.left = button.style.top = "0px";
      // Une fenêtre en verre décale les éléments fixes : on mesure l'écart.
      const zero = button.getBoundingClientRect();
      const x = i ? right - size - 6 : left + 6;
      const y = box.top + (box.height - size) / 2;
      button.style.left = x - zero.left + "px";
      button.style.top = y - zero.top + "px";
    });
  },

  bind() {
    if (!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches)
      return;
    document.addEventListener("pointerover", (e) => {
      if (e.pointerType !== "mouse") return;
      if (e.target.closest?.(".rangee-fleche")) return;
      const rail = this.find(e.target);
      if (rail) this.show(rail);
      else this.hide();
    });
    document.addEventListener("pointerleave", () => this.hide());
    // Pendant un glisser de carte, les flèches gêneraient le dépôt.
    document.addEventListener("dragstart", () => this.hide());
    window.addEventListener("scroll", () => this.later(), { passive: true });
    window.addEventListener("resize", () => this.hide());
  },
};
Rangees.bind();
