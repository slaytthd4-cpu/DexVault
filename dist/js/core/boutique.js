/**
 * Éclats et Boutique (demande d'Evan, 18 décembre 2026 ; la monnaie s'appelle
 * « Éclats » depuis le 21/12, dans le code elle reste « coins »).
 * Chaque XP gagnée rapporte autant d'éclats (objectifs du jour, série,
 * badges : server/levels.cjs). Les éclats achètent les boosters de thème,
 * les cadres et les couvertures exclusives ; les prix viennent du serveur
 * (server/boutique.cjs). Les titres et les décors légendaires ne
 * s'achètent pas : ils se gagnent (core/dressing.js).
 * Même fenêtre de verre que Personnaliser (css/dressing.css) : on choisit
 * une case, puis « Acheter », puis on confirme.
 * Le booster a sa propre vitrine en haut (demande d'Evan du 20 décembre
 * 2026) : le sachet en grand, les thèmes gagnés, l'achat direct, les
 * boosters encore fermés, puis la grille des thèmes à gagner.
 */
const BOUTIQUE_API = "/api/boutique";

// Petit Éclat doré, l'étincelle du logo (img/eclat.webp, dessin d'Evan, css/boutique.css).
function coinIcon(extra = "") {
  return `<span class="bq-coin${extra ? " " + extra : ""}" aria-hidden="true"></span>`;
}
function coinText(n) {
  return Number(n || 0).toLocaleString("fr-FR");
}

const Boutique = {
  data: null, // { coins, booster: { price, left, total }, items: [{ item, price, owned }] }
  tab: "booster",
  pick: null,
  confirming: false,
  bought: null, // dernier achat : { item, reason }

  async request(path = "", body) {
    const owner = Account.user?.id;
    if (!owner) throw Error("Session expirée.");
    if (body && !Offline.canWrite()) throw Error(AUTH_OFFLINE);
    const response = await fetch(BOUTIQUE_API + path, {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        "X-DexVault-Account": owner,
        ...(body && {
          "Content-Type": "application/json",
          "X-CSRF-Token": Account.csrf,
        }),
      },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    });
    const result = await response.json().catch(() => ({}));
    if (owner !== Account.user?.id) throw Error("Compte modifié.");
    if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
    return result;
  },
  async load() {
    this.data = await this.request();
    this.paintCoins(this.data.coins);
    return this.data;
  },

  // Solde affiché partout (Mon compte, profil, fenêtre du niveau).
  paintCoins(coins) {
    if (!Number.isFinite(coins)) return;
    document.querySelectorAll("[data-coins]").forEach((el) => {
      el.textContent = coinText(coins);
    });
  },

  // Ligne dorée « 1 240 éclats · Boutique » sous la barre d'XP.
  moneyHtml(coins) {
    return `${coinIcon("big")}<b data-coins>${coinText(coins)}</b><small>éclats</small><span class="bq-shop">Boutique</span>`;
  },

  // ---------- Articles ----------
  items() {
    const d = this.data;
    if (!d) return [];
    const list = [];
    if (this.tab === "booster")
      list.push({
        item: "booster",
        kind: "booster",
        name: "Booster de thème",
        price: d.booster.price,
        owned: d.booster.left < 1,
      });
    for (const it of d.items) {
      const [kind, id] = it.item.split(":");
      if (this.tab !== kind) continue;
      list.push({
        ...it,
        kind,
        id,
        name:
          kind === "frame"
            ? DRESSING_FRAMES[id]?.name || id
            : coverPatterns[id] || id,
      });
    }
    return list;
  },
  thumb(it) {
    if (it.kind === "booster") return Boosters.pack("thumb");
    if (it.kind === "frame") {
      const me = Players.mine || {};
      return `<span class="cm-profile-avatar dv-frame dv-frame-${it.id} dv-ring">${profileAvatar(me.displayName || Account.user?.displayName || "", me.avatarCardId, "small")}</span>`;
    }
    return `<span class="dv-cover" data-pattern="${esc(it.id)}"></span>`;
  },
  tag(it) {
    if (it.kind === "booster" && it.owned)
      return `<small class="bq-owned">Tous gagnés</small>`;
    if (it.owned) return `<small class="bq-owned">✓ Obtenu</small>`;
    return `<small class="bq-price">${coinIcon()}${coinText(it.price)}</small>`;
  },

  // ---------- Fenêtre ----------
  // Plus d'onglet « Tout » (demande d'Evan, 21/12/2026) : la Boutique
  // s'ouvre sur les Boosters.
  async open(tab = "booster", pick = null) {
    if (!Account.user) return;
    this.tab = ["booster", "frame", "cover"].includes(tab) ? tab : "booster";
    this.pick = pick;
    this.confirming = false;
    this.bought = null;
    modal(`<div class="cv-fenetre dv-window bq-window">
      <div class="cv-tete"><h2>Boutique</h2><div class="dv-head-buttons"><span class="bq-balance">${coinIcon()}<b data-coins>${coinText(this.data?.coins)}</b></span><button type="button" class="cv-fermer" data-bq-close aria-label="Fermer">✕</button></div></div>
      <div class="dv-body"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></div>
    </div>`);
    const shell = $("#modalbody .bq-window");
    const decor = Boosters.current();
    shell.style.setProperty(
      "--dv-day",
      `url("${new URL(Boosters.preview(decor, false), document.baseURI).href}")`,
    );
    shell.style.setProperty(
      "--dv-night",
      `url("${new URL(Boosters.preview(decor, true), document.baseURI).href}")`,
    );
    $("#modalbody [data-bq-close]").onclick = closeModal;
    const panel = $("#modalbody .dv-body");
    try {
      await Promise.all([
        this.load(),
        Players.mine ? null : Players.loadMine?.(),
        // Thèmes gagnés et boosters fermés : sans eux, la vitrine du
        // booster s'affiche quand même (compteur du serveur).
        Boosters.load().catch(() => null),
      ]);
    } catch (e) {
      if (panel?.isConnected) {
        panel.innerHTML = `<p class="dv-error">${esc(e.message)}</p><button class="cv-blanc" type="button">Réessayer</button>`;
        panel.querySelector("button").onclick = () => this.open(tab, pick);
      }
      return;
    }
    if (panel?.isConnected) this.draw();
  },
  section(title, list, count) {
    if (!list.length) return "";
    return `<div class="dv-list"><div class="dv-summary"><strong>${title}</strong><span>${count}</span></div>
      <div class="dv-grid">${list
        .map(
          (
            it,
          ) => `<button type="button" class="dv-item${it.owned ? " bq-done" : ""}${it.item === this.pick ? " picked" : ""}" data-bq-item="${esc(it.item)}" aria-pressed="${it.item === this.pick}">
          <span class="dv-pic">${this.thumb(it)}</span>
          <span class="dv-name">${esc(it.name)}</span>
          ${this.tag(it)}
        </button>`,
        )
        .join("")}</div></div>`;
  },
  draw() {
    const body = $("#modalbody .bq-window .dv-body");
    if (!body || !this.data) return;
    const d = this.data;
    const items = this.items();
    const chosen = items.find((it) => it.item === this.pick);
    const of = (kind) => items.filter((it) => it.kind === kind);
    const owned = (kind) =>
      d.items.filter((it) => it.item.startsWith(kind + ":") && it.owned).length;
    const total = (kind) =>
      d.items.filter((it) => it.item.startsWith(kind + ":")).length;
    const tabs = [
      ["booster", "Boosters"],
      ["frame", "Cadres"],
      ["cover", "Couvertures"],
    ];
    body.innerHTML = `<div class="dv-sheet">
      <div class="dv-tabs" role="tablist">${tabs
        .map(
          ([key, label]) =>
            `<button type="button" role="tab" data-bq-tab="${key}" aria-selected="${this.tab === key}">${label}</button>`,
        )
        .join("")}</div>
      <div class="bq-scroll">
        ${of("booster").length ? this.boosterHtml() : ""}
        ${this.section("Cadres", of("frame"), `${owned("frame")} / ${total("frame")}`)}
        ${this.section("Couvertures", of("cover"), `${owned("cover")} / ${total("cover")}`)}
      </div>
      <div class="dv-detail" aria-live="polite">${this.detailHtml(chosen)}</div>
    </div>`;
    body.querySelectorAll("[data-bq-tab]").forEach(
      (b) =>
        (b.onclick = () => {
          this.tab = b.dataset.bqTab;
          this.confirming = false;
          if (!this.items().some((it) => it.item === this.pick))
            this.pick = null;
          this.draw();
        }),
    );
    body.querySelectorAll("[data-bq-item]").forEach(
      (b) =>
        (b.onclick = () => {
          const scroll = body.querySelector(".bq-scroll").scrollTop;
          this.pick = b.dataset.bqItem;
          this.confirming = false;
          this.bought = null;
          this.draw();
          body.querySelector(".bq-scroll").scrollTop = scroll;
          body.querySelector(".picked")?.focus({ preventScroll: true });
        }),
    );
    const on = (key, fn) => {
      const b = body.querySelector(`[data-bq-${key}]`);
      if (b) b.onclick = fn;
    };
    on("buy", () => {
      this.confirming = true;
      this.draw();
    });
    on("cancel", () => {
      this.confirming = false;
      this.draw();
    });
    on("confirm", () => this.buy(chosen));
    on("hero-buy", () => {
      this.pick = "booster";
      this.confirming = true;
      this.bought = null;
      this.draw();
    });
    on("booster", () => {
      const reason = this.bought?.reason;
      closeModal();
      if (reason) Boosters.open({ reason });
    });
    on("waiting", () => {
      const booster = Boosters.data?.closed?.[0];
      closeModal();
      if (booster) Boosters.open(booster);
    });
    body.querySelectorAll("[data-bq-theme]").forEach(
      (b) =>
        (b.onclick = () => {
          closeModal();
          Dressing.open("theme", b.dataset.bqTheme);
        }),
    );
    // Personnaliser s'ouvre directement sur ce qu'on vient d'acheter.
    on("wear", () => {
      if (!chosen) return;
      closeModal();
      Dressing.open(chosen.kind, chosen.id);
    });
  },
  // Couverture choisie : posée sur un vrai classeur du joueur (le premier,
  // sinon un classeur vide) pour la voir en grand avant d'acheter.
  coverPreview(id) {
    const own =
      typeof state === "object" && state?.binders?.length
        ? state.binders[0]
        : null;
    const binder = {
      name: own?.name || "Mon classeur",
      icon: own?.icon,
      slots: own?.slots || [],
      pageSize: own?.pageSize || 9,
      pageCount: own?.pageCount || 1,
    };
    const { color, effect } = coverLayers(own?.cover);
    return `<div class="binder-shelf single bq-cover-tile" aria-hidden="true"><div class="binder-tile" ${coverAttrs({ color, pattern: effect, art: id })}>${binderTileContent(binder)}</div></div>`;
  },
  // ---------- Vitrine du booster ----------
  // Thèmes gagnés : la liste des boosters si on l'a, sinon le compteur du
  // serveur (un booster fermé promet déjà un thème).
  themesWon() {
    const d = this.data;
    const known = Boosters.data?.themes;
    return known
      ? known.length
      : d.booster.total - d.booster.left - this.closedBoosters().length;
  },
  closedBoosters() {
    return Boosters.data?.closed || [];
  },
  boosterHtml() {
    const d = this.data;
    const won = this.themesWon();
    const total = d.booster.total;
    const coins = d.coins;
    const price = d.booster.price;
    const picked = this.pick === "booster";
    let action;
    if (this.bought?.item === "booster")
      action = `<button type="button" class="cv-blanc" data-bq-booster>Ouvrir mon booster</button>`;
    else if (d.booster.left < 1)
      action = `<p class="bq-hero-done">✓ Tous les thèmes sont à toi</p>`;
    else if (picked && this.confirming)
      action = `<p class="bq-line"><span>Il te restera</span><span>${coinIcon()}${coinText(coins - price)}</span></p>
        <div class="dv-actions"><button type="button" class="cv-verre-bouton" data-bq-cancel>Annuler</button><button type="button" class="cv-blanc" data-bq-confirm>${coinIcon()}Acheter</button></div>`;
    else if (coins < price) {
      const missing = price - coins;
      action = `<p class="dv-need">Encore ${coinText(missing)} éclat${missing > 1 ? "s" : ""}</p><progress aria-label="Éclats" value="${coins}" max="${price}"></progress>`;
    } else
      action = `<button type="button" class="cv-blanc" data-bq-hero-buy>${coinIcon()}Acheter · ${coinText(price)}</button>`;
    const closed = this.closedBoosters().length;
    const waiting =
      closed && this.bought?.item !== "booster"
        ? `<button type="button" class="bq-waiting" data-bq-waiting>
          ${Boosters.pack("thumb bq-waiting-pack")}
          <span>${closed > 1 ? `${closed} boosters à ouvrir` : "1 booster à ouvrir"}</span>
          <em>Ouvrir</em>
        </button>`
        : "";
    return `<section class="bq-hero" aria-label="Booster de thème">
        <span class="bq-hero-pack">${Boosters.pack("bq-hero-sachet")}<span class="bq-hero-mystery" aria-hidden="true">?</span></span>
        <div class="bq-hero-side">
          <strong>Booster de thème</strong>
          <span class="bq-hero-count"><progress aria-label="Thèmes gagnés" value="${won}" max="${total}"></progress><small>${won} / ${total} thèmes</small></span>
          <div class="bq-hero-action" aria-live="polite">${action}</div>
        </div>
      </section>
      ${waiting}
      ${this.tab === "booster" ? this.themesHtml(won, total) : ""}`;
  },
  // Grille des thèmes : gagnés en clair (on peut les mettre), les autres
  // floutés avec un « ? ».
  themesHtml(won, total) {
    const owned = new Set(Boosters.data?.themes || []);
    if (!Boosters.data) return "";
    const tiles = Object.keys(BOOSTER_THEMES)
      .map((id) => {
        const theme = BOOSTER_THEMES[id];
        const art = `style="--bq-art:url('${new URL(Boosters.preview(id), document.baseURI).href}')"`;
        return owned.has(id)
          ? `<button type="button" class="bq-theme won" data-bq-theme="${id}" ${art}><span>${esc(theme.name)}</span></button>`
          : `<span class="bq-theme locked" ${art}><b aria-hidden="true">?</b><span>${esc(theme.name)}</span></span>`;
      })
      .join("");
    const left = total - won;
    return `<div class="dv-list"><div class="dv-summary"><strong>Thèmes à gagner</strong><span>${left > 0 ? `${left} restant${left > 1 ? "s" : ""}` : "Tous gagnés"}</span></div>
      <div class="bq-themes">${tiles}</div></div>`;
  },
  detailHtml(chosen) {
    // Le booster s'achète dans sa vitrine, en haut.
    if (chosen?.kind === "booster") return "";
    const html = this.detailInner(chosen);
    if (!html || chosen.kind !== "cover") return html;
    return `<div class="bq-cover-pick">${this.coverPreview(chosen.id)}<div class="bq-cover-side">${html}</div></div>`;
  },
  detailInner(chosen) {
    if (!chosen) return "";
    const coins = this.data.coins;
    const head = `<strong>${esc(chosen.name)}</strong>`;
    if (this.bought?.item === chosen.item) {
      if (chosen.kind === "booster")
        return `${head}<div class="dv-actions"><button type="button" class="cv-blanc" data-bq-booster>Ouvrir mon booster</button></div>`;
      return `${head}<div class="dv-actions"><button type="button" class="cv-blanc" data-bq-wear>${chosen.kind === "cover" ? "Mettre sur un classeur" : "Porter"}</button></div>`;
    }
    if (chosen.owned)
      return chosen.kind === "booster"
        ? `${head}<p class="dv-need">Tu as déjà tous les thèmes</p>`
        : `${head}<div class="dv-actions"><p class="dv-worn">✓ Obtenu</p><button type="button" class="cv-blanc" data-bq-wear>${chosen.kind === "cover" ? "Mettre sur un classeur" : "Porter"}</button></div>`;
    if (this.confirming)
      return `${head}
        <p class="bq-line"><span>Prix</span><span>${coinIcon()}${coinText(chosen.price)}</span></p>
        <p class="bq-line"><span>Il te restera</span><span>${coinIcon()}${coinText(coins - chosen.price)}</span></p>
        <div class="dv-actions"><button type="button" class="cv-verre-bouton" data-bq-cancel>Annuler</button><button type="button" class="cv-blanc" data-bq-confirm>${coinIcon()}Acheter</button></div>`;
    if (coins < chosen.price) {
      const missing = chosen.price - coins;
      return `${head}<p class="dv-need">Encore ${coinText(missing)} éclat${missing > 1 ? "s" : ""}</p><progress aria-label="Éclats" value="${coins}" max="${chosen.price}"></progress>`;
    }
    return `${head}<div class="dv-actions"><button type="button" class="cv-blanc" data-bq-buy>${coinIcon()}Acheter · ${coinText(chosen.price)}</button></div>`;
  },
  async buy(chosen) {
    if (!chosen) return;
    const button = $("#modalbody [data-bq-confirm]");
    if (button) button.disabled = true;
    try {
      const result = await this.request("/acheter", { item: chosen.item });
      this.data = result;
      this.confirming = false;
      this.bought = { item: chosen.item, reason: result.reason };
      this.paintCoins(result.coins);
      if (Levels.data) Levels.data.coins = result.coins;
      toast(
        chosen.kind === "booster"
          ? "Booster acheté !"
          : `${chosen.name} acheté !`,
      );
      // Personnaliser et les boosters relisent ce qui vient d'être acheté.
      await Promise.allSettled([Dressing.load(), Boosters.load()]);
      this.draw();
    } catch (e) {
      this.confirming = false;
      this.draw();
      const detail = $(
        chosen.kind === "booster"
          ? "#modalbody .bq-window .bq-hero-action"
          : "#modalbody .bq-window .dv-detail",
      );
      if (detail)
        detail.insertAdjacentHTML(
          "beforeend",
          `<p class="dv-error">${esc(e.message)}</p>`,
        );
    }
  },
};

// Caddie de la barre du haut (demande d'Evan, 21 décembre 2026) : ouvre la
// Boutique depuis la collection et l'Espace Commu, à côté de la cloche, des
// messages et du ☰ (css/boutique.css).
const boutiqueButton = document.getElementById("boutique-button");
if (boutiqueButton) boutiqueButton.onclick = () => Boutique.open();
