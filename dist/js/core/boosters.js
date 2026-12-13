/**
 * Boosters de thème (demande d'Evan, 12 décembre 2026).
 * Un booster se reçoit (pour l'instant un cadeau de bienvenue ; plus tard un
 * tous les 5 niveaux) et s'ouvre comme un vrai : on glisse le doigt le long
 * des pointillés du haut (ou on touche le booster), le haut se déchire, une
 * carte sort et se retourne sur le thème gagné. Un thème remplace le fond de
 * toute l'appli, en jour et en nuit (css/boosters.css, html[data-decor-theme]).
 * Le serveur tire le thème au hasard parmi ceux que le joueur n'a pas encore
 * (server/boosters.cjs, mêmes identifiants que BOOSTER_THEMES ci-dessous).
 * Le thème choisi est une préférence de l'appareil, comme le mode nuit.
 * Un thème peut avoir sa vidéo d'ouverture (faite par Evan). Toutes
 * commencent pareil : la vidéo se met en pause sur le booster fermé
 * (BOOSTER_PAUSE), on coupe le haut, puis elle reprend ; une fois le thème
 * tiré, on passe sur la vidéo de ce thème au même instant pour la fin (sa
 * carte). Sans vidéo (ou si elle ne se charge pas), l'ouverture dessinée en
 * CSS prend le relais. Une musique (BOOSTER_MUSIC) tourne en boucle tant que
 * le booster attend, et à la fin pour les thèmes marqués `music`.
 * Paramètres → « Mes thèmes » : thème DexVault, thèmes gagnés, boosters fermés.
 */
const BOOSTER_THEMES = {
  hiver: {
    name: "Nuit polaire",
    jour: "img/hiver/fond-jour.webp?v=1",
    nuit: "img/hiver/fond-nuit.webp?v=1",
    // music : la musique d'attente reprend aussi à la fin de la vidéo.
    video: { src: "video/booster-nuit-polaire-3.mp4?v=1", music: true },
  },
  jungle: {
    name: "Jungle",
    jour: "img/jungle/fond-jour-2.webp?v=1",
    nuit: "img/jungle/fond-nuit-2.webp?v=1",
    video: { src: "video/booster-jungle.mp4?v=1" },
  },
  ocean: {
    name: "Océan",
    jour: "img/ocean/fond-jour.webp?v=1",
    nuit: "img/ocean/fond-nuit.webp?v=1",
  },
  spectre: {
    name: "Spectre",
    jour: "img/spectre/fond-jour.webp?v=1",
    nuit: "img/spectre/fond-nuit.webp?v=1",
  },
  electrique: {
    name: "Électrique",
    jour: "img/electrique/fond-jour.webp?v=1",
    nuit: "img/electrique/fond-nuit.webp?v=1",
  },
  volcan: {
    name: "Volcan",
    jour: "img/volcan/fond-jour.webp?v=1",
    nuit: "img/volcan/fond-nuit.webp?v=1",
  },
  cerisiers: {
    name: "Cerisiers",
    jour: "img/cerisiers/fond-jour.webp?v=1",
    nuit: "img/cerisiers/fond-nuit.webp?v=1",
  },
  dragon: {
    name: "Dragon",
    jour: "img/dragon/fond-jour.webp?v=1",
    nuit: "img/dragon/fond-nuit.webp?v=1",
  },
  espace: {
    name: "Espace",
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
    this.data = await this.request("");
    // Thème d'un autre compte sur cet appareil : on revient au thème de base.
    // (Les comptes d'essai peuvent garder un thème pas encore gagné.)
    const current = this.current();
    if (
      current !== "dexvault" &&
      !this.data.themes.includes(current) &&
      !this.tester()
    )
      this.use("dexvault");
    return this.data;
  },

  tester() {
    return typeof Account !== "undefined" && Account.devAccess === true;
  },
  current() {
    const value = DisplayPreferences.read().decorTheme;
    return BOOSTER_THEMES[value] ? value : "dexvault";
  },
  themeOf(id) {
    return id === "dexvault" ? BOOSTER_BASE : BOOSTER_THEMES[id];
  },
  preview(id) {
    const theme = this.themeOf(id);
    return Theme.night() ? theme.nuit : theme.jour;
  },
  use(id) {
    DisplayPreferences.set("decorTheme", id === "dexvault" ? null : id);
    Theme.apply();
  },

  // Une fois par jour au plus, la fête « Nouveau booster ! » pour un booster
  // encore fermé. Il reste ensuite dans Paramètres → Mes thèmes.
  async announce() {
    await this.load();
    const booster = this.data.closed[0];
    const today = new Date().toLocaleDateString("fr-CA");
    if (!booster || DisplayPreferences.read().boosterAnnonce === today) return;
    if (document.querySelector("dialog[open], .badge-party, .booster-stage"))
      return;
    DisplayPreferences.set("boosterAnnonce", today);
    this.party(booster);
  },

  pack(extra = "") {
    return `<span class="booster-pack ${extra}" aria-hidden="true">
      <span class="booster-shine"></span>
      <span class="booster-label">
        <img src="assets/dexvault-logo.svg" alt="" />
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
    // Vidéos des thèmes qui peuvent sortir : on lance la première ; une fois
    // le thème tiré, on passe sur la sienne au même instant (même début).
    const candidates = (
      replay
        ? [replay]
        : Object.keys(BOOSTER_THEMES).filter(
            (id) => !this.data?.themes?.includes(id),
          )
    ).filter((id) => BOOSTER_THEMES[id]?.video);
    const film = candidates.length > 0;
    const stage = document.createElement("div");
    stage.className = "booster-stage" + (film ? " film" : "");
    stage.setAttribute("role", "dialog");
    stage.setAttribute("aria-modal", "true");
    stage.setAttribute("aria-label", "Ouvrir le booster");
    stage.innerHTML = `<button type="button" class="booster-close" aria-label="Fermer">✕</button>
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
          <span class="booster-card-back"><img src="assets/dexvault-logo.svg" alt="" /></span>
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
        <div class="booster-name"><small>Nouveau thème</small><b></b></div>
        <div class="booster-actions">
          <button type="button" class="primary" data-use>Utiliser ce thème</button>
          <button type="button" class="badge-party-later" data-later>Plus tard</button>
        </div>
      </div>`;
    document.body.append(stage);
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
      progress = Math.max(0, Math.min(1, value));
      cut.style.setProperty("--cut", progress);
    };
    const close = () => {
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
      const result = stage.querySelector(".booster-result");
      result.hidden = false;
      result.querySelector("[data-use]").focus({ preventScroll: true });
      busy = false;
    };
    // Ouverture dessinée : le haut part, la carte sort et se retourne.
    const drawnReveal = () => {
      stage.classList.add("torn");
      setTimeout(() => stage.classList.add("rising"), 450);
      setTimeout(showResult, 1250);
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
      stage.querySelector(".booster-name b").textContent = info.name;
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
    tear.addEventListener("pointerdown", (event) => {
      if (busy || theme) return;
      start = { x: event.clientX, at: progress, time: Date.now() };
      tear.setPointerCapture?.(event.pointerId);
      stage.classList.add("cutting");
    });
    tear.addEventListener("pointermove", (event) => {
      if (!start) return;
      const width = cut.getBoundingClientRect().width * 0.9;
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
    tear.addEventListener("pointerup", release);
    tear.addEventListener("pointercancel", () => {
      start = null;
      setProgress(0);
    });
    // Clavier : Entrée ou Espace sur le booster.
    tear.addEventListener("click", (event) => {
      if (event.detail === 0) autoCut();
    });

    stage.querySelector("[data-use]").onclick = () => {
      this.use(theme);
      close();
      toast(`Thème ${this.themeOf(theme)?.name || ""} appliqué`);
    };
    stage.querySelector("[data-later]").onclick = close;
    tear.focus({ preventScroll: true });
  },

  // Paramètres → Mes thèmes.
  async openList() {
    try {
      await this.load();
    } catch (e) {
      toast(e.message, "warning");
      return;
    }
    const current = this.current();
    const tile = (id) => {
      const theme = this.themeOf(id);
      return `<div class="booster-slot">
        <button type="button" class="booster-theme${id === current ? " on" : ""}" data-theme="${id}" aria-pressed="${id === current}">
          <span class="booster-thumb" style="background-image:url('${this.preview(id)}')"></span>
          <span>${esc(theme.name)}</span>
        </button>
        ${theme.video ? `<button type="button" class="booster-replay" data-replay="${id}" aria-label="Revoir l’ouverture de ${esc(theme.name)}">▶</button>` : ""}
      </div>`;
    };
    // Comptes d'essai : les thèmes pas encore gagnés, à essayer, et leur
    // ouverture (▶) quand ils ont une vidéo.
    const trials = this.tester()
      ? Object.keys(BOOSTER_THEMES).filter(
          (id) => !this.data.themes.includes(id),
        )
      : [];
    const trial = (id) => `<div class="booster-slot locked">
        <button type="button" class="booster-theme${id === current ? " on" : ""}" data-theme="${id}" aria-pressed="${id === current}">
          <span class="booster-thumb" style="background-image:url('${this.preview(id)}')"></span>
          <span>🔒 ${esc(BOOSTER_THEMES[id].name)}</span>
        </button>
        ${BOOSTER_THEMES[id].video ? `<button type="button" class="booster-replay" data-replay="${id}" aria-label="Voir l’ouverture de ${esc(BOOSTER_THEMES[id].name)}">▶</button>` : ""}
      </div>`;
    const packs = this.data.closed
      .map(
        (b) =>
          `<button type="button" class="booster-theme closed" data-booster="${esc(b.reason)}">
          ${this.pack("thumb")}
          <span>À ouvrir</span>
        </button>`,
      )
      .join("");
    modal(`<div class="pop booster-list">
      <h2>Mes thèmes</h2>
      <div class="booster-grid">
        ${tile("dexvault")}
        ${this.data.themes
          .filter((id) => BOOSTER_THEMES[id])
          .map(tile)
          .join("")}
        ${trials.map(trial).join("")}
        ${packs}
      </div>
    </div>`);
    $("#modalbody")
      .querySelectorAll("[data-theme]")
      .forEach(
        (button) =>
          (button.onclick = () => {
            const id = button.dataset.theme;
            // On ferme la fenêtre pour voir tout de suite le nouveau décor.
            closeModal();
            if (id === this.current()) return;
            this.use(id);
            toast(`Thème ${this.themeOf(id).name} appliqué`);
          }),
      );
    $("#modalbody")
      .querySelectorAll("[data-replay]")
      .forEach(
        (button) =>
          (button.onclick = () => {
            closeModal();
            this.open({ reason: "revoir" }, button.dataset.replay);
          }),
      );
    $("#modalbody")
      .querySelectorAll("[data-booster]")
      .forEach(
        (button) =>
          (button.onclick = () => {
            const booster = this.data.closed.find(
              (b) => b.reason === button.dataset.booster,
            );
            closeModal();
            if (booster) this.open(booster);
          }),
      );
  },

  // Valeur affichée sur la ligne « Mes thèmes » des Paramètres.
  summary() {
    const closed = this.data?.closed.length || 0;
    if (closed) return closed > 1 ? `${closed} boosters` : "1 booster";
    return this.themeOf(this.current())?.name || "";
  },
};
