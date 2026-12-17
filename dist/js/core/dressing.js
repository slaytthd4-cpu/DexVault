/**
 * Dressing (demande d'Evan, 16 décembre 2026) : un seul endroit pour tout ce
 * qui se gagne et se choisit. Bouton « Dressing » de Mon compte (et ligne
 * « Dressing » des Paramètres). Deux parties :
 *  - Mon profil : Titre (sous le pseudo), Cadre (autour de la photo), Décor
 *    (derrière le profil, les 10 décors de base + 5 légendaires) ;
 *  - Mon appli : Thèmes (gagnés dans les boosters, core/boosters.js) et
 *    Couvertures exclusives des classeurs.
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
  prisme: { name: "Prisme", days: 100 },
  cosmos: { name: "Cosmos", days: 365 },
};
// Décors légendaires : images provisoires (fonds des thèmes) en attendant
// celles d'Evan.
const DRESSING_LEGENDS = {
  "legende-cosmos": {
    name: "Origine du cosmos",
    level: 20,
    jour: "img/espace/fond-jour.webp?v=1",
    nuit: "img/espace/fond-nuit.webp?v=1",
  },
  "legende-abysses": {
    name: "Sanctuaire des abysses",
    level: 40,
    jour: "img/ocean/fond-jour.webp?v=1",
    nuit: "img/ocean/fond-nuit.webp?v=1",
  },
  "legende-pilier": {
    name: "Pilier céleste",
    level: 60,
    jour: "img/dragon/fond-jour.webp?v=1",
    nuit: "img/dragon/fond-nuit.webp?v=1",
  },
  "legende-mew": {
    name: "Temple de Mew",
    level: 80,
    jour: "img/cerisiers/fond-jour.webp?v=1",
    nuit: "img/cerisiers/fond-nuit.webp?v=1",
  },
  "legende-hooh": {
    name: "Tour de Ho-Oh",
    level: 100,
    jour: "img/volcan/fond-jour.webp?v=1",
    nuit: "img/volcan/fond-nuit.webp?v=1",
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
    if (document.querySelector(".badge-party, .booster-stage")) {
      setTimeout(() => this.next(), 1500);
      return;
    }
    const reward = this.queue.shift();
    this.showing = true;
    this.announced.add(reward);
    const done = () => {
      if (generation !== this.scope()) return;
      this.showing = false;
      this.pendingSeen.add(reward);
      this.flushSeen();
      setTimeout(() => this.next(), 400);
    };
    const [kind, id] = reward.split(":");
    if (kind === "frame" || kind === "decor") this.party(kind, id, done);
    else this.pop(kind, id, done);
  },
  rewardName(kind, id) {
    if (kind === "title") return this.titleName(id);
    if (kind === "frame") return DRESSING_FRAMES[id]?.name || "";
    if (kind === "decor") return DRESSING_LEGENDS[id]?.name || "";
    if (kind === "cover") return coverPatterns[id] || "";
    return "";
  },
  pop(kind, id, done) {
    navigator.vibrate?.([30, 50, 30]);
    const host =
      [...document.querySelectorAll("dialog[open]")].pop() || document.body;
    const box = document.createElement("button");
    box.type = "button";
    box.className = "badge-unlock dv-pop";
    box.setAttribute("role", "status");
    box.innerHTML = `<span class="dv-pop-icon" aria-hidden="true">${kind === "title" ? "🏆" : "📒"}</span><span><b></b><small></small></span>`;
    box.querySelector("b").textContent =
      kind === "title" ? "Nouveau titre !" : "Nouvelle couverture !";
    box.querySelector("small").textContent = this.rewardName(kind, id);
    box.onclick = () => {
      box.remove();
      this.open(kind === "title" ? "title" : "cover");
    };
    host.append(box);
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
        <h2 id="dv-party-name">${kind === "frame" ? "Nouveau cadre !" : "Décor légendaire !"}</h2>
        <div class="badge-party-actions">
          <button type="button" class="primary" data-wear>${kind === "frame" ? "Porter ce cadre" : "Mettre ce décor"}</button>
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
        toast(kind === "frame" ? "Cadre porté" : "Décor changé");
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
  async wear(kind, id) {
    this.take(await this.request("/porter", { kind, id }));
    if (kind === "decor" && Players.mine) Players.mine.banner = id;
    if (typeof redrawMyProfile === "function") redrawMyProfile();
  },

  // ---------- Fenêtre ----------
  // part : « title », « frame », « decor », « theme » ou « cover ».
  async open(tab = "title") {
    this.scope();
    this.filter = "all";
    this.tab = tab;
    this.pick = null;
    modal(`<div class="cv-fenetre dv-window">
      <div class="cv-tete"><button type="button" class="cv-fermer" data-dv-light aria-label="Inverser le mode jour ou nuit de l’aperçu" aria-pressed="false"></button><h2>Dressing</h2><button type="button" class="cv-fermer" data-dv-close aria-label="Fermer">✕</button></div>
      <div class="dv-body"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></div>
    </div>`);
    const panel = $("#modalbody .dv-body");
    $("#modalbody [data-dv-close]").onclick = closeModal;
    const light = $("#modalbody [data-dv-light]");
    light.onclick = () => {
      const reversed = panel
        .closest(".dv-window")
        .classList.toggle("dv-reverse");
      light.setAttribute("aria-pressed", String(reversed));
    };
    try {
      await Promise.all([
        this.report(),
        Boosters.load(),
        Players.mine ? null : Players.loadMine(),
      ]);
    } catch (e) {
      const body = $("#modalbody .dv-body");
      if (body && body === panel) {
        body.innerHTML = `<p class="dv-error">${esc(e.message)}</p><button class="primary" type="button">Réessayer</button>`;
        body.querySelector("button").onclick = () => this.open(tab);
      }
      return;
    }
    if (panel?.isConnected) this.draw();
  },
  part() {
    return ["theme", "cover"].includes(this.tab) ? "appli" : "profil";
  },
  // Ce qui est porté / utilisé en ce moment, pour l'onglet ouvert.
  worn() {
    const d = this.data || {};
    if (this.tab === "title") return d.title || "";
    if (this.tab === "frame") return d.frame || "";
    if (this.tab === "decor") return d.decor || Players.mine?.banner || "";
    if (this.tab === "theme") return Boosters.current();
    return "";
  },
  items() {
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
      ]
        .map((it) => ({ ...it, owned: it.free || this.has("title:" + it.id) }))
        .sort((a, b) => b.owned - a.owned);
    if (this.tab === "frame")
      return Object.entries(DRESSING_FRAMES).map(([id, f]) => ({
        id,
        name: f.name,
        owned: this.has("frame:" + id),
        lock: `Série ${f.days} j`,
      }));
    if (this.tab === "decor")
      return [
        ...PLAYER_BANNERS.map((id) => ({
          id,
          name:
            (typeof PREMIER_LANCEMENT_DECORS === "object" &&
              PREMIER_LANCEMENT_DECORS[id]) ||
            id,
          owned: true,
        })),
        ...Object.entries(DRESSING_LEGENDS).map(([id, l]) => ({
          id,
          name: l.name,
          owned: this.has("decor:" + id),
          lock: `Niv. ${l.level}`,
          legend: true,
        })),
      ];
    if (this.tab === "theme") {
      const gained = Boosters.data?.themes || [];
      return [
        { id: "dexvault", name: BOOSTER_BASE.name, owned: true },
        ...Object.keys(BOOSTER_THEMES).map((id) => ({
          id,
          name: BOOSTER_THEMES[id].name,
          owned: gained.includes(id) || Boosters.tester(),
          lock: "Booster",
        })),
      ];
    }
    return Object.entries(DRESSING_COVERS).map(([id, sets]) => ({
      id,
      name: coverPatterns[id],
      owned: this.has("cover:" + id),
      lock: `${sets} ext.`,
    }));
  },
  thumb(it) {
    if (this.tab === "title")
      return `<span class="dv-title dv-title-chip">${esc(it.name)}</span>`;
    if (this.tab === "frame") {
      const me = Players.mine || {};
      return `<span class="cm-profile-avatar dv-frame dv-frame-${it.id} dv-ring">${profileAvatar(me.displayName || Account.user?.displayName || "", me.avatarCardId, "small")}</span>`;
    }
    if (this.tab === "decor")
      return `<span class="dv-thumb" style="background-image:url('${this.decorImage(it.id)}')"></span>`;
    if (this.tab === "theme")
      return `<span class="dv-thumb" style="background-image:url('${Boosters.preview(it.id)}')"></span>`;
    return `<span class="dv-cover" data-pattern="${it.id}"></span>`;
  },
  preview() {
    const me = Players.mine || {};
    const id = this.pick ?? this.worn();
    const d = this.data || {};
    if (this.part() === "profil") {
      const decor =
        this.tab === "decor" ? id : d.decor || me.banner || "jardin";
      const frame = this.tab === "frame" ? id : d.frame;
      const title = this.tab === "title" ? id : d.title;
      const hidden =
        DRESSING_TITLES[title]?.secret && !this.has("title:" + title);
      const label = hidden ? "Titre secret" : this.titleName(title);
      return `<div class="dv-preview" data-profile>
        ${decor === "jardin" ? '<img class="dv-mew" src="img/espace/accueil-mew.webp" alt="">' : ""}
        <span class="dv-mode">${this.pick != null && id !== this.worn() ? "Aperçu" : "Mon profil"}</span>
        <div class="dv-preview-card">
          <span class="cm-profile-avatar${frame ? ` dv-frame dv-frame-${frame}` : ""}">${profileAvatar(me.displayName || "", me.avatarCardId, "big")}</span>
          <div><b>${esc(me.displayName || "")}</b>${label ? `<p class="dv-title">${esc(label)}</p>` : ""}</div>
        </div>
      </div>`;
    }
    if (this.tab === "theme")
      return `<div class="dv-preview" style="background-image:url('${Boosters.preview(id)}')"><span class="dv-preview-name">${esc(Boosters.themeOf(id)?.name || "")}</span></div>`;
    const cover = id || Object.keys(DRESSING_COVERS)[0];
    return `<div class="dv-preview dv-preview-cover" style="background-image:url('${this.decorImage("classeurs-salle")}')">
      <span class="dv-cover dv-cover-big" data-pattern="${cover}"><b>${esc(coverPatterns[cover] || "")}</b></span>
    </div>`;
  },
  progress(it) {
    if (!it || it.owned) return null;
    const goal =
      this.tab === "frame"
        ? DRESSING_FRAMES[it.id]?.days
        : this.tab === "title"
          ? { "fidele-au-poste": 14, inarretable: 30 }[it.id]
          : null;
    if (goal) return [this.data?.currentStreak ?? 0, goal, "jours consécutifs"];
    if (this.tab === "title")
      return this.badgeProgress?.get(DRESSING_TITLES[it.id]?.badge) ?? null;
    if (this.tab === "decor" && it.legend)
      return [this.data?.level ?? 1, DRESSING_LEGENDS[it.id].level, "niveaux"];
    if (this.tab === "cover")
      return [this.data?.sets ?? 0, DRESSING_COVERS[it.id], "extensions"];
    return null;
  },
  meter(it) {
    const progress = this.progress(it);
    if (!progress) return "";
    const [value, max, unit] = progress;
    return `<small>${value} / ${max} ${unit === "jours consécutifs" ? "j" : unit === "extensions" ? "ext." : unit === "niveaux" ? "niv." : esc(unit)}</small><progress aria-label="${esc(it.name)} · ${unit}" value="${value}" max="${max}"></progress>`;
  },
  matches(it) {
    return this.filter === "owned"
      ? it.owned
      : this.filter === "locked"
        ? !it.owned
        : true;
  },
  draw() {
    const body = $("#modalbody .dv-body");
    if (!body) return;
    const active = document.activeElement;
    const focusKey = ["data-dv-tab", "data-dv-part", "data-dv-filter"].find(
      (key) => active?.hasAttribute(key),
    );
    const part = this.part();
    const tabs =
      part === "profil"
        ? [
            ["title", "Titre"],
            ["frame", "Cadre"],
            ["decor", "Décor"],
          ]
        : [
            ["theme", "Thèmes"],
            ["cover", "Couvertures"],
          ];
    const worn = this.worn();
    const pick = this.pick ?? worn;
    const items = this.items();
    const visible = items.filter((it) => this.matches(it));
    const chosen = visible.find((it) => it.id === pick);

    const decor =
      this.tab === "decor" ? pick : this.data?.decor || Players.mine?.banner;
    const banner =
      PLAYER_BANNERS.includes(decor) || Object.hasOwn(DRESSING_LEGENDS, decor)
        ? decor
        : "jardin";
    const shell = body.closest(".dv-window");
    shell.style.setProperty(
      "--dv-day",
      `url("${new URL(this.decorImage(banner, false), document.baseURI).href}")`,
    );
    shell.style.setProperty(
      "--dv-night",
      `url("${new URL(this.decorImage(banner, true), document.baseURI).href}")`,
    );
    const count = items.filter((it) => it.id && it.owned).length;
    const total = items.filter((it) => it.id).length;
    const heading = {
      frame: "Mes cadres",
      title: "Mes titres",
      decor: "Mes décors",
      theme: "Mes thèmes",
      cover: "Mes couvertures",
    }[this.tab];
    const packs =
      this.tab === "theme" && this.filter === "all"
        ? (Boosters.data?.closed || [])
            .map(
              (b) =>
                `<button type="button" class="dv-item dv-pack" data-dv-booster="${esc(b.reason)}">${Boosters.pack("thumb")}<span>À ouvrir</span></button>`,
            )
            .join("")
        : "";
    body.innerHTML = `${this.preview()}
      <div class="dv-sheet"><div class="dv-parts" role="tablist" aria-label="Dressing">
        <button type="button" role="tab" data-dv-part="title" aria-selected="${part === "profil"}">Mon profil</button>
        <button type="button" role="tab" data-dv-part="theme" aria-selected="${part === "appli"}">Mon appli</button>
      </div>
      <div class="dv-tabs" role="tablist">${tabs
        .map(
          ([key, label]) =>
            `<button type="button" role="tab" data-dv-tab="${key}" aria-selected="${this.tab === key}">${label}</button>`,
        )
        .join("")}</div>
      <div class="dv-summary"><strong>${heading}</strong><span>${count} / ${total}</span></div>
      <div class="dv-filters" role="group" aria-label="Filtrer les récompenses">${[
        ["all", "Tous"],
        ["owned", "Obtenus"],
        ["locked", "À débloquer"],
      ]
        .map(
          ([key, label]) =>
            `<button type="button" data-dv-filter="${key}" aria-pressed="${this.filter === key}">${label}</button>`,
        )
        .join("")}</div>
      ${visible.length ? "" : '<p class="dv-empty">Aucun élément pour ce filtre.</p>'}
      <div class="dv-grid${this.tab === "title" ? " dv-grid-titles" : ""}">${packs}${visible
        .map(
          (
            it,
          ) => `<button type="button" class="dv-item${it.owned ? "" : " locked"}${it.id === worn ? " on" : ""}${it.id === pick ? " picked" : ""}" data-dv-item="${esc(it.id)}" aria-pressed="${it.id === pick}">
            <span class="dv-pic">${this.thumb(it)}${it.owned ? "" : `<span class="dv-lock"><b aria-hidden="true">🔒</b>${this.progress(it) ? "" : esc(it.lock || "")}</span>`}</span>
            ${this.tab === "title" ? "" : `<span class="dv-name">${esc(it.name)}</span>`}
            ${this.meter(it)}
          </button>`,
        )
        .join("")}</div>
      <div class="dv-detail" aria-live="polite">${chosen ? `<strong>${esc(chosen.name)}</strong>` : ""}${this.actionHtml(chosen, worn)}
      ${this.pick != null && this.pick !== worn ? '<button type="button" data-dv-reset>Réinitialiser</button>' : ""}</div></div>`;
    body.querySelectorAll("[data-dv-filter]").forEach(
      (b) =>
        (b.onclick = () => {
          this.filter = b.dataset.dvFilter;
          this.pick =
            items.find((it) => it.id === pick && this.matches(it))?.id ??
            items.find((it) => this.matches(it))?.id ??
            null;
          this.draw();
        }),
    );
    const reset = body.querySelector("[data-dv-reset]");
    if (reset)
      reset.onclick = () => {
        this.pick = null;
        this.filter = "all";
        this.draw();
      };
    body.querySelectorAll("[data-dv-part]").forEach(
      (b) =>
        (b.onclick = () => {
          if (b.getAttribute("aria-selected") === "true") return;
          this.filter = "all";
          this.tab = b.dataset.dvPart;
          this.pick = null;
          this.draw();
        }),
    );
    body.querySelectorAll("[data-dv-tab]").forEach(
      (b) =>
        (b.onclick = () => {
          this.filter = "all";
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
    if (!chosen.owned)
      return `<p class="dv-need">🔒 ${esc(this.needText(chosen))}</p>`;
    if (this.tab === "cover") {
      const binders = state.binders || [];
      if (!binders.length)
        return `<p class="dv-need">Crée d’abord un classeur</p>`;
      return `<div class="dv-actions">
        <select id="dv-binder" aria-label="Classeur">${binders.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select>
        <button type="button" class="primary" data-dv-action>Mettre sur ce classeur</button>
      </div>`;
    }
    const replay =
      this.tab === "theme" && BOOSTER_THEMES[chosen.id]?.video
        ? `<button type="button" class="dv-replay" data-dv-replay="${esc(chosen.id)}" aria-label="Revoir l’ouverture de ${esc(chosen.name)}">▶</button>`
        : "";
    if (chosen.id === worn)
      return `<div class="dv-actions"><p class="dv-worn">✓ ${this.tab === "theme" ? "Thème utilisé" : "Porté en ce moment"}</p>${replay}</div>`;
    return `<div class="dv-actions"><button type="button" class="primary" data-dv-action>${this.tab === "theme" ? "Utiliser ce thème" : "Équiper"}</button>${replay}</div>`;
  },
  needText(it) {
    if (this.tab === "title") return DRESSING_TITLES[it.id]?.how || "";
    if (this.tab === "frame")
      return `Série de ${DRESSING_FRAMES[it.id].days} jours d’affilée`;
    if (this.tab === "decor") return `Niveau ${DRESSING_LEGENDS[it.id].level}`;
    if (this.tab === "theme") return "À gagner dans un booster";
    const n = DRESSING_COVERS[it.id];
    return n > 1 ? `${n} extensions complétées` : "1 extension complétée";
  },
  async act(chosen) {
    const button = $("#modalbody [data-dv-action]");
    if (button) button.disabled = true;
    try {
      if (this.tab === "theme") {
        Boosters.use(chosen.id);
        toast(`Thème ${chosen.name} appliqué`);
      } else if (this.tab === "cover") {
        const id = $("#dv-binder").value;
        const done = await CollectionSync.change(() => {
          const binder = state.binders.find((b) => b.id === id);
          if (!binder) throw Error("Classeur introuvable.");
          binder.cover = {
            color: binder.cover?.color || "classic",
            pattern: chosen.id,
          };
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
              : "Décor changé",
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
  if (Dressing.owner) Dressing.report(true).catch(() => {});
});
