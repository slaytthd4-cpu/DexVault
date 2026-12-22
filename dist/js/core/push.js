/**
 * Notifications sur le téléphone, même appli fermée : messages, échanges,
 * nouvel abonné, réponse ou @mention, avis (échange, authentification).
 * Activées par le joueur dans Paramètres → Notifications, appareil par
 * appareil. Le serveur (/api/push) garde seulement l'adresse du service de
 * notification du navigateur et ses clés publiques.
 *
 * iPhone et iPad : Apple ne les permet que si DexVault est installé sur
 * l'écran d'accueil (iOS 16.4 ou plus récent).
 */
const Push = {
  publicKey: undefined, // undefined : pas encore demandé ; null : serveur sans clés
  async serverKey() {
    if (this.publicKey !== undefined) return this.publicKey;
    try {
      const response = await fetch("/api/push/key", {
        credentials: "same-origin",
        signal: AbortSignal.timeout(10000),
      });
      this.publicKey = response.ok
        ? (await response.json()).publicKey || null
        : null;
    } catch {
      return null; // réessayé à la prochaine ouverture des réglages
    }
    return this.publicKey;
  },
  ios() {
    return (
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  },
  installed() {
    return (
      window.matchMedia?.("(display-mode: standalone)").matches ||
      navigator.standalone === true
    );
  },
  supported() {
    return (
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window
    );
  },
  async registration() {
    return navigator.serviceWorker?.ready;
  },
  async current() {
    if (!this.supported()) return null;
    const registration = await this.registration();
    return registration?.pushManager.getSubscription();
  },
  // Le compte qui a activé les notifications sur cet appareil, et quand le
  // serveur a été prévenu pour la dernière fois ({ id, at }, ou null).
  owner() {
    return DisplayPreferences.read().push || null;
  },
  setOwner(id) {
    DisplayPreferences.set("push", id ? { id, at: Date.now() } : null);
  },
  // État pour l'affichage : on, off, denied, install-ios, unsupported, server.
  async state() {
    if (this.ios() && !this.installed()) return "install-ios";
    if (!this.supported()) return "unsupported";
    if (!(await this.serverKey())) return "server";
    if (Notification.permission === "denied") return "denied";
    return (await this.current()) && Notification.permission === "granted"
      ? "on"
      : "off";
  },
  async send(path, body) {
    const response = await fetch("/api/push/" + path, {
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
    if (!response.ok)
      throw Error(
        result.error || "Les notifications n’ont pas pu être réglées.",
      );
    return result;
  },
  keyBytes(key) {
    return Uint8Array.from(
      atob(key.replace(/-/g, "+").replace(/_/g, "/")),
      (c) => c.charCodeAt(0),
    );
  },
  // Abonnement fait avec d'anciennes clés du serveur (clés renouvelées) :
  // il ne reçoit plus rien, il faut le refaire.
  stale(subscription, key) {
    const used = subscription?.options?.applicationServerKey;
    if (!used || !key) return false;
    const a = new Uint8Array(used);
    const b = this.keyBytes(key);
    return a.length !== b.length || a.some((v, i) => v !== b[i]);
  },
  async subscribe(registration, key) {
    let subscription = await registration.pushManager.getSubscription();
    if (this.stale(subscription, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    if (!subscription)
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.keyBytes(key),
      });
    const json = subscription.toJSON();
    await this.send("subscribe", { endpoint: json.endpoint, keys: json.keys });
    this.setOwner(Account.user.id);
  },
  async enable() {
    if (!Offline.canWrite()) return false;
    const key = await this.serverKey();
    if (!key)
      throw Error(
        "Les notifications ne sont pas encore activées sur le serveur.",
      );
    const permission = await Notification.requestPermission();
    if (permission !== "granted")
      throw Error(
        "Notifications refusées. Autorise-les pour DexVault dans les réglages du téléphone, puis réessaie.",
      );
    await this.subscribe(await this.registration(), key);
    return true;
  },
  // À l'ouverture, sans rien demander (la permission est déjà donnée) :
  // - un autre compte avait activé les notifications ici (session expirée) :
  //   elles sont coupées, ce téléphone ne doit plus recevoir les siennes ;
  // - sinon l'appareil est redéclaré au serveur, au plus toutes les 12 heures,
  //   ou tout de suite si l'abonnement a disparu ou date d'anciennes clés.
  async renew() {
    if (!this.supported() || Notification.permission !== "granted") return;
    const registration = await this.registration();
    const subscription = await registration?.pushManager.getSubscription();
    const owner = this.owner();
    if (owner && owner.id !== Account.user.id) {
      await subscription?.unsubscribe();
      this.setOwner(null);
      return;
    }
    if (!subscription && !owner) return;
    const key = await this.serverKey();
    if (!key) return;
    const recent = owner && Date.now() - owner.at < 12 * 3600000;
    if (!subscription || !recent || this.stale(subscription, key))
      await this.subscribe(registration, key);
  },
  // Désactive sur cet appareil (aussi à la déconnexion : le prochain compte
  // utilisé sur ce téléphone ne reçoit pas les notifications du précédent).
  async disable({ quiet = false } = {}) {
    try {
      const subscription = await this.current();
      this.setOwner(null);
      if (!subscription) return true;
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();
      await this.send("unsubscribe", { endpoint });
      return true;
    } catch (e) {
      if (quiet) return false;
      throw e;
    }
  },
  test() {
    return this.send("test", {});
  },
  tell(message) {
    navigator.serviceWorker?.controller?.postMessage(message);
  },
  // Ce que l'appli vient de montrer disparaît du téléphone : une conversation
  // (ses messages et ses échanges), ou tout le reste (page Notifications).
  seen(conversation) {
    if (!conversation) return this.tell({ type: "seen" });
    for (const kind of ["message-", "echange-"])
      this.tell({ type: "seen", tag: kind + conversation });
  },
  // Pastille sur l'icône de l'appli : messages et notifications non vus.
  badge() {
    if (!this.supported()) return;
    const { unread = 0, requests = 0 } = Messages.counts || {};
    const count = unread + requests + (Notifications.unread || 0);
    this.tell({ type: "badge", count });
    navigator.setAppBadge?.(count).catch(() => {});
  },
  // Types coupés par le joueur (migration 049).
  async settings() {
    const response = await fetch("/api/push/settings", {
      credentials: "same-origin",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error("Réglages indisponibles.");
    return (await response.json()).off;
  },
  inviteSoon() {
    clearTimeout(this.inviting);
    this.inviting = setTimeout(() => this.invite(), 1500);
  },
  // Propose d'activer les notifications, à un moment où elles servent (page
  // Messages, échange proposé, publication) : deux fois au plus, à deux
  // semaines d'écart, et jamais par-dessus une autre fenêtre.
  async invite() {
    if (!this.supported() || Notification.permission !== "default") return;
    const asked = DisplayPreferences.read().pushInvite || { times: 0, at: 0 };
    if (asked.times >= 2 || Date.now() - asked.at < 14 * 86400000) return;
    if ((await this.state().catch(() => "")) !== "off") return;
    if ($("#modal").open || Tutorial.root || Tutorial.timer) return;
    DisplayPreferences.set("pushInvite", {
      times: asked.times + 1,
      at: Date.now(),
    });
    openPushInvite();
  },
};

const pushLabels = {
  on: "Activées sur cet appareil",
  off: "Coupées sur cet appareil",
  denied: "Bloquées dans les réglages du téléphone",
  "install-ios": "DexVault doit d’abord être sur l’écran d’accueil",
  unsupported: "Pas disponibles sur ce navigateur",
  server: "Pas encore activées sur le serveur",
};

// Ligne « Notifications » de la fenêtre Réglages : son texte se met à jour.
async function drawPushRow(button) {
  const state = await Push.state().catch(() => "unsupported");
  if (!button.isConnected) return;
  button.dataset.state = state;
  button.querySelector("small").textContent = pushLabels[state];
}

// Volet « Notifications » (Paramètres) : l'état sur ce téléphone et les
// boutons qui vont avec. Une phrase seulement quand il faut agir ailleurs
// (réglages du téléphone, installation sur iPhone).
const pushHints = {
  denied: "Autorise DexVault dans les réglages du téléphone.",
  "install-ios":
    "Sur iPhone : Partager → « Sur l’écran d’accueil », puis ouvre DexVault depuis son icône.",
  unsupported: "Essaie avec Chrome, Edge, Firefox ou Safari.",
};

// Types de notifications, dans l'ordre du volet.
const PUSH_TYPES = [
  ["messages", "💬", "Messages"],
  ["echanges", "⇄", "Échanges et avis"],
  ["abonnes", "👥", "Abonnés"],
  ["publications", "📣", "Réponses et mentions"],
  ["authentification", "🔍", "Authentification"],
];

function openPushInvite() {
  commuConfirm(
    "Être prévenu même appli fermée ?",
    "Activer",
    async () => {
      if (await Push.enable()) toast("Notifications activées.");
    },
    "Plus tard",
  );
}

async function openPushSettings() {
  const state = await Push.state().catch(() => "unsupported");
  const off = state === "on" ? await Push.settings().catch(() => null) : null;
  const actions =
    state === "off"
      ? [
          {
            icon: "🔔",
            label: "Activer sur cet appareil",
            run: async () => {
              if (!(await Push.enable())) return true;
              toast("Notifications activées.");
            },
          },
        ]
      : state === "on"
        ? [
            {
              icon: "📨",
              label: "Envoyer une notification d’essai",
              run: async () => {
                const { sent } = await Push.test();
                toast(
                  sent
                    ? "Notification envoyée."
                    : "Aucun appareil joint : coupe puis réactive.",
                  sent ? undefined : "warning",
                );
                return true;
              },
            },
            {
              icon: "🔕",
              label: "Couper sur cet appareil",
              danger: true,
              run: async () => {
                await Push.disable();
                toast("Notifications coupées sur cet appareil.");
              },
            },
          ]
        : [];
  const root = commuSheet("Notifications", actions, {
    cancel: "Fermer",
    setting: true,
    html: `<p class="push-sheet-state ${state}">${state === "on" ? "🔔" : "🔕"} ${pushLabels[state]}</p>${
      pushHints[state]
        ? `<p class="push-sheet-hint">${esc(pushHints[state])}</p>`
        : ""
    }${
      off
        ? `<div class="push-types">${PUSH_TYPES.map(
            ([type, icon, label]) =>
              `<label class="cm-switch"><i aria-hidden="true">${icon}</i><input type="checkbox" data-push-type="${type}"${off.includes(type) ? "" : " checked"}><span>${label}</span></label>`,
          ).join("")}</div>`
        : ""
    }`,
  });
  // Chaque interrupteur s'enregistre tout de suite, et revient si ça échoue.
  root.querySelectorAll("[data-push-type]").forEach((input) => {
    input.onchange = async () => {
      const boxes = [...root.querySelectorAll("[data-push-type]")];
      try {
        await Push.send("settings", {
          off: boxes.filter((b) => !b.checked).map((b) => b.dataset.pushType),
        });
      } catch (e) {
        input.checked = !input.checked;
        toast(e.message, "warning");
      }
    };
  });
}

// Appui sur une notification alors que DexVault est déjà ouvert.
navigator.serviceWorker?.addEventListener("message", (event) => {
  // Reçue pendant que DexVault est à l'écran : les pastilles suivent.
  if (event.data?.type === "news" && Account.user) {
    Messages.refreshCounts();
    Notifications.load();
  }
  if (event.data?.type !== "open") return;
  const target = new URL(event.data.url);
  if (target.searchParams.get("vue") === "messages") {
    Messages.readLink(target.href);
    return;
  }
  if (target.searchParams.get("vue") === "communaute") {
    if (Account.user) Community.readLink(target.href);
    return;
  }
  if (target.searchParams.get("vue") === "notifications") {
    Notifications.readLink(target.href);
    return;
  }
  if (target.searchParams.get("vue") === "compte") {
    if (Account.user) {
      Account.socialAt = 0;
      friendsView();
    }
  }
});
