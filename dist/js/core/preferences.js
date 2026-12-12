/**
 * Préférences d'affichage propres à cet appareil (jamais la collection, qui reste en ligne).
 * Le navigateur peut refuser le stockage (navigation privée) : on garde alors le choix par défaut.
 */
const DisplayPreferences = {
  key: "myvault-affichage",
  read() {
    try {
      const value = JSON.parse(localStorage.getItem(this.key));
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  },
  get(name, allowed, fallback) {
    const value = this.read()[name];
    return allowed.includes(value) ? value : fallback;
  },
  set(name, value) {
    try {
      localStorage.setItem(
        this.key,
        JSON.stringify({ ...this.read(), [name]: value }),
      );
    } catch {}
  },
};

/**
 * Mode jour ou nuit : « Automatique » (nuit de 20 h à 7 h), « Toujours jour »
 * ou « Toujours nuit ». Les écrans sont des tuiles en verre posées sur un décor
 * réaliste (css/verre.css) : le texte reste blanc (palette « sombre ») et seul
 * le décor change entre le jour et la nuit (html[data-moment]).
 * Chargé dans <head> pour appliquer le mode avant le premier affichage.
 */
const Theme = {
  choices: ["auto", "jour", "nuit"],
  // Anciens réglages enregistrés sur l'appareil.
  legacy: { clair: "jour", sombre: "nuit" },
  get() {
    const stored = DisplayPreferences.read().theme;
    return (
      this.legacy[stored] || (this.choices.includes(stored) ? stored : "auto")
    );
  },
  night(now = new Date()) {
    const choice = this.get();
    if (choice !== "auto") return choice === "nuit";
    const hour = now.getHours();
    return hour >= 20 || hour < 7;
  },
  dark() {
    return this.night();
  },
  apply() {
    if (typeof document === "undefined" || !document.documentElement) return;
    const root = document.documentElement;
    root.dataset.theme = "sombre";
    root.dataset.moment = this.night() ? "nuit" : "jour";
    // Thème gagné dans un booster (core/boosters.js, css/boosters.css).
    const decor = DisplayPreferences.read().decorTheme;
    if (typeof decor === "string" && /^[a-z0-9-]{1,40}$/.test(decor))
      root.dataset.decorTheme = decor;
    else delete root.dataset.decorTheme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
      meta.content = root.dataset.moment === "nuit" ? "#060c20" : "#0e1c34";
  },
  set(choice) {
    DisplayPreferences.set("theme", choice);
    this.apply();
  },
};
Theme.apply();
// En automatique, le décor passe à la nuit (ou au jour) sans recharger.
if (typeof setInterval === "function") setInterval(() => Theme.apply(), 60000);
