/**
 * Niveaux des joueurs (demande d'Evan, 12-13 décembre 2026).
 * L'XP vient des objectifs du jour (3 par jour : 2 côté collection, 1 dans
 * l'Espace Commu, + un bonus quand les 3 sont réussis) et reste acquise : le
 * niveau ne baisse jamais. Calculs et tirage : server/levels.cjs.
 * Tous les 5 niveaux, un nouveau badge de niveau (images d'Evan,
 * img/niveaux/). Depuis le 18/12 (migration 048), chaque XP gagnée rapporte
 * aussi un Éclat (la monnaie), à dépenser dans la Boutique (core/boutique.js) : les
 * boosters de thème s'y achètent au lieu d'arriver tous les 5 niveaux.
 * Côté collection, l'appli compare la collection avant et après chaque
 * enregistrement confirmé (Levels.track) et envoie ce qui a avancé ; côté
 * Espace Commu, le serveur compte lui-même (Levels.soon après une action).
 * Depuis le 16/12 (migration 046) : objectifs plus variés, série de jours
 * (🔥, récompenses à 3, 7, 14 et 30 jours) et XP des badges de collection
 * gagnés pendant un enregistrement (une seule fois par badge).
 */
const LEVEL_BADGES = [
  ["pikachu", "Pikachu"],
  ["dracaufeu", "Dracaufeu"],
  ["amphinobi", "Amphinobi"],
  ["evoli", "Évoli"],
  ["lucario", "Lucario"],
  ["mewtwo", "Mewtwo"],
  ["noctali", "Noctali"],
  ["ectoplasma", "Ectoplasma"],
  ["rayquaza", "Rayquaza"],
  ["mew", "Mew"],
  ["bulbizarre", "Bulbizarre"],
  ["carapuce", "Carapuce"],
  ["carchacrok", "Carchacrok"],
  ["dracolosse", "Dracolosse"],
  ["ronflex", "Ronflex"],
  ["lugia", "Lugia"],
  ["gardevoir", "Gardevoir"],
  ["arcanin", "Arcanin"],
  ["mimiqui", "Mimiqui"],
  ["togepi", "Togepi"],
];
const LEVEL_API = "/api/niveaux";
const LEVEL_ICONS = {
  scan: "📷",
  ajout: "➕",
  classeur: "🗂️",
  souhait: "❤️",
  post: "💬",
  reponse: "↩️",
  vote: "🔍",
  nouvelle: "🆕",
  extension: "🧭",
  rangement: "📚",
  like: "👍",
  message: "✉️",
  echange: "🔄",
  annonce: "🏷️",
};

// Badges de collection gagnés entre deux états : chaque niveau franchi d'un
// badge, chaque badge secret découvert, chaque extension complétée.
function levelBadgesGained(before, after) {
  const was = new Map(
    badgeEntries(myBadgeMetrics(before)).map((e) => [e.key, e]),
  );
  const out = [];
  for (const e of badgeEntries(myBadgeMetrics(after))) {
    const old = was.get(e.key);
    if (e.kind === "secret") {
      if (e.found && !old?.found) out.push({ key: e.key });
    } else
      for (let t = (old?.tier ?? -1) + 1; t <= e.tier; t++)
        out.push({ key: e.key, tier: t });
  }
  const completed = (m) =>
    [...m.sets]
      .filter(([id, have]) => {
        const set = bySet.get(id);
        return set?.available && have >= set.available;
      })
      .map(([id]) => id);
  const doneBefore = new Set(completed(myBadgeMetrics(before)));
  for (const id of completed(myBadgeMetrics(after)))
    if (!doneBefore.has(id)) out.push({ key: "s:" + id, tier: 3 });
  return out.slice(0, 40);
}

// Nom d'un badge gagné, pour la petite fenêtre « +40 XP ».
function levelBadgeLabel(key) {
  const [kind, id, tier] = key.split(":");
  if (kind === "f") {
    const family = BADGE_FAMILIES.find((f) => f.id === id);
    return `${family?.name || "Badge"} · ${BADGE_TIERS[Number(tier)]?.label || ""}`;
  }
  if (kind === "x")
    return `Badge secret · ${BADGE_SECRETS.find((x) => x.id === id)?.name || ""}`;
  const set = bySet.get(id);
  return `Extension complétée${set?.name ? " · " + set.name : ""}`;
}

// Badge d'un niveau : un nouveau tous les 5 niveaux (1-4, 5-9… 95-100).
function levelBadge(level) {
  const i = Math.min(LEVEL_BADGES.length - 1, Math.floor(level / 5));
  const [id, name] = LEVEL_BADGES[i];
  return {
    index: i,
    name,
    from: i ? i * 5 : 1,
    src: `img/niveaux/${String(i + 1).padStart(2, "0")}-${id}.webp?v=1`,
  };
}
function levelBadgeImg(level, cls = "") {
  return `<img class="lv-badge ${cls}" src="${levelBadge(level).src}" alt="" draggable="false" />`;
}

const Levels = {
  data: null,
  timer: 0,
  queue: [],
  showing: false,

  async request(path = "", body) {
    if (body && !Offline.canWrite()) throw Error(AUTH_OFFLINE);
    const response = await fetch(LEVEL_API + path, {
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

  // Lit niveau et objectifs (et valide ceux de l'Espace Commu).
  async load() {
    if (!Account.user) return null;
    this.take(await this.request());
    return this.data;
  },
  // Après une action dans l'Espace Commu : relecture un peu plus tard.
  soon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load().catch(() => {}), 1500);
  },
  // after : pas avant cette heure (le badge de collection s'annonce d'abord).
  take(result, after = 0) {
    if (!result) return;
    this.data = result;
    for (const g of result.gained || []) this.queue.push({ gain: g, after });
    if (result.levelUp)
      for (let l = result.levelUp.before + 1; l <= result.levelUp.after; l++)
        this.queue.push({ level: l, after });
    this.paint();
    this.next();
    // Niveau, série ou badge qui avance : peut-être une récompense (Dressing).
    if (
      typeof Dressing === "object" &&
      (result.levelUp || (result.gained || []).length)
    )
      setTimeout(() => Dressing.report().catch(() => {}), 4000);
  },

  // Ce que l'enregistrement de la collection a fait avancer.
  track(previous) {
    if (!this.data || !Account.user) return;
    const copies = (s) =>
      (s?.cards || []).reduce((n, c) => n + Number(c.qty || 1), 0);
    const filed = (s) =>
      (s?.cards || [])
        .filter((c) => c.binder)
        .reduce((n, c) => n + Number(c.qty || 1), 0);
    const wishes = (s) =>
      (s?.wishes || []).reduce((n, l) => n + (l.entries?.length || 0), 0);
    const added = copies(state) - copies(previous);
    const scanning = typeof Scanner !== "undefined" && !!Scanner.dialog?.open;
    const distinct = (s) =>
      new Set((s?.cards || []).map((c) => c.cardId).filter(Boolean)).size;
    let started = 0;
    try {
      started =
        myBadgeMetrics(state).started - myBadgeMetrics(previous).started;
    } catch {
      /* catalogue en cours de chargement */
    }
    const moves = {
      ajout: added,
      scan: scanning ? added : 0,
      classeur: filed(state) - filed(previous),
      rangement: filed(state) - filed(previous),
      souhait: wishes(state) - wishes(previous),
      nouvelle: distinct(state) - distinct(previous),
      extension: started,
    };
    let badges = [];
    try {
      badges = levelBadgesGained(previous, state);
    } catch {
      /* catalogue en cours de chargement */
    }
    const open = this.data.objectives.filter(
      (o) => o.side === "collection" && !o.done && moves[o.kind] > 0,
    );
    (async () => {
      for (const o of open) {
        try {
          this.take(
            await this.request("/progres", {
              kind: o.kind,
              count: Math.min(1000, moves[o.kind]),
            }),
          );
        } catch {
          /* jamais bloquant */
        }
      }
      if (badges.length)
        try {
          // Annoncé après la fenêtre du badge (collection/badges.js).
          this.take(
            await this.request("/badges", { badges }),
            Date.now() + 3600,
          );
        } catch {
          /* jamais bloquant */
        }
    })();
  },

  // ---------- Affichage ----------
  pill(level) {
    return `<span class="lv-pill">${levelBadgeImg(level)}Niv. ${level}</span>`;
  },
  objectivesHtml() {
    const d = this.data;
    return `<ul class="lv-objectives">${d.objectives
      .map((o) => {
        const pct = Math.round((100 * o.progress) / o.target);
        return `<li class="${o.done ? "done" : ""}">
          <span class="lv-ob-icon" aria-hidden="true">${o.done ? "✓" : LEVEL_ICONS[o.kind] || "★"}</span>
          <span class="lv-ob-text"><b>${esc(o.label)}</b><span class="lv-bar"><i style="width:${pct}%"></i></span></span>
          <span class="lv-ob-xp">+${o.xp} XP<span class="lv-coins">+${o.xp}${coinIcon()}</span><small>${o.progress}/${o.target}</small></span>
        </li>`;
      })
      .join("")}</ul>
      <div class="lv-bonus${d.bonus.done ? " done" : ""}"><span>🎁 Les 3 objectifs réussis</span><em>${d.bonus.done ? "✓ " : ""}+${d.bonus.xp} XP · <span class="lv-coins">+${d.bonus.xp}${coinIcon()}</span></em></div>`;
  },
  // 🔥 série de jours (éteinte tant qu'aucun objectif n'est réussi aujourd'hui).
  streakChip() {
    const st = this.data?.streak;
    if (!st?.days) return "";
    return `<span class="lv-streak${st.today ? "" : " off"}" aria-label="Série de ${st.days} jour${st.days > 1 ? "s" : ""}">🔥 ${st.days}</span>`;
  },
  streakHtml() {
    const st = this.data?.streak || { days: 0 };
    const next = st.next
      ? `<em>${st.next.days} jours : +${st.next.xp} XP · <span class="lv-coins">+${st.next.xp}${coinIcon()}</span></em>`
      : "";
    return `<div class="lv-streak-row${st.today ? "" : " off"}"><span>🔥 Série : ${st.days} jour${st.days > 1 ? "s" : ""}</span>${next}</div>`;
  },
  tileHtml() {
    const d = this.data;
    const done = d.objectives.filter((o) => o.done).length;
    return `<div class="lv-tile-head">
        <h3>Objectifs du jour</h3>
        ${this.streakChip()}
        <span class="lv-count">${done}/${d.objectives.length}</span>
        <button type="button" class="lv-pill-button" data-level-open aria-label="Mon niveau : ${d.level}">${this.pill(d.level)}</button>
      </div>
      ${this.objectivesHtml()}`;
  },
  mountTile(host) {
    if (!host || !Account.user) return;
    const draw = () => {
      if (!host.isConnected || !this.data) return;
      host.innerHTML = this.tileHtml();
      host.hidden = false;
      host.querySelector("[data-level-open]").onclick = () => this.openWindow();
    };
    host.dataset.levelTile = "";
    draw();
    this.load().catch(() => {});
  },
  // Met à jour ce qui est affiché (tuile, pastilles, barre d'XP).
  paint() {
    const d = this.data;
    if (!d) return;
    document.querySelectorAll("[data-level-tile]").forEach((host) => {
      host.innerHTML = this.tileHtml();
      host.hidden = false;
      host.querySelector("[data-level-open]").onclick = () => this.openWindow();
    });
    document.querySelectorAll("[data-level-mine]").forEach((el) => {
      el.innerHTML = this.pill(d.level);
      el.hidden = false;
    });
    document.querySelectorAll("[data-level-xp]").forEach((el) => {
      el.innerHTML = this.xpBar();
      el.hidden = false;
    });
    document.querySelectorAll("[data-money]").forEach((el) => {
      el.innerHTML = Boutique.moneyHtml(d.coins);
      el.hidden = false;
    });
  },
  xpBar() {
    const d = this.data;
    const pct = d.levelNeed ? Math.round((100 * d.levelXp) / d.levelNeed) : 100;
    return `<span class="lv-xp-top"><b>Niveau ${d.level} · ${esc(levelBadge(d.level).name)}</b><span>${
      d.levelNeed
        ? `${d.levelXp.toLocaleString("fr-FR")} / ${d.levelNeed.toLocaleString("fr-FR")} XP`
        : "Niveau max"
    }</span></span><span class="lv-bar"><i style="width:${pct}%"></i></span>`;
  },

  // Haut du profil : pastille sur la photo (tout le monde), barre d'XP sous
  // la note (son propre profil). Toucher la pastille ouvre la fenêtre.
  decorate(root, playerId, mine) {
    const avatar = root?.querySelector(".cm-profile-avatar");
    if (!avatar || !Account.user || avatar.querySelector(".lv-pill-button"))
      return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lv-pill-button lv-on-avatar";
    button.hidden = true;
    button.setAttribute("aria-label", "Niveau");
    avatar.append(button);
    button.onclick = (event) => {
      event.stopPropagation();
      if (mine) this.openWindow();
    };
    button.onkeydown = (event) => event.stopPropagation();
    if (mine) {
      button.dataset.levelMine = "";
      const bar = document.createElement("button");
      bar.type = "button";
      bar.className = "lv-xp";
      bar.dataset.levelXp = "";
      bar.hidden = true;
      bar.onclick = () => this.openWindow();
      (
        root.querySelector("[data-player-rating]") ||
        root.querySelector(".cm-profile-who")?.lastElementChild
      )?.after(bar);
      // Pièces et Boutique (core/boutique.js), juste sous la barre d'XP.
      const money = document.createElement("button");
      money.type = "button";
      money.className = "bq-money";
      money.dataset.money = "";
      money.hidden = true;
      money.setAttribute("aria-label", "Mes éclats : ouvrir la Boutique");
      money.onclick = () => Boutique.open();
      bar.after(money);
      if (this.data) this.paint();
      this.load().catch(() => {});
      return;
    }
    button.disabled = true;
    this.request("/joueur/" + encodeURIComponent(playerId))
      .then(({ level }) => {
        button.innerHTML = this.pill(level);
        button.setAttribute("aria-label", "Niveau " + level);
        button.hidden = false;
      })
      .catch(() => {});
  },

  // Fenêtre du niveau : badge, XP, prochain palier, objectifs, 20 badges.
  async openWindow() {
    if (!this.data) {
      try {
        await this.load();
      } catch (e) {
        toast(e.message, "warning");
        return;
      }
    }
    const d = this.data;
    const badge = levelBadge(d.level);
    const nextStep = Math.min(100, (Math.floor(d.level / 5) + 1) * 5);
    const pct = d.levelNeed ? Math.round((100 * d.levelXp) / d.levelNeed) : 100;
    const owned = badge.index + 1;
    modal(`<div class="pop lv-window">
      ${levelBadgeImg(d.level, "lv-big")}
      <h2>Niveau ${d.level}</h2>
      <p class="lv-now">${d.levelNeed ? `${d.levelXp.toLocaleString("fr-FR")} / ${d.levelNeed.toLocaleString("fr-FR")} XP` : "Niveau max"}</p>
      <span class="lv-bar"><i style="width:${pct}%"></i></span>
      ${
        d.level < 100 && nextStep > d.level
          ? `<div class="lv-next">${levelBadgeImg(nextStep, "lv-next-badge")}<span>Niveau ${nextStep} : nouveau badge</span><em>${nextStep - d.level} niv.</em></div>`
          : ""
      }
      <h3 class="lv-h">Objectifs du jour · ${d.objectives.filter((o) => o.done).length}/${d.objectives.length}</h3>
      ${this.streakHtml()}
      ${this.objectivesHtml()}
      <h3 class="lv-h">Badges de niveau · ${owned}/${LEVEL_BADGES.length}</h3>
      <ul class="lv-grid">${LEVEL_BADGES.map((_, i) => {
        const from = i ? i * 5 : 1;
        const cls = i < badge.index ? "" : i === badge.index ? "now" : "off";
        return `<li class="${cls}">${levelBadgeImg(from)}<span>Niv. ${from}</span></li>`;
      }).join("")}</ul>
    </div>`);
  },

  // ---------- Annonces ----------
  // Une à la fois : objectif réussi, niveau atteint, nouveau badge.
  next() {
    if (this.showing || !this.queue.length) return;
    const wait = this.queue[0].after - Date.now();
    if (wait > 0) {
      setTimeout(() => this.next(), wait);
      return;
    }
    if (
      document.querySelector(
        ".badge-party, .booster-stage, .celebrate, .badge-unlock:not(.lv-pop)",
      )
    ) {
      setTimeout(() => this.next(), 1500);
      return;
    }
    this.showing = true;
    const item = this.queue.shift();
    const done = () => {
      this.showing = false;
      setTimeout(() => this.next(), 250);
    };
    if (item.level && item.level % 5 === 0) return this.party(item.level, done);
    const level = this.data?.level || 1;
    if (item.level)
      this.pop(
        `Niveau ${item.level} atteint !`,
        `Encore ${5 - (item.level % 5)} niveau${5 - (item.level % 5) > 1 ? "x" : ""} avant le badge ${levelBadge(item.level + 5 - (item.level % 5)).name}`,
        item.level,
        done,
      );
    else if (item.gain.kind === "serie")
      this.pop(
        `🔥 Série de ${item.gain.days} jours ! +${item.gain.xp} XP · +${item.gain.xp} éclats`,
        "Reviens demain pour la continuer",
        level,
        done,
      );
    else if (item.gain.kind === "badge")
      this.pop(
        `Badge gagné ! +${item.gain.xp} XP · +${item.gain.xp} éclats`,
        levelBadgeLabel(item.gain.key),
        level,
        done,
      );
    else
      this.pop(
        `${item.gain.kind === "bonus" ? "Bravo ! " : "Objectif réussi ! "}+${item.gain.xp} XP · +${item.gain.xp} éclats`,
        item.gain.label,
        level,
        done,
      );
  },
  pop(title, text, level, done) {
    navigator.vibrate?.([30, 50, 30]);
    const host =
      [...document.querySelectorAll("dialog[open]:not(.filter-dock)")].pop() ||
      document.body;
    const box = document.createElement("button");
    box.type = "button";
    box.className = "badge-unlock lv-pop";
    box.setAttribute("role", "status");
    box.innerHTML = `${levelBadgeImg(level)}<span><b></b><small></small></span>`;
    box.querySelector("b").textContent = title;
    box.querySelector("small").textContent = text;
    box.onclick = () => {
      box.remove();
      this.openWindow();
    };
    host.append(box);
    setTimeout(() => box.classList.add("leaving"), 2800);
    setTimeout(() => {
      box.remove();
      done();
    }, 3200);
  },
  // Palier de 5 niveaux : fête du nouveau badge (les boosters s'achètent
  // maintenant dans la Boutique).
  party(level, done) {
    const badge = levelBadge(level);
    navigator.vibrate?.([40, 60, 40, 60, 90]);
    const confetti = Array.from({ length: 34 }, (_, i) => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
      const reach = 110 + Math.random() * 150;
      return `<i style="--x:${Math.round(Math.cos(angle) * reach)}px;--y:${Math.round(Math.sin(angle) * reach)}px;--r:${Math.round((Math.random() - 0.5) * 1080)}deg;--d:${Math.round(Math.random() * 120)}ms" class="c${i % 4}"></i>`;
    }).join("");
    const layer = document.createElement("div");
    layer.className = "badge-party gold lv-party";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-labelledby", "lv-party-name");
    layer.innerHTML = `<div class="badge-party-stage" aria-hidden="true">
        <span class="badge-party-rays"></span>
        <span class="badge-party-glow"></span>
        <span class="badge-party-wave"></span><span class="badge-party-wave late"></span>
        <span class="badge-party-medal">${levelBadgeImg(level, "lv-party-badge")}</span>
        <span class="badge-party-confetti">${confetti}</span>
      </div>
      <div class="glass badge-party-card">
        <span class="badge-party-tier">Niveau ${level} · ${esc(badge.name)}</span>
        <h2 id="lv-party-name">Nouveau badge !</h2>
        <div class="badge-party-actions">
          <button type="button" class="primary" data-close>Super !</button>
        </div>
      </div>`;
    const close = () => {
      if (layer.classList.contains("leaving")) return;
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
    document.addEventListener("keydown", onKey);
    layer.querySelector("[data-close]").onclick = close;
    layer
      .querySelector(".badge-party-confetti")
      .addEventListener("animationend", (event) => event.target.remove());
    closeModal?.();
    document.body.append(layer);
    layer.querySelector("[data-close]").focus({ preventScroll: true });
  },
};
