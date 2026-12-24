// Profils publics (docs/COMMUNAUTE.md, « Brique Profils publics », migration
// 017) : bio, Pokémon préféré, carte Graal, vitrine, bannière, « Qui peut voir
// mon profil ? » et abonnements. La base décide qui voit quoi
// (myvault.profile_visible, player_profile, public_profile) et calcule les
// chiffres de la collection ; ce module vérifie la forme des réglages.
const fs = require("node:fs");
const path = require("node:path");
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { containsLink, communityName } = require("./community-text.cjs");
const { readPhotos } = require("./post-photos.cjs");
const { LEGEND_DECORS, hasReward, ownsBoosterTheme } = require("./rewards.cjs");
const {
  accountProfile,
  profileIdentity,
  writeProfileName,
} = require("./profile.cjs");

// Décors DexVault proposés en bannière (dist/img/entetes, jour et nuit).
const { BOOSTER_THEMES } = require("./boosters.cjs");
const BANNERS = [
  "jardin",
  "hall",
  "catalogue",
  "badges",
  "classeurs",
  "souhaits",
  "statistiques",
  "compte-salon",
  "illustrateurs",
  "doubles",
];
const VISIBILITIES = ["friends", "players", "public"];
const MAX_BIO = 160;
const MAX_POKEMON = 30;
const MAX_SHOWCASE = 6;
const MAX_FOLLOWING = 2000;

const uuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const handleOf = (value) =>
  typeof value === "string" && /^@?[A-Za-z0-9_]{3,20}$/.test(value.trim())
    ? value.trim().replace(/^@/, "").toLowerCase()
    : null;
const notVisible = () =>
  new HttpError(404, "Ce profil n’existe pas ou n’est pas visible.");

// Ligne de myvault.player_card → profil envoyé à l'appli.
function playerCard(row, me = null) {
  const mine = !!me && row.user_id === me;
  return {
    id: row.user_id,
    displayName: communityName(row.display_name, row.handle),
    handle: row.handle || null,
    avatarCardId: row.avatar_card_id || null,
    bio: row.bio || "",
    favoritePokemon: row.favorite_pokemon || "",
    grailCardId: row.grail_card_id || null,
    showcaseCards: Array.isArray(row.showcase_cards) ? row.showcase_cards : [],
    badges: Array.isArray(row.showcase) ? row.showcase : [],
    banner:
      BANNERS.includes(row.banner) ||
      row.banner === "dexvault" ||
      BOOSTER_THEMES.includes(row.banner) ||
      Object.hasOwn(LEGEND_DECORS, row.banner)
        ? row.banner
        : BANNERS[0],
    memberSince: row.member_since,
    followers: row.followers || 0,
    following: row.following || 0,
    iFollow: row.i_follow === true,
    friends: row.friends === true,
    mine,
    ...(mine ? { visibility: row.profile_visibility } : {}),
    collection: row.collection_open
      ? {
          copies: row.copies || 0,
          doubles: row.doubles || 0,
          sets: row.sets || 0,
          wishes: row.wishes || 0,
          value: row.value_cents == null ? null : Number(row.value_cents) / 100,
        }
      : null,
  };
}

// Profil d'un joueur (« me » : le sien), pour le compte connecté.
async function readPlayer(db, me, wanted) {
  const handle = wanted === "me" ? null : handleOf(wanted);
  if (wanted !== "me" && !handle) throw notVisible();
  return collectionTransaction(db, me, async (tx) => {
    let id = me;
    if (handle) {
      const {
        rows: [found],
      } = await tx.query("SELECT myvault.player_by_handle($1) AS id", [handle]);
      id = found?.id;
    }
    if (!id) throw notVisible();
    const {
      rows: [row],
    } = await tx.query("SELECT * FROM myvault.player_profile($1)", [id]);
    if (!row) throw notVisible();
    return playerCard(row, me);
  });
}

function cleanText(value, max, label) {
  if (value == null) return "";
  if (typeof value !== "string")
    throw new HttpError(400, label + " non valide.");
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length > max)
    throw new HttpError(400, `${label} : ${max} caractères au plus.`);
  if (containsLink(text))
    throw new HttpError(
      400,
      "Les adresses de sites ne sont pas acceptées sur le profil.",
    );
  return text;
}

// Réglages du profil public (Modifier mon profil).
async function savePlayer(db, me, body) {
  const bio = cleanText(body.bio, MAX_BIO, "Bio");
  const pokemon = cleanText(
    body.favoritePokemon,
    MAX_POKEMON,
    "Pokémon préféré",
  );
  const grail =
    body.grailCardId == null || body.grailCardId === ""
      ? null
      : body.grailCardId;
  if (grail !== null && !catalogId(grail))
    throw new HttpError(400, "Carte Graal non valide.");
  const showcase = body.showcaseCards ?? [];
  if (
    !Array.isArray(showcase) ||
    showcase.length > MAX_SHOWCASE ||
    new Set(showcase).size !== showcase.length ||
    !showcase.every(catalogId)
  )
    throw new HttpError(
      400,
      `Vitrine non valide (${MAX_SHOWCASE} cartes au plus).`,
    );
  // Décor légendaire (Dressing) : seulement s'il est gagné (vérifié plus bas).
  const legend = Object.hasOwn(LEGEND_DECORS, String(body.banner));
  const booster = BOOSTER_THEMES.includes(body.banner);
  const keepTheme = body.keepTheme === true;
  if (
    !keepTheme &&
    body.banner !== "dexvault" &&
    !booster &&
    !BANNERS.includes(body.banner) &&
    !legend
  )
    throw new HttpError(400, "Bannière non valide.");
  if (!VISIBILITIES.includes(body.visibility))
    throw new HttpError(
      400,
      "Réglage « Qui peut voir mon profil ? » non valide.",
    );
  const identity =
    body.identity === undefined ? null : profileIdentity(body.identity);
  if (identity && !identity.pseudo)
    throw new HttpError(400, "Choisis un pseudo.");
  try {
    return await collectionTransaction(db, me, async (tx) => {
      if (
        !keepTheme &&
        ((booster && !(await ownsBoosterTheme(tx, me, body.banner))) ||
          (legend && !(await hasReward(tx, me, "decor:" + body.banner))))
      )
        throw new HttpError(400, "Bannière non valide.");
      const params = [
        me,
        bio,
        pokemon,
        grail,
        showcase,
        keepTheme ? null : body.banner,
        body.visibility,
      ];
      const user = identity
        ? await writeProfileName(tx, me, identity.name)
        : null;
      if (identity) params.push(identity.pseudo, identity.avatar);
      // Les réglages de collection, de valeur et de badges sont conservés en base.
      const {
        rows: [saved],
      } = await tx.query(
        `UPDATE myvault.profiles SET bio=$2, favorite_pokemon=$3, grail_card_id=$4,
          showcase_cards=$5::text[], banner=COALESCE($6,banner), profile_visibility=$7, updated_at=now()
          ${identity ? ", handle=$8, avatar_card_id=$9" : ""}
        WHERE user_id=$1${identity ? "" : " AND handle IS NOT NULL"}
        RETURNING handle,avatar_card_id,collection_visibility,show_value,showcase`,
        params,
      );
      if (!saved)
        throw new HttpError(
          400,
          "Choisis d’abord ton pseudo (⚙ → Modifier mon profil).",
        );
      const {
        rows: [row],
      } = await tx.query("SELECT * FROM myvault.player_profile($1)", [me]);
      const player = playerCard(row, me);
      return identity
        ? { player, profile: accountProfile(user, saved) }
        : player;
    });
  } catch (e) {
    if (identity && e.code === "23505")
      throw new HttpError(409, "Ce pseudo est déjà pris. Choisis-en un autre.");
    if (identity && e.code === "22023")
      throw new HttpError(400, "Avatar non valide.");
    throw e;
  }
}

// Photo de profil importée de la galerie (migration 034) : JPEG redessiné par
// le navigateur, infos cachées effacées ici, puis enregistrée et mise en
// avatar dans la même transaction. Rend l'avatar « photo-<jeton> ».
async function saveAvatarPhoto(db, me, body) {
  const [photo] = readPhotos([body.photo], 1);
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.avatar_photo_set($1) AS avatar", [
      photo,
    ]);
    await tx.query(
      `INSERT INTO myvault.profiles(user_id,avatar_card_id) VALUES ($1,$2)
      ON CONFLICT (user_id) DO UPDATE SET avatar_card_id=EXCLUDED.avatar_card_id, updated_at=now()`,
      [me, row.avatar],
    );
    return { avatarCardId: row.avatar };
  });
}

// Octets d'une photo de profil (null si elle ne sert plus d'avatar, ou si le
// lecteur sans compte regarde un profil qui n'est pas « Tout le monde »).
async function avatarPhoto(db, me, token) {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  return collectionTransaction(db, me || "", async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.avatar_photo_bytes($1) AS photo", [
      token,
    ]);
    return row?.photo || null;
  });
}

// Suivre un joueur : par son identifiant (profil, listes, publications) ou
// par son @pseudo exact (même si son profil est réservé à ses abonnés : il
// pourra te suivre en retour). Il faut avoir un pseudo. `notify` : le joueur
// suivi est prévenu sur son téléphone (« veut te suivre », ou « vous vous
// suivez » quand il te suivait déjà).
async function follow(db, me, body) {
  const handle = body.id == null ? handleOf(body.handle) : null;
  if (body.id == null ? !handle : !uuid(body.id) || body.id === me)
    throw new HttpError(400, "Joueur inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [mine],
    } = await tx.query(
      `SELECT p.handle, (SELECT count(*)::int FROM myvault.follows f
        WHERE f.follower_id = $1) AS following
      FROM myvault.profiles p WHERE p.user_id = $1`,
      [me],
    );
    if (!mine?.handle)
      throw new HttpError(
        400,
        "Choisis d’abord ton pseudo (⚙ → Modifier mon profil).",
      );
    let target = body.id;
    if (handle) {
      if (handle === mine.handle)
        throw new HttpError(400, "C’est ton propre pseudo.");
      const {
        rows: [found],
      } = await tx.query("SELECT user_id FROM myvault.find_player($1)", [
        handle,
      ]);
      if (!found) throw new HttpError(404, "Aucun joueur n’a ce pseudo.");
      target = found.user_id;
    }
    if (mine.following >= MAX_FOLLOWING)
      throw new HttpError(
        409,
        `Tu suis déjà ${MAX_FOLLOWING} joueurs : c’est le maximum.`,
      );
    let added;
    try {
      const { rows } = await tx.query(
        `INSERT INTO myvault.follows(follower_id,followed_id) VALUES ($1,$2)
        ON CONFLICT DO NOTHING RETURNING 1`,
        [me, target],
      );
      added = rows.length > 0;
    } catch (e) {
      // rls : le site dira « compte suspendu » si c'est le cas.
      if (e.code === "42501") throw Object.assign(notVisible(), { rls: true });
      throw e;
    }
    const {
      rows: [link],
    } = await tx.query("SELECT myvault.are_friends($1,$2) AS mutual", [
      me,
      target,
    ]);
    const mutual = link?.mutual === true;
    return {
      following: true,
      mutual,
      id: target,
      ...(added
        ? { notify: { to: target, kind: mutual ? "accepted" : "request" } }
        : {}),
    };
  });
}

// Abonnés (« abonnes ») ou abonnements (« abonnements ») d'un profil que le
// compte connecté peut voir (« me » : le sien).
const LISTS = { abonnes: "followers", abonnements: "following" };
async function followList(db, me, wanted, list) {
  const handle = wanted === "me" ? null : handleOf(wanted);
  if ((wanted !== "me" && !handle) || !LISTS[list]) throw notVisible();
  return collectionTransaction(db, me, async (tx) => {
    let id = me;
    if (handle) {
      const {
        rows: [found],
      } = await tx.query("SELECT myvault.player_by_handle($1) AS id", [handle]);
      id = found?.id;
    }
    if (!id) throw notVisible();
    const {
      rows: [visible],
    } = await tx.query("SELECT myvault.profile_visible($1) AS ok", [id]);
    if (!visible?.ok) throw notVisible();
    const { rows } = await tx.query(
      "SELECT * FROM myvault.follow_list($1,$2)",
      [id, LISTS[list]],
    );
    return {
      players: rows.map((r) => ({
        id: r.user_id,
        displayName: communityName(r.display_name, r.handle),
        handle: r.handle,
        avatarCardId: r.avatar_card_id || null,
        mine: r.user_id === me,
        iFollow: r.i_follow === true,
        followsMe: r.follows_me === true,
      })),
    };
  });
}

// Ne plus suivre, ou retirer un abonné (« remove »).
async function unfollow(db, me, body) {
  if (!uuid(body.id)) throw new HttpError(400, "Joueur inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    await tx.query(
      body.remove === true
        ? "DELETE FROM myvault.follows WHERE follower_id=$2 AND followed_id=$1"
        : "DELETE FROM myvault.follows WHERE follower_id=$1 AND followed_id=$2",
      [me, body.id],
    );
    return { following: false };
  });
}

// Bloquer un joueur dont on voit le profil : plus d'abonnement entre vous.
async function block(db, me, body) {
  if (!uuid(body.id) || body.id === me)
    throw new HttpError(400, "Joueur inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [visible],
    } = await tx.query("SELECT myvault.profile_visible($1) AS ok", [body.id]);
    if (!visible?.ok) throw notVisible();
    await blockPlayer(tx, me, body.id);
    return { status: "blocked" };
  });
}

// À appeler après avoir vérifié que le joueur est visible ou lié.
async function blockPlayer(tx, me, target) {
  await tx.query(
    `DELETE FROM myvault.follows
      WHERE (follower_id=$1 AND followed_id=$2) OR (follower_id=$2 AND followed_id=$1)`,
    [me, target],
  );
  await tx.query(
    "INSERT INTO myvault.blocks(blocker_id,blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
    [me, target],
  );
}

// Profil « Tout le monde », pour la page publique /@pseudo (sans compte).
async function publicPlayer(db, wanted, viewer = null) {
  const handle = handleOf(wanted);
  if (!handle) return null;
  const {
    rows: [row],
  } = await collectionTransaction(db, viewer || "", (tx) =>
    tx.query("SELECT * FROM myvault.public_profile($1)", [handle]),
  );
  return row ? playerCard(row) : null;
}

// Petite et grande image d'une carte : TCGdex, ou TCGplayer (cartes japonaises).
// Même règle que cardImage() de dist/js/catalog/images.js.
function cardImages(c) {
  if (c.imageUnavailable) return { image: null, large: null };
  if (c.image)
    return { image: c.image + "/low.webp", large: c.image + "/high.webp" };
  if (c.tcg) {
    const base = `https://tcgplayer-cdn.tcgplayer.com/product/${c.tcg}_in_`;
    return { image: base + "400x400.jpg", large: base + "1000x1000.jpg" };
  }
  return { image: c.scanUrl || null, large: c.scanUrl || null };
}

// Nom et images des cartes du catalogue, pour la page publique (lu une fois).
let catalogCache = null;
function catalogCard(id) {
  if (!catalogCache) {
    catalogCache = new Map();
    try {
      const file = path.join(__dirname, "../dist/data/catalog.json");
      for (const c of JSON.parse(fs.readFileSync(file, "utf8")).cards || [])
        catalogCache.set(c.id, {
          name: c.name,
          setName: c.setName,
          ...cardImages(c),
        });
    } catch {
      // Sans catalogue, la page publique s'affiche sans images.
    }
  }
  return catalogCache.get(id) || null;
}

module.exports = {
  readPlayer,
  savePlayer,
  saveAvatarPhoto,
  avatarPhoto,
  follow,
  followList,
  unfollow,
  block,
  blockPlayer,
  publicPlayer,
  playerCard,
  catalogCard,
  BANNERS,
  VISIBILITIES,
};
