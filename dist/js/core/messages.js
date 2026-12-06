/**
 * Messagerie (docs/COMMUNAUTE.md, « Brique Messagerie ») : conversations
 * privées entre joueurs, texte et cartes du catalogue. Serveur :
 * /api/messages (server/messages.cjs).
 * - Bouton 💬 en haut à droite (téléphone) ou « Messages » dans le menu
 *   (ordinateur), avec une pastille du nombre de conversations non lues et
 *   de demandes reçues.
 * - Page « Messages » : onglets Messages et Demandes, « Nouveau message ».
 * - Page « Conversation » : bulles, cartes en vignette, zone de saisie,
 *   menu ⋯ (signaler, bloquer, supprimer), demande à accepter ou refuser.
 * - « Qui peut m'écrire ? » dans Mon compte → Confidentialité.
 * - Réservée pour l'instant aux comptes de test (newNavigation,
 *   core/navigation.js ; server/dev-access.cjs).
 */
const MESSAGE_SETTINGS = {
  everyone: [
    "Tout le monde",
    "Tes amis t’écrivent directement. Le premier message d’un autre joueur arrive dans « Demandes » : tu choisis de l’accepter ou non.",
  ],
  friends: [
    "Mes amis seulement",
    "Les autres joueurs ne peuvent pas t’écrire.",
  ],
  nobody: [
    "Personne",
    "Personne ne peut t’écrire ni te répondre, même tes amis.",
  ],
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
        if (page === "Messages" && !this.loading)
          this.load().then(() => page === "Messages" && messagesView());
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

// Écrire à un joueur (ami ou pseudo) : ouvre la conversation existante, ou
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
function messageAgo(at) {
  const day = new Date(at);
  if (day.toDateString() === new Date().toDateString()) return messageTime(at);
  const days = (Date.now() - day.getTime()) / 86400000;
  if (days < 7) return day.toLocaleDateString("fr-FR", { weekday: "short" });
  return day.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

function messagePreview(last) {
  const card = last.cardId ? byCard.get(last.cardId) : null;
  const text =
    last.text || (last.cardId ? "🃏 " + (card ? card.name : "Une carte") : "");
  return (last.mine ? "Toi : " : "") + text;
}

// Deux onglets de même taille, icônes dessinées comme celles de la barre.
const MESSAGES_TAB_ICONS = {
  messages: '<use href="#nav-icon-messages" />',
  demandes:
    '<path d="M4 13h4.5l1.5 2.5h4l1.5-2.5H20" /><path d="M6.5 5h11L20 13v6H4v-6Z" />',
};
function messagesTabs(d) {
  const tabs = [
    ["messages", "Messages", d?.unread || 0],
    ["demandes", "Demandes", d?.requests || 0],
  ];
  return `<div class="messages-tabs" role="tablist" aria-label="Messages">${tabs
    .map(
      ([key, label, n]) =>
        `<button type="button" class="messages-tab" role="tab" data-messages-tab="${key}" aria-selected="${Messages.tab === key}"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">${MESSAGES_TAB_ICONS[key]}</svg>${label}${n ? ` <small class="messages-count">${n}</small>` : ""}</button>`,
    )
    .join("")}</div>`;
}

function messageRow(c) {
  return `<li><button type="button" class="message-row${c.unread && c.status !== "received" ? " unread" : ""}" data-open="${esc(c.id)}">
    ${profileAvatar(c.player.displayName, c.player.avatarCardId, "small")}
    <span class="message-row-text"><b>${esc(c.player.displayName)}</b><small>${esc(messagePreview(c.last))}</small></span>
    <span class="message-row-meta"><time datetime="${esc(c.last.at)}">${esc(messageAgo(c.last.at))}</time>${c.status === "sent" ? '<small class="message-wait">En attente</small>' : c.unread && c.status !== "received" ? `<i class="message-dot" aria-label="${c.unread} non lu${c.unread > 1 ? "s" : ""}"></i>` : ""}</span>
  </button></li>`;
}

function messagesView() {
  const main = $("#main");
  const d = Messages.data;
  if (!d) {
    main.innerHTML = `<section class="messages-page">
      ${messagesTabs(null)}
      ${Messages.failed ? '<p class="empty">La messagerie est momentanément indisponible. Réessaie dans quelques minutes.</p><button class="primary" id="messages-retry" type="button">Réessayer</button>' : '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>'}
    </section>`;
    if ($("#messages-retry"))
      $("#messages-retry").onclick = () => {
        Messages.failed = false;
        messagesView();
      };
    if (!Messages.loading && !Messages.failed)
      Messages.load().then(() => page === "Messages" && messagesView());
    return;
  }
  const requests = d.conversations.filter((c) => c.status === "received");
  const list =
    Messages.tab === "demandes"
      ? requests
      : d.conversations.filter((c) => c.status !== "received");
  main.innerHTML = `<section class="messages-page" aria-label="Messages">
    ${messagesTabs(d)}
    ${
      !d.handle
        ? `<div class="community-notice"><p><b>Choisis d’abord ton pseudo.</b> Il faut un @pseudo pour écrire et recevoir des messages.</p><button type="button" class="primary" id="messages-handle">Choisir mon pseudo</button></div>`
        : Messages.tab === "messages"
          ? // Téléphone : le bouton rouge en bas à droite (core/create-menu.js).
            `<button type="button" class="primary messages-new desktop-only" id="messages-new"><span aria-hidden="true">✏️</span> Nouveau message</button>`
          : `<p class="note messages-requests-help">Les premiers messages des joueurs qui ne sont pas tes amis arrivent ici. Ils ne savent pas si tu les as lus tant que tu n’as pas accepté.</p>`
    }
    ${
      list.length
        ? `<ul class="messages-list">${list.map(messageRow).join("")}</ul>`
        : `<p class="empty messages-empty">${Messages.tab === "demandes" ? "<b>Aucune demande</b>" : "<b>Aucune discussion commencée</b>"}</p>`
    }
  </section>`;
  main.querySelectorAll("[data-messages-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        Messages.tab = b.dataset.messagesTab;
        messagesView();
        $(`[data-messages-tab="${Messages.tab}"]`)?.focus({
          preventScroll: true,
        });
      }),
  );
  main
    .querySelectorAll("[data-open]")
    .forEach((b) => (b.onclick = () => openConversation(b.dataset.open)));
  if ($("#messages-new")) $("#messages-new").onclick = () => newMessage();
  if ($("#messages-handle"))
    $("#messages-handle").onclick = () => openProfileEditor("handle");
  CreateMenu.sync();
  if (Date.now() - Messages.loadedAt > 15000 && !Messages.loading)
    Messages.load().then(() => page === "Messages" && messagesView());
}

// « Nouveau message » : un ami, ou le @pseudo exact d'un joueur.
function newMessage() {
  const friends = Friends.data?.friends || [];
  modal(`<form class="auth-panel messages-new-panel" id="messages-to" novalidate>
    <h2>Nouveau message</h2>
    <label for="messages-to-handle">À qui ?</label>
    <div class="friends-add-row">
      <div class="handle-field"><span aria-hidden="true">@</span><input id="messages-to-handle" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="pseudo exact" enterkeyhint="go"></div>
      <button class="primary" type="submit" id="messages-to-go">Écrire</button>
    </div>
    <p class="auth-error" id="messages-to-error" role="alert"></p>
    ${
      friends.length
        ? `<h3 class="friends-title">Mes amis</h3><ul class="friends-list">${friends
            .map((p) =>
              friendRow(
                p,
                `<button type="button" class="friend-accept" data-write="${esc(p.id)}">Écrire</button>`,
              ),
            )
            .join("")}</ul>`
        : ""
    }
    <div class="profile-actions"><button class="secondary" type="button" id="messages-to-cancel">Annuler</button></div>
  </form>`);
  const fail = (e, button) => {
    $("#messages-to-error").textContent = e.message;
    if (button) button.disabled = false;
  };
  $("#messages-to-cancel").onclick = closeModal;
  $("#messages-to").onsubmit = async (event) => {
    event.preventDefault();
    const input = $("#messages-to-handle"),
      button = $("#messages-to-go");
    if (!input.value.trim()) return input.focus();
    button.disabled = true;
    try {
      await writeTo({ handle: input.value });
    } catch (e) {
      fail(e, button);
    }
  };
  $("#modalbody")
    .querySelectorAll("[data-write]")
    .forEach(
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
  return `<button type="button" class="chat-card" data-card="${esc(card.id)}" aria-label="Voir la carte ${esc(card.name)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}<span><b>${esc(card.name)}</b><small>${esc(card.setName || "")}</small></span></button>`;
}

function messageBubbles(list) {
  let day = "";
  return list
    .map((m) => {
      const thisDay = new Date(m.at).toDateString();
      const separator =
        thisDay !== day
          ? `<li class="chat-day" aria-hidden="true"><span>${esc(messageDay(m.at))}</span></li>`
          : "";
      day = thisDay;
      return `${separator}<li class="chat-bubble ${m.mine ? "mine" : "theirs"}" data-message="${esc(m.id)}">
        ${m.text ? `<p>${esc(m.text)}</p>` : ""}
        ${m.cardId ? messageCard(m.cardId) : ""}
        <span class="chat-meta"><time datetime="${esc(m.at)}">${esc(messageTime(m.at))}</time>${m.mine ? "" : `<button type="button" class="chat-report" data-report="${esc(m.id)}">Signaler</button>`}</span>
      </li>`;
    })
    .join("");
}

function chatComposer(cur) {
  const attached = Messages.attach ? byCard.get(Messages.attach) : null;
  return `<form class="chat-composer" id="chat-form" novalidate>
    ${attached ? `<div class="chat-attach">${messageCard(attached.id)}<button type="button" class="chat-attach-remove" id="chat-attach-remove" aria-label="Retirer la carte">✕</button></div>` : ""}
    <div class="chat-input-row">
      <button type="button" class="chat-tool" id="chat-card" aria-label="Joindre une carte" title="Joindre une carte"><span aria-hidden="true">🃏</span></button>
      <textarea id="chat-text" rows="1" maxlength="${MESSAGE_MAX}" placeholder="Ton message…" aria-label="Ton message" enterkeyhint="send">${esc(Messages.drafts.get(cur.id || cur.player?.id) || "")}</textarea>
      <button type="submit" class="chat-send" id="chat-send" aria-label="Envoyer"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M3 20.5 21 12 3 3.5l2.7 7.3L14 12l-8.3 1.2z" fill="currentColor"/></svg></button>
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
    cur.failed = false;
    markConversationRead(cur);
  } catch (e) {
    cur.failed = e.message;
  }
}

function markConversationRead(cur) {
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
      cur.conversation = result.conversation;
      if (!fresh.length && !changed) return;
      cur.messages.push(...fresh);
      markConversationRead(cur);
      drawConversation(true);
    } catch {
      /* Nouvel essai au prochain tour. */
    }
  }, 8000);
}

function conversationView() {
  const cur = Messages.current;
  if (!cur) return go("Messages");
  if (cur.id && !cur.conversation && !cur.failed) {
    $("#main").innerHTML =
      '<section class="chat-page"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></section>';
    loadConversation().then(() => {
      if (page === "Conversation" && Messages.current === cur) {
        drawConversation(true);
        watchConversation();
      }
    });
    return;
  }
  drawConversation(true);
  if (cur.id) watchConversation();
}

function drawConversation(scroll = false) {
  const main = $("#main");
  const cur = Messages.current;
  if (!cur) return;
  const textarea = $("#chat-text");
  if (textarea) Messages.drafts.set(cur.id || cur.player?.id, textarea.value);
  const typing = document.activeElement === textarea;
  if (cur.failed) {
    main.innerHTML = `<section class="chat-page">
      <div class="chat-bar"><button type="button" class="chat-back" id="back" aria-label="Retour aux messages">←</button><span class="chat-who"><b>Conversation</b></span></div>
      <p class="empty">${esc(cur.failed)}</p>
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
  let banner = "";
  if (status === "received")
    banner = `<div class="chat-request" role="region" aria-label="Demande de message">
      <p><b>${esc(p.displayName)}</b> veut t’écrire. Vous n’êtes pas amis : accepte seulement si tu veux discuter avec ce joueur. Il ne sait pas que tu as lu son message.</p>
      <div class="chat-request-actions"><button type="button" class="primary" id="chat-accept">Accepter</button><button type="button" class="secondary" id="chat-decline">Refuser</button><button type="button" class="secondary friend-block" id="chat-block">Bloquer</button></div>
    </div>`;
  else if (status === "sent")
    banner = `<p class="chat-info">📨 Demande envoyée. Tu pourras écrire à nouveau quand ${esc(p.displayName)} l’aura acceptée.</p>`;
  else if (status === "draft-request")
    banner = `<p class="chat-info">${esc(p.displayName)} n’est pas ton ami : ton premier message sera une <b>demande</b>. Tu pourras écrire à nouveau quand il l’aura acceptée.</p>`;
  const footer =
    status === "received"
      ? ""
      : canSend
        ? chatComposer(cur)
        : status === "sent"
          ? ""
          : `<p class="chat-closed">Tu ne peux plus écrire dans cette conversation.</p>`;
  main.innerHTML = `<section class="chat-page" aria-label="Conversation avec ${esc(p.displayName || "")}">
    <div class="chat-bar">
      <button type="button" class="chat-back" id="back" aria-label="Retour aux messages">←</button>
      ${profileAvatar(p.displayName, p.avatarCardId, "small")}
      <span class="chat-who"><b>${esc(p.displayName || "")}</b><small>${p.handle ? "@" + esc(p.handle) : ""}${c?.friends ? " · ami" : ""}</small></span>
      ${cur.id ? '<button type="button" class="chat-more" id="chat-more" aria-label="Options de la conversation">⋯</button>' : ""}
    </div>
    ${cur.more ? '<button type="button" class="secondary chat-older" id="chat-older">Messages plus anciens</button>' : ""}
    <ol class="chat-messages" aria-live="polite">${messageBubbles(cur.messages)}</ol>
    ${cur.messages.length ? "" : `<p class="note chat-empty">Dis bonjour à ${esc(p.displayName || "ce joueur")} 👋 Tu peux aussi lui envoyer une carte avec 🃏.</p>`}
    ${banner}
    ${footer}
  </section>`;
  bindConversation(cur);
  if (scroll)
    requestAnimationFrame(() =>
      window.scrollTo({ top: document.body.scrollHeight }),
    );
  if (typing) $("#chat-text")?.focus({ preventScroll: true });
}

function bindConversation(cur) {
  const main = $("#main");
  $("#back").onclick = () => openMessages();
  main
    .querySelectorAll("[data-card]")
    .forEach((b) => (b.onclick = () => cardDetail(b.dataset.card)));
  main.querySelectorAll(".chat-bubble.theirs").forEach(
    (li) =>
      (li.onclick = (event) => {
        if (event.target.closest("button")) return;
        li.classList.toggle("show-actions");
      }),
  );
  main
    .querySelectorAll("[data-report]")
    .forEach((b) => (b.onclick = () => reportMessage(b.dataset.report)));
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
        toast("Demande acceptée : vous pouvez discuter !");
      } catch (e) {
        toast(e.message, "warning");
      }
    };
  if ($("#chat-decline"))
    $("#chat-decline").onclick = () =>
      confirmConversation(
        "Refuser la demande ?",
        `Le message de ${cur.player.displayName} disparaît. Il n’est pas prévenu et ne pourra pas t’écrire à nouveau dans cette conversation.`,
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
  $("#chat-card").onclick = () => pickMessageCard();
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

// Joindre une carte : ses cartes d'abord, ou tout le catalogue en cherchant.
function pickMessageCard() {
  const owned = [
    ...new Set(state.cards.map((r) => r.cardId).filter((id) => byCard.has(id))),
  ]
    .map((id) => byCard.get(id))
    .sort((a, b) => (cardTrend(b.id) ?? -1) - (cardTrend(a.id) ?? -1));
  modal(`<div class="auth-panel messages-card-picker">
    <h2>Joindre une carte</h2>
    <input type="search" id="message-card-search" placeholder="Chercher une carte (nom, numéro, extension)" aria-label="Chercher une carte" autocomplete="off">
    <p class="note" id="message-card-help"></p>
    <div class="avatar-grid message-card-grid" id="message-card-grid"></div>
    <div class="profile-actions"><button type="button" class="secondary" id="message-card-cancel">Annuler</button></div>
  </div>`);
  const input = $("#message-card-search"),
    grid = $("#message-card-grid"),
    help = $("#message-card-help");
  const draw = () => {
    const query = input.value.trim();
    let list;
    if (!query) {
      list = owned.slice(0, 60);
      help.textContent = owned.length
        ? "Tes cartes, les plus chères d’abord. Cherche pour voir tout le catalogue."
        : "Cherche une carte dans tout le catalogue.";
    } else {
      const search = cardSearch(query);
      list = [];
      for (const card of byCard.values()) {
        if (search.test(card)) list.push(card);
        if (list.length >= 60) break;
      }
      if (!list.length && search.relax())
        for (const card of byCard.values()) {
          if (search.test(card)) list.push(card);
          if (list.length >= 60) break;
        }
      help.textContent = list.length
        ? search.fuzzy
          ? `Résultats pour « ${search.suggestion} »`
          : ""
        : "Aucune carte trouvée.";
    }
    grid.innerHTML = list
      .map((c) => {
        const src = avatarSource(c);
        return `<button type="button" class="avatar-choice message-card-choice" data-pick="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName || "")}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : `<span>${esc(c.name)}</span>`}</button>`;
      })
      .join("");
    grid.querySelectorAll("[data-pick]").forEach(
      (b) =>
        (b.onclick = () => {
          Messages.attach = b.dataset.pick;
          closeModal();
          drawConversation(true);
          $("#chat-text")?.focus({ preventScroll: true });
        }),
    );
  };
  let pending = 0;
  input.oninput = () => {
    clearTimeout(pending);
    pending = setTimeout(draw, 150);
  };
  $("#message-card-cancel").onclick = closeModal;
  draw();
  input.focus();
}

function confirmConversation(title, text, label, action, done) {
  const cur = Messages.current;
  modal(`<div class="auth-panel">
    <h2>${esc(title)}</h2>
    <p class="note">${esc(text)}</p>
    <p class="auth-error" id="chat-confirm-error" role="alert"></p>
    <div class="profile-actions"><button type="button" class="secondary" id="chat-confirm-cancel">Annuler</button><button type="button" class="primary" id="chat-confirm-ok">${esc(label)}</button></div>
  </div>`);
  $("#chat-confirm-cancel").onclick = closeModal;
  $("#chat-confirm-ok").onclick = async (event) => {
    event.currentTarget.disabled = true;
    try {
      if (!(await Messages.act(action, { id: cur.id })))
        return (event.currentTarget.disabled = false);
      closeModal();
      Messages.current = null;
      Messages.loadedAt = 0;
      Messages.data = null;
      Messages.refreshCounts();
      if (action === "block") Friends.load();
      openMessages();
      toast(done);
    } catch (e) {
      $("#chat-confirm-error").textContent = e.message;
      event.currentTarget.disabled = false;
    }
  };
}

function blockConversation() {
  const p = Messages.current.player;
  confirmConversation(
    `Bloquer ${p.displayName} ?`,
    `Vous ne pourrez plus vous écrire, il ne pourra plus te trouver ni te demander en ami, et cette conversation disparaît. Il n’est pas prévenu. Tu pourras le débloquer dans Mon compte → Amis.`,
    "Bloquer",
    "block",
    "Joueur bloqué.",
  );
}

function conversationOptions() {
  const cur = Messages.current;
  const p = cur.player;
  const theirs = cur.messages.filter((m) => !m.mine);
  modal(`<div class="auth-panel friend-options">
    <div class="profile-preview">${profileAvatar(p.displayName, p.avatarCardId, "big")}<span><b>${esc(p.displayName)}</b><small>${p.handle ? "@" + esc(p.handle) : ""}</small></span></div>
    ${theirs.length ? '<button type="button" class="secondary" id="chat-option-report">Signaler un message</button>' : ""}
    <button type="button" class="secondary" id="chat-option-remove">Supprimer la conversation</button>
    <button type="button" class="secondary friend-block" id="chat-option-block">Bloquer ${esc(p.displayName)}</button>
    <p class="note">Supprimer efface l’historique pour toi seulement. Bloquer empêche tout message, dans les deux sens.</p>
  </div>`);
  if ($("#chat-option-report"))
    $("#chat-option-report").onclick = () =>
      reportMessage(theirs[theirs.length - 1].id, true);
  $("#chat-option-remove").onclick = () =>
    confirmConversation(
      "Supprimer la conversation ?",
      `L’historique est effacé pour toi seulement : ${p.displayName} garde le sien. Si vous vous écrivez à nouveau, la conversation repart de zéro.`,
      "Supprimer",
      "remove",
      "Conversation supprimée.",
    );
  $("#chat-option-block").onclick = () => blockConversation();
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
    (m.cardId ? "🃏 " + (byCard.get(m.cardId)?.name || "Une carte") : "");
  modal(`<form class="auth-panel privacy-form chat-report-form" id="chat-report-form">
    <h2>Signaler un message</h2>
    ${
      pick && theirs.length > 1
        ? `<label for="chat-report-message">Quel message ?</label><select id="chat-report-message">${theirs
            .map(
              (m) =>
                `<option value="${esc(m.id)}"${m.id === messageId ? " selected" : ""}>${esc(shown(m).slice(0, 80))}</option>`,
            )
            .join("")}</select>`
        : `<blockquote class="chat-report-quote">${esc(shown(cur.messages.find((m) => m.id === messageId) || {}))}</blockquote>`
    }
    <div class="privacy-options" role="radiogroup" aria-label="Motif">
      ${MESSAGE_REASONS.map(
        ([key, label], i) =>
          `<label class="privacy-option"><input type="radio" name="reason" value="${key}"${i ? "" : " required"}><span><b>${label}</b></span></label>`,
      ).join("")}
    </div>
    <label class="privacy-value"><input type="checkbox" id="chat-report-block" checked><span><b>Bloquer aussi ${esc(cur.player.displayName)}</b><small>Il ne pourra plus t’écrire. Il n’est pas prévenu.</small></span></label>
    <p class="note">Le signalement est envoyé à l’équipe DexVault avec une copie du message.</p>
    <p class="auth-error" id="chat-report-error" role="alert"></p>
    <div class="profile-actions"><button type="button" class="secondary" id="chat-report-cancel">Annuler</button><button type="submit" class="primary" id="chat-report-send">Signaler</button></div>
  </form>`);
  $("#chat-report-cancel").onclick = closeModal;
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

// Fenêtre « Qui peut m'écrire ? » (Mon compte → Confidentialité).
async function openMessageSettings() {
  if (!Messages.data) await Messages.load();
  const current = Messages.data?.messagesFrom || "everyone";
  if (Messages.data && !Messages.data.handle)
    return openProfileEditor("handle");
  modal(`<form class="auth-panel privacy-form" id="message-settings">
    <h2>Qui peut m’écrire ?</h2>
    <p class="privacy-soon">Tes messages sont privés. Tu peux toujours bloquer ou signaler un joueur depuis une conversation.</p>
    <div class="privacy-options" role="radiogroup">
      ${Object.entries(MESSAGE_SETTINGS)
        .map(
          ([key, [label, help]]) =>
            `<label class="privacy-option"><input type="radio" name="from" value="${key}" ${current === key ? "checked" : ""}><span><b>${label}</b><small>${help}</small></span></label>`,
        )
        .join("")}
    </div>
    <p class="auth-error" id="message-settings-error" role="alert"></p>
    <div class="profile-actions">
      <button class="secondary" id="message-settings-cancel" type="button">Annuler</button>
      <button class="primary" id="message-settings-submit" type="submit">Enregistrer</button>
    </div>
  </form>`);
  $("#message-settings-cancel").onclick = closeModal;
  $("#message-settings").onsubmit = async (event) => {
    event.preventDefault();
    const submit = $("#message-settings-submit");
    submit.disabled = true;
    try {
      const result = await Messages.act("settings", {
        messagesFrom: $("#message-settings").from.value,
      });
      if (!result) return (submit.disabled = false);
      if (Messages.data) Messages.data.messagesFrom = result.messagesFrom;
      closeModal();
      if (page === "Compte") Account.profile();
      toast("Réglage des messages enregistré.");
    } catch (e) {
      $("#message-settings-error").textContent = e.message;
      submit.disabled = false;
    }
  };
}
