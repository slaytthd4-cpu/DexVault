/**
 * Communauté, brique 1 (docs/COMMUNAUTE.md) : fil d'actu des amis, réactions
 * 👏 🔥 😍 et « Coucou ! ». Serveur : /api/community (server/community.cjs).
 * - Après chaque modification enregistrée de la collection, l'appli envoie ses
 *   nouveautés (cartes ajoutées, badges, extensions complétées) si la
 *   collection est ouverte aux amis (CollectionSync.change → shareNews).
 * - Réservée pour l'instant aux comptes de test (server/dev-access.cjs,
 *   newNavigation dans core/navigation.js) : les autres ne voient rien et
 *   n'envoient rien.
 * - La page « Communauté » est un onglet de la barre du bas. Elle a ses
 *   propres onglets : Fil (Pour toi, Abonnements et Amis), Explorer, Échanges,
 *   Vrai ou faux et Quêtes (à venir, docs/COMMUNAUTE.md).
 */
const COMMUNITY_TABS = [
  ["fil", "📰", "Fil"],
  ["explorer", "🧭", "Explorer"],
  ["echanges", "🔄", "Échanges"],
  ["vraifaux", "🔍", "Vrai ou faux"],
  ["quetes", "🏆", "Quêtes"],
];
// Onglets pas encore construits : une courte présentation de ce qui arrive.
const COMMUNITY_SOON = {
  echanges: [
    "Échanges",
    "Publie « Je cherche / Je propose » avec les cartes du catalogue et choisis avec qui échanger.",
  ],
  vraifaux: [
    "Vrai ou faux ?",
    "Un doute sur une carte ? Montre-la en photo, recto et verso, et la communauté vote : authentique ou contrefaçon.",
  ],
  quetes: [
    "Quêtes",
    "Des quêtes du jour et de la semaine qui rapportent de l’XP, ton niveau de Dresseur, des saisons et le classement de tes amis.",
  ],
};
const COMMUNITY_REACTIONS = [
  ["bravo", "👏", "Bravo"],
  ["feu", "🔥", "Trop fort"],
  ["coeur", "😍", "J’adore"],
];
const COMMUNITY_FEEDS = [
  ["all", "Pour toi"],
  ["following", "Abonnements"],
  ["friends", "Amis"],
];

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
  readLink() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("vue") !== "communaute") return;
    const id = params.get("post");
    params.delete("vue");
    params.delete("post");
    const rest = params.toString();
    history.replaceState(
      history.state,
      "",
      window.location.pathname +
        (rest ? "?" + rest : "") +
        window.location.hash,
    );
    if (newNavigation())
      openCommunity("fil", id ? "all" : "friends", id ? { id } : {});
  },
  // Après un enregistrement réussi : cartes ajoutées et badges gagnés.
  shareNews(previous) {
    // Communauté réservée aux comptes de test pour l'instant (dev-access).
    if (!newNavigation()) return;
    if (PlayerProfile.data?.visibility === "private") return;
    const body = communityNews(previous, state);
    if (!body) return;
    this.act("news", body)
      .then((result) => {
        if (!result?.shared) return;
        this.loadedAt = 0;
        if (communityFriendsOpen())
          this.load().then(() => communityFriendsOpen() && communityView());
      })
      .catch(() => {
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
  Community.tab = tab;
  Community.feed = feed;
  Community.postFilter = postFilter;
  Community.failed = false;
  visitSection("Communauté");
}

function communityFriendsOpen() {
  return (
    page === "Communauté" &&
    Community.tab === "fil" &&
    Community.feed === "friends"
  );
}

function communityFeedTabs() {
  return `<div class="posts-tabs" role="group" aria-label="Fils de la communauté">${COMMUNITY_FEEDS.map(
    ([key, label]) =>
      `<button type="button" class="secondary" data-community-feed="${key}" aria-pressed="${Community.feed === key}">${label}</button>`,
  ).join("")}</div>`;
}

function communityTabs() {
  return `<div class="community-tabs" role="tablist" aria-label="Communauté">${COMMUNITY_TABS.map(
    ([key, icon, label]) =>
      `<button type="button" class="community-tab" role="tab" data-community-tab="${key}" aria-selected="${Community.tab === key}"><span aria-hidden="true">${icon}</span> ${label}</button>`,
  ).join("")}</div>${Community.tab === "fil" ? communityFeedTabs() : ""}`;
}

function bindCommunityTabs(main) {
  main.querySelectorAll("[data-community-feed]").forEach(
    (button) =>
      (button.onclick = () => {
        const feed = button.dataset.communityFeed;
        if (
          Community.feed === feed &&
          !Object.keys(Community.postFilter).length
        )
          return;
        Community.feed = feed;
        Community.postFilter = {};
        communityView();
        main.querySelector(`[data-community-feed="${feed}"]`)?.focus({
          preventScroll: true,
        });
      }),
  );
  main.querySelectorAll("[data-community-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        if (Community.tab === b.dataset.communityTab) return;
        Community.tab = b.dataset.communityTab;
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

// Badge d'une nouveauté : entrée lisible par badgeMedal, et sa phrase.
function communityBadge(key) {
  const [kind, id, tier] = key.split(":");
  if (kind === "f") {
    const family = BADGE_FAMILIES.find((f) => f.id === id);
    if (!family) return null;
    const entry = {
      kind: "family",
      family,
      icon: family.icon,
      name: family.name,
      tier: Number(tier),
    };
    return {
      entry,
      text: `a décroché le badge <b>${esc(family.name)}</b> · ${BADGE_TIERS[entry.tier]?.label || ""}`,
      self: `as décroché le badge <b>${esc(family.name)}</b> · ${BADGE_TIERS[entry.tier]?.label || ""}`,
    };
  }
  if (kind === "x") {
    const secret = BADGE_SECRETS.find((s) => s.id === id);
    if (!secret) return null;
    const entry = {
      kind: "secret",
      secret,
      icon: secret.icon,
      name: secret.name,
      tier: 0,
      found: true,
    };
    return {
      entry,
      text: `a découvert le badge secret <b>${esc(secret.name)}</b>`,
      self: `as découvert le badge secret <b>${esc(secret.name)}</b>`,
      hint: secret.hint,
    };
  }
  if (kind === "s") {
    const set = bySet.get(id);
    if (!set) return null;
    return {
      entry: { kind: "set", set, name: set.name, tier: 3 },
      text: `a complété l’extension <b>${esc(set.name)}</b> 🎉`,
      self: `as complété l’extension <b>${esc(set.name)}</b> 🎉`,
      set,
    };
  }
  return null;
}

function communityThumbs(ids, special) {
  const cards = ids.map((id) => byCard.get(id)).filter(Boolean);
  if (!cards.length) return "";
  return `<div class="community-cards">${cards
    .map((c) => {
      const src = avatarSource(c);
      const rare = special.includes(c.id);
      return `<button type="button" class="community-card${rare ? " special" : ""}" data-card="${esc(c.id)}" aria-label="${esc(c.name)}${rare ? " (carte spéciale)" : ""}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span>${esc(c.name)}</span>`}${rare ? '<i aria-hidden="true">✨</i>' : ""}</button>`;
    })
    .join("")}</div>`;
}

function communityReactions(item) {
  const buttons = COMMUNITY_REACTIONS.map(([key, emoji, label]) => {
    const n = item.reactions[key] || 0;
    const on = item.myReaction === key;
    return `<button type="button" class="community-react${on ? " on" : ""}" data-react="${key}" data-id="${esc(item.id)}" aria-pressed="${on}" aria-label="${label}${n ? ` (${n})` : ""}"><span aria-hidden="true">${emoji}</span>${n ? `<small>${n}</small>` : ""}</button>`;
  }).join("");
  const who =
    item.mine && item.reactors?.length
      ? `<p class="community-who">${item.reactors
          .slice(0, 6)
          .map(
            (r) =>
              `${COMMUNITY_REACTIONS.find(([k]) => k === r.reaction)?.[1] || ""} ${esc(r.name)}`,
          )
          .join(
            " · ",
          )}${item.reactors.length > 6 ? ` · et ${item.reactors.length - 6} autres` : ""}</p>`
      : "";
  const more = item.mine
    ? `<button type="button" class="community-more" data-forget="${esc(item.id)}" aria-label="Retirer cette nouveauté de mon fil">⋯</button>`
    : `<button type="button" class="community-more" data-item-menu="${esc(item.id)}" aria-label="Signaler ou bloquer ${esc(item.author.displayName)}">⋯</button>`;
  return `<div class="community-reactions">${buttons}${more}</div>${who}`;
}

function communityItem(item) {
  const a = item.author;
  const name = item.mine ? "Tu" : esc(a.displayName);
  let body = "",
    line = "",
    medal = "";
  if (item.kind === "cards") {
    const n = Number(item.data.count) || 0;
    const what = `${n.toLocaleString("fr-FR")} carte${n > 1 ? "s" : ""}`;
    line = item.mine ? `as ajouté <b>${what}</b>` : `a ajouté <b>${what}</b>`;
    body = communityThumbs(item.data.cards || [], item.data.special || []);
  } else {
    const badge = communityBadge(item.key);
    if (!badge) return "";
    line = item.mine ? badge.self : badge.text;
    medal = badgeMedal(badge.entry, "small");
    if (badge.hint) body = `<p class="community-hint">${esc(badge.hint)}</p>`;
  }
  return `<li class="community-item${item.kind === "badge" ? " badge" : ""}">
    <div class="community-head">
      ${
        a.handle && newNavigation()
          ? `<button type="button" class="community-player" data-player="${esc(item.mine ? "me" : a.handle)}" aria-label="Voir le profil de ${esc(a.displayName)}">${profileAvatar(a.displayName, a.avatarCardId, "small")}</button>`
          : profileAvatar(a.displayName, a.avatarCardId, "small")
      }
      <p><span><b>${name}</b> ${line}</span><small>${a.handle && !item.mine ? "@" + esc(a.handle) + " · " : ""}${communityAgo(item.at)}</small></p>
      ${medal}
    </div>
    ${body}
    ${communityReactions(item)}
  </li>`;
}

function communityPoke(p, already) {
  return `<li class="community-item poke">
    <div class="community-head">
      ${profileAvatar(p.from.displayName, p.from.avatarCardId, "small")}
      <p><span><b>${esc(p.from.displayName)}</b> te fait coucou ! <span aria-hidden="true">👋</span></span><small>${communityAgo(p.at)}</small></p>
    </div>
    <div class="community-reactions"><button type="button" class="community-poke-back" data-poke="${esc(p.from.id)}"${already ? " disabled" : ""}>${already ? "Coucou envoyé ✓" : "Répondre 👋"}</button></div>
  </li>`;
}

function communityView() {
  const main = $("#main");
  const d = Community.data;
  const friends = Friends.data?.friends || [];
  if (!COMMUNITY_TABS.some(([key]) => key === Community.tab))
    Community.tab = "fil";
  if (Community.tab === "explorer") {
    main.innerHTML = `<section class="community-page" aria-label="Explorer la communauté">
      ${communityTabs()}
      ${Explorer.html()}
    </section>`;
    bindCommunityTabs(main);
    Explorer.bind(main);
    return;
  }
  if (Community.tab !== "fil") {
    const [title, text] = COMMUNITY_SOON[Community.tab];
    main.innerHTML = `<section class="community-page" aria-labelledby="community-heading">
      ${communityTabs()}
      <div class="community-soon"><span class="community-soon-tag">Bientôt</span><h2 id="community-heading">${title}</h2><p>${text}</p></div>
    </section>`;
    bindCommunityTabs(main);
    return;
  }
  if (Community.feed !== "friends") {
    main.innerHTML = `<section class="community-page" aria-label="Communauté">
      ${communityTabs()}
      ${Posts.feedHtml(Community.postFilter)}
    </section>`;
    bindCommunityTabs(main);
    Posts.bindFeed(main, { scope: Community.feed, ...Community.postFilter });
    return;
  }
  if (!d) {
    main.innerHTML = `<section class="community-page">
      ${communityTabs()}
      ${Community.failed ? '<p class="empty">La communauté est momentanément indisponible. Réessaie dans quelques minutes.</p><button class="primary" id="community-retry" type="button">Réessayer</button>' : '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>'}
    </section>`;
    bindCommunityTabs(main);
    if ($("#community-retry"))
      $("#community-retry").onclick = () =>
        Community.load().then(() => page === "Communauté" && communityView());
    if (!Community.loading && !Community.failed)
      Promise.all([
        Community.load(),
        Friends.data ? null : Friends.load(),
      ]).then(() => page === "Communauté" && communityView());
    return;
  }
  const seen = Community.seenAt();
  Community.markSeen();
  const poked = new Set(d.pokedRecently || []);
  const entries = [
    ...d.items.map((i) => ({
      at: i.at,
      html: communityItem(i),
      fresh: !i.mine && new Date(i.at).getTime() > seen,
    })),
    ...d.pokes.map((p) => ({
      at: p.at,
      html: communityPoke(p, poked.has(p.from.id)),
      fresh: new Date(p.at).getTime() > seen,
    })),
    ...Community.older.flatMap((pg) =>
      pg.items.map((i) => ({ at: i.at, html: communityItem(i) })),
    ),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  const hasMore = Community.older.length
    ? Community.older[Community.older.length - 1].more
    : d.more;
  main.innerHTML = `<section class="community-page" aria-labelledby="community-heading">
    ${communityTabs()}
    <header class="community-hero">
      <h2 id="community-heading">Quoi de neuf chez tes amis ?</h2>
      <p>Leurs nouvelles cartes, leurs badges et leurs extensions complétées. Réagis d’un appui, ou fais-leur coucou&nbsp;!</p>
    </header>
    ${
      friends.length
        ? `<div class="community-friends" role="list" aria-label="Faire coucou à un ami">${friends
            .map(
              (f) =>
                `<div class="community-friend" role="listitem">${profileAvatar(f.displayName, f.avatarCardId, "small")}<span>${esc(f.displayName)}</span><button type="button" class="community-wave" data-poke="${esc(f.id)}"${poked.has(f.id) ? " disabled" : ""} aria-label="${poked.has(f.id) ? `Coucou déjà envoyé à ${esc(f.displayName)}` : `Faire coucou à ${esc(f.displayName)}`}">${poked.has(f.id) ? "✓" : "👋"}</button></div>`,
            )
            .join("")}</div>`
        : `<div class="community-notice"><p><b>Ajoute tes amis</b> pour suivre leurs nouvelles cartes et leur faire coucou.</p><button type="button" class="primary" id="community-add-friends">Ajouter des amis</button></div>`
    }
    ${
      d.sharing
        ? ""
        : `<div class="community-notice private"><p><b>🔒 Ta collection est privée.</b> Tes amis ne voient pas tes nouveautés.</p><button type="button" class="secondary" id="community-share">Partager avec mes amis</button></div>`
    }
    ${
      entries.length
        ? `<ul class="community-feed">${entries.map((e) => (e.fresh ? e.html.replace('class="community-item', 'class="community-item fresh') : e.html)).join("")}</ul>`
        : `<p class="empty community-empty">Rien de neuf pour l’instant. Dès que tes amis ajoutent des cartes ou gagnent des badges, tu le verras ici.</p>`
    }
    ${hasMore ? '<button type="button" class="secondary community-load-more" id="community-more">Voir plus</button>' : ""}
    <p class="note">Seuls tes amis qui ont ouvert leur collection apparaissent ici. Tes nouveautés ne sont partagées que si ta collection est visible par tes amis, et jamais tes prix d’achat ni ta valeur si tu l’as cachée.</p>
  </section>`;
  bindCommunityTabs(main);
  if ($("#community-add-friends"))
    $("#community-add-friends").onclick = () => friendsView();
  if ($("#community-share"))
    $("#community-share").onclick = () => openPrivacySettings();
  if ($("#community-more"))
    $("#community-more").onclick = async (event) => {
      event.currentTarget.disabled = true;
      try {
        await Community.loadMore();
      } catch (e) {
        toast(e.message, "warning");
      }
      communityView();
    };
  main
    .querySelectorAll("[data-card]")
    .forEach((b) => (b.onclick = () => cardDetail(b.dataset.card)));
  main.querySelectorAll("[data-react]").forEach(
    (b) =>
      (b.onclick = async () => {
        const item = communityFind(b.dataset.id);
        if (!item) return;
        const next =
          item.myReaction === b.dataset.react ? null : b.dataset.react;
        b.disabled = true;
        try {
          if (!(await Community.act("react", { id: item.id, reaction: next })))
            return (b.disabled = false);
          // Mise à jour sur place, sans recharger le fil.
          if (item.myReaction)
            item.reactions[item.myReaction] = Math.max(
              0,
              (item.reactions[item.myReaction] || 1) - 1,
            );
          if (next) {
            item.reactions[next] = (item.reactions[next] || 0) + 1;
            navigator.vibrate?.(15);
          }
          item.myReaction = next;
          if (item.mine && item.reactors) {
            item.reactors = item.reactors.filter(
              (r) => r.name !== Account.user.displayName,
            );
            if (next)
              item.reactors.unshift({
                name: Account.user.displayName,
                reaction: next,
              });
          }
          communityView();
        } catch (e) {
          toast(e.message, "warning");
          b.disabled = false;
          Community.load().then(() => page === "Communauté" && communityView());
        }
      }),
  );
  main.querySelectorAll("[data-poke]").forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          if (!(await Community.act("poke", { id: b.dataset.poke })))
            return (b.disabled = false);
          d.pokedRecently = [...(d.pokedRecently || []), b.dataset.poke];
          navigator.vibrate?.([20, 40, 20]);
          toast("Coucou envoyé ! 👋");
          communityView();
        } catch (e) {
          toast(e.message, "warning");
        }
      }),
  );
  main.querySelectorAll("[data-forget]").forEach(
    (b) =>
      (b.onclick = () => {
        modal(`<div class="auth-panel community-forget">
          <h2>Retirer de mon fil ?</h2>
          <p class="note">Cette nouveauté et ses réactions disparaissent pour toi et pour tes amis. Ta collection ne change pas.</p>
          <div class="profile-actions"><button type="button" class="secondary" id="community-forget-cancel">Annuler</button><button type="button" class="primary" id="community-forget-ok">Retirer</button></div>
        </div>`);
        $("#community-forget-cancel").onclick = closeModal;
        $("#community-forget-ok").onclick = async (event) => {
          event.currentTarget.disabled = true;
          try {
            await Community.act("forget", { id: b.dataset.forget });
            closeModal();
            await Community.load();
            if (page === "Communauté") communityView();
            toast("Nouveauté retirée.");
          } catch (e) {
            closeModal();
            toast(e.message, "warning");
          }
        };
      }),
  );
  // Avatar d'un joueur : son profil (Brique Profils publics).
  main
    .querySelectorAll("[data-player]")
    .forEach((b) => (b.onclick = () => openPlayer(b.dataset.player)));
  // ⋯ sur la nouveauté d'un ami : Signaler ou Bloquer (Brique Modération).
  main.querySelectorAll("[data-item-menu]").forEach(
    (b) =>
      (b.onclick = () => {
        const item = communityFind(b.dataset.itemMenu);
        if (item) communityItemMenu(item);
      }),
  );
  // Fil rechargé à l'ouverture (au plus une fois toutes les 30 secondes).
  if (Date.now() - Community.loadedAt > 30000 && !Community.loading)
    Promise.all([Community.load(), Friends.load()]).then(
      () => page === "Communauté" && communityView(),
    );
}

function communityFind(id) {
  const pages = [Community.data, ...Community.older];
  for (const pg of pages) {
    const item = pg?.items.find((i) => i.id === id);
    if (item) return item;
  }
  return null;
}

// Menu ⋯ d'une nouveauté d'un ami.
function communityItemMenu(item) {
  const name = esc(item.author.displayName);
  modal(`<div class="auth-panel community-menu">
    <h2>${name}</h2>
    <div class="community-menu-actions">
      <button type="button" class="secondary" id="community-menu-report">🚩 Signaler cette nouveauté</button>
      <button type="button" class="secondary community-menu-block" id="community-menu-block">🚫 Bloquer ${name}</button>
    </div>
    <div class="profile-actions"><button type="button" class="secondary" id="community-menu-close">Fermer</button></div>
  </div>`);
  $("#community-menu-close").onclick = closeModal;
  $("#community-menu-report").onclick = () => communityReport(item);
  $("#community-menu-block").onclick = () => {
    modal(`<div class="auth-panel">
      <h2>Bloquer ${name} ?</h2>
      <p class="note">Vous ne serez plus amis : ${name} ne verra plus rien de toi et ne pourra plus te contacter. Il n’est pas prévenu. Tu pourras le débloquer dans Mon compte → Mes amis.</p>
      <div class="profile-actions"><button type="button" class="secondary" id="community-block-cancel">Annuler</button><button type="button" class="primary" id="community-block-ok">Bloquer</button></div>
    </div>`);
    $("#community-block-cancel").onclick = closeModal;
    $("#community-block-ok").onclick = async (event) => {
      event.currentTarget.disabled = true;
      try {
        await Friends.act("block", { id: item.author.id });
        closeModal();
        toast(`${item.author.displayName} est bloqué.`);
        await Promise.all([Community.load(), Friends.load()]);
        if (page === "Communauté") communityView();
      } catch (e) {
        closeModal();
        toast(e.message, "warning");
      }
    };
  };
}

// Signaler la nouveauté d'un ami (motif, et bloquer en même temps si on veut).
function communityReport(item) {
  const name = esc(item.author.displayName);
  modal(`<form class="auth-panel privacy-form chat-report-form" id="community-report-form">
    <h2>Signaler une nouveauté</h2>
    <div class="privacy-options" role="radiogroup" aria-label="Motif">
      ${MESSAGE_REASONS.map(
        ([key, label], i) =>
          `<label class="privacy-option"><input type="radio" name="reason" value="${key}"${i ? "" : " required"}><span><b>${label}</b></span></label>`,
      ).join("")}
    </div>
    <label class="privacy-value"><input type="checkbox" id="community-report-block" checked><span><b>Bloquer aussi ${name}</b><small>Vous ne serez plus amis. Il n’est pas prévenu.</small></span></label>
    <p class="note">Le signalement est envoyé à l’équipe DexVault avec une copie de la nouveauté.</p>
    <p class="auth-error" id="community-report-error" role="alert"></p>
    <div class="profile-actions"><button type="button" class="secondary" id="community-report-cancel">Annuler</button><button type="submit" class="primary" id="community-report-send">Signaler</button></div>
  </form>`);
  $("#community-report-cancel").onclick = closeModal;
  $("#community-report-form").onsubmit = async (event) => {
    event.preventDefault();
    const reason = $("#community-report-form").reason.value;
    if (!reason)
      return ($("#community-report-error").textContent = "Choisis un motif.");
    const button = $("#community-report-send");
    button.disabled = true;
    try {
      const block = $("#community-report-block").checked;
      const result = await Community.act("report", {
        id: item.id,
        reason,
        block,
      });
      if (!result) return (button.disabled = false);
      closeModal();
      toast(
        result.status === "already"
          ? "Tu avais déjà signalé cette nouveauté."
          : "Merci, la nouveauté est signalée." +
              (block ? " Ce joueur est bloqué." : ""),
      );
      if (block) {
        await Promise.all([Community.load(), Friends.load()]);
        if (page === "Communauté") communityView();
      }
    } catch (e) {
      $("#community-report-error").textContent = e.message;
      button.disabled = false;
    }
  };
}
