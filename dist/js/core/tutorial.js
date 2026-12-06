// Visite guidée : à la première arrivée après l'inscription (« ?bienvenue=1 »),
// une bulle présente chaque rubrique du menu en éclairant son bouton et en
// ouvrant l'écran correspondant. On peut la passer à tout moment et la revoir
// depuis ⚙ Réglages → « Revoir la visite guidée ». Rien n'est enregistré.
const TUTORIAL_STEPS = [
  {
    icon: "👋",
    title: "Bienvenue sur DexVault !",
    text: "Petit tour rapide pour découvrir l’appli. Ça prend 30 secondes, promis.",
  },
  {
    nav: "Accueil",
    icon: "🏠",
    title: "L’accueil",
    text: "Ta collection en bref : sa valeur estimée et tes dernières cartes. Cherche une carte, parcours les séries et ouvre <b>Mes cartes</b>, <b>Statistiques</b> ou <b>Illustrateurs</b>.",
  },
  {
    nav: "Classeurs",
    icon: "📒",
    title: "Tes classeurs",
    text: "Crée tes classeurs, choisis leur couverture et range tes cartes page par page. Les cartes pas encore rangées t’attendent dans <b>Cartes à ranger</b> : glisse-les sur une case.",
  },
  {
    nav: "Scan",
    icon: "📷",
    title: "Le scanner",
    text: "Présente une carte devant l’appareil photo : DexVault la reconnaît toute seule et tu l’ajoutes en un geste. Rien n’est envoyé sur internet.",
  },
  {
    icon: "🎉",
    title: "À toi de jouer !",
    text: "Commence par ajouter tes premières cartes. Tu pourras revoir cette visite quand tu veux dans <b>⚙ Réglages</b>.",
    last: true,
  },
];

// Étapes 5 et 6 selon la navigation : Souhaits et Compte dans la barre du bas,
// ou Communauté et avatar Mon compte (nouvelle navigation, comptes de test).
const TUTORIAL_CLASSIC_NAV = [
  {
    nav: "Souhaits",
    icon: "♡",
    title: "Tes souhaits",
    text: "Prépare tes listes de cartes à trouver, avec leur valeur et celles déjà dénichées. Le <b>♡</b> d’une carte l’ajoute à une liste.",
  },
  {
    nav: "Compte",
    icon: "🪪",
    title: "Ta carte de dresseur",
    text: "Ton profil, tes <b>badges</b> et tes <b>amis</b>. L’engrenage <b>⚙</b> ouvre les réglages : profil, thème, confidentialité.",
  },
];
const TUTORIAL_NEW_NAV = [
  {
    nav: "Communauté",
    icon: "👥",
    title: "La communauté",
    text: "Les nouveautés de tes amis : leurs nouvelles cartes et leurs badges. Réagis d’un appui et fais-leur <b>coucou 👋</b>. Le bouton rouge <b>＋</b> sert à créer.",
  },
  {
    nav: "Compte",
    icon: "🪪",
    title: "Ta carte de dresseur",
    text: "<b>Mon compte</b> (ton avatar en haut à droite sur téléphone) : ton profil, tes <b>souhaits</b>, tes <b>badges</b> et tes <b>amis</b>. L’engrenage <b>⚙</b> ouvre les réglages : profil, thème, confidentialité.",
  },
];
TUTORIAL_STEPS.splice(4, 0, ...TUTORIAL_CLASSIC_NAV);

const Tutorial = {
  step: 0,
  root: null,
  pending: false,
  onKey: null,
  onResize: null,

  // Lit puis retire « ?bienvenue=1 » de l'adresse (un rechargement ne relance pas la visite).
  readWelcome() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("bienvenue")) return false;
    params.delete("bienvenue");
    const rest = params.toString();
    history.replaceState(
      history.state,
      "",
      window.location.pathname +
        (rest ? "?" + rest : "") +
        window.location.hash,
    );
    this.pending = true;
    return true;
  },

  // Attend la fin de l'animation d'ouverture avant de commencer.
  startAfterIntro() {
    const wait = () =>
      document.getElementById("intro")
        ? setTimeout(wait, 200)
        : setTimeout(() => this.start(), 300);
    wait();
  },

  start() {
    this.pending = false;
    if (this.root) return;
    if ($("#modal").open) closeModal();
    TUTORIAL_STEPS.splice(
      4,
      2,
      ...(newNavigation() ? TUTORIAL_NEW_NAV : TUTORIAL_CLASSIC_NAV),
    );
    this.step = 0;
    const root = document.createElement("div");
    root.id = "tutorial";
    root.innerHTML = `<div class="tuto-spot" aria-hidden="true"></div>
      <section class="tuto-bubble" role="dialog" aria-modal="true" aria-labelledby="tuto-title" aria-describedby="tuto-text">
        <button type="button" class="tuto-skip" id="tuto-skip">Passer</button>
        <span class="tuto-icon" id="tuto-icon" aria-hidden="true"></span>
        <h2 id="tuto-title"></h2>
        <p id="tuto-text"></p>
        <div class="tuto-dots" id="tuto-dots" aria-hidden="true">${TUTORIAL_STEPS.map(() => "<i></i>").join("")}</div>
        <p class="tuto-count" id="tuto-count"></p>
        <div class="tuto-actions">
          <button type="button" class="secondary" id="tuto-prev">Retour</button>
          <button type="button" class="primary" id="tuto-next">Suivant</button>
        </div>
      </section>`;
    document.body.append(root);
    this.root = root;
    document.body.classList.add("tutorial-open");
    root.querySelector("#tuto-skip").onclick = () => this.finish();
    root.querySelector("#tuto-prev").onclick = () => this.show(this.step - 1);
    root.querySelector("#tuto-next").onclick = () =>
      TUTORIAL_STEPS[this.step].last
        ? this.finish(true)
        : this.show(this.step + 1);
    this.onKey = (event) => {
      if (event.key === "Escape") this.finish();
      else if (event.key === "ArrowRight" && !TUTORIAL_STEPS[this.step].last)
        this.show(this.step + 1);
      else if (event.key === "ArrowLeft") this.show(this.step - 1);
      else return;
      event.preventDefault();
    };
    this.onResize = () => this.place();
    document.addEventListener("keydown", this.onKey);
    window.addEventListener("resize", this.onResize);
    this.show(0);
    requestAnimationFrame(() => root.classList.add("tuto-in"));
  },

  // Ouvre l'écran présenté. Le scanner est affiché sans allumer la caméra.
  open(nav) {
    if (nav === "Scan") page = "Scan";
    try {
      go(nav);
    } catch {
      /* Un écran indisponible n'arrête pas la visite. */
    }
  },

  // Bouton du menu visible : barre du bas (ou avatar Mon compte en haut à
  // droite) sur téléphone, colonne sur ordinateur.
  target(nav) {
    if (!nav) return null;
    for (const el of document.querySelectorAll(
      `#bottomnav [data-nav="${nav}"], #desktopnav [data-nav="${nav}"], .header-account[data-nav="${nav}"]`,
    )) {
      const box = el.getBoundingClientRect();
      if (box.width && box.height) return el;
    }
    return null;
  },

  show(index) {
    if (!this.root || index < 0 || index >= TUTORIAL_STEPS.length) return;
    this.step = index;
    const s = TUTORIAL_STEPS[index];
    if (s.nav) this.open(s.nav);
    const $t = (id) => this.root.querySelector(id);
    $t("#tuto-icon").textContent = s.icon;
    $t("#tuto-title").textContent = s.title;
    $t("#tuto-text").innerHTML = s.text;
    $t("#tuto-count").textContent =
      `Étape ${index + 1} sur ${TUTORIAL_STEPS.length}`;
    $t("#tuto-dots")
      .querySelectorAll("i")
      .forEach((dot, i) => dot.classList.toggle("on", i === index));
    $t("#tuto-prev").hidden = index === 0;
    $t("#tuto-skip").hidden = !!s.last;
    $t("#tuto-next").textContent =
      index === 0
        ? "C’est parti"
        : s.last
          ? state.cards.length
            ? "Terminer"
            : "Ajouter mes cartes"
          : "Suivant";
    this.place();
    $t("#tuto-next").focus({ preventScroll: true, focusVisible: false });
  },

  // Éclaire le bouton du menu et place la bulle à côté (au-dessus de la barre
  // du bas sur téléphone, à droite de la colonne sur ordinateur).
  place() {
    if (!this.root) return;
    const spot = this.root.querySelector(".tuto-spot");
    const bubble = this.root.querySelector(".tuto-bubble");
    const el = this.target(TUTORIAL_STEPS[this.step].nav);
    bubble.style.removeProperty("top");
    bubble.style.removeProperty("bottom");
    bubble.style.removeProperty("left");
    bubble.style.removeProperty("--tuto-arrow");
    if (!el) {
      this.root.classList.add("tuto-center");
      return;
    }
    this.root.classList.remove("tuto-center");
    const box = el.getBoundingClientRect();
    const pad = 6;
    spot.style.top = `${box.top - pad}px`;
    spot.style.left = `${box.left - pad}px`;
    spot.style.width = `${box.width + pad * 2}px`;
    spot.style.height = `${box.height + pad * 2}px`;
    const width = bubble.offsetWidth;
    const margin = 12;
    const sideways =
      box.right + 20 + width < window.innerWidth && box.left < 300;
    this.root.classList.toggle("tuto-side", sideways);
    const below = !sideways && box.bottom < window.innerHeight / 2;
    this.root.classList.toggle("tuto-below", below);
    if (sideways) {
      const top = Math.min(
        Math.max(margin, box.top + box.height / 2 - 60),
        window.innerHeight - bubble.offsetHeight - margin,
      );
      bubble.style.left = `${box.right + 20}px`;
      bubble.style.top = `${top}px`;
      bubble.style.setProperty(
        "--tuto-arrow",
        `${box.top + box.height / 2 - top}px`,
      );
    } else {
      const left = Math.min(
        Math.max(margin, box.left + box.width / 2 - width / 2),
        window.innerWidth - width - margin,
      );
      bubble.style.left = `${left}px`;
      // Bouton en haut de l'écran (avatar Mon compte) : bulle en dessous.
      if (below) bubble.style.top = `${box.bottom + 16}px`;
      else bubble.style.bottom = `${window.innerHeight - box.top + 16}px`;
      bubble.style.setProperty(
        "--tuto-arrow",
        `${box.left + box.width / 2 - left}px`,
      );
    }
  },

  finish(addCards = false) {
    if (!this.root) return;
    const root = this.root;
    this.root = null;
    document.removeEventListener("keydown", this.onKey);
    window.removeEventListener("resize", this.onResize);
    document.body.classList.remove("tutorial-open");
    root.classList.remove("tuto-in");
    setTimeout(() => root.remove(), 250);
    // Arrivé par un lien d'invitation : on retrouve la rubrique Amis.
    if (Friends.invite) friendsView();
    else if (addCards && !state.cards.length) openCatalog();
    else go("Accueil");
  },
};
