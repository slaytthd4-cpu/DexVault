/**
 * Fond jusqu'en haut de l'écran sur téléphone.
 *
 * Dans l'appli installée, le système garde pour lui la zone de l'heure et de
 * la batterie : une image ne peut pas y monter (iPhone : elle y serait
 * floutée), seule une couleur unie. On lui donne donc la couleur du haut du
 * décor affiché, et le décor se fond dans cette couleur (--haut-fondu,
 * css/verre.css) : plus de bande bleu nuit au-dessus de l'écran.
 *
 * La couleur est mesurée sur l'image, puis gardée sur l'appareil. Elle est
 * posée dans --haut (bande .haut-net, fond de page, fenêtres plein écran) et
 * dans <meta name="theme-color"> (Android, onglet du navigateur).
 */
const TopColor = {
  // Voile bleu nuit des décors (css/verre.css) : l'heure reste lisible.
  veil: [8, 20, 40, 0.35],
  cache: {},
  timer: 0,
  current: "",

  rgba(text) {
    const n = (String(text).match(/[\d.]+/g) || []).map(Number);
    return n.length < 3 ? null : [n[0], n[1], n[2], n[3] ?? 1];
  },
  // Pose une couleur transparente par-dessus une autre.
  over([r, g, b], [r2, g2, b2, a]) {
    return [r + (r2 - r) * a, g + (g2 - g) * a, b + (b2 - b) * a];
  },
  // L'heure est écrite en blanc : on assombrit jusqu'à un contraste de 4,5.
  readable(color) {
    const light = ([r, g, b]) =>
      [r, g, b]
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    let out = color;
    for (let i = 0; i < 30 && 1.05 / (light(out) + 0.05) < 4.5; i++)
      out = out.map((v) => v * 0.95);
    return out;
  },

  // Décor posé sur un élément : { url, x, y } (cadrage « cover »), ou null.
  art(element, pseudo = null) {
    const style = getComputedStyle(element, pseudo);
    if (/^::(before|after)$/.test(pseudo) && style.content === "none")
      return null;
    const url = [
      ...style.backgroundImage.matchAll(/url\("([^"]+\/img\/[^"]+)"\)/g),
    ].pop()?.[1];
    if (!url) return null;
    const [x, y] = (
      style.backgroundPosition
        .split(",")
        .pop()
        .match(/[\d.]+%/g) || ["50%", "50%"]
    ).map((v) => parseFloat(v) / 100);
    return { url, x, y: y ?? 0.5 };
  },
  // Fenêtre qui touche le haut et les deux côtés de l'écran.
  covers(element) {
    const box = element.getBoundingClientRect();
    return (
      box.top <= 2 &&
      box.left <= 2 &&
      box.right >= innerWidth - 2 &&
      box.height > 60
    );
  },
  // Ce qui se voit tout en haut : un décor, et les voiles posés dessus.
  surface() {
    const veils = [];
    const dialogs = [
      ...document.querySelectorAll("dialog[open]:not(.filter-dock)"),
    ].reverse();
    for (const dialog of dialogs) {
      const full = this.covers(dialog);
      dialog.toggleAttribute("data-plein-ecran", full);
      if (!full) {
        const art = this.art(dialog, "::backdrop");
        if (art) return { art, veils };
        const veil = this.rgba(
          getComputedStyle(dialog, "::backdrop").backgroundColor,
        );
        if (veil?.[3]) veils.push(veil);
        continue;
      }
      for (const part of [
        dialog,
        ...dialog.querySelectorAll("#modalbody, #modalbody > *"),
      ]) {
        const art = this.covers(part) && this.art(part);
        if (art) return { art, veils };
      }
      return { art: null, veils };
    }
    // Scènes unies et sombres : l'intro, l'ouverture d'un booster.
    const scene = document.querySelector("#intro, .booster-stage");
    if (scene) return { art: null, plain: getComputedStyle(scene), veils };
    // Pages posées par-dessus l'appli : les deux portes, le premier lancement.
    for (const id of ["premier-lancement", "portes"]) {
      const page = document.getElementById(id);
      if (!page || page.hidden) continue;
      const art = this.art(page, "::before") || this.art(page);
      if (art) return { art, veils };
    }
    return { art: this.art(document.body, "::before"), veils };
  },

  // Couleur moyenne de la bande visible en haut du décor.
  async measure({ url, x, y }) {
    const width = innerWidth,
      height = innerHeight;
    const key = [url.replace(/^.*\/img\//, ""), x, y, width > height].join("|");
    if (this.cache[key]) return this.cache[key];
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.max(
      width / image.naturalWidth,
      height / image.naturalHeight,
    );
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    context.drawImage(
      image,
      (image.naturalWidth - width / scale) * x,
      (image.naturalHeight - height / scale) * y,
      width / scale,
      Math.max(1, 28 / scale),
      0,
      0,
      8,
      8,
    );
    const { data } = context.getImageData(0, 0, 8, 8);
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i++) if (i % 4 < 3) sum[i % 4] += data[i];
    const color = sum.map((v) => Math.round(v / 64));
    this.cache[key] = color;
    DisplayPreferences.set("haut", this.cache);
    return color;
  },

  async paint() {
    const { art, plain, veils } = this.surface();
    const token = (this.token = {});
    let color = null;
    if (art)
      try {
        color = this.over(await this.measure(art), this.veil);
      } catch {}
    const solid = plain && this.rgba(plain.backgroundColor);
    if (solid?.[3] === 1) color = solid.slice(0, 3);
    // Une autre fenêtre s'est ouverte pendant la mesure.
    if (token !== this.token) return;
    const night = document.documentElement.dataset.moment === "nuit";
    color = this.readable(color || (night ? [6, 12, 32] : [14, 28, 52]));
    for (const veil of veils.reverse()) color = this.over(color, veil);
    const value = `rgb(${color.map(Math.round).join(" ")})`;
    if (value === this.current) return;
    this.current = value;
    document.documentElement.style.setProperty("--haut", value);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", value.replaceAll(" ", ", "));
  },
  soon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.paint(), 60);
  },
  start() {
    this.cache = DisplayPreferences.read().haut || {};
    const watch = (target, options) =>
      target &&
      new MutationObserver(() => this.soon()).observe(target, options);
    // Jour ou nuit, thème choisi, rubrique, pages posées par-dessus.
    watch(document.documentElement, {
      attributeFilter: ["data-moment", "data-decor-theme", "data-custom-theme"],
    });
    watch(document.body, {
      childList: true,
      attributeFilter: ["data-art", "data-decor", "data-decor-profil", "class"],
    });
    // Fenêtres : ouverture, fermeture, contenu remplacé.
    watch(document.body, { subtree: true, attributeFilter: ["open"] });
    watch(document.getElementById("modalbody"), { childList: true });
    addEventListener("resize", () => this.soon());
    this.paint();
  },
};
if (typeof MutationObserver === "function") TopColor.start();
