// Amis : demandes par pseudo exact, réponses, retrait, blocage.
// La sécurité par ligne de PostgreSQL (migration 008) limite chaque compte à
// ses propres demandes et blocages ; ce module ne fait qu'appliquer les règles
// du parcours (pas de doublon, limites, demande croisée acceptée d'office).
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");

const MAX_FRIENDS = 300; // amitiés et demandes, tous sens confondus
const MAX_PENDING_SENT = 50;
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

async function listFriends(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      `SELECT o.other_id, f.status, f.requester_id = $1 AS sent,
        f.created_at, f.accepted_at, u.display_name, p.handle, p.avatar_card_id,
        p.collection_visibility IN ('friends', 'link') AS shared
      FROM myvault.friendships f
      CROSS JOIN LATERAL (SELECT CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END AS other_id) o
      JOIN myvault.users u ON u.id = o.other_id
      LEFT JOIN myvault.profiles p ON p.user_id = o.other_id
      WHERE $1 IN (f.requester_id, f.addressee_id)
      ORDER BY lower(u.display_name), o.other_id`,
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
      friends: rows
        .filter((r) => r.status === "accepted")
        .map((r) => ({
          ...player(r),
          since: r.accepted_at,
          shared: r.shared === true,
        })),
      incoming: rows
        .filter((r) => r.status === "pending" && !r.sent)
        .map((r) => ({ ...player(r), at: r.created_at })),
      outgoing: rows
        .filter((r) => r.status === "pending" && r.sent)
        .map((r) => ({ ...player(r), at: r.created_at })),
      blocked: blocked.map(player),
    };
  });
}

async function requestFriend(db, me, body) {
  const wanted =
    typeof body.handle === "string"
      ? body.handle.trim().replace(/^@/, "").toLowerCase()
      : "";
  if (!/^[a-z0-9_]{3,20}$/.test(wanted))
    throw new HttpError(400, "Indique le pseudo exact du joueur.");
  try {
    return await collectionTransaction(db, me, async (tx) => {
      const {
        rows: [mine],
      } = await tx.query(
        "SELECT handle FROM myvault.profiles WHERE user_id=$1",
        [me],
      );
      if (!mine?.handle)
        throw new HttpError(
          400,
          "Choisis d’abord ton pseudo (⚙ → Modifier mon profil) : c’est lui que les autres joueurs verront.",
        );
      if (mine.handle === wanted)
        throw new HttpError(400, "C’est ton propre pseudo.");
      const {
        rows: [found],
      } = await tx.query("SELECT user_id FROM myvault.find_player($1)", [
        wanted,
      ]);
      if (!found) throw new HttpError(404, "Aucun joueur n’a ce pseudo.");
      const other = found.user_id;
      const {
        rows: [link],
      } = await tx.query(
        `SELECT requester_id, status FROM myvault.friendships
        WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)`,
        [me, other],
      );
      if (link?.status === "accepted")
        throw new HttpError(409, "Vous vous suivez déjà.");
      if (link && link.requester_id === me)
        throw new HttpError(409, "Ta demande est déjà envoyée.");
      if (link) {
        // Il t'avait déjà demandé : les deux sont d'accord, vous êtes amis.
        await tx.query(
          "UPDATE myvault.friendships SET status='accepted', accepted_at=now() WHERE requester_id=$2 AND addressee_id=$1",
          [me, other],
        );
        return { status: "accepted", notify: { to: other, kind: "accepted" } };
      }
      const {
        rows: [counts],
      } = await tx.query(
        `SELECT count(*)::int AS total,
          count(*) FILTER (WHERE requester_id=$1 AND status='pending')::int AS sent
        FROM myvault.friendships WHERE $1 IN (requester_id, addressee_id)`,
        [me],
      );
      if (counts.total >= MAX_FRIENDS)
        throw new HttpError(409, "Tu as atteint le nombre maximum d’abonnés.");
      if (counts.sent >= MAX_PENDING_SENT)
        throw new HttpError(
          409,
          "Trop de demandes en attente. Attends qu’on te réponde.",
        );
      await tx.query(
        "INSERT INTO myvault.friendships(requester_id,addressee_id) VALUES ($1,$2)",
        [me, other],
      );
      return { status: "pending", notify: { to: other, kind: "request" } };
    });
  } catch (e) {
    if (e.code === "23505")
      throw new HttpError(409, "Une demande existe déjà avec ce joueur.");
    throw e;
  }
}

async function respondFriend(db, me, body) {
  const other = playerId(body.id);
  if (typeof body.accept !== "boolean")
    throw new HttpError(400, "Réponse non valide.");
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = body.accept
      ? await tx.query(
          "UPDATE myvault.friendships SET status='accepted', accepted_at=now() WHERE requester_id=$2 AND addressee_id=$1 AND status='pending' RETURNING 1",
          [me, other],
        )
      : await tx.query(
          "DELETE FROM myvault.friendships WHERE requester_id=$2 AND addressee_id=$1 AND status='pending' RETURNING 1",
          [me, other],
        );
    if (!rows.length) throw new HttpError(404, "Cette demande n’existe plus.");
    return body.accept
      ? { status: "accepted", notify: { to: other, kind: "accepted" } }
      : { status: "declined" };
  });
}

// Retirer un ami, ou annuler une demande envoyée.
async function removeFriend(db, me, body) {
  const other = playerId(body.id);
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      `DELETE FROM myvault.friendships
      WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)
      RETURNING 1`,
      [me, other],
    );
    if (!rows.length) throw new HttpError(404, "Ce lien n’existe plus.");
    return { status: "removed" };
  });
}

// Bloquer : retire le lien éventuel ; il ne pourra plus te trouver ni te
// demander en ami, et tu ne le verras plus dans tes recherches.
async function blockPlayer(db, me, body) {
  const other = playerId(body.id);
  if (other === me) throw new HttpError(400, "Joueur inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    const { rows: link } = await tx.query(
      `DELETE FROM myvault.friendships
      WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)
      RETURNING 1`,
      [me, other],
    );
    // On ne peut bloquer qu'un joueur avec qui on avait un lien.
    if (!link.length) throw new HttpError(404, "Ce lien n’existe plus.");
    await tx.query(
      "INSERT INTO myvault.blocks(blocker_id,blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [me, other],
    );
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

// Collection d'un ami, en lecture seule : seulement les cartes (carte du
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
      `SELECT o.other_id, u.display_name, p.handle, p.avatar_card_id, p.showcase
      FROM myvault.friendships f
      CROSS JOIN LATERAL (SELECT $2::uuid AS other_id) o
      JOIN myvault.users u ON u.id = o.other_id
      LEFT JOIN myvault.profiles p ON p.user_id = o.other_id
      WHERE f.status = 'accepted'
        AND ((f.requester_id=$1 AND f.addressee_id=$2) OR (f.requester_id=$2 AND f.addressee_id=$1))`,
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
  requestFriend,
  respondFriend,
  removeFriend,
  blockPlayer,
  unblockPlayer,
  MAX_FRIENDS,
  MAX_PENDING_SENT,
};
