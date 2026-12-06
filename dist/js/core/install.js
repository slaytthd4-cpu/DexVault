const VaultInstall = {
  promptEvent: null,
  installed: false,
  init() {
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      this.promptEvent = event;
    });
    window.addEventListener("appinstalled", () => {
      this.installed = true;
      this.promptEvent = null;
      const section = document.getElementById("install-section");
      if (section) section.hidden = true;
    });
  },
  bind(section) {
    if (
      this.installed ||
      window.matchMedia("(display-mode: standalone)").matches ||
      navigator.standalone
    )
      return;
    section.hidden = false;
    const button = section.querySelector("#install-app");
    const help = section.querySelector("#install-help");
    button.onclick = async () => {
      const event = this.promptEvent;
      this.promptEvent = null;
      if (event) {
        button.disabled = true;
        try {
          await event.prompt();
          await event.userChoice;
          return;
        } catch {
          // Le navigateur peut retirer l’invitation avant le clic.
        } finally {
          button.disabled = false;
        }
      }
      const ios =
        /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      help.textContent = ios
        ? "Dans Safari, touche Partager puis Sur l’écran d’accueil. Si l’option apparaît, active Ouvrir comme app web, puis touche Ajouter."
        : "Dans le menu de ton navigateur, choisis l’option d’installation si elle est proposée. Tu peux aussi ouvrir DexVault dans Chrome ou Edge.";
      help.hidden = false;
    };
  },
};
