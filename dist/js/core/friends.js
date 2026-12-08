/**
 * Abonnés de l'Espace Commu (page « Abonnés », depuis les chiffres du profil
 * ou ☰ Paramètres) : ajouter quelqu'un par son @pseudo exact ou par un lien
 * d'invitation, répondre aux demandes, retirer, bloquer, voir sa collection.
 * Serveur : /api/friends (server/friends.cjs) ; côté serveur ce sont encore
 * les « amis » (abonnés réciproques).
 */
const Friends = {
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
      /* La page affiche « momentanément indisponible ». */
    }
    this.showBadge();
    return this.data;
  },
  // Pastille rose sur l’onglet Profil de l’Espace Commu : nombre de
  // demandes d’abonnement reçues.
  showBadge() {
    Account.refreshCounts();
    const n = this.data?.incoming.length || 0;
    for (const button of document.querySelectorAll('[data-nav="Profil"]')) {
      let badge = button.querySelector(".nav-badge");
      if (!n) {
        badge?.remove();
        continue;
      }
      if (!badge) {
        badge = document.createElement("i");
        badge.className = "nav-badge";
        (button.querySelector(".dock-icon") || button).append(badge);
      }
      badge.textContent = n > 9 ? "9+" : String(n);
      badge.setAttribute(
        "aria-label",
        `${n} demande${n > 1 ? "s" : ""} d’abonnement`,
      );
    }
  },
  // Vérifie les nouvelles demandes : au démarrage, au retour sur l'appli et
  // toutes les 2 minutes tant qu'elle est ouverte.
  watch() {
    let last = 0;
    const check = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - last < 30000) return;
      last = Date.now();
      this.load().then(() => {
        if (page === "Profil" && Players.sub === "abonnes") drawFriends();
      });
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.setInterval(check, 120000);
  },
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
  // Lien d’invitation « …/?ami=pseudo » : ouvre Abonnés avec le pseudo rempli.
  invite: null,
  readInvite() {
    const params = new URLSearchParams(window.location.search);
    // Ouverture depuis une notification (« ?vue=compte ») : page Abonnés.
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
      friendsView();
    }
  },
};

// Une ligne « joueur » : avatar, nom, @pseudo, puis les boutons.
function friendRow(p, actions, note = "") {
  return `<li class="cm-row cm-player-row">
    <button type="button" class="cm-player-link" data-profile="${esc(p.handle || "")}"${p.handle ? "" : " disabled"} aria-label="Voir le profil de ${esc(p.displayName)}">
      ${profileAvatar(p.displayName, p.avatarCardId, "small")}
      <span class="cm-player-name"><b>${esc(p.displayName)}</b><small>${p.handle ? "@" + esc(p.handle) : ""}</small>${note ? `<small class="cm-player-note">${note}</small>` : ""}</span>
    </button>
    <span class="cm-player-actions">${actions}</span>
  </li>`;
}

// Page Abonnés (Espace Commu), depuis le profil, ☰ ou une notification.
function friendsView() {
  Espace.set("commu");
  Players.target = "me";
  Players.sub = "abonnes";
  if (page === "Profil") render();
  else visitSection("Profil");
}

function followersView() {
  const me = Players.mine;
  commuSubPage(me?.handle ? "@" + me.handle : "Abonnés", () => {
    Players.sub = null;
    render();
  });
  $("#main").innerHTML =
    `<section class="cm-page" aria-label="Abonnés"><div id="friends-host"></div></section>`;
  commuBackButton($("#main"));
  drawFriends();
  if (!Friends.data) Friends.load().then(() => drawFriends());
}

// Contenu de la page Abonnés (dans #friends-host).
function drawFriends(message = "") {
  const main = $("#friends-host");
  if (!main) return;
  const d = Friends.data;
  const mine = PlayerProfile.data?.handle || Players.mine?.handle;
  if (!d) {
    main.innerHTML = `<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>`;
    return;
  }
  const handleValue = $("#friend-handle")?.value ?? Friends.invite ?? "";
  if (mine) Friends.invite = null;
  const id = (p) => `data-id="${esc(p.id)}"`;
  const more = (p, kind) =>
    `<button type="button" class="cm-round small" data-more="${kind}" ${id(p)} aria-label="Choix pour ${esc(p.displayName)}">${COMMU_ICONS.more}</button>`;
  main.innerHTML = `
    ${
      mine
        ? `<form class="cm-add" id="friends-add" novalidate>
      <label class="cm-search"><span aria-hidden="true">@</span><input id="friend-handle" aria-label="Pseudo d’un joueur" placeholder="Pseudo d’un joueur" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="send" value="${esc(handleValue)}"></label>
      <button class="cm-button red" type="submit" id="friend-send">Ajouter</button>
      <button type="button" class="cm-round" id="friends-invite" aria-label="Partager mon pseudo">${COMMU_ICONS.send}</button>
      <p class="auth-error" id="friend-error" role="alert">${esc(message)}</p>
    </form>`
        : `<div class="cm-tile cm-need-handle"><b>Choisis d’abord ton pseudo.</b><button class="cm-button red" type="button" id="friends-handle">Choisir mon pseudo</button></div>`
    }
    ${
      d.incoming.length
        ? `<h2 class="cm-section">Demandes reçues <small>${d.incoming.length}</small></h2>
      <ul class="cm-list">${d.incoming
        .map((p) =>
          friendRow(
            p,
            `<button type="button" class="cm-button white small" data-accept ${id(p)}>Accepter</button>${more(p, "incoming")}`,
          ),
        )
        .join("")}</ul>`
        : ""
    }
    <h2 class="cm-section">Vous vous suivez <small>${d.friends.length}</small></h2>
    ${
      d.friends.length
        ? `<ul class="cm-list">${d.friends
            .map((p) =>
              friendRow(
                p,
                `<span class="cm-chip">Abonné ✓</span>${more(p, "friend")}`,
                p.shared ? "⇄ Collection ouverte" : "",
              ),
            )
            .join("")}</ul>`
        : '<p class="cm-empty">Personne pour l’instant.</p>'
    }
    ${
      d.outgoing.length
        ? `<h2 class="cm-section">Demandes envoyées <small>${d.outgoing.length}</small></h2>
      <ul class="cm-list">${d.outgoing
        .map((p) =>
          friendRow(
            p,
            `<button type="button" class="cm-button small" data-cancel ${id(p)}>Annuler</button>`,
            "En attente",
          ),
        )
        .join("")}</ul>`
        : ""
    }`;
  if ($("#friends-handle"))
    $("#friends-handle").onclick = () => openProfileEditor("handle");
  const byId = (list, value) => list.find((p) => p.id === value);
  const run = async (button, action, body, done) => {
    button.disabled = true;
    try {
      await Friends.act(action, body);
      if (done) toast(done);
      drawFriends();
    } catch (e) {
      toast(e.message, "warning");
      button.disabled = false;
    }
  };
  main
    .querySelectorAll("[data-profile]")
    .forEach((b) => (b.onclick = () => openPlayer(b.dataset.profile)));
  main
    .querySelectorAll("[data-accept]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(
            b,
            "respond",
            { id: b.dataset.id, accept: true },
            `Toi et ${byId(d.incoming, b.dataset.id)?.displayName || "ce joueur"}, vous vous suivez !`,
          )),
    );
  main
    .querySelectorAll("[data-cancel]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(b, "remove", { id: b.dataset.id }, "Demande annulée.")),
    );
  main.querySelectorAll("[data-more]").forEach(
    (b) =>
      (b.onclick = () => {
        const list = b.dataset.more === "friend" ? d.friends : d.incoming;
        const p = byId(list, b.dataset.id);
        if (p) friendOptions(p, b.dataset.more);
      }),
  );
  const form = $("#friends-add");
  if (!form) return;
  $("#friends-invite").onclick = () => shareFriendInvite(mine);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const input = $("#friend-handle"),
      send = $("#friend-send");
    $("#friend-error").textContent = "";
    if (!input.value.trim()) return input.focus();
    send.disabled = true;
    try {
      const result = await Friends.act("request", { handle: input.value });
      input.value = "";
      toast(
        result.status === "accepted"
          ? "Vous vous suivez maintenant !"
          : "Demande envoyée.",
      );
      drawFriends();
    } catch (e) {
      $("#friend-error").textContent = e.message;
      send.disabled = false;
      input.focus();
    }
  };
}

// ⋯ d'un abonné ou d'une demande reçue : un volet en bas.
function friendOptions(p, kind) {
  const incoming = kind === "incoming";
  const actions = incoming
    ? [
        {
          icon: "✕",
          label: "Refuser la demande",
          run: async () => {
            await Friends.act("respond", { id: p.id, accept: false });
            toast("Demande refusée.");
            drawFriends();
          },
        },
      ]
    : [
        ...(p.handle
          ? [
              {
                icon: "👤",
                label: "Voir son profil",
                run: () => openPlayer(p.handle),
              },
            ]
          : []),
        ...(p.shared
          ? [
              {
                icon: "📚",
                label: "Voir sa collection",
                run: () => openFriend(p.id),
              },
            ]
          : []),
        {
          icon: "✉",
          label: "Écrire un message",
          run: () => writeTo({ id: p.id }),
        },
        {
          icon: "－",
          label: "Retirer de mes abonnés",
          danger: true,
          run: () =>
            commuConfirm(`Retirer ${p.displayName} ?`, "Retirer", async () => {
              await Friends.act("remove", { id: p.id });
              toast(`${p.displayName} est retiré.`);
              drawFriends();
            }),
        },
      ];
  commuSheet(p.displayName, [
    ...actions,
    {
      icon: "⛔",
      label: "Bloquer " + p.displayName,
      run: () =>
        commuConfirm(`Bloquer ${p.displayName} ?`, "Bloquer", async () => {
          await Friends.act("block", { id: p.id });
          toast(`${p.displayName} est bloqué.`);
          drawFriends();
        }),
    },
  ]);
}

// Partage du pseudo avec un lien qui ouvre directement la page Abonnés.
async function shareFriendInvite(handle) {
  const url = `${window.location.origin}/?ami=${encodeURIComponent(handle)}`;
  const text = `Suis-moi sur DexVault : @${handle}`;
  if (navigator.share)
    try {
      await navigator.share({ title: "DexVault", text, url });
      return;
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast("Lien d’invitation copié.");
  } catch {
    modal(
      `<div class="auth-panel"><h2>Partager mon pseudo</h2><textarea class="doubles-text" rows="3" readonly>${esc(text)}\n${esc(url)}</textarea></div>`,
    );
  }
}
