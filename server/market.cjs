// Marché de l'Espace Commu (docs/COMMUNAUTE.md, « Marché », migration 026) :
// annonces DexVault (photos recto et verso) ou liens eBay, Vinted et
// Cardmarket. Aucun paiement ici : on contacte le vendeur par la messagerie.
// La base vérifie tout (visibilité, blocages, suspensions, limites) ; ce
// fichier refuse plus tôt ce qui est mal formé, avec un message clair.
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { catalogCard } = require("./players.cjs");
const { readPhotos } = require("./post-photos.cjs");
const { containsContact, communityName } = require("./community-text.cjs");
const { uuid } = require("./posts.cjs");

const PAGE_SIZE = 20;
const SCOPES = new Set([
  "all",
  "dexvault",
  "ebay",
  "vinted",
  "cardmarket",
  "mine",
]);
const CONDITIONS = new Set(["mint", "near_mint", "good", "played", "poor"]);
const DELIVERIES = new Set(["envoi", "main", "deux"]);
const MAX_PRICE = 10_000_000; // en centimes : 100 000 €
// Même liste que myvault.market_source (migration 026).
const SITES = [
  [
    "ebay",
    /^https:\/\/(?:www\.|m\.)?ebay\.(?:fr|com|de|it|es|be|ch|at|nl|ie|ca|co\.uk|com\.au)(?:\/\S*)?$/i,
  ],
  [
    "vinted",
    /^https:\/\/(?:www\.)?vinted\.(?:fr|be|es|it|de|nl|pl|pt|lu|at|co\.uk|com|cz|lt|sk|hu|ro|se|fi|dk|gr|hr|ie)(?:\/\S*)?$/i,
  ],
  ["cardmarket", /^https:\/\/(?:www\.)?cardmarket\.com(?:\/\S*)?$/i],
];

const notVisible = () =>
  new HttpError(404, "Cette annonce n’est plus visible.");

// Nom affiché du vendeur : son pseudo s'il a mis des coordonnées dans son nom.
function cleanSeller(item) {
  const { seller } = item;
  return {
    ...item,
    seller: {
      id: seller.id,
      handle: seller.handle,
      avatarCardId: seller.avatarCardId,
      displayName: communityName(seller.displayName, seller.handle),
    },
  };
}

function listingId(id) {
  if (!uuid(id)) throw new HttpError(400, "Annonce inconnue.");
  return id;
}

function linkSource(value) {
  if (
    typeof value !== "string" ||
    value.length > 500 ||
    /[\s\p{Cc}<>"\\]/u.test(value)
  )
    return null;
  return SITES.find(([, pattern]) => pattern.test(value))?.[0] ?? null;
}

function cleanText(value, max, label) {
  if (value === undefined || value === null) value = "";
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
      "Les liens, adresses e-mail et numéros de téléphone ne sont pas autorisés dans le texte.",
    );
  return text;
}

function cleanPrice(value) {
  if (!Number.isInteger(value) || value < 1 || value > MAX_PRICE)
    throw new HttpError(400, "Indique un prix entre 0,01 € et 100 000 €.");
  return value;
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
    throw new HttpError(400, "Page d’annonces non valide.");
  }
}

async function run(db, me, callback) {
  try {
    return await collectionTransaction(db, me, callback);
  } catch (error) {
    if (error.code === "P0002") throw notVisible();
    if (error.code === "22007" || error.code === "22008")
      throw new HttpError(400, "Page d’annonces non valide.");
    if (
      error.code === "22023" &&
      error.message === "Choisis d’abord un pseudo."
    )
      throw new HttpError(400, "Choisis d’abord un pseudo.");
    if (error.code === "22023") throw new HttpError(400, "Annonce non valide.");
    if (error.code === "54001")
      throw new HttpError(
        429,
        "Tu as déjà 60 annonces en vente. Retire ou marque vendue une annonce.",
      );
    if (error.code === "54000")
      throw new HttpError(429, "Tu as atteint la limite. Réessaie plus tard.");
    throw error;
  }
}

async function feed(db, me, query, allowed) {
  const { scope = "all", q, before } = query;
  if (!SCOPES.has(scope))
    throw new HttpError(400, "Filtre du Marché non valide.");
  if (q !== undefined && (typeof q !== "string" || q.length > 80))
    throw new HttpError(400, "Recherche non valide.");
  const search = q?.normalize("NFC").trim() || null;
  return run(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT item FROM myvault.market_feed($1,$2,$3,$4,$5,$6) AS item",
      [scope, search, ...parseCursor(before), PAGE_SIZE + 1, allowed],
    );
    const items = rows.slice(0, PAGE_SIZE).map((row) => cleanSeller(row.item));
    const last = items.at(-1);
    const result = {
      items,
      next:
        rows.length > PAGE_SIZE
          ? Buffer.from(JSON.stringify([last.createdAt, last.id])).toString(
              "base64url",
            )
          : null,
    };
    if (scope === "mine") {
      const {
        rows: [counts],
      } = await tx.query("SELECT * FROM myvault.market_mine_counts()");
      result.counts = { onSale: counts.on_sale, sold: counts.sold };
    }
    return result;
  });
}

async function detail(db, me, id, allowed) {
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.market_detail($1,$2) AS listing", [
      listingId(id),
      allowed,
    ]);
    if (!row?.listing) throw notVisible();
    return { listing: cleanSeller(row.listing) };
  });
}

async function photo(db, me, id, position, allowed) {
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.market_photo($1,$2,$3) AS photo", [
      listingId(id),
      position,
      allowed,
    ]);
    return row?.photo;
  });
}

async function create(db, me, body) {
  const link = body.url === undefined || body.url === null ? null : body.url;
  const source = link === null ? "dexvault" : linkSource(link);
  if (!source)
    throw new HttpError(
      400,
      "Colle le lien d’une annonce eBay, Vinted ou Cardmarket.",
    );
  const card = catalogId(body.cardId) ? catalogCard(body.cardId) : null;
  const title = cleanText(body.title, 80, "Nom de l’annonce");
  const description = cleanText(body.description, 500, "Description");
  if ((source !== "dexvault" && !title) || !card)
    throw new HttpError(
      400,
      "Remplis le nom de l’annonce, la carte et le prix.",
    );
  const price = cleanPrice(body.price);
  if (!CONDITIONS.has(body.condition))
    throw new HttpError(400, "Choisis l’état de la carte.");
  let photos = [];
  let delivery = null;
  let trade = false;
  if (source === "dexvault") {
    photos = readPhotos(body.photos ?? []);
    if (photos.length !== 2)
      throw new HttpError(400, "Ajoute une photo du recto et une du verso.");
    if (!DELIVERIES.has(body.delivery))
      throw new HttpError(400, "Choisis la remise : envoi ou main propre.");
    delivery = body.delivery;
    if (body.trade !== undefined && typeof body.trade !== "boolean")
      throw new HttpError(400, "Échange non valide.");
    trade = body.trade === true;
  } else if (
    (body.photos !== undefined &&
      !(Array.isArray(body.photos) && !body.photos.length)) ||
    (body.delivery !== undefined && body.delivery !== null) ||
    body.trade === true
  )
    throw new HttpError(400, "Annonce non valide.");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query(
      "SELECT myvault.market_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id",
      [
        link,
        title,
        body.cardId,
        card.name,
        price,
        body.condition,
        delivery,
        trade,
        description,
        photos,
      ],
    );
    return { id: row.id, source };
  });
}

function sellerAction(sql, check) {
  return (db, me, body) => {
    const values = check(body);
    return run(db, me, async (tx) => {
      const {
        rows: [row],
      } = await tx.query(sql, [listingId(body.id), ...values]);
      if (!row?.done) throw notVisible();
      return { done: true };
    });
  };
}

module.exports = {
  linkSource,
  feed,
  detail,
  photo,
  create,
  price: sellerAction("SELECT myvault.market_set_price($1,$2) AS done", (b) => [
    cleanPrice(b.price),
  ]),
  sold: sellerAction("SELECT myvault.market_set_sold($1,$2) AS done", (b) => {
    if (typeof b.sold !== "boolean")
      throw new HttpError(400, "Action non valide.");
    return [b.sold];
  }),
  remove: sellerAction("SELECT myvault.market_remove($1) AS done", () => []),
};
