/**
 * Profils publics (docs/COMMUNAUTE.md, « Brique Profils publics ») : page
 * « Profil » d'un joueur (bannière, avatar, abonnés, Suivre / Message / ⋯,
 * tuiles de chiffres, carte Graal, vitrine) et champs du profil partagé dans
 * « Modifier mon profil ». Serveur : /api/players ; la base décide qui
 * voit quoi. Réservé pour l'instant aux comptes de test (Account.devAccess).
 */
const PLAYER_BANNERS = [
  "jardin",
  "hall",
  "catalogue",
  "badges",
  "classeurs",
  "souhaits",
  "statistiques",
  "compte-salon",
  "illustrateurs",
  "doubles",
];
const PLAYER_VISIBILITIES = [
  ["friends", "Abonnés"],
  ["players", "Joueurs DexVault"],
  ["public", "Tout le monde"],
];

const Players = {
  target: "me", // pseudo du profil ouvert, ou « me »
  trail: [], // profils et listes ouverts avant celui-ci (bouton « ‹ »)
  data: null,
  failed: false,
  loading: null,
  async load(handle = this.target) {
    this.loading = (async () => {
      try {
        const response = await fetch(
          "/api/players/" + encodeURIComponent(handle),
          { credentials: "same-origin", signal: AbortSignal.timeout(15000) },
        );
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw Error(result.error || "");
        this.data = result;
        this.failed = false;
      } catch (e) {
        this.data = null;
        this.failed = e.message || "Ce profil est momentanément indisponible.";
      } finally {
        this.loading = null;
      }
      return this.data;
    })();
    return this.loading;
  },
  // Son propre profil, pour la page Mon compte.
  mine: null,
  mineFailed: false,
  mineLoading: null,
  async loadMine() {
    if (this.mineLoading) return this.mineLoading;
    this.mineLoading = (async () => {
      try {
        const response = await fetch("/api/players/me", {
          credentials: "same-origin",
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error();
        this.mine = await response.json();
        this.mineFailed = false;
      } catch {
        this.mineFailed = !this.mine;
      } finally {
        this.mineLoading = null;
      }
      return this.mine;
    })();
    return this.mineLoading;
  },
  // Compteur « Publications » du haut du profil (migration 033). Le dernier
  // nombre connu s'affiche tout de suite, puis il est relu.
  postCounts: new Map(),
  async postCount(id) {
    const response = await fetch(
      "/api/community/posts/count?author=" + encodeURIComponent(id),
      { credentials: "same-origin", signal: AbortSignal.timeout(15000) },
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || "");
    this.postCounts.set(id, Number(result.count) || 0);
    return this.postCounts.get(id);
  },
  async act(action, body) {
    if (!Offline.canWrite()) return null;
    const response = await fetch("/api/players/" + action, {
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
};

// Profil d'un joueur, ou le sien (« me ») : l'onglet Profil de l'Espace
// Commu (maquette : décor du joueur, chiffres, onglets Posts, Vitrine,
// Souhaits, Classeurs). `tab` : l'onglet ouvert (Posts par défaut ; « avis »
// depuis une notification d'avis).
function openPlayer(handle = "me", tab = "posts") {
  const mine =
    !handle ||
    handle === "me" ||
    (Players.mine?.handle && handle === Players.mine.handle);
  Players.from =
    page === "Profil"
      ? Players.from
      : page === "Conversation"
        ? "Messages"
        : page;
  // « ‹ » revient au profil ou à la liste d'où l'on vient.
  if (mine || page !== "Profil") Players.trail = [];
  else
    Players.trail.push({
      target: Players.target,
      sub: Players.sub,
      list: Players.list,
      listOf: Players.listOf,
    });
  Players.target = mine ? "me" : handle;
  Players.data = null;
  Players.failed = false;
  Players.tab = tab;
  Players.sub = null;
  if (mine && page !== "Profil") return visitSection("Profil");
  go("Profil");
}

// Vitrine : 6 cartes au plus (server/players.cjs, MAX_SHOWCASE).
const PLAYER_SHOWCASE_MAX = 6;

function playerCardButton(id) {
  const card = byCard.get(id);
  const src = card ? avatarSource(card) : null;
  const name = card?.name || id;
  return `<button type="button" class="player-cardimg" data-card="${esc(id)}" aria-label="${esc(name)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : `<span>${esc(name)}</span>`}</button>`;
}

function playerStats(c, account = false) {
  if (!c) return `<p class="player-private">🔒 Collection privée</p>`;
  const n = (v) => Number(v || 0).toLocaleString("fr-FR");
  const value = account
    ? `<div class="player-stat value"><small>Valeur estimée${PlayerProfile.data?.showValue ? "" : " · visible par toi seul"}</small><b id="account-value">…</b></div>`
    : c.value != null
      ? `<div class="player-stat value"><small>Valeur</small><b>${esc(c.value.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }))}</b></div>`
      : "";
  return `<div class="player-stats">
    ${value}
    <div class="player-stat"><small>Cartes</small><b>${n(c.copies)}</b></div>
    <div class="player-stat"><small>Extensions</small><b>${n(c.sets)}</b></div>
    <div class="player-stat"><small>Doublons</small><b>${n(c.doubles)}</b></div>
    <div class="player-stat"><small>Souhaits</small><b>${n(c.wishes)}</b></div>
  </div>`;
}

// Carte de profil : la même partout (page Profil, Mon compte). `account` :
// version de Mon compte (avatar → nom, pseudo et avatar ; ⚙ Réglages ; valeur
// estimée sur l'appareil, visible seulement par soi si elle est cachée).
function playerCardHtml(
  p,
  { account = false, gearDot = false, stats = null } = {},
) {
  const since = new Date(p.memberSince).getFullYear();
  const grail = p.grailCardId ? byCard.get(p.grailCardId) : null;
  const actions = p.mine
    ? `<button type="button" class="primary" data-player-edit>Modifier</button>
       <button type="button" class="secondary" data-player-share>↗ Partager</button>
       ${account ? `<button type="button" class="secondary player-more" id="account-gear" aria-label="Réglages du compte">⚙${gearDot ? '<i class="account-gear-dot" aria-label="Une action à faire"></i>' : ""}</button>` : ""}`
    : `<button type="button" class="${p.iFollow ? "secondary" : "primary"}" data-player-follow aria-pressed="${p.iFollow}">${p.iFollow ? "Abonné ✓" : "+ Suivre"}</button>
       <button type="button" class="secondary" data-player-message>💬 Message</button>
       <button type="button" class="secondary player-more" data-player-more aria-label="Signaler le profil ou bloquer ${esc(p.displayName)}">⋯</button>`;
  const collection = stats || p.collection;
  const avatar = profileAvatar(p.displayName, p.avatarCardId, "big");
  const privacy =
    account && typeof PlayerProfile !== "undefined" && PlayerProfile.data
      ? `<button type="button" class="player-tag player-privacy" id="privacy-chip">${PlayerProfile.data.visibility === "private" ? "🔒 Collection privée" : "👥 Collection visible par tes abonnés"}${PlayerProfile.data.visibility !== "private" && !PlayerProfile.data.showValue ? " · valeur cachée" : ""}</button>`
      : "";
  return `<div class="player-card">
    ${account ? "" : `<div class="player-banner"><img class="day" src="img/entetes/${esc(p.banner)}.webp" alt=""><img class="night" src="img/entetes/${esc(p.banner)}-nuit.webp" alt=""></div>`}
    <div class="player-body">
      ${account ? `<button type="button" class="player-avatar account-avatar-button" id="profile-avatar" aria-label="Changer mon nom, mon pseudo ou mon avatar">${avatar}</button>` : `<div class="player-avatar">${avatar}</div>`}
      <div class="player-identity"><h2 class="player-name" id="profile-name">${esc(p.displayName)}</h2>
      <p class="player-handle">${p.handle ? "@" + esc(p.handle) + " · " : ""}Membre depuis ${since}</p></div>
      <p class="player-counts"><span><b>${p.followers.toLocaleString("fr-FR")}</b> abonné${p.followers > 1 ? "s" : ""}</span><span><b>${p.following.toLocaleString("fr-FR")}</b> abonnement${p.following > 1 ? "s" : ""}</span></p>
      <div class="player-actions">${actions}</div>
      ${p.bio ? `<p class="player-bio">${esc(p.bio)}</p>` : ""}
      ${p.favoritePokemon || privacy ? `<div class="player-tags">${p.favoritePokemon ? `<span class="player-tag">❤️ Pokémon préféré : ${esc(p.favoritePokemon)}</span>` : ""}${privacy}</div>` : ""}
      ${playerStats(collection, account)}
      ${
        p.grailCardId
          ? `<section class="player-section"><h3>Carte Graal</h3><div class="player-grail">${playerCardButton(p.grailCardId)}<p><b>${esc(grail?.name || p.grailCardId)}</b><small>${esc(grail?.setName || "")}</small><small>${p.mine ? "La carte dont tu rêves." : `La carte dont ${esc(p.displayName)} rêve.`}</small>${p.mine ? "" : `<button type="button" class="secondary" data-player-grail>Je l’ai ! Lui écrire</button>`}</p></div></section>`
          : ""
      }
      ${p.showcaseCards.length ? `<section class="player-section"><h3>Vitrine</h3><div class="player-cards">${p.showcaseCards.map(playerCardButton).join("")}</div></section>` : ""}
      
      ${p.friends && p.collection ? `<button type="button" class="secondary" data-player-collection>Voir sa collection</button>` : ""}
    </div>
  </div>`;
}

// Boutons de la carte de profil (dans `root`).
function bindPlayerCard(p, root) {
  const grail = p.grailCardId ? byCard.get(p.grailCardId) : null;
  const one = (sel) => root.querySelector(sel);
  root
    .querySelectorAll(".player-card [data-card]")
    .forEach((b) => (b.onclick = () => cardDetail(b.dataset.card)));
  if (p.mine) {
    one("[data-player-edit]").onclick = () => openProfileEditor();
    one("[data-player-share]").onclick = () => sharePlayer(p);
    return;
  }
  one("[data-player-follow]").onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await Players.act(p.iFollow ? "unfollow" : "follow", {
        id: p.id,
      });
      if (!result) return (button.disabled = false);
      await Players.load();
      if (page === "Profil") render();
      toast(
        result.following
          ? `Tu suis ${p.displayName}.`
          : `Tu ne suis plus ${p.displayName}.`,
      );
    } catch (e) {
      button.disabled = false;
      toast(e.message, "warning");
    }
  };
  const write = async (text = "") => {
    try {
      if (text) Messages.drafts.set(p.id, text);
      await writeTo({ handle: p.handle });
      const id = Messages.current?.id;
      if (text && id && !Messages.drafts.get(id)) {
        Messages.drafts.set(id, text);
        if (page === "Conversation") render();
      }
    } catch (e) {
      toast(e.message, "warning");
    }
  };
  one("[data-player-message]").onclick = () => write();
  if (one("[data-player-grail]"))
    one("[data-player-grail]").onclick = () =>
      write(
        `Salut ! J’ai ta carte Graal (${grail?.name || "ta carte"}), ça t’intéresse ? 😄`,
      );
  if (one("[data-player-collection]"))
    one("[data-player-collection]").onclick = () => openFriend(p.id);
  one("[data-player-more]").onclick = () => playerMenu(p);
}

const PLAYER_TABS = [
  [
    "posts",
    "Posts",
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 12h16M12 4v16"/></svg>',
  ],
  [
    "vitrine",
    "Vitrine",
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/></svg>',
  ],
  [
    "souhaits",
    "Souhaits",
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.4-9.2-9.3C1.7 7.9 3.9 4.5 7.3 4.5c2 0 3.5 1.1 4.7 2.8 1.2-1.7 2.7-2.8 4.7-2.8 3.4 0 5.6 3.4 4.5 6.7-1.7 4.9-9.2 9.3-9.2 9.3z"/></svg>',
  ],
  [
    "classeurs",
    "Classeurs",
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M12 8h4M12 12h4"/></svg>',
  ],
  // Avis après échange : toujours visibles (core/echanges.js).
  [
    "avis",
    "Avis",
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m12 7 1.5 3.2 3.5.4-2.6 2.4.7 3.5L12 14.8l-3.1 1.7.7-3.5L7 10.6l3.5-.4z"/></svg>',
  ],
];

// Ligne dorée de sa propre collection (« 84 cartes · 1 extension · 3
// doublons »), calculée sur l'appareil : elle s'affiche même si la
// collection est privée pour les autres.
function myCollectionStats() {
  const versions = new Map();
  let copies = 0;
  for (const r of state.cards) {
    const qty = Number(r.qty || 1);
    copies += qty;
    if (!r.cardId) continue;
    const key =
      r.cardId + "|" + (r.variant || "").trim().toLocaleLowerCase("fr");
    versions.set(key, (versions.get(key) || 0) + qty);
  }
  let doubles = 0;
  for (const q of versions.values()) doubles += Math.max(q - 1, 0);
  const sets = new Set(
    state.cards.map((r) => byCard.get(r.cardId)?.setId).filter(Boolean),
  ).size;
  return { copies, sets, doubles };
}

// Haut du profil (maquette DexVault), le même dans Mon compte (collection)
// et sur le Profil de l'Espace Commu : avatar à liseré, Publications ·
// Abonnés · Abonnements, nom, bio, ligne dorée de la collection, note des
// échanges, puis les boutons (`actions`).
function profileTopHtml(
  p,
  { coll = p.collection, actions = "", other = false },
) {
  const n = (v) => (v == null ? "…" : Number(v).toLocaleString("fr-FR"));
  const plural = (v, one, many) => `${n(v)} ${Number(v) > 1 ? many : one}`;
  const posts = Players.postCounts.get(p.id);
  return `<div class="cm-tile cm-profile-card">
      <div class="cm-profile-top">
        <span class="cm-profile-avatar">${profileAvatar(p.displayName, p.avatarCardId, "big")}</span>
        <div class="cm-counts">
          <button type="button" data-player-posts><b>${n(posts)}</b><small>Publications</small></button>
          <button type="button" data-player-followers="abonnes"><b>${n(p.followers)}</b><small>Abonnés</small></button>
          <button type="button" data-player-followers="abonnements"><b>${n(p.following)}</b><small>Abonnements</small></button>
        </div>
      </div>
      <div class="cm-profile-who">
        <h2 class="cm-profile-name" id="profile-name">${esc(p.displayName)}</h2>
        ${p.bio ? `<p class="cm-profile-bio">${esc(p.bio)}</p>` : ""}
        ${coll ? `<p class="cm-profile-stats">${plural(coll.copies, "carte", "cartes")} · ${plural(coll.sets, "extension", "extensions")} · ${plural(coll.doubles, "doublon", "doublons")}</p>` : ""}
        <button type="button" class="tr-rating" data-player-rating hidden></button>
      </div>
      <div class="cm-profile-actions${other ? " other" : ""}">${actions}</div>
    </div>`;
}

// Chiffres et note du haut du profil. `openPosts` : « Publications » ;
// `openReviews` : la pastille ★ (onglet Avis).
function bindProfileTop(p, root, { mine, openPosts, openReviews }) {
  const one = (sel) => root.querySelector(sel);
  root
    .querySelectorAll("[data-player-followers]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          friendsView(b.dataset.playerFollowers, mine ? "me" : p.handle)),
    );
  const posts = one("[data-player-posts]");
  if (posts) posts.onclick = openPosts;
  drawTradeRating(one("[data-player-rating]"), p.id, openReviews);
  Players.postCount(p.id)
    .then((count) => {
      const b = posts?.querySelector("b");
      if (b?.isConnected) b.textContent = count.toLocaleString("fr-FR");
    })
    .catch(() => {});
}

// Onglets du profil, les mêmes sur le Profil de l'Espace Commu et dans Mon
// compte (choix d'Evan, 9 décembre 2026), puis le contenu de l'onglet.
function profileTabsHtml(tabs) {
  return `<div class="cm-tabs" role="tablist" aria-label="Profil">${tabs
    .map(
      ([key, label, icon]) =>
        `<button type="button" role="tab" data-player-tab="${key}" aria-selected="${Players.tab === key}">${icon}<span>${label}</span></button>`,
    )
    .join("")}</div>
    <div class="cm-profile-panel" role="tabpanel"></div>`;
}

function bindProfileTabs(p, root, mine) {
  root.querySelectorAll("[data-player-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        Players.tab = b.dataset.playerTab;
        root
          .querySelectorAll("[data-player-tab]")
          .forEach((t) => t.setAttribute("aria-selected", String(t === b)));
        drawPlayerTab(p, mine);
      }),
  );
}

function playerView() {
  const main = $("#main");
  const mine = Players.target === "me";
  const p = mine ? Players.mine : Players.data;
  if (Players.sub === "abonnes") return followersView();
  if (!mine)
    commuSubPage(p?.displayName || "Profil", () => {
      const prev = Players.trail.pop();
      if (!prev)
        return go(
          Players.from && Players.from !== "Profil"
            ? Players.from
            : "Communauté",
        );
      Object.assign(Players, prev, { failed: false, tab: "posts" });
      if (prev.target !== "me") Players.data = null;
      render();
    });
  if (!p) {
    const failed = mine ? Players.mineFailed : Players.failed;
    main.innerHTML = `<section class="cm-page">${
      failed
        ? `<p class="empty">${esc(typeof failed === "string" ? failed : "Ton profil est momentanément indisponible.")}</p>`
        : '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>'
    }</section>`;
    if (!mine) commuBackButton(main);
    const loading = mine ? Players.mineLoading : Players.loading;
    if (!loading && !failed)
      (mine ? Players.loadMine() : Players.load()).then(
        () => page === "Profil" && render(),
      );
    return;
  }
  if (p.mine && !mine) {
    Players.target = "me";
    Players.mine = p;
    return render();
  }
  if (mine) {
    $("#title").textContent = p.handle || p.displayName;
    document.body.dataset.own = "1";
  }
  document.body.dataset.decor = PLAYER_BANNERS.includes(p.banner)
    ? p.banner
    : "jardin";
  const tabs = PLAYER_TABS.filter(
    ([key]) =>
      mine ||
      key === "posts" ||
      key === "vitrine" ||
      key === "avis" ||
      (p.friends && p.collection),
  );
  if (!tabs.some(([key]) => key === Players.tab)) Players.tab = "posts";
  const actions = mine
    ? `<button type="button" class="cm-button" data-player-edit>Modifier le profil</button>
       <button type="button" class="cm-button" data-player-share>Partager le profil</button>`
    : `<button type="button" class="cm-button${p.iFollow ? "" : " white"}" data-player-follow aria-pressed="${p.iFollow}">${p.iFollow ? "Abonné ✓" : "Suivre"}</button>
       <button type="button" class="cm-button" data-player-message>Message</button>
       <button type="button" class="cm-button red" data-player-trade>⇄ Échange</button>
       <button type="button" class="cm-round" data-player-more aria-label="Signaler le profil ou bloquer ${esc(p.displayName)}">${COMMU_ICONS.more}</button>`;
  // Sa propre collection : comptée sur l'appareil (même privée).
  const coll = mine ? myCollectionStats() : p.collection;
  main.innerHTML = `<section class="cm-page cm-profile" aria-label="Profil de ${esc(p.displayName)}">
    ${profileTopHtml(p, { coll, actions, other: !mine })}
    ${profileTabsHtml(tabs)}
  </section>`;
  if (!mine) commuBackButton(main);
  bindPlayerPage(p, main, mine);
  drawPlayerTab(p, mine);
}

function bindPlayerPage(p, root, mine) {
  const one = (sel) => root.querySelector(sel);
  bindProfileTabs(p, root, mine);
  // Publications → onglet Posts ; note après échange → onglet Avis.
  bindProfileTop(p, root, {
    mine,
    openPosts: () => one('[data-player-tab="posts"]')?.click(),
    openReviews: () => one('[data-player-tab="avis"]')?.click(),
  });
  if (mine) {
    one("[data-player-edit]").onclick = () =>
      openProfileEditor(null, null).then?.(() => {});
    one("[data-player-share]").onclick = () => sharePlayer(p);
    return;
  }
  postAction(
    one("[data-player-follow]"),
    () => Players.act(p.iFollow ? "unfollow" : "follow", { id: p.id }),
    async (result) => {
      toast(
        result.mutual
          ? `Toi et ${p.displayName}, vous vous suivez`
          : result.following
            ? `Tu suis ${p.displayName}`
            : `Tu ne suis plus ${p.displayName}`,
      );
      followChanged();
      await Players.load();
      if (page === "Profil") render();
    },
  );
  one("[data-player-message]").onclick = async () => {
    try {
      await writeTo({ handle: p.handle });
    } catch (e) {
      toast(e.message, "warning");
    }
  };
  one("[data-player-trade]").onclick = () => openTradeProposal(p);
  one("[data-player-more]").onclick = () => playerMenu(p);
}

// Contenu de l'onglet choisi.
function drawPlayerTab(p, mine) {
  const panel = $("#main .cm-profile-panel");
  if (!panel) return;
  const tab = Players.tab;
  if (tab === "posts") {
    panel.innerHTML = Posts.profileHtml(p.id);
    Posts.bindProfile(p.id, panel);
    return;
  }
  if (tab === "vitrine") return drawShowcase(panel, p, mine);
  if (tab === "avis") return drawPlayerReviews(panel, p);
  if (mine) return drawShelf(panel, tab, myShelf());
  panel.innerHTML =
    '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>';
  playerCollection(p.id)
    .then((d) => {
      if (Players.tab !== tab || !panel.isConnected) return;
      drawShelf(panel, tab, d);
    })
    .catch((e) => {
      if (panel.isConnected)
        panel.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
    });
}

// Collection d'un abonné réciproque (lecture seule, /api/friends/:id/collection).
const playerCollections = new Map();
async function playerCollection(id) {
  if (playerCollections.has(id)) return playerCollections.get(id);
  const response = await fetch(
    `/api/friends/${encodeURIComponent(id)}/collection`,
    { credentials: "same-origin", signal: AbortSignal.timeout(20000) },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(
      result.error || "Sa collection est momentanément indisponible.",
    );
  playerCollections.set(id, result);
  return result;
}

function myWishCards() {
  const seen = new Set();
  const ids = [];
  for (const list of state.wishes)
    for (const entry of list.entries || [])
      if (!seen.has(entry.cardId)) {
        seen.add(entry.cardId);
        ids.push(entry.cardId);
      }
  return ids;
}
// Ses classeurs et listes de souhaits, sous la même forme que la collection
// d'un abonné (server/friends.cjs, publicCollection).
function myShelf() {
  return {
    binders: state.binders.map((b) => ({
      name: b.name,
      icon: b.icon,
      cover: b.cover || null,
      pageSize: b.pageSize,
      pageCount: b.pageCount,
      slots: b.slots.map((s) =>
        s?.cardId ? { cardId: s.cardId, reserved: !s.recordId } : null,
      ),
    })),
    wishes: state.wishes.map((l) => ({
      name: l.name,
      cards: (l.entries || []).map((e) => e.cardId).filter(Boolean),
    })),
  };
}

// Onglets Classeurs et Souhaits : la liste (classeurs avec leur couverture,
// listes de souhaits avec l'éventail de leurs cartes) ; toucher une ligne
// l'ouvre dans l'onglet, en lecture seule, avec « ‹ » pour revenir.
function drawShelf(panel, tab, data) {
  const binders = tab === "classeurs";
  const items = binders ? data.binders || [] : data.wishes || [];
  if (!items.length) {
    panel.innerHTML = `<p class="cm-empty">${binders ? "Aucun classeur pour l’instant." : "Aucune liste de souhaits pour l’instant."}</p>`;
    return;
  }
  panel.innerHTML = `<div class="cm-shelf">${items
    .map((item, i) =>
      binders ? shelfBinderRow(item, i) : shelfWishRow(item, i),
    )
    .join("")}</div>`;
  panel.querySelectorAll("[data-shelf]").forEach(
    (b) =>
      (b.onclick = () => {
        const item = items[Number(b.dataset.shelf)];
        const back = () => drawShelf(panel, tab, data);
        if (binders) drawShelfBinder(panel, item, 0, back);
        else drawShelfWish(panel, item, back);
        panel
          .closest(".cm-profile")
          ?.querySelector(".cm-tabs")
          ?.scrollIntoView({ block: "start", behavior: "smooth" });
      }),
  );
}

function shelfBinderStats(b) {
  const filled = b.slots.filter((s) => s && !s.reserved).length;
  const capacity = b.pageSize * b.pageCount;
  return {
    filled,
    capacity,
    percent: capacity ? Math.round((100 * filled) / capacity) : 0,
  };
}
function shelfBinderCover(b) {
  return `data-color="${esc(b.cover?.color || "classic")}" data-pattern="${esc(b.cover?.pattern || "plain")}"`;
}
function shelfBinderIcon(b) {
  const icon = binderIcons.has(b.icon) ? b.icon : "poke-ball";
  return `<img class="binder-avatar" src="${binderIconSrc(icon)}" width="46" height="46" alt="">`;
}
function shelfBinderRow(b, i) {
  const { filled, capacity, percent } = shelfBinderStats(b);
  return `<button type="button" class="cm-shelf-binder" ${shelfBinderCover(b)} data-shelf="${i}">
    ${shelfBinderIcon(b)}
    <span class="cm-shelf-text"><b>${esc(b.name)}</b><small>${filled} / ${capacity} cartes · ${b.pageCount} ${b.pageCount > 1 ? "pages" : "page"}</small><span class="binder-fill" role="img" aria-label="Rempli à ${percent} %"><i style="width:${percent}%"></i></span></span>
    <span class="cm-shelf-arrow" aria-hidden="true">${COMMU_ICONS.chevron}</span>
  </button>`;
}
function shelfWishRow(list, i) {
  const fan = list.cards
    .map((id) => byCard.get(id))
    .filter((c) => c?.image && !c.imageUnavailable)
    .slice(0, 3);
  const total = list.cards.length;
  return `<button class="wish-list-card" type="button" data-shelf="${i}">
    <span class="wish-fan count-${fan.length || 3}" aria-hidden="true">${fan.length ? fan.map((c) => `<img src="${esc(c.image)}/low.webp" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">`).join("") : '<i class="wish-blank"></i><i class="wish-blank"></i><i class="wish-blank"><svg class="nav-icon" viewBox="0 0 24 24"><use href="#nav-icon-heart"></use></svg></i>'}</span>
    <span class="wish-info"><strong>${esc(list.name)}</strong><small>${total} carte${total > 1 ? "s" : ""}</small></span>
    <span class="arrow" aria-hidden="true">›</span></button>`;
}

// Une carte (ou une case vide) d'un classeur ou d'une liste ouverte.
function shelfCard(id, reserved) {
  const c = id && byCard.get(id);
  if (!c) return '<span class="cm-shelf-slot" aria-hidden="true"></span>';
  const src = avatarSource(c);
  return `<button type="button" class="cm-card${reserved ? " reserved" : ""}" data-card="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName || "")}${reserved ? ", à trouver" : ""}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : `<span>${esc(c.name)}</span>`}</button>`;
}
function bindShelfCards(root) {
  root
    .querySelectorAll("[data-card]")
    .forEach((b) => (b.onclick = () => cardDetail(b.dataset.card)));
}

// Un classeur ouvert : sa couverture en bannière, puis ses pages une à une.
function drawShelfBinder(panel, b, page, back) {
  const { filled, capacity } = shelfBinderStats(b);
  const last = b.pageCount - 1;
  page = Math.max(0, Math.min(last, page));
  const slots = Array.from(
    { length: b.pageSize },
    (_, j) => b.slots[page * b.pageSize + j] || null,
  );
  panel.innerHTML = `<div class="cm-shelf-open">
    <div class="cm-shelf-head">
      <button type="button" class="cm-round" data-shelf-back aria-label="Retour aux classeurs">${COMMU_ICONS.back}</button>
      <div class="cm-shelf-binder banner" ${shelfBinderCover(b)}>${shelfBinderIcon(b)}<span class="cm-shelf-text"><b>${esc(b.name)}</b><small>${filled} / ${capacity} cartes</small></span></div>
    </div>
    <div class="cm-shelf-page cols-${b.pageSize === 12 ? 4 : 3}" ${shelfBinderCover(b)}>${slots
      .map((s) => shelfCard(s?.cardId, s?.reserved))
      .join("")}</div>
    ${
      last > 0
        ? `<div class="cm-shelf-pages"><button type="button" class="cm-round" data-shelf-page="-1" aria-label="Page précédente"${page === 0 ? " disabled" : ""}>${COMMU_ICONS.back}</button><span>Page ${page + 1} / ${b.pageCount}</span><button type="button" class="cm-round next" data-shelf-page="1" aria-label="Page suivante"${page === last ? " disabled" : ""}>${COMMU_ICONS.chevron}</button></div>`
        : ""
    }
  </div>`;
  panel.querySelector("[data-shelf-back]").onclick = back;
  panel
    .querySelectorAll("[data-shelf-page]")
    .forEach(
      (button) =>
        (button.onclick = () =>
          drawShelfBinder(
            panel,
            b,
            page + Number(button.dataset.shelfPage),
            back,
          )),
    );
  bindShelfCards(panel);
}

// Une liste de souhaits ouverte : ses cartes en grille.
function drawShelfWish(panel, list, back) {
  const total = list.cards.length;
  panel.innerHTML = `<div class="cm-shelf-open">
    <div class="cm-shelf-head">
      <button type="button" class="cm-round" data-shelf-back aria-label="Retour aux listes de souhaits">${COMMU_ICONS.back}</button>
      <div class="cm-shelf-title"><b>${esc(list.name)}</b><small>${total} carte${total > 1 ? "s" : ""}</small></div>
    </div>
    ${
      total
        ? `<div class="cm-card-grid">${list.cards
            .map((id) => (byCard.has(id) ? shelfCard(id) : ""))
            .join("")}</div>`
        : '<p class="cm-empty">Cette liste est vide.</p>'
    }
  </div>`;
  panel.querySelector("[data-shelf-back]").onclick = back;
  bindShelfCards(panel);
}

// ---------- Vitrine : un présentoir, les cartes défilent en boucle ----------
function drawShowcase(panel, p, mine) {
  const cards = p.showcaseCards.map((id) => byCard.get(id)).filter(Boolean);
  if (!cards.length) {
    panel.innerHTML = `<div class="cm-tile cm-showcase empty"><p class="cm-empty">${mine ? "Ta vitrine est vide." : "Vitrine vide."}</p></div>${mine ? '<button type="button" class="cm-button white wide" data-showcase-manage>✎ Gérer ma vitrine</button>' : ""}`;
  } else {
    const i =
      (((Players.showcaseIndex || 0) % cards.length) + cards.length) %
      cards.length;
    Players.showcaseIndex = i;
    const at = (k) => cards[(i + k + cards.length) % cards.length];
    const art = (c, cls) => {
      const src = avatarSource(c, cls === "center");
      return `<span class="cm-showcase-card ${cls}">${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" data-on-error="remove">` : `<span>${esc(c.name)}</span>`}</span>`;
    };
    const card = at(0);
    panel.innerHTML = `<div class="cm-tile cm-showcase">
      <div class="cm-showcase-stage" aria-live="polite">
        <span class="cm-spot" aria-hidden="true"></span>
        ${cards.length > 1 ? art(at(-1), "side left") + art(at(1), "side right") : ""}
        ${art(card, "center")}
        ${cards.length > 1 ? `<button type="button" class="cm-round cm-showcase-prev" data-showcase-step="-1" aria-label="Carte précédente">${COMMU_ICONS.back}</button><button type="button" class="cm-round cm-showcase-next" data-showcase-step="1" aria-label="Carte suivante">${COMMU_ICONS.chevron}</button>` : ""}
        <span class="cm-plinth" aria-hidden="true"></span>
      </div>
      <p class="cm-showcase-name"><b>${esc(card.name)}</b> · ${esc(card.setName || "")}</p>
      ${cards.length > 1 ? `<div class="cm-dots" aria-hidden="true">${cards.map((_, k) => `<i${k === i ? ' class="on"' : ""}></i>`).join("")}</div>` : ""}
    </div>
    ${mine ? '<button type="button" class="cm-button white wide" data-showcase-manage>✎ Gérer ma vitrine</button>' : ""}`;
    panel.querySelectorAll("[data-showcase-step]").forEach(
      (b) =>
        (b.onclick = () => {
          Players.showcaseIndex = i + Number(b.dataset.showcaseStep);
          drawShowcase(panel, p, mine);
        }),
    );
    // Glisser le doigt sur le présentoir fait aussi défiler.
    const stage = panel.querySelector(".cm-showcase-stage");
    let start = null;
    stage.addEventListener(
      "touchstart",
      (e) => (start = e.touches[0].clientX),
      { passive: true },
    );
    stage.addEventListener("touchend", (e) => {
      if (start == null || cards.length < 2) return;
      const dx = e.changedTouches[0].clientX - start;
      start = null;
      if (Math.abs(dx) < 40) return;
      Players.showcaseIndex = i + (dx < 0 ? 1 : -1);
      drawShowcase(panel, p, mine);
    });
  }
  const manage = panel.querySelector("[data-showcase-manage]");
  // Toujours la vitrine enregistrée la plus récente (Mon compte ou Profil).
  if (manage) manage.onclick = () => manageShowcase(Players.mine || p);
}

// Son profil est affiché à deux endroits avec les mêmes données
// (Players.mine) : Mon compte côté collection, Profil côté Espace Commu.
// Après un changement, la page ouverte se redessine.
function redrawMyProfile() {
  if (page === "Compte") Account.profile();
  else if (page === "Profil") render();
}

// « Gérer ma vitrine » : 6 cases (× pour retirer), + pour choisir une carte
// de sa collection.
function manageShowcase(p, chosen = [...p.showcaseCards]) {
  const slots = Array.from({ length: PLAYER_SHOWCASE_MAX }, (_, k) => {
    const c = byCard.get(chosen[k]);
    if (!c)
      return `<button type="button" class="cm-slot add" data-slot-add aria-label="Ajouter une carte">${COMMU_ICONS.plus}</button>`;
    const src = avatarSource(c);
    return `<span class="cm-slot">${src ? `<img src="${esc(src)}" alt="${esc(c.name)}" referrerpolicy="no-referrer" data-on-error="remove">` : esc(c.name)}<button type="button" class="cm-slot-remove" data-slot-remove="${k}" aria-label="Retirer ${esc(c.name)} de la vitrine">×</button></span>`;
  }).join("");
  const root = commuSheet(
    `Ma vitrine (${chosen.length}/${PLAYER_SHOWCASE_MAX})`,
    [],
    {
      cancel: "",
      html: `<div class="cm-slots">${slots}</div>
      <div class="cm-sheet-row"><button type="button" class="cm-button" data-sheet-close>Annuler</button><button type="button" class="cm-button red" data-showcase-save>Enregistrer</button></div>`,
    },
  );
  root.querySelector("[data-sheet-close]").onclick = closeModal;
  root.querySelectorAll("[data-slot-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        chosen.splice(Number(b.dataset.slotRemove), 1);
        manageShowcase(p, chosen);
      }),
  );
  root
    .querySelectorAll("[data-slot-add]")
    .forEach((b) => (b.onclick = () => pickShowcaseCard(p, chosen)));
  root.querySelector("[data-showcase-save]").onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (!(await savePlayerSettings({ showcaseCards: chosen })))
        return (button.disabled = false);
      closeModal();
      toast("Vitrine mise à jour.");
      redrawMyProfile();
    } catch (e) {
      toast(e.message, "warning");
      button.disabled = false;
    }
  };
}

function pickShowcaseCard(p, chosen) {
  const owned = [
    ...new Set(state.cards.map((r) => r.cardId).filter((id) => byCard.has(id))),
  ]
    .map((id) => byCard.get(id))
    .filter((c) => !chosen.includes(c.id));
  const root = commuSheet("Choisir une carte", [], {
    cancel: "",
    html: `<label class="cm-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" data-pick-search placeholder="Chercher une de mes cartes" aria-label="Chercher une de mes cartes" autocomplete="off"></label>
      <div class="cm-card-grid cm-pick" data-pick-list></div>
      <button type="button" class="cm-sheet-cancel" data-pick-back>Retour</button>`,
  });
  const list = root.querySelector("[data-pick-list]");
  const draw = () => {
    const q = norm(root.querySelector("[data-pick-search]").value);
    const shown = owned
      .filter((c) => !q || norm(c.name).includes(q))
      .slice(0, 40);
    list.innerHTML = shown.length
      ? shown
          .map((c) => {
            const src = avatarSource(c);
            return `<button type="button" class="cm-card" data-pick="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName || "")}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : `<span>${esc(c.name)}</span>`}</button>`;
          })
          .join("")
      : '<p class="cm-empty">Aucune carte.</p>';
    list.querySelectorAll("[data-pick]").forEach(
      (b) =>
        (b.onclick = () => {
          chosen.push(b.dataset.pick);
          manageShowcase(p, chosen);
        }),
    );
  };
  root.querySelector("[data-pick-search]").oninput = draw;
  root.querySelector("[data-pick-back]").onclick = () =>
    manageShowcase(p, chosen);
  draw();
}

function sharePlayer(p) {
  const url = location.origin + "/@" + p.handle;
  if (p.visibility !== "public")
    return toast(
      "Mets ton profil sur « Tout le monde » (☰ Paramètres) pour partager ton lien.",
      "warning",
    );
  if (navigator.share)
    return navigator
      .share({ title: p.displayName + " sur DexVault", url })
      .catch(() => {});
  navigator.clipboard
    ?.writeText(url)
    .then(() => toast("Lien copié : " + url))
    .catch(() => toast(url));
}

// ⋯ du profil d'un joueur : Signaler ou Bloquer, dans un volet en bas.
function playerMenu(p, refresh = null) {
  const after = async () => {
    if (refresh) return refresh();
    if (page !== "Profil" || Players.target !== p.handle) return;
    await Players.load();
    if (page === "Profil" && Players.target === p.handle) render();
  };
  commuSheet(p.displayName, [
    {
      icon: "⚑",
      label: "Signaler le profil",
      danger: true,
      run: () =>
        Posts.openReport(
          { kind: "profile", id: p.id, name: p.displayName },
          after,
        ),
    },
    {
      icon: "⛔",
      label: "Bloquer " + p.displayName,
      run: () =>
        commuConfirm(`Bloquer ${p.displayName} ?`, "Bloquer", async () => {
          const result = await Players.act("block", { id: p.id });
          if (!result) return false;
          toast(`${p.displayName} est bloqué.`);
          Friends.load();
          if (refresh) refresh();
          else openCommunity("fil");
        }),
    },
  ]);
}

// Onglets « Présentation » et « Vitrine » de « Modifier mon profil »
// (l'onglet Identité est dans core/profile.js).
const PLAYER_VISIBILITY_ICONS = { friends: "👥", players: "🎮", public: "🌍" };

function playerProfileFields(p) {
  const decorName = (b) =>
    (typeof PREMIER_LANCEMENT_DECORS === "object" &&
      PREMIER_LANCEMENT_DECORS[b]) ||
    b;
  return `<div class="profile-editor-group" id="profile-panel-about" role="tabpanel" aria-labelledby="profile-tab-about" tabindex="0" hidden>
    <label for="player-bio">Bio</label>
    <textarea id="player-bio" maxlength="160" rows="2" placeholder="Quelques mots sur toi">${esc(p.bio)}</textarea>
    <fieldset><legend class="pf-titre">Décor</legend><div class="pf-decors" id="player-banners">${PLAYER_BANNERS.map(
      (b) =>
        `<button type="button" data-banner="${b}" aria-pressed="${p.banner === b}"><span class="pf-decor-image"><img class="jour" src="img/entetes/${b}.webp" alt="" loading="lazy"><img class="nuit" src="img/entetes/${b}-nuit.webp" alt="" loading="lazy"></span><span class="pf-decor-nom">${esc(decorName(b))}</span></button>`,
    ).join("")}</div></fieldset>
    <fieldset><legend class="pf-titre">Qui peut voir mon profil ?</legend>
      <div class="pf-visibilite">${PLAYER_VISIBILITIES.map(
        ([key, label]) =>
          `<label><input type="radio" name="player-visibility" value="${key}"${p.visibility === key ? " checked" : ""}><span><i aria-hidden="true">${PLAYER_VISIBILITY_ICONS[key]}</i>${label}</span></label>`,
      ).join("")}</div>
    </fieldset>
  </div>
  <div class="profile-editor-group" id="profile-panel-showcase" role="tabpanel" aria-labelledby="profile-tab-showcase" tabindex="0" hidden>
    <div class="pf-vitrine" id="player-showcase"></div>
    <div class="pf-picker" id="player-picker" hidden>
      <div class="pf-picker-head"><b class="pf-titre">Choisir une carte</b><button type="button" class="cm-round small" id="player-picker-close" aria-label="Fermer">×</button></div>
      <label class="cm-search pf-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" id="player-picker-search" placeholder="Chercher une de mes cartes" aria-label="Chercher une de mes cartes" autocomplete="off"></label>
      <div class="pf-pick-grid" id="player-picker-list"></div>
    </div>
  </div>`;
}

function bindPlayerProfileFields(p, owned) {
  let banner = p.banner;
  let showcase = [...p.showcaseCards];
  const cardImage = (c) => {
    const src = c ? avatarSource(c) : null;
    return src
      ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">`
      : "";
  };
  $("#player-banners")
    .querySelectorAll("[data-banner]")
    .forEach(
      (b) =>
        (b.onclick = () => {
          banner = b.dataset.banner;
          $("#player-banners")
            .querySelectorAll("[data-banner]")
            .forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        }),
    );
  // Vitrine : 6 cases (× pour retirer, + pour choisir).
  const drawShowcase = () => {
    const slots = Array.from({ length: PLAYER_SHOWCASE_MAX }, (_, k) => {
      const c = byCard.get(showcase[k]);
      if (!c)
        return `<button type="button" class="cm-slot add" data-pick-open aria-label="Ajouter une carte à la vitrine">${COMMU_ICONS.plus}</button>`;
      return `<span class="cm-slot">${cardImage(c) || esc(c.name)}<button type="button" class="cm-slot-remove" data-slot-remove="${k}" aria-label="Retirer ${esc(c.name)} de la vitrine">×</button></span>`;
    }).join("");
    $("#player-showcase").innerHTML =
      `<div class="pf-titre-ligne"><span class="pf-titre">Ma vitrine</span><span class="pf-compte">${showcase.length}/${PLAYER_SHOWCASE_MAX}</span></div>
      <div class="cm-slots pf-slots">${slots}</div>`;
    const root = $("#player-showcase");
    root.querySelectorAll("[data-slot-remove]").forEach(
      (b) =>
        (b.onclick = () => {
          showcase.splice(Number(b.dataset.slotRemove), 1);
          drawShowcase();
        }),
    );
    root
      .querySelectorAll("[data-pick-open]")
      .forEach((b) => (b.onclick = openPicker));
  };
  // Choix d'une carte de sa collection, dans l'onglet.
  const drawPicker = () => {
    const q = norm($("#player-picker-search").value);
    const list = owned
      .filter((c) => !showcase.includes(c.id))
      .filter((c) => !q || norm(c.name).includes(q))
      .slice(0, 40);
    const box = $("#player-picker-list");
    box.innerHTML = list.length
      ? list
          .map(
            (c) =>
              `<button type="button" class="cm-card" data-pick="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName || "")}">${cardImage(c) || `<span>${esc(c.name)}</span>`}</button>`,
          )
          .join("")
      : '<p class="cv-vide">Aucune carte.</p>';
    box.querySelectorAll("[data-pick]").forEach(
      (b) =>
        (b.onclick = () => {
          showcase.push(b.dataset.pick);
          closePicker();
        }),
    );
  };
  const openPicker = () => {
    const search = $("#player-picker-search");
    search.value = "";
    $("#player-showcase").hidden = true;
    $("#player-picker").hidden = false;
    $("#profile-form").querySelector(".profile-editor-content").scrollTop = 0;
    drawPicker();
  };
  const closePicker = () => {
    $("#player-picker").hidden = true;
    $("#player-showcase").hidden = false;
    drawShowcase();
  };
  $("#player-picker-search").oninput = drawPicker;
  $("#player-picker-close").onclick = closePicker;
  drawShowcase();
  // Pokémon préféré et carte Graal ne sont plus dans cette fenêtre : leurs
  // valeurs enregistrées sont gardées telles quelles.
  return () => ({
    visibility:
      $("#profile-form").elements["player-visibility"].value || "friends",
    bio: $("#player-bio").value,
    favoritePokemon: p.favoritePokemon,
    banner,
    grailCardId: p.grailCardId,
    showcaseCards: showcase,
  });
}
