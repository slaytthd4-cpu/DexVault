/**
 * Colonne de droite sur grand écran (maquette « DexVault sur ordinateur ») :
 * chaque espace montre un extrait de l'autre (demande d'Evan du 22/12/2026).
 * - Ma collection : dernières publications, annonces du Marché et échanges de
 *   l'Espace Commu, puis ses classeurs ;
 * - Espace Commu : la recherche, la valeur de sa collection, ses dernières
 *   cartes et ses classeurs, puis des joueurs à suivre et les # tendance.
 * Seulement pour les comptes qui ont l'Espace Commu (newNavigation) et sur
 * certaines pages ; sur les autres (cartes, statistiques, classeur ouvert,
 * messages…), le contenu garde toute la largeur. Affichée à partir de
 * 1 100 px de large (css/menu-ordinateur.css). Rien n'est nouveau : tout
 * vient de ce que l'appli montre déjà ailleurs.
 */
const COLONNE_PAGES = {
  collection: ["Accueil", "Classeurs", "Souhaits", "Notifications", "Compte"],
  commu: ["Communauté", "Marché", "Notifications", "Profil"],
};

const ColonneDroite = {
  key: "",
  posts: null,
  explore: null,
  trainers: null,
  listings: null,
  trades: null,
  loadedAt: 0,
  loading: null,
  element() {
    return document.getElementById("colonne-droite");
  },
  wanted() {
    if (!newNavigation()) return false;
    const espace = Espace.current === "commu" ? "commu" : "collection";
    // Explorer montre déjà la recherche, les tendances et les dresseurs à
    // suivre : pas de colonne, sinon tout y serait en double.
    if (
      espace === "commu" &&
      page === "Communauté" &&
      typeof Community !== "undefined" &&
      Community.tab === "explorer"
    )
      return false;
    return COLONNE_PAGES[espace].includes(page);
  },
  // Appelé à chaque affichage (render, core/navigation.js).
  sync() {
    const root = this.element();
    if (!root) return;
    const on = this.wanted();
    document.body.classList.toggle("avec-colonne", on);
    root.hidden = !on;
    if (!on) {
      this.key = "";
      return;
    }
    if (!window.matchMedia("(min-width: 1100px)").matches) return;
    const key = Espace.current + "|" + page;
    if (key !== this.key) {
      this.key = key;
      this.draw();
    }
    this.load();
  },
  // Publications et tendances relues au plus toutes les 2 minutes.
  load() {
    if (this.loading || Date.now() - this.loadedAt < 120000) return;
    this.loading = Promise.all([
      postsRequest("?scope=all").catch(() => null),
      explorerRead().catch(() => null),
      explorerRead("/dresseurs").catch(() => null),
      marketRequest("").catch(() => null),
      Trades.get("").catch(() => null),
    ])
      .then(([posts, explore, trainers, market, trades]) => {
        if (posts) this.posts = posts.items || [];
        if (explore) this.explore = explore;
        if (trainers) this.trainers = trainers.collectors || [];
        if (market) this.listings = market.items || [];
        if (trades) this.trades = trades.items || [];
        this.loadedAt = Date.now();
        if (this.key && !this.element()?.hidden) this.draw();
      })
      .finally(() => (this.loading = null));
  },
  draw() {
    const root = this.element();
    if (!root) return;
    root.innerHTML =
      Espace.current === "commu" ? this.commuHtml() : this.collectionHtml();
    this.bind(root);
    if (root.querySelector("[data-binder-value]")) showBinderValues();
    const value = root.querySelector("[data-cd-valeur]");
    if (value)
      loadMarketPrices(
        state.cards.filter((r) => r.cardId).map((r) => r.cardId),
      ).then((ok) => {
        if (value.isConnected)
          value.textContent = ok
            ? euros.format(collectionValuation().value)
            : "—";
      });
  },
  // Titre d'une tuile, avec le raccourci vers la page entière.
  head(title, to) {
    return `<div class="cd-head"><h2>${title}</h2><button type="button" class="cd-plus" data-cd-go="${to}" aria-label="${title} : tout voir">Tout voir ›</button></div>`;
  },
  thumb(id) {
    const src = avatarSource(byCard.get(id));
    return src
      ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">`
      : "";
  },
  // Ma collection : un extrait de l'Espace Commu, puis ses classeurs.
  collectionHtml() {
    return (
      this.postsHtml() +
      this.marketHtml() +
      this.tradesHtml() +
      (page === "Classeurs" ? "" : this.bindersHtml(4))
    );
  },
  postsHtml() {
    const items = (this.posts || []).slice(0, 3);
    if (!items.length) return "";
    return `<section class="cd-tile">
      ${this.head("Dans l’Espace Commu", "fil")}
      <ul class="cd-list">${items
        .map((post) => {
          const card = post.highlightCardId || post.cards?.[0];
          return `<li><button type="button" class="cd-row" data-cd-post="${esc(post.id)}">
          ${profileAvatar(post.author.displayName, post.author.avatarCardId, "small")}
          <span class="cd-row-text"><b>${esc(post.author.displayName)}</b><small>${esc(post.body || (post.kind === "booster" ? "Ouverture de booster" : "Publication"))}</small></span>
          ${card ? `<span class="cd-thumb">${this.thumb(card)}</span>` : ""}
        </button></li>`;
        })
        .join("")}</ul>
    </section>`;
  },
  marketHtml() {
    const items = (this.listings || [])
      .filter((item) => !item.mine && !item.sold)
      .slice(0, 3);
    if (!items.length) return "";
    return `<section class="cd-tile">
      ${this.head("Au Marché", "marche")}
      <div class="cd-cards">${items
        .map(
          (item) =>
            `<button type="button" class="cd-card" data-cd-listing="${esc(item.id)}" aria-label="${esc(item.cardName)}, ${esc(marketPrice(item.price))}">${this.thumb(item.cardId)}<b>${esc(marketPrice(item.price))}</b></button>`,
        )
        .join("")}</div>
    </section>`;
  },
  tradesHtml() {
    const items = (this.trades || []).filter((t) => !t.mine).slice(0, 2);
    if (!items.length) return "";
    const side = (ids) =>
      `<span class="cd-side">${ids
        .slice(0, 2)
        .map((id) => `<span class="cd-thumb">${this.thumb(id)}</span>`)
        .join("")}</span>`;
    return `<section class="cd-tile">
      ${this.head("Échanges", "echanges")}
      <ul class="cd-list">${items
        .map(
          (
            t,
          ) => `<li><button type="button" class="cd-row" data-cd-go="echanges" aria-label="Échange de ${esc(t.author.displayName)}">
          ${profileAvatar(t.author.displayName, t.author.avatarCardId, "small")}
          <span class="cd-row-text"><b>${esc(t.author.displayName)}</b></span>
          ${side(t.give)}<span class="cd-swap" aria-hidden="true">${TRADE_ICON}</span>${side(t.want)}
        </button></li>`,
        )
        .join("")}</ul>
    </section>`;
  },
  // Espace Commu : la recherche, un extrait de sa collection, puis des
  // joueurs et des # à découvrir.
  commuHtml() {
    return `<button type="button" class="cd-search" data-cd-search>
        ${COMMU_ICONS.search}<span>Chercher un joueur, une carte, un #</span>
      </button>
      ${this.valueHtml()}${this.recentHtml()}${this.bindersHtml(3)}${this.discoverHtml()}`;
  },
  valueHtml() {
    const copies = state.cards.reduce((n, r) => n + Number(r.qty || 1), 0);
    const binders = state.binders.length;
    return `<button type="button" class="cd-tile cd-valeur" data-cd-go="stats">
        <span class="cd-label">Ma collection</span>
        <b data-cd-valeur><span class="skeleton skeleton-text"></span></b>
        <span>${copies.toLocaleString("fr-FR")} carte${copies > 1 ? "s" : ""} · ${binders} classeur${binders > 1 ? "s" : ""}</span>
        <span class="cd-pill">Voir les statistiques</span>
      </button>`;
  },
  recentHtml() {
    const cards = recentCards(4);
    if (!cards.length) return "";
    return `<section class="cd-tile">
      ${this.head("Ajoutées récemment", "cartes")}
      <div class="cd-cards cd-cards-4">${cards
        .map(
          (card) =>
            `<button type="button" class="cd-card" data-cd-card="${esc(card.id)}" aria-label="${esc(card.name)}">${this.thumb(card.id)}</button>`,
        )
        .join("")}</div>
    </section>`;
  },
  bindersHtml(max) {
    if (!state.binders.length) return "";
    return `<section class="cd-tile">
        ${this.head("Mes classeurs", "classeurs")}
        <div class="binder-shelf single cd-classeurs">${state.binders.slice(0, max).map(binderTile).join("")}</div>
      </section>`;
  },
  discoverHtml() {
    const data = this.explore;
    // Suggestions d'Explorer, sinon les dresseurs les plus suivis.
    const players = [...(data?.collectors || []), ...(this.trainers || [])]
      .filter(
        (p, i, all) =>
          p.id !== Account.user?.id &&
          all.findIndex((q) => q.id === p.id) === i,
      )
      .slice(0, 3);
    const tags = (data?.hashtags || []).slice(0, 5);
    return `${
      players.length
        ? `<section class="cd-tile"><h2>Suggestions pour toi</h2>${explorerCollectors(players, false)}</section>`
        : ""
    }
      ${
        tags.length
          ? `<section class="cd-tile"><h2>Tendances</h2><ul class="cd-list">${tags
              .map(
                ({ tag, count }) =>
                  `<li><button type="button" class="cd-row cd-tag" data-cd-tag="${esc(tag)}"><span class="cd-row-text"><b>#${esc(tag)}</b><small>${count} publication${count === 1 ? "" : "s"}</small></span></button></li>`,
              )
              .join("")}</ul></section>`
          : ""
      }`;
  },
  // Vers une page de l'autre espace (ou du même).
  visit(to) {
    const commu = ["fil", "marche", "echanges"].includes(to);
    Passage.vers(commu ? "commu" : "collection", () => {
      if (to === "marche") go("Marché");
      else if (commu) openCommunity(to);
      else
        go(
          {
            stats: "Statistiques",
            cartes: "Mes cartes",
            classeurs: "Classeurs",
          }[to],
        );
    });
  },
  bind(root) {
    root.onclick = (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      const d = button.dataset;
      if (d.cdGo) this.visit(d.cdGo);
      else if (d.list) {
        Passage.vers("collection", () => openBinder(d.list));
      } else if (d.cdCard) cardDetail(d.cdCard);
      else if (d.cdListing) {
        const item = this.listings.find(({ id }) => id === d.cdListing);
        if (item) openListing(item);
      } else if (d.cdPost) {
        Passage.vers("commu", () =>
          openCommunity("fil", "all", { id: d.cdPost }),
        );
      } else if (d.cdSearch !== undefined) openCommunity("explorer");
      else if (d.cdTag) openCommunity("fil", "all", { tag: d.cdTag });
      else if (d.explorerPlayer) openPlayer(d.explorerPlayer);
      else if (d.explorerFollow) this.follow(button);
    };
  },
  follow(button) {
    const id = button.dataset.explorerFollow;
    const following = button.getAttribute("aria-pressed") === "true";
    const player = [
      ...(this.explore?.collectors || []),
      ...(this.trainers || []),
    ].find((p) => p.id === id);
    button.disabled = true;
    Players.act(following ? "unfollow" : "follow", { id })
      .then((result) => {
        if (!result) return;
        button.setAttribute("aria-pressed", String(result.following));
        button.textContent = result.following ? "Suivi ✓" : "Suivre";
        if (result.following && player) toast(`Tu suis ${player.displayName}.`);
      })
      .catch((e) => toast(e.message, "warning"))
      .finally(() => (button.disabled = false));
  },
};

// Passer d'une fenêtre étroite à une large : la colonne se remplit.
window
  .matchMedia("(min-width: 1100px)")
  .addEventListener("change", () => ColonneDroite.sync());
