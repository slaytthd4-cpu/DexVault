// Génère dist/css/fonds-ordinateur.css : les décors plein écran en version
// large (16:9) sur un écran plus large que haut (ordinateur, tablette ou
// téléphone couché).
//
// Les décors de dist/img/ sont dessinés en hauteur pour le téléphone
// (512×768 à 1024×1536). Étirés sur un écran d'ordinateur, ils étaient
// agrandis jusqu'à ×3,75 (pixelisés) et on n'en voyait qu'un tiers. Chaque
// décor a donc une version large dans dist/img/large/, au même chemin
// (img/entetes/jardin.webp → img/large/entetes/jardin.webp).
//
// Chaque règle des feuilles de style qui pose un décor (--decor, --pl-decor,
// background… avec url("../img/…")) est recopiée ici avec l'image large, dans
// un @media (min-aspect-ratio: 1/1). Le thème choisi dans Personnaliser
// (--dv-account-art, posé par Boosters.paint) a aussi sa version large
// (--dv-account-art-large). Ce fichier est chargé en dernier.
//
//   node scripts/fonds-ordinateur.cjs          réécrit le fichier
//   node scripts/fonds-ordinateur.cjs --check  vérifie qu'il est à jour (npm test)
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..", "dist");
const dir = path.join(root, "css");
const OUT = "fonds-ordinateur.css";
const SKIP = new Set([OUT, "clair-auto.css", "sombre-auto.css"]);
const VERSION = 1;
const IMAGE = /url\("\.\.\/img\/([a-z0-9/-]+\.webp)(\?v=\d+)?"\)/g;

// Propriétés qui posent un décor plein écran (ou une grande fenêtre).
const PROPS =
  /^(--decor|--pl-decor|--garden-art|--vitrine-large|background|background-image)\s*:/;

const large = (file) => fs.existsSync(path.join(root, "img", "large", file));

// Règles de premier niveau : [sélecteur, déclarations]. Les règles dans un
// @media / @supports sont ignorées (aucun décor n'y est posé aujourd'hui ;
// le contrôle plus bas le vérifie).
function rules(css) {
  const out = [];
  let depth = 0,
    start = 0,
    selector = "",
    nested = false;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "{") {
      if (depth === 0) {
        selector = css.slice(start, i).trim();
        nested = selector.startsWith("@");
        start = i + 1;
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) {
        if (!nested) out.push([selector, css.slice(start, i)]);
        else
          for (const [, img] of css.slice(start, i).matchAll(IMAGE))
            if (large(img))
              throw new Error(`${img} posé dans un bloc ${selector}`);
        start = i + 1;
      }
    }
  }
  return out;
}

// Déclarations séparées par « ; » hors parenthèses (les url() en data:
// contiennent des « ; »).
function declarations(body) {
  const out = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "(") depth++;
    else if (body[i] === ")") depth--;
    else if (body[i] === ";" && depth === 0) {
      out.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (body.slice(start).trim()) out.push(body.slice(start).trim());
  return out.filter(Boolean);
}

function build() {
  const blocks = [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".css") && !SKIP.has(f))
    .sort();
  for (const file of files) {
    const css = fs
      .readFileSync(path.join(dir, file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [selector, body] of rules(css)) {
      const changed = [];
      for (const decl of declarations(body)) {
        if (!PROPS.test(decl)) continue;
        let hit = false;
        let next = decl.replace(IMAGE, (all, img) => {
          if (!large(img)) return all;
          hit = true;
          return `url("../img/large/${img}?v=${VERSION}")`;
        });
        if (/^[a-z-]+\s*:\s*var\(--dv-account-art\)/.test(decl)) {
          hit = true;
          next = decl.replace(
            "var(--dv-account-art)",
            "var(--dv-account-art-large, var(--dv-account-art))",
          );
        }
        if (hit) changed.push(next);
      }
      if (changed.length)
        blocks.push(
          `  /* ${file} */\n  ${selector.replace(/\s*\n\s*/g, "\n  ")} {\n${changed
            .map((d) => "    " + d.replace(/\s*\n\s*/g, "\n      ") + ";")
            .join("\n")}\n  }`,
        );
    }
  }
  return `/* Généré par scripts/fonds-ordinateur.cjs : ne pas modifier à la main.
   Décors plein écran en version large (dist/img/large/) dès que l'écran est
   plus large que haut : sur ordinateur, les images en hauteur du téléphone
   étaient agrandies et pixelisées, et on n'en voyait qu'un tiers. */
@media (min-aspect-ratio: 1/1) {
${blocks.join("\n")}
}
`;
}

// Décors posés par le JS (thèmes de booster, décors légendaires, décors de
// profil : --dv-account-art de Boosters.paint) : il faut aussi leur version
// large, sinon l'écran d'ordinateur resterait sans fond.
function missingFromScripts() {
  const missing = [];
  const js = (f) => fs.readFileSync(path.join(root, "js", "core", f), "utf8");
  for (const f of ["boosters.js", "dressing.js"])
    for (const [, img] of js(f).matchAll(
      /"img\/([a-z0-9-]+\/fond-[a-z0-9-]+\.webp)/g,
    ))
      if (!large(img)) missing.push(img);
  const banners = js("player-profile.js").match(
    /PLAYER_BANNERS = \[([^\]]*)\]/,
  );
  for (const [, id] of banners[1].matchAll(/"([a-z-]+)"/g)) {
    const file = ["classeurs", "souhaits"].includes(id) ? id + "-salle" : id;
    for (const img of [`entetes/${file}.webp`, `entetes/${file}-nuit.webp`])
      if (!large(img)) missing.push(img);
  }
  return missing;
}

(async () => {
  const css = await require("prettier").format(build(), { parser: "css" });
  const target = path.join(dir, OUT);
  if (process.argv.includes("--check")) {
    const missing = missingFromScripts();
    if (missing.length) {
      console.error(
        "Décors sans version large (img/large/) : " + missing.join(", "),
      );
      process.exit(1);
    }
    if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== css) {
      console.error(
        `${OUT} n'est pas à jour : lance node scripts/fonds-ordinateur.cjs`,
      );
      process.exit(1);
    }
    console.log(`${OUT} à jour.`);
  } else {
    fs.writeFileSync(target, css);
    console.log(`${OUT} réécrit.`);
  }
})();
