/**
 * Amis (partie « amis » de la page Compte) : ajouter un ami par son pseudo
 * exact ou par un lien d'invitation, répondre aux demandes, retirer, bloquer.
 * Serveur : /api/friends (server/friends.cjs). Les collections des amis ne
 * sont pas encore visibles.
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
  // Pastille rose sur l'icône Compte (menu du bas et ordinateur) : nombre de
  // demandes d'amis reçues.
  showBadge() {
    Account.refreshCounts();
    const n = this.data?.incoming.length || 0;
    for (const button of document.querySelectorAll('[data-nav="Compte"]')) {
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
        `${n} demande${n > 1 ? "s" : ""} d’ami ou défi${n > 1 ? "s" : ""}`,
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
        if (page === "Compte" && $(".account-social")) Account.profile();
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
  // Lien d’invitation « …/?ami=pseudo » : ouvre Compte avec le pseudo rempli.
  invite: null,
  readInvite() {
    const params = new URLSearchParams(window.location.search);
    // Ouverture depuis une notification (« ?vue=compte ») : page Compte.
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
function friendRow(p, actions) {
  return `<li class="friend-row">
    ${profileAvatar(p.displayName, p.avatarCardId, "small")}
    <span class="friend-name"><b>${esc(p.displayName)}</b><small>${p.handle ? "@" + esc(p.handle) : "Sans pseudo"}</small></span>
    <span class="friend-actions">${actions}</span>
  </li>`;
}

// Les invitations et notifications ouvrent directement la rubrique concernée.
function friendsView() {
  go("Compte");
  const panel = $("#account-friends");
  if (panel) panel.open = true;
}

// Partie « amis » de la page Compte (dans #friends-host).
function drawFriends(message = "") {
  const main = $("#friends-host");
  if (!main) return;
  const d = Friends.data;
  const mine = PlayerProfile.data?.handle;
  if (!d) {
    main.innerHTML = `<p class="empty">Les amis sont momentanément indisponibles. Réessaie dans quelques minutes.</p>`;
    return;
  }
  const handleValue = $("#friend-handle")?.value ?? Friends.invite ?? "";
  if (mine) Friends.invite = null;
  const id = (p) => `data-id="${esc(p.id)}"`;
  main.innerHTML = `<section class="friends-page">
    ${
      d.incoming.length
        ? `<h2 class="friends-title">Demandes reçues <small>${d.incoming.length}</small></h2>
      <ul class="friends-list incoming">${d.incoming
        .map((p) =>
          friendRow(
            p,
            `<button type="button" class="friend-accept" data-accept ${id(p)}>Accepter</button><button type="button" class="friend-more" data-more="incoming" ${id(p)} aria-label="Autres choix pour ${esc(p.displayName)}">⋯</button>`,
          ),
        )
        .join("")}</ul>`
        : ""
    }
    <div class="friends-list-heading">
      <h2 class="friends-title">Mes amis <small>${d.friends.length}</small></h2>
      ${mine ? `<button type="button" class="friend-share" id="friends-invite" aria-label="Partager mon pseudo" title="Partager mon pseudo"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/></svg></button>` : ""}
    </div>
    ${
      d.friends.length
        ? `<ul class="friends-list">${d.friends
            .map((p) =>
              friendRow(
                p,
                `${newNavigation() ? `<button type="button" class="friend-write" data-write ${id(p)} aria-label="Écrire à ${esc(p.displayName)}" title="Écrire un message">💬</button>` : ""}${p.shared ? `<button type="button" class="friend-accept" data-view ${id(p)}>Collection</button>` : '<span class="friend-wait">Privée</span>'}<button type="button" class="friend-more" data-more="friend" ${id(p)} aria-label="Choix pour ${esc(p.displayName)}">⋯</button>`,
              ),
            )
            .join("")}</ul>
      <p class="note friends-soon">${newNavigation() ? "« 💬 » : lui écrire un message. " : ""}« Collection » : ses cartes, classeurs et souhaits, en lecture seule. « Privée » : il n’a pas encore ouvert sa collection à ses amis (⚙ → Confidentialité).</p>`
        : '<p class="empty friends-empty">Pas encore d’amis.</p>'
    }
    ${
      mine
        ? `<form class="friends-add" id="friends-add" novalidate>
      <div class="friends-add-row">
        <input id="friend-handle" aria-label="Pseudo de votre ami" placeholder="@Pseudo de votre ami" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="send" value="${esc(handleValue)}">
        <button class="primary" type="submit" id="friend-send">Ajouter</button>
      </div>
      <p class="auth-error" id="friend-error" role="alert">${esc(message)}</p>
    </form>`
        : `<div class="friends-need-handle"><p><b>Choisis d’abord ton pseudo.</b> C’est grâce à lui que tes amis te trouvent, et c’est lui qu’ils verront.</p><button class="primary" type="button" id="friends-handle">Choisir mon pseudo</button></div>`
    }
    ${
      d.outgoing.length
        ? `<h2 class="friends-title">Demandes envoyées <small>${d.outgoing.length}</small></h2>
      <ul class="friends-list">${d.outgoing
        .map((p) =>
          friendRow(
            p,
            `<span class="friend-wait">En attente</span><button type="button" class="friend-cancel" data-cancel ${id(p)}>Annuler</button>`,
          ),
        )
        .join("")}</ul>`
        : ""
    }
    ${
      d.blocked.length
        ? `<details class="friends-blocked"><summary>Joueurs bloqués (${d.blocked.length})</summary>
      <ul class="friends-list">${d.blocked
        .map((p) =>
          friendRow(
            p,
            `<button type="button" class="friend-cancel" data-unblock ${id(p)}>Débloquer</button>`,
          ),
        )
        .join("")}</ul>
      <p class="note">Un joueur bloqué ne peut plus te trouver ni te demander en ami.</p></details>`
        : ""
    }
  </section>`;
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
    .querySelectorAll("[data-accept]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(
            b,
            "respond",
            { id: b.dataset.id, accept: true },
            `Vous êtes maintenant amis avec ${byId(d.incoming, b.dataset.id)?.displayName || "ce joueur"} !`,
          )),
    );
  main
    .querySelectorAll("[data-cancel]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(b, "remove", { id: b.dataset.id }, "Demande annulée.")),
    );
  main
    .querySelectorAll("[data-unblock]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          run(b, "unblock", { id: b.dataset.id }, "Joueur débloqué.")),
    );
  main
    .querySelectorAll("[data-view]")
    .forEach((b) => (b.onclick = () => openFriend(b.dataset.id)));
  main.querySelectorAll("[data-write]").forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          await writeTo({ id: b.dataset.id });
        } catch (e) {
          toast(e.message, "warning");
        }
        b.disabled = false;
      }),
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
          ? "Il t’avait déjà demandé : vous êtes maintenant amis !"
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

// Choix pour un ami ou une demande reçue : refuser, retirer, bloquer.
function friendOptions(p, kind) {
  const incoming = kind === "incoming";
  modal(`<div class="auth-panel friend-options">
    <div class="profile-preview">${profileAvatar(p.displayName, p.avatarCardId, "big")}<span><b>${esc(p.displayName)}</b><small>${p.handle ? "@" + esc(p.handle) : ""}</small></span></div>
    ${incoming ? "" : `<p class="note">Amis depuis le ${new Date(p.since).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}.${p.shared ? "" : " Sa collection est privée pour l’instant."}</p>${p.shared ? '<button type="button" class="primary" id="friend-view">Voir sa collection</button>' : ""}`}
    <button type="button" class="secondary" id="friend-remove">${incoming ? "Refuser la demande" : "Retirer de mes amis"}</button>
    <button type="button" class="secondary friend-block" id="friend-block">Bloquer ${esc(p.displayName)}</button>
    <p class="note">Bloquer retire ce joueur de tes amis : il ne pourra plus te trouver ni te demander en ami. Il n’est pas prévenu.</p>
    <p class="auth-error" id="friend-option-error" role="alert"></p>
  </div>`);
  if ($("#friend-view"))
    $("#friend-view").onclick = () => {
      closeModal();
      openFriend(p.id);
    };
  const fail = (button, e) => {
    $("#friend-option-error").textContent = e.message;
    button.disabled = false;
  };
  const confirmThen = (button, label, action) => {
    button.onclick = async () => {
      if (!button.classList.contains("confirm")) {
        button.classList.add("confirm");
        button.textContent = label;
        return;
      }
      button.disabled = true;
      try {
        await action();
        closeModal();
        if (page === "Compte") Account.profile();
      } catch (e) {
        fail(button, e);
      }
    };
  };
  confirmThen(
    $("#friend-remove"),
    incoming ? "Confirmer le refus" : "Confirmer le retrait",
    async () => {
      await Friends.act(
        incoming ? "respond" : "remove",
        incoming ? { id: p.id, accept: false } : { id: p.id },
      );
      toast(incoming ? "Demande refusée." : "Ami retiré.");
    },
  );
  confirmThen($("#friend-block"), "Confirmer le blocage", async () => {
    await Friends.act("block", { id: p.id });
    toast("Joueur bloqué.");
  });
}

// Partage du pseudo avec un lien qui ouvre directement « Ajouter un ami ».
async function shareFriendInvite(handle) {
  const url = `${window.location.origin}/?ami=${encodeURIComponent(handle)}`;
  const text = `Ajoute-moi en ami sur DexVault : @${handle}`;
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
      `<div class="auth-panel"><h2>Inviter un ami</h2><p>Envoie-lui ce message :</p><textarea class="doubles-text" rows="3" readonly>${esc(text)}\n${esc(url)}</textarea></div>`,
    );
  }
}
