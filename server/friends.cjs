// Abonnés réciproques (deux joueurs qui se suivent, docs/COMMUNAUTE.md) :
// leur liste, le blocage et la collection en lecture seule. Suivre, ne plus
// suivre et les listes complètes d'abonnés sont dans server/players.cjs ; la
// sécurité par ligne de PostgreSQL limite chaque compte à ses propres
// abonnements et blocages.
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { blockPlayer: blockLinked } = require("./players.cjs");

const uuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

function playerId(value) {
  if (!uuid(value)) throw new HttpError(400, "Joueur inconnu.");
  return value;
}

// Ce que l'on montre d'un autre joueur : jamais son e-mail ni ses réglages.
const player = (row) => ({
  id: row.other_id,
  displayName: row.display_name,
  handle: row.handle || null,
  avatarCardId: row.avatar_card_id || null,
});

// Abonnés réciproques (« Vous vous suivez ») et comptes bloqués.
async function listFriends(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      `SELECT f.followed_id AS other_id, greatest(f.created_at, back.created_at) AS since,
        u.display_name, p.handle, p.avatar_card_id,
        p.collection_visibility IN ('friends', 'link') AS shared
      FROM myvault.follows f
      JOIN myvault.follows back ON back.follower_id = f.followed_id AND back.followed_id = $1
      JOIN myvault.users u ON u.id = f.followed_id
      LEFT JOIN myvault.profiles p ON p.user_id = f.followed_id
      WHERE f.follower_id = $1
      ORDER BY lower(u.display_name), f.followed_id`,
      [me],
    );
    const { rows: blocked } = await tx.query(
      `SELECT b.blocked_id AS other_id, u.display_name, p.handle, p.avatar_card_id
      FROM myvault.blocks b
      JOIN myvault.users u ON u.id = b.blocked_id
      LEFT JOIN myvault.profiles p ON p.user_id = b.blocked_id
      WHERE b.blocker_id = $1
      ORDER BY b.created_at DESC`,
      [me],
    );
    return {
      friends: rows.map((r) => ({
        ...player(r),
        since: r.since,
        shared: r.shared === true,
      })),
      blocked: blocked.map(player),
    };
  });
}

// Bloquer un abonné ou un abonnement : plus aucun lien entre vous ; il ne
// pourra plus te trouver ni te suivre, et tu ne le verras plus.
async function blockPlayer(db, me, body) {
  const other = playerId(body.id);
  if (other === me) throw new HttpError(400, "Joueur inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    const { rows: link } = await tx.query(
      `SELECT 1 FROM myvault.follows
      WHERE (follower_id=$1 AND followed_id=$2) OR (follower_id=$2 AND followed_id=$1)`,
      [me, other],
    );
    // Sans lien, on bloque depuis son profil (/api/players/block).
    if (!link.length) throw new HttpError(404, "Ce lien n’existe plus.");
    await blockLinked(tx, me, other);
    return { status: "blocked" };
  });
}

async function unblockPlayer(db, me, body) {
  const other = playerId(body.id);
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      "DELETE FROM myvault.blocks WHERE blocker_id=$1 AND blocked_id=$2 RETURNING 1",
      [me, other],
    );
    if (!rows.length) throw new HttpError(404, "Ce joueur n’est pas bloqué.");
    return { status: "unblocked" };
  });
}

// Collection d'un abonné réciproque, en lecture seule : seulement les cartes (carte du
// catalogue, version, quantité), les classeurs (nom, décor, pages et cases) et les listes de souhaits. Jamais les prix d'achat, valeurs
// saisies, notes, provenance, état ou dates, ni les cartes manuelles.
const variantText = (v) =>
  typeof v === "string" && v.trim() && v.length <= 120 ? v.trim() : "";
function publicCollection(content) {
  const cards = new Map();
  for (const card of Array.isArray(content.cards) ? content.cards : []) {
    if (!catalogId(card?.cardId)) continue;
    const variant = variantText(card.variant);
    const key = card.cardId + "|" + variant.toLocaleLowerCase("fr");
    const entry = cards.get(key) || { cardId: card.cardId, variant, qty: 0 };
    entry.qty += Number.isSafeInteger(card.qty) && card.qty > 0 ? card.qty : 1;
    cards.set(key, entry);
  }
  const binders = (Array.isArray(content.binders) ? content.binders : []).map(
    (b) => ({
      name: String(b?.name || "Classeur").slice(0, 70),
      icon: typeof b?.icon === "string" ? b.icon.slice(0, 32) : null,
      cover:
        b?.cover && typeof b.cover === "object"
          ? {
              color: String(b.cover.color || "").slice(0, 32),
              pattern: String(b.cover.pattern || "").slice(0, 32),
              ...(typeof b.cover.art === "string" && {
                art: b.cover.art.slice(0, 32),
              }),
              ...(b.cover.fond === true && { fond: true }),
            }
          : null,
      // Mise en page du classeur : case vide, carte rangée ou place réservée.
      pageSize: b?.pageSize === 12 ? 12 : 9,
      pageCount: Math.min(5000, Math.max(1, Number(b?.pageCount) || 1)),
      slots: (Array.isArray(b?.slots) ? b.slots : [])
        .slice(
          0,
          (b?.pageSize === 12 ? 12 : 9) *
            Math.min(5000, Math.max(1, Number(b?.pageCount) || 1)),
        )
        .map((slot) =>
          slot && catalogId(slot.cardId)
            ? slot.reserved === true
              ? { cardId: slot.cardId, reserved: true }
              : { cardId: slot.cardId }
            : null,
        ),
    }),
  );
  const wishes = (Array.isArray(content.wishes) ? content.wishes : []).map(
    (l) => ({
      name: String(l?.name || "Souhaits").slice(0, 70),
      cards: (Array.isArray(l?.entries) ? l.entries : [])
        .map((e) => e?.cardId)
        .filter(catalogId),
    }),
  );
  return { cards: [...cards.values()], binders, wishes };
}

async function friendCollection(db, me, friendId) {
  const other = playerId(friendId);
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query(
      `SELECT $2::uuid AS other_id, u.display_name, p.handle, p.avatar_card_id, p.showcase
      FROM myvault.users u
      LEFT JOIN myvault.profiles p ON p.user_id = u.id
      WHERE u.id = $2 AND myvault.are_friends($1, $2)`,
      [me, other],
    );
    if (!row) throw new HttpError(404, "Vous ne vous suivez pas (ou plus).");
    const {
      rows: [shared],
    } = await tx.query(
      "SELECT content, show_value FROM myvault.friend_collection($1)",
      [other],
    );
    if (!shared)
      throw new HttpError(
        403,
        `${row.display_name} n’a pas encore ouvert sa collection à ses abonnés.`,
      );
    return {
      player: {
        ...player(row),
        showcase: Array.isArray(row.showcase) ? row.showcase : [],
      },
      showValue: shared.show_value === true,
      ...publicCollection(
        typeof shared.content === "string"
          ? JSON.parse(shared.content)
          : shared.content || {},
      ),
    };
  });
}

module.exports = {
  friendCollection,
  publicCollection,
  listFriends,
  blockPlayer,
  unblockPlayer,
};
