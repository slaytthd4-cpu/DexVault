/**
 * Pièces et Boutique (demande d'Evan, 18 décembre 2026).
 * Chaque XP gagnée rapporte autant de pièces (objectifs du jour, série,
 * badges : server/levels.cjs). Les pièces achètent les boosters de thème,
 * les cadres et les couvertures exclusives ; les prix viennent du serveur
 * (server/boutique.cjs). Les titres et les décors légendaires ne
 * s'achètent pas : ils se gagnent (core/dressing.js).
 * Même fenêtre de verre que Personnaliser (css/dressing.css) : on choisit
 * une case, puis « Acheter », puis on confirme.
 */
const BOUTIQUE_API = "/api/boutique";

// Petite pièce dorée (css/boutique.css).
function coinIcon(extra = "") {
  return `<span class="bq-coin${extra ? " " + extra : ""}" aria-hidden="true"></span>`;
}
function coinText(n) {
  return Number(n || 0).toLocaleString("fr-FR");
}

const Boutique = {
  data: null, // { coins, booster: { price, left, total }, items: [{ item, price, owned }] }
  tab: "all",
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

  // Ligne dorée « 1 240 pièces · Boutique » sous la barre d'XP.
  moneyHtml(coins) {
    return `${coinIcon("big")}<b data-coins>${coinText(coins)}</b><small>pièces</small><span class="bq-shop">Boutique</span>`;
  },

  // ---------- Articles ----------
  items() {
    const d = this.data;
    if (!d) return [];
    const list = [];
    if (this.tab === "all" || this.tab === "booster")
      list.push({
        item: "booster",
        kind: "booster",
        name: "Booster de thème",
        price: d.booster.price,
        owned: d.booster.left < 1,
      });
    for (const it of d.items) {
      const [kind, id] = it.item.split(":");
      if (this.tab !== "all" && this.tab !== kind) continue;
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
  async open(tab = "all", pick = null) {
    if (!Account.user) return;
    this.tab = tab;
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
    return `<div class="dv-summary"><strong>${title}</strong><span>${count}</span></div>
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
        .join("")}</div>`;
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
      ["all", "Tout"],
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
        ${this.section("Booster de thème", of("booster"), `${d.booster.total - d.booster.left} / ${d.booster.total} thèmes`)}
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
    on("booster", () => {
      const reason = this.bought?.reason;
      closeModal();
      if (reason) Boosters.open({ reason });
    });
    on("wear", () => {
      const kind = chosen?.kind;
      closeModal();
      Dressing.open(kind);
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
  detailHtml(chosen) {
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
      return `${head}<p class="dv-need">Encore ${coinText(missing)} pièce${missing > 1 ? "s" : ""}</p><progress aria-label="Pièces" value="${coins}" max="${chosen.price}"></progress>`;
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
      const detail = $("#modalbody .bq-window .dv-detail");
      if (detail)
        detail.insertAdjacentHTML(
          "beforeend",
          `<p class="dv-error">${esc(e.message)}</p>`,
        );
    }
  },
};
