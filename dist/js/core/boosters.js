/**
 * Boosters de thème (demande d'Evan, 12 décembre 2026).
 * Un booster se reçoit (pour l'instant un cadeau de bienvenue ; plus tard un
 * tous les 5 niveaux) et s'ouvre comme un vrai : on glisse le doigt le long
 * des pointillés du haut (ou on touche le booster), le haut se déchire, une
 * carte sort et se retourne sur le thème gagné. Un thème remplace le fond de
 * toute l'appli, en jour et en nuit (css/boosters.css, html[data-decor-theme]).
 * Le serveur tire le thème au hasard parmi ceux que le joueur n'a pas encore
 * (server/boosters.cjs, mêmes identifiants que BOOSTER_THEMES ci-dessous).
 * Le profil conserve le thème sur tous les appareils.
 * Un thème peut avoir sa vidéo d'ouverture (faite par Evan). Toutes
 * commencent pareil : la vidéo se met en pause sur le booster fermé
 * (BOOSTER_PAUSE), on coupe le haut, puis elle reprend ; une fois le thème
 * tiré, on passe sur la vidéo de ce thème au même instant pour la fin (sa
 * carte). Sans vidéo (ou si elle ne se charge pas), l'ouverture dessinée en
 * CSS prend le relais. Une musique (BOOSTER_MUSIC) tourne en boucle tant que
 * le booster attend, et à la fin pour les thèmes marqués `music`.
 * Paramètres → « Mes thèmes » : thème DexVault, thèmes gagnés, boosters fermés.
 * Sans vidéo (20 décembre 2026), la fin est dessinée aux couleurs du thème :
 * `color` (rouge vert bleu) teinte le fond et fait briller le dos de la
 * carte avant qu'elle se retourne, puis des `particles` du thème
 * (css/boosters.css, .booster-burst) jaillissent autour d'elle.
 */
const BOOSTER_THEMES = {
  hiver: {
    name: "Nuit polaire",
    color: "150 215 255",
    particles: "neige",
    jour: "img/hiver/fond-jour.webp?v=1",
    nuit: "img/hiver/fond-nuit.webp?v=1",
    // music : la musique d'attente reprend aussi à la fin de la vidéo.
    video: { src: "video/booster-nuit-polaire-3.mp4?v=1", music: true },
  },
  jungle: {
    name: "Jungle",
    color: "95 208 104",
    particles: "feuilles",
    jour: "img/jungle/fond-jour-2.webp?v=1",
    nuit: "img/jungle/fond-nuit-2.webp?v=1",
    video: { src: "video/booster-jungle.mp4?v=1" },
  },
  ocean: {
    name: "Océan",
    color: "63 182 255",
    particles: "bulles",
    jour: "img/ocean/fond-jour.webp?v=1",
    nuit: "img/ocean/fond-nuit.webp?v=1",
  },
  spectre: {
    name: "Spectre",
    color: "161 115 255",
    particles: "feux",
    jour: "img/spectre/fond-jour.webp?v=1",
    nuit: "img/spectre/fond-nuit.webp?v=1",
  },
  electrique: {
    name: "Électrique",
    color: "255 216 74",
    particles: "eclairs",
    jour: "img/electrique/fond-jour.webp?v=1",
    nuit: "img/electrique/fond-nuit.webp?v=1",
  },
  volcan: {
    name: "Volcan",
    color: "255 106 58",
    particles: "braises",
    jour: "img/volcan/fond-jour.webp?v=1",
    nuit: "img/volcan/fond-nuit.webp?v=1",
  },
  cerisiers: {
    name: "Cerisiers",
    color: "255 156 200",
    particles: "petales",
    jour: "img/cerisiers/fond-jour.webp?v=1",
    nuit: "img/cerisiers/fond-nuit.webp?v=1",
  },
  dragon: {
    name: "Dragon",
    color: "110 130 255",
    particles: "ecailles",
    jour: "img/dragon/fond-jour.webp?v=1",
    nuit: "img/dragon/fond-nuit.webp?v=1",
  },
  espace: {
    name: "Espace",
    color: "150 120 255",
    particles: "etoiles",
    jour: "img/espace/fond-jour.webp?v=1",
    nuit: "img/espace/fond-nuit.webp?v=1",
  },
};
// Toutes les vidéos d'ouverture commencent pareil (booster qui arrive, mis en
// pause à BOOSTER_PAUSE secondes pour la coupe) ; seule la fin (la carte)
// change. Musique d'attente : un passage de la vidéo Nuit polaire (8 temps)
// qui commence à `at` secondes dans la vidéo et dure `loop` secondes.
const BOOSTER_PAUSE = 2.5;
const BOOSTER_MUSIC = {
  src: "video/booster-nuit-polaire-musique.m4a?v=1",
  at: 6.7328,
  loop: 2.5109,
};
// Thème de base : les décors de chaque écran.
const BOOSTER_BASE = {
  name: "DexVault",
  jour: "img/entetes/hall.webp?v=1",
  nuit: "img/entetes/hall-nuit.webp?v=1",
};
const BOOSTER_API = "/api/boosters";

// Sons de l'ouverture dessinée (demande d'Evan du 21/12/2026) : la musique
// d'attente de sa vidéo en fond, un crissement qui suit le ciseau, le bruit
// du haut qui se déchire, un souffle quand la carte sort et un petit carillon
// quand elle se retourne. Tout est fabriqué ici avec le son du navigateur
// (Web Audio), sauf la musique. Bouton 🔊 / 🔇 sur l'écran, retenu sur
// l'appareil (préférence « boosterSon »).
const BoosterSound = {
  ctx: null,
  music: null,
  noise: null,
  last: 0,
  on() {
    return DisplayPreferences.read().boosterSon !== "off";
  },
  // À appeler pendant un toucher (iPhone : le son ne démarre qu'ainsi).
  start() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!this.ctx && Context) {
      try {
        this.ctx = new Context();
      } catch {
        this.ctx = null;
      }
    }
    this.ctx?.resume?.().catch(() => {});
    if (!this.noise && this.ctx) {
      // 1 s de souffle blanc, rejoué par petits bouts.
      const rate = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, rate, rate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (!this.music) {
      this.music = new Audio(BOOSTER_MUSIC.src);
      this.music.loop = true;
      this.music.preload = "auto";
      this.music.volume = 0.55;
    }
    this.music.muted = !this.on();
    this.music.currentTime = 0;
    this.music.play().catch(() => {});
  },
  stop() {
    this.music?.pause();
  },
  toggle() {
    const on = !this.on();
    DisplayPreferences.set("boosterSon", on ? "on" : "off");
    if (this.music) this.music.muted = !on;
    if (on) this.music?.play().catch(() => {});
    return on;
  },
  // Bout de souffle filtré : la base des bruits de papier.
  burst({
    at = 0,
    length = 0.05,
    freq = 3500,
    q = 0.8,
    gain = 0.3,
    type = "bandpass",
  }) {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.on()) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.01, length / 3));
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start(t, Math.random() * 0.8, length + 0.02);
  },
  // Pendant la coupe : de petits crissements qui suivent le doigt.
  scratch() {
    const now = performance.now();
    if (now - this.last < 35) return;
    this.last = now;
    this.burst({
      length: 0.03 + Math.random() * 0.03,
      freq: 2500 + Math.random() * 3500,
      q: 1.4,
      gain: 0.12 + Math.random() * 0.1,
    });
  },
  // Le haut du paquet se déchire d'un coup.
  rip() {
    this.burst({
      length: 0.32,
      freq: 1800,
      q: 0.6,
      gain: 0.5,
      type: "highpass",
    });
    for (let i = 0; i < 9; i++)
      this.burst({
        at: i * 0.028 + Math.random() * 0.015,
        length: 0.025,
        freq: 3000 + Math.random() * 4000,
        q: 2,
        gain: 0.35,
      });
  },
  // La carte sort : souffle qui monte.
  whoosh() {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.on()) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(400, t);
    filter.frequency.exponentialRampToValueAtTime(2600, t + 0.6);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.22, t + 0.3);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start(t, 0, 0.8);
  },
  // Grand écran : coup sourd quand le décor s'ouvre.
  boom() {
    const ctx = this.ctx;
    if (!ctx || !this.on()) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.5);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.5, t + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.85);
    this.burst({ length: 0.5, freq: 500, q: 0.5, gain: 0.3, type: "lowpass" });
  },
  // La carte se retourne : petit carillon montant.
  chime() {
    const ctx = this.ctx;
    if (!ctx || !this.on()) return;
    const t = ctx.currentTime;
    [1046.5, 1318.5, 1568, 2093].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const amp = ctx.createGain();
      const at = t + i * 0.08;
      amp.gain.setValueAtTime(0.0001, at);
      amp.gain.exponentialRampToValueAtTime(0.16, at + 0.015);
      amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
      osc.connect(amp).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 1);
    });
  },
};

function boosterLabel(reason) {
  const level = /^niveau-(\d+)$/.exec(reason);
  if (level) return "Niveau " + level[1];
  return reason === "bienvenue" ? "Cadeau de bienvenue" : "Booster";
}

const Boosters = {
  data: null, // { closed: [{ reason }], themes: ["hiver"] }

  async request(path, body) {
    if (body && !Offline.canWrite()) throw Error(AUTH_OFFLINE);
    const response = await fetch(BOOSTER_API + path, {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      ...(body && {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": Account.csrf,
        },
        body: JSON.stringify(body),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
    return result;
  },

  async load() {
    const user = Account.user?.id;
    const data = await this.request("");
    if (user !== Account.user?.id) throw Error("Compte modifié.");
    this.data = data;
    return this.data;
  },
  // Le thème visité ne remplace jamais le choix du propriétaire du compte.
  equipped: "dexvault",
  visiting: null,
  revision: 0,
  current() {
    return this.equipped;
  },
  themeOf(id) {
    if (id === "dexvault") return BOOSTER_BASE;
    if (Object.hasOwn(BOOSTER_THEMES, id)) return BOOSTER_THEMES[id];
    if (Object.hasOwn(DRESSING_LEGENDS, id)) return DRESSING_LEGENDS[id];
    if (PLAYER_BANNERS.includes(id)) {
      const file = ["classeurs", "souhaits"].includes(id) ? id + "-salle" : id;
      return {
        name: PREMIER_LANCEMENT_DECORS[id] || id,
        jour: "img/entetes/" + file + ".webp",
        nuit: "img/entetes/" + file + "-nuit.webp",
      };
    }
    return null;
  },
  // Pose le décor du thème porté derrière une fenêtre en tuiles de verre
  // (--dv-day / --dv-night, lus par css/compte.css).
  paintWindow(shell) {
    for (const [name, night] of [
      ["--dv-day", false],
      ["--dv-night", true],
    ])
      shell.style.setProperty(
        name,
        `url("${new URL(this.preview(this.current(), night), document.baseURI).href}")`,
      );
  },
  preview(id, night = Theme.night()) {
    const theme = this.themeOf(id) || BOOSTER_BASE;
    return night ? theme.nuit : theme.jour;
  },
  paint() {
    const root = document.documentElement;
    const id = this.visiting ?? this.equipped;
    if (id === "dexvault") delete root.dataset.decorTheme;
    else root.dataset.decorTheme = id;
    if (id !== "dexvault" && !Object.hasOwn(BOOSTER_THEMES, id)) {
      root.dataset.customTheme = id;
      const art = this.preview(id);
      root.style.setProperty(
        "--dv-account-art",
        `url("${new URL(art, document.baseURI).href}")`,
      );
      // Version large du même décor pour un écran plus large que haut
      // (css/fonds-ordinateur.css, images dans img/large/).
      root.style.setProperty(
        "--dv-account-art-large",
        `url("${new URL(art.replace(/^img\//, "img/large/"), document.baseURI).href}")`,
      );
    } else {
      delete root.dataset.customTheme;
      root.style.removeProperty("--dv-account-art");
      root.style.removeProperty("--dv-account-art-large");
    }
  },
  visit(id) {
    const next = id == null ? null : this.themeOf(id) ? id : "dexvault";
    if (this.visiting === next) return;
    this.visiting = next;
    this.paint();
  },
  accept(id) {
    this.revision++;
    this.equipped = this.themeOf(id) ? id : "dexvault";
    if (document.body?.dataset.art === "salon")
      document.body.dataset.decorProfil =
        this.equipped === "dexvault" ? "jardin" : this.equipped;
    if (document.body?.dataset.own === "1" && !this.visiting)
      document.body.dataset.decor =
        this.equipped === "dexvault" ? "jardin" : this.equipped;
    if (Players.mine) Players.mine.banner = this.equipped;
    if (Dressing.data) Dressing.data.decor = this.equipped;
    this.paint();
  },
  async refreshTheme() {
    const version = this.revision;
    const { theme } = await Dressing.request("/theme");
    if (version === this.revision) this.accept(theme);
  },
  async use(id) {
    await Dressing.wear("theme", id);
  },

  // Une fois par jour au plus, la fête « Nouveau booster ! » pour un booster
  // encore fermé. Il reste ensuite dans Paramètres → Mes thèmes.
  async announce() {
    await this.load();
    const booster = this.data.closed[0];
    const today = new Date().toLocaleDateString("fr-CA");
    if (!booster || DisplayPreferences.read().boosterAnnonce === today) return;
    if (
      document.querySelector(
        "dialog[open]:not(.filter-dock), .badge-party, .booster-stage",
      )
    )
      return;
    DisplayPreferences.set("boosterAnnonce", today);
    this.party(booster);
  },

  pack(extra = "") {
    return `<span class="booster-pack ${extra}" aria-hidden="true">
      <span class="booster-shine"></span>
      <span class="booster-label">
        <img src="assets/dexvault-logo.webp" alt="" />
        <small>Booster</small><b>Thème</b>
      </span>
    </span>`;
  },

  party(booster) {
    navigator.vibrate?.([40, 60, 40, 60, 90]);
    const layer = document.createElement("div");
    layer.className = "badge-party diamond booster-party";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-labelledby", "booster-party-name");
    const confetti = Array.from({ length: 34 }, (_, i) => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
      const reach = 110 + Math.random() * 150;
      return `<i style="--x:${Math.round(Math.cos(angle) * reach)}px;--y:${Math.round(Math.sin(angle) * reach)}px;--r:${Math.round((Math.random() - 0.5) * 1080)}deg;--d:${Math.round(Math.random() * 120)}ms" class="c${i % 4}"></i>`;
    }).join("");
    layer.innerHTML = `<div class="badge-party-stage" aria-hidden="true">
        <span class="badge-party-rays"></span>
        <span class="badge-party-glow"></span>
        <span class="badge-party-wave"></span><span class="badge-party-wave late"></span>
        <span class="badge-party-medal">${this.pack("mini")}</span>
        <span class="badge-party-confetti">${confetti}</span>
      </div>
      <div class="glass badge-party-card">
        <span class="badge-party-tier">${esc(boosterLabel(booster.reason))}</span>
        <h2 id="booster-party-name">Nouveau booster !</h2>
        <div class="badge-party-actions">
          <button type="button" class="primary" data-open>Ouvrir mon booster</button>
          <button type="button" class="badge-party-later" data-close>Plus tard</button>
        </div>
      </div>`;
    const close = () => {
      if (layer.classList.contains("leaving")) return;
      document.removeEventListener("keydown", onKey);
      layer.classList.add("leaving");
      setTimeout(() => layer.remove(), 320);
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey);
    layer.querySelector("[data-close]").onclick = close;
    layer.querySelector("[data-open]").onclick = () => {
      close();
      this.open(booster);
    };
    layer
      .querySelector(".badge-party-confetti")
      .addEventListener("animationend", (event) => event.target.remove());
    document.body.append(layer);
    layer.querySelector("[data-open]").focus({ preventScroll: true });
  },

  // Écran d'ouverture : on glisse le long des pointillés (ou on touche).
  // replay = thème déjà gagné : on revoit son ouverture, sans rien demander
  // au serveur (bouton ▶ de « Mes thèmes »).
  open(booster, replay = null) {
    document.querySelector(".booster-stage")?.remove();
    // Depuis le 20 décembre 2026, un booster s'ouvre en 3D dessinée, la
    // même pour tous les thèmes (choix d'Evan). Les vidéos d'Evan ne servent
    // plus qu'à revoir l'ouverture d'un thème qui en a une (▶ de Mes
    // thèmes) : avant, 7 fois sur 9, le paquet filmé laissait place d'un
    // coup au paquet dessiné.
    const candidates = (replay ? [replay] : []).filter(
      (id) => BOOSTER_THEMES[id]?.video,
    );
    // Sur grand écran, mise en scène en largeur pour tous les thèmes
    // (core/booster-scene.js) ; les vidéos, en hauteur, restent au téléphone.
    const grand = BoosterScene.wanted();
    const film = candidates.length > 0 && !grand;
    const stage = document.createElement("div");
    stage.className = "booster-stage" + (film ? " film" : "");
    stage.setAttribute("role", "dialog");
    stage.setAttribute("aria-modal", "true");
    stage.setAttribute("aria-label", "Ouvrir le booster");
    stage.innerHTML = `<button type="button" class="booster-close" aria-label="Fermer">✕</button>
      ${film ? "" : `<button type="button" class="booster-sound" aria-pressed="${BoosterSound.on()}" aria-label="Son">${BoosterSound.on() ? "🔊" : "🔇"}</button>`}
      <span class="booster-rays" aria-hidden="true"></span>
      ${
        film
          ? `<div class="booster-film" aria-hidden="true">${candidates
              .map(
                (id, i) =>
                  `<video data-film="${id}"${i ? "" : ' class="on"'} src="${BOOSTER_THEMES[id].video.src}" playsinline webkit-playsinline preload="auto" disablepictureinpicture></video>`,
              )
              .join("")}</div>`
          : ""
      }
      <div class="booster-scene">
        <span class="booster-card" aria-hidden="true">
          <span class="booster-card-back"><img src="assets/dexvault-logo.webp" alt="" /></span>
          <span class="booster-card-front"></span>
        </span>
        <button type="button" class="booster-tear" aria-label="Ouvrir le booster">
          ${this.pack("big")}
          <span class="booster-top" aria-hidden="true"></span>
          <span class="booster-cut" aria-hidden="true"><span class="booster-cut-done"></span><i>✂</i></span>
        </button>
      </div>
      <span class="booster-hint" aria-hidden="true"><span></span>›</span>
      <p class="booster-error" role="alert" hidden></p>
      <div class="booster-result" hidden>
        <div class="booster-name"><small>Nouveau thème</small><b></b><span class="booster-count" hidden></span></div>
        <div class="booster-actions">
          <button type="button" class="primary" data-use>Utiliser ce thème</button>
          <button type="button" class="badge-party-later" data-later>Plus tard</button>
        </div>
      </div>`;
    // Version large du décor d'un thème.
    const largeArt = (id) =>
      new URL(
        this.preview(id).replace(/^img\//, "img/large/"),
        document.baseURI,
      ).href;
    // Écran large trop bas pour la mise en scène : le décor,
    // flou, remplit le fond (css/boosters.css, « Ouverture sur grand écran »).
    const paintBackdrop = (id) => {
      if (!grand && matchMedia("(min-width: 900px)").matches)
        stage.style.setProperty("--reveal-art", `url("${largeArt(id)}")`);
    };
    document.body.append(stage);
    const show = grand
      ? BoosterScene.mount(
          stage,
          Object.values(BOOSTER_THEMES).map((info) => info.color),
        )
      : null;
    const tear = stage.querySelector(".booster-tear");
    const cut = stage.querySelector(".booster-cut");
    const films = new Map(
      [...stage.querySelectorAll(".booster-film video")].map((v) => [
        v.dataset.film,
        v,
      ]),
    );
    let video = films.get(candidates[0]) || null; // vidéo affichée
    const music = video ? new Audio(BOOSTER_MUSIC.src) : null;
    if (music) {
      music.loop = true;
      music.preload = "auto";
    }
    const startMusic = (at = 0) => {
      if (!music || !stage.isConnected) return;
      music.muted = video.muted;
      music.currentTime = at;
      music.play().catch(() => {});
    };
    let progress = 0,
      start = null,
      busy = false,
      theme = null,
      rolling = false,
      shown = false;
    const setProgress = (value) => {
      const next = Math.max(0, Math.min(1, value));
      if (!film && next > progress + 0.005 && next < 1) BoosterSound.scratch();
      progress = next;
      cut.style.setProperty("--cut", progress);
      show?.cut(progress);
    };
    // 3D : le paquet (puis la carte) penche sous le doigt, la souris ou
    // l'inclinaison du téléphone ; le reflet holo suit.
    const scene = stage.querySelector(".booster-scene");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const clamp = (v) => Math.max(-1, Math.min(1, v));
    const setTilt = (x, y) => {
      if (still) return;
      scene.style.setProperty("--tx", (-y * 14).toFixed(1) + "deg");
      scene.style.setProperty("--ty", (x * 18).toFixed(1) + "deg");
      scene.style.setProperty("--gx", (50 + x * 45).toFixed(1) + "%");
      scene.style.setProperty("--gy", (45 + y * 40).toFixed(1) + "%");
    };
    // Sans toucher, le paquet (puis la carte) se balance doucement.
    let touched = 0;
    const sway = (now) => {
      if (!stage.isConnected) return;
      if (now - touched > 1600 && !start)
        setTilt(Math.sin(now / 900) * 0.45, Math.cos(now / 1300) * 0.25);
      requestAnimationFrame(sway);
    };
    if (!still) requestAnimationFrame(sway);
    const onPoint = (event) => {
      if (start) return; // pendant la coupe, le geste sert au ciseau
      touched = performance.now();
      const r = scene.getBoundingClientRect();
      setTilt(
        clamp((event.clientX - (r.left + r.width / 2)) / (r.width / 2 + 60)),
        clamp((event.clientY - (r.top + r.height / 2)) / (r.height / 2 + 60)),
      );
    };
    const onLeave = () => setTilt(0, 0);
    const onDevice = (event) => {
      if (start || event.gamma == null || event.beta == null) return;
      touched = performance.now();
      setTilt(clamp(event.gamma / 30), clamp((event.beta - 45) / 30));
    };
    stage.addEventListener("pointermove", onPoint);
    stage.addEventListener("pointerleave", onLeave);
    stage.addEventListener("pointerup", (event) => {
      if (event.pointerType === "touch") onLeave();
    });
    addEventListener("deviceorientation", onDevice);
    // Musique et bruits de l'ouverture dessinée.
    if (!film) {
      BoosterSound.start();
      const sound = stage.querySelector(".booster-sound");
      sound.onclick = () => {
        const on = BoosterSound.toggle();
        sound.textContent = on ? "🔊" : "🔇";
        sound.setAttribute("aria-pressed", on);
      };
    }
    const close = () => {
      BoosterSound.stop();
      removeEventListener("deviceorientation", onDevice);
      document.removeEventListener("keydown", onKey);
      films.forEach((v) => v.pause());
      music?.pause();
      stage.classList.add("leaving");
      setTimeout(() => stage.remove(), 300);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) close();
      }
    };
    document.addEventListener("keydown", onKey);
    stage.querySelector(".booster-close").onclick = () => !busy && close();

    const showResult = () => {
      if (shown) return;
      shown = true;
      stage.classList.add("revealed");
      if (!show && !stage.classList.contains("film")) {
        this.burst(stage, theme);
        BoosterSound.chime();
      }
      const result = stage.querySelector(".booster-result");
      result.hidden = false;
      result.querySelector("[data-use]").focus({ preventScroll: true });
      busy = false;
    };
    // Ouverture dessinée : le haut part, la carte sort, son dos s'allume
    // de la couleur du thème, puis elle se retourne.
    const drawnReveal = () => {
      stage.classList.add("torn");
      if (show) {
        const info = BOOSTER_THEMES[theme] || {};
        show.reveal({
          color: info.color || "127 214 255",
          kind: info.particles,
          art: largeArt(theme),
          onRise: () => BoosterSound.whoosh(),
          onFlip: () => {
            BoosterSound.boom();
            BoosterSound.chime();
          },
          onDone: showResult,
        });
        return;
      }
      setTimeout(() => {
        stage.classList.add("rising", "tinted");
        BoosterSound.whoosh();
      }, 450);
      setTimeout(() => stage.classList.add("charging"), 900);
      setTimeout(showResult, 1700);
    };
    // Vidéo impossible (fichier, lecture refusée) : on repasse au dessin.
    const dropFilm = () => {
      if (!stage.classList.contains("film")) return;
      films.forEach((v) => v.pause());
      music?.pause();
      stage.classList.remove("film", "ready");
      if (rolling) drawnReveal();
    };
    const play = () =>
      video.play().catch(() => {
        // Son refusé par le navigateur : on rejoue sans le son.
        video.muted = true;
        return video.play().catch(dropFilm);
      });
    if (video) {
      // Le booster arrive, puis la vidéo s'arrête sur lui, prêt à couper.
      const hold = () => {
        if (rolling || !stage.isConnected) return;
        if (video.currentTime >= BOOSTER_PAUSE) {
          video.pause();
          startMusic(0);
          stage.classList.add("ready");
        } else requestAnimationFrame(hold);
      };
      films.forEach((v, id) => {
        // Vidéo de la fin d'un autre thème illisible : ce thème finira dessiné.
        v.addEventListener("error", () =>
          v === video ? dropFilm() : films.delete(id),
        );
        v.addEventListener("ended", () => {
          if (!rolling || v !== video) return;
          // La musique reprend là où la vidéo s'arrête, sans couper le rythme.
          const { at, loop } = BOOSTER_MUSIC;
          if (BOOSTER_THEMES[id].video.music)
            startMusic((((v.currentTime - at) % loop) + loop) % loop);
          showResult();
        });
        // Les autres vidéos, débloquées pendant le toucher (iPhone).
        if (v !== video) {
          v.muted = true;
          v.play()
            .then(() => {
              if (!rolling) {
                v.pause();
                v.currentTime = 0;
              }
              v.muted = false;
            })
            .catch(() => {});
        }
      });
      play();
      // Débloque la musique tant qu'on est dans le toucher (iPhone).
      if (music) {
        music.muted = true;
        music
          .play()
          .then(() => {
            if (!stage.classList.contains("ready")) music.pause();
            music.muted = video.muted;
          })
          .catch(() => {});
      }
      requestAnimationFrame(hold);
    }
    const filmReveal = async (id) => {
      rolling = true;
      stage.classList.add("torn", "rolling");
      music?.pause();
      const next = films.get(id);
      if (next !== video) {
        // Même image dans les deux vidéos à cet instant : on change sans saut.
        next.muted = video.muted;
        next.currentTime = video.currentTime;
        await new Promise((done) => {
          const late = setTimeout(done, 900);
          next.addEventListener(
            "seeked",
            () => {
              clearTimeout(late);
              done();
            },
            { once: true },
          );
        });
        next.classList.add("on");
        video.classList.remove("on");
        video.pause();
        video = next;
      }
      play();
      // Au cas où la fin de la vidéo ne serait jamais signalée.
      const rest = (video.duration || 10) - BOOSTER_PAUSE;
      setTimeout(showResult, Math.max(2, rest + 2) * 1000);
    };

    const finish = async () => {
      if (busy || theme) return;
      busy = true;
      setProgress(1);
      if (!film) BoosterSound.rip();
      const error = stage.querySelector(".booster-error");
      error.hidden = true;
      try {
        theme = replay
          ? replay
          : (await this.request("/open", { reason: booster.reason })).theme;
      } catch (e) {
        busy = false;
        error.textContent = e.message;
        error.hidden = false;
        setProgress(0);
        return;
      }
      if (this.data && !replay) {
        this.data.closed = this.data.closed.filter(
          (b) => b.reason !== booster.reason,
        );
        if (!this.data.themes.includes(theme)) this.data.themes.push(theme);
      }
      const info = this.themeOf(theme) || { name: theme };
      stage.querySelector(".booster-card-front").style.backgroundImage =
        `url("${this.preview(theme)}")`;
      paintBackdrop(theme);
      stage.querySelector(".booster-name b").textContent = info.name;
      if (info.color) stage.style.setProperty("--reveal", info.color);
      // Nombre de thèmes gagnés, celui-ci compris.
      const won = this.data?.themes?.length;
      const count = stage.querySelector(".booster-count");
      if (won && !replay) {
        count.textContent = `${won} / ${Object.keys(BOOSTER_THEMES).length} thèmes`;
        count.hidden = false;
      }
      navigator.vibrate?.([30, 40, 60]);
      if (stage.classList.contains("film") && films.has(theme))
        return filmReveal(theme);
      if (video) {
        films.forEach((v) => v.pause());
        music?.pause();
        stage.classList.remove("film", "ready");
      }
      drawnReveal();
    };
    // Toucher sans glisser : le ciseau fait le tour tout seul.
    const autoCut = () => {
      if (busy || theme) return;
      const from = progress,
        began = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - began) / 450);
        setProgress(from + (1 - from) * t);
        if (t < 1) requestAnimationFrame(step);
        else finish();
      };
      requestAnimationFrame(step);
    };
    // Grand écran : le geste marche partout sur la scène, même pendant que
    // le paquet arrive en tournant.
    const pad = show ? stage : tear;
    pad.addEventListener("pointerdown", (event) => {
      if (busy || theme) return;
      if (show && event.target.closest("button:not(.booster-tear)")) return;
      start = { x: event.clientX, at: progress, time: Date.now() };
      pad.setPointerCapture?.(event.pointerId);
      stage.classList.add("cutting");
    });
    pad.addEventListener("pointermove", (event) => {
      if (!start) return;
      const width =
        (show ? cut.offsetWidth : cut.getBoundingClientRect().width) * 0.9;
      setProgress(start.at + (event.clientX - start.x) / width);
      if (progress >= 1) {
        start = null;
        finish();
      }
    });
    const release = (event) => {
      if (!start) return;
      const moved = Math.abs(event.clientX - start.x);
      const quick = Date.now() - start.time < 350;
      start = null;
      stage.classList.remove("cutting");
      if (moved < 10 && quick) return autoCut();
      if (progress > 0.7) return autoCut();
      setProgress(0);
    };
    pad.addEventListener("pointerup", release);
    pad.addEventListener("pointercancel", () => {
      start = null;
      setProgress(0);
    });
    // Clavier : Entrée ou Espace sur le booster.
    tear.addEventListener("click", (event) => {
      if (event.detail === 0) autoCut();
    });

    stage.querySelector("[data-use]").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await this.use(theme);
        close();
        toast(`Thème ${this.themeOf(theme)?.name || ""} appliqué`);
      } catch (e) {
        button.disabled = false;
        toast(e.message, "warning");
      }
    };
    stage.querySelector("[data-later]").onclick = close;
    tear.focus({ preventScroll: true });
  },

  // Particules du thème qui jaillissent autour de la carte retournée.
  burst(stage, id) {
    const kind = BOOSTER_THEMES[id]?.particles;
    const scene = stage.querySelector(".booster-scene");
    if (!kind || !scene || scene.querySelector(".booster-burst")) return;
    const layer = document.createElement("span");
    layer.className = "booster-burst";
    layer.dataset.kind = kind;
    layer.setAttribute("aria-hidden", "true");
    // La gerbe suit la taille du paquet (plus grand sur ordinateur).
    const zoom = Math.max(1, scene.offsetWidth / 240);
    const total = Math.round(26 * zoom);
    layer.innerHTML = Array.from({ length: total }, (_, i) => {
      const angle = (i / total) * Math.PI * 2 + Math.random() * 0.4;
      const reach = (120 + Math.random() * 110) * zoom * (zoom > 1 ? 1.3 : 1);
      const size = Math.round((7 + Math.random() * 12) * zoom);
      return `<i style="--x:${Math.round(Math.cos(angle) * reach * 0.8)}px;--y:${Math.round(Math.sin(angle) * reach)}px;--r:${Math.round((Math.random() - 0.5) * 540)}deg;--s:${size}px;--d:${Math.round(Math.random() * 180)}ms;--f:${(2.4 + Math.random() * 2).toFixed(1)}s"></i>`;
    }).join("");
    scene.append(layer);
  },

  openList() {
    return Dressing.open("theme");
  },

  // Valeur affichée sur la ligne « Mes thèmes » des Paramètres.
  summary() {
    const closed = this.data?.closed.length || 0;
    if (closed) return closed > 1 ? `${closed} boosters` : "1 booster";
    return this.themeOf(this.current())?.name || "";
  },
};

Theme.paintTheme = () => Boosters.paint();
