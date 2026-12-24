/**
 * Messagerie (docs/COMMUNAUTE.md, « Brique Messagerie ») : conversations
 * privées entre joueurs, texte et cartes du catalogue. Serveur :
 * /api/messages (server/messages.cjs).
 * - Onglet « Messages » de l'Espace Commu (maquette) : recherche, rangée
 *   « En ligne », pastilles Tous / Non lus / Échanges, tuile « Demandes de
 *   message » (seulement s'il y en a), conversations en verre ; crayon
 *   « Nouveau message » dans la barre du haut.
 * - Page « Conversation » : barre ‹ nom ⋯, bulles, zone de saisie en
 *   pilule ; ⋯ ouvre un volet (signaler, bloquer, supprimer).
 * - « Envoyer à… » (➤ d'une publication du Fil) : volet avec recherche,
 *   ronds des contacts à cocher, message facultatif ; la publication arrive
 *   dans chaque conversation privée (bulle avec son aperçu).
 * - « Qui peut m'écrire ? » dans ☰ Paramètres du profil.
 * - Réservée pour l'instant aux comptes de test (newNavigation,
 *   core/navigation.js ; server/dev-access.cjs).
 */
// « Qui peut m'écrire ? » : libellé et icône de chaque choix.
const MESSAGE_SETTINGS = {
  everyone: ["Tout le monde", "🌍"],
  friends: ["Mes abonnés", "👥"],
  nobody: ["Personne", "🚫"],
};
const MESSAGE_REASONS = [
  ["harcelement", "Insulte ou harcèlement"],
  ["arnaque", "Arnaque"],
  ["choquant", "Contenu choquant"],
  ["spam", "Spam"],
  ["autre", "Autre"],
];
const MESSAGE_MAX = 1000;

const Messages = {
  data: null, // boîte de réception : { conversations, handle, messagesFrom, unread, requests }
  failed: false,
  loading: null,
  loadedAt: 0,
  counts: { unread: 0, requests: 0 },
  tab: "messages", // ou "demandes"
  filter: "all", // pastilles Tous / Non lus / Échanges
  search: "",
  // Conversation ouverte : { id (null avant le premier message), player,
  // conversation, messages, more, failed, access }.
  current: null,
  drafts: new Map(), // texte en cours, par conversation
  attach: null, // carte jointe au prochain message
  timer: null,

  async get(path) {
    const response = await fetch("/api/messages" + path, {
      credentials: "same-origin",
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok)
      throw Error(
        result.error || "La messagerie est momentanément indisponible.",
      );
    return result;
  },
  async act(action, body) {
    if (!Offline.canWrite()) return null;
    const response = await fetch("/api/messages/" + action, {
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
    // Message envoyé : objectifs du jour de l'Espace Commu (core/niveaux.js).
    if (
      ["send", "start", "share"].includes(action) &&
      typeof Levels !== "undefined"
    )
      Levels.soon();
    return result;
  },
  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        this.data = await this.get("");
        this.failed = false;
        this.loadedAt = Date.now();
        this.counts = {
          unread: this.data.unread,
          requests: this.data.requests,
        };
        this.showBadge();
      } catch {
        this.failed = !this.data;
      } finally {
        this.loading = null;
      }
      return this.data;
    })();
    return this.loading;
  },
  async refreshCounts() {
    if (!Account.user || !newNavigation()) return;
    try {
      this.counts = await this.get("/unread");
      this.showBadge();
    } catch {
      /* La pastille attendra la prochaine vérification. */
    }
  },
  // Pastille rouge sur le bouton 💬 (téléphone) et « Messages » (ordinateur).
  showBadge() {
    Push.badge();
    const n = (this.counts.unread || 0) + (this.counts.requests || 0);
    for (const button of document.querySelectorAll('[data-nav="Messages"]')) {
      let badge = button.querySelector(".nav-badge");
      if (!n) {
        badge?.remove();
        continue;
      }
      if (!badge) {
        badge = document.createElement("i");
        badge.className = "nav-badge";
        button.append(badge);
      }
      badge.textContent = n > 9 ? "9+" : String(n);
      badge.setAttribute(
        "aria-label",
        `${n} conversation${n > 1 ? "s" : ""} non lue${n > 1 ? "s" : ""} ou demande${n > 1 ? "s" : ""}`,
      );
    }
  },
  // Nouveaux messages : au démarrage, au retour sur l'appli et chaque minute.
  watch() {
    let last = 0;
    const check = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - last < 20000) return;
      last = Date.now();
      this.refreshCounts().then(() => {
        if (
          (page === "Messages" || (page === "Conversation" && messagesDuo())) &&
          !this.loading
        )
          this.load().then(messagesRefresh);
      });
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.setInterval(check, 60000);
  },
  // Lien « ?vue=messages&conversation=… » (notification) : ouvre la
  // conversation, ou la boîte de réception.
  readLink(url = window.location.href) {
    const target = new URL(url);
    if (target.searchParams.get("vue") !== "messages") return false;
    if (url === window.location.href) {
      const params = new URLSearchParams(window.location.search);
      params.delete("vue");
      params.delete("conversation");
      const rest = params.toString();
      history.replaceState(
        history.state,
        "",
        window.location.pathname +
          (rest ? "?" + rest : "") +
          window.location.hash,
      );
    }
    if (!Account.user || !newNavigation()) return true;
    const id = target.searchParams.get("conversation");
    if (id && /^[0-9a-f-]{36}$/.test(id)) openConversation(id);
    else openMessages();
    return true;
  },
};

function openMessages(tab) {
  if (tab) Messages.tab = tab;
  Messages.failed = false;
  if (page === "Conversation") go("Messages");
  else visitSection("Messages");
}

function openConversation(id, player = null) {
  Messages.current = {
    id,
    player,
    conversation: null,
    messages: [],
    more: false,
    failed: false,
  };
  Messages.attach = null;
  if (page === "Messages" || page === "Conversation") go("Conversation");
  else visitSection("Conversation");
}

// Écrire à un joueur (abonné ou pseudo) : ouvre la conversation existante, ou
// une conversation vide avant le premier message.
async function writeTo(target) {
  const result = await Messages.act("target", target);
  if (!result) return;
  if (result.access === "refused")
    throw Error("Ce joueur ne reçoit pas de messages pour l’instant.");
  closeModal();
  if (result.conversationId)
    return openConversation(result.conversationId, result.player);
  Messages.current = {
    id: null,
    player: result.player,
    access: result.access,
    conversation: null,
    messages: [],
    more: false,
    failed: false,
  };
  Messages.attach = null;
  if (page === "Conversation") render();
  else if (page === "Messages") go("Conversation");
  else visitSection("Conversation");
}

function messageTime(at) {
  return new Date(at).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
function messageDay(at) {
  const day = new Date(at);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(day, today)) return "Aujourd’hui";
  if (same(day, yesterday)) return "Hier";
  return day.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}
// Heure d'une conversation (maquette) : « 14:02 », « Hier », « Lun. »,
// puis « 3 déc. ».
function messageAgo(at) {
  const day = new Date(at);
  if (day.toDateString() === new Date().toDateString()) return messageTime(at);
  if (day.toDateString() === new Date(Date.now() - 86400000).toDateString())
    return "Hier";
  const days = (Date.now() - day.getTime()) / 86400000;
  const text =
    days < 7
      ? day.toLocaleDateString("fr-FR", { weekday: "short" })
      : day.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return days < 7 ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

// « Vu(e) il y a 2 h » sous le nom, dans une conversation.
function messageSeen(p) {
  if (p.online) return "En ligne";
  if (!p.seenAt) return "";
  const minutes = Math.max(
    1,
    Math.round((Date.now() - new Date(p.seenAt)) / 60000),
  );
  if (minutes < 60) return `Vu(e) il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Vu(e) il y a ${hours} h`;
  if (hours < 48) return "Vu(e) hier";
  return `Vu(e) il y a ${Math.round(hours / 24)} j`;
}

// Rond d'un joueur dans les Messages : sa carte, ou son initiale sur sa
// couleur (profileAvatar) ; point vert s'il est en ligne.
function messageAvatar(p, online = false) {
  return `<span class="cm-avatar">${profileAvatar(p.displayName, p.avatarCardId, "small")}${online ? '<i class="cm-online" aria-label="En ligne"></i>' : ""}</span>`;
}

function messagePreview(last) {
  const card = last.cardId ? byCard.get(last.cardId) : null;
  // Ni texte ni carte : une publication envoyée par « Envoyer à… ».
  const text =
    last.text ||
    (last.cardId ? "🃏 " + (card ? card.name : "Une carte") : "📮 Publication");
  return (last.mine ? "Toi : " : "") + text;
}

// Ordinateur (≥ 960 px) : Messages sur deux colonnes, comme la maquette.
// La liste des conversations (ou des demandes reçues) reste à gauche, la
// conversation ouverte s'affiche à côté.
const messagesDuoMedia = window.matchMedia("(min-width: 960px)");
function messagesDuo() {
  return (
    messagesDuoMedia.matches && (page === "Messages" || page === "Conversation")
  );
}
// Des demandes reçues à la liste des conversations.
function messagesBackToList() {
  Messages.tab = "messages";
  if (page === "Conversation") go("Messages");
  else render();
}
// Où dessiner : la liste (centre = false) ou la conversation (centre = true).
// Sur téléphone, les deux prennent toute la page (#main).
function messagesZone(centre = false) {
  const main = $("#main");
  const duo = messagesDuo();
  document.body.classList.toggle("messages-duo", duo);
  if (!duo) return main;
  let box = main.querySelector(":scope > .msg-duo");
  if (!box) {
    main.innerHTML = `<div class="msg-duo"><aside class="msg-duo-liste" aria-label="Conversations"></aside><div class="msg-duo-centre"></div></div>`;
    box = main.firstElementChild;
  }
  return box.querySelector(centre ? ".msg-duo-centre" : ".msg-duo-liste");
}
// Après un chargement : redessine la liste si elle est à l'écran.
// (Pas pendant une recherche dans la liste, pour ne pas perdre la saisie.)
function messagesRefresh() {
  if (document.activeElement?.id === "messages-search") return;
  if (page === "Messages" || (page === "Conversation" && messagesDuo()))
    messagesView();
}
messagesDuoMedia.addEventListener("change", () => {
  if (page === "Messages" || page === "Conversation") render();
});

function messageRow(c) {
  const unread = c.unread && c.status !== "received";
  const open = page === "Conversation" && Messages.current?.id === c.id;
  return `<li><button type="button" class="cm-row cm-convo${unread ? " unread" : ""}${open ? " current" : ""}" data-open="${esc(c.id)}"${open ? ' aria-current="true"' : ""}>
    ${messageAvatar(c.player, c.online)}
    <span class="cm-convo-text"><span class="cm-convo-top"><b>${esc(c.player.displayName)}</b><time datetime="${esc(c.last.at)}">${esc(messageAgo(c.last.at))}</time></span><small>${esc(messagePreview(c.last))}</small></span>
    ${c.status === "sent" ? '<small class="cm-chip">En attente</small>' : unread ? `<i class="cm-dot" aria-label="${c.unread} non lu${c.unread > 1 ? "s" : ""}"></i>` : ""}
  </button></li>`;
}

// Rangée « En ligne » : abonnés réciproques et joueurs d'une conversation
// acceptée, venus il y a moins de 3 minutes.
function messageOnline(list) {
  if (!list?.length) return "";
  return `<h2 class="cm-online-title">En ligne</h2>
    <ul class="cm-online-row" aria-label="En ligne">${list
      .map(
        (p) =>
          `<li><button type="button" data-online="${esc(p.id)}">${messageAvatar(p, true)}<span>${esc(p.displayName)}</span></button></li>`,
      )
      .join("")}</ul>`;
}

// Demande reçue : le premier message, Accepter ou Supprimer (maquette).
function messageRequest(c) {
  const open = page === "Conversation" && Messages.current?.id === c.id;
  return `<li class="cm-tile cm-request${open ? " current" : ""}">
    <button type="button" class="cm-request-who" data-open="${esc(c.id)}">
      ${messageAvatar(c.player)}
      <span><b>${esc(c.player.displayName)}</b>${c.player.handle ? ` <small>@${esc(c.player.handle)}</small>` : ""}<span class="cm-request-text">${esc(messagePreview(c.last))}</span></span>
    </button>
    <div class="cm-request-actions"><button type="button" class="cm-button white" data-accept="${esc(c.id)}">Accepter</button><button type="button" class="cm-button" data-decline="${esc(c.id)}">Supprimer</button></div>
  </li>`;
}

function messagesView() {
  if (page === "Conversation" && !messagesDuo()) return;
  Push.inviteSoon();
  const main = messagesZone();
  const d = Messages.data;
  const requests = Messages.tab === "demandes";
  const duo = messagesDuo();
  // Ordinateur, sans conversation ouverte : une phrase au milieu.
  if (duo && page === "Messages") {
    const centre = messagesZone(true);
    if (!centre.firstElementChild || centre.querySelector(".msg-duo-vide"))
      centre.innerHTML = `<p class="cm-tile cm-empty msg-duo-vide">${requests ? "Choisis une demande." : "Choisis une conversation."}</p>`;
  }
  if (requests) commuSubPage("Demandes", messagesBackToList);
  if (!d) {
    main.innerHTML = `<section class="cm-page">
      ${Messages.failed ? '<p class="empty">La messagerie est momentanément indisponible.</p><button class="cm-button red" id="messages-retry" type="button">Réessayer</button>' : '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>'}
    </section>`;
    if (requests) commuBackButton(main);
    if ($("#messages-retry"))
      $("#messages-retry").onclick = () => {
        Messages.failed = false;
        messagesView();
      };
    if (!Messages.loading && !Messages.failed)
      Messages.load().then(messagesRefresh);
    return;
  }
  const received = d.conversations.filter((c) => c.status === "received");
  if (requests) {
    main.innerHTML = `<section class="cm-page" aria-label="Demandes de message">
      ${duo ? `<div class="msg-duo-tete"><button type="button" class="cm-round" id="messages-list-back" aria-label="Retour aux messages">${COMMU_ICONS.back}</button><h1 class="msg-duo-titre">Demandes</h1></div>` : ""}
      ${received.length ? `<ul class="cm-list">${received.map(messageRequest).join("")}</ul>` : '<p class="cm-empty">Aucune demande.</p>'}
    </section>`;
    commuBackButton(main);
    if ($("#messages-list-back"))
      $("#messages-list-back").onclick = messagesBackToList;
  } else {
    const q = norm(Messages.search);
    const list = d.conversations
      .filter((c) => c.status !== "received")
      .filter((c) => Messages.filter !== "unread" || c.unread)
      .filter((c) => Messages.filter !== "trades" || c.hasCard)
      .filter(
        (c) =>
          !q ||
          norm(c.player.displayName).includes(q) ||
          norm(c.player.handle || "").includes(q),
      );
    main.innerHTML = `<section class="cm-page" aria-label="Messages">
      ${duo ? '<h1 class="msg-duo-titre">Messages</h1>' : ""}
      ${
        d.handle
          ? `<div class="cm-search-row"><label class="cm-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" id="messages-search" value="${esc(Messages.search)}" placeholder="Chercher une conversation" aria-label="Chercher une conversation" autocomplete="off"></label><button type="button" class="cm-round cm-write-inline" id="messages-new" aria-label="Nouveau message">${COMMU_ICONS.pen}</button></div>
      ${messageOnline(d.online)}
      <div class="cm-chips" role="group" aria-label="Conversations">${[
        ["all", "Tous"],
        ["unread", "Non lus"],
        ["trades", "Échanges"],
      ]
        .map(
          ([key, label]) =>
            `<button type="button" data-messages-filter="${key}" aria-pressed="${Messages.filter === key}">${label}</button>`,
        )
        .join("")}</div>
      ${
        received.length && !q && Messages.filter === "all"
          ? `<button type="button" class="cm-row cm-requests-row" id="messages-requests"><span class="cm-round" aria-hidden="true">${COMMU_ICONS.mail}</span><span><b>Demandes de message</b><small>Des joueurs que tu ne suis pas</small></span><i class="cm-count">${received.length}</i></button>`
          : ""
      }`
          : `<div class="cm-tile cm-need-handle"><b>Choisis d’abord ton pseudo.</b><button type="button" class="cm-button red" id="messages-handle">Choisir mon pseudo</button></div>`
      }
      ${
        list.length
          ? `<ul class="cm-list">${list.map(messageRow).join("")}</ul>`
          : `<p class="cm-tile cm-empty">${q || Messages.filter !== "all" ? "Aucune conversation ici." : "Aucune discussion commencée."}</p>`
      }
    </section>`;
  }
  main
    .querySelectorAll("[data-open]")
    .forEach((b) => (b.onclick = () => openConversation(b.dataset.open)));
  // Un rond « En ligne » : sa conversation, ou une nouvelle.
  main.querySelectorAll("[data-online]").forEach(
    (b) =>
      (b.onclick = async () => {
        const known = d.conversations.find(
          (c) => c.player.id === b.dataset.online && c.status !== "received",
        );
        if (known) return openConversation(known.id);
        b.disabled = true;
        try {
          await writeTo({ id: b.dataset.online });
        } catch (e) {
          toast(e.message, "warning");
          b.disabled = false;
        }
      }),
  );
  main.querySelectorAll("[data-messages-filter]").forEach(
    (b) =>
      (b.onclick = () => {
        Messages.filter = b.dataset.messagesFilter;
        messagesView();
      }),
  );
  const search = $("#messages-search");
  if (search)
    search.oninput = () => {
      Messages.search = search.value;
      const at = search.selectionStart;
      messagesView();
      const again = $("#messages-search");
      again.focus();
      again.setSelectionRange(at, at);
    };
  if ($("#messages-requests"))
    $("#messages-requests").onclick = () => {
      if (page === "Conversation") return openMessages("demandes");
      Messages.tab = "demandes";
      messagesView();
      window.scrollTo(0, 0);
    };
  if ($("#messages-new")) $("#messages-new").onclick = () => newMessage();
  if ($("#messages-handle"))
    $("#messages-handle").onclick = () => openProfileEditor("handle");
  main.querySelectorAll("[data-accept]").forEach((b) =>
    postAction(
      b,
      () => Messages.act("accept", { id: b.dataset.accept }),
      async () => {
        Messages.loadedAt = 0;
        await Messages.load();
        Messages.refreshCounts();
        toast("Demande acceptée.");
        // Ordinateur : la demande ouverte à côté devient une conversation.
        if (
          page === "Conversation" &&
          Messages.current?.id === b.dataset.accept
        ) {
          Messages.tab = "messages";
          return openConversation(b.dataset.accept);
        }
        if (page === "Messages" || messagesDuo()) messagesView();
      },
    ),
  );
  main.querySelectorAll("[data-decline]").forEach(
    (b) =>
      (b.onclick = () =>
        commuConfirm("Supprimer la demande ?", "Supprimer", async () => {
          const done = await Messages.act("remove", { id: b.dataset.decline });
          if (!done) return false;
          await Messages.load();
          Messages.refreshCounts();
          toast("Demande supprimée.");
          if (
            page === "Conversation" &&
            Messages.current?.id === b.dataset.decline
          )
            return go("Messages");
          if (page === "Messages" || messagesDuo()) messagesView();
        })),
  );
  CreateMenu.sync();
  if (Date.now() - Messages.loadedAt > 15000 && !Messages.loading)
    Messages.load().then(messagesRefresh);
}

// « Nouveau message » : un @pseudo exact, ou une personne qui te suit.
function newMessage() {
  const friends = Friends.data?.friends || [];
  const root = commuSheet("Nouveau message", [], {
    cancel: "Annuler",
    html: `<form class="cm-add" id="messages-to" novalidate>
      <label class="cm-search"><span aria-hidden="true">@</span><input id="messages-to-handle" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="Pseudo exact" aria-label="Pseudo exact" enterkeyhint="go"></label>
      <button class="cm-button red" type="submit" id="messages-to-go">Écrire</button>
      <p class="auth-error" id="messages-to-error" role="alert"></p>
    </form>
    ${
      friends.length
        ? `<ul class="cm-list">${friends
            .map((p) =>
              friendRow(
                p,
                `<button type="button" class="cm-button white small" data-write="${esc(p.id)}">Écrire</button>`,
              ),
            )
            .join("")}</ul>`
        : ""
    }`,
  });
  root.querySelectorAll("[data-profile]").forEach((b) => (b.disabled = true));
  const fail = (e, button) => {
    $("#messages-to-error").textContent = e.message;
    if (button) button.disabled = false;
  };
  $("#messages-to").onsubmit = async (event) => {
    event.preventDefault();
    const input = $("#messages-to-handle"),
      button = $("#messages-to-go");
    if (!input.value.trim()) {
      fail(Error("Écris le pseudo du joueur."));
      return input.focus();
    }
    $("#messages-to-error").textContent = "";
    button.disabled = true;
    try {
      await writeTo({ handle: input.value });
    } catch (e) {
      fail(e, button);
    }
  };
  root.querySelectorAll("[data-write]").forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          await writeTo({ id: b.dataset.write });
        } catch (e) {
          fail(e, b);
        }
      }),
  );
  if (!Friends.data)
    Friends.load().then(() => {
      if ($("#messages-to") && Friends.data?.friends.length) newMessage();
    });
  else $("#messages-to-handle").focus();
}

function messageCard(cardId) {
  const card = byCard.get(cardId);
  if (!card)
    return `<span class="chat-card unknown"><span aria-hidden="true">🃏</span> Carte inconnue</span>`;
  const src = avatarSource(card);
  return `<button type="button" class="chat-card" data-card="${esc(card.id)}" aria-label="Voir la carte ${esc(card.name)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}<span><b>${esc(card.name)}</b><small>${japaneseFlag(card)}${esc(card.setName || "")}</small></span></button>`;
}

// Publication envoyée dans la conversation : auteur, photo (ou carte) et
// début du texte ; un appui l'ouvre dans le Fil. `preview` est null si elle
// n'est plus visible pour ce joueur (retirée, profil privé, blocage).
function messagePost(id, preview) {
  if (!preview)
    return `<span class="chat-post gone"><span aria-hidden="true">📮</span> Publication plus disponible</span>`;
  const name = preview.author.displayName;
  const card = byCard.get(preview.highlightCardId || preview.cards?.[0]);
  const src = preview.photoCount
    ? `${POSTS_API}/${encodeURIComponent(id)}/photo/1`
    : card
      ? avatarSource(card)
      : "";
  return `<button type="button" class="chat-post${src ? "" : " text-only"}" data-chat-post="${esc(id)}" aria-label="Voir la publication de ${esc(name)}">
    <span class="chat-post-head">${messageAvatar(preview.author)}<b>${esc(name)}</b></span>
    ${src ? `<span class="chat-post-media${preview.photoCount ? " photo" : ""}"><img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove"></span>` : ""}
    ${preview.body ? `<span class="chat-post-text">${esc(preview.body)}</span>` : ""}
  </button>`;
}

// Bulles (maquette) : les siennes blanches à droite, celles de l'autre en
// verre à gauche ; la date en pastille ; un appui montre l'heure, un appui
// long ouvre les réactions ; « Vu » sous son dernier message lu.
const MESSAGE_REACTIONS = ["❤️", "😂", "😮", "😢", "🔥", "👍"];
const MESSAGE_EMOJIS = ["😀", "😂", "😍", "🔥", "👍", "🙏", "😮", "⚡"];

function messageReactions(list = []) {
  if (!list.length) return "";
  const emojis = [...new Set(list.map((r) => r.emoji))].join("");
  const label = list.map((r) => (r.mine ? "Toi : " : "") + r.emoji).join(", ");
  return `<span class="chat-react" aria-label="Réactions : ${esc(label)}">${emojis}${list.length > 1 && emojis.length < 3 ? "<small>2</small>" : ""}</span>`;
}

function messageBubbles(list, cur = Messages.current) {
  let day = "";
  const reactions = cur?.reactions || {};
  const last = list[list.length - 1];
  const seen =
    last?.mine &&
    cur?.seenAt &&
    new Date(cur.seenAt).getTime() >= new Date(last.at).getTime();
  return (
    list
      .map((m) => {
        const thisDay = new Date(m.at).toDateString();
        const separator =
          thisDay !== day
            ? `<li class="chat-day" aria-hidden="true"><span>${esc(messageDay(m.at))}</span></li>`
            : "";
        day = thisDay;
        const react = reactions[m.id] || [];
        // Proposition d'échange : sa carte à la place du texte (core/echanges.js).
        const trade = cur?.trades?.get(m.id);
        return `${separator}<li class="chat-bubble ${m.mine ? "mine" : "theirs"}${react.length ? " has-react" : ""}${trade ? " is-trade" : ""}" data-message="${esc(m.id)}">
        <div class="chat-body${m.postId ? " has-post" : ""}">
          ${m.postId ? messagePost(m.postId, cur?.posts?.[m.postId]) : ""}
          ${trade ? tradeBubble(trade) : m.text ? `<p>${esc(m.text)}</p>` : ""}
          ${m.cardId && !trade ? messageCard(m.cardId) : ""}
          ${messageReactions(react)}
        </div>
        <time class="chat-time" datetime="${esc(m.at)}">${esc(messageTime(m.at))}</time>
      </li>`;
      })
      .join("") + (seen ? '<li class="chat-seen-mark">Vu</li>' : "")
  );
}

// Choix d'une réaction au-dessus de la bulle (appui long).
function openReactionPicker(li) {
  closeReactionPicker();
  const cur = Messages.current;
  const canReact = !!cur?.conversation?.canSend;
  const theirs = li.classList.contains("theirs");
  if (!canReact && !theirs) return;
  const id = li.dataset.message;
  const mine = (cur.reactions?.[id] || []).find((r) => r.mine)?.emoji;
  const picker = document.createElement("div");
  picker.className = "chat-picker";
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", "Réagir");
  picker.innerHTML =
    (canReact
      ? MESSAGE_REACTIONS.map(
          (e) =>
            `<button type="button" data-react="${e}" aria-pressed="${e === mine}" aria-label="Réagir ${e}">${e}</button>`,
        ).join("")
      : "") +
    (theirs
      ? `<button type="button" class="chat-picker-report" data-report="${esc(id)}" aria-label="Signaler ce message" title="Signaler">⚑</button>`
      : "");
  li.prepend(picker);
  li.classList.add("picking");
  navigator.vibrate?.(8);
  picker.querySelectorAll("[data-react]").forEach(
    (b) =>
      (b.onclick = (event) => {
        event.stopPropagation();
        reactToMessage(id, b.dataset.react === mine ? null : b.dataset.react);
      }),
  );
  const report = picker.querySelector("[data-report]");
  if (report)
    report.onclick = (event) => {
      event.stopPropagation();
      closeReactionPicker();
      reportMessage(id);
    };
  setTimeout(
    () => document.addEventListener("pointerdown", outsidePicker, true),
    0,
  );
}
function outsidePicker(event) {
  if (event.target.closest(".chat-picker")) return;
  closeReactionPicker();
}
function closeReactionPicker() {
  document.removeEventListener("pointerdown", outsidePicker, true);
  for (const p of document.querySelectorAll(".chat-picker")) {
    p.parentElement?.classList.remove("picking");
    p.remove();
  }
}

async function reactToMessage(id, emoji) {
  const cur = Messages.current;
  closeReactionPicker();
  const before = cur.reactions?.[id] || [];
  const others = before.filter((r) => !r.mine);
  cur.reactions = {
    ...cur.reactions,
    [id]: emoji ? [...others, { emoji, mine: true }] : others,
  };
  drawConversation();
  try {
    await Messages.act("react", { id, emoji });
  } catch (e) {
    cur.reactions = { ...cur.reactions, [id]: before };
    drawConversation();
    toast(e.message, "warning");
  }
}

function chatComposer(cur) {
  const attached = Messages.attach ? byCard.get(Messages.attach) : null;
  return `<form class="chat-composer" id="chat-form" novalidate>
    ${attached ? `<div class="chat-attach">${messageCard(attached.id)}<button type="button" class="chat-attach-remove" id="chat-attach-remove" aria-label="Retirer la carte">✕</button></div>` : ""}
    <div class="chat-emojis" id="chat-emojis" hidden>${MESSAGE_EMOJIS.map((e) => `<button type="button" data-emoji="${e}" aria-label="${e}">${e}</button>`).join("")}</div>
    <div class="chat-input-row">
      <button type="button" class="chat-tool chat-plus" id="chat-card" aria-label="Joindre une carte ou proposer un échange" title="Joindre une carte ou proposer un échange"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
      <textarea id="chat-text" rows="1" maxlength="${MESSAGE_MAX}" placeholder="Écris un message…" aria-label="Ton message" enterkeyhint="send">${esc(Messages.drafts.get(cur.id || cur.player?.id) || "")}</textarea>
      <button type="button" class="chat-tool chat-emoji" id="chat-emoji" aria-label="Emojis" aria-expanded="false"><span aria-hidden="true">😊</span></button>
      <button type="submit" class="chat-send" id="chat-send" aria-label="Envoyer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
    </div>
    <p class="auth-error" id="chat-error" role="alert"></p>
  </form>`;
}

async function loadConversation() {
  const cur = Messages.current;
  if (!cur?.id) return;
  try {
    const result = await Messages.get("/c/" + encodeURIComponent(cur.id));
    if (Messages.current !== cur) return;
    cur.conversation = result.conversation;
    cur.player = result.conversation.player;
    cur.messages = result.messages;
    cur.more = result.more;
    cur.reactions = result.reactions || {};
    cur.posts = result.posts || {};
    cur.seenAt = result.seenAt || null;
    cur.failed = false;
    await loadConversationTrades(cur); // core/echanges.js
    markConversationRead(cur);
  } catch (e) {
    cur.failed = e.message;
  }
}

function markConversationRead(cur) {
  Push.seen(cur.id);
  const c = cur.conversation;
  // Une demande n'est pas marquée lue tant qu'elle n'est pas acceptée.
  if (!c || !c.unread || c.status === "received") return;
  c.unread = 0;
  Messages.act("read", { id: cur.id })
    .then(() => Messages.refreshCounts())
    .catch(() => {});
  const listed = Messages.data?.conversations.find((x) => x.id === cur.id);
  if (listed) listed.unread = 0;
}

// Bas de la conversation (téléphone) : c'est la page qui défile, sous la zone
// de saisie. Tant que le joueur est en bas, il y reste : « Vu », réaction,
// nouveau message, image chargée, clavier ouvert ou fermé. S'il est remonté
// lire plus haut, rien ne bouge.
const ChatEnd = {
  follow: true,
  settling: 0, // pendant que le clavier bouge, un défilement n'est pas un choix
  frame: 0,
  observer: null,
  active: () => page === "Conversation" && !messagesDuo(),
  isAtEnd() {
    const root = document.documentElement;
    return root.scrollHeight - window.innerHeight - window.scrollY < 60;
  },
  settle() {
    this.settling = performance.now() + 700;
  },
  stay() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      if (this.follow && this.active())
        window.scrollTo({ top: document.documentElement.scrollHeight });
    });
  },
  // La page garde en bas la hauteur exacte de la zone de saisie (plusieurs
  // lignes, émojis, carte jointe) : --chat-saisie, lue par commu.css.
  watch(section) {
    const composer = section.querySelector(".chat-composer");
    const measure = () => {
      if (composer)
        section.style.setProperty(
          "--chat-saisie",
          Math.ceil(composer.offsetHeight) + "px",
        );
    };
    measure();
    this.observer?.disconnect();
    if (!window.ResizeObserver) return;
    this.observer = new ResizeObserver(() => {
      measure();
      this.stay();
    });
    if (composer) this.observer.observe(composer);
    this.observer.observe(section.querySelector(".chat-messages"));
  },
};
window.addEventListener(
  "scroll",
  () => {
    if (ChatEnd.active() && performance.now() > ChatEnd.settling)
      ChatEnd.follow = ChatEnd.isAtEnd();
  },
  { passive: true },
);
// Le doigt ou la molette : c'est bien le joueur qui défile.
for (const type of ["touchmove", "wheel"])
  window.addEventListener(type, () => (ChatEnd.settling = 0), {
    passive: true,
  });
for (const type of ["focusin", "focusout"])
  document.addEventListener(type, (event) => {
    if (event.target.id === "chat-text") ChatEnd.settle();
  });

// Clavier du téléphone : la zone de saisie reste juste au-dessus
// (--chat-kb, la hauteur cachée par le clavier).
if (window.visualViewport) {
  let covered = 0;
  const keyboard = () => {
    const v = window.visualViewport;
    const hidden = Math.round(
      Math.max(0, window.innerHeight - v.height - v.offsetTop),
    );
    if (hidden === covered) return;
    covered = hidden;
    document.documentElement.style.setProperty("--chat-kb", hidden + "px");
    if (!ChatEnd.active()) return;
    ChatEnd.settle();
    ChatEnd.stay();
  };
  window.visualViewport.addEventListener("resize", keyboard);
  window.visualViewport.addEventListener("scroll", keyboard);
}

// Nouveaux messages pendant que la conversation est ouverte (toutes les
// 8 secondes, seulement si l'appli est à l'écran).
function watchConversation() {
  clearInterval(Messages.timer);
  Messages.timer = setInterval(async () => {
    const cur = Messages.current;
    if (page !== "Conversation" || !cur?.id) {
      clearInterval(Messages.timer);
      return;
    }
    if (document.visibilityState !== "visible" || !navigator.onLine) return;
    const last = cur.messages[cur.messages.length - 1];
    try {
      const result = await Messages.get(
        "/c/" +
          encodeURIComponent(cur.id) +
          (last ? "?after=" + encodeURIComponent(last.at) : ""),
      );
      if (Messages.current !== cur || page !== "Conversation") return;
      const known = new Set(cur.messages.map((m) => m.id));
      const fresh = result.messages.filter((m) => !known.has(m.id));
      const changed =
        result.conversation.status !== cur.conversation?.status ||
        result.conversation.canSend !== cur.conversation?.canSend;
      // Réactions et « Vu » : redessinés sans faire défiler.
      const details =
        JSON.stringify(result.reactions || {}) !==
          JSON.stringify(cur.reactions || {}) ||
        (result.seenAt || null) !== (cur.seenAt || null);
      cur.conversation = result.conversation;
      cur.reactions = result.reactions || {};
      cur.posts = { ...cur.posts, ...result.posts };
      cur.seenAt = result.seenAt || null;
      if (!fresh.length && !changed && !details) return;
      if (!fresh.length && !changed && document.querySelector(".chat-picker"))
        return;
      cur.messages.push(...fresh);
      if (fresh.length) await loadConversationTrades(cur);
      markConversationRead(cur);
      drawConversation(fresh.length > 0 || changed);
    } catch {
      /* Nouvel essai au prochain tour. */
    }
  }, 8000);
}

function conversationView() {
  const cur = Messages.current;
  if (!cur) return go("Messages");
  // Ordinateur : la liste à gauche, avec la conversation ouverte en blanc.
  if (messagesDuo()) messagesView();
  if (cur.id && !cur.conversation && !cur.failed) {
    messagesZone(true).innerHTML =
      '<section class="chat-page"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></section>';
    loadConversation().then(() => {
      if (page === "Conversation" && Messages.current === cur) {
        drawConversation(true);
        watchConversation();
        // Le point « non lu » de la liste disparaît.
        if (messagesDuo()) messagesView();
      }
    });
    return;
  }
  drawConversation(true);
  if (cur.id) watchConversation();
}

function drawConversation(scroll = false) {
  const main = messagesZone(true);
  const cur = Messages.current;
  if (!cur) return;
  const textarea = $("#chat-text");
  if (textarea) Messages.drafts.set(cur.id || cur.player?.id, textarea.value);
  const typing = document.activeElement === textarea;
  if (cur.failed) {
    main.innerHTML = `<section class="chat-page">
      <div class="chat-bar"><button type="button" class="chat-back" id="back" aria-label="Retour aux messages">${COMMU_ICONS.back}</button><span class="chat-who"><b>Conversation</b></span></div>
      <p class="cm-empty">${esc(cur.failed)}</p>
    </section>`;
    $("#back").onclick = () => openMessages();
    return;
  }
  const p = cur.player || {};
  const c = cur.conversation;
  const status = c
    ? c.status
    : cur.access === "request"
      ? "draft-request"
      : "draft";
  const canSend = c ? c.canSend : true;
  // Sur ordinateur, les messages défilent dans leur tuile : la place est
  // gardée quand la conversation est redessinée (comptée depuis le bas, pour
  // que « Messages plus anciens » ne fasse pas sauter la lecture).
  const before = main.querySelector(".chat-messages");
  const fromBottom = before ? before.scrollHeight - before.scrollTop : 0;
  let banner = "";
  if (status === "received")
    banner = `<div class="chat-request" role="region" aria-label="Demande de message">
      <p><b>${esc(p.displayName)}</b> veut t’écrire.</p>
      <div class="chat-request-actions"><button type="button" class="cm-button white" id="chat-accept">Accepter</button><button type="button" class="cm-button" id="chat-decline">Refuser</button><button type="button" class="cm-button danger" id="chat-block">Bloquer</button></div>
    </div>`;
  else if (status === "sent")
    banner = `<p class="chat-info">Demande envoyée</p>`;
  else if (status === "draft-request")
    banner = `<p class="chat-info">Ton premier message sera une demande.</p>`;
  const footer =
    status === "received"
      ? ""
      : canSend
        ? chatComposer(cur)
        : status === "sent"
          ? ""
          : `<p class="chat-info">Tu ne peux plus écrire dans cette conversation.</p>`;
  main.innerHTML = `<section class="chat-page" aria-label="Conversation avec ${esc(p.displayName || "")}">
    <div class="chat-bar">
      <button type="button" class="chat-back" id="back" aria-label="Retour aux messages">${COMMU_ICONS.back}</button>
      <button type="button" class="chat-person" id="chat-person"${p.handle ? "" : " disabled"}>${messageAvatar(p)}
      <span class="chat-who"><b>${esc(p.displayName || "")}</b>${
        c && messageSeen(c)
          ? `<small class="chat-seen${c.online ? " online" : ""}"><i aria-hidden="true"></i>${esc(messageSeen(c))}</small>`
          : `<small>${p.handle ? "@" + esc(p.handle) : ""}</small>`
      }</span></button>
      ${cur.id ? `<button type="button" class="chat-more" id="chat-more" aria-label="Options de la conversation">${COMMU_ICONS.more}</button>` : ""}
    </div>
    ${cur.more ? '<button type="button" class="cm-button small chat-older" id="chat-older">Messages plus anciens</button>' : ""}
    <ol class="chat-messages" aria-live="polite">${messageBubbles(cur.messages)}</ol>
    ${cur.messages.length ? "" : `<p class="cm-empty chat-empty">Dis bonjour à ${esc(p.displayName || "ce joueur")} 👋</p>`}
    ${banner}
    ${footer}
  </section>`;
  bindConversation(cur);
  const list = main.querySelector(".chat-messages");
  list.scrollTop = scroll ? list.scrollHeight : list.scrollHeight - fromBottom;
  if (scroll) ChatEnd.follow = true;
  ChatEnd.watch(main.querySelector(".chat-page"));
  ChatEnd.stay();
  if (typing) $("#chat-text")?.focus({ preventScroll: true });
}

function bindConversation(cur) {
  const main = messagesZone(true);
  $("#back").onclick = () => openMessages();
  if ($("#chat-person") && cur.player?.handle)
    $("#chat-person").onclick = () => openPlayer(cur.player.handle);
  main
    .querySelectorAll("[data-card]")
    .forEach((b) => (b.onclick = () => cardDetail(b.dataset.card)));
  main
    .querySelectorAll("[data-chat-post]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          openCommunity("fil", "all", { id: b.dataset.chatPost })),
    );
  // Un appui : l'heure. Un appui long (ou clic droit) : les réactions.
  main.querySelectorAll(".chat-bubble").forEach((li) => {
    let timer = 0,
      x = 0,
      y = 0,
      long = false;
    const body = li.querySelector(".chat-body");
    body.addEventListener("pointerdown", (event) => {
      long = false;
      x = event.clientX;
      y = event.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        long = true;
        openReactionPicker(li);
      }, 450);
    });
    body.addEventListener("pointermove", (event) => {
      if (Math.abs(event.clientX - x) + Math.abs(event.clientY - y) > 10)
        clearTimeout(timer);
    });
    for (const type of ["pointerup", "pointerleave", "pointercancel"])
      body.addEventListener(type, () => clearTimeout(timer));
    body.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      clearTimeout(timer);
      if (!long) openReactionPicker(li);
    });
    body.addEventListener("click", (event) => {
      if (long || event.target.closest("button")) return;
      li.classList.toggle("show-time");
    });
  });
  bindTradeBubbles(main, cur);
  if ($("#chat-more")) $("#chat-more").onclick = () => conversationOptions();
  if ($("#chat-older"))
    $("#chat-older").onclick = async (event) => {
      event.currentTarget.disabled = true;
      try {
        const first = cur.messages[0];
        const result = await Messages.get(
          "/c/" +
            encodeURIComponent(cur.id) +
            "?before=" +
            encodeURIComponent(first.at),
        );
        cur.messages.unshift(...result.messages);
        cur.posts = { ...cur.posts, ...result.posts };
        cur.more = result.more;
      } catch (e) {
        toast(e.message, "warning");
      }
      drawConversation();
    };
  if ($("#chat-accept"))
    $("#chat-accept").onclick = async (event) => {
      event.currentTarget.disabled = true;
      try {
        if (!(await Messages.act("accept", { id: cur.id })))
          return (event.currentTarget.disabled = false);
        cur.conversation = null;
        Messages.loadedAt = 0;
        await loadConversation();
        drawConversation(true);
        Messages.refreshCounts();
        if (messagesDuo()) {
          Messages.tab = "messages";
          Messages.load().then(messagesRefresh);
        }
        toast("Demande acceptée : vous pouvez discuter !");
      } catch (e) {
        toast(e.message, "warning");
      }
    };
  if ($("#chat-decline"))
    $("#chat-decline").onclick = () =>
      confirmConversation(
        "Refuser la demande ?",
        "",
        "Refuser",
        "remove",
        "Demande refusée.",
      );
  if ($("#chat-block")) $("#chat-block").onclick = () => blockConversation();
  const form = $("#chat-form");
  if (!form) return;
  const text = $("#chat-text");
  const grow = () => {
    text.style.height = "auto";
    text.style.height = Math.min(text.scrollHeight, 160) + "px";
  };
  grow();
  text.oninput = () => {
    Messages.drafts.set(cur.id || cur.player?.id, text.value);
    grow();
  };
  // Entrée envoie sur ordinateur ; Maj + Entrée passe à la ligne.
  text.onkeydown = (event) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      window.matchMedia("(hover: hover)").matches
    ) {
      event.preventDefault();
      form.requestSubmit();
    }
  };
  $("#chat-card").onclick = () => chatPlusMenu(cur);
  const emojis = $("#chat-emojis");
  $("#chat-emoji").onclick = () => {
    emojis.hidden = !emojis.hidden;
    $("#chat-emoji").setAttribute("aria-expanded", String(!emojis.hidden));
  };
  emojis.querySelectorAll("[data-emoji]").forEach(
    (b) =>
      (b.onclick = () => {
        const at = text.selectionStart ?? text.value.length;
        text.value =
          text.value.slice(0, at) + b.dataset.emoji + text.value.slice(at);
        const next = at + b.dataset.emoji.length;
        text.focus({ preventScroll: true });
        text.setSelectionRange(next, next);
        Messages.drafts.set(cur.id || cur.player?.id, text.value);
        grow();
      }),
  );
  if ($("#chat-attach-remove"))
    $("#chat-attach-remove").onclick = () => {
      Messages.attach = null;
      drawConversation();
    };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const value = text.value.trim();
    if (!value && !Messages.attach) return text.focus();
    const send = $("#chat-send");
    send.disabled = true;
    $("#chat-error").textContent = "";
    try {
      const body = { text: value, cardId: Messages.attach };
      const result = cur.id
        ? await Messages.act("send", { id: cur.id, ...body })
        : await Messages.act("start", { id: cur.player.id, ...body });
      if (!result) return (send.disabled = false);
      Messages.drafts.delete(cur.id || cur.player?.id);
      Messages.attach = null;
      text.value = "";
      Messages.loadedAt = 0;
      navigator.vibrate?.(10);
      if (!cur.id) {
        cur.id = result.conversationId;
        await loadConversation();
        watchConversation();
      } else {
        cur.messages.push(result.message);
        const fresh = await Messages.get(
          "/c/" +
            encodeURIComponent(cur.id) +
            "?after=" +
            encodeURIComponent(result.message.at),
        ).catch(() => null);
        if (fresh) {
          cur.conversation = fresh.conversation;
          cur.reactions = fresh.reactions || {};
          cur.posts = { ...cur.posts, ...fresh.posts };
          cur.seenAt = fresh.seenAt || null;
          const known = new Set(cur.messages.map((m) => m.id));
          cur.messages.push(...fresh.messages.filter((m) => !known.has(m.id)));
        }
      }
      drawConversation(true);
      $("#chat-text")?.focus({ preventScroll: true });
    } catch (e) {
      $("#chat-error").textContent = e.message;
      send.disabled = false;
    }
  };
}

// Joindre une carte : la recherche commune de l'Espace Commu
// (core/card-finder.js), ses cartes d'abord, ou tout le catalogue en cherchant.
function pickMessageCard() {
  openCardFinderWindow({
    title: "Joindre une carte",
    suggest: cardFinderOwned,
    onPick: (id) => {
      Messages.attach = id;
      closeModal();
      drawConversation(true);
      $("#chat-text")?.focus({ preventScroll: true });
    },
  });
}

// Confirmation dans un volet (supprimer, refuser, bloquer).
function confirmConversation(title, _text, label, action, done) {
  const cur = Messages.current;
  commuConfirm(title, label, async () => {
    if (!(await Messages.act(action, { id: cur.id }))) return false;
    Messages.current = null;
    Messages.loadedAt = 0;
    Messages.data = null;
    Messages.refreshCounts();
    if (action === "block") Friends.load();
    closeModal();
    openMessages();
    toast(done);
  });
}

function blockConversation() {
  const p = Messages.current.player;
  confirmConversation(
    `Bloquer ${p.displayName} ?`,
    "",
    "Bloquer",
    "block",
    "Joueur bloqué.",
  );
}

// ⋯ de la conversation : un volet (maquette).
function conversationOptions() {
  const cur = Messages.current;
  const p = cur.player;
  const theirs = cur.messages.filter((m) => !m.mine);
  commuSheet(p.displayName, [
    ...(p.handle
      ? [
          {
            label: "Voir le profil",
            run: () => openPlayer(p.handle),
          },
        ]
      : []),
    ...(theirs.length
      ? [
          {
            label: "Signaler",
            keep: true,
            run: () => reportMessage(theirs[theirs.length - 1].id, true),
          },
        ]
      : []),
    {
      label: "Supprimer la conversation",
      danger: true,
      keep: true,
      run: () =>
        confirmConversation(
          "Supprimer la conversation ?",
          "",
          "Supprimer",
          "remove",
          "Conversation supprimée.",
        ),
    },
    {
      label: `Bloquer ${p.displayName}`,
      danger: true,
      keep: true,
      run: () => blockConversation(),
    },
  ]);
}

// Signaler un message reçu (motif, et bloquer en même temps si on veut).
// `pick` : laisser choisir parmi ses derniers messages.
function reportMessage(messageId, pick = false) {
  const cur = Messages.current;
  const theirs = cur.messages
    .filter((m) => !m.mine)
    .slice(-5)
    .reverse();
  const shown = (m) =>
    m.text ||
    (m.cardId
      ? "🃏 " + (byCard.get(m.cardId)?.name || "Une carte")
      : m.postId
        ? "📮 Publication"
        : "");
  commuSheet("Signaler", [], {
    html: `<form class="cm-form" id="chat-report-form" novalidate>
    ${
      pick && theirs.length > 1
        ? `<label class="cm-field"><span>Message</span><select id="chat-report-message">${theirs
            .map(
              (m) =>
                `<option value="${esc(m.id)}"${m.id === messageId ? " selected" : ""}>${esc(shown(m).slice(0, 80))}</option>`,
            )
            .join("")}</select></label>`
        : `<blockquote class="cm-quote">${esc(shown(cur.messages.find((m) => m.id === messageId) || {}))}</blockquote>`
    }
    <div class="cm-choices" role="radiogroup" aria-label="Motif">
      ${MESSAGE_REASONS.map(
        ([key, label]) =>
          `<label class="cm-choice"><input type="radio" name="reason" value="${key}"><span>${label}</span></label>`,
      ).join("")}
    </div>
    <label class="cm-switch"><input type="checkbox" id="chat-report-block" checked><span>Bloquer aussi ${esc(cur.player.displayName)}</span></label>
    <p class="auth-error" id="chat-report-error" role="alert"></p>
    <button type="submit" class="cm-button red wide" id="chat-report-send">Signaler</button>
  </form>`,
  });
  $("#chat-report-form").onsubmit = async (event) => {
    event.preventDefault();
    const reason = $("#chat-report-form").reason.value;
    if (!reason)
      return ($("#chat-report-error").textContent = "Choisis un motif.");
    const button = $("#chat-report-send");
    button.disabled = true;
    try {
      const block = $("#chat-report-block").checked;
      const result = await Messages.act("report", {
        messageId: $("#chat-report-message")?.value || messageId,
        reason,
        block,
      });
      if (!result) return (button.disabled = false);
      closeModal();
      toast(
        result.status === "already"
          ? "Tu avais déjà signalé ce message."
          : "Merci, le message est signalé." +
              (block ? " Ce joueur est bloqué." : ""),
      );
      if (block) {
        Messages.current = null;
        Messages.data = null;
        Messages.loadedAt = 0;
        Friends.load();
        openMessages();
      }
    } catch (e) {
      $("#chat-report-error").textContent = e.message;
      button.disabled = false;
    }
  };
}

// « Qui peut m'écrire ? » (☰ Paramètres) : un volet, enregistré au choix.
async function openMessageSettings() {
  if (!Messages.data) await Messages.load();
  const current = Messages.data?.messagesFrom || "everyone";
  if (Messages.data && !Messages.data.handle)
    return openProfileEditor("handle");
  commuSheet(
    "Qui peut m’écrire ?",
    Object.entries(MESSAGE_SETTINGS).map(([key, [label, icon]]) => ({
      icon,
      label,
      on: current === key,
      value: current === key ? "✓" : "",
      run: async () => {
        const result = await Messages.act("settings", { messagesFrom: key });
        if (!result) return true;
        if (Messages.data) Messages.data.messagesFrom = result.messagesFrom;
        toast("Réglage des messages enregistré.");
      },
    })),
    { setting: true },
  );
}

// « Montrer quand je suis en ligne » (☰ Paramètres, migration 041) : éteint,
// on n'apparaît plus « En ligne » et on ne voit plus celui des autres.
function onlineSettingLabel() {
  return Messages.data
    ? Messages.data.showOnline === false
      ? "Non"
      : "Oui"
    : "";
}
async function openOnlineSetting() {
  if (!Messages.data) await Messages.load();
  if (Messages.data && !Messages.data.handle)
    return openProfileEditor("handle");
  const current = Messages.data?.showOnline !== false;
  commuSheet(
    "Montrer quand je suis en ligne",
    [
      [true, "Oui", "🟢"],
      [false, "Non, et je ne vois pas celui des autres", "⚪"],
    ].map(([shown, label, icon]) => ({
      icon,
      label,
      on: current === shown,
      value: current === shown ? "✓" : "",
      run: async () => {
        const result = await Messages.act("settings", { showOnline: shown });
        if (!result) return true;
        if (Messages.data) Messages.data.showOnline = result.showOnline;
        Messages.loadedAt = 0;
        toast(
          result.showOnline
            ? "Les autres voient quand tu es en ligne."
            : "Tu n’apparais plus en ligne.",
        );
      },
    })),
    { setting: true },
  );
}

// « Envoyer à… » (➤ d'une publication, maquette) : recherche, ronds des
// contacts à cocher (conversations ouvertes et abonnés réciproques), message
// facultatif, « Envoyer séparément (n) ». La publication arrive dans la
// conversation privée de chacun, puis une pop-up « Envoyé à … » en haut.
// found : joueurs trouvés par la recherche (tout l'Espace Commu), pour ne
// pas se limiter aux conversations et aux abonnés réciproques.
const SendTo = {
  post: null,
  chosen: new Set(),
  query: "",
  found: new Map(),
  searching: "",
  timer: 0,
};

function sendToContacts() {
  const people = new Map();
  for (const c of Messages.data?.conversations || [])
    if (c.status === "open" && c.canSend && !people.has(c.player.id))
      people.set(c.player.id, c.player);
  for (const p of Friends.data?.friends || [])
    if (!people.has(p.id)) people.set(p.id, p);
  for (const p of SendTo.found.values())
    if (!people.has(p.id) && p.id !== Account.user?.id) people.set(p.id, p);
  return people;
}

function sendToNames(ids, people) {
  const names = ids.map((id) => people.get(id)?.displayName || "?");
  if (names.length <= 2) return names.join(" et ");
  const rest = names.length - 2;
  return `${names.slice(0, 2).join(", ")} et ${rest} autre${rest > 1 ? "s" : ""}`;
}

async function sendPostTo(post) {
  SendTo.post = post;
  SendTo.chosen = new Set();
  SendTo.query = "";
  SendTo.found = new Map();
  SendTo.searching = "";
  const root = commuSheet("Envoyer à…", [], {
    cancel: "",
    html: `<label class="cm-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" id="sendto-search" placeholder="Chercher un joueur" aria-label="Chercher un joueur" autocomplete="off"></label>
    <div class="sendto-grid" id="sendto-grid" role="group" aria-label="Joueurs"></div>
    <textarea class="sendto-text" id="sendto-text" rows="1" maxlength="${MESSAGE_MAX}" placeholder="Écris un message…" aria-label="Écris un message" hidden></textarea>
    <p class="auth-error" id="sendto-error" role="alert"></p>
    <button type="button" class="cm-button red sendto-go" id="sendto-go" disabled>Envoyer</button>`,
  });
  root.classList.add("sendto");
  $("#sendto-search").oninput = (event) => {
    SendTo.query = event.target.value;
    drawSendToPeople();
    searchSendTo();
  };
  $("#sendto-go").onclick = () => sendToGo();
  const loading = [];
  if (!Messages.data) loading.push(Messages.load());
  if (!Friends.data) loading.push(Friends.load());
  drawSendToPeople(loading.length > 0);
  if (loading.length) {
    await Promise.all(loading);
    drawSendToPeople();
  }
}

// Recherche d'un joueur dans tout l'Espace Commu (Explorer), dès 2 lettres.
function searchSendTo() {
  clearTimeout(SendTo.timer);
  const query = SendTo.query.trim().replace(/^[@#]+/, "");
  if ([...query].length < 2) return;
  SendTo.timer = setTimeout(async () => {
    SendTo.searching = query;
    drawSendToPeople();
    try {
      const result = await explorerRead("/search", { q: query });
      for (const p of result.collectors || [])
        if (!SendTo.found.has(p.id)) SendTo.found.set(p.id, p);
    } catch {
      // Recherche indisponible : on garde les contacts habituels.
    }
    if (SendTo.searching === query) SendTo.searching = "";
    drawSendToPeople();
  }, 250);
}

function drawSendToPeople(loading = false) {
  const grid = $("#sendto-grid");
  if (!grid) return;
  const query = SendTo.query.trim().toLowerCase().replace(/^@/, "");
  const people = [...sendToContacts().values()].filter(
    (p) =>
      SendTo.chosen.has(p.id) ||
      (query
        ? p.displayName.toLowerCase().includes(query) ||
          (p.handle || "").includes(query)
        : !SendTo.found.has(p.id)),
  );
  loading ||= Boolean(query && SendTo.searching);
  grid.innerHTML = people.length
    ? people
        .map(
          (p) =>
            `<button type="button" class="sendto-person" data-sendto="${esc(p.id)}" aria-pressed="${SendTo.chosen.has(p.id)}"><span class="sendto-ring">${messageAvatar(p)}<i class="sendto-check" aria-hidden="true">✓</i></span><b>${esc(p.displayName)}</b></button>`,
        )
        .join("")
    : `<p class="cm-sheet-empty">${loading ? "Chargement…" : query ? "Aucun joueur trouvé." : "Personne à qui l’envoyer pour l’instant."}</p>`;
  grid.querySelectorAll("[data-sendto]").forEach(
    (b) =>
      (b.onclick = () => {
        const id = b.dataset.sendto;
        if (SendTo.chosen.has(id)) SendTo.chosen.delete(id);
        else SendTo.chosen.add(id);
        b.setAttribute("aria-pressed", String(SendTo.chosen.has(id)));
        drawSendToButton();
      }),
  );
  drawSendToButton();
}

function drawSendToButton() {
  const button = $("#sendto-go");
  if (!button) return;
  const count = SendTo.chosen.size;
  button.disabled = !count;
  button.textContent = count > 1 ? `Envoyer séparément (${count})` : "Envoyer";
  $("#sendto-text").hidden = !count;
}

async function sendToGo() {
  const button = $("#sendto-go");
  const to = [...SendTo.chosen];
  if (!to.length || !SendTo.post) return;
  const people = sendToContacts();
  button.disabled = true;
  $("#sendto-error").textContent = "";
  try {
    const result = await Messages.act("share", {
      postId: SendTo.post.id,
      to,
      text: $("#sendto-text").value.trim(),
    });
    if (!result) return drawSendToButton();
    Messages.loadedAt = 0;
    const sent = result.sent.map((x) => x.id);
    if (sent.length) {
      navigator.vibrate?.(10);
      toast("Envoyé à " + sendToNames(sent, people));
    }
    if (!result.failed.length) return closeModal();
    // Ceux qui n'ont pas pu le recevoir restent cochés, avec la raison.
    for (const id of sent) SendTo.chosen.delete(id);
    drawSendToPeople();
    $("#sendto-error").textContent = result.failed
      .map((f) => `${people.get(f.id)?.displayName || "?"} : ${f.error}`)
      .join(" ");
  } catch (e) {
    $("#sendto-error").textContent = e.message;
    drawSendToButton();
  }
}
