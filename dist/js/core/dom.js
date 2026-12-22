const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    ),
  norm = (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
let toastTimer;
// Les messages qui signalent un refus ou un problème ; les autres confirment une action.
const toastWarnings =
  /^(Impossible|Aucune|Ce |Cet |Cette |Ces |Il reste|Le catalogue a changé|Ta collection a)/;
function toast(
  message,
  kind = toastWarnings.test(message) ? "warning" : "success",
  action = null,
) {
  const el = $("#toast");
  clearTimeout(toastTimer);
  el.dataset.kind = kind;
  el.innerHTML = `<span class="toast-icon" aria-hidden="true">${kind === "warning" ? "!" : "✓"}</span><span class="toast-text"></span>`;
  el.querySelector(".toast-text").textContent = message;
  el.toggleAttribute("data-save-action", !!action);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.onclick = () => {
      el.classList.remove("show");
      action.run();
    };
    el.append(button);
  }
  el.classList.remove("show");
  void el.offsetWidth; // relance l'animation si un message en remplace un autre
  el.classList.add("show");
  toastTimer = setTimeout(
    () => el.classList.remove("show"),
    action ? 10000 : kind === "warning" ? 4000 : 2600,
  );
}
// Le bouton Retour, le même partout : un rond « ‹ » en verre, en haut à
// gauche de la page (css/verre.css, .retour). `to` nomme la page où il
// ramène quand la page n'a pas son propre retour à brancher.
const BACK_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>';
function backButton(label, { id = "back", to = "", extra = "" } = {}) {
  return `<button type="button" class="retour${extra ? " " + extra : ""}" id="${id}" aria-label="${label}"${to ? ` data-back-to="${to}"` : ""}>${BACK_ICON}</button>`;
}
document.addEventListener("click", (event) => {
  const back = event.target.closest?.("[data-back-to]");
  if (back) go(back.dataset.backTo);
});

// Annonce en haut d'une fenêtre (carte ajoutée, titre gagné) : elle se pose
// juste sous la croix, pour qu'on lise toujours le titre de la fenêtre et
// qu'on puisse la fermer. Sur une page, elle reste tout en haut.
function popBelowClose(box, host) {
  if (host === document.body || getComputedStyle(box).top === "auto") return;
  const close = [
    ...host.querySelectorAll(
      '[aria-label="Fermer"], .cv-fermer, .ca-close, .close',
    ),
  ]
    .map((button) => button.getBoundingClientRect())
    .find((rect) => rect.height && rect.bottom > 0 && rect.top < 120);
  if (!close) return;
  // Une fenêtre en verre sert de repère à ses annonces : on mesure d'où
  // part leur « haut ».
  const probe = document.createElement("i");
  probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:0";
  host.append(probe);
  const origin = probe.getBoundingClientRect().top;
  probe.remove();
  box.style.top = Math.round(close.bottom - origin + 8) + "px";
}

// Fenêtre ouverte : la page derrière est bloquée (elle ne défile plus quand
// on fait défiler la fenêtre, même sur iPhone), puis reprend au même endroit.
const PageLock = {
  y: 0,
  locked: false,
  update() {
    const open = !!document.querySelector("dialog[open]:not(.filter-dock)");
    if (open === this.locked) return;
    this.locked = open;
    const body = document.body;
    if (open) {
      this.y = window.scrollY;
      body.style.position = "fixed";
      body.style.top = `-${this.y}px`;
      body.style.left = "0";
      body.style.right = "0";
      document.documentElement.classList.add("page-locked");
    } else {
      body.style.position = "";
      body.style.top = "";
      body.style.left = "";
      body.style.right = "";
      document.documentElement.classList.remove("page-locked");
      window.scrollTo(0, this.y);
    }
  },
};
if (typeof HTMLDialogElement !== "undefined") {
  const showModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    showModal.call(this);
    PageLock.update();
  };
  document.addEventListener("close", () => PageLock.update(), true);
}
let modalParent = null;
function modal(html, onBack = null) {
  modalParent = onBack;
  activeCard = null;
  $("#modal").onkeydown = null;
  $("#modalbody").innerHTML = html;
  $("#modal").classList.toggle("gallery-dialog", !!$(".card-stage"));
  // Petite fenêtre en verre au centre (css/fenetres.css) : contenu dans .pop.
  $("#modal").classList.toggle("pop-dialog", !!$("#modalbody > .pop"));
  const heading = $("#modalbody h2");
  if (heading) {
    if (!heading.id) heading.id = "modal-title";
    $("#modal").setAttribute("aria-labelledby", heading.id);
  } else $("#modal").removeAttribute("aria-labelledby");
  $("#modal").classList.toggle(
    "card-view",
    !!$("#modalbody>.cardart, #modalbody>.card-stage"),
  );
  if (!$("#modal").open) {
    $("#modal").showModal();
    // Le focus va sur la fenêtre elle-même : pas de cercle bleu sur la croix.
    $("#modal").focus({ preventScroll: true });
  }
  $("#modal").scrollTop = 0;
}
function closeModal() {
  activeCard = null;
  $("#modal").close();
}
// Question en verre par-dessus la fenêtre ouverte (qui reste derrière), au
// lieu de la boîte grise du navigateur. Répond true ou false (Annuler,
// Échap, retour d'Android).
function glassConfirm({ title, text = "", yes, no = "Annuler" }) {
  return new Promise((resolve) => {
    $("#demande")?.remove();
    const dialog = document.createElement("dialog");
    dialog.id = "demande";
    dialog.setAttribute("aria-labelledby", "demande-titre");
    dialog.innerHTML = `<div class="cv-fenetre cv-feuille">
      <span class="cv-poignee" aria-hidden="true"></span>
      <h2 id="demande-titre">${esc(title)}</h2>
      ${text ? `<p class="cv-texte">${esc(text)}</p>` : ""}
      <div class="cv-boutons"><button type="button" class="cv-blanc" data-non>${esc(no)}</button><button type="button" class="cv-rouge" data-oui>${esc(yes)}</button></div>
    </div>`;
    let answer = false;
    dialog.querySelector("[data-non]").onclick = () => dialog.close();
    dialog.querySelector("[data-oui]").onclick = () => {
      answer = true;
      dialog.close();
    };
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(answer);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
$(".close").onclick = closeModal;
$("#modal").addEventListener("close", () => (activeCard = null));

// Safari émet des événements de geste pour le pincement. Les autres
// navigateurs signalent le pincement du pavé tactile par une molette avec Ctrl.
document.addEventListener("gesturestart", (event) => event.preventDefault(), {
  passive: false,
});
document.addEventListener(
  "wheel",
  (event) => {
    if (event.ctrlKey) event.preventDefault();
  },
  { passive: false },
);
