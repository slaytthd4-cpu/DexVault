const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const html = fs.readFileSync("server/collection.html", "utf8");
const scripts = [...html.matchAll(/<script src="([^"?]+)(?:\?[^" ]*)?"/g)].map(
  (m) => m[1],
);
assert(scripts.length > 0);
assert.equal(
  scripts.at(-1),
  "js/app.js",
  "Startup must run after all feature definitions",
);
const nodes = new Map();
const node = () => ({
  addEventListener() {},
  classList: { toggle() {} },
  querySelectorAll() {
    return [];
  },
  style: {},
  innerHTML: "",
});
const context = {
  console,
  Map,
  Set,
  Intl,
  AbortSignal,
  performance,
  setTimeout,
  clearTimeout,
  navigator: { userAgent: "", platform: "", maxTouchPoints: 0 },
  document: {
    querySelector(s) {
      if (!nodes.has(s)) nodes.set(s, node());
      return nodes.get(s);
    },
    querySelectorAll() {
      return [];
    },
    getElementById(s) {
      return this.querySelector("#" + s);
    },
    addEventListener() {},
    createElement: () => node(),
    body: node(),
  },
  window: {
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { pathname: "/", search: "", hash: "" },
    history: { replaceState() {}, pushState() {} },
  },
};
vm.createContext(context);
for (const script of scripts) {
  const file = path.join("dist", script);
  assert(fs.existsSync(file), file);
  execFileSync(process.execPath, ["--check", file]);
  const text = fs.readFileSync(file, "utf8");
  // Seules les préférences d'affichage restent sur l'appareil ; la collection est en ligne.
  if (script !== "js/core/preferences.js")
    assert(
      !/\blocalStorage\b/.test(text),
      "Collection en ligne uniquement : " + file,
    );
  if (script !== "js/app.js")
    vm.runInContext(text, context, { filename: file });
}
// Verify the real HTML order initializes every module before startup (no redeclarations/TDZ).
assert.equal(
  vm.runInContext(
    'typeof renderBinder + ":" + typeof loadCatalog + ":" + typeof cardDetail',
    context,
  ),
  "function:function:function",
);
const checkedStyles = new Set();
function checkAsset(url, parent = "dist/") {
  if (/^(?:[a-z]+:|\/\/)/i.test(url)) return;
  const asset = url.split(/[?#]/, 1)[0];
  if (!asset) return;
  const file = path.join(asset.startsWith("/") ? "dist" : parent, asset);
  // Pages sans extension (/confidentialite) : servies depuis dist/<page>.html.
  assert(fs.existsSync(file) || fs.existsSync(file + ".html"), file);
  if (!file.endsWith(".css") || checkedStyles.has(file)) return;
  checkedStyles.add(file);
  const css = fs.readFileSync(file, "utf8");
  for (const [, link] of css.matchAll(/@import\s+url\("([^"]+)"\)/g))
    checkAsset(link, path.dirname(file));
}
const presentation = fs.readFileSync("dist/presentation.html", "utf8");
// Le nombre d'extensions annoncé sans compte est celui que l'appli affiche
// (les sous-collections sont rangées dans leur extension).
{
  const filters = fs.readFileSync("dist/js/catalog/filters.js", "utf8");
  const parents = Function(
    "return " +
      filters.match(/const subsetParents = Object\.freeze\((\{[^}]+\})\)/)[1],
  )();
  const ids = new Set(
    JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8")).sets.map(
      (s) => s.id,
    ),
  );
  const merged = Object.entries(parents).filter(
    ([child, parent]) => ids.has(child) && ids.has(parent),
  ).length;
  assert.equal(
    Number(presentation.match(/<b>(\d+)<\/b> extensions/)?.[1]),
    ids.size - merged,
    "presentation.html : nombre d'extensions",
  );
}
// Les états d'une carte sont les mêmes dans la collection et au Marché.
{
  const form = fs.readFileSync("dist/js/cards/copy-form.js", "utf8");
  const market = fs.readFileSync("dist/js/core/market.js", "utf8");
  const collection = Function(
    "return " + form.match(/const CARD_CONDITIONS = (\[[^\]]+\])/)[1],
  )();
  const listings = Function(
    "return " + market.match(/const MARKET_CONDITIONS = (\[[\s\S]*?\n\]);/)[1],
  )().map(([, label]) => label);
  assert.deepEqual(
    collection,
    listings,
    "états de carte : collection et Marché",
  );
}
// Pages publiques : présentation, confidentialité, suppression du compte.
for (const file of [
  "presentation.html",
  "confidentialite.html",
  "supprimer-compte.html",
  "introuvable.html",
]) {
  const page = fs.readFileSync("dist/" + file, "utf8");
  for (const [, script] of page.matchAll(/<script src="\/([^"?]+)/g))
    execFileSync(process.execPath, ["--check", path.join("dist", script)]);
  // Leurs liens mènent aux pages du serveur ; on vérifie leurs fichiers.
  for (const [, asset] of page.matchAll(
    /<(?:link|img|script)\b[^>]*?\b(?:href|src)="([^"]+)"/g,
  ))
    checkAsset(asset);
}
for (const document of [html, fs.readFileSync("dist/index.html", "utf8")])
  for (const [, asset] of document.matchAll(/\b(?:href|src)="([^"]+)"/g))
    checkAsset(asset);
// iPhone : un champ en dessous de 16 px fait zoomer Safari quand le clavier
// s'ouvre. La règle commune de verre.css doit rester (docs/ARCHITECTURE.md).
assert.match(
  fs.readFileSync("dist/css/verre.css", "utf8"),
  /@media \(pointer: coarse\) \{\s*input:not\([^{]*\),\s*textarea,\s*select \{\s*font-size: 16px !important;/,
  "Champs de saisie à 16 px sur téléphone",
);
// iPhone (iOS 26 et suivants) : sans cette bande invisible en tête de page, le
// système floute le haut de l'appli installée (docs/ARCHITECTURE.md).
for (const page of [
  "server/collection.html",
  "dist/index.html",
  "dist/presentation.html",
  "dist/confidentialite.html",
  "dist/supprimer-compte.html",
  "dist/introuvable.html",
])
  assert.match(
    fs.readFileSync(page, "utf8"),
    /<body[^>]*>\s*<div class="haut-net" aria-hidden="true"><\/div>/,
    "Bande .haut-net en tête de " + page,
  );
for (const code of Object.values(vm.runInContext("setLogos", context)))
  assert(fs.existsSync(`dist/assets/set-logos/${code}.png`), "Logo " + code);
console.log(
  "PASS: script syntax, HTML asset paths, initialization order, localStorage limited to display preferences.",
);
