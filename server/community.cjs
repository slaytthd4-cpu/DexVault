// Communauté, brique 1 (docs/COMMUNAUTE.md) : fil d'actu des amis, réactions
// et « Coucou ! ». La sécurité par ligne de PostgreSQL (migration 014) limite
// chaque compte à ses propres nouveautés, réactions et coucous ; la lecture
// du fil passe par myvault.community_feed(), qui vérifie l'amitié et la
// visibilité de la collection. Ce module vérifie la forme des nouveautés et
// que les cartes citées sont bien dans la collection enregistrée.
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");

// Badges partagés dans le fil. « Sociable » (nombre d'amis) ne l'est jamais ;
// Trésorier et Pépite (valeur) ne sont montrés qu'aux amis qui voient la
// valeur, comme dans la collection d'un ami.
const FAMILIES = [
  "collector",
  "encyclopedist",
  "explorer",
  "completist",
  "hunter",
  "archivist",
  "treasurer",
  "wishes",
];
const SECRETS = ["perfect", "obsessed", "twins", "vintage", "nugget"];
const VALUE_BADGES = /^(f:treasurer:\d|x:nugget)$/;
const REACTIONS = ["bravo", "feu", "coeur"];
const MAX_CARDS_SHOWN = 6;
const MAX_BADGES = 20;
const POKE_COOLDOWN_HOURS = 12;
const PAGE_SIZE = 30;

const uuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const parisDay = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(date);
const unique = (list) => [...new Set(list)];

const player = (row, prefix = "") => ({
  id: row[prefix + "id"],
  displayName: row.display_name,
  handle: row.handle || null,
  avatarCardId: row.avatar_card_id || null,
});

// Clé enregistrée d'un badge reçu de l'appli, ou null s'il n'est pas partagé.
function badgeKey(badge) {
  if (!badge || typeof badge !== "object" || typeof badge.key !== "string")
    return null;
  const [kind, id, extra] = badge.key.split(":");
  if (extra !== undefined) return null;
  if (kind === "f" && FAMILIES.includes(id)) {
    const tier = badge.tier;
    return Number.isInteger(tier) && tier >= 0 && tier <= 3
      ? `f:${id}:${tier}`
      : null;
  }
  if (kind === "x" && SECRETS.includes(id)) return "x:" + id;
  // Extension complétée (badge d'extension à 100 %).
  if (kind === "s" && catalogId(id) && id.length <= 40 && badge.tier === 3)
    return "s:" + id;
  return null;
}

function cardList(value) {
  if (!Array.isArray(value)) return [];
  return unique(value.filter(catalogId)).slice(0, MAX_CARDS_SHOWN);
}

// Enregistre les nouveautés envoyées par l'appli après une modification de
// la collection. Rien n'est enregistré si la collection est privée.
async function shareNews(db, me, body, now = new Date()) {
  const cards =
    body.cards && typeof body.cards === "object" ? body.cards : null;
  const badges = Array.isArray(body.badges) ? body.badges : [];
  if (badges.length > MAX_BADGES) throw new HttpError(400, "Trop de badges.");
  const keys = unique(badges.map(badgeKey).filter(Boolean));
  let added = null;
  if (cards) {
    const count = cards.count;
    if (!Number.isSafeInteger(count) || count < 1 || count > 10000)
      throw new HttpError(400, "Nombre de cartes non valide.");
    added = {
      count,
      cards: cardList(cards.ids),
      special: cardList(cards.special),
    };
  }
  if (!added && !keys.length) return { shared: 0 };
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [profile],
    } = await tx.query(
      "SELECT collection_visibility FROM myvault.profiles WHERE user_id=$1",
      [me],
    );
    if (!profile || profile.collection_visibility === "private")
      return { shared: 0, private: true };
    const {
      rows: [snapshot],
    } = await tx.query(
      "SELECT content FROM myvault.collection_snapshots WHERE owner_id=$1",
      [me],
    );
    const content =
      typeof snapshot?.content === "string"
        ? JSON.parse(snapshot.content)
        : snapshot?.content || {};
    const owned = new Map();
    for (const card of Array.isArray(content.cards) ? content.cards : [])
      if (catalogId(card?.cardId))
        owned.set(
          card.cardId,
          (owned.get(card.cardId) || 0) +
            (Number.isSafeInteger(card.qty) && card.qty > 0 ? card.qty : 1),
        );
    let shared = 0;
    if (added) {
      // Seulement des cartes vraiment dans la collection enregistrée.
      const special = added.special.filter((id) => owned.has(id));
      const shown = unique([
        ...special,
        ...added.cards.filter((id) => owned.has(id)),
      ]);
      const copies = [...owned.values()].reduce((a, b) => a + b, 0);
      const count = Math.min(added.count, copies);
      if (count > 0) {
        const key = "cards:" + parisDay(now);
        const {
          rows: [old],
        } = await tx.query(
          "SELECT data FROM myvault.activities WHERE user_id=$1 AND kind='cards' AND key=$2",
          [me, key],
        );
        const before = old?.data || {};
        const keepSpecial = unique([
          ...special,
          ...(before.special || []),
        ]).slice(0, MAX_CARDS_SHOWN);
        const data = {
          count: Math.min(100000, (before.count || 0) + count),
          special: keepSpecial,
          cards: unique([...keepSpecial, ...shown, ...(before.cards || [])])
            .filter((id) => owned.has(id))
            .slice(0, MAX_CARDS_SHOWN),
        };
        await tx.query(
          `INSERT INTO myvault.activities(user_id,kind,key,data) VALUES ($1,'cards',$2,$3::jsonb)
          ON CONFLICT (user_id,kind,key) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`,
          [me, key, JSON.stringify(data)],
        );
        shared++;
      }
    }
    for (const key of keys) {
      // Extension complétée : au moins une carte de cette extension.
      if (
        key.startsWith("s:") &&
        ![...owned.keys()].some((id) => id.startsWith(key.slice(2) + "-"))
      )
        continue;
      const { rows } = await tx.query(
        `INSERT INTO myvault.activities(user_id,kind,key) VALUES ($1,'badge',$2)
        ON CONFLICT (user_id,kind,key) DO NOTHING RETURNING 1`,
        [me, key],
      );
      shared += rows.length;
    }
    return { shared };
  });
}

async function readFeed(db, me, before) {
  let limit = new Date();
  if (before !== undefined) {
    limit = new Date(before);
    if (typeof before !== "string" || !Number.isFinite(limit.getTime()))
      throw new HttpError(400, "Date non valide.");
  }
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT * FROM myvault.community_feed($1, $2)",
      [limit.toISOString(), PAGE_SIZE],
    );
    const items = rows
      .filter(
        (r) => r.user_id === me || r.show_value || !VALUE_BADGES.test(r.key),
      )
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        key: r.key,
        data: r.data || {},
        at: r.at,
        mine: r.user_id === me,
        author: {
          id: r.user_id,
          displayName: r.display_name,
          handle: r.handle || null,
          avatarCardId: r.avatar_card_id || null,
        },
        reactions: r.reactions || {},
        myReaction: r.mine || null,
        ...(r.user_id === me ? { reactors: r.reactors || [] } : {}),
      }));
    const result = {
      items,
      more: rows.length === PAGE_SIZE,
      next: rows.length
        ? new Date(rows[rows.length - 1].at).toISOString()
        : null,
    };
    // Première page : coucous reçus (14 derniers jours, amis actuels) et amis
    // à qui l'on a déjà fait coucou récemment.
    if (before === undefined) {
      const { rows: pokes } = await tx.query(
        `SELECT p.id AS poke_id, p.created_at, p.from_id AS id, u.display_name,
          pr.handle, pr.avatar_card_id
        FROM myvault.pokes p
        JOIN myvault.users u ON u.id = p.from_id
        LEFT JOIN myvault.profiles pr ON pr.user_id = p.from_id
        WHERE p.to_id = $1 AND p.created_at > now() - interval '14 days'
          AND myvault.are_friends(p.from_id, $1)
        ORDER BY p.created_at DESC LIMIT 20`,
        [me],
      );
      const { rows: sent } = await tx.query(
        `SELECT DISTINCT to_id FROM myvault.pokes
        WHERE from_id=$1 AND created_at > now() - make_interval(hours => $2)`,
        [me, POKE_COOLDOWN_HOURS],
      );
      const {
        rows: [profile],
      } = await tx.query(
        "SELECT collection_visibility FROM myvault.profiles WHERE user_id=$1",
        [me],
      );
      result.pokes = pokes.map((p) => ({
        id: p.poke_id,
        at: p.created_at,
        from: player(p),
      }));
      result.pokedRecently = sent.map((r) => r.to_id);
      result.sharing = !!profile && profile.collection_visibility !== "private";
    }
    return result;
  });
}

async function react(db, me, body) {
  if (!uuid(body.id)) throw new HttpError(400, "Nouveauté inconnue.");
  const reaction = body.reaction ?? null;
  if (reaction !== null && !REACTIONS.includes(reaction))
    throw new HttpError(400, "Réaction non valide.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [visible],
    } = await tx.query("SELECT myvault.activity_visible($1) AS ok", [body.id]);
    if (!visible?.ok)
      throw new HttpError(404, "Cette nouveauté n’est plus visible.");
    if (reaction === null)
      await tx.query(
        "DELETE FROM myvault.activity_reactions WHERE activity_id=$1 AND user_id=$2",
        [body.id, me],
      );
    else
      await tx.query(
        `INSERT INTO myvault.activity_reactions(activity_id,user_id,reaction) VALUES ($1,$2,$3)
        ON CONFLICT (activity_id,user_id) DO UPDATE SET reaction=EXCLUDED.reaction, created_at=now()`,
        [body.id, me, reaction],
      );
    return { reaction };
  });
}

// Retire une de ses nouveautés du fil (et ses réactions).
async function forget(db, me, body) {
  if (!uuid(body.id)) throw new HttpError(400, "Nouveauté inconnue.");
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      "DELETE FROM myvault.activities WHERE id=$1 AND user_id=$2 RETURNING 1",
      [body.id, me],
    );
    if (!rows.length)
      throw new HttpError(404, "Cette nouveauté n’existe plus.");
    return { status: "removed" };
  });
}

// « Coucou ! » à un ami : au plus un toutes les 12 heures par ami.
async function poke(db, me, body) {
  if (!uuid(body.id) || body.id === me)
    throw new HttpError(400, "Joueur inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [friend],
    } = await tx.query("SELECT myvault.are_friends($1,$2) AS ok", [
      me,
      body.id,
    ]);
    if (!friend?.ok)
      throw new HttpError(404, "Vous ne vous suivez pas (ou plus).");
    const { rows: recent } = await tx.query(
      `SELECT 1 FROM myvault.pokes WHERE from_id=$1 AND to_id=$2
      AND created_at > now() - make_interval(hours => $3)`,
      [me, body.id, POKE_COOLDOWN_HOURS],
    );
    if (recent.length)
      throw new HttpError(
        409,
        "Tu lui as déjà fait coucou. Réessaie un peu plus tard !",
      );
    await tx.query(
      "DELETE FROM myvault.pokes WHERE from_id=$1 AND created_at < now() - interval '30 days'",
      [me],
    );
    await tx.query("INSERT INTO myvault.pokes(from_id,to_id) VALUES ($1,$2)", [
      me,
      body.id,
    ]);
    return { status: "sent", notify: { to: body.id } };
  });
}

function pokeMessage(sender) {
  return {
    type: "abonnes",
    from: sender.displayName || "Un abonné",
    title: "Coucou ! 👋",
    many: "te font coucou sur DexVault.",
    body: `${sender.displayName || "Un abonné"} te fait coucou sur DexVault.`,
    url: "/?vue=communaute",
    tag: "coucou",
  };
}

module.exports = {
  shareNews,
  readFeed,
  react,
  forget,
  poke,
  pokeMessage,
  badgeKey,
  REACTIONS,
  POKE_COOLDOWN_HOURS,
};
