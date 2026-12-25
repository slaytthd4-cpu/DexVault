/**
 * Visuels de la rubrique « Scellé » : la photo TCGplayer du produit (champ
 * « tcg », accord écrit de TCGplayer du 25/12/2026), sinon une boîte dessinée
 * par DexVault. Un dessin par type (booster, display, coffret Dresseur
 * d'élite, bundle, coffret, Pokébox, blister, deck), aux couleurs de la série
 * et avec son logo.
 */
// Couleurs choisies à la main pour les séries récentes ; les autres sont
// tirées de l'identifiant de la série, toujours les mêmes.
const SEALED_COLORS = {
  "sv03.5": ["#ff5a3c", "#b3122a", "#ffd34d"],
  "sv08.5": ["#8f6bff", "#3a1f9e", "#ffc6f2"],
  sv08: ["#ffb21f", "#c2470c", "#fff0a0"],
  sv10: ["#5a5f7d", "#1a1c33", "#ff5470"],
  me02: ["#ff7a2a", "#6d1a4e", "#ffe08a"],
  me06: ["#1fb8a6", "#0b3f6e", "#c9fff0"],
  me01: ["#3d8bff", "#152f8f", "#bfe4ff"],
  swsh7: ["#36b6ff", "#2747a8", "#fff2a8"],
};
function sealedColors(id) {
  if (SEALED_COLORS[id]) return SEALED_COLORS[id];
  let hash = 7;
  for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return [
    `hsl(${hue} 78% 56%)`,
    `hsl(${(hue + 28) % 360} 70% 27%)`,
    `hsl(${(hue + 48) % 360} 100% 82%)`,
  ];
}

let sealedArtCount = 0;

// Logo de la série au milieu d'une face ; sans logo (séries japonaises,
// coffrets vendus hors série), son code ou son nom.
function sealedLogo(series, cx, cy, w, h) {
  if (series.logo)
    return `<image href="${esc(series.logo)}" x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" class="sc-logo"/>`;
  const lines = series.art;
  const longest = Math.max(...lines.map((line) => line.length));
  const size = Math.min((w / longest) * 1.62, (h / lines.length) * 0.92);
  return `<text class="sc-logo-texte" text-anchor="middle" font-size="${size.toFixed(1)}">${lines
    .map(
      (line, i) =>
        `<tspan x="${cx}" y="${(cy + (i - (lines.length - 1) / 2) * size + size * 0.35).toFixed(1)}">${esc(line)}</tspan>`,
    )
    .join("")}</text>`;
}

// Une face imprimée : dégradé, rayons, Poké Ball, logo et bandeau de texte.
function sealedFace(id, series, x, y, w, h, label, options = {}) {
  const { r = 2, cy: middle = 0.47, lw = 0.84, lh = 0.42, size = 12 } = options;
  const cx = x + w / 2,
    cy = y + h * middle,
    reach = Math.max(w, h),
    ball = Math.min(w, h) * 0.42;
  let rays = "";
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI) / 9,
      b = a + 0.16;
    rays += `M${cx} ${cy}L${(cx + reach * Math.cos(a)).toFixed(1)} ${(cy + reach * Math.sin(a)).toFixed(1)}L${(cx + reach * Math.cos(b)).toFixed(1)} ${(cy + reach * Math.sin(b)).toFixed(1)}Z`;
  }
  const clip = `sc-face-${id}-${++sealedArtCount}`;
  const band = y + h * 0.8;
  return `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/></clipPath><g clip-path="url(#${clip})"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#sc-fond-${id})"/><path d="${rays}" fill="#fff" opacity=".13"/><circle cx="${cx}" cy="${cy}" r="${ball * 1.5}" fill="url(#sc-halo-${id})"/><g fill="none" stroke="#fff" stroke-width="${ball * 0.11}" opacity=".3"><circle cx="${cx}" cy="${cy}" r="${ball}"/><path d="M${cx - ball} ${cy}h${ball * 0.68}M${cx + ball * 0.32} ${cy}h${ball * 0.68}"/><circle cx="${cx}" cy="${cy}" r="${ball * 0.3}"/></g>${sealedLogo(series, cx, cy, w * lw, h * lh)}${
    label
      ? `<rect x="${x}" y="${band}" width="${w}" height="${h * 0.2}" fill="#0b1230" opacity=".78"/><rect x="${x}" y="${band - 2.5}" width="${w}" height="2.5" fill="${sealedColors(series.id)[2]}"/><text class="sc-bandeau" x="${cx}" y="${band + h * 0.1 + size * 0.36}" text-anchor="middle" font-size="${size}">${label}</text>`
      : ""
  }<path d="M${x} ${y}h${w * 0.55}L${x + w * 0.2} ${y + h}H${x}Z" fill="#fff" opacity=".09"/></g>`;
}

// Un booster : sachet aux bords dentelés, avec ses reflets d'aluminium.
function sealedPouch(id, series, x, y, w, h) {
  const teeth = 11,
    step = w / teeth;
  let top = `M${x} ${y + 6}`,
    bottom = "";
  for (let i = 0; i < teeth; i++) {
    top += `l${step / 2} -6l${step / 2} 6`;
    bottom += `l${-step / 2} 6l${-step / 2} -6`;
  }
  let folds = "";
  for (let i = 0; i < Math.floor(w / 4); i++)
    folds += `M${x + i * 4} ${y}v${h * 0.075}M${x + i * 4} ${y + h * 0.925}v${h * 0.075}`;
  const clip = `sc-sachet-${id}-${++sealedArtCount}`;
  return `<clipPath id="${clip}"><path d="${top}V${y + h - 6}${bottom}Z"/></clipPath><g clip-path="url(#${clip})">${sealedFace(id, series, x, y, w, h, "", { r: 0, lw: 0.9, lh: 0.3, cy: 0.5 })}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#sc-alu-${id})"/><path d="M${x} ${y}h${w}v${h * 0.075}h${-w}ZM${x} ${y + h * 0.925}h${w}v${h * 0.075}h${-w}Z" fill="#fff" opacity=".45"/><path d="${folds}" stroke="#0b1230" stroke-width="1.4" opacity=".22"/></g>`;
}

// Une boîte en carton vue de trois quarts.
function sealedBox(id, series, x, y, w, h, depth, rise, label, options) {
  const [light, dark] = sealedColors(series.id);
  const lid = `M${x} ${y}l${depth} ${-rise}h${w}l${-depth} ${rise}Z`,
    side = `M${x + w} ${y}l${depth} ${-rise}v${h}l${-depth} ${rise}Z`;
  return `<path d="${lid}" fill="${light}"/><path d="${lid}" fill="#fff" opacity=".38"/><path d="${side}" fill="${dark}"/><path d="${side}" fill="#000" opacity=".32"/>${sealedFace(id, series, x, y, w, h, label, options)}`;
}

// Une boîte en métal (Pokébox, Mini Tin) : coins ronds et couvercle.
function sealedTin(id, series, x, y, w, h, label, size) {
  return `${sealedFace(id, series, x, y, w, h, label, { r: 20, size, lh: 0.36 })}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="20" fill="url(#sc-alu-${id})" opacity=".7"/><rect x="${x + 1.5}" y="${y + 1.5}" width="${w - 3}" height="${h - 3}" rx="18.5" fill="none" stroke="#fff" stroke-width="3" opacity=".55"/><path d="M${x} ${y + 24}h${w}" stroke="#0b1230" stroke-width="2" opacity=".35"/><path d="M${x} ${y + 26}h${w}" stroke="#fff" stroke-width="1.5" opacity=".5"/>`;
}

const SEALED_DRAWINGS = {
  booster: (id, series) => sealedPouch(id, series, 86, 18, 128, 228),
  etb: (id, series) =>
    sealedBox(id, series, 38, 66, 196, 178, 30, 28, "DRESSEUR D’ÉLITE", {
      size: 16,
    }),
  display(id, series, product) {
    const [, dark] = sealedColors(series.id);
    const back = "M30 128l34 -40h206v114l-34 42z",
      side = "M236 136l34 -40v108l-34 40Z";
    let pouches = "";
    if (!/^Display de/.test(product.name))
      for (const row of [0, 1, 2])
        for (const i of [0, 1, 2, 3])
          pouches += sealedPouch(
            id,
            series,
            58 - row * 9 + i * 50,
            44 + row * 11,
            46,
            100,
          );
    return `<path d="${back}" fill="${dark}"/><path d="${back}" fill="#000" opacity=".4"/>${pouches}${sealedFace(id, series, 30, 136, 206, 108, product.boosters ? `${product.boosters} BOOSTERS` : "DISPLAY", { size: 16, lh: 0.6, cy: 0.42 })}<path d="${side}" fill="${dark}"/><path d="${side}" fill="#000" opacity=".32"/>`;
  },
  bundle: (id, series) =>
    sealedBox(id, series, 74, 60, 126, 184, 30, 24, "6 BOOSTERS", {
      size: 14,
      lh: 0.36,
    }),
  coffret(id, series, product) {
    if (/classeur/.test(product.name))
      return sealedBox(id, series, 48, 46, 176, 198, 24, 20, "CLASSEUR", {
        size: 16,
      });
    const premium = /ultra-premium/.test(product.name);
    return sealedBox(
      id,
      series,
      26,
      48,
      226,
      196,
      24,
      22,
      premium ? "ULTRA-PREMIUM" : "COFFRET",
      { size: 18 },
    );
  },
  kit: (id, series) =>
    sealedBox(id, series, 62, 60, 146, 184, 32, 24, "AVANT-PREMIÈRE", {
      size: 13,
      lh: 0.36,
    }),
  tin: (id, series) => sealedTin(id, series, 74, 26, 152, 218, "POKÉBOX", 16),
  minitin: (id, series) =>
    sealedTin(id, series, 84, 78, 132, 166, "MINI TIN", 14),
  deck: (id, series) =>
    sealedBox(id, series, 80, 60, 112, 184, 40, 26, "DECK", {
      size: 16,
      lh: 0.36,
    }),
  blister(id, series, product) {
    const [light, dark] = sealedColors(series.id);
    const count = Math.min(product.boosters || 1, 3);
    const width = count > 1 ? 66 : 78,
      gap = count > 1 ? (188 - width) / Math.max(count - 1, 1) / 1.02 : 0,
      start = count > 1 ? 56 : 150 - width / 2;
    let pouches = "";
    for (let i = 0; i < count; i++)
      pouches += sealedPouch(
        id,
        series,
        start + i * Math.min(gap, 61),
        92,
        width,
        140,
      );
    return `<path d="M44 34q0 -16 16 -16h180q16 0 16 16v194q0 16 -16 16H60q-16 0 -16 -16ZM128 34a8 8 0 0 0 0 16h44a8 8 0 0 0 0 -16Z" fill-rule="evenodd" fill="url(#sc-fond-${id})"/><path d="M44 34q0 -16 16 -16h180q16 0 16 16v194q0 16 -16 16H60q-16 0 -16 -16ZM128 34a8 8 0 0 0 0 16h44a8 8 0 0 0 0 -16Z" fill-rule="evenodd" fill="none" stroke="${light}" stroke-width="3"/><path d="M44 72h212" stroke="${dark}" stroke-width="2" opacity=".4"/>${pouches}<rect x="52" y="84" width="196" height="154" rx="14" fill="#fff" opacity=".12"/><path d="M60 88h70l-46 146h-24z" fill="#fff" opacity=".12"/>`;
  },
};

function sealedDrawing(product) {
  const series = Sealed.seriesOf(product);
  const [light, dark, glow] = sealedColors(series.id);
  const id = ++sealedArtCount;
  const draw = SEALED_DRAWINGS[product.type] || SEALED_DRAWINGS.coffret;
  return `<svg class="sc-art" viewBox="0 0 300 264" aria-hidden="true"><defs><linearGradient id="sc-fond-${id}" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient><radialGradient id="sc-halo-${id}"><stop stop-color="${glow}" stop-opacity=".85"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient><linearGradient id="sc-alu-${id}"><stop stop-color="#000" stop-opacity=".38"/><stop offset=".16" stop-color="#fff" stop-opacity=".34"/><stop offset=".32" stop-color="#fff" stop-opacity="0"/><stop offset=".78" stop-color="#fff" stop-opacity=".16"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></linearGradient></defs><ellipse cx="150" cy="247" rx="112" ry="9" fill="#000" opacity=".32"/>${draw(id, series, product)}</svg>`;
}

// Photos qui n'ont pas chargé : leur produit garde son dessin.
const sealedPhotosMissing = new Set();
const sealedPhoto = (tcg, size) =>
  `https://tcgplayer-cdn.tcgplayer.com/product/${tcg}_in_${size}x${size}.jpg`;
function sealedArt(product) {
  if (!product.tcg || sealedPhotosMissing.has(product.id))
    return sealedDrawing(product);
  return `<span class="sc-photo"><img src="${sealedPhoto(product.tcg, 400)}" data-sc-photo="${product.id}" loading="lazy" decoding="async" alt="" referrerpolicy="no-referrer"></span>`;
}
// La fiche affiche tout de suite la petite photo, puis la grande une fois prête.
function sharpenSealedArt(scene) {
  const img = scene.querySelector("[data-sc-photo]");
  if (!img) return;
  const large = new Image();
  large.referrerPolicy = "no-referrer";
  large.onload = () => (img.src = large.src);
  large.src = sealedPhoto(Sealed.byId.get(img.dataset.scPhoto).tcg, 1000);
}
document.addEventListener(
  "error",
  (event) => {
    const id = event.target?.dataset?.scPhoto;
    if (!id) return;
    sealedPhotosMissing.add(id);
    event.target.parentElement.outerHTML = sealedDrawing(Sealed.byId.get(id));
  },
  true,
);
