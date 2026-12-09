const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { catalogCard } = require("./players.cjs");
const { readPhotos } = require("./post-photos.cjs");
const { containsContact, communityName } = require("./community-text.cjs");

const KINDS = new Set(["text", "catch", "booster", "poll"]);
const SCOPES = new Set(["all", "following", "author"]);
const PAGE_SIZE = 20;
const HASHTAG = /^[\p{L}\p{N}\p{M}_]{1,40}$/u;

const uuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const notVisible = () => new HttpError(404, "Ce contenu n’est plus visible.");

function postId(id) {
  if (!uuid(id)) throw new HttpError(400, "Publication inconnue.");
  return id;
}

function cleanText(value, max, label) {
  if (typeof value !== "string")
    throw new HttpError(400, `${label} non valide.`);
  const text = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .normalize("NFC");
  if (Array.from(text).length > max)
    throw new HttpError(400, `${label} : ${max} caractères au plus.`);
  if (containsContact(text))
    throw new HttpError(
      400,
      "Les liens, adresses e-mail et numéros de téléphone ne sont pas autorisés.",
    );
  return text;
}

function parseCursor(value) {
  if (value === undefined) return [null, null];
  try {
    if (typeof value !== "string" || !/^[\w-]{1,128}$/.test(value))
      throw new Error();
    const [at, id] = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    );
    if (
      !uuid(id) ||
      typeof at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(
        at,
      ) ||
      !Number.isFinite(Date.parse(at))
    )
      throw new Error();
    return [at, id];
  } catch {
    throw new HttpError(400, "Page de publications non valide.");
  }
}

function cleanAuthor(item) {
  const { author } = item;
  return {
    ...item,
    author: {
      ...author,
      displayName: communityName(author.displayName, author.handle),
    },
  };
}

function paged(rows) {
  const items = rows.slice(0, PAGE_SIZE).map((row) => cleanAuthor(row.item));
  const last = items.at(-1);
  const next =
    rows.length > PAGE_SIZE
      ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
          "base64url",
        )
      : null;
  return { items, next };
}

async function run(db, me, callback) {
  try {
    return await collectionTransaction(db, me, callback);
  } catch (error) {
    if (error.code === "P0002") throw notVisible();
    if (error.code === "23505") throw new HttpError(409, "Tu as déjà voté.");
    if (error.code === "22007" || error.code === "22008")
      throw new HttpError(400, "Page de publications non valide.");
    if (
      error.code === "22023" &&
      error.message === "Choisis d’abord un pseudo."
    )
      throw new HttpError(400, "Choisis d’abord un pseudo.");
    if (error.code === "22023")
      throw new HttpError(400, "Action non valide ou sondage terminé.");
    if (error.code === "54000")
      throw new HttpError(429, "Tu as atteint la limite. Réessaie plus tard.");
    throw error;
  }
}

async function feed(db, me, query, allowed) {
  const { scope = "all", tag, author, before } = query;
  if (
    !SCOPES.has(scope) ||
    (scope === "author" ? !uuid(author) : author !== undefined)
  )
    throw new HttpError(400, "Fil de publications non valide.");
  if (
    tag !== undefined &&
    (typeof tag !== "string" || !HASHTAG.test(tag.normalize("NFC")))
  )
    throw new HttpError(400, "Hashtag non valide.");
  return run(db, me, async (tx) => {
    const result = await tx.query(
      "SELECT item FROM myvault.post_feed($1,$2,$3,$4,$5,$6,$7) AS item",
      [
        scope,
        tag?.normalize("NFC").toLowerCase() ?? null,
        author ?? null,
        ...parseCursor(before),
        PAGE_SIZE + 1,
        allowed,
      ],
    );
    return paged(result.rows);
  });
}

// Nombre de publications d'un joueur (compteur « Publications » du profil),
// avec les règles de visibilité de son onglet Posts (migration 033).
async function count(db, me, author, allowed) {
  if (!uuid(author)) throw new HttpError(400, "Joueur inconnu.");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_count($1,$2) AS n", [
      author,
      allowed,
    ]);
    return { count: row?.n || 0 };
  });
}

async function detail(db, me, id, allowed) {
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_detail($1,$2) AS post", [
      postId(id),
      allowed,
    ]);
    if (!row?.post) throw notVisible();
    return { post: cleanAuthor(row.post) };
  });
}

async function replies(db, me, id, before, allowed) {
  return run(db, me, async (tx) => {
    const params = [postId(id), ...parseCursor(before), PAGE_SIZE + 1, allowed];
    const result = await tx.query(
      "SELECT item FROM myvault.post_replies($1,$2,$3,$4,$5) AS item",
      params,
    );
    return paged(result.rows);
  });
}

async function photo(db, me, id, position, allowed) {
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_photo($1,$2,$3) AS photo", [
      postId(id),
      position,
      allowed,
    ]);
    return row?.photo;
  });
}

async function create(db, me, body) {
  const {
    kind,
    cardIds = [],
    featuredCardId = null,
    options = [],
    photos: rawPhotos = [],
  } = body;
  if (!KINDS.has(kind))
    throw new HttpError(400, "Choisis le type de publication.");
  const text = cleanText(
    body.body ?? "",
    1000,
    kind === "poll" ? "Question" : "Publication",
  );
  if (
    !Array.isArray(cardIds) ||
    cardIds.length > 4 ||
    new Set(cardIds).size !== cardIds.length ||
    !cardIds.every((id) => catalogId(id) && catalogCard(id))
  )
    throw new HttpError(400, "Choisis jusqu’à quatre cartes du catalogue.");
  if (
    (kind === "booster" && !cardIds.includes(featuredCardId)) ||
    (kind !== "booster" && featuredCardId !== null)
  )
    throw new HttpError(400, "Choisis la carte du booster à mettre en avant.");
  if (
    !Array.isArray(options) ||
    (kind === "poll"
      ? options.length < 2 || options.length > 4
      : options.length !== 0)
  )
    throw new HttpError(
      400,
      "Un sondage doit proposer entre deux et quatre choix.",
    );
  const choices = options.map((entry) =>
    cleanText(entry, 80, "Choix du sondage"),
  );
  if (
    kind === "poll" &&
    (!text ||
      choices.some((choice) => !choice) ||
      new Set(choices.map((choice) => choice.toLowerCase())).size !==
        choices.length)
  )
    throw new HttpError(400, "Écris une question et des choix différents.");
  const photos = readPhotos(rawPhotos);
  if (kind === "catch" && !cardIds.length && !photos.length)
    throw new HttpError(
      400,
      "Ajoute une carte ou une photo pour montrer ta prise.",
    );
  if (!text && !cardIds.length && !photos.length)
    throw new HttpError(400, "Ta publication est vide.");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_create($1,$2,$3,$4,$5,$6) AS id", [
      text,
      kind,
      cardIds,
      featuredCardId,
      choices,
      photos,
    ]);
    return row;
  });
}

async function reply(db, me, body, allowed) {
  const text = cleanText(body.body, 500, "Réponse");
  if (!text) throw new HttpError(400, "Ta réponse est vide.");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_reply($1,$2,$3) AS id", [
      postId(body.id),
      text,
      allowed,
    ]);
    return row;
  });
}

async function like(db, me, body, allowed) {
  if (typeof body.liked !== "boolean")
    throw new HttpError(400, "J’aime non valide.");
  return run(db, me, async (tx) => {
    await tx.query("SELECT myvault.post_like($1,$2,$3)", [
      postId(body.id),
      body.liked,
      allowed,
    ]);
    return { liked: body.liked };
  });
}

async function vote(db, me, body, allowed) {
  if (!Number.isInteger(body.choice) || body.choice < 1 || body.choice > 4)
    throw new HttpError(400, "Choix du sondage non valide.");
  return run(db, me, async (tx) => {
    await tx.query("SELECT myvault.post_vote($1,$2,$3)", [
      postId(body.id),
      body.choice,
      allowed,
    ]);
    return { choice: body.choice };
  });
}

function removeContent(functionName) {
  return (db, me, body) =>
    run(db, me, async (tx) => {
      const {
        rows: [row],
      } = await tx.query(`SELECT myvault.${functionName}($1) AS removed`, [
        postId(body.id),
      ]);
      if (!row?.removed) throw notVisible();
      return { removed: true };
    });
}

module.exports = {
  uuid,
  cleanAuthor,
  feed,
  count,
  detail,
  replies,
  photo,
  create,
  reply,
  like,
  vote,
  remove: removeContent("post_remove"),
  removeReply: removeContent("post_remove_reply"),
};
