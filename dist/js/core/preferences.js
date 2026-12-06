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
 * Thème d'affichage (clair par défaut, sombre, ou automatique selon le téléphone).
 * Chargé dans <head> pour appliquer le thème avant le premier affichage.
 */
const Theme = {
  choices: ["clair", "sombre", "auto"],
  get() {
    return DisplayPreferences.get("theme", this.choices, "clair");
  },
  dark() {
    const choice = this.get();
    if (choice !== "auto") return choice === "sombre";
    return (
      typeof matchMedia === "function" &&
      matchMedia("(prefers-color-scheme: dark)").matches
    );
  },
  apply() {
    if (typeof document === "undefined" || !document.documentElement) return;
    const theme = this.dark() ? "sombre" : "clair";
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "sombre" ? "#0a1629" : "#ffffff";
  },
  set(choice) {
    DisplayPreferences.set("theme", choice);
    this.apply();
  },
};
Theme.apply();
if (typeof matchMedia === "function")
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () =>
    Theme.apply(),
  );
