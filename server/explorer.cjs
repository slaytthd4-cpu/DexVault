const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { catalogCard } = require("./players.cjs");
const { cleanAuthor } = require("./posts.cjs");
const { communityName, containsContact } = require("./community-text.cjs");

function collectorIdentity({ id, handle, displayName, avatarCardId }) {
  return {
    id,
    handle,
    displayName: communityName(displayName, handle),
    avatarCardId,
  };
}

function collector(player) {
  const { favoritePokemon, grailCardId } = player;
  return {
    ...collectorIdentity(player),
    favoritePokemon:
      favoritePokemon && !containsContact(favoritePokemon)
        ? favoritePokemon
        : "",
    grailCardId,
  };
}

function searchTerm(value) {
  const invalid = () => new HttpError(400, "Recherche non valide.");
  if (typeof value !== "string" || value.length > 280) throw invalid();
  const term = value
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLowerCase();
  if (!term || [...term].length > 70 || /[\p{Cc}\p{Cf}]/u.test(term))
    throw invalid();
  if (term.startsWith("#") && !/^#[\p{L}\p{N}\p{M}_]{1,40}$/u.test(term))
    throw invalid();
  if (term.startsWith("@") && !/^@[a-z0-9_]{1,20}$/.test(term)) throw invalid();
  return term;
}

async function dashboard(db, me, testers) {
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [{ result }],
    } = await tx.query("SELECT myvault.explore_dashboard($1) AS result", [
      testers,
    ]);
    return {
      hashtags: result.hashtags,
      cards: result.cards.filter(({ cardId }) => catalogCard(cardId)),
      catches: result.catches.map(cleanAuthor),
      collectors: result.collectors.map(collector),
    };
  });
}

// Premier lancement : les dresseurs les plus suivis (022_dresseurs.sql).
async function trainers(db, me, testers) {
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [{ result }],
    } = await tx.query("SELECT myvault.explore_trainers($1) AS result", [
      testers,
    ]);
    return { collectors: result.collectors.map(collector) };
  });
}

async function search(db, me, q, testers) {
  const term = searchTerm(q);
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [{ result }],
    } = await tx.query("SELECT myvault.explore_search($1,$2) AS result", [
      term,
      testers,
    ]);
    return {
      hashtags: result.hashtags,
      collectors: result.collectors.map(collector),
    };
  });
}

async function doubles(db, me, card, testers) {
  if (!catalogId(card) || !catalogCard(card))
    throw new HttpError(400, "Choisis une carte du catalogue.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [{ result }],
    } = await tx.query("SELECT myvault.explore_doubles($1,$2) AS result", [
      card,
      testers,
    ]);
    return { collectors: result.collectors.map(collectorIdentity) };
  });
}

async function preferences(db, me, enabled = null) {
  try {
    return await collectionTransaction(db, me, async (tx) => {
      const {
        rows: [result],
      } = await tx.query(
        'SELECT myvault.explore_doubles_setting($1) AS "shareDoubles"',
        [enabled],
      );
      return result;
    });
  } catch (error) {
    if (error.code === "22023")
      throw new HttpError(
        400,
        "Choisis d’abord un pseudo pour partager tes doubles.",
      );
    throw error;
  }
}

module.exports = { dashboard, search, trainers, doubles, preferences };
