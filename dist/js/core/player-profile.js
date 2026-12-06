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
  ["friends", "Mes amis", "Seuls tes amis voient ton profil et tes posts."],
  [
    "players",
    "Tous les joueurs DexVault",
    "Les joueurs connectés peuvent voir ton profil, lire tes posts et te suivre.",
  ],
  [
    "public",
    "Tout le monde (lien public)",
    "Ton profil s’ouvre aussi sans compte. Tes posts demandent une connexion.",
  ],
];

const Players = {
  target: "me", // pseudo du profil ouvert, ou « me »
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

function openPlayer(handle = "me") {
  if (!handle || handle === "me") return visitSection("Compte");
  Players.target = handle;
  Players.data = null;
  Players.failed = false;
  go("Profil");
}

function playerCardButton(id) {
  const card = byCard.get(id);
  const src = card ? avatarSource(card) : null;
  const name = card?.name || id;
  return `<button type="button" class="player-cardimg" data-card="${esc(id)}" aria-label="${esc(name)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span>${esc(name)}</span>`}</button>`;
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
      ? `<button type="button" class="player-tag player-privacy" id="privacy-chip">${PlayerProfile.data.visibility === "private" ? "🔒 Collection privée" : "👥 Collection visible par tes amis"}${PlayerProfile.data.visibility !== "private" && !PlayerProfile.data.showValue ? " · valeur cachée" : ""}</button>`
      : "";
  const badges =
    p.mine && typeof badgeShowcase === "function"
      ? badgeShowcase(myBadgeMetrics(), PlayerProfile.data?.showcase || [])
      : "";
  return `<div class="player-card">
    ${account ? "" : `<div class="player-banner"><img class="day" src="img/entetes/${esc(p.banner)}.webp" alt=""><img class="night" src="img/entetes/${esc(p.banner)}-nuit.webp" alt=""></div>`}
    <div class="player-body">
      ${account ? `<button type="button" class="player-avatar account-avatar-button" id="profile-avatar" aria-label="Changer mon nom, mon pseudo ou mon avatar">${avatar}</button>` : `<div class="player-avatar">${avatar}</div>`}
      <div class="player-identity"><h2 class="player-name" id="profile-name">${esc(p.displayName)}</h2>
      <p class="player-handle">${p.handle ? "@" + esc(p.handle) + " · " : ""}Membre depuis ${since}</p></div>
      <p class="player-counts"><span><b>${p.followers.toLocaleString("fr-FR")}</b> abonné${p.followers > 1 ? "s" : ""}</span><span><b>${p.following.toLocaleString("fr-FR")}</b> abonnement${p.following > 1 ? "s" : ""}</span>${p.friends ? "<span>👥 Ami</span>" : ""}</p>
      <div class="player-actions">${actions}</div>
      ${p.bio ? `<p class="player-bio">${esc(p.bio)}</p>` : ""}
      ${p.favoritePokemon || privacy || badges ? `<div class="player-tags">${p.favoritePokemon ? `<span class="player-tag">❤️ Pokémon préféré : ${esc(p.favoritePokemon)}</span>` : ""}${privacy}${badges}</div>` : ""}
      ${playerStats(collection, account)}
      ${
        p.grailCardId
          ? `<section class="player-section"><h3>Carte Graal</h3><div class="player-grail">${playerCardButton(p.grailCardId)}<p><b>${esc(grail?.name || p.grailCardId)}</b><small>${esc(grail?.setName || "")}</small><small>${p.mine ? "La carte dont tu rêves." : `La carte dont ${esc(p.displayName)} rêve.`}</small>${p.mine ? "" : `<button type="button" class="secondary" data-player-grail>Je l’ai ! Lui écrire</button>`}</p></div></section>`
          : ""
      }
      ${p.showcaseCards.length ? `<section class="player-section"><h3>Vitrine</h3><div class="player-cards">${p.showcaseCards.map(playerCardButton).join("")}</div></section>` : ""}
      ${p.mine && !p.grailCardId && !p.showcaseCards.length ? `<p class="note">Ajoute ta carte Graal, ta vitrine et ta bannière avec « Modifier ».</p>` : ""}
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

function playerView() {
  const main = $("#main");
  // Son propre profil : c'est la page Mon compte.
  if (Players.target === "me") return go("Compte");
  const p = Players.data;
  if (!p) {
    if (Players.failed) {
      main.innerHTML = `<section class="player-page"><p class="empty">${esc(Players.failed)}</p></section>`;
      return;
    }
    main.innerHTML = `<section class="player-page"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></section>`;
    if (!Players.loading)
      Players.load().then(() => page === "Profil" && render());
    return;
  }
  if (p.mine) return go("Compte");
  main.innerHTML = `<section class="player-page">${playerCardHtml(p)}${Posts.profileHtml(p.id)}</section>`;
  bindPlayerCard(p, main);
  Posts.bindProfile(p.id, main);
}

function sharePlayer(p) {
  const url = location.origin + "/@" + p.handle;
  if (p.visibility !== "public")
    return toast(
      "Choisis « Tout le monde (lien public) » dans Modifier mon profil pour partager ton lien.",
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

function playerMenu(p, refresh = null) {
  const name = esc(p.displayName);
  modal(`<div class="auth-panel community-menu">
    <h2>${name}</h2>
    <div class="community-menu-actions">
      <button type="button" class="secondary" id="player-report">Signaler le profil</button>
      <button type="button" class="secondary community-menu-block" id="player-block">🚫 Bloquer ${name}</button>
    </div>
    <p class="note">En bloquant ${name}, vos profils et vos publications disparaissent l’un pour l’autre et ce joueur ne peut plus te contacter. Il n’est pas prévenu.</p>
    <div class="profile-actions"><button type="button" class="secondary" id="player-menu-close">Fermer</button></div>
  </div>`);
  $("#player-menu-close").onclick = closeModal;
  $("#player-report").onclick = () =>
    Posts.openReport(
      { kind: "profile", id: p.id, name: p.displayName },
      async () => {
        if (refresh) return refresh();
        if (page !== "Profil" || Players.target !== p.handle) return;
        await Players.load();
        if (page === "Profil" && Players.target === p.handle) render();
      },
    );
  $("#player-block").onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await Players.act("block", { id: p.id });
      if (!result) return (button.disabled = false);
      closeModal();
      toast(`${p.displayName} est bloqué.`);
      Friends.load();
      if (refresh) refresh();
      else go("Compte");
    } catch (e) {
      closeModal();
      toast(e.message, "warning");
    }
  };
}

function playerProfileFields(p) {
  return `<div class="profile-editor-group" id="profile-panel-showcase" role="tabpanel" aria-labelledby="profile-tab-showcase" tabindex="0" hidden>
    <label for="player-bio">Bio <small>(160 caractères, sans lien)</small></label>
    <textarea id="player-bio" maxlength="160" rows="3" placeholder="Ex. : fan d’Évoli, je complète 151 !">${esc(p.bio)}</textarea>
    <label for="player-pokemon">Pokémon préféré</label>
    <input id="player-pokemon" maxlength="30" value="${esc(p.favoritePokemon)}" placeholder="Ex. : Évoli">
    <fieldset><legend>Bannière du profil</legend><p class="note">Les personnes qui ouvrent ton profil voient cette bannière.</p><div class="player-banners" id="player-banners"></div></fieldset>
    <fieldset><legend>Carte Graal <small>(la carte dont tu rêves)</small></legend>
      <input type="search" id="player-grail-search" placeholder="Chercher une carte du catalogue" aria-label="Chercher ma carte Graal">
      <div class="player-pick" id="player-grail-pick"></div>
    </fieldset>
    <fieldset><legend>Vitrine <small>(4 cartes de ta collection)</small></legend>
      <input type="search" id="player-showcase-search" placeholder="Chercher une de mes cartes" aria-label="Chercher une carte pour la vitrine">
      <div class="player-pick" id="player-showcase-pick"></div>
    </fieldset>
  </div>
  <div class="profile-editor-group" id="profile-panel-visibility" role="tabpanel" aria-labelledby="profile-tab-visibility" tabindex="0" hidden>
    <fieldset class="privacy-options"><legend>Qui peut voir mon profil ?</legend>
      ${PLAYER_VISIBILITIES.map(
        ([key, label, note]) =>
          `<label class="privacy-option"><input type="radio" name="player-visibility" value="${key}"${p.visibility === key ? " checked" : ""}><span><b>${label}</b><small>${note}</small></span></label>`,
      ).join("")}
    </fieldset>
  </div>`;
}

function bindPlayerProfileFields(p, owned) {
  let banner = p.banner;
  let grail = p.grailCardId;
  let showcase = [...p.showcaseCards];
  const thumb = (c, attr, on) =>
    `<button type="button" class="player-cardimg" ${attr}="${esc(c.id)}" aria-pressed="${on}" aria-label="${esc(c.name)}, ${esc(c.setName)}"><img src="${esc(avatarSource(c))}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`;
  const drawBanners = () => {
    $("#player-banners").innerHTML = PLAYER_BANNERS.map(
      (b) =>
        `<button type="button" data-banner="${b}" aria-pressed="${banner === b}" aria-label="Décor ${b}"><img src="img/entetes/${b}.webp" alt="" loading="lazy"></button>`,
    ).join("");
    $("#player-banners")
      .querySelectorAll("[data-banner]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            banner = b.dataset.banner;
            drawBanners();
          }),
      );
  };
  const drawGrail = () => {
    const q = norm($("#player-grail-search").value);
    const chosen = grail ? byCard.get(grail) : null;
    const list = q
      ? [...byCard.values()]
          .filter((c) => avatarSource(c) && norm(c.name).includes(q))
          .slice(0, 30)
      : [];
    const shown = [chosen, ...list.filter((c) => c.id !== grail)].filter(
      Boolean,
    );
    $("#player-grail-pick").innerHTML = shown.length
      ? shown.map((c) => thumb(c, "data-grail", c.id === grail)).join("")
      : `<p class="note">Tape le nom d’une carte.</p>`;
    $("#player-grail-pick")
      .querySelectorAll("[data-grail]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            grail = grail === b.dataset.grail ? null : b.dataset.grail;
            drawGrail();
          }),
      );
  };
  const drawShowcase = () => {
    const q = norm($("#player-showcase-search").value);
    const chosen = showcase.map((id) => byCard.get(id)).filter(Boolean);
    const list = owned
      .filter((c) => !showcase.includes(c.id))
      .filter((c) => !q || norm(c.name).includes(q))
      .slice(0, 40);
    $("#player-showcase-pick").innerHTML =
      [...chosen, ...list]
        .map((c) => thumb(c, "data-showcase", showcase.includes(c.id)))
        .join("") ||
      `<p class="note">Ajoute des cartes à ta collection pour remplir ta vitrine.</p>`;
    $("#player-showcase-pick")
      .querySelectorAll("[data-showcase]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const id = b.dataset.showcase;
            if (showcase.includes(id))
              showcase = showcase.filter((x) => x !== id);
            else if (showcase.length >= 4)
              return toast("4 cartes au plus dans la vitrine.", "warning");
            else showcase.push(id);
            drawShowcase();
          }),
      );
  };
  drawBanners();
  drawGrail();
  drawShowcase();
  $("#player-grail-search").oninput = drawGrail;
  $("#player-showcase-search").oninput = drawShowcase;
  return () => ({
    visibility:
      $("#profile-form").elements["player-visibility"].value || "friends",
    bio: $("#player-bio").value,
    favoritePokemon: $("#player-pokemon").value,
    banner,
    grailCardId: grail,
    showcaseCards: showcase,
  });
}
