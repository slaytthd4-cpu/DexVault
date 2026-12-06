/**
 * Notifications sur le téléphone, même appli fermée (demande d'ami,
 * acceptation). Activées par le joueur dans ⚙ → Notifications, appareil par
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
    const registration = await this.registration();
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription)
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: Uint8Array.from(
          atob(key.replace(/-/g, "+").replace(/_/g, "/")),
          (c) => c.charCodeAt(0),
        ),
      });
    const json = subscription.toJSON();
    await this.send("subscribe", { endpoint: json.endpoint, keys: json.keys });
    return true;
  },
  // Désactive sur cet appareil (aussi à la déconnexion : le prochain compte
  // utilisé sur ce téléphone ne reçoit pas les notifications du précédent).
  async disable({ quiet = false } = {}) {
    try {
      const subscription = await this.current();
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
};

const pushLabels = {
  on: "Activées sur cet appareil",
  off: "Désactivées sur cet appareil",
  denied: "Bloquées dans les réglages du téléphone",
  "install-ios": "Installe d’abord DexVault sur l’écran d’accueil",
  unsupported: "Pas disponibles sur ce navigateur",
  server: "Bientôt disponibles",
};

// Ligne « Notifications » de la fenêtre Réglages : son texte se met à jour.
async function drawPushRow(button) {
  const state = await Push.state().catch(() => "unsupported");
  if (!button.isConnected) return;
  button.dataset.state = state;
  button.querySelector("small").textContent = pushLabels[state];
}

// Fenêtre « Notifications » : explications et boutons selon l'appareil.
async function openPushSettings() {
  const state = await Push.state().catch(() => "unsupported");
  const explain = {
    on: "Tu es prévenu sur ce téléphone quand quelqu’un te demande en ami ou accepte ta demande, même quand DexVault est fermé.",
    off: "Sois prévenu sur ce téléphone quand quelqu’un te demande en ami ou accepte ta demande, même quand DexVault est fermé.",
    denied:
      "Les notifications de DexVault sont bloquées sur ce téléphone. Autorise-les dans les réglages du téléphone (Notifications → DexVault, ou réglages du site dans le navigateur), puis reviens ici.",
    "install-ios":
      "Sur iPhone et iPad, Apple n’autorise les notifications que pour les applis installées. Installe DexVault : dans Safari, bouton Partager (le carré avec une flèche vers le haut) → « Sur l’écran d’accueil », puis ouvre DexVault depuis son icône et reviens ici.",
    unsupported:
      "Ce navigateur ne gère pas les notifications. Essaie avec Chrome, Edge, Firefox ou Safari récent.",
    server:
      "Les notifications seront disponibles très bientôt : elles sont en cours d’activation sur le serveur.",
  }[state];
  modal(`<div class="auth-panel push-settings">
    <h2>Notifications</h2>
    <p class="push-state ${state}">${state === "on" ? "🔔" : state === "off" ? "🔕" : "ℹ️"} ${pushLabels[state]}</p>
    <p>${explain}</p>
    <p class="auth-error" id="push-error" role="alert"></p>
    ${
      state === "off"
        ? '<button type="button" class="primary" id="push-enable">Activer les notifications</button>'
        : state === "on"
          ? '<button type="button" class="secondary" id="push-test">Envoyer une notification d’essai</button><button type="button" class="secondary" id="push-disable">Désactiver sur cet appareil</button>'
          : ""
    }
  </div>`);
  const fail = (button, e) => {
    $("#push-error").textContent = e.message;
    if (button) button.disabled = false;
  };
  if ($("#push-enable"))
    $("#push-enable").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        if (!(await Push.enable())) return (button.disabled = false);
        toast("Notifications activées.");
        openPushSettings();
      } catch (e) {
        fail(button, e);
      }
    };
  if ($("#push-test"))
    $("#push-test").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const { sent } = await Push.test();
        toast(
          sent
            ? "Notification envoyée : elle arrive dans un instant."
            : "Aucun appareil n’a pu être joint. Désactive puis réactive les notifications.",
          sent ? undefined : "warning",
        );
        button.disabled = false;
      } catch (e) {
        fail(button, e);
      }
    };
  if ($("#push-disable"))
    $("#push-disable").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await Push.disable();
        toast("Notifications désactivées sur cet appareil.");
        openPushSettings();
      } catch (e) {
        fail(button, e);
      }
    };
}

// Appui sur une notification alors que DexVault est déjà ouvert.
navigator.serviceWorker?.addEventListener("message", (event) => {
  if (event.data?.type !== "open") return;
  const target = new URL(event.data.url);
  if (target.searchParams.get("vue") === "messages") {
    Messages.readLink(target.href);
    return;
  }
  if (target.searchParams.get("vue") === "communaute") {
    if (Account.user && newNavigation()) openCommunity("fil", "friends");
    return;
  }
  if (target.searchParams.get("vue") === "compte") {
    if (Account.user) {
      Account.socialAt = 0;
      friendsView();
    }
  }
});
