// Tutos de bienvenue : un par espace, « Ma collection » et « Espace Commu ».
// Chacun se lance tout seul la première fois qu'on ouvre son espace, puis plus
// jamais (marque dans les préférences de l'appareil, par compte). Jusqu'à
// 9 bulles en verre très courtes : chacune éclaire un vrai bouton et ouvre
// l'écran correspondant derrière. « Passer » est toujours là, et les deux tutos
// se revoient depuis ☰ Paramètres. Rien ne reste affiché une fois fini.
const TUTOS = {
  collection: {
    home: "Accueil",
    steps: [
      {
        page: "Accueil",
        icon: "👋",
        title: "Bienvenue dans ta collection !",
        text: "Petit tour rapide. Tu peux passer quand tu veux.",
      },
      {
        page: "Accueil",
        nav: "Accueil",
        icon: "🏠",
        title: "L’accueil",
        text: "La valeur de ta collection et tes dernières cartes.",
      },
      {
        page: "Accueil",
        target: "#globalsearch",
        icon: "🔎",
        title: "Chercher une carte",
        text: "Tape son nom, puis ajoute-la en un geste.",
      },
      {
        page: "Classeurs",
        nav: "Classeurs",
        icon: "📒",
        title: "Tes classeurs",
        text: "Range tes cartes page par page, comme en vrai.",
      },
      {
        page: "Scan",
        nav: "Scan",
        icon: "📷",
        title: "Le scanner",
        text: "Montre une carte à l’appareil photo : DexVault la reconnaît.",
      },
      {
        page: "Souhaits",
        nav: "Souhaits",
        icon: "coeur",
        title: "Tes souhaits",
        text: "Les cartes que tu cherches. Le cœur d’une carte l’y ajoute.",
      },
      {
        page: "Compte",
        nav: "Compte",
        icon: "🪪",
        title: "Ton compte",
        text: "Ton profil, tes badges, et ☰ pour les paramètres.",
      },
      {
        page: "Accueil",
        target: '#notifications-button, #desktopnav [data-nav="Notifications"]',
        newNav: true,
        icon: "🔔",
        title: "Les notifications",
        text: "Abonnés, messages, badges : tout arrive ici.",
      },
      {
        page: "Accueil",
        target: "#portes-button, #sidebar-brand",
        newNav: true,
        icon: "✨",
        title: "Changer d’espace",
        text: "Touche le logo pour passer à l’Espace Commu.",
      },
    ],
  },
  commu: {
    home: "Communauté",
    steps: [
      {
        page: "Communauté",
        icon: "👋",
        title: "Bienvenue dans l’Espace Commu !",
        text: "Ici, tu partages ta passion avec les autres dresseurs.",
      },
      {
        page: "Communauté",
        nav: "Communauté",
        icon: "📰",
        title: "Le fil",
        text: "Les nouveautés des dresseurs que tu suis.",
      },
      {
        page: "Communauté",
        target: ".cm-pills",
        icon: "🤝",
        title: "Échanges et authentification",
        text: "Propose un échange ou fais vérifier une carte.",
      },
      {
        page: "Communauté",
        target: "#commu-search, #colonne-droite [data-cd-search]",
        icon: "🔍",
        title: "Explorer",
        text: "Trouve des dresseurs à suivre.",
      },
      {
        page: "Marché",
        nav: "Marché",
        icon: "🛒",
        title: "Le marché",
        text: "Des cartes à vendre ou à échanger.",
      },
      {
        page: "Marché",
        target:
          "#bottomnav [data-commu-publish], #sidebar [data-commu-publish]",
        icon: "✚",
        title: "Publier",
        text: "Montre tes cartes ou une photo à tout le monde.",
      },
      {
        page: "Messages",
        nav: "Messages",
        icon: "💬",
        title: "Les messages",
        text: "Discute en privé avec les autres dresseurs.",
      },
      {
        page: "Profil",
        nav: "Profil",
        icon: "🪪",
        title: "Ton profil",
        text: "Ta vitrine, tes classeurs et tes abonnés.",
      },
      {
        page: "Communauté",
        target: "#portes-button, #sidebar-brand",
        icon: "✨",
        title: "Retour à ta collection",
        text: "Touche le logo pour changer d’espace.",
      },
    ],
  },
};
const TUTOS_VUS = "tutosVus";

const Tutorial = {
  espace: "collection",
  steps: [],
  step: 0,
  root: null,
  // Nouveau compte (« ?bienvenue=1 ») : le premier lancement passe d'abord
  // (core/premier-lancement.js).
  pending: false,
  timer: null,
  onKey: null,
  onResize: null,
  placeTimer: null,

  // Lit puis retire « ?bienvenue=1 » de l'adresse.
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

  // Espace ouvert en ce moment (une seule collection sans l'Espace Commu).
  current() {
    return newNavigation() && typeof Espace !== "undefined"
      ? Espace.current
      : "collection";
  },

  // Tutos déjà vus sur cet appareil, par compte.
  seen(espace) {
    const all = DisplayPreferences.read()[TUTOS_VUS];
    const mine = all && Account.user ? all[Account.user.id] : null;
    return Array.isArray(mine) && mine.includes(espace);
  },
  markSeen(espace) {
    if (!Account.user) return;
    const all = { ...(DisplayPreferences.read()[TUTOS_VUS] || {}) };
    const mine = new Set(all[Account.user.id] || []);
    mine.add(espace);
    all[Account.user.id] = [...mine];
    DisplayPreferences.set(TUTOS_VUS, all);
  },

  // Rien d'autre à l'écran : ni l'animation d'ouverture, ni les portes, ni le
  // premier lancement, ni une fenêtre ouverte.
  free() {
    return (
      ready &&
      !document.getElementById("intro") &&
      !document.getElementById("portes") &&
      !document.getElementById("premier-lancement") &&
      !document.querySelector("dialog[open]:not(.filter-dock)") &&
      !["Conversation", "Classeur"].includes(page) &&
      // Espace Commu fermé selon l'âge (core/commu-age.js) : pas de tuto.
      !(typeof CommuAge !== "undefined" && CommuAge.blocks(page))
    );
  },

  // Appelée après chaque affichage (render) : le tuto de l'espace ouvert se
  // lance la première fois, dès que l'écran est libre.
  check() {
    if (this.root || this.timer || !Account.user) return;
    if (typeof CommuAge !== "undefined" && CommuAge.blocks(page)) return;
    if (this.seen(this.current())) return;
    const wait = () => {
      this.timer = null;
      if (this.root || !Account.user) return;
      const espace = this.current();
      if (this.seen(espace)) return;
      if (this.free()) this.start(espace);
      else this.timer = setTimeout(wait, 1200);
    };
    this.timer = setTimeout(wait, 700);
  },

  // Ancien appel (core/app.js) : la vérification suffit désormais.
  startAfterIntro() {
    this.pending = false;
    this.check();
  },

  // Lance (ou relance depuis les Paramètres) le tuto d'un espace.
  start(espace = this.current()) {
    this.pending = false;
    if (this.root) return;
    clearTimeout(this.timer);
    this.timer = null;
    if ($("#modal").open) closeModal();
    this.espace =
      espace === "commu" && newNavigation() ? "commu" : "collection";
    if (typeof Espace !== "undefined") Espace.set(this.espace);
    this.markSeen(this.espace);
    this.steps = TUTOS[this.espace].steps.filter(
      (s) => !s.newNav || newNavigation(),
    );
    this.step = 0;
    const root = document.createElement("div");
    root.id = "tutorial";
    root.className = "tuto-center";
    root.innerHTML = `<div class="tuto-spot" aria-hidden="true"></div>
      <section class="tuto-bubble" role="dialog" aria-modal="true" aria-labelledby="tuto-title" aria-describedby="tuto-text">
        <button type="button" class="tuto-skip" id="tuto-skip">Passer</button>
        <span class="tuto-icon" id="tuto-icon" aria-hidden="true"></span>
        <h2 id="tuto-title"></h2>
        <p id="tuto-text"></p>
        <div class="tuto-dots" id="tuto-dots" aria-hidden="true">${this.steps.map(() => "<i></i>").join("")}</div>
        <div class="tuto-actions">
          <button type="button" class="tuto-prev" id="tuto-prev" aria-label="Bulle précédente"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
          <button type="button" class="tuto-next" id="tuto-next">Suivant</button>
        </div>
      </section>`;
    document.body.append(root);
    this.root = root;
    document.body.classList.add("tutorial-open");
    root.querySelector("#tuto-skip").onclick = () => this.finish();
    root.querySelector("#tuto-prev").onclick = () => this.show(this.step - 1);
    root.querySelector("#tuto-next").onclick = () =>
      this.step === this.steps.length - 1
        ? this.finish()
        : this.show(this.step + 1);
    this.onKey = (event) => {
      if (event.key === "Escape") this.finish();
      else if (event.key === "ArrowRight" && this.step < this.steps.length - 1)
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

  // Ouvre l'écran présenté derrière la bulle. Le scanner s'affiche sans
  // allumer la caméra ; l'onglet Profil montre toujours son propre profil.
  open(next) {
    if (!next || next === page) return;
    if (next === "Scan") page = "Scan";
    if (next === "Profil" && typeof Players !== "undefined") {
      Players.target = "me";
      Players.sub = null;
    }
    try {
      go(next);
    } catch {
      /* Un écran indisponible n'arrête pas le tuto. */
    }
  },

  // Le bouton présenté, s'il est visible (barre du bas sur téléphone,
  // colonne sur ordinateur, barre du haut ou dans la page).
  target(s) {
    const selector = s.nav
      ? `#bottomnav [data-nav="${s.nav}"], #sidebar [data-nav="${s.nav}"]`
      : s.target;
    if (!selector) return null;
    for (const el of document.querySelectorAll(selector)) {
      const box = el.getBoundingClientRect();
      if (
        box.width &&
        box.height &&
        getComputedStyle(el).visibility !== "hidden"
      )
        return el;
    }
    return null;
  },

  show(index) {
    if (!this.root || index < 0 || index >= this.steps.length) return;
    this.step = index;
    const s = this.steps[index];
    const last = index === this.steps.length - 1;
    this.open(s.page);
    const $t = (id) => this.root.querySelector(id);
    // Souhaits : le cœur en bille de verre rouge (plus le ♡ fin au trait).
    const icon = $t("#tuto-icon");
    icon.classList.toggle("coeur-bille", s.icon === "coeur");
    if (s.icon === "coeur")
      icon.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg>';
    else icon.textContent = s.icon;
    $t("#tuto-title").textContent = s.title;
    $t("#tuto-text").textContent = s.text;
    $t("#tuto-dots")
      .querySelectorAll("i")
      .forEach((dot, i) => dot.classList.toggle("on", i === index));
    $t("#tuto-prev").hidden = index === 0;
    $t("#tuto-skip").hidden = last;
    $t("#tuto-next").textContent =
      index === 0 ? "C’est parti" : last ? "Terminer" : "Suivant";
    // L'écran peut mettre un instant à s'afficher : on cherche le bouton
    // quelques fois avant de centrer la bulle.
    clearTimeout(this.placeTimer);
    let tries = 0;
    const attempt = () => {
      if (!this.root || this.step !== index) return;
      const found = this.place(true);
      if (!found && s.page && (s.nav || s.target) && tries++ < 6)
        this.placeTimer = setTimeout(attempt, 250);
    };
    attempt();
    $t("#tuto-next").focus({ preventScroll: true, focusVisible: false });
  },

  // Éclaire le bouton et pose la bulle à côté : à droite de la colonne sur
  // ordinateur, sinon au-dessus ou en dessous, là où il y a le plus de place.
  place(scroll = false) {
    if (!this.root) return false;
    const spot = this.root.querySelector(".tuto-spot");
    const bubble = this.root.querySelector(".tuto-bubble");
    const s = this.steps[this.step];
    const el = this.target(s);
    bubble.style.removeProperty("top");
    bubble.style.removeProperty("left");
    this.root.classList.toggle("tuto-center", !el);
    if (!el) return false;
    let box = el.getBoundingClientRect();
    if (scroll && (box.top < 70 || box.bottom > window.innerHeight - 90)) {
      el.scrollIntoView({ block: "center", behavior: "instant" });
      box = el.getBoundingClientRect();
    }
    const pad = 6;
    spot.style.top = `${box.top - pad}px`;
    spot.style.left = `${box.left - pad}px`;
    spot.style.width = `${box.width + pad * 2}px`;
    spot.style.height = `${box.height + pad * 2}px`;
    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    const margin = 12;
    const gap = 18;
    const sideways =
      box.left < 300 &&
      box.width < 300 &&
      box.right + gap + width + margin < window.innerWidth;
    let top;
    let left;
    if (sideways) {
      left = box.right + gap;
      top = box.top + box.height / 2 - height / 2;
    } else {
      const above = box.top - gap;
      const below = window.innerHeight - box.bottom - gap;
      top = below >= above ? box.bottom + gap : box.top - gap - height;
      left = box.left + box.width / 2 - width / 2;
    }
    top = Math.min(Math.max(margin, top), window.innerHeight - height - margin);
    left = Math.min(Math.max(margin, left), window.innerWidth - width - margin);
    bubble.style.top = `${top}px`;
    bubble.style.left = `${left}px`;
    return true;
  },

  // Fin ou « Passer » : tout disparaît, on se retrouve au départ de l'espace.
  finish() {
    if (!this.root) return;
    const root = this.root;
    this.root = null;
    clearTimeout(this.placeTimer);
    document.removeEventListener("keydown", this.onKey);
    window.removeEventListener("resize", this.onResize);
    document.body.classList.remove("tutorial-open");
    root.classList.remove("tuto-in");
    setTimeout(() => root.remove(), 250);
    // Arrivé par un lien d'invitation : on retrouve la rubrique Abonnés.
    if (typeof Friends !== "undefined" && Friends.invite) friendsView();
    else {
      sectionTrail.length = 0;
      this.open(TUTOS[this.espace].home);
    }
  },
};
