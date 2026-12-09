/**
 * Abonnés de l'Espace Commu (maquette) : page « @pseudo » avec deux
 * pastilles « N abonnés » / « N abonnements », recherche, et une rangée par
 * joueur (« ⇄ Vous vous suivez », Suivre / Suivre en retour / Abonné ✓, ⋯
 * pour retirer un de ses abonnés). On l'ouvre depuis les chiffres d'un
 * profil, ☰ Paramètres ou une notification.
 * Serveur : /api/players/:pseudo/abonnes|abonnements, /api/players/follow et
 * unfollow ; /api/friends donne ses abonnés réciproques et ses blocages.
 */
const Friends = {
  // { friends: abonnés réciproques, blocked: comptes bloqués }
  data: null,
  async load() {
    try {
      const response = await fetch("/api/friends", {
        credentials: "same-origin",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error();
      this.data = await response.json();
    } catch {
      /* Les pages qui s'en servent restent sur leur dernier état. */
    }
    this.showBadge();
    return this.data;
  },
  // Plus de demandes à accepter : on retire l'ancienne pastille du Profil.
  showBadge() {
    Account.refreshCounts();
    for (const badge of document.querySelectorAll(
      '[data-nav="Profil"] .nav-badge',
    ))
      badge.remove();
  },
  // Relit les abonnés réciproques au démarrage, au retour sur l'appli et
  // toutes les 2 minutes tant qu'elle est ouverte.
  watch() {
    let last = 0;
    const check = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - last < 30000) return;
      last = Date.now();
      this.load();
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.setInterval(check, 120000);
  },
  // Bloquer / débloquer (comptes bloqués, rangées de la page Abonnés).
  async act(action, body) {
    if (!Offline.canWrite()) return null;
    const response = await fetch("/api/friends/" + action, {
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
    await this.load();
    return result;
  },
  // Listes déjà lues, par « pseudo|abonnes ».
  lists: new Map(),
  async list(of, which, fresh = false) {
    const key = of + "|" + which;
    if (!fresh && this.lists.has(key)) return this.lists.get(key);
    const response = await fetch(
      `/api/players/${encodeURIComponent(of)}/${which}`,
      { credentials: "same-origin", signal: AbortSignal.timeout(15000) },
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok)
      throw Error(
        result.error || "Cette liste est momentanément indisponible.",
      );
    this.lists.set(key, result.players);
    return result.players;
  },
  // Lien d'invitation « …/?ami=pseudo » : ouvre ses abonnements avec ce
  // pseudo dans la recherche (« Suivre @pseudo »).
  invite: null,
  readInvite() {
    const params = new URLSearchParams(window.location.search);
    // Ouverture depuis une notification (« ?vue=compte ») : ses abonnés.
    if (params.get("vue") === "compte" && !params.has("ami")) {
      params.delete("vue");
      const rest = params.toString();
      history.replaceState(
        history.state,
        "",
        window.location.pathname +
          (rest ? "?" + rest : "") +
          window.location.hash,
      );
      Account.socialAt = 0;
      friendsView();
      return;
    }
    const handle = (params.get("ami") || "").replace(/^@/, "").toLowerCase();
    if (!params.has("ami")) return;
    params.delete("ami");
    const rest = params.toString();
    history.replaceState(
      history.state,
      "",
      window.location.pathname +
        (rest ? "?" + rest : "") +
        window.location.hash,
    );
    if (/^[a-z0-9_]{3,20}$/.test(handle)) {
      this.invite = handle;
      friendsView("abonnements");
    }
  },
};

// Une ligne « joueur » : avatar, nom, @pseudo, puis les boutons (aussi
// pour « Nouveau message », core/messages.js).
function friendRow(p, actions, note = "") {
  return `<li class="cm-row cm-player-row">
    <button type="button" class="cm-player-link" data-profile="${esc(p.handle || "")}"${p.handle ? "" : " disabled"} aria-label="Voir le profil de ${esc(p.displayName)}">
      ${profileAvatar(p.displayName, p.avatarCardId, "small")}
      <span class="cm-player-name"><b>${esc(p.displayName)}</b><small>${p.handle ? "@" + esc(p.handle) : ""}</small>${note ? `<small class="cm-player-note">${note}</small>` : ""}</span>
    </button>
    <span class="cm-player-actions">${actions}</span>
  </li>`;
}

// Page Abonnés (Espace Commu) : `which` = « abonnes » ou « abonnements »,
// `of` = « me » ou le pseudo du profil ouvert.
function friendsView(which = "abonnes", of = "me") {
  Espace.set("commu");
  if (of === "me") Players.target = "me";
  Players.sub = "abonnes";
  Players.list = which;
  Players.listOf = of;
  Players.listQuery = Friends.invite ? "@" + Friends.invite : "";
  Friends.invite = null;
  if (page === "Profil") render();
  else visitSection("Profil");
}

function followersView() {
  const of = Players.listOf || "me";
  const mine = of === "me";
  const p = mine ? Players.mine : Players.data;
  const which = Players.list === "abonnements" ? "abonnements" : "abonnes";
  const handle = mine ? p?.handle : of;
  commuSubPage(handle ? "@" + handle : "Abonnés", () => {
    Players.sub = null;
    render();
  });
  const n = (v) => (v == null ? "…" : Number(v).toLocaleString("fr-FR"));
  const tabs = [
    ["abonnes", p?.followers, "abonné", "abonnés"],
    ["abonnements", p?.following, "abonnement", "abonnements"],
  ];
  $("#main").innerHTML =
    `<section class="cm-page cm-follow" aria-label="Abonnés et abonnements">
    <div class="cm-pills cm-pills-fill" role="tablist" aria-label="Listes">${tabs
      .map(
        ([key, count, one, many]) =>
          `<button type="button" role="tab" data-follow-list="${key}" aria-selected="${which === key}">${n(count)} ${Number(count) > 1 ? many : one}</button>`,
      )
      .join("")}</div>
    <label class="cm-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" id="follow-search" placeholder="Chercher" aria-label="Rechercher dans la liste" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(Players.listQuery || "")}"></label>
    <p class="auth-error" id="follow-error" role="alert"></p>
    <ul class="cm-list" id="follow-list"><li><span class="skeleton skeleton-row"></span></li><li><span class="skeleton skeleton-row"></span></li></ul>
  </section>`;
  commuBackButton($("#main"));
  if (!p) (mine ? Players.loadMine() : Players.load(of)).then(redrawFollowTabs);
  $("#main")
    .querySelectorAll("[data-follow-list]")
    .forEach(
      (b) =>
        (b.onclick = () => {
          Players.list = b.dataset.followList;
          followersView();
        }),
    );
  $("#follow-search").oninput = (e) => {
    Players.listQuery = e.target.value;
    drawFollowRows();
  };
  Friends.list(of, which)
    .then(() => drawFollowRows())
    .catch((e) => {
      const list = $("#follow-list");
      if (list) list.innerHTML = `<li class="cm-empty">${esc(e.message)}</li>`;
    });
}

// Chiffres des pastilles, une fois le profil relu.
function redrawFollowTabs() {
  const of = Players.listOf || "me";
  const p = of === "me" ? Players.mine : Players.data;
  if (!p || page !== "Profil" || Players.sub !== "abonnes") return;
  for (const b of document.querySelectorAll("[data-follow-list]")) {
    const count =
      b.dataset.followList === "abonnes" ? p.followers : p.following;
    const [one, many] =
      b.dataset.followList === "abonnes"
        ? ["abonné", "abonnés"]
        : ["abonnement", "abonnements"];
    b.textContent = `${Number(count).toLocaleString("fr-FR")} ${count > 1 ? many : one}`;
  }
  if (of === "me" && p.handle) $("#title").textContent = "@" + p.handle;
}

function drawFollowRows() {
  const host = $("#follow-list");
  if (!host) return;
  const of = Players.listOf || "me";
  const mine = of === "me";
  const which = Players.list === "abonnements" ? "abonnements" : "abonnes";
  const people = Friends.lists.get(of + "|" + which);
  if (!people) return;
  const raw = (Players.listQuery || "").trim();
  const q = norm(raw.replace(/^@/, ""));
  const shown = people.filter(
    (x) => !q || norm(x.displayName).includes(q) || x.handle.includes(q),
  );
  const handle = raw.replace(/^@/, "").toLowerCase();
  const canFollowHandle =
    mine &&
    /^[a-z0-9_]{3,20}$/.test(handle) &&
    handle !== Players.mine?.handle &&
    !shown.some((x) => x.handle === handle);
  const row = (x) => {
    const mutual = !x.mine && x.iFollow && x.followsMe;
    const label = x.iFollow
      ? "Abonné ✓"
      : mine && which === "abonnes"
        ? "Suivre en retour"
        : "Suivre";
    return `<li class="cm-row cm-player-row">
      <button type="button" class="cm-player-link" data-profile="${esc(x.handle)}" aria-label="Voir le profil de ${esc(x.displayName)}">
        ${profileAvatar(x.displayName, x.avatarCardId, "small")}
        <span class="cm-player-name"><b>${x.mine ? "Toi" : esc(x.displayName)}</b><small>@${esc(x.handle)}</small>${mutual ? '<small class="cm-mutual">⇄ Vous vous suivez</small>' : ""}</span>
      </button>
      <span class="cm-player-actions">${
        x.mine
          ? ""
          : `<button type="button" class="cm-button small${x.iFollow ? "" : " white"}" data-follow-toggle="${esc(x.id)}" aria-pressed="${x.iFollow}">${label}</button>`
      }${
        mine && which === "abonnes"
          ? `<button type="button" class="cm-round small" data-follow-remove="${esc(x.id)}" aria-label="Retirer ${esc(x.displayName)}">${COMMU_ICONS.more}</button>`
          : ""
      }</span>
    </li>`;
  };
  host.innerHTML =
    shown.map(row).join("") +
      (canFollowHandle
        ? `<li class="cm-row cm-player-row"><span class="cm-player-link">${profileAvatar(handle, null, "small")}<span class="cm-player-name"><b>@${esc(handle)}</b></span></span><span class="cm-player-actions"><button type="button" class="cm-button small white" data-follow-handle="${esc(handle)}">Suivre</button></span></li>`
        : "") || '<li class="cm-tile cm-empty">Personne ici.</li>';
  const byId = (id) => people.find((x) => x.id === id);
  host
    .querySelectorAll("[data-profile]")
    .forEach((b) => (b.onclick = () => openPlayer(b.dataset.profile)));
  host.querySelectorAll("[data-follow-toggle]").forEach(
    (b) =>
      (b.onclick = () => {
        const x = byId(b.dataset.followToggle);
        if (x) toggleFollow(b, x);
      }),
  );
  host.querySelectorAll("[data-follow-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        const x = byId(b.dataset.followRemove);
        if (x) removeFollower(x);
      }),
  );
  const byHandle = host.querySelector("[data-follow-handle]");
  if (byHandle) byHandle.onclick = () => followHandle(byHandle);
}

// Après un changement : listes à relire, chiffres et abonnés réciproques.
function followChanged() {
  Friends.lists.clear();
  if (typeof playerCollections !== "undefined") playerCollections.clear();
  Players.loadMine().then(redrawFollowTabs);
  if (Players.listOf && Players.listOf !== "me")
    Players.load(Players.listOf).then(redrawFollowTabs);
  Friends.load();
}

async function toggleFollow(button, x) {
  button.disabled = true;
  $("#follow-error").textContent = "";
  try {
    const result = await Players.act(x.iFollow ? "unfollow" : "follow", {
      id: x.id,
    });
    if (!result) return (button.disabled = false);
    x.iFollow = result.following;
    toast(
      result.following
        ? `Tu suis ${x.displayName}`
        : `Tu ne suis plus ${x.displayName}`,
    );
    const key = (Players.listOf || "me") + "|" + Players.list;
    const people = Friends.lists.get(key);
    followChanged();
    if (people) Friends.lists.set(key, people);
    drawFollowRows();
  } catch (e) {
    button.disabled = false;
    $("#follow-error").textContent = e.message;
  }
}

function removeFollower(x) {
  commuConfirm(
    `Retirer ${x.displayName} de tes abonnés ?`,
    "Retirer",
    async () => {
      const result = await Players.act("unfollow", { id: x.id, remove: true });
      if (!result) return false;
      toast(`${x.displayName} ne fait plus partie de tes abonnés`);
      followChanged();
      if (page === "Profil" && Players.sub === "abonnes") followersView();
    },
  );
}

// « Suivre @pseudo » : son pseudo exact, même si son profil est réservé à
// ses abonnés (il pourra te suivre en retour).
async function followHandle(button) {
  const handle = button.dataset.followHandle;
  button.disabled = true;
  $("#follow-error").textContent = "";
  try {
    const result = await Players.act("follow", { handle });
    if (!result) return (button.disabled = false);
    toast(
      result.mutual ? `Vous vous suivez avec @${handle}` : `Tu suis @${handle}`,
    );
    Players.list = "abonnements";
    Players.listQuery = "";
    followChanged();
    followersView();
  } catch (e) {
    button.disabled = false;
    $("#follow-error").textContent = e.message;
  }
}
