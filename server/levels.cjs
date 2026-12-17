const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { badgeKey } = require("./community.cjs");

// Niveaux des joueurs (migration 044, demande d'Evan du 12-13 décembre 2026).
// L'XP ne vient que des objectifs du jour (ajouter des cartes rapporte peu,
// choix d'Evan) et reste acquise : le niveau ne baisse jamais. Passer du
// niveau n au niveau n+1 demande 50 × n XP. Tous les 5 niveaux : un nouveau
// badge de niveau (images dans dist/img/niveaux/) et un booster de thème.
// Migration 046 (16 décembre) : objectifs plus variés, série de jours et XP
// des badges de collection, pour donner envie de revenir chaque jour.

const MAX_LEVEL = 100;
const BONUS = { kind: "bonus", xp: 50 };

// Objectifs possibles. Côté collection, la progression est envoyée par
// l'appli (la collection est enregistrée en un bloc) et plafonnée ici ; côté
// Espace Commu, le serveur compte lui-même (myvault.level_commu_today).
// « group » : deux objectifs du même groupe ne tombent pas le même jour.
const OBJECTIVES = {
  scan: {
    side: "collection",
    target: 5,
    xp: 20,
    label: "Ajoute 5 cartes avec le scanner",
  },
  ajout: {
    side: "collection",
    target: 10,
    xp: 20,
    group: "ajout",
    label: "Ajoute 10 cartes à ta collection",
  },
  classeur: {
    side: "collection",
    target: 3,
    xp: 30,
    group: "classeur",
    label: "Range 3 cartes dans un classeur",
  },
  souhait: {
    side: "collection",
    target: 2,
    xp: 30,
    label: "Ajoute 2 cartes à tes souhaits",
  },
  nouvelle: {
    side: "collection",
    target: 3,
    xp: 30,
    group: "ajout",
    label: "Ajoute 3 cartes que tu n’avais pas encore",
  },
  extension: {
    side: "collection",
    target: 1,
    xp: 30,
    label: "Commence une nouvelle extension",
  },
  rangement: {
    side: "collection",
    target: 10,
    xp: 40,
    group: "classeur",
    label: "Range 10 cartes dans tes classeurs",
  },
  post: {
    side: "commu",
    target: 1,
    xp: 40,
    count: "posts",
    label: "Publie un post dans l’Espace Commu",
  },
  reponse: {
    side: "commu",
    target: 2,
    xp: 40,
    count: "replies",
    label: "Réponds à 2 publications",
  },
  vote: {
    side: "commu",
    target: 2,
    xp: 40,
    count: "votes",
    label: "Vote sur 2 demandes d’authentification",
  },
  like: {
    side: "commu",
    target: 3,
    xp: 30,
    count: "likes",
    label: "Aime 3 publications",
  },
  message: {
    side: "commu",
    target: 1,
    xp: 30,
    count: "messages",
    label: "Envoie un message à un joueur",
  },
  echange: {
    side: "commu",
    target: 1,
    xp: 40,
    count: "trades",
    label: "Propose un échange",
  },
  annonce: {
    side: "commu",
    target: 1,
    xp: 40,
    count: "listings",
    label: "Mets une annonce au Marché",
  },
};
const SIDE = (side) =>
  Object.keys(OBJECTIVES).filter((kind) => OBJECTIVES[kind].side === side);

// XP totale pour atteindre un niveau : 50 × (1 + 2 + … + (niveau − 1)).
const xpForLevel = (level) => 25 * level * (level - 1);
function levelOf(xp) {
  let level = Math.min(
    MAX_LEVEL,
    Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * xp) / 25)) / 2)),
  );
  while (level < MAX_LEVEL && xpForLevel(level + 1) <= xp) level += 1;
  while (level > 1 && xpForLevel(level) > xp) level -= 1;
  return level;
}

// Tirage du jour, toujours le même pour un joueur et un jour donnés.
function hash(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
function pickObjectives(me, day) {
  const seed = hash(me + "|" + day);
  const collection = SIDE("collection");
  const first = collection[seed % collection.length];
  const group = OBJECTIVES[first].group;
  const rest = collection.filter(
    (kind) => kind !== first && (!group || OBJECTIVES[kind].group !== group),
  );
  const commu = SIDE("commu");
  return [
    first,
    rest[Math.floor(seed / 7) % rest.length],
    commu[Math.floor(seed / 101) % commu.length],
  ];
}

// Série de jours : récompenses à 3, 7, 14 et 30 jours, puis tous les 30 jours.
const STREAK_REWARDS = { 3: 30, 7: 100, 14: 150, 30: 300 };
const streakReward = (days) =>
  STREAK_REWARDS[days] || (days > 30 && days % 30 === 0 ? 300 : 0);

// XP d'un badge de collection, d'après sa clé enregistrée (badgeKey).
const BADGE_XP = [20, 40, 80, 150];
const BADGE_SECRET_XP = 60;
const BADGE_SET_XP = 50;
function badgeXp(key) {
  if (key.startsWith("f:")) return BADGE_XP[Number(key.split(":")[2])];
  if (key.startsWith("x:")) return BADGE_SECRET_XP;
  return BADGE_SET_XP;
}

const dayBefore = (day) => {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const isoDay = (value) =>
  value instanceof Date
    ? value.toISOString().slice(0, 10)
    : value
      ? String(value).slice(0, 10)
      : null;

function summary(xp) {
  const level = levelOf(xp);
  const base = xpForLevel(level);
  return {
    xp,
    level,
    levelXp: xp - base,
    levelNeed: level >= MAX_LEVEL ? 0 : xpForLevel(level + 1) - base,
  };
}

async function today(tx) {
  const {
    rows: [row],
  } = await tx.query(
    "SELECT to_char(now() AT TIME ZONE 'Europe/Paris','YYYY-MM-DD') AS day",
  );
  return row.day;
}

// Objectifs du jour du joueur (créés au premier passage de la journée).
async function ensureDay(tx, me, day) {
  // Une journée déjà commencée garde ses objectifs, même si la liste des
  // objectifs possibles a changé depuis.
  const {
    rows: [started],
  } = await tx.query(
    "SELECT 1 FROM myvault.daily_objectives WHERE user_id=$1 AND day=$2 AND kind<>'bonus' LIMIT 1",
    [me, day],
  );
  const kinds = started ? [] : pickObjectives(me, day);
  for (const [position, kind] of kinds.entries()) {
    const o = OBJECTIVES[kind];
    await tx.query(
      "INSERT INTO myvault.daily_objectives(user_id,day,kind,position,target,xp) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
      [me, day, kind, position, o.target, o.xp],
    );
  }
  await tx.query(
    "INSERT INTO myvault.daily_objectives(user_id,day,kind,position,target,xp) VALUES ($1,$2,$3,9,3,$4) ON CONFLICT DO NOTHING",
    [me, day, BONUS.kind, BONUS.xp],
  );
  await tx.query(
    "INSERT INTO myvault.player_xp(user_id) VALUES ($1) ON CONFLICT DO NOTHING",
    [me],
  );
  const { rows } = await tx.query(
    "SELECT kind,position,target,xp,progress,done_at FROM myvault.daily_objectives WHERE user_id=$1 AND day=$2 ORDER BY position FOR UPDATE",
    [me, day],
  );
  return rows;
}

// Avance un objectif ; s'il est réussi, donne son XP (et le bonus si les 3
// le sont). Renvoie les objectifs réussis à l'instant.
async function advance(tx, me, day, rows, kind, value, absolute) {
  const row = rows.find((r) => r.kind === kind);
  if (!row || row.done_at) return [];
  const progress = Math.min(
    row.target,
    absolute ? value : row.progress + value,
  );
  if (progress <= row.progress) return [];
  const done = progress >= row.target;
  await tx.query(
    `UPDATE myvault.daily_objectives SET progress=$4${done ? ",done_at=now()" : ""} WHERE user_id=$1 AND day=$2 AND kind=$3`,
    [me, day, kind, progress],
  );
  row.progress = progress;
  if (!done) return [];
  row.done_at = new Date();
  const gained = [{ kind, xp: row.xp, label: OBJECTIVES[kind].label }];
  gained.push(...(await extendStreak(tx, me, day)));
  const bonus = rows.find((r) => r.kind === BONUS.kind);
  const finished = rows.filter(
    (r) => r.kind !== BONUS.kind && r.done_at,
  ).length;
  if (bonus && !bonus.done_at) {
    await tx.query(
      `UPDATE myvault.daily_objectives SET progress=$3${finished >= bonus.target ? ",done_at=now()" : ""} WHERE user_id=$1 AND day=$2 AND kind='bonus'`,
      [me, day, Math.min(finished, bonus.target)],
    );
    bonus.progress = Math.min(finished, bonus.target);
    if (finished >= bonus.target) {
      bonus.done_at = new Date();
      gained.push({
        kind: BONUS.kind,
        xp: bonus.xp,
        label: "Les 3 objectifs réussis",
      });
    }
  }
  return gained;
}

// Premier objectif réussi du jour : la série de jours monte (ou repart à 1
// si la veille n'en avait aucun). Renvoie la récompense éventuelle.
async function extendStreak(tx, me, day) {
  const {
    rows: [row],
  } = await tx.query(
    "SELECT streak, streak_day, best_streak FROM myvault.player_xp WHERE user_id=$1 FOR UPDATE",
    [me],
  );
  const last = isoDay(row.streak_day);
  if (last === day) return [];
  const streak = last === dayBefore(day) ? row.streak + 1 : 1;
  await tx.query(
    "UPDATE myvault.player_xp SET streak=$2, streak_day=$3, best_streak=GREATEST(best_streak,$2) WHERE user_id=$1",
    [me, streak, day],
  );
  const xp = streakReward(streak);
  return xp
    ? [{ kind: "serie", xp, days: streak, label: `Série de ${streak} jours` }]
    : [];
}

// Ajoute l'XP gagnée ; un booster pour chaque palier de 5 niveaux franchi.
async function award(tx, me, gained) {
  const total = gained.reduce((sum, g) => sum + g.xp, 0);
  const {
    rows: [row],
  } = await tx.query(
    "SELECT xp FROM myvault.player_xp WHERE user_id=$1 FOR UPDATE",
    [me],
  );
  const before = levelOf(row.xp);
  if (!total) return { before, after: before };
  const xp = row.xp + total;
  await tx.query(
    "UPDATE myvault.player_xp SET xp=$2, updated_at=now() WHERE user_id=$1",
    [me, xp],
  );
  const after = levelOf(xp);
  for (let level = before + 1; level <= after; level += 1)
    if (level % 5 === 0)
      await tx.query(
        "INSERT INTO myvault.boosters(user_id,reason) VALUES ($1,$2) ON CONFLICT DO NOTHING",
        [me, "niveau-" + level],
      );
  return { before, after };
}

// Prochaine récompense de la série, pour l'afficher.
function nextStreakReward(days) {
  for (let d = days + 1; d <= days + 30; d++)
    if (streakReward(d)) return { days: d, xp: streakReward(d) };
  return null;
}

async function state(tx, me, day, rows, gained, levels) {
  const {
    rows: [row],
  } = await tx.query(
    "SELECT xp, streak, streak_day, best_streak FROM myvault.player_xp WHERE user_id=$1",
    [me],
  );
  // Série encore vivante : un objectif réussi aujourd'hui ou hier.
  const last = isoDay(row.streak_day);
  const alive = last === day || last === dayBefore(day);
  return {
    day,
    ...summary(row.xp),
    streak: {
      days: alive ? row.streak : 0,
      today: last === day,
      best: row.best_streak,
      next: nextStreakReward(alive ? row.streak : 0),
    },
    objectives: rows
      .filter((r) => r.kind !== BONUS.kind)
      .map((r) => ({
        kind: r.kind,
        label: OBJECTIVES[r.kind]?.label || r.kind,
        side: OBJECTIVES[r.kind]?.side || "collection",
        target: r.target,
        progress: r.progress,
        xp: r.xp,
        done: !!r.done_at,
      })),
    bonus: (() => {
      const b = rows.find((r) => r.kind === BONUS.kind);
      return { xp: b?.xp ?? BONUS.xp, done: !!b?.done_at };
    })(),
    gained,
    levelUp: levels.after > levels.before ? levels : null,
  };
}

// Niveau, XP et objectifs du jour du compte connecté. Met à jour les
// objectifs de l'Espace Commu d'après ce que le joueur a fait aujourd'hui.
async function readLevel(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    const day = await today(tx);
    const rows = await ensureDay(tx, me, day);
    const {
      rows: [counts],
    } = await tx.query("SELECT * FROM myvault.level_commu_today()");
    const gained = [];
    for (const r of rows) {
      const o = OBJECTIVES[r.kind];
      if (o?.side === "commu" && counts)
        gained.push(
          ...(await advance(tx, me, day, rows, r.kind, counts[o.count], true)),
        );
    }
    const levels = await award(tx, me, gained);
    return state(tx, me, day, rows, gained, levels);
  });
}

// Progression d'un objectif côté collection, envoyée par l'appli.
async function addProgress(db, me, body) {
  const kind = body?.kind;
  const count = body?.count;
  if (
    typeof kind !== "string" ||
    OBJECTIVES[kind]?.side !== "collection" ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 1000
  )
    throw new HttpError(400, "Progression non valide.");
  return collectionTransaction(db, me, async (tx) => {
    const day = await today(tx);
    const rows = await ensureDay(tx, me, day);
    const gained = await advance(tx, me, day, rows, kind, count, false);
    const levels = await award(tx, me, gained);
    return state(tx, me, day, rows, gained, levels);
  });
}

// Badges de collection que l'enregistrement de la collection vient de faire
// gagner (envoyés par l'appli) : de l'XP une seule fois par badge. Le serveur
// vérifie chaque badge sur la collection enregistrée (comme le Dressing) :
// un badge que la collection ne justifie pas ne rapporte rien.
const MAX_BADGES = 40;
async function addBadges(db, me, body, priceOf) {
  const list = body?.badges;
  if (!Array.isArray(list) || !list.length || list.length > MAX_BADGES)
    throw new HttpError(400, "Badges non valides.");
  const keys = [...new Set(list.map(badgeKey))];
  if (keys.some((key) => !key)) throw new HttpError(400, "Badges non valides.");
  return collectionTransaction(db, me, async (tx) => {
    const day = await today(tx);
    const rows = await ensureDay(tx, me, day);
    const {
      rows: [snapshot],
    } = await tx.query(
      "SELECT content FROM myvault.collection_snapshots WHERE owner_id=$1",
      [me],
    );
    const source =
      typeof snapshot?.content === "string"
        ? JSON.parse(snapshot.content)
        : snapshot?.content;
    const verified = require("./reward-proof.cjs").verifiedKeys(
      keys,
      source,
      priceOf,
      0,
    );
    const gained = [];
    for (const key of verified) {
      const xp = badgeXp(key);
      const { rows: added } = await tx.query(
        "INSERT INTO myvault.level_badges(user_id,key,xp) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1",
        [me, key, xp],
      );
      if (added.length) gained.push({ kind: "badge", key, xp });
    }
    const levels = await award(tx, me, gained);
    return state(tx, me, day, rows, gained, levels);
  });
}

// Niveau d'un autre joueur (pastille de son profil), si son profil est visible.
async function playerLevel(db, me, target) {
  if (typeof target !== "string" || !/^[0-9a-f-]{36}$/i.test(target))
    throw new HttpError(400, "Joueur non valide.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.player_xp_of($1) AS xp", [target]);
    if (row?.xp == null) throw new HttpError(404, "Joueur introuvable.");
    return { level: levelOf(row.xp) };
  });
}

module.exports = {
  OBJECTIVES,
  MAX_LEVEL,
  xpForLevel,
  levelOf,
  pickObjectives,
  readLevel,
  addProgress,
  addBadges,
  playerLevel,
  streakReward,
  badgeXp,
};
