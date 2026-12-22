// Échanges de l'Espace Commu et avis après un échange (docs/COMMUNAUTE.md,
// « Échanges et avis », migration 030) :
// - propositions publiques (Publier → Échange) : « Je propose » / « Je
//   cherche », 1 à 3 cartes de chaque côté ;
// - proposition directe à un joueur : elle part dans votre conversation,
//   avec les règles de la messagerie (blocage, « Qui peut m'écrire ? »,
//   demandes). Le destinataire accepte ou refuse ; une fois acceptée, l'un ou
//   l'autre clôture l'échange quand les cartes sont arrivées ;
// - avis : après un échange clôturé, une note de 1 à 5 étoiles et un avis
//   court, visibles dans l'onglet Avis du profil.
// Aucun paiement ici. La base vérifie tout ; ce fichier refuse plus tôt ce
// qui est mal formé, avec un message clair.
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { catalogCard } = require("./players.cjs");
const { containsContact, communityName } = require("./community-text.cjs");
const { uuid } = require("./posts.cjs");
const messages = require("./messages.cjs");

const PAGE_SIZE = 20;
const MAX_CARDS = 3;
const SCOPES = new Set(["all", "match", "mine", "player"]);
const ACTIONS = {
  accept: "✓ J’accepte l’échange !",
  refuse: "Je refuse l’échange, désolé.",
  cancel: "J’annule ma proposition d’échange.",
  close: "✓ Échange terminé, merci !",
};

const notVisible = () =>
  new HttpError(404, "Cet échange n’est plus disponible.");

function tradeId(id, label = "Échange inconnu.") {
  if (!uuid(id)) throw new HttpError(400, label);
  return id;
}

// 1 à 3 cartes du catalogue, sans doublon.
function cardList(value, label) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > MAX_CARDS ||
    new Set(value).size !== value.length ||
    !value.every((id) => catalogId(id) && catalogCard(id))
  )
    throw new HttpError(400, `${label} : choisis de 1 à ${MAX_CARDS} cartes.`);
  return value;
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

// Nom affiché : son pseudo s'il a mis des coordonnées dans son nom.
function cleanPlayer(player) {
  if (!player) return null;
  return {
    id: player.id,
    handle: player.handle,
    avatarCardId: player.avatarCardId,
    displayName: communityName(player.displayName, player.handle),
  };
}

const PUSH_ANSWERS = {
  accept: "a accepté l’échange",
  refuse: "a refusé l’échange",
  cancel: "a annulé sa proposition",
  close: "a clôturé l’échange",
};
// Notification sur le téléphone (server/http/push-routes.cjs) : la
// proposition, avec l'image de la carte offerte, puis la réponse.
function pushTrade(sender, notify) {
  const name = sender.displayName || "Un joueur";
  const { action, give, want } = notify.trade;
  const short = (text) => (text.length > 160 ? text.slice(0, 159) + "…" : text);
  const single = give.length === 1 && want.length === 1;
  const image = action === "propose" && catalogCard(give[0])?.image;
  return {
    type: "echanges",
    from: name,
    title: `${name} ${PUSH_ANSWERS[action] || "te propose un échange"}`,
    body: short(
      action === "propose" && single
        ? `Son ${names(give)} contre ton ${names(want)}`
        : `${names(give)} contre ${names(want)}`,
    ),
    ...(image && { card: image + "/low.webp" }),
    url: "/?vue=messages&conversation=" + notify.conversation,
    tag: "echange-" + notify.conversation,
    open: "Voir l’échange",
  };
}

const names = (ids) => ids.map((id) => catalogCard(id)?.name || id).join(", ");

function cursorOf(value, label) {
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
    throw new HttpError(400, label);
  }
}
const nextCursor = (rows, at, id) =>
  rows.length > PAGE_SIZE
    ? Buffer.from(JSON.stringify([at, id])).toString("base64url")
    : null;

async function run(db, me, callback) {
  try {
    return await collectionTransaction(db, me, callback);
  } catch (error) {
    if (error.code === "P0002") throw notVisible();
    if (error.code === "22007" || error.code === "22008")
      throw new HttpError(400, "Page non valide.");
    if (
      error.code === "22023" &&
      error.message === "Choisis d’abord un pseudo."
    )
      throw new HttpError(400, "Choisis d’abord un pseudo.");
    if (error.code === "22023")
      throw new HttpError(400, "Proposition non valide.");
    if (error.code === "42501")
      throw new HttpError(403, "Ton compte ne peut pas faire d’échange.");
    if (error.code === "54001")
      throw new HttpError(
        429,
        error.message.includes("20 propositions")
          ? "Tu as déjà 20 propositions en ligne. Retires-en une d’abord."
          : "Tu as déjà 30 propositions sans réponse. Attends qu’on te réponde.",
      );
    if (error.code === "54000")
      throw new HttpError(429, "Tu as atteint la limite. Réessaie plus tard.");
    throw error;
  }
}

const offerOut = (item) => ({ ...item, author: cleanPlayer(item.author) });
const tradeOut = (item) => ({ ...item, other: cleanPlayer(item.other) });

// Fil → Échanges : « Pour toi » (match), « Tous » (all), les miennes (mine)
// ou celles d'un joueur (player, avec son identifiant).
async function offers(db, me, query, allowed) {
  const { scope = "all", player, before } = query;
  if (!SCOPES.has(scope))
    throw new HttpError(400, "Filtre des échanges non valide.");
  if (scope === "player") tradeId(player, "Joueur inconnu.");
  return run(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT item FROM myvault.trade_offer_feed($1,$2,$3,$4,$5,$6) AS item",
      [
        scope,
        scope === "player" ? player : null,
        ...cursorOf(before, "Page d’échanges non valide."),
        PAGE_SIZE + 1,
        allowed,
      ],
    );
    const items = rows.slice(0, PAGE_SIZE).map((row) => offerOut(row.item));
    const last = items.at(-1);
    return { items, next: nextCursor(rows, last?.createdAt, last?.id) };
  });
}

async function createOffer(db, me, body) {
  const give = cardList(body.give, "Je propose");
  const want = cardList(body.want, "Je cherche");
  const text = cleanText(body.text, 500, "Texte");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.trade_offer_create($1,$2,$3) AS id", [
      text,
      give,
      want,
    ]);
    return { id: row.id };
  });
}

async function removeOffer(db, me, body) {
  const id = tradeId(body.id, "Proposition inconnue.");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.trade_offer_remove($1) AS done", [id]);
    if (!row?.done) throw notVisible();
    return { done: true };
  });
}

// Proposition directe : un message dans la conversation (avec la première
// carte proposée), puis l'échange qui s'y rattache.
async function propose(db, me, body, allowed) {
  const to = tradeId(body.to, "Joueur inconnu.");
  const give = cardList(body.give, "Je propose");
  const want = cardList(body.want, "Je cherche");
  const offer =
    body.offer === undefined || body.offer === null
      ? null
      : tradeId(body.offer, "Proposition inconnue.");
  return run(db, me, async (tx) => {
    const {
      rows: [can],
    } = await tx.query("SELECT myvault.trade_can_propose($1,$2) AS ok", [
      to,
      allowed,
    ]);
    if (!can?.ok)
      throw new HttpError(403, "Ce joueur ne reçoit pas d’échange.");
    const text = `⇄ Proposition d’échange : ${names(give)} contre ${names(want)}`;
    const sent = await messages.startIn(
      tx,
      me,
      { id: to },
      { text, card: give[0] },
    );
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.trade_create($1,$2,$3,$4,$5,$6) AS id", [
      to,
      give,
      want,
      offer,
      sent.message.id,
      allowed,
    ]);
    return {
      id: row.id,
      conversationId: sent.conversationId,
      notify: { ...sent.notify, trade: { action: "propose", give, want } },
    };
  });
}

// Mes échanges : mes propositions en ligne et mes échanges avec les autres.
async function mine(db, me, query, allowed) {
  const { before } = query;
  return run(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT item FROM myvault.my_trades(NULL,$1,$2,$3) AS item",
      [...cursorOf(before, "Page d’échanges non valide."), PAGE_SIZE + 1],
    );
    const trades = rows.slice(0, PAGE_SIZE).map((row) => tradeOut(row.item));
    const last = trades.at(-1);
    const result = {
      trades,
      next: nextCursor(rows, last?.updatedAt, last?.id),
    };
    if (before === undefined) {
      const { rows: own } = await tx.query(
        "SELECT item FROM myvault.trade_offer_feed('mine',NULL,NULL,NULL,$1,$2) AS item",
        [50, allowed],
      );
      result.offers = own.map((row) => offerOut(row.item));
    }
    return result;
  });
}

// Échanges avec un joueur (dans votre conversation).
async function withPlayer(db, me, id) {
  tradeId(id, "Joueur inconnu.");
  return run(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT item FROM myvault.my_trades($1,NULL,NULL,50) AS item",
      [id],
    );
    return { trades: rows.map((row) => tradeOut(row.item)) };
  });
}

// Accepter, refuser, annuler ou clôturer. Un petit message prévient l'autre
// joueur dans la conversation (s'il peut encore le recevoir).
async function answer(db, me, body) {
  const id = tradeId(body.id);
  if (!Object.hasOwn(ACTIONS, body.action))
    throw new HttpError(400, "Action non valide.");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.trade_answer($1,$2) AS trade", [
      id,
      body.action,
    ]);
    if (!row?.trade)
      throw new HttpError(
        409,
        "Cet échange a changé entre-temps. Recharge la page.",
      );
    const trade = tradeOut(row.trade);
    let notify = null;
    const {
      rows: [target],
    } = await tx.query(
      "SELECT conversation_id FROM myvault.message_target($1)",
      [trade.other.id],
    );
    if (target?.conversation_id)
      try {
        await tx.query("SAVEPOINT trade_note");
        ({ notify } = await messages.sendIn(tx, me, target.conversation_id, {
          text: ACTIONS[body.action],
          card: null,
        }));
        await tx.query("RELEASE SAVEPOINT trade_note");
      } catch (error) {
        // La conversation est fermée de son côté : l'échange change quand
        // même, sans message.
        await tx.query("ROLLBACK TO SAVEPOINT trade_note");
        if (!(error instanceof HttpError)) throw error;
      }
    if (notify)
      notify.trade = {
        action: body.action,
        give: trade.give,
        want: trade.want,
      };
    return { trade, notify };
  });
}

async function review(db, me, body) {
  const id = tradeId(body.id);
  if (!Number.isInteger(body.stars) || body.stars < 1 || body.stars > 5)
    throw new HttpError(400, "Choisis de 1 à 5 étoiles.");
  const text = cleanText(body.text, 300, "Ton avis");
  return run(db, me, async (tx) => {
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.trade_review($1,$2,$3) AS done", [
      id,
      body.stars,
      text,
    ]);
    if (!row?.done) throw new HttpError(409, "Tu as déjà noté cet échange.");
    return { done: true, stars: body.stars };
  });
}

// Avis reçus par un joueur : la note et les avis, par page.
async function reviews(db, me, id, query, allowed) {
  tradeId(id, "Joueur inconnu.");
  const { before } = query;
  return run(db, me, async (tx) => {
    const { rows } = await tx.query(
      "SELECT item FROM myvault.trade_reviews_of($1,$2,$3,$4,$5) AS item",
      [
        id,
        ...cursorOf(before, "Page d’avis non valide."),
        PAGE_SIZE + 1,
        allowed,
      ],
    );
    const items = rows.slice(0, PAGE_SIZE).map((row) => ({
      ...row.item,
      author: cleanPlayer(row.item.author),
    }));
    const last = items.at(-1);
    const result = {
      items,
      next: nextCursor(rows, last?.createdAt, last?.author?.id),
    };
    if (before === undefined) {
      const {
        rows: [r],
      } = await tx.query("SELECT myvault.trade_rating($1,$2) AS rating", [
        id,
        allowed,
      ]);
      result.rating = {
        count: Number(r.rating.count) || 0,
        average:
          r.rating.average === null ? null : Number(r.rating.average) || null,
        bars: r.rating.bars.map(Number),
      };
    }
    return result;
  });
}

module.exports = {
  pushTrade,
  offers,
  createOffer,
  removeOffer,
  propose,
  mine,
  withPlayer,
  answer,
  review,
  reviews,
  ACTIONS,
};
