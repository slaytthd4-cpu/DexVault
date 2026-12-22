// Messagerie (docs/COMMUNAUTE.md, « Brique Messagerie ») : conversations
// privées entre deux joueurs, texte, cartes du catalogue et publications du
// Fil (« Envoyer à… »), demandes de message pour les inconnus, blocage et
// signalement.
//
// La sécurité par ligne de PostgreSQL (migration 015) limite chaque compte à
// ses conversations et vérifie chaque envoi (myvault.can_send : blocage,
// réglage « Qui peut m'écrire ? », demande en attente). Ce module vérifie la
// forme des messages (longueur, carte, pas de lien) et applique les limites
// du parcours (demandes en attente, messages lisibles).
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { blockPlayer } = require("./players.cjs");

const MAX_LENGTH = 1000;
const MAX_PENDING_REQUESTS = 20;
// « Envoyer à… » : une publication à plusieurs joueurs à la fois.
const MAX_SHARE = 15;
const PAGE_SIZE = 50;
// « En ligne » : venu il y a moins de 3 minutes (le site se signale chaque
// minute quand il est à l'écran).
const ONLINE_MS = 3 * 60 * 1000;
const isOnline = (at) =>
  !!at && Date.now() - new Date(at).getTime() < ONLINE_MS;
const SETTINGS = ["everyone", "friends", "nobody"];
const REASONS = {
  harcelement: "Insulte ou harcèlement",
  arnaque: "Arnaque",
  choquant: "Contenu choquant",
  spam: "Spam",
  autre: "Autre",
};
// Adresses de sites : refusées (pas d'arnaque par lien). Seulement les fins
// d'adresse qui ne ressemblent pas à un mot français (« Merci.ca marche »
// passe). Le texte n'est jamais transformé en lien à l'affichage.
const LINK =
  /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(com|fr|net|org|io|gg|biz|xyz|shop|link|online|store|ru|cn|tk)\b)/i;

const uuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const refused = () =>
  new HttpError(403, "Ce joueur ne reçoit pas de messages pour l’instant.");

function conversationId(value) {
  if (!uuid(value)) throw new HttpError(400, "Conversation inconnue.");
  return value;
}

// Texte, carte et publication d'un message : au moins l'un des trois. Une
// publication n'arrive que par « Envoyer à… » (share), qui vérifie avant
// que l'expéditeur la voit.
function content(body, withPost = false) {
  let text = body.text ?? "";
  if (typeof text !== "string") throw new HttpError(400, "Message non valide.");
  text = text
    .replace(/\r\n?/g, "\n")
    // Caractères de contrôle et d'écriture invisibles (sauf retour à la ligne).
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length > MAX_LENGTH)
    throw new HttpError(
      400,
      `Ton message est trop long (${MAX_LENGTH} caractères au plus).`,
    );
  if (LINK.test(text))
    throw new HttpError(
      400,
      "Les liens vers d’autres sites ne sont pas autorisés dans les messages.",
    );
  const card = body.cardId ?? null;
  if (card !== null && !catalogId(card))
    throw new HttpError(400, "Carte non valide.");
  const post = withPost ? (body.postId ?? null) : null;
  if (post !== null && !uuid(post))
    throw new HttpError(400, "Publication inconnue.");
  if (!text && !card && !post)
    throw new HttpError(400, "Ton message est vide.");
  return { text, card, post };
}

const player = (row) => ({
  id: row.other_id ?? row.user_id ?? row.id,
  displayName: row.display_name,
  handle: row.handle || null,
  avatarCardId: row.avatar_card_id || null,
});

// État d'une conversation pour le compte connecté : ouverte, demande
// envoyée (en attente) ou demande reçue (à accepter).
function status(row, me) {
  if (row.friends) return "open";
  if (row.started_by === me) return row.other_accepted ? "open" : "sent";
  return row.mine_accepted ? "open" : "received";
}

function summary(row, me) {
  return {
    id: row.id,
    player: player(row),
    status: status(row, me),
    friends: row.friends === true,
    canSend: row.can_send === true,
    unread: row.unread || 0,
    // Dernière visite de l'autre joueur, si elle peut se voir (migration 027).
    seenAt: row.other_seen_at || null,
    online: isOnline(row.other_seen_at),
    // Au moins une carte dans la conversation : pastille « Échanges ».
    hasCard: row.has_card === true,
    last: {
      text: row.last_body || "",
      cardId: row.last_card_id || null,
      mine: row.last_sender === me,
      at: row.last_at,
    },
  };
}

const message = (row, me) => ({
  id: row.id,
  mine: row.sender_id === me,
  text: row.body || "",
  cardId: row.card_id || null,
  postId: row.post_id || null,
  at: row.created_at,
});

async function conversations(tx, me, wanted = null) {
  const { rows } = await tx.query(
    "SELECT * FROM myvault.my_conversations($1)",
    [wanted],
  );
  return rows.map((row) => summary(row, me));
}

// « En ligne » : le compte note sa visite, au plus une fois par minute.
async function touch(tx, me) {
  await tx.query(
    `INSERT INTO myvault.presence(user_id) VALUES ($1)
    ON CONFLICT (user_id) DO UPDATE SET seen_at = now()
    WHERE myvault.presence.seen_at < now() - interval '1 minute'`,
    [me],
  );
}

async function online(tx) {
  const { rows } = await tx.query("SELECT * FROM myvault.online_contacts()");
  return rows.map((row) => ({ ...player(row), seenAt: row.seen_at }));
}

async function setting(tx, me) {
  const {
    rows: [profile],
  } = await tx.query(
    "SELECT handle, messages_from, show_online FROM myvault.profiles WHERE user_id=$1",
    [me],
  );
  return {
    handle: !!profile?.handle,
    messagesFrom: profile?.messages_from || "everyone",
    // « Montrer quand je suis en ligne » (migration 041), allumé par défaut.
    showOnline: profile?.show_online !== false,
  };
}

// Boîte de réception : conversations ouvertes et demandes reçues.
async function inbox(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    await touch(tx, me);
    const list = await conversations(tx, me);
    return {
      conversations: list,
      online: await online(tx),
      ...(await setting(tx, me)),
      ...counts(list),
    };
  });
}

function counts(list) {
  return {
    unread: list.filter((c) => c.status !== "received" && c.unread > 0).length,
    requests: list.filter((c) => c.status === "received").length,
  };
}

async function unread(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    await touch(tx, me);
    return counts(await conversations(tx, me));
  });
}

// Joueur à qui écrire : un ami (identifiant) ou un pseudo exact.
async function findTarget(tx, me, body) {
  let id = null;
  if (body.id !== undefined) {
    if (!uuid(body.id) || body.id === me)
      throw new HttpError(400, "Joueur inconnu.");
    id = body.id;
  } else {
    const wanted =
      typeof body.handle === "string"
        ? body.handle.trim().replace(/^@/, "").toLowerCase()
        : "";
    if (!/^[a-z0-9_]{3,20}$/.test(wanted))
      throw new HttpError(400, "Indique le pseudo exact du joueur.");
    const {
      rows: [found],
    } = await tx.query("SELECT user_id FROM myvault.find_player($1)", [wanted]);
    if (!found) throw new HttpError(404, "Aucun joueur n’a ce pseudo.");
    id = found.user_id;
  }
  const {
    rows: [row],
  } = await tx.query("SELECT * FROM myvault.message_target($1)", [id]);
  if (!row) throw new HttpError(404, "Aucun joueur n’a ce pseudo.");
  return row;
}

async function requireHandle(tx, me) {
  if (!(await setting(tx, me)).handle)
    throw new HttpError(
      400,
      "Choisis d’abord ton pseudo (⚙ → Modifier mon profil) : c’est lui que les autres joueurs verront.",
    );
}

// `allowed(id)` : le joueur a-t-il accès à la messagerie (comptes de test
// pendant le développement, server/dev-access.cjs) ?
async function target(db, me, body, allowed = async () => true) {
  return collectionTransaction(db, me, async (tx) => {
    await requireHandle(tx, me);
    const row = await findTarget(tx, me, body);
    const open = (await allowed(row.user_id)) ? row.access : null;
    return {
      player: player(row),
      access: open || "refused",
      conversationId: row.conversation_id || null,
    };
  });
}

// Insère un message (la base refuse s'il n'est pas permis) et note que
// l'expéditeur a lu la conversation et accepté de l'avoir.
async function insertMessage(tx, me, id, { text, card, post = null }) {
  let row;
  try {
    await tx.query("SAVEPOINT message_send");
    ({
      rows: [row],
    } = await tx.query(
      `INSERT INTO myvault.messages(conversation_id,sender_id,body,card_id,post_id)
      VALUES ($1,$2,$3,$4,$5) RETURNING id,sender_id,body,card_id,post_id,created_at`,
      [id, me, text, card, post],
    ));
    await tx.query("RELEASE SAVEPOINT message_send");
  } catch (e) {
    await tx.query("ROLLBACK TO SAVEPOINT message_send");
    // rls : refus de la base ; le site dira « compte suspendu » si c’est le cas.
    if (e.code === "42501") throw Object.assign(refused(), { rls: true });
    throw e;
  }
  await tx.query(
    `INSERT INTO myvault.conversation_members(conversation_id,user_id,accepted,read_at)
    VALUES ($1,$2,true,$3)
    ON CONFLICT (conversation_id,user_id) DO UPDATE SET accepted=true, read_at=EXCLUDED.read_at`,
    [id, me, row.created_at],
  );
  return row;
}

async function sendIn(tx, me, id, parsed) {
  const [conversation] = await conversations(tx, me, id);
  if (!conversation)
    throw new HttpError(404, "Cette conversation n’existe plus.");
  if (!conversation.canSend)
    throw conversation.status === "sent"
      ? new HttpError(
          409,
          "Ta demande est envoyée. Attends que ce joueur l’accepte pour lui écrire à nouveau.",
        )
      : refused();
  const row = await insertMessage(tx, me, id, parsed);
  return {
    message: message(row, me),
    notify: {
      conversation: id,
      request: conversation.status === "sent",
      text: parsed.text,
      card: parsed.card,
      post: parsed.post,
    },
  };
}

// Premier message à un joueur (ou message dans la conversation existante).
async function start(
  db,
  me,
  body,
  allowed = async () => true,
  withPost = false,
) {
  const parsed = content(body, withPost);
  return collectionTransaction(db, me, (tx) =>
    startIn(tx, me, body, parsed, allowed),
  );
}

// Même chose dans une transaction déjà ouverte (proposition d'échange,
// server/trades.cjs).
async function startIn(tx, me, body, parsed, allowed = async () => true) {
  await requireHandle(tx, me);
  const other = await findTarget(tx, me, body);
  if (!other.access || !(await allowed(other.user_id))) throw refused();
  if (other.conversation_id) {
    // La conversation existe : on y écrit. Effacée de sa liste, elle
    // réapparaît avec ce nouveau message (la base vérifie l'envoi).
    const id = other.conversation_id;
    const [visible] = await conversations(tx, me, id);
    if (visible)
      return { conversationId: id, ...(await sendIn(tx, me, id, parsed)) };
    const row = await insertMessage(tx, me, id, parsed);
    const [now] = await conversations(tx, me, id);
    return {
      conversationId: id,
      message: message(row, me),
      notify: {
        conversation: id,
        request: now?.status === "sent",
        text: parsed.text,
        card: parsed.card,
        post: parsed.post,
      },
    };
  }
  if (other.access === "request") {
    const pending = (await conversations(tx, me)).filter(
      (c) => c.status === "sent",
    ).length;
    if (pending >= MAX_PENDING_REQUESTS)
      throw new HttpError(
        409,
        "Trop de demandes en attente. Attends qu’on te réponde.",
      );
  }
  const [a, b] = [me, other.user_id].sort();
  let id;
  try {
    ({
      rows: [{ id }],
    } = await tx.query(
      `INSERT INTO myvault.conversations(user_a,user_b,started_by)
        VALUES ($1,$2,$3) RETURNING id`,
      [a, b, me],
    ));
  } catch (e) {
    if (e.code === "42501") throw Object.assign(refused(), { rls: true });
    if (e.code === "23505")
      throw new HttpError(409, "Cette conversation existe déjà. Réessaie.");
    throw e;
  }
  const row = await insertMessage(tx, me, id, parsed);
  return {
    conversationId: id,
    message: message(row, me),
    notify: {
      conversation: id,
      request: other.access === "request",
      text: parsed.text,
      card: parsed.card,
      post: parsed.post,
    },
  };
}

async function send(db, me, body) {
  const id = conversationId(body.id);
  const parsed = content(body);
  return collectionTransaction(db, me, (tx) => sendIn(tx, me, id, parsed));
}

// Messages d'une conversation : les plus récents (50), ou plus anciens que
// `before`, ou plus récents que `after` (rafraîchissement).
async function thread(db, me, id, { before, after } = {}, testers = null) {
  conversationId(id);
  const limit = (value) => {
    if (value === undefined) return null;
    const date = new Date(value);
    if (typeof value !== "string" || !Number.isFinite(date.getTime()))
      throw new HttpError(400, "Date non valide.");
    return date.toISOString();
  };
  const older = limit(before),
    newer = limit(after);
  return collectionTransaction(db, me, async (tx) => {
    await touch(tx, me);
    const [conversation] = await conversations(tx, me, id);
    if (!conversation)
      throw new HttpError(404, "Cette conversation n’existe plus.");
    const { rows } = await tx.query(
      `SELECT m.id, m.sender_id, m.body, m.card_id, m.post_id, m.created_at
      FROM myvault.messages m
      LEFT JOIN myvault.conversation_members me
        ON me.conversation_id = m.conversation_id AND me.user_id = $2
      WHERE m.conversation_id = $1
        AND m.created_at > coalesce(me.cleared_at, '-infinity')
        AND NOT EXISTS (SELECT 1 FROM myvault.hidden_content h
          WHERE h.kind = 'message' AND h.target_id = m.id)
        AND ($3::timestamptz IS NULL OR m.created_at < $3)
        AND ($4::timestamptz IS NULL OR m.created_at > $4)
      ORDER BY m.created_at ${newer ? "ASC" : "DESC"}, m.id
      LIMIT $5`,
      [id, me, older, newer, PAGE_SIZE],
    );
    const messages = rows.map((row) => message(row, me));
    if (!newer) messages.reverse();
    // Réactions des derniers messages, et heure de lecture de l'autre joueur
    // (« Vu »), à chaque lecture : le rafraîchissement les tient à jour.
    const { rows: reacted } = await tx.query(
      `SELECT r.message_id, r.emoji, r.user_id = $2 AS mine
      FROM myvault.message_reactions r
      JOIN myvault.messages m ON m.id = r.message_id
      WHERE m.conversation_id = $1
      ORDER BY m.created_at DESC
      LIMIT 400`,
      [id, me],
    );
    const reactions = {};
    for (const r of reacted)
      (reactions[r.message_id] ||= []).push({ emoji: r.emoji, mine: r.mine });
    const {
      rows: [seen],
    } = await tx.query("SELECT myvault.conversation_seen($1) AS at", [id]);
    return {
      conversation,
      messages,
      more: !newer && rows.length === PAGE_SIZE,
      reactions,
      posts: await sharedPosts(tx, messages, testers),
      seenAt: seen?.at || null,
    };
  });
}

// Publications envoyées dans la conversation, relues avec les droits du
// joueur qui lit (post_detail : profil visible, blocage, modération) : un
// aperçu, ou null si elle n'est plus visible pour lui.
async function sharedPosts(tx, messages, testers) {
  const posts = {};
  for (const id of new Set(messages.map((m) => m.postId).filter(Boolean))) {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_detail($1,$2) AS post", [
      id,
      testers,
    ]);
    posts[id] = row?.post ? postPreview(row.post) : null;
  }
  return posts;
}

function postPreview(post) {
  const body = post.body || "";
  return {
    id: post.id,
    kind: post.kind,
    body: body.length > 160 ? body.slice(0, 159) + "…" : body,
    author: {
      displayName: post.author?.displayName || "",
      handle: post.author?.handle || null,
      avatarCardId: post.author?.avatarCardId || null,
    },
    cards: (post.cards || []).slice(0, 3),
    highlightCardId: post.highlightCardId || null,
    photoCount: Number(post.photoCount) || 0,
  };
}

// « Envoyer à… » : la publication part dans la conversation privée de chaque
// joueur choisi, avec le message facultatif. Chaque envoi suit les règles
// d'un message ordinaire (blocage, « Qui peut m'écrire ? », demandes) ; un
// refus pour un joueur n'empêche pas les autres.
async function share(db, me, body, allowed = async () => true, testers = null) {
  const parsed = content(
    { text: body.text ?? "", postId: body.postId ?? null },
    true,
  );
  if (!parsed.post) throw new HttpError(400, "Publication inconnue.");
  const to = Array.isArray(body.to) ? [...new Set(body.to)] : [];
  if (!to.length) throw new HttpError(400, "Choisis au moins un joueur.");
  if (to.length > MAX_SHARE)
    throw new HttpError(400, `${MAX_SHARE} joueurs au plus à la fois.`);
  if (!to.every((id) => uuid(id) && id !== me))
    throw new HttpError(400, "Joueur inconnu.");
  // On n'envoie que ce que l'on voit soi-même.
  await collectionTransaction(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_detail($1,$2) AS post", [
      parsed.post,
      testers,
    ]);
    if (!row?.post)
      throw new HttpError(404, "Cette publication n’est plus visible.");
  });
  const sent = [],
    failed = [],
    notify = [];
  for (const id of to) {
    try {
      const result = await start(
        db,
        me,
        { id, text: parsed.text, postId: parsed.post },
        allowed,
        true,
      );
      sent.push({ id, conversationId: result.conversationId });
      notify.push(result.notify);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      failed.push({ id, error: e.message });
    }
  }
  return { sent, failed, notify };
}

// Réaction à un message (appui long) : un emoji, ou null pour la retirer.
const REACTIONS = ["❤️", "😂", "😮", "😢", "🔥", "👍"];
async function react(db, me, body) {
  if (!uuid(body.id)) throw new HttpError(400, "Message inconnu.");
  const emoji = body.emoji ?? null;
  if (emoji !== null && !REACTIONS.includes(emoji))
    throw new HttpError(400, "Réaction non valide.");
  return collectionTransaction(db, me, async (tx) => {
    if (emoji === null) {
      await tx.query(
        "DELETE FROM myvault.message_reactions WHERE message_id=$1 AND user_id=$2",
        [body.id, me],
      );
      return { emoji: null };
    }
    try {
      await tx.query("SAVEPOINT message_react");
      await tx.query(
        `INSERT INTO myvault.message_reactions(message_id,user_id,emoji)
        VALUES ($1,$2,$3)
        ON CONFLICT (message_id,user_id) DO UPDATE SET emoji=EXCLUDED.emoji, created_at=now()`,
        [body.id, me, emoji],
      );
      await tx.query("RELEASE SAVEPOINT message_react");
    } catch (e) {
      await tx.query("ROLLBACK TO SAVEPOINT message_react");
      if (e.code === "42501" || e.code === "23503")
        throw new HttpError(403, "Tu ne peux pas réagir à ce message.");
      throw e;
    }
    return { emoji };
  });
}

async function member(tx, me, id, values) {
  const [conversation] = await conversations(tx, me, id);
  if (!conversation)
    throw new HttpError(404, "Cette conversation n’existe plus.");
  const set = Object.keys(values);
  await tx.query(
    `INSERT INTO myvault.conversation_members(conversation_id,user_id,${set.join(",")})
    VALUES ($1,$2,${set.map((_, i) => "$" + (i + 3)).join(",")})
    ON CONFLICT (conversation_id,user_id) DO UPDATE SET ${set.map((k) => `${k}=EXCLUDED.${k}`).join(",")}`,
    [id, me, ...Object.values(values)],
  );
  return conversation;
}

async function markRead(db, me, body) {
  const id = conversationId(body.id);
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [now],
    } = await tx.query("SELECT now() AS at");
    await member(tx, me, id, { read_at: now.at });
    return { status: "read" };
  });
}

// Accepter une demande reçue : la conversation s'ouvre.
async function accept(db, me, body) {
  const id = conversationId(body.id);
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [now],
    } = await tx.query("SELECT now() AS at");
    await member(tx, me, id, { accepted: true, read_at: now.at });
    return { status: "open" };
  });
}

// Refuser une demande, ou supprimer une conversation de sa liste : son
// historique est effacé pour soi seulement. Une demande refusée ne peut plus
// recevoir de message (l'autre a déjà envoyé le sien).
async function remove(db, me, body) {
  const id = conversationId(body.id);
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [now],
    } = await tx.query("SELECT now() AS at");
    await member(tx, me, id, { cleared_at: now.at, read_at: now.at });
    return { status: "removed" };
  });
}

// Bloquer l'autre joueur d'une conversation : plus aucun message, plus
// d'abonnement entre vous, et la conversation disparaît de sa liste.
async function blockIn(tx, me, id) {
  const {
    rows: [row],
  } = await tx.query(
    `SELECT CASE WHEN user_a=$2 THEN user_b ELSE user_a END AS other
    FROM myvault.conversations WHERE id=$1`,
    [id, me],
  );
  if (!row) throw new HttpError(404, "Cette conversation n’existe plus.");
  await blockPlayer(tx, me, row.other);
  await tx.query(
    `INSERT INTO myvault.conversation_members(conversation_id,user_id,cleared_at,read_at)
    VALUES ($1,$2,now(),now())
    ON CONFLICT (conversation_id,user_id) DO UPDATE SET cleared_at=now(), read_at=now()`,
    [id, me],
  );
  return { status: "blocked" };
}

async function block(db, me, body) {
  const id = conversationId(body.id);
  return collectionTransaction(db, me, (tx) => blockIn(tx, me, id));
}

// Signaler un message reçu. Rend aussi de quoi prévenir le propriétaire
// (e-mail) : motif, pseudos et copie du message.
async function report(db, me, body) {
  if (!uuid(body.messageId)) throw new HttpError(400, "Message inconnu.");
  if (!Object.hasOwn(REASONS, body.reason))
    throw new HttpError(400, "Choisis un motif.");
  const thenBlock = body.block === true;
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [m],
    } = await tx.query(
      "SELECT id, conversation_id, sender_id, body, card_id, post_id, created_at FROM myvault.messages WHERE id=$1",
      [body.messageId],
    );
    if (!m || m.sender_id === me)
      throw new HttpError(404, "Ce message n’existe plus.");
    const excerpt = (
      m.body +
      (m.card_id ? `\n[carte ${m.card_id}]` : "") +
      (m.post_id ? `\n[publication ${m.post_id}]` : "")
    ).slice(0, 1200);
    const { rows: saved } = await tx.query(
      `INSERT INTO myvault.message_reports(reporter_id,reported_id,message_id,reason,excerpt)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (reporter_id,message_id) DO NOTHING RETURNING created_at`,
      [me, m.sender_id, m.id, body.reason, excerpt],
    );
    const [conversation] = await conversations(tx, me, m.conversation_id);
    const {
      rows: [mine],
    } = await tx.query(
      `SELECT u.display_name, p.handle FROM myvault.users u
      LEFT JOIN myvault.profiles p ON p.user_id = u.id WHERE u.id=$1`,
      [me],
    );
    if (thenBlock) await blockIn(tx, me, m.conversation_id);
    return {
      status: saved.length ? "reported" : "already",
      blocked: thenBlock,
      alert: saved.length
        ? {
            reason: REASONS[body.reason],
            reporter: { displayName: mine.display_name, handle: mine.handle },
            reported: conversation
              ? {
                  displayName: conversation.player.displayName,
                  handle: conversation.player.handle,
                }
              : { displayName: "?", handle: null },
            excerpt,
            sentAt: m.created_at,
          }
        : null,
    };
  });
}

// « Qui peut m'écrire ? » et « Montrer quand je suis en ligne » : l'un, l'autre
// ou les deux ; ce qui manque ne change pas.
async function saveSetting(db, me, body) {
  const from = body.messagesFrom;
  const shown = body.showOnline;
  if (
    (from === undefined && shown === undefined) ||
    (from !== undefined && !SETTINGS.includes(from)) ||
    (shown !== undefined && typeof shown !== "boolean")
  )
    throw new HttpError(400, "Réglage non valide.");
  return collectionTransaction(db, me, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE myvault.profiles SET messages_from=coalesce($2, messages_from),
        show_online=coalesce($3, show_online), updated_at=now()
      WHERE user_id=$1 RETURNING messages_from, show_online`,
      [me, from ?? null, shown ?? null],
    );
    if (!rows.length)
      throw new HttpError(
        400,
        "Choisis d’abord ton pseudo (⚙ → Modifier mon profil).",
      );
    return {
      messagesFrom: rows[0].messages_from,
      showOnline: rows[0].show_online,
    };
  });
}

// Notification envoyée au destinataire.
function pushMessage(sender, notify) {
  const name = sender.displayName || "Un joueur";
  const text = notify.text
    ? notify.text.length > 120
      ? notify.text.slice(0, 119) + "…"
      : notify.text
    : notify.post
      ? "📮 t’a envoyé une publication"
      : "🃏 t’a envoyé une carte";
  const message = {
    type: "messages",
    from: name,
    url: "/?vue=messages&conversation=" + notify.conversation,
    tag: "message-" + notify.conversation,
  };
  return notify.request
    ? {
        ...message,
        title: `${name} veut t’écrire`,
        body: `« ${text} »`,
        open: "Voir la demande",
      }
    : {
        ...message,
        title: name,
        body: text,
        lines: true,
        open: "Ouvrir",
        read: notify.conversation,
      };
}

module.exports = {
  LINK,
  inbox,
  unread,
  target,
  start,
  startIn,
  sendIn,
  send,
  share,
  MAX_SHARE,
  thread,
  markRead,
  react,
  REACTIONS,
  accept,
  remove,
  block,
  report,
  saveSetting,
  pushMessage,
  content,
  REASONS,
  MAX_LENGTH,
  MAX_PENDING_REQUESTS,
};
