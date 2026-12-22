/**
 * Classeur ouvert sur ordinateur (double page) : la feuille se tourne autour
 * de la reliure quand on change de page, et les flèches ← → du clavier
 * marchent. Sur téléphone et tablette (une page), le changement est immédiat.
 *
 * Aller plus loin : la page de droite devient le recto d'une feuille, la
 * nouvelle page de gauche son verso. Revenir : le contraire. La feuille n'est
 * qu'une image posée au-dessus : les vraies pages sont déjà en place dessous.
 */
const BinderTurn = {
  layer: null,
  hidden: null,
  idle: 0,

  go(b, requestedPage) {
    const sheets = [...document.querySelectorAll(".binder-canvas.double > *")];
    const running = !!this.layer;
    this.end();
    const from = binderPage;
    if (sheets.length < 2) return showBinderPage(b, requestedPage);
    const before = sheets.map((sheet) => this.copy(sheet));
    const alone = () => sheets[1].classList.contains("binder-blank");
    const wasAlone = alone();
    showBinderPage(b, requestedPage);
    const way = Math.sign(binderPage - from);
    if (!way) return;
    // Les cartes de la nouvelle page s'affichent avec elle, pas après.
    for (const img of document.querySelectorAll(".binder-canvas img")) {
      img.loading = "eager";
      img.decoding = "sync";
    }
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = running ? 240 : calm ? 460 : 680;
    if (wasAlone || alone()) this.swing(sheets, way, duration / 2);
    else this.turn(sheets, before, way, duration);
  },

  copy(sheet) {
    const copy = sheet.cloneNode(true);
    for (const slot of copy.children) delete slot.dataset.slot;
    for (const img of copy.querySelectorAll("img")) img.decoding = "sync";
    return copy;
  },

  // Une page seule se place au milieu, sans reliure : elle pivote en arrivant.
  swing(sheets, way, duration) {
    for (const sheet of sheets)
      sheet.animate(
        [
          {
            opacity: 0,
            transform: `perspective(1800px) translateX(${way * 60}px) rotateY(${way * 28}deg)`,
          },
          { opacity: 1, transform: "perspective(1800px)" },
        ],
        { duration, easing: "cubic-bezier(.2,.7,.3,1)" },
      );
  },

  turn(sheets, before, way, duration) {
    const [left, right] = sheets;
    // La page d'où part la feuille, et celle où elle se pose.
    const start = way > 0 ? right : left;
    const landing = way > 0 ? left : right;
    const place = (el, sheet) =>
      Object.assign(el.style, {
        left: `${sheet.offsetLeft}px`,
        top: `${sheet.offsetTop}px`,
        width: `${sheet.offsetWidth}px`,
        height: `${sheet.offsetHeight}px`,
      });
    const layer = document.createElement("div");
    layer.className = "binder-tourne";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");

    // L'ancienne page reste là jusqu'à ce que la feuille la recouvre.
    const covered = document.createElement("div");
    covered.className = "binder-tourne-page";
    covered.append(before[way > 0 ? 0 : 1]);
    place(covered, landing);

    const leaf = document.createElement("div");
    leaf.className = "binder-feuille";
    const half = (right.offsetLeft - left.offsetLeft - left.offsetWidth) / 2;
    leaf.style.transformOrigin =
      way > 0 ? `${-half}px 50%` : `calc(100% + ${half}px) 50%`;
    place(leaf, start);
    const faces = [before[way > 0 ? 1 : 0], this.copy(landing)].map(
      (sheet, k) => {
        const face = document.createElement("div");
        face.className = `binder-tourne-page ${k ? "verso" : "recto"}`;
        const shade = document.createElement("i");
        shade.className = way > 0 === !k ? "depuis-gauche" : "depuis-droite";
        face.append(sheet, shade);
        leaf.append(face);
        return face;
      },
    );
    layer.append(covered, leaf);
    start.parentElement.append(layer);
    landing.style.visibility = "hidden";
    this.layer = layer;
    this.hidden = landing;

    const timing = { duration, easing: "cubic-bezier(.42,.05,.32,1)" };
    const both = { ...timing, fill: "both" };
    for (const face of faces)
      face
        .querySelector("i")
        .animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], both);
    covered.animate(
      [{ opacity: 1 }, { opacity: 1, offset: 0.86 }, { opacity: 0 }],
      both,
    );
    start.animate([{ filter: "brightness(.55)" }, { filter: "none" }], timing);
    leaf.animate(
      [
        { transform: "rotateY(0deg)" },
        { transform: `rotateY(${way * -180}deg)` },
      ],
      both,
    ).onfinish = () => this.layer === layer && this.end();
  },

  end() {
    this.layer?.remove();
    if (this.hidden) this.hidden.style.visibility = "";
    this.layer = this.hidden = null;
  },

  // Les cartes des pages d'à côté se chargent d'avance.
  preload(b) {
    clearTimeout(this.idle);
    const spread = binderSpread();
    if (spread < 2) return;
    this.idle = setTimeout(() => {
      const box = document.createElement("template");
      for (const start of [binderPage + spread, binderPage - spread]) {
        if (start < 0) continue;
        const from = start * b.pageSize;
        for (const slot of b.slots.slice(from, from + spread * b.pageSize)) {
          const card = slot && byCard.get(slot.cardId);
          if (card) box.innerHTML += art(card);
        }
      }
      for (const { src } of box.content.querySelectorAll("img")) {
        const img = new Image();
        img.referrerPolicy = "no-referrer";
        img.src = src;
      }
    }, 400);
  },
};

document.addEventListener("keydown", (event) => {
  const way = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!way || event.defaultPrevented) return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (page !== "Classeur" || binderSpread() < 2) return;
  if (document.querySelector("dialog[open]:not(.filter-dock)")) return;
  if (event.target.closest?.("input, textarea, select, [contenteditable=true]"))
    return;
  const button = $(way > 0 ? "#nextpage" : "#prevpage");
  if (!button || button.disabled) return;
  event.preventDefault();
  button.click();
});
