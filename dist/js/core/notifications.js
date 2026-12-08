/**
 * Notifications de l'Espace Commu : cloche en haut à côté des messages
 * (téléphone) ou « Notifications » dans le menu (ordinateur). J'aime et
 * réponses sur mes publications, nouveaux abonnés, @mentions des 30 derniers
 * jours (server/notifications.cjs, migration 023). Une pastille rouge compte
 * ce qui est arrivé depuis la dernière visite de la page.
 */
const NOTIFICATIONS_API = "/api/community/notifications";
const NOTIFICATION_TEXT = {
  like: "a aimé ta publication",
  reply: "a répondu à ta publication",
  follow: "s’est abonné à toi",
  mention: "t’a mentionné dans une publication",
};
const NOTIFICATION_ICON = {
  like: "♥",
  reply: "💬",
  follow: "＋",
  mention: "@",
};

const Notifications = {
  data: null,
  unread: 0,
  failed: false,
  loading: null,
  async request(path = "", body) {
    const response = await fetch(NOTIFICATIONS_API + path, {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      ...(body && {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": Account.csrf,
        },
        body: JSON.stringify(body),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
    return result;
  },
  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        this.data = await this.request();
        this.unread = this.data.unread;
        this.failed = false;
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
  // Ouvrir la page : tout devient « vu » (la pastille disparaît).
  async markSeen() {
    if (!this.unread) return;
    this.unread = 0;
    this.showBadge();
    try {
      await this.request("/vues", {});
    } catch {
      /* La pastille reviendra à la prochaine vérification. */
    }
  },
  showBadge() {
    const n = this.unread || 0;
    for (const button of document.querySelectorAll(
      '[data-nav="Notifications"]',
    )) {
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
        `${n} nouvelle${n > 1 ? "s" : ""} notification${n > 1 ? "s" : ""}`,
      );
    }
  },
  // Au démarrage, au retour sur l'appli et chaque minute.
  watch() {
    let last = 0;
    const check = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (!Account.user || Date.now() - last < 20000) return;
      last = Date.now();
      this.load().then(() => {
        if (page === "Notifications") notificationsView();
      });
    };
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.setInterval(check, 60000);
  },
};

function notificationGroup(item) {
  if (item.fresh) return "Nouveau";
  const days = (Date.now() - new Date(item.at).getTime()) / 86400000;
  return days < 7 ? "Cette semaine" : "Plus ancien";
}

function notificationRow(item, index) {
  const { actor } = item;
  return `<button type="button" class="notif-row${item.fresh ? " fresh" : ""}" data-notif="${index}">
    <span class="notif-avatar">${profileAvatar(actor.displayName, actor.avatarCardId, "small")}<i class="notif-kind ${item.kind}" aria-hidden="true">${NOTIFICATION_ICON[item.kind]}</i></span>
    <span class="notif-text"><span><b>${esc(actor.displayName)}</b> ${NOTIFICATION_TEXT[item.kind]}</span>${item.excerpt ? `<small>« ${esc(item.excerpt)} »</small>` : ""}</span>
    <time datetime="${esc(item.at)}">${communityAgo(item.at)}</time>
  </button>`;
}

function notificationsView() {
  const main = $("#main");
  const d = Notifications.data;
  if (!d) {
    main.innerHTML = `<section class="notif-page">${
      Notifications.failed
        ? '<p class="empty">Les notifications sont momentanément indisponibles.</p><button class="primary" id="notif-retry" type="button">Réessayer</button>'
        : '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>'
    }</section>`;
    if ($("#notif-retry"))
      $("#notif-retry").onclick = () => {
        Notifications.failed = false;
        notificationsView();
      };
    if (!Notifications.loading && !Notifications.failed)
      Notifications.load().then(
        () => page === "Notifications" && notificationsView(),
      );
    return;
  }
  const groups = new Map();
  d.items.forEach((item, index) => {
    const name = notificationGroup(item);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(notificationRow(item, index));
  });
  main.innerHTML = `<section class="notif-page" aria-label="Notifications">${
    d.items.length
      ? [...groups]
          .map(
            ([name, rows]) =>
              `<div class="notif-group"><h2>${name}</h2><div class="notif-list">${rows.join("")}</div></div>`,
          )
          .join("")
      : '<p class="empty">Aucune notification pour l’instant.</p>'
  }</section>`;
  main.querySelector(".notif-page").onclick = (event) => {
    const row = event.target.closest("[data-notif]");
    const item = row && d.items[Number(row.dataset.notif)];
    if (!item) return;
    if (item.postId) openCommunity("fil", "all", { id: item.postId });
    else openPlayer(item.actor.handle);
  };
  Notifications.markSeen();
}
