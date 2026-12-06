// Génère les couleurs des deux thèmes à partir des feuilles de style :
// - dist/css/clair-auto.css : version claire (thème blanc par défaut) ;
// - dist/css/sombre-auto.css : version sombre bleu nuit (fonds turquoise
//   d'origine passés en bleu nuit, comme sur les maquettes sombres).
//
// Chaque règle qui contient une couleur est recopiée, préfixée par
// html[data-theme="clair"], avec ses couleurs converties :
// - fonds et bordures sombres → clairs, textes clairs → bleu nuit ;
// - les couleurs vives (boutons, barres, raretés) restent telles quelles ;
// - un texte sombre posé sur un bouton vif reste sombre.
// Les retouches faites à la main sont dans dist/css/theme.css, chargée après.
//
//   node scripts/themes.cjs          réécrit les fichiers
//   node scripts/themes.cjs --check  vérifie qu'ils sont à jour (npm test)
const fs = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "..", "dist", "css");
const SOURCES = [
  "base.css",
  "catalogue.css",
  "palette.css",
  "classeurs.css",
  "catalogue-details.css",
  "classeurs-actions.css",
  "comptes.css",
  "badges.css",
  "valeur.css",
  "doubles.css",
  "scanner.css",
  "celebrate.css",
  "card-gallery.css",
  "navigation.css",
  "navigation-desktop.css",
  "connexion.css",
];
// Écrans plein noir volontaires (caméra du scanner, visionneuse plein écran) :
// on les laisse sombres.
const KEEP_DARK =
  /\[data-color|\.market-link\.|\.double-market\.|#scanner\b|\.scanner-(guide|beam|top|round|count|hint|manual|sheet|handle|card|found|set|number)|#card-zoom|\.zoom-|badge-celebration|\.celebrate/;
let PREFIX = 'html[data-theme="clair"]';
let MODE = "clair";

// ---------- Couleurs ----------
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };
const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/g;

function parse(token) {
  if (NAMED[token]) return NAMED[token].slice();
  if (token[0] === "#") {
    let h = token.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  const parts = token
    .replace(/rgba?\(|\)/g, "")
    .split(/[\s,/]+/)
    .filter(Boolean);
  if (parts.length < 3 || parts.some((p) => p.startsWith("var"))) return null;
  const v = parts.map((p) =>
    p.endsWith("%") ? (parseFloat(p) / 100) * 255 : parseFloat(p),
  );
  let a = parts[3] === undefined ? 1 : parseFloat(parts[3]);
  if (parts[3]?.endsWith("%")) a = parseFloat(parts[3]) / 100;
  return [v[0], v[1], v[2], a];
}
function toHsl([r, g, b]) {
  ((r /= 255), (g /= 255), (b /= 255));
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h =
    max === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}
function fromHsl(h, s, l) {
  ((s /= 100), (l /= 100));
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255));
}
function format([r, g, b], a) {
  const hex =
    "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("");
  if (a >= 0.999) return hex;
  return (
    hex +
    Math.round(a * 255)
      .toString(16)
      .padStart(2, "0")
  );
}

// role : "text" (couleur d'écriture, icônes) ou "surface" (fonds, bordures, ombres).
function convert(token, role, shadow) {
  const c = parse(token);
  if (!c) return token;
  const a = c[3];
  const [h, s, l] = toHsl(c);
  const vivid = s > 45 && l > 22 && l < 88;
  if (MODE === "sombre") {
    // Fonds et bordures sombres turquoise → bleu nuit ; le reste ne bouge pas.
    if (role === "text" || shadow || vivid || l >= 55 || s < 8) return token;
    return format(
      fromHsl(218, Math.min(Math.max(s, 42), 62), l * 1.08 + 1.5),
      a,
    );
  }
  // Thème clair : l'ancien turquoise devient le bleu DexVault (les verts qui
  // ont un sens, « possédée », hausse de prix, restent verts).
  if (vivid && h >= 163 && h <= 196) {
    const blue = fromHsl(
      216,
      88,
      role === "text" ? 42 : Math.min(Math.max(l, 45), 62),
    );
    return format(blue, a);
  }
  if (role === "text") {
    if (l <= 55) return token; // texte sombre sur bouton vif : on garde
    if (vivid) {
      // Couleur d'accent lisible sur fond blanc.
      return format(fromHsl(h, Math.min(85, s), h > 40 && h < 70 ? 32 : 35), a);
    }
    return format(fromHsl(222, 45, 14 + (100 - l) * 0.95), a);
  }
  if (shadow) {
    // Ombres : bleu nuit très léger.
    if (vivid) return format(c.slice(0, 3), a * 0.6);
    return format([19, 32, 74], Math.min(0.18, a * 0.35));
  }
  if (vivid) return token; // boutons, barres de progression, raretés
  if (a > 0.6 && l > 75) return token; // pastille déjà claire
  return format(fromHsl(222, l < 40 ? 34 : 26, 100 - l * 0.4), a);
}

const TEXT_PROPS =
  /^(color|fill|stroke|outline(-color)?|caret-color|text-decoration(-color)?|-webkit-text-(fill|stroke)(-color)?|text-emphasis-color|column-rule-color)$/;
function convertDeclaration(prop, value) {
  if (!COLOR_RE.test(value)) return null;
  COLOR_RE.lastIndex = 0;
  if (/url\(/.test(value) && !/gradient/.test(value)) return null;
  const role =
    TEXT_PROPS.test(prop) || /^--.*(muted|text|ink|accent|fg)/.test(prop)
      ? "text"
      : "surface";
  const shadow = /shadow/.test(prop) || prop === "filter";
  const next = value.replace(COLOR_RE, (t) =>
    convert(t, prop === "text-shadow" ? "surface" : role, shadow),
  );
  return next === value ? null : next;
}

// ---------- Analyse CSS ----------
function stripComments(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import\s+url\([^)]*\)\s*;/g, "");
}
// Découpe un bloc en éléments : { at, prelude, body } ou { selector, decls }.
function parseBlock(css) {
  const items = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    const semi = css.indexOf(";", i);
    if (open === -1) break;
    if (
      semi !== -1 &&
      semi < open &&
      css.slice(i, semi).trim().startsWith("@")
    ) {
      i = semi + 1; // @import…
      continue;
    }
    const head = css.slice(i, open).trim();
    let depth = 1,
      j = open + 1;
    while (j < css.length && depth) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    const body = css.slice(open + 1, j - 1);
    if (head.startsWith("@")) items.push({ at: head, body });
    else items.push({ selector: head, decls: body });
    i = j;
  }
  return items;
}
function splitDecls(body) {
  const out = [];
  let depth = 0,
    cur = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === ";" && !depth) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const k = d.indexOf(":");
      return [d.slice(0, k).trim(), d.slice(k + 1).trim()];
    });
}
function scope(selector) {
  return selector
    .split(/,(?![^(]*\))/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      if (s.startsWith(":root")) return PREFIX + s.slice(5);
      if (/^html\b/.test(s)) return PREFIX + s.slice(4);
      return PREFIX + " " + s;
    })
    .join(",\n");
}
function convertItems(items, indent = "") {
  const out = [];
  for (const item of items) {
    if (item.at) {
      if (/^@(keyframes|font-face|-webkit-keyframes)/.test(item.at)) continue;
      const inner = convertItems(parseBlock(item.body), indent + "  ");
      if (inner.length)
        out.push(`${indent}${item.at} {\n${inner.join("\n")}\n${indent}}`);
      continue;
    }
    if (KEEP_DARK.test(item.selector)) continue;
    const decls = [];
    for (const [prop, value] of splitDecls(item.decls)) {
      if (!prop || prop === "color-scheme") continue;
      const next = convertDeclaration(prop, value);
      if (next) decls.push(`${indent}  ${prop}: ${next};`);
    }
    if (decls.length)
      out.push(
        `${indent}${scope(item.selector)} {\n${decls.join("\n")}\n${indent}}`,
      );
  }
  return out;
}

function generate(mode) {
  MODE = mode;
  PREFIX = `html[data-theme="${mode}"]`;
  const parts = [
    "/* Fichier généré par scripts/themes.cjs — ne pas modifier à la main. */",
  ];
  for (const file of SOURCES) {
    const css = stripComments(fs.readFileSync(path.join(dir, file), "utf8"));
    const rules = convertItems(parseBlock(css));
    if (rules.length) parts.push(`/* ${file} */`, ...rules);
  }
  return parts.join("\n") + "\n";
}

let stale = false;
for (const mode of ["clair", "sombre"]) {
  const output = path.join(dir, `${mode}-auto.css`);
  const css = generate(mode);
  if (process.argv.includes("--check")) {
    const current = fs.existsSync(output)
      ? fs.readFileSync(output, "utf8")
      : "";
    if (current !== css) {
      console.error(
        `FAIL: dist/css/${mode}-auto.css n'est plus à jour : lance « node scripts/themes.cjs ».`,
      );
      stale = true;
    }
  } else {
    fs.writeFileSync(output, css);
    console.log(`${mode}-auto.css : ${css.split("\n").length} lignes.`);
  }
}
if (stale) process.exit(1);
if (process.argv.includes("--check"))
  console.log("PASS: thèmes clair et sombre à jour.");
