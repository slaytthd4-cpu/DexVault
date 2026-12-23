/**
 * Dressing (demande d'Evan, 16 décembre 2026) : un seul endroit pour tout ce
 * qui se gagne et se choisit. Bouton « Dressing » de Mon compte (et ligne
 * « Dressing » des Paramètres). Deux parties :
 * Titres, cadres, thèmes communs au profil et à l’application, couvertures.
 * En haut, un aperçu qui change dès qu'on touche une case. Ce qui n'est pas
 * encore gagné est grisé avec un 🔒 et ce qu'il faut faire.
 * Le serveur décide de ce qui est gagné (server/rewards.cjs, mêmes
 * identifiants qu'ici) ; l'appli lui envoie les badges de collection qu'elle
 * a en ce moment (titres, extensions complétées).
 * Nouvelle récompense : grande fête pour un cadre ou un décor légendaire,
 * petite fenêtre en haut pour un titre ou une couverture.
 */
const DRESSING_TITLES = {
  dresseur: { name: "Dresseur", how: "" },
  "grand-collectionneur": {
    badge: "collector",
    name: "Grand collectionneur",
    how: "Badge Collectionneur Or",
  },
  encyclopediste: {
    badge: "encyclopedist",
    name: "Encyclopédiste",
    how: "Badge Pokédex Or",
  },
  "globe-trotteur": {
    badge: "explorer",
    name: "Globe-trotteur",
    how: "Badge Voyageur Or",
  },
  perfectionniste: {
    badge: "completist",
    name: "Perfectionniste",
    how: "Badge Complétiste Or",
  },
  "chasseur-de-tresors": {
    badge: "hunter",
    name: "Chasseur de trésors",
    how: "Badge Chasseur de raretés Or",
  },
  "archiviste-en-chef": {
    badge: "archivist",
    name: "Archiviste en chef",
    how: "Badge Archiviste Or",
  },
  "grand-argentier": {
    badge: "treasurer",
    name: "Grand argentier",
    how: "Badge Trésorier Or",
  },
  "bonne-etoile": {
    badge: "wishes",
    name: "Bonne étoile",
    how: "Badge Vœux exaucés Or",
  },
  "fidele-au-poste": { name: "Fidèle au poste", how: "Série de 14 jours" },
  inarretable: { name: "Inarrêtable", how: "Série de 30 jours" },
  "maniaque-du-rangement": {
    name: "Maniaque du rangement",
    how: "Badge secret",
    secret: true,
  },
  "double-vue": { name: "Double vue", how: "Badge secret", secret: true },
  "vieux-de-la-vieille": {
    name: "Vieux de la vieille",
    how: "Badge secret",
    secret: true,
  },
  "chercheur-d-or": {
    name: "Chercheur d’or",
    how: "Badge secret",
    secret: true,
  },
  insatiable: { name: "Insatiable", how: "Badge secret", secret: true },
};
const DRESSING_FRAMES = {
  "holo-bleu": { name: "Holo bleu", days: 7 },
  "holo-vert": { name: "Holo vert", days: 14 },
  "arc-en-ciel": { name: "Arc-en-ciel", days: 30 },
  "holo-or": { name: "Holo or", days: 60 },
  // Cadres dessinés par Evan (image découpée dans img/cadres/).
  "anneau-de-feu": { name: "Anneau de feu" },
  "ecailles-de-dragon": { name: "Écailles de dragon" },
  ombre: { name: "Ombre" },
  "or-royal": { name: "Or royal" },
  nebuleuse: { name: "Nébuleuse" },
  givre: { name: "Givre" },
  "couronne-de-fleurs": { name: "Couronne de fleurs" },
  foudre: { name: "Foudre" },
  vague: { name: "Vague" },
  prisme: { name: "Prisme", days: 100 },
  cosmos: { name: "Cosmos", days: 365 },
};
// Décors légendaires : fond et cinq légendaires de l'Accueil dans
// img/legende-<nom>/ (posés par css/themes-accueil.css).
const DRESSING_LEGENDS = {
  "legende-cosmos": {
    name: "Origine du cosmos",
    level: 20,
    jour: "img/legende-cosmos/fond-jour.webp?v=1",
    nuit: "img/legende-cosmos/fond-nuit.webp?v=1",
  },
  "legende-abysses": {
    name: "Sanctuaire des abysses",
    level: 40,
    jour: "img/legende-abysses/fond-jour.webp?v=1",
    nuit: "img/legende-abysses/fond-nuit.webp?v=1",
  },
  "legende-pilier": {
    name: "Pilier céleste",
    level: 60,
    jour: "img/legende-pilier/fond-jour.webp?v=1",
    nuit: "img/legende-pilier/fond-nuit.webp?v=1",
  },
  "legende-mew": {
    name: "Temple de Mew",
    level: 80,
    jour: "img/legende-mew/fond-jour.webp?v=1",
    nuit: "img/legende-mew/fond-nuit.webp?v=1",
  },
  "legende-hooh": {
    name: "Tour de Ho-Oh",
    level: 100,
    jour: "img/legende-hooh/fond-jour.webp?v=1",
    nuit: "img/legende-hooh/fond-nuit.webp?v=1",
  },
};
// Couvertures exclusives : bannières illustrées par Evan (noms dans
// binders/cover-options.js, images dans img/couvertures/), gagnées avec les
// extensions complétées.
const DRESSING_COVERS = {
  johto: 1,
  evoli: 2,
  cosmos: 3,
  spectres: 5,
  flammes: 10,
  hoenn: 20,
  kanto: 0,
  mewtwo: 0,
  dragons: 0,
  sinnoh: 0,
};
const DRESSING_API = "/api/recompenses";

// Badges de collection que le joueur a en ce moment : badges au niveau Or ou
// plus, badges secrets trouvés, extensions complétées.
function dressingBadges(metrics) {
  const out = [];
  for (const e of badgeEntries(metrics)) {
    if (e.kind === "family" && e.tier >= 2)
      out.push({ key: e.key, tier: e.tier });
    if (e.kind === "secret" && e.found) out.push({ key: e.key });
  }
  const sets = [...metrics.sets]
    .filter(([id, have]) => {
      const set = bySet.get(id);
      return set?.available && have >= set.available;
    })
    .slice(0, 25)
    .map(([id]) => ({ key: "s:" + id, tier: 3 }));
  return [...out, ...sets];
}

const Dressing = {
  data: null, // { unlocked, fresh, title, frame, decor, level, bestStreak, sets }
  loading: null,
  sent: "", // derniers badges envoyés
  queue: [],
  showing: false,
  announced: new Set(), // annonces déjà affichées pendant cette session
  pendingSeen: new Set(),
  flushingSeen: null,
  owner: null,
  generation: 0,
  scope() {
    const owner = Account.user?.id || null;
    if (owner !== this.owner) {
      this.owner = owner;
      this.generation++;
      this.data = this.loading = this.flushingSeen = null;
      if (typeof Boosters !== "undefined") {
        Boosters.data = null;
        Boosters.equipped = "dexvault";
        Boosters.visiting = null;
        Boosters.revision++;
        Boosters.paint();
      }
      this.sent = "";
      this.badgeProgress = null;
      this.queue = [];
      this.showing = false;
      this.announced.clear();
      this.pendingSeen.clear();
      this.cancelParty?.();
      document
        .querySelectorAll(".dv-party,.dv-pop,.dv-window")
        .forEach((el) => el.remove());
    }
    return this.generation;
  },

  async request(path = "", body) {
    const generation = this.scope();
    if (!this.owner) throw Error("Session expirée.");
    if (body && !Offline.canWrite()) throw Error(AUTH_OFFLINE);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(DRESSING_API + path, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          "X-DexVault-Account": this.owner,
          ...(body && {
            "Content-Type": "application/json",
            "X-CSRF-Token": Account.csrf,
          }),
        },
        ...(body && {
          method: "POST",
          body: JSON.stringify(body),
        }),
      });
      const result = await response.json();
      if (generation !== this.scope()) throw Error("Compte modifié.");
      if (!response.ok)
        throw Error(result.error || "La demande n’a pas abouti.");
      return result;
    } finally {
      clearTimeout(timeout);
    }
  },

  has(reward) {
    this.scope();
    return !!this.data?.unlocked.includes(reward);
  },
  titleName(id) {
    return Object.hasOwn(DRESSING_TITLES, id || "")
      ? DRESSING_TITLES[id].name
      : "";
  },

  // Relit l'état (le serveur range au passage ce qui vient d'être mérité).
  async load() {
    const generation = this.scope();
    if (!this.owner) return null;
    this.loading ||= this.request()
      .then((result) =>
        generation === this.scope() ? this.take(result) : null,
      )
      .finally(() => {
        if (generation === this.scope()) this.loading = null;
      });
    return this.loading;
  },
  // Envoie les badges de collection s'ils ont changé depuis la dernière fois.
  async report(force = false) {
    const generation = this.scope();
    if (!this.owner) return null;
    let badges;
    try {
      const metrics = myBadgeMetrics(state);
      badges = dressingBadges(metrics);
      this.badgeProgress = new Map();
      for (const family of BADGE_FAMILIES) {
        const value = metrics[family.metric];
        if (Number.isFinite(value))
          this.badgeProgress.set(family.id, [
            value,
            family.steps[2],
            family.id === "treasurer" ? "€" : family.unit[1],
          ]);
      }
    } catch {
      return this.load(); // catalogue en cours de chargement
    }
    const key = JSON.stringify(badges);
    if (!force && key === this.sent) return this.load();
    const result = await this.request("/badges", { badges });
    if (generation !== this.scope()) return null;
    this.sent = result.verified ? key : "";
    return this.take(result);
  },
  take(result) {
    if (!result) return this.data;
    this.data = result;
    for (const reward of result.fresh || [])
      if (!this.announced.has(reward) && !this.queue.includes(reward))
        this.queue.push(reward);
    this.flushSeen();
    this.next();
    return this.data;
  },
  // Réessayer les confirmations perdues sans rejouer les animations.
  flushSeen() {
    const generation = this.scope();
    if (this.flushingSeen || !this.pendingSeen.size || !this.owner) return;
    const rewards = [...this.pendingSeen];
    this.flushingSeen = this.request("/vu", { rewards })
      .then(() => {
        if (generation !== this.scope()) return;
        for (const reward of rewards) this.pendingSeen.delete(reward);
        return true;
      })
      .catch(() => false)
      .then((ok) => {
        if (generation !== this.scope()) return;
        this.flushingSeen = null;
        if (ok) this.flushSeen();
      });
  },
  // Au démarrage, une fois la collection là.
  start() {
    const generation = this.scope();
    setTimeout(() => {
      if (generation === this.scope()) this.report().catch(() => {});
    }, 6000);
  },

  // ---------- Annonces ----------
  next() {
    const generation = this.scope();
    if (this.showing || !this.queue.length) return;
    // L'intro, « Le nouveau DexVault », une fête, un booster ou « Nouvelle
    // carte ! » à l'écran : on attend.
    if (
      document.querySelector(
        "#intro, dialog[open] .nouveau-dexvault, .badge-party, .booster-stage, .celebrate",
      )
    ) {
      setTimeout(() => this.next(), 1500);
      return;
    }
    // Un cadre ou un décor a sa fête à lui. Les titres et les couvertures
    // gagnés d'un coup tiennent dans une seule annonce : à la file, elles
    // cachaient le haut de l'écran pendant de longues secondes.
    const festive = (reward) => /^(frame|decor):/.test(reward);
    const rewards = festive(this.queue[0])
      ? [this.queue.shift()]
      : this.queue.filter((reward) => !festive(reward));
    this.queue = this.queue.filter((reward) => !rewards.includes(reward));
    this.showing = true;
    for (const reward of rewards) this.announced.add(reward);
    const done = () => {
      if (generation !== this.scope()) return;
      this.showing = false;
      for (const reward of rewards) this.pendingSeen.add(reward);
      this.flushSeen();
      setTimeout(() => this.next(), 400);
    };
    if (festive(rewards[0])) this.party(...rewards[0].split(":"), done);
    else this.pop(rewards, done);
  },
  rewardName(kind, id) {
    if (kind === "title") return this.titleName(id);
    if (kind === "frame") return DRESSING_FRAMES[id]?.name || "";
    if (kind === "decor") return DRESSING_LEGENDS[id]?.name || "";
    if (kind === "cover") return coverPatterns[id] || "";
    return "";
  },
  // « Nouveau titre ! » pour un seul, « 3 nouveaux titres ! » pour plusieurs.
  popText(rewards) {
    const list = rewards.map((reward) => reward.split(":"));
    const titles = list.filter(([kind]) => kind === "title").length;
    const many = list.length > 1;
    const names = list.map(([kind, id]) => this.rewardName(kind, id));
    return {
      kind: titles ? "title" : "cover",
      title: !many
        ? titles
          ? "Nouveau titre !"
          : "Nouvelle couverture !"
        : titles === list.length
          ? `${list.length} nouveaux titres !`
          : titles
            ? `${list.length} nouvelles récompenses !`
            : `${list.length} nouvelles couvertures !`,
      detail:
        names.length > 2
          ? `${names[0]}, ${names[1]} et ${names.length - 2} autre${names.length > 3 ? "s" : ""}`
          : names.join(" et "),
    };
  },
  pop(rewards, done) {
    const { kind, title, detail } = this.popText(rewards);
    navigator.vibrate?.([30, 50, 30]);
    const host =
      [...document.querySelectorAll("dialog[open]:not(.filter-dock)")].pop() ||
      document.body;
    const box = document.createElement("button");
    box.type = "button";
    box.className = "badge-unlock dv-pop";
    box.setAttribute("role", "status");
    box.innerHTML = `<span class="dv-pop-icon" aria-hidden="true">${kind === "title" ? "🏆" : "📒"}</span><span><b></b><small></small></span>`;
    box.querySelector("b").textContent = title;
    box.querySelector("small").textContent = detail;
    box.onclick = () => {
      box.remove();
      this.open(kind === "title" ? "title" : "cover");
    };
    host.append(box);
    popBelowClose(box, host);
    setTimeout(() => box.classList.add("leaving"), 2800);
    setTimeout(() => {
      box.remove();
      done();
    }, 3200);
  },
  party(kind, id, done) {
    navigator.vibrate?.([40, 60, 40, 60, 90]);
    const confetti = Array.from(
      {
        length: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
          ? 0
          : 34,
      },
      (_, i) => {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
        const reach = 110 + Math.random() * 150;
        return `<i style="--x:${Math.round(Math.cos(angle) * reach)}px;--y:${Math.round(Math.sin(angle) * reach)}px;--r:${Math.round((Math.random() - 0.5) * 1080)}deg;--d:${Math.round(Math.random() * 120)}ms" class="c${i % 4}"></i>`;
      },
    ).join("");
    const me = Players.mine;
    const medal =
      kind === "frame"
        ? `<span class="cm-profile-avatar dv-frame dv-frame-${id} dv-party-avatar">${profileAvatar(me?.displayName || Account.user?.displayName || "", me?.avatarCardId, "big")}</span>`
        : `<span class="dv-party-decor" style="background-image:url('${this.decorImage(id)}')"></span>`;
    const layer = document.createElement("div");
    layer.className = "badge-party diamond dv-party";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-labelledby", "dv-party-name");
    layer.innerHTML = `<div class="badge-party-stage" aria-hidden="true">
        <span class="badge-party-rays"></span>
        <span class="badge-party-glow"></span>
        <span class="badge-party-wave"></span><span class="badge-party-wave late"></span>
        <span class="badge-party-medal">${medal}</span>
        <span class="badge-party-confetti">${confetti}</span>
      </div>
      <div class="glass badge-party-card">
        <span class="badge-party-tier">${esc(this.rewardName(kind, id))}</span>
        <h2 id="dv-party-name">${kind === "frame" ? "Nouveau cadre !" : "Thème légendaire !"}</h2>
        <div class="badge-party-actions">
          <button type="button" class="primary" data-wear>${kind === "frame" ? "Porter ce cadre" : "Utiliser ce thème"}</button>
          <button type="button" class="badge-party-later" data-close>Plus tard</button>
        </div>
      </div>`;
    const close = () => {
      if (layer.classList.contains("leaving")) return;
      this.cancelParty = null;
      document.removeEventListener("keydown", onKey);
      layer.classList.add("leaving");
      setTimeout(() => {
        layer.remove();
        done();
      }, 320);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    this.cancelParty = close;
    document.addEventListener("keydown", onKey);
    layer.querySelector("[data-close]").onclick = close;
    layer.querySelector("[data-wear]").onclick = async () => {
      close();
      try {
        await this.wear(kind, id);
        toast(kind === "frame" ? "Cadre porté" : "Thème changé");
      } catch (e) {
        toast(e.message, "warning");
      }
    };
    layer
      .querySelector(".badge-party-confetti")
      .addEventListener("animationend", (event) => event.target.remove());
    document.body.append(layer);
    layer.querySelector("[data-wear]").focus({ preventScroll: true });
  },

  // ---------- Profil ----------
  decorImage(id, night = Theme.night()) {
    if (DRESSING_LEGENDS[id])
      return night ? DRESSING_LEGENDS[id].nuit : DRESSING_LEGENDS[id].jour;
    return `img/entetes/${id}${night ? "-nuit" : ""}.webp`;
  },
  // Cadre et titre sur le haut d'un profil (le sien ou celui d'un autre).
  decorate(root, playerId, mine) {
    const generation = this.scope();
    const avatarAtStart = root.querySelector(".cm-profile-avatar");
    const paint = (look) => {
      if (
        generation !== this.scope() ||
        root.querySelector(".cm-profile-avatar") !== avatarAtStart
      )
        return;
      this.paintLook(root, look);
    };
    if (mine) {
      if (this.data) paint(this.data);
      this.load()
        .then((data) => data && paint(data))
        .catch(() => {});
      return;
    }
    if (!playerId) return;
    paint({});
    this.request("/joueur/" + encodeURIComponent(playerId))
      .then((look) => {
        paint(look);
      })
      .catch(() => {});
  },
  paintLook(root, look) {
    const avatar = root.querySelector(".cm-profile-avatar");
    if (!avatar?.isConnected) return;
    for (const c of [...avatar.classList])
      if (c.startsWith("dv-frame")) avatar.classList.remove(c);
    if (look.frame && DRESSING_FRAMES[look.frame])
      avatar.classList.add("dv-frame", "dv-frame-" + look.frame);
    root.querySelector(".dv-title")?.remove();
    const name = this.titleName(look.title);
    if (name) {
      const pill = document.createElement("p");
      pill.className = "dv-title";
      pill.textContent = name;
      root.querySelector(".cm-profile-name")?.after(pill);
    }
  },
  // Pastille 👁 (demande d'Evan, 20/12) : le haut de son profil tel que les
  // autres le voient, avec le titre, le cadre et le thème choisis en ce
  // moment dans la fenêtre (même pas encore portés).
  look() {
    // Sans profil de l'Espace Commu, le nom du compte suffit.
    const me = Players.mine || {
      id: Account.user?.id,
      displayName: Account.user?.displayName || "",
      followers: 0,
      following: 0,
    };
    const d = this.data || {};
    const pick = this.pick ?? this.worn();
    const look = {
      title: this.tab === "title" ? pick : d.title,
      frame: this.tab === "frame" ? pick : d.frame,
    };
    const theme =
      this.tab === "theme" ? this.shownTheme(pick) : Boosters.current();
    const host = $("#modalbody .dv-window");
    if (!host || host.querySelector(".dv-look")) return;
    const layer = document.createElement("div");
    layer.className = "dv-look";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-label", "Aperçu de mon profil");
    layer.style.backgroundImage = `url("${new URL(Boosters.preview(theme, document.documentElement.dataset.moment === "nuit"), document.baseURI).href}")`;
    layer.innerHTML = `<div class="cv-tete"><h2>Aperçu</h2><button type="button" class="cv-fermer" data-look-close aria-label="Fermer l’aperçu">✕</button></div>
      <div class="dv-look-profile" inert>${profileTopHtml(me, { coll: myCollectionStats() })}</div>`;
    host.append(layer);
    const profile = layer.querySelector(".dv-look-profile");
    this.paintLook(profile, look);
    if (typeof Levels !== "undefined") Levels.decorate(profile, me.id, false);
    const posts = profile.querySelector("[data-player-posts] b");
    if (!Players.mine) posts.textContent = "0";
    else
      Players.postCount(me.id)
        .then((count) => {
          if (posts.isConnected)
            posts.textContent = count.toLocaleString("fr-FR");
        })
        .catch(() => {});
    const close = () => {
      document.removeEventListener("keydown", onKey, true);
      layer.remove();
      host.querySelector("[data-dv-look]")?.focus({ preventScroll: true });
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    layer.querySelector("[data-look-close]").onclick = close;
    layer.querySelector("[data-look-close]").focus({ preventScroll: true });
  },
  async wear(kind, id) {
    const generation = this.scope();
    const result = await this.request("/porter", { kind, id });
    if (generation !== this.scope()) throw Error("Compte modifié.");
    this.take(result);
    if (kind === "decor" || kind === "theme") Boosters.accept(id);
    if (typeof redrawMyProfile === "function") redrawMyProfile();
  },

  // ---------- Fenêtre ----------
  // Un seul thème pour l’application et le profil.
  // pick : la case à montrer d'office (ce qu'on vient d'acheter).
  async open(tab = "title", pick = null) {
    this.scope();
    this.tab = tab;
    this.pick = pick;
    modal(`<div class="cv-fenetre dv-window">
      <div class="cv-tete"><h2>Personnaliser</h2><div class="dv-head-buttons"><button type="button" class="dv-eye" data-dv-look aria-label="Aperçu de mon profil"><span aria-hidden="true">👁</span>Voir</button><button type="button" class="cv-fermer" data-dv-close aria-label="Fermer">✕</button></div></div>
      <div class="dv-body"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></div>
    </div>`);
    const panel = $("#modalbody .dv-body");
    $("#modalbody [data-dv-close]").onclick = closeModal;
    $("#modalbody [data-dv-look]").onclick = () => this.look();
    try {
      await Promise.all([
        this.report(),
        Boosters.load(),
        Boutique.load().catch(() => null),
        Players.mine ? null : Players.loadMine(),
      ]);
    } catch (e) {
      const body = $("#modalbody .dv-body");
      if (body && body === panel) {
        body.innerHTML = `<p class="dv-error">${esc(e.message)}</p><button class="primary" type="button">Réessayer</button>`;
        body.querySelector("button").onclick = () => this.open(tab, pick);
      }
      return;
    }
    if (panel?.isConnected) this.draw();
  },
  // Décor montré derrière la fenêtre : un thème pas encore gagné reste une
  // surprise (comme le « ? » de la Boutique), on garde alors le thème actuel.
  shownTheme(id) {
    const won =
      ["dexvault", ...PLAYER_BANNERS].includes(id) ||
      (BOOSTER_THEMES[id]
        ? (Boosters.data?.themes || []).includes(id)
        : this.has("decor:" + id));
    return won ? id : Boosters.current();
  },
  // Ce qui est porté / utilisé en ce moment, pour l'onglet ouvert.
  worn() {
    const d = this.data || {};
    if (this.tab === "title") return d.title || "";
    if (this.tab === "frame") return d.frame || "";

    if (this.tab === "theme") return Boosters.current();
    return "";
  },
  // Une seule liste par onglet (demande d'Evan, 20/12) : ce qu'on a d'abord,
  // puis ce qui reste à débloquer, fermé par un cadenas.
  items() {
    const list = this.allItems();
    return [
      ...list.filter((it) => it.owned),
      ...list.filter((it) => !it.owned),
    ];
  },
  allItems() {
    if (this.tab === "title")
      return [
        { id: "", name: "Aucun", free: true },
        ...Object.entries(DRESSING_TITLES).map(([id, t]) => ({
          id,
          name:
            id === "dresseur" || this.has("title:" + id) || !t.secret
              ? t.name
              : "???",
          free: id === "dresseur",
          lock: t.how,
        })),
      ].map((it) => ({ ...it, owned: it.free || this.has("title:" + it.id) }));
    if (this.tab === "frame")
      return Object.entries(DRESSING_FRAMES).map(([id, f]) => ({
        id,
        name: f.name,
        owned: this.has("frame:" + id),
        lock: this.priceLabel("frame:" + id),
      }));
    if (this.tab === "theme") {
      const gained = Boosters.data?.themes || [];
      return [
        ...["dexvault", ...PLAYER_BANNERS].map((id) => ({
          id,
          name: Boosters.themeOf(id).name,
          owned: true,
        })),
        ...Object.entries(BOOSTER_THEMES).map(([id, t]) => ({
          id,
          name: t.name,
          owned: gained.includes(id),
          lock: "Booster",
        })),
        ...Object.entries(DRESSING_LEGENDS).map(([id, t]) => ({
          id,
          name: t.name,
          owned: this.has("decor:" + id),
          lock: "Niv. " + t.level,
          legend: true,
        })),
      ];
    }
    return Object.keys(DRESSING_COVERS).map((id) => ({
      id,
      name: coverPatterns[id],
      owned: this.has("cover:" + id),
      lock: this.priceLabel("cover:" + id),
    }));
  },
  thumb(it) {
    if (this.tab === "frame") {
      const me = Players.mine || {};
      return `<span class="cm-profile-avatar dv-frame dv-frame-${it.id} dv-ring">${profileAvatar(me.displayName || Account.user?.displayName || "", me.avatarCardId, "small")}</span>`;
    }
    if (this.tab === "theme") {
      // DexVault change de salle à chaque rubrique : sa vignette en montre
      // quatre, pour ne pas ressembler au Grand hall.
      if (it.id === "dexvault")
        return `<span class="dv-thumb dv-thumb-salles">${["hall", "classeurs", "souhaits", "jardin"].map((id) => `<i style="background-image:url('${Boosters.preview(id)}')"></i>`).join("")}</span>`;
      // Une salle se reconnaît à son comptoir, en haut de l'image.
      const room = PLAYER_BANNERS.includes(it.id) && it.id !== "jardin";
      return `<span class="dv-thumb${room ? " dv-thumb-salle" : ""}" style="background-image:url('${Boosters.preview(it.id)}')"></span>`;
    }
    return `<span class="dv-cover" data-pattern="${it.id}"></span>`;
  },
  preview() {
    const me = Players.mine || {};
    const name = me.displayName || Account.user?.displayName || "";
    const id = this.pick ?? this.defaultPick();
    const d = this.data || {};
    if (this.tab !== "cover") {
      const frame = this.tab === "frame" ? id : d.frame;
      const title = this.tab === "title" ? id : d.title;
      const hidden =
        DRESSING_TITLES[title]?.secret && !this.has("title:" + title);
      const label = hidden ? "Titre secret" : this.titleName(title);
      return `<div class="dv-preview" data-profile>
        <span class="dv-mode">${this.pick != null && id !== this.worn() ? "Aperçu" : "Mon profil"}</span>
        <div class="dv-preview-card">
          <span class="cm-profile-avatar${frame ? ` dv-frame dv-frame-${frame}` : ""}">${profileAvatar(name, me.avatarCardId, "big")}</span>
          <div><b>${esc(name)}</b>${label ? `<p class="dv-title">${esc(label)}</p>` : ""}</div>
        </div>
      </div>`;
    }
    // La couverture sur une vraie tuile de classeur (la même que dans la
    // Boutique), nom et cartes en bas, l'illustration bien visible.
    return `<div class="dv-preview dv-preview-cover" style="background-image:url('${this.decorImage("classeurs-salle")}')">
      ${Boutique.coverPreview(id)}
    </div>`;
  },
  // Case choisie d'office : ce qui est porté, ou pour les couvertures (rien
  // n'est « porté ») la première qu'on a, pour voir l'aperçu et son bouton.
  defaultPick() {
    const worn = this.worn();
    if (this.tab !== "cover") return worn;
    const items = this.items();
    return (items.find((it) => it.owned) || items[0])?.id ?? worn;
  },
  // Case d'un titre : la pastille, et sous cadenas ce qu'il reste à faire.
  titleTile(it) {
    const pill = `<span class="dv-title">${esc(it.name)}</span>`;
    if (it.owned) return pill;
    const progress = this.progress(it);
    if (!progress)
      return `${pill}<span class="dv-title-need"><b aria-hidden="true">🔒</b>${esc(it.lock || "")}</span>`;
    const [value, max, unit] = progress;
    const short =
      unit === "jours consécutifs" ? " j" : unit === "€" ? " €" : "";
    return `${pill}<span class="dv-title-need"><b aria-hidden="true">🔒</b>${Math.min(value, max).toLocaleString("fr-FR")} / ${max.toLocaleString("fr-FR")}${short}</span><progress aria-label="${esc(it.name)} · ${esc(unit)}" value="${value}" max="${max}"></progress>`;
  },
  // Sur l'image d'une case pas encore gagnée. Cadres et couvertures restent
  // en couleur (comme dans la Boutique), leur prix est sous le nom ; un thème
  // de booster est caché derrière un « ? » flouté, comme dans la Boutique.
  lockHtml(it) {
    if (it.owned || this.tab === "frame" || this.tab === "cover") return "";
    if (this.tab === "theme" && !it.legend)
      return `<span class="dv-lock dv-mystery" aria-hidden="true"><b>?</b></span>`;
    return `<span class="dv-lock"><b aria-hidden="true">🔒</b>${this.progress(it) ? "" : esc(it.lock || "")}</span>`;
  },
  // Prix sous le nom, au même endroit que dans la Boutique.
  priceTag(it) {
    if (it.owned || (this.tab !== "frame" && this.tab !== "cover")) return "";
    return `<small class="bq-price"><b aria-hidden="true">🔒</b>${coinIcon()}${esc(it.lock || "")}</small>`;
  },
  progress(it) {
    if (!it || it.owned) return null;
    const goal =
      this.tab === "title"
        ? { "fidele-au-poste": 14, inarretable: 30 }[it.id]
        : null;
    if (goal) return [this.data?.currentStreak ?? 0, goal, "jours consécutifs"];
    if (this.tab === "title")
      return this.badgeProgress?.get(DRESSING_TITLES[it.id]?.badge) ?? null;
    if (this.tab === "theme" && it.legend)
      return [this.data?.level ?? 1, DRESSING_LEGENDS[it.id].level, "niveaux"];
    return null;
  },
  meter(it) {
    const progress = this.progress(it);
    if (!progress) return "";
    const [value, max, unit] = progress;
    return `<small>${value} / ${max} ${unit === "jours consécutifs" ? "j" : unit === "extensions" ? "ext." : unit === "niveaux" ? "niv." : esc(unit)}</small><progress aria-label="${esc(it.name)} · ${unit}" value="${value}" max="${max}"></progress>`;
  },
  draw() {
    const body = $("#modalbody .dv-body");
    if (!body) return;
    const active = document.activeElement;
    const focusKey = active?.hasAttribute("data-dv-tab") ? "data-dv-tab" : "";
    const tabs = [
      ["title", "Titres"],
      ["frame", "Cadres"],
      ["theme", "Thèmes"],
      ["cover", "Couvertures"],
    ];
    const worn = this.worn();
    const pick = this.pick ?? this.defaultPick();
    const items = this.items();
    const chosen = items.find((it) => it.id === pick);

    const banner =
      this.tab === "theme" ? this.shownTheme(pick) : Boosters.current();
    const shell = body.closest(".dv-window");
    shell.style.setProperty(
      "--dv-day",
      `url("${new URL(Boosters.preview(banner, false), document.baseURI).href}")`,
    );
    shell.style.setProperty(
      "--dv-night",
      `url("${new URL(Boosters.preview(banner, true), document.baseURI).href}")`,
    );
    const count = items.filter((it) => it.id && it.owned).length;
    const total = items.filter((it) => it.id).length;
    const heading = {
      frame: "Mes cadres",
      title: "Mes titres",

      theme: "Mes thèmes",
      cover: "Mes couvertures",
    }[this.tab];
    const packs =
      this.tab === "theme"
        ? (Boosters.data?.closed || [])
            .map(
              (b) =>
                `<button type="button" class="dv-item dv-pack" data-dv-booster="${esc(b.reason)}">${Boosters.pack("thumb")}<span>À ouvrir</span></button>`,
            )
            .join("")
        : "";
    body.innerHTML = `${this.preview()}
      <div class="dv-sheet">      <div class="dv-tabs" role="tablist">${tabs
        .map(
          ([key, label]) =>
            `<button type="button" role="tab" data-dv-tab="${key}" aria-selected="${this.tab === key}">${label}</button>`,
        )
        .join("")}</div>
      <div class="dv-list"><div class="dv-summary"><strong>${heading}</strong><span>${count} / ${total}</span></div>
      <div class="dv-grid dv-grid-${this.tab}${this.tab === "title" ? " dv-grid-titles" : ""}">${packs}${items
        .map(
          (
            it,
          ) => `<button type="button" class="dv-item${it.owned ? "" : " locked"}${it.id === worn ? " on" : ""}${it.id === pick ? " picked" : ""}" data-dv-item="${esc(it.id)}" aria-pressed="${it.id === pick}">
            ${
              this.tab === "title"
                ? this.titleTile(it)
                : `<span class="dv-pic">${this.thumb(it)}${this.lockHtml(it)}</span>
            <span class="dv-name">${esc(it.name)}</span>
            ${this.priceTag(it)}${this.meter(it)}`
            }
          </button>`,
        )
        .join("")}</div></div>
      <div class="dv-detail" aria-live="polite">${chosen ? `<strong>${esc(chosen.name)}</strong>` : ""}${this.actionHtml(chosen, worn)}${this.pick != null && this.pick !== this.defaultPick() ? '<button type="button" class="cv-verre-bouton" data-dv-reset>Annuler</button>' : ""}</div></div>`;
    const reset = body.querySelector("[data-dv-reset]");
    if (reset)
      reset.onclick = () => {
        this.pick = null;
        this.draw();
      };
    body.querySelectorAll("[data-dv-tab]").forEach(
      (b) =>
        (b.onclick = () => {
          this.tab = b.dataset.dvTab;
          this.pick = null;
          this.draw();
        }),
    );
    body.querySelectorAll("[data-dv-item]").forEach(
      (b) =>
        (b.onclick = () => {
          this.pick = b.dataset.dvItem;
          const scroll = b.closest(".dv-grid").scrollTop;
          this.draw();
          body.querySelector(".dv-grid").scrollTop = scroll;
          body.querySelector(".picked")?.focus({ preventScroll: true });
        }),
    );
    body.querySelectorAll("[data-dv-booster]").forEach(
      (b) =>
        (b.onclick = () => {
          const booster = Boosters.data?.closed.find(
            (x) => x.reason === b.dataset.dvBooster,
          );
          closeModal();
          if (booster) Boosters.open(booster);
        }),
    );
    const replay = body.querySelector("[data-dv-replay]");
    if (replay)
      replay.onclick = () => {
        closeModal();
        Boosters.open({ reason: "revoir" }, replay.dataset.dvReplay);
      };
    const action = body.querySelector("[data-dv-action]");
    if (action) action.onclick = () => this.act(chosen);
    const shop = body.querySelector("[data-dv-shop]");
    if (shop)
      shop.onclick = () => {
        const item = shop.dataset.dvShop;
        Boutique.open(item === "booster" ? "booster" : this.tab, item);
      };
    if (focusKey)
      [...body.querySelectorAll("[" + focusKey + "]")]
        .find((b) => b.getAttribute(focusKey) === active.getAttribute(focusKey))
        ?.focus({ preventScroll: true });
  },
  actionHtml(chosen, worn) {
    if (!chosen) return "";
    const progress = this.progress(chosen);
    if (progress) {
      const [value, max, unit] = progress;
      const remaining = Math.max(0, max - value);
      const text =
        unit === "jours consécutifs"
          ? `Encore ${remaining} ${remaining === 1 ? "jour" : "jours"} de suite avec au moins un objectif réussi.`
          : this.needText(chosen);
      return `<p class="dv-need">${esc(text)}</p>${this.meter(chosen)}`;
    }
    if (!chosen.owned && (this.tab === "frame" || this.tab === "cover")) {
      const item = this.tab + ":" + chosen.id;
      return `<div class="dv-actions"><button type="button" class="cv-blanc" data-dv-shop="${esc(item)}">${coinIcon()}${this.priceLabel(item) === "Boutique" ? "Boutique" : "Acheter · " + esc(this.priceLabel(item))}</button></div>`;
    }
    if (!chosen.owned && this.tab === "theme" && !chosen.legend)
      return `<p class="dv-need">${esc(this.needText(chosen))}</p><div class="dv-actions"><button type="button" class="cv-blanc" data-dv-shop="booster">${coinIcon()}Acheter un booster</button></div>`;
    if (!chosen.owned)
      return `<p class="dv-need">🔒 ${esc(this.needText(chosen))}</p>`;
    if (this.tab === "cover") {
      const binders = state.binders || [];
      if (!binders.length)
        return `<p class="dv-need">Crée d’abord un classeur</p>`;
      return `<div class="dv-actions">
        <select id="dv-binder" aria-label="Classeur">${binders.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select>
        <button type="button" class="cv-blanc" data-dv-action>Mettre sur ce classeur</button>
      </div>`;
    }
    const replay =
      this.tab === "theme" && BOOSTER_THEMES[chosen.id]?.video
        ? `<button type="button" class="dv-replay" data-dv-replay="${esc(chosen.id)}" aria-label="Revoir l’ouverture de ${esc(chosen.name)}">▶</button>`
        : "";
    if (chosen.id === worn)
      return `<div class="dv-actions"><p class="dv-worn">✓ ${this.tab === "theme" ? "Thème utilisé" : "Porté en ce moment"}</p>${replay}</div>`;
    return `<div class="dv-actions"><button type="button" class="cv-blanc" data-dv-action>${this.tab === "theme" ? "Utiliser ce thème" : "Équiper"}</button>${replay}</div>`;
  },
  needText(it) {
    if (this.tab === "title") return DRESSING_TITLES[it.id]?.how || "";
    if (it.legend) return `Niveau ${DRESSING_LEGENDS[it.id].level}`;
    if (this.tab === "theme") return "À gagner dans un booster";
    return "Dans la Boutique";
  },
  // Prix d'un cadre ou d'une couverture (Boutique, lu sur le serveur).
  priceLabel(item) {
    const price = Boutique.data?.items.find((it) => it.item === item)?.price;
    return price ? price.toLocaleString("fr-FR") : "Boutique";
  },
  async act(chosen) {
    const button = $("#modalbody [data-dv-action]");
    if (button) button.disabled = true;
    try {
      if (this.tab === "theme") {
        await Boosters.use(chosen.id);
        toast(`Thème ${chosen.name} appliqué`);
      } else if (this.tab === "cover") {
        const id = $("#dv-binder").value;
        const done = await CollectionSync.change(() => {
          const binder = state.binders.find((b) => b.id === id);
          if (!binder) throw Error("Classeur introuvable.");
          // L'illustration se pose par-dessus l'effet déjà choisi.
          const { color, effect } = coverLayers(binder.cover);
          binder.cover = { color, pattern: effect, art: chosen.id };
        });
        if (!done) return;
        toast("Couverture posée");
      } else {
        await this.wear(this.tab, chosen.id || null);
        toast(
          this.tab === "title"
            ? chosen.id
              ? "Titre porté"
              : "Titre retiré"
            : this.tab === "frame"
              ? "Cadre porté"
              : "Thème changé",
        );
      }
      this.pick = null;
      this.draw();
    } catch (e) {
      toast(e.message, "warning");
    } finally {
      if (button?.isConnected) button.disabled = false;
    }
  },
  // Couvertures exclusives gagnées (fenêtre d'un classeur).
  covers() {
    return Object.keys(DRESSING_COVERS).filter((id) => this.has("cover:" + id));
  },
};

window.addEventListener("online", () => {
  Dressing.flushSeen();
  if (Dressing.owner) Boosters.refreshTheme().catch(() => {});
  if (Dressing.owner) Dressing.report(true).catch(() => {});
});
