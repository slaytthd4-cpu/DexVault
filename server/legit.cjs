// Authentification de cartes de l'Espace Commu (docs/COMMUNAUTE.md,
// « Authentification de cartes », migration 029) : un joueur montre sa carte
// (recto et verso obligatoires, gros plan facultatif), la communauté vote
// Authentique / Contrefaçon pendant 24 h, 3 jours ou 7 jours et donne son
// avis. La base vérifie tout (visibilité, blocages, suspensions, limites) ;
// ce fichier refuse plus tôt ce qui est mal formé, avec un message clair.
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { catalogCard } = require("./players.cjs");
const { readPhotos } = require("./post-photos.cjs");
const { containsContact, communityName } = require("./community-text.cjs");
const { uuid } = require("./posts.cjs");

const PAGE_SIZE = 20;
const SCOPES = new Set(["all", "mine"]);
const DURATIONS = new Map([
  ["24h", 24],
  ["3j", 72],
  ["7j", 168],
]);
const VERDICTS = new Set(["ok", "fake"]);
const MAX_PHOTOS = 3;

const notVisible = () =>
  new HttpError(404, "Cette authentification n’est plus visible.");

// Nom affiché : le pseudo si le joueur a mis des coordonnées dans son nom.
function cleanAuthor(item) {
  const { author } = item;
  return {
    ...item,
    author: {
      id: author.id,
      handle: author.handle,
      avatarCardId: author.avatarCardId,
      displayName: communityName(author.displayName, author.handle),
    },
  };
}

function checkId(id) {
  if (!uuid(id)) throw new HttpError(400, "Authentification inconnue.");
  return id;
}

function cleanText(value, max, label, required = false) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string")
    throw new HttpError(400, `${label} non valide.`);
  const text = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .normalize("NFC");
  if (required && !text) throw new HttpError(400, `Écris ${label}.`);
  if (Array.from(text).length > max)
    throw new HttpError(400, `${label} : ${max} caractères au plus.`);
  if (containsContact(text))
    throw new HttpError(
      400,
      "Les liens, adresses e-mail et numéros de téléphone ne sont pas autorisés dans le texte.",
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
    throw new HttpError(400, "Page non valide.");
  }
}

async function run(db, me, callback) {
  try {
    return await collectionTransaction(db, me, callback);
  } catch (error) {
    if (error.code === "P0002") throw notVisible();
    if (error.code === "22007" || error.code === "22008")
      throw new HttpError(400, "Page non valide.");
    if (error.code === "23505")
      throw new HttpError(409, "Tu as déjà voté pour cette carte.");
    if (error.code === "22023") {
      const known = [
        "Choisis d’abord un pseudo.",
        "Tu ne peux pas voter pour ta propre carte.",
        "Le vote est terminé.",
      ];
      throw new HttpError(
        400,
        known.includes(error.message) ? error.message : "Demande non valide.",
      );
    }
    if (error.code === "54000")
      throw new HttpError(429, "Tu as atteint la limite. Réessaie plus tard.");
    throw error;
  }
}

async function feed(db, me, query, allowed) {
  const { scope = "all", before } = query;
  if (!SCOPES.has(scope)) throw new HttpError(400, "Filtre non valide.");
  return run(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT item FROM myvault.legit_feed($1,$2,$3,$4,$5) AS item",
      [scope, ...parseCursor(before), PAGE_SIZE + 1, allowed],
    );
    const items = rows.slice(0, PAGE_SIZE).map((row) => cleanAuthor(row.item));
    const last = items.at(-1);
    return {
      items,
      next:
        rows.length > PAGE_SIZE
          ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
              "base64url",
            )
          : null,
    };
  });
}

// Une demande et ses avis.
async function detail(db, me, id, allowed) {
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.legit_detail($1,$2) AS item", [
      checkId(id),
      allowed,
    ]);
    if (!row?.item) throw notVisible();
    const { rows } = await tx.query(
      "SELECT review FROM myvault.legit_reviews($1,$2) AS review",
      [id, allowed],
    );
    return {
      check: cleanAuthor(row.item),
      reviews: rows.map((r) => cleanAuthor(r.review)),
    };
  });
}

async function photo(db, me, id, position, allowed) {
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.legit_photo($1,$2,$3) AS photo", [
      checkId(id),
      position,
      allowed,
    ]);
    return row?.photo;
  });
}

async function create(db, me, body) {
  const card = catalogId(body.cardId) ? catalogCard(body.cardId) : null;
  if (!card) throw new HttpError(400, "Choisis ta carte.");
  const caption = cleanText(body.caption, 500, "Ton message");
  const hours = DURATIONS.get(body.duration);
  if (!hours) throw new HttpError(400, "Choisis la durée du vote.");
  const photos = readPhotos(body.photos ?? [], MAX_PHOTOS);
  if (photos.length < 2)
    throw new HttpError(
      400,
      "Ajoute au moins le recto et le verso de ta carte.",
    );
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.legit_create($1,$2,$3,$4,$5) AS id", [
      body.cardId,
      card.name,
      caption,
      hours,
      photos,
    ]);
    return { id: row.id };
  });
}

async function vote(db, me, body, allowed) {
  if (!VERDICTS.has(body.verdict))
    throw new HttpError(400, "Choisis Authentique ou Contrefaçon.");
  return run(db, me, async (tx) => {
    await tx.query("SELECT myvault.legit_vote($1,$2,$3)", [
      checkId(body.id),
      body.verdict,
      allowed,
    ]);
    return { done: true };
  });
}

async function review(db, me, body, allowed) {
  const text = cleanText(body.body, 500, "ton avis", true);
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.legit_review($1,$2,$3) AS id", [
      checkId(body.id),
      text,
      allowed,
    ]);
    return { id: row.id };
  });
}

function authorAction(sql) {
  return (db, me, body) =>
    run(db, me, async (tx) => {
      const {
        rows: [row],
      } = await tx.query(sql, [checkId(body.id)]);
      if (!row?.done) throw notVisible();
      return { done: true };
    });
}

module.exports = {
  feed,
  detail,
  photo,
  create,
  vote,
  review,
  remove: authorAction("SELECT myvault.legit_remove($1) AS done"),
  removeReview: authorAction("SELECT myvault.legit_remove_review($1) AS done"),
};
