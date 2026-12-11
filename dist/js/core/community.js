/**
 * Espace Commu (docs/COMMUNAUTE.md) : le Fil, comme dans la maquette validée.
 * - En haut, trois pastilles : Pour toi (les publications), Authentification
 *   de cartes (core/legit.js) et Échanges (core/echanges.js). La loupe ouvre
 *   Explorer (core/explorer.js), une page avec « ‹ » pour revenir au Fil.
 * - Un #hashtag ou une publication seule s'ouvrent aussi avec « ‹ ».
 * - Après chaque modification enregistrée de la collection, l'appli envoie
 *   encore ses nouveautés (cartes ajoutées, badges, extensions complétées) au
 *   serveur (CollectionSync.change → shareNews), même si le fil des amis
 *   n'est plus affiché.
 * - Réservé pour l'instant aux comptes de test (server/dev-access.cjs,
 *   newNavigation dans core/navigation.js).
 */
const COMMUNITY_TABS = [
  ["fil", "Pour toi"],
  ["vraifaux", "Authentification de cartes"],
  ["echanges", "Échanges"],
];
// Pastilles pas encore construites : un simple « Bientôt ».
const COMMUNITY_SOON = {};
// Pastilles construites dans leur propre fichier : (main) => dessine la page.
const COMMUNITY_VIEWS = {
  vraifaux: (main) => legitView(main),
};

const Community = {
  data: null, // première page : { items, pokes, pokedRecently, sharing, more, next }
  older: [], // pages suivantes (« Voir plus »)
  failed: false,
  loadedAt: 0,
  loading: null,
  tab: "fil",
  feed: "all",
  postFilter: {},
  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const response = await fetch("/api/community/feed", {
          credentials: "same-origin",
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error();
        this.data = await response.json();
        this.older = [];
        this.failed = false;
        this.loadedAt = Date.now();
      } catch {
        this.failed = !this.data;
      } finally {
        this.loading = null;
      }
      return this.data;
    })();
    return this.loading;
  },
  async loadMore() {
    const next = this.older.length
      ? this.older[this.older.length - 1].next
      : this.data?.next;
    if (!next) return null;
    const response = await fetch(
      "/api/community/feed?before=" + encodeURIComponent(next),
      { credentials: "same-origin", signal: AbortSignal.timeout(15000) },
    );
    if (!response.ok) throw Error("Le fil est momentanément indisponible.");
    const page = await response.json();
    this.older.push(page);
    return page;
  },
  async act(action, body) {
    if (!Offline.canWrite()) return null;
    const response = await fetch("/api/community/" + action, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": Account.csrf,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
    return result;
  },
  // Dernière visite de la page (sur cet appareil) : pour la pastille.
  // Préférence d'affichage de l'appareil (core/preferences.js), comme le thème.
  seenAt() {
    const value = DisplayPreferences.read().communauteVue;
    return Number.isFinite(value) ? value : 0;
  },
  markSeen() {
    DisplayPreferences.set("communauteVue", Date.now());
  },
  // Nouveautés des amis et coucous reçus depuis la dernière visite.
  unseen() {
    if (!this.data) return 0;
    const seen = this.seenAt();
    const fresh = (at) => new Date(at).getTime() > seen;
    return (
      this.data.items.filter((i) => !i.mine && fresh(i.at)).length +
      this.data.pokes.filter((p) => fresh(p.at)).length
    );
  },
  // Les anciens liens de notification de coucou ouvrent l’onglet Amis.
  // Lien « ?vue=communaute » (partage, notification sur le téléphone) :
  // une publication (`post`), une demande d'authentification
  // (`authentification`) ou le Fil.
  readLink(url = window.location.href) {
    const target = new URL(url);
    const params = target.searchParams;
    if (params.get("vue") !== "communaute") return false;
    const id = params.get("post");
    const legit = params.get("authentification");
    if (url === window.location.href) {
      for (const key of ["vue", "post", "authentification"]) params.delete(key);
      const rest = params.toString();
      history.replaceState(
        history.state,
        "",
        window.location.pathname +
          (rest ? "?" + rest : "") +
          window.location.hash,
      );
    }
    if (!newNavigation()) return true;
    if (legit && /^[0-9a-f-]{36}$/.test(legit)) openLegit(legit);
    else openCommunity("fil", "all", id ? { id } : {});
    return true;
  },
  // Après un enregistrement réussi : cartes ajoutées et badges gagnés.
  shareNews(previous) {
    // Communauté réservée aux comptes de test pour l'instant (dev-access).
    if (!newNavigation()) return;
    if (PlayerProfile.data?.visibility === "private") return;
    const body = communityNews(previous, state);
    if (!body) return;
    this.act("news", body).catch(() => {
      /* jamais bloquant : la carte est bien enregistrée */
    });
  },
};

function communitySpecial(cardId) {
  try {
    return ["art", "gold", "shiny"].includes(
      rarityHolo(cardRarities().get(cardId) || ""),
    );
  } catch {
    return false;
  }
}

// Ce qui a changé entre deux états de la collection, prêt à partager.
function communityNews(before, after) {
  const counts = (cards) => {
    const map = new Map();
    for (const r of cards)
      if (r.cardId && byCard.has(r.cardId))
        map.set(r.cardId, (map.get(r.cardId) || 0) + Number(r.qty || 1));
    return map;
  };
  const old = counts(before.cards),
    now = counts(after.cards);
  let count = 0;
  const added = [];
  for (const [id, qty] of now) {
    const gain = qty - (old.get(id) || 0);
    if (gain > 0) {
      count += gain;
      added.push(id);
    }
  }
  const price = (id) => cardTrend(id) ?? -1;
  added.sort(
    (a, b) =>
      Number(communitySpecial(b)) - Number(communitySpecial(a)) ||
      price(b) - price(a),
  );
  const body = {};
  if (count)
    body.cards = {
      count,
      ids: added.slice(0, 6),
      special: added.filter(communitySpecial).slice(0, 6),
    };
  try {
    const rank = (e) => (e.kind === "secret" ? (e.found ? 0 : -1) : e.tier);
    const was = new Map(
      badgeEntries(myBadgeMetrics(before)).map((e) => [e.key, rank(e)]),
    );
    const metricsAfter = myBadgeMetrics(after);
    // Extensions complétées : plus des badges, mais toujours dans le fil.
    const completed = (m) =>
      [...m.sets]
        .filter(([id, have]) => {
          const set = bySet.get(id);
          return set?.available && have >= set.available;
        })
        .map(([id]) => id);
    const doneBefore = new Set(completed(myBadgeMetrics(before)));
    body.badges = badgeEntries(metricsAfter)
      .filter((e) => rank(e) > (was.get(e.key) ?? -1))
      .map((e) =>
        e.kind === "secret" ? { key: e.key } : { key: e.key, tier: e.tier },
      )
      .concat(
        completed(metricsAfter)
          .filter((id) => !doneBefore.has(id))
          .map((id) => ({ key: "s:" + id, tier: 3 })),
      )
      .slice(0, 20);
    if (!body.badges.length) delete body.badges;
  } catch {
    /* badges indisponibles (catalogue en cours de chargement) */
  }
  return Object.keys(body).length ? body : null;
}

function openCommunity(tab = "fil", feed = "all", postFilter = {}) {
  Community.tab =
    tab === "explorer" ||
    tab === "echanges" ||
    COMMUNITY_SOON[tab] ||
    COMMUNITY_VIEWS[tab]
      ? tab
      : "fil";
  Community.feed = feed;
  Community.postFilter = postFilter || {};
  Community.failed = false;
  if (page === "Communauté") render();
  else visitSection("Communauté");
}

// Pastilles du Fil (maquette) : la choisie est blanche.
function communityTabs() {
  return `<div class="cm-pills cm-pills-fill" role="tablist" aria-label="Espace Commu">${COMMUNITY_TABS.map(
    ([key, label]) =>
      `<button type="button" role="tab" data-community-tab="${key}" aria-selected="${Community.tab === key}">${label}</button>`,
  ).join("")}</div>`;
}

function bindCommunityTabs(main) {
  main.querySelectorAll("[data-community-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        if (
          Community.tab === b.dataset.communityTab &&
          !Object.keys(Community.postFilter).length
        )
          return;
        Community.tab = b.dataset.communityTab;
        Community.postFilter = {};
        communityView();
        $(`[data-community-tab="${Community.tab}"]`)?.focus({
          preventScroll: true,
        });
      }),
  );
}

function communityAgo(at) {
  const seconds = (Date.now() - new Date(at).getTime()) / 1000;
  if (seconds < 60) return "à l’instant";
  if (seconds < 3600) return `il y a ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `il y a ${Math.floor(seconds / 3600)} h`;
  if (seconds < 172800) return "hier";
  if (seconds < 7 * 86400) return `il y a ${Math.floor(seconds / 86400)} jours`;
  return new Date(at).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
  });
}

function communityView() {
  const main = $("#main");
  if (
    !["explorer", "echanges"].includes(Community.tab) &&
    !COMMUNITY_SOON[Community.tab] &&
    !COMMUNITY_VIEWS[Community.tab]
  )
    Community.tab = "fil";
  // La page d'une authentification ne se rouvre que depuis sa pastille.
  if (Community.tab !== "vraifaux" && typeof Legit === "object")
    Legit.open = null;
  const filter = Community.postFilter || {};
  // Explorer, un #hashtag ou une publication seule : page avec « ‹ ».
  if (Community.tab === "explorer") {
    commuSubPage("Explorer", () => openCommunity("fil"));
    main.innerHTML = `<section class="cm-page" aria-label="Explorer">${Explorer.html()}</section>`;
    commuBackButton(main);
    Explorer.bind(main);
    return;
  }
  if (Community.tab === "fil" && (filter.id || filter.tag)) {
    commuSubPage(filter.tag ? "#" + filter.tag : "Publication", () =>
      openCommunity(filter.fromExplorer ? "explorer" : "fil"),
    );
    main.innerHTML = `<section class="cm-page" aria-label="${filter.tag ? "Publications #" + esc(filter.tag) : "Publication"}">${Posts.feedHtml()}</section>`;
    commuBackButton(main);
    Posts.bindFeed(main, { scope: "all", ...filter });
    return;
  }
  $("#title").textContent = "DexVault";
  if (COMMUNITY_VIEWS[Community.tab])
    return COMMUNITY_VIEWS[Community.tab](main);
  if (COMMUNITY_SOON[Community.tab]) {
    const [icon, title] = COMMUNITY_SOON[Community.tab];
    main.innerHTML = `<section class="cm-page" aria-label="${title}">
      ${communityTabs()}
      ${commuSoon(icon, title)}
    </section>`;
    bindCommunityTabs(main);
    return;
  }
  if (Community.tab === "echanges") {
    main.innerHTML = `<section class="cm-page" aria-label="Échanges">
      ${communityTabs()}
      ${tradesSection()}
    </section>
    <button type="button" class="mk-fab tr-fab" id="tr-new" aria-label="Proposer un échange">${TRADE_ICON}<span aria-hidden="true">${COMMU_ICONS.plus}</span></button>`;
    bindCommunityTabs(main);
    $("#tr-new").onclick = () => openPostComposer(() => {}, { trade: true });
    drawTrades(main);
    return;
  }
  main.innerHTML = `<section class="cm-page" aria-label="Pour toi">
    ${communityTabs()}
    ${Posts.feedHtml()}
  </section>`;
  bindCommunityTabs(main);
  Posts.bindFeed(main, { scope: "all" });
}
