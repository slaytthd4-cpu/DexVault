const bottomNav = $("#bottomnav");
const desktopNav = $("#desktopnav");
const navButtons = document.querySelectorAll("[data-nav]");
const sectionTrail = [];
// Nouvelle navigation (docs/COMMUNAUTE.md) : barre Accueil, Classeurs,
// Scanner, Communauté, Marché, avatar Mon compte et bouton ➕. Réservée pour
// l'instant aux comptes de test (server/dev-access.cjs) ; les autres gardent
// Souhaits et Compte dans la barre du bas.
function newNavigation() {
  return typeof Account !== "undefined" && Account.devAccess;
}
function applyNavigationLayout() {
  const on = newNavigation();
  // Deux espaces (core/portes.js) : chacun a sa barre du bas.
  const espace =
    on && typeof Espace !== "undefined" ? Espace.current : "collection";
  document.body.classList.toggle("new-nav", on);
  document.body.dataset.espace = espace;
  for (const el of document.querySelectorAll("[data-new-nav]")) el.hidden = !on;
  for (const el of document.querySelectorAll("[data-espace]"))
    el.hidden = !el.dataset.espace.split(" ").includes(espace);
}
// Rubrique allumée dans la navigation (barre du bas, menu ordinateur ou
// avatar Mon compte), calculée à chaque affichage par render().
let navSection = "Accueil";
let keyboardCoversNavigation = false;

function bindKeyboardNavigation() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const mobile = window.matchMedia("(max-width: 650px)");
  let width = window.innerWidth;
  let restingHeight = viewport.height * viewport.scale;

  function update() {
    const editing = document.activeElement?.matches(
      "input:not([readonly]), textarea:not([readonly]), [contenteditable=true]",
    );
    const visibleHeight = viewport.height * viewport.scale;
    if (
      width !== window.innerWidth ||
      (!editing && !keyboardCoversNavigation)
    ) {
      width = window.innerWidth;
      restingHeight = visibleHeight;
    }
    // Comparer les hauteurs, pas la position du viewport qui bouge au swipe.
    // Certains navigateurs réduisent aussi la hauteur de la fenêtre.
    const lostHeight =
      Math.max(restingHeight, window.innerHeight) - visibleHeight;
    const covered =
      mobile.matches &&
      lostHeight > 120 &&
      (Boolean(editing) || keyboardCoversNavigation);
    if (keyboardCoversNavigation === covered) return;
    keyboardCoversNavigation = covered;
    bottomNav.hidden = keyboardCoversNavigation;
    if (typeof CreateMenu !== "undefined") CreateMenu.sync();
  }

  viewport.addEventListener("resize", update);
  window.addEventListener("resize", update);
  document.addEventListener("focusin", update);
}
bindKeyboardNavigation();
for (const button of navButtons)
  button.onclick = () => {
    // Onglet Profil de l'Espace Commu : toujours son propre profil.
    if (button.dataset.nav === "Profil") {
      Players.target = "me";
      Players.sub = null;
    }
    visitSection(button.dataset.nav);
  };

function visitSection(next) {
  if (next === "Compte" && !Account.user) return;
  const current = navSection;
  if (current && next !== current) {
    sectionTrail.push(current);
    if (sectionTrail.length > 50) sectionTrail.shift();
  }
  go(next);
}

function go(p) {
  if (p === "Compte" && !Account.user) return;
  // La caméra s'ouvre seulement quand on arrive sur Scanner, pas à chaque
  // rafraîchissement de la page.
  if (p === "Scan" && page !== "Scan") Scanner.wanted = true;
  setBulkTarget(null);
  catalogHome = "Accueil";
  page = p;
  context = null;
  query = "";
  filter = readCardFilters(filterPreferenceKey(page, context));
  limit = 60;
  render();
  window.scrollTo(0, 0);
}
let catalogHome = "Accueil";
let catalogTab = "Séries";
let setReturn = null;
const cardLayouts = ["Galerie", "Mosaïque"];
let cardLayout = DisplayPreferences.get("cardLayout", cardLayouts, "Galerie");
let displayedCards = [];
function openCatalog(q = "", ctx = null, tab = q.trim() ? "Cartes" : "Séries") {
  setBulkTarget(ctx?.multiple ? ctx : null);
  catalogHome = page === "Scan" ? "Scan" : "Accueil";
  catalogTab = tab;
  setReturn = null;
  page = "Catalogue";
  currentSet = "";
  query = q;
  context = ctx;
  filter = readCardFilters(filterPreferenceKey(page, context));
  limit = 60;
  render();
  window.scrollTo(0, 0);
}
function openSet(id) {
  setReturn = { page, query, filter, tab: catalogTab, scroll: window.scrollY };
  const fromCatalog = page === "Catalogue";
  page = "Extension";
  currentSet = catalogSetId(id);
  query = "";
  limit = 60;
  if (!fromCatalog) {
    setBulkTarget(null);
    context = null;
    catalogHome = "Accueil";
  }
  filter = readCardFilters(filterPreferenceKey(page, context));
  render();
  window.scrollTo(0, 0);
}
function render() {
  document.body.classList.toggle("bulk-select", isBulkSelection());
  document.body.classList.toggle("binder-view", page === "Classeur");
  // Conversation : la zone de saisie remplace la barre du bas (téléphone).
  document.body.classList.toggle("chat-view", page === "Conversation");
  // Espace Commu (core/commu.js) : page intérieure, son profil, décor.
  document.body.dataset.page = page;
  delete document.body.dataset.sub;
  delete document.body.dataset.own;
  delete document.body.dataset.decor;
  // Illustration d'en-tête déclinée en jour et en nuit dans css/theme.css.
  const art = {
    Accueil: "accueil",
    Classeurs: "classeurs",
    Classeur: "classeurs",
    Souhaits: "souhaits",
    Souhait: "souhaits",
    Compte: "salon",
    Statistiques: "statistiques",
    Badges: "badges",
    Catalogue: "catalogue",
    Extension: "catalogue",
    "Mes cartes": "catalogue",
    Illustrateur: "illustrateurs",
    Doubles: "doubles",
    Amis: "compte",
    Communauté: "commu",
    Marché: "commu",
    Messages: "commu",
    Notifications: "compte",
    Conversation: "commu",
    Modération: "commu",
    Profil: "commu",
    Illustrateurs: "illustrateurs",
  }[page];
  if (art && context?.key !== "wishes") document.body.dataset.art = art;
  else delete document.body.dataset.art;
  const section =
    page === "Classeur" || ["binder-slot", "inventory"].includes(context?.key)
      ? "Classeurs"
      : context?.key === "wishes" || page === "Souhait"
        ? "Souhaits"
        : [
              "Classeurs",
              "Souhaits",
              "Scan",
              "Compte",
              "Communauté",
              "Marché",
              "Messages",
              "Notifications",
            ].includes(page)
          ? page
          : page === "Conversation"
            ? "Messages"
            : page === "Modération" ||
                (page === "Profil" && Players.target === "me")
              ? "Profil"
              : page === "Profil"
                ? "Communauté"
                : page === "Amis" || page === "Ami" || page === "Badges"
                  ? "Compte"
                  : catalogHome;
  navSection = section;
  for (const button of navButtons) {
    if (button.dataset.nav === section)
      button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  bottomNav.hidden = keyboardCoversNavigation;
  desktopNav.hidden = false;
  applyNavigationLayout();
  // Définis plus loin (core/create-menu.js, core/account.js).
  if (typeof CreateMenu !== "undefined") CreateMenu.sync();
  if (typeof Account !== "undefined") Account.drawHeaderAvatar();
  const titles = {
    Scan: "Scanner",
    Compte: "Mon compte",
    Doubles: "Mes doubles",
    Amis: "Abonnés",
    Ami: "Sa collection",
    Badges: "Mes badges",
    Communauté: "Espace Commu",
    Marché: "Marché",
    Messages: "Messages",
    Notifications: "Notifications",
    Conversation: "Messages",
    Modération: "Modération",
    Profil: "Profil",
  };
  $("#title").textContent =
    page === "Extension"
      ? bySet.get(currentSet)?.name || "Extension"
      : page === "Illustrateur"
        ? currentIllustrator
        : titles[page] || page;
  // Espace Commu fermé selon l'âge : écran de date de naissance
  // (core/commu-age.js).
  if (typeof CommuAge !== "undefined" && CommuAge.blocks(page)) CommuAge.view();
  else if (page === "Accueil") home();
  else if (
    ["Catalogue", "Extension", "Mes cartes", "Illustrateur"].includes(page)
  )
    catalogView();
  else if (page === "Illustrateurs") illustratorsView();
  else if (page === "Scan") renderScanner();
  else if (page === "Compte") Account.profile();
  else if (page === "Statistiques") stats();
  else if (page === "Doubles") doublesView();
  else if (page === "Amis") friendsView();
  else if (page === "Ami") friendCollectionView();
  else if (page === "Badges") badgesView();
  else if (page === "Communauté") communityView();
  else if (page === "Marché") marketView();
  else if (page === "Messages") messagesView();
  else if (page === "Notifications") notificationsView();
  else if (page === "Conversation") conversationView();
  else if (page === "Modération") moderationView();
  else if (page === "Profil") playerView();
  else if (page === "Classeur") renderBinder();
  else if (page === "Souhait") renderWishList();
  else collections();
  AndroidBack.sync();
  // Premier passage dans un espace : son tuto de bienvenue (core/tutorial.js).
  if (typeof Tutorial !== "undefined") Tutorial.check();
}

function renderScanner() {
  $("#main").innerHTML =
    `<section class="scanner-page" aria-labelledby="scanner-heading">
    <div class="scanner-viewfinder" aria-hidden="true"><svg class="nav-icon" viewBox="0 0 24 24"><use href="#nav-icon-scanner" /></svg></div>
    <h2 id="scanner-heading">Scanner une carte</h2>
    <p>Présente une carte devant l’appareil photo : DexVault la reconnaît tout seul, sans prendre de photo. Rien n’est envoyé sur internet.</p>
    <button type="button" class="primary" id="scanopen">Ouvrir la caméra</button>
    <button type="button" class="secondary" id="scansearch">Rechercher à la main</button>
    <ul class="scanner-tips"><li>Carte bien à plat, dans le cadre</li><li>Bonne lumière, sans reflet</li><li>Une carte à la fois</li></ul>
  </section>`;
  $("#scansearch").onclick = () => openCatalog("", null, "Cartes");
  $("#scanopen").onclick = () => Scanner.open();
  if (!ready) $("#scanopen").disabled = true;
  else if (Scanner.wanted) {
    Scanner.wanted = false;
    Scanner.open();
  }
}

// Où mène « retour » : la fenêtre ouverte, sinon la page ou la rubrique
// précédente. Null sur une rubrique sans historique (on quitte DexVault).
function backAction(dialog) {
  if (dialog) {
    if (dialog === $("#modal")) {
      if (modalParent) return modalParent;
      const back = dialog.querySelector("#backinventory");
      if (back) return () => back.click();
    }
    // Les filtres et les formulaires utilisent leur annulation habituelle.
    return () => {
      if (
        dialog.dispatchEvent(new Event("cancel", { cancelable: true })) &&
        dialog.open
      )
        dialog.close();
    };
  }
  const back = $("#main #back, #main #bindersback");
  if (back) return () => back.click();
  if (page === "Statistiques") return () => go("Accueil");
  if (page === "Doubles") return () => go("Accueil");
  if (page === "Amis") return () => go("Compte");
  if (page === "Ami") return () => go("Compte");
  if (page === "Badges") return () => go("Compte");
  if (page === "Illustrateurs") return () => go("Accueil");
  if (sectionTrail.length) return () => go(sectionTrail.pop());
  return null;
}

// Bouton et geste « retour » d'Android (docs/APPLI-ANDROID.md). DexVault ne
// change pas d'adresse en changeant de page : sans aide, « retour » quittait
// l'appli. Une entrée d'historique « de garde » est ajoutée tant qu'il y a un
// retour possible ; Android la consomme et on rejoue le retour de DexVault.
// Les fenêtres (dialog) sont déjà refermées par Chrome lui-même.
// Seulement sur Android installé (appli du Play Store ou site installé) :
// rien ne change dans un navigateur ni sur iPhone.
const AndroidBack = {
  armed: false,
  ignore: false,
  enabled: (() => {
    let flagged = false;
    try {
      flagged = sessionStorage.getItem("dexvault-android") === "1";
      if (
        new URLSearchParams(window.location.search).get("source") ===
          "android" ||
        document.referrer.startsWith("android-app://fr.dexvault.app")
      ) {
        sessionStorage.setItem("dexvault-android", "1");
        flagged = true;
      }
    } catch {
      // Stockage indisponible : la détection par le mode d'affichage suffit.
    }
    return (
      flagged ||
      (/Android/i.test(navigator.userAgent) &&
        Boolean(window.matchMedia?.("(display-mode: standalone)").matches))
    );
  })(),
  sync() {
    if (!this.enabled) return;
    const needed = Boolean(backAction(null));
    if (needed && !this.armed) {
      history.pushState(history.state, "");
      this.armed = true;
    } else if (!needed && this.armed) {
      // Plus rien à défaire : on retire l'entrée de garde, sinon il faudrait
      // appuyer deux fois sur « retour » pour quitter.
      this.armed = false;
      this.ignore = true;
      history.back();
    }
  },
};
window.addEventListener("popstate", () => {
  if (!AndroidBack.enabled) return;
  if (AndroidBack.ignore) {
    AndroidBack.ignore = false;
    return;
  }
  AndroidBack.armed = false;
  backAction(null)?.();
  AndroidBack.sync();
});

// Le bord gauche revient en arrière, le reste de la page parcourt les rubriques.
function bindNavigationSwipes() {
  // Onglets visibles de la barre (ancienne ou nouvelle navigation).
  const tabs = () =>
    Array.from(
      bottomNav.querySelectorAll("[data-nav]:not([hidden])"),
      (el) => el.dataset.nav,
    );
  const excluded =
    "input, textarea, select, [contenteditable=true], [role=slider], #bindertray, .binder-slot.filled, .binder-pagination, .gallery-current";
  let start = null;

  function currentSection() {
    return navSection;
  }

  function canStart(target) {
    if (
      !target.closest(".app, #bottomnav, dialog[open]") ||
      target.closest(excluded)
    )
      return false;
    for (let el = target; el && el !== document.body; el = el.parentElement) {
      if (
        el.scrollWidth > el.clientWidth + 1 &&
        /auto|scroll/.test(getComputedStyle(el).overflowX)
      )
        return false;
    }
    return true;
  }

  document.addEventListener(
    "touchstart",
    (event) => {
      start = null;
      if (
        !window.matchMedia("(max-width: 650px)").matches ||
        bottomNav.hidden ||
        event.touches.length !== 1 ||
        CollectionSync.busy ||
        !canStart(event.target)
      )
        return;
      const dialog = event.target.closest("dialog[open]");
      const touch = event.touches[0];
      const edge = touch.clientX <= 36;
      if (
        !dialog &&
        ((isBulkSelection() && (!edge || selectedCards.size)) ||
          (page === "Classeur" && binderMove !== null))
      )
        return;
      const back = edge && backAction(dialog);
      if (
        (edge && !back) ||
        (!edge && (dialog || event.target.closest(".card-stage"))) ||
        touch.clientX > window.innerWidth - 18
      )
        return;
      start = {
        back,
        dialog,
        target: event.target,
        page,
        section: currentSection(),
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        time: event.timeStamp,
      };
    },
    { passive: true },
  );

  document.addEventListener(
    "touchmove",
    (event) => {
      if (!start) return;
      const touch = event.touches[0];
      const dx = touch.clientX - start.x,
        dy = Math.abs(touch.clientY - start.y);
      if (
        event.touches.length !== 1 ||
        (dy > 12 && dy > Math.abs(dx)) ||
        (start.back && dx < -12)
      ) {
        start = null;
      } else if (start.back && dx > 12 && dx > 1.6 * dy && event.cancelable) {
        event.preventDefault();
      }
    },
    { passive: false },
  );

  document.addEventListener(
    "touchcancel",
    () => {
      start = null;
    },
    { passive: true },
  );
  document.addEventListener(
    "touchend",
    (event) => {
      const origin = start;
      start = null;
      if (
        !origin ||
        event.touches.length ||
        event.defaultPrevented ||
        CollectionSync.busy ||
        !origin.target.isConnected ||
        page !== origin.page ||
        (origin.dialog && !origin.dialog.open) ||
        currentSection() !== origin.section ||
        event.timeStamp - origin.time > 850
      )
        return;
      const touch = event.changedTouches[0];
      if (!touch || touch.identifier !== origin.id) return;
      const dx = touch.clientX - origin.x,
        dy = touch.clientY - origin.y;
      if (Math.abs(dx) < 60 || Math.abs(dx) < 1.6 * Math.abs(dy)) return;
      if (origin.back) {
        if (dx <= 0) return;
        if (event.cancelable) event.preventDefault();
        origin.back();
        return;
      }
      // Rubrique absente de la barre (Mon compte, Souhaits dans la nouvelle
      // navigation) : pas de balayage.
      const visible = tabs();
      const index = visible.indexOf(origin.section);
      const next = index < 0 ? null : visible[index + (dx < 0 ? 1 : -1)];
      if (!next) return;
      if (event.cancelable) event.preventDefault();
      visitSection(next);
    },
    { passive: false },
  );
}
bindNavigationSwipes();
