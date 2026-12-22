const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { badgeKey } = require("./community.cjs");
const { BOOSTER_THEMES } = require("./boosters.cjs");
const { levelOf } = require("./levels.cjs");

// Récompenses à gagner, rangées dans le Dressing (migration 047, demande
// d'Evan du 16 décembre 2026). Depuis la Boutique (migration 048, 18
// décembre), il y a deux familles :
// - à gagner : titres (badges de collection au niveau Or ou Diamant, badges
//   secrets, séries de 14 et 30 jours) et décors légendaires (grands
//   niveaux) ;
// - à acheter avec les éclats (server/boutique.cjs) : cadres holographiques
//   et couvertures exclusives (prix ci-dessous). Ceux gagnés avant avec les
//   séries ou les extensions complétées restent gagnés.
// Les noms affichés sont dans dist/js/core/dressing.js (mêmes identifiants).

// Titre d'un badge de collection au niveau Or (tier 2) ou Diamant (tier 3).
const FAMILY_TITLES = {
  collector: "grand-collectionneur",
  encyclopedist: "encyclopediste",
  explorer: "globe-trotteur",
  completist: "perfectionniste",
  hunter: "chasseur-de-tresors",
  archivist: "archiviste-en-chef",
  treasurer: "grand-argentier",
  wishes: "bonne-etoile",
};
// Titre d'un badge secret.
const SECRET_TITLES = {
  perfect: "maniaque-du-rangement",
  twins: "double-vue",
  vintage: "vieux-de-la-vieille",
  nugget: "chercheur-d-or",
  obsessed: "insatiable",
};
// Titres des séries de jours (meilleure série).
const STREAK_TITLES = { 14: "fidele-au-poste", 30: "inarretable" };
// Cadres : prix en éclats dans la Boutique.
const FRAMES = {
  "holo-bleu": 300,
  "holo-vert": 500,
  "arc-en-ciel": 800,
  "holo-or": 1200,
  "anneau-de-feu": 1500,
  "ecailles-de-dragon": 1500,
  ombre: 1500,
  "or-royal": 1500,
  nebuleuse: 1500,
  givre: 1500,
  "couronne-de-fleurs": 1500,
  foudre: 1500,
  vague: 1500,
  prisme: 2000,
  cosmos: 3000,
};
// Décors légendaires : niveau.
const LEGEND_DECORS = {
  "legende-cosmos": 20,
  "legende-abysses": 40,
  "legende-pilier": 60,
  "legende-mew": 80,
  "legende-hooh": 100,
};
// Couvertures exclusives (bannières illustrées d'Evan) : prix en éclats
// dans la Boutique. Une nouvelle bannière s'ajoute ici et dans l'appli.
const COVERS = {
  johto: 600,
  evoli: 600,
  cosmos: 600,
  spectres: 600,
  flammes: 600,
  hoenn: 600,
  kanto: 600,
  mewtwo: 600,
  dragons: 600,
  sinnoh: 600,
};
// « Dresseur » : le titre de tout le monde, sans rien gagner.
const BASE_TITLE = "dresseur";

const TITLES = new Set([
  BASE_TITLE,
  ...Object.values(FAMILY_TITLES),
  ...Object.values(SECRET_TITLES),
  ...Object.values(STREAK_TITLES),
]);

// Tout ce que le joueur a de quoi gagner, d'après ses chiffres.
function eligible({ xp, bestStreak, badges }) {
  const out = [];
  const level = levelOf(xp);
  for (const key of badges) {
    const [kind, id, tier] = key.split(":");
    if (kind === "f" && Number(tier) >= 2 && Object.hasOwn(FAMILY_TITLES, id))
      out.push("title:" + FAMILY_TITLES[id]);
    if (kind === "x" && Object.hasOwn(SECRET_TITLES, id))
      out.push("title:" + SECRET_TITLES[id]);
  }
  for (const [days, id] of Object.entries(STREAK_TITLES))
    if (bestStreak >= Number(days)) out.push("title:" + id);
  for (const [id, need] of Object.entries(LEGEND_DECORS))
    if (level >= need) out.push("decor:" + id);
  return [...new Set(out)];
}

// Range les récompenses nouvellement méritées ; renvoie l'état du Dressing.
async function sync(tx, me) {
  await tx.query(
    "INSERT INTO myvault.player_xp(user_id) VALUES ($1) ON CONFLICT DO NOTHING",
    [me],
  );
  const {
    rows: [row],
  } = await tx.query(
    `SELECT xp, coins, best_streak, title, frame,
         CASE WHEN (now() AT TIME ZONE 'Europe/Paris')::date - streak_day IN (0,1)
              THEN streak ELSE 0 END AS current_streak
       FROM myvault.player_xp WHERE user_id=$1`,
    [me],
  );
  const { rows: badgeRows } = await tx.query(
    "SELECT key FROM myvault.reward_badges WHERE user_id=$1",
    [me],
  );
  const earned = eligible({
    xp: row.xp,
    bestStreak: row.best_streak,
    badges: badgeRows.map((r) => r.key),
  });
  if (earned.length)
    await tx.query(
      "INSERT INTO myvault.rewards(user_id,reward) SELECT $1, reward FROM unnest($2::text[]) AS earned(reward) ON CONFLICT DO NOTHING",
      [me, earned],
    );
  const { rows } = await tx.query(
    "SELECT reward, seen FROM myvault.rewards WHERE user_id=$1 ORDER BY created_at, reward",
    [me],
  );
  const {
    rows: [profile],
  } = await tx.query("SELECT banner FROM myvault.profiles WHERE user_id=$1", [
    me,
  ]);
  return {
    unlocked: rows.map((r) => r.reward),
    fresh: rows.filter((r) => !r.seen).map((r) => r.reward),
    title: row.title,
    frame: row.frame,
    decor: profile?.banner || null,
    level: levelOf(row.xp),
    coins: row.coins,
    bestStreak: row.best_streak,
    currentStreak: row.current_streak,
    sets: badgeRows.filter((r) => r.key.startsWith("s:")).length,
  };
}

// État du Dressing du compte connecté.
async function readRewards(db, me) {
  return collectionTransaction(db, me, (tx) => sync(tx, me));
}

// Badges que le joueur a en ce moment (envoyés par l'appli) : titres et
// couvertures. Les badges perdus ensuite ne retirent rien.
const MAX_BADGES = 80;
async function addBadges(db, me, body, priceOf) {
  const list = body?.badges;
  if (!Array.isArray(list) || list.length > MAX_BADGES)
    throw new HttpError(400, "Badges non valides.");
  const keys = [...new Set(list.map(badgeKey))];
  if (keys.some((key) => !key)) throw new HttpError(400, "Badges non valides.");
  return collectionTransaction(db, me, async (tx) => {
    let accepted = true;
    if (keys.length) {
      const {
        rows: [row],
      } = await tx.query(
        "SELECT content FROM myvault.collection_snapshots WHERE owner_id=$1",
        [me],
      );
      const source =
        typeof row?.content === "string"
          ? JSON.parse(row.content)
          : row?.content;
      const verified = require("./reward-proof.cjs").verifiedKeys(
        keys,
        source,
        priceOf,
      );
      accepted = verified.length === keys.length;
      if (verified.length)
        await tx.query(
          "INSERT INTO myvault.reward_badges(user_id,key) SELECT $1, key FROM unnest($2::text[]) AS verified(key) ON CONFLICT DO NOTHING",
          [me, verified],
        );
    }
    return { ...(await sync(tx, me)), verified: accepted };
  });
}

// Récompenses annoncées au joueur : on ne les annonce plus.
async function markSeen(db, me, body) {
  const list = body?.rewards;
  if (
    !Array.isArray(list) ||
    !list.length ||
    list.length > 100 ||
    !list.every((r) => typeof r === "string" && r.length <= 50)
  )
    throw new HttpError(400, "Récompenses non valides.");
  return collectionTransaction(db, me, async (tx) => {
    await tx.query(
      "UPDATE myvault.rewards SET seen=true WHERE user_id=$1 AND reward = ANY($2::text[])",
      [me, list],
    );
    return { ok: true };
  });
}

// Une seule préférence par compte, également renvoyée par player_profile.
async function readTheme(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [profile],
    } = await tx.query("SELECT banner FROM myvault.profiles WHERE user_id=$1", [
      me,
    ]);
    return { theme: profile?.banner || "dexvault" };
  });
}

async function ownsBoosterTheme(tx, me, id) {
  if (!BOOSTER_THEMES.includes(id)) return false;
  const { rows } = await tx.query(
    "SELECT 1 FROM myvault.boosters WHERE user_id=$1 AND theme=$2 AND opened_at IS NOT NULL",
    [me, id],
  );
  return rows.length > 0;
}

// Porter un titre, un cadre ou un décor (null : le retirer).
async function wear(db, me, body, baseDecors) {
  // Compatibilité avec les anciens clients et les récompenses decor:.
  const kind = body?.kind === "theme" ? "decor" : body?.kind;
  const id = body?.id ?? null;
  if (!["title", "frame", "decor"].includes(kind))
    throw new HttpError(400, "Choix non valide.");
  if (id !== null && (typeof id !== "string" || !/^[a-z0-9-]{1,40}$/.test(id)))
    throw new HttpError(400, "Choix non valide.");
  if (kind === "decor" && id === null)
    throw new HttpError(400, "Choisis un thème.");
  return collectionTransaction(db, me, async (tx) => {
    const state = await sync(tx, me);
    const free =
      id === null ||
      (kind === "title" && id === BASE_TITLE) ||
      (kind === "decor" &&
        (id === "dexvault" ||
          baseDecors.includes(id) ||
          (await ownsBoosterTheme(tx, me, id))));
    if (!free && !state.unlocked.includes(kind + ":" + id))
      throw new HttpError(403, "Cette récompense n’est pas encore gagnée.");
    if (kind === "decor") {
      await tx.query(
        "INSERT INTO myvault.profiles(user_id,banner) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET banner=EXCLUDED.banner, updated_at=now()",
        [me, id],
      );
    } else
      await tx.query(
        `UPDATE myvault.player_xp SET ${kind === "title" ? "title" : "frame"}=$2 WHERE user_id=$1`,
        [me, id],
      );
    return { ...state, [kind]: id };
  });
}

// Le décor légendaire est-il gagné ? (Modifier mon profil le renvoie tel quel.)
async function hasReward(tx, me, reward) {
  const { rows } = await tx.query(
    "SELECT 1 FROM myvault.rewards WHERE user_id=$1 AND reward=$2",
    [me, reward],
  );
  return rows.length > 0;
}

// Titre et cadre d'un autre joueur, si son profil est visible.
async function playerLook(db, me, target) {
  if (
    typeof target !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      target,
    )
  )
    throw new HttpError(400, "Joueur non valide.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT * FROM myvault.player_look_of($1)", [target]);
    return {
      title: row?.title && TITLES.has(row.title) ? row.title : null,
      frame: row?.frame && Object.hasOwn(FRAMES, row.frame) ? row.frame : null,
    };
  });
}

module.exports = {
  FAMILY_TITLES,
  SECRET_TITLES,
  STREAK_TITLES,
  FRAMES,
  LEGEND_DECORS,
  COVERS,
  BASE_TITLE,
  TITLES,
  eligible,
  readRewards,
  ownsBoosterTheme,
  readTheme,
  addBadges,
  markSeen,
  wear,
  hasReward,
  playerLook,
};
