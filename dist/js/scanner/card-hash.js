/**
 * Empreinte visuelle d'une carte, pour la reconnaître à la caméra.
 *
 * La carte (redressée dans le cadre) est réduite à 32 × 44 niveaux de gris,
 * puis on compare chaque case à sa voisine (à droite, et en dessous) sur une
 * grille de 16 × 16 : 512 bits qui décrivent les formes de l'illustration et
 * du texte, peu sensibles à la luminosité, aux reflets légers et au flou.
 * Les mêmes fonctions servent à fabriquer l'index du catalogue
 * (catalogue/build-card-hashes.cjs) et sur le téléphone : même calcul partout.
 */
const HASH_W = 32,
  HASH_H = 44,
  HASH_BITS = 512,
  HASH_BYTES = 64;

// Zone utile de la carte : on laisse de côté le bord, sensible au cadrage.
const HASH_MARGIN_X = 0.05,
  HASH_MARGIN_Y = 0.04;

// rgba (Uint8ClampedArray de HASH_W × HASH_H × 4) → niveaux de gris.
function grayOf(rgba) {
  const gray = new Float32Array(HASH_W * HASH_H);
  for (let i = 0; i < gray.length; i++)
    gray[i] =
      0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return gray;
}

// Moyenne d'une case de la grille 17 × 17 posée sur l'image réduite.
function cell(gray, cx, cy) {
  const x0 = Math.floor((cx * HASH_W) / 17),
    x1 = Math.max(x0 + 1, Math.floor(((cx + 1) * HASH_W) / 17));
  const y0 = Math.floor((cy * HASH_H) / 17),
    y1 = Math.max(y0 + 1, Math.floor(((cy + 1) * HASH_H) / 17));
  let sum = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) sum += gray[y * HASH_W + x];
  return sum / ((x1 - x0) * (y1 - y0));
}

function hashFromRgba(rgba) {
  const gray = grayOf(rgba);
  const grid = [];
  for (let y = 0; y < 17; y++)
    for (let x = 0; x < 17; x++) grid.push(cell(gray, x, y));
  const bytes = new Uint8Array(HASH_BYTES);
  // Niveau de détail (écart moyen entre cases voisines) : une surface
  // unie ou très floue n'a presque pas de détail, une vraie carte beaucoup.
  let detail = 0;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      detail +=
        Math.abs(grid[y * 17 + x] - grid[y * 17 + x + 1]) +
        Math.abs(grid[y * 17 + x] - grid[(y + 1) * 17 + x]);
  // Rapporté à la luminosité : une carte filmée dans la pénombre est terne
  // mais garde beaucoup de détail par rapport à sa propre lumière. Plancher à
  // 30 pour qu'une surface très sombre et granuleuse ne passe pas pour une carte.
  const mean = grid.reduce((a, b) => a + b, 0) / grid.length;
  bytes.detail = ((detail / 512) * 128) / Math.max(mean, 30);
  bytes.brightness = mean;
  let bit = 0;
  const push = (on) => {
    if (on) bytes[bit >> 3] |= 1 << (bit & 7);
    bit++;
  };
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) push(grid[y * 17 + x] < grid[y * 17 + x + 1]);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      push(grid[y * 17 + x] < grid[(y + 1) * 17 + x]);
  return bytes;
}

// Dessine la zone utile d'une image (carte entière, déjà redressée) à la
// taille de l'empreinte. `source` : image, vidéo ou canevas ; `box` : la
// partie de la source qui contient la carte.
// Pixels (32 × 44) de la zone utile de la carte.
function cropRgba(source, box, canvas) {
  canvas.width = HASH_W;
  canvas.height = HASH_H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const sx = box.x + box.w * HASH_MARGIN_X,
    sy = box.y + box.h * HASH_MARGIN_Y,
    sw = box.w * (1 - 2 * HASH_MARGIN_X),
    sh = box.h * (1 - 2 * HASH_MARGIN_Y);
  if (box.angle) {
    // Carte un peu penchée : on la redresse autour de son centre.
    ctx.save();
    ctx.translate(HASH_W / 2, HASH_H / 2);
    ctx.scale(HASH_W / sw, HASH_H / sh);
    ctx.rotate(-box.angle);
    ctx.drawImage(source, -(box.x + box.w / 2), -(box.y + box.h / 2));
    ctx.restore();
    // Le recadrage se fait sur la carte redressée (marges comprises).
    const data = ctx.getImageData(0, 0, HASH_W, HASH_H).data;
    return data;
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, HASH_W, HASH_H);
  return ctx.getImageData(0, 0, HASH_W, HASH_H).data;
}
function hashFromSource(source, box, canvas) {
  return hashFromRgba(cropRgba(source, box, canvas));
}

// « Mode nuit » : moyenne des dernières images de la même carte. Le grain des
// images sombres change à chaque image et s'annule ; la carte, elle, reste.
function createFrameAverager(size = 4) {
  let frames = [],
    last = null;
  return {
    add(rgba, box) {
      // La carte a bougé : on repart de zéro.
      if (
        !last ||
        Math.abs(box.x - last.x) > box.w * 0.06 ||
        Math.abs(box.y - last.y) > box.h * 0.06 ||
        Math.abs(box.w - last.w) > box.w * 0.06
      )
        frames = [];
      last = box;
      frames.push(Uint8ClampedArray.from(rgba));
      if (frames.length > size) frames.shift();
      const mean = new Uint8ClampedArray(rgba.length);
      for (let i = 0; i < rgba.length; i++) {
        let sum = 0;
        for (const f of frames) sum += f[i];
        mean[i] = sum / frames.length;
      }
      return { rgba: mean, count: frames.length };
    },
    reset() {
      frames = [];
      last = null;
    },
  };
}

// Cadrages essayés autour du cadre : 3 tailles × 5 positions (centre, gauche,
// droite, haut, bas). La carte n'a pas besoin d'être parfaitement alignée.
function framingBoxes(box, step = 0.08) {
  const boxes = [];
  for (const scale of [1, 0.86, 1.14]) {
    const w = box.w * scale,
      h = box.h * scale,
      cx = box.x + box.w / 2,
      cy = box.y + box.h / 2;
    for (const [dx, dy] of [
      [0, 0],
      [-step, 0],
      [step, 0],
      [0, -step],
      [0, step],
    ])
      boxes.push({
        x: cx - w / 2 + dx * box.w,
        y: cy - h / 2 + dy * box.h,
        w,
        h,
      });
  }
  return boxes;
}

// Affinage autour du meilleur cadrage : un peu plus petit, plus grand, et
// décalé dans les quatre directions. Quelques % suffisent à rapprocher
// nettement l'empreinte de celle du catalogue.
function refineFramings(box, step = 0.025) {
  const cx = box.x + box.w / 2,
    cy = box.y + box.h / 2;
  const at = (scale, dx, dy) => ({
    ...box,
    x: cx - (box.w * scale) / 2 + dx * box.w,
    y: cy - (box.h * scale) / 2 + dy * box.h,
    w: box.w * scale,
    h: box.h * scale,
  });
  return [
    at(1 - step, 0, 0),
    at(1 + step, 0, 0),
    at(1, -step, 0),
    at(1, step, 0),
    at(1, 0, -step),
    at(1, 0, step),
  ];
}

// Repère les bords de la carte dans une zone de l'image (un peu plus grande
// que le cadre) : on cherche les lignes verticales et horizontales les plus
// marquées dont l'écartement a la forme d'une carte (63 × 88 mm). Renvoie la
// carte en coordonnées de la source, ou null si aucun contour n'est net.
// Cadrages essayés autour d'une carte repérée : les bords trouvés sont parfois
// ceux du cadre intérieur de la carte (on essaie un peu plus grand), parfois
// ceux d'un toploader (on essaie un peu plus petit).
function cardFramings(found, guide) {
  const around = (scale) => ({
    x: found.x + (found.w * (1 - scale)) / 2,
    y: found.y + (found.h * (1 - scale)) / 2,
    w: found.w * scale,
    h: found.h * scale,
  });
  const tilted = (box, angle) => ({ ...box, angle });
  return [
    found,
    around(1.08),
    around(1.16),
    // Carte dans un toploader ou une pochette : le contour trouvé est celui
    // du plastique, la carte est un peu plus petite.
    around(0.92),
    around(0.85),
    tilted(around(1.08), 0.045),
    tilted(around(1.08), -0.045),
    ...framingBoxes(found, 0.02).slice(1, 3),
    guide,
  ];
}

// Zone où chercher la carte : le cadre, agrandi de tous les côtés.
function searchArea(box) {
  return {
    x: box.x - box.w * 0.25,
    y: box.y - box.h * 0.2,
    w: box.w * 1.5,
    h: box.h * 1.4,
  };
}
function detectCard(source, area, canvas) {
  const W = 180,
    H = Math.round((W * area.h) / area.w);
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, W, H);
  const rgba = ctx.getImageData(0, 0, W, H).data;
  const gray = new Float32Array(W * H);
  for (let i = 0; i < gray.length; i++)
    gray[i] =
      0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  // Profils : force des bords verticaux par colonne, horizontaux par ligne
  // (sur la partie centrale, pour ignorer ce qui dépasse de la carte).
  const cols = new Float32Array(W),
    rows = new Float32Array(H);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (y > H * 0.2 && y < H * 0.8)
        cols[x] += Math.abs(gray[i + 1] - gray[i - 1]);
      if (x > W * 0.2 && x < W * 0.8)
        rows[y] += Math.abs(gray[i + W] - gray[i - W]);
    }
  const peaks = (profile, from, to) => {
    const list = [];
    for (
      let i = Math.max(1, Math.floor(from));
      i < Math.min(profile.length - 1, Math.ceil(to));
      i++
    )
      if (profile[i] >= profile[i - 1] && profile[i] >= profile[i + 1])
        list.push(i);
    return list.sort((a, b) => profile[b] - profile[a]).slice(0, 6);
  };
  const lefts = peaks(cols, 0, W * 0.45),
    rights = peaks(cols, W * 0.55, W),
    tops = peaks(rows, 0, H * 0.45),
    bottoms = peaks(rows, H * 0.55, H);
  const colMean = cols.reduce((a, b) => a + b, 0) / W,
    rowMean = rows.reduce((a, b) => a + b, 0) / H;
  let best = null;
  for (const l of lefts)
    for (const r of rights)
      for (const t of tops)
        for (const b of bottoms) {
          const w = r - l,
            h = b - t;
          const ratio = (w * area.w) / W / ((h * area.h) / H);
          const shape = Math.abs(ratio - 63 / 88) / (63 / 88);
          if (shape > 0.12 || w < W * 0.4) continue;
          const strength =
            cols[l] / colMean +
            cols[r] / colMean +
            rows[t] / rowMean +
            rows[b] / rowMean;
          // À force égale, le contour le plus grand est le bord extérieur de la
          // carte (le plus petit est souvent le cadre de l'illustration).
          const score = strength * (1 - shape * 3) * (0.6 + (0.8 * w) / W);
          if (!best || score > best.score)
            best = { l, r, t, b, score, strength };
        }
  // Contours trop faibles : pas de carte nette dans la zone.
  if (!best || best.strength < 6) return null;
  const sx = area.w / W,
    sy = area.h / H;
  return {
    x: area.x + best.l * sx,
    y: area.y + best.t * sy,
    w: (best.r - best.l) * sx,
    h: (best.b - best.t) * sy,
  };
}

// Nombre de bits différents (0 = identique, 512 = opposé).
const POPCOUNT = new Uint8Array(256).map((_, i) => {
  let n = 0;
  for (let v = i; v; v >>= 1) n += v & 1;
  return n;
});
function hashDistance(a, aOffset, b, bOffset = 0) {
  let d = 0;
  for (let i = 0; i < HASH_BYTES; i++)
    d += POPCOUNT[a[aOffset + i] ^ b[bOffset + i]];
  return d;
}

if (typeof module !== "undefined")
  module.exports = {
    HASH_W,
    HASH_H,
    HASH_BITS,
    HASH_BYTES,
    hashFromRgba,
    hashDistance,
    createFrameAverager,
    framingBoxes,
    cardFramings,
    detectCard,
    searchArea,
  };
