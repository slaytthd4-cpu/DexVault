const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");

// Boosters de thème (migration 043). Un thème = un fond d'écran jour et nuit
// pour toute l'appli ; ses images et son nom sont dans
// dist/js/core/boosters.js (BOOSTER_THEMES, mêmes identifiants qu'ici).
// Ajouter un thème ici le met dans les boosters encore fermés.
const BOOSTER_THEMES = [
  "hiver",
  "jungle",
  "ocean",
  "spectre",
  "electrique",
  "volcan",
  "cerisiers",
  "dragon",
  "espace",
];

// Depuis le 18 décembre 2026, un booster s'achète dans la Boutique
// (« achat-… », server/boutique.cjs). Ceux reçus avant, tous les 5 niveaux
// (« niveau-5 »…) ou à la bienvenue (« bienvenue »), restent valables.
const REASON = /^[a-z0-9-]{1,40}$/;

// Boosters encore fermés et thèmes déjà gagnés du compte connecté.
async function readBoosters(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT reason,theme FROM myvault.boosters WHERE user_id=$1 ORDER BY created_at,reason",
      [me],
    );
    return {
      closed: rows.filter((r) => !r.theme).map((r) => ({ reason: r.reason })),
      themes: rows
        .map((r) => r.theme)
        .filter((theme) => BOOSTER_THEMES.includes(theme)),
    };
  });
}

// Ouvre un booster : thème tiré au hasard parmi ceux que le joueur n'a pas.
// Un booster déjà ouvert redonne son thème (double appui, réseau qui saute).
async function openBooster(db, me, body, random = Math.random) {
  const reason = body?.reason;
  if (typeof reason !== "string" || !REASON.test(reason))
    throw new HttpError(400, "Booster non valide.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [booster],
    } = await tx.query(
      "SELECT theme FROM myvault.boosters WHERE user_id=$1 AND reason=$2 FOR UPDATE",
      [me, reason],
    );
    if (!booster) throw new HttpError(404, "Ce booster n’existe pas.");
    if (booster.theme) return { theme: booster.theme };
    const { rows } = await tx.query(
      "SELECT theme FROM myvault.boosters WHERE user_id=$1 AND theme IS NOT NULL",
      [me],
    );
    const owned = new Set(rows.map((r) => r.theme));
    const left = BOOSTER_THEMES.filter((theme) => !owned.has(theme));
    if (!left.length)
      throw new HttpError(
        409,
        "Pas encore de nouveau thème : ton booster t’attend.",
      );
    const theme =
      left[Math.min(left.length - 1, Math.floor(random() * left.length))];
    await tx.query(
      "UPDATE myvault.boosters SET theme=$3, opened_at=now() WHERE user_id=$1 AND reason=$2",
      [me, reason, theme],
    );
    return { theme };
  });
}

module.exports = { BOOSTER_THEMES, readBoosters, openBooster };
