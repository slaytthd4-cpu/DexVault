/**
 * Hors ligne : le service worker (dist/sw.js) garde l'appli et la dernière copie
 * de la collection. Sans réseau, une modification peut attendre le
 * retour du réseau dans IndexedDB. La copie de la collection est effacée à la déconnexion.
 */
const Offline = {
  fromCache: false, // la collection affichée vient de la copie gardée
  init() {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    const update = () => this.show();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    this.show();
  },
  get offline() {
    return !navigator.onLine || this.fromCache;
  },
  show() {
    let badge = document.querySelector(".offline-badge");
    if (!this.offline) {
      badge?.remove();
      this.fromCache = false;
      return;
    }
    if (!badge) {
      badge = document.createElement("div");
      badge.className = "offline-badge";
      badge.setAttribute("role", "status");
      document.body.append(badge);
    }
    badge.textContent = "Hors ligne";
  },
  // Avant une modification : sans réseau, on prévient au lieu d'échouer.
  canWrite() {
    if (navigator.onLine) return true;
    toast(
      "Tu es hors ligne : reconnecte-toi pour modifier ta collection.",
      "warning",
    );
    return false;
  },
  // Déconnexion, suppression du compte : plus de copie sur l'appareil.
  async forget() {
    try {
      await caches.delete("myvault-account");
    } catch {}
  },
};
