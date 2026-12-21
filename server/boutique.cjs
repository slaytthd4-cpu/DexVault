const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { BOOSTER_THEMES } = require("./boosters.cjs");
const { FRAMES, COVERS } = require("./rewards.cjs");

// Boutique (migration 048, demande d'Evan du 18 décembre 2026) : chaque XP
// gagnée rapporte autant d'éclats (la monnaie, « coins » dans le code ;
// server/levels.cjs), et les éclats achètent les boosters de thème, les
// cadres et les couvertures exclusives.
// Les titres et les décors légendaires ne s'achètent pas : ils se gagnent
// (badges, séries, niveau, server/rewards.cjs). Les prix ne viennent que
// d'ici : l'appli ne fait que les afficher.
const BOOSTER_PRICE = 1000;
const PRICES = {
  booster: BOOSTER_PRICE,
  ...Object.fromEntries(
    Object.entries(FRAMES).map(([id, p]) => ["frame:" + id, p]),
  ),
  ...Object.fromEntries(
    Object.entries(COVERS).map(([id, p]) => ["cover:" + id, p]),
  ),
};

async function balance(tx, me) {
  await tx.query(
    "INSERT INTO myvault.player_xp(user_id) VALUES ($1) ON CONFLICT DO NOTHING",
    [me],
  );
  const {
    rows: [row],
  } = await tx.query("SELECT coins FROM myvault.player_xp WHERE user_id=$1", [
    me,
  ]);
  return row.coins;
}

// Thèmes encore à gagner (un booster acheté ou fermé en promet déjà un).
async function themesLeft(tx, me) {
  const { rows } = await tx.query(
    "SELECT theme FROM myvault.boosters WHERE user_id=$1",
    [me],
  );
  const owned = new Set(rows.map((r) => r.theme).filter(Boolean));
  const closed = rows.filter((r) => !r.theme).length;
  return Math.max(
    0,
    BOOSTER_THEMES.filter((t) => !owned.has(t)).length - closed,
  );
}

async function shopState(tx, me) {
  const coins = await balance(tx, me);
  const { rows } = await tx.query(
    "SELECT reward FROM myvault.rewards WHERE user_id=$1 AND reward ~ '^(frame|cover):'",
    [me],
  );
  const owned = new Set(rows.map((r) => r.reward));
  const left = await themesLeft(tx, me);
  return {
    coins,
    booster: {
      price: BOOSTER_PRICE,
      left,
      total: BOOSTER_THEMES.length,
    },
    items: Object.entries(PRICES)
      .filter(([item]) => item !== "booster")
      .map(([item, price]) => ({ item, price, owned: owned.has(item) })),
  };
}

// Ce que la Boutique propose au compte connecté, avec son solde.
async function readShop(db, me) {
  return collectionTransaction(db, me, (tx) => shopState(tx, me));
}

// Achète un article : retire les éclats et le donne, en une seule fois.
// Un booster acheté arrive fermé, à ouvrir comme ceux d'avant.
async function buy(db, me, body) {
  const item = body?.item;
  if (typeof item !== "string" || !Object.hasOwn(PRICES, item))
    throw new HttpError(400, "Article non valide.");
  const price = PRICES[item];
  return collectionTransaction(db, me, async (tx) => {
    await balance(tx, me);
    const {
      rows: [row],
    } = await tx.query(
      "SELECT coins FROM myvault.player_xp WHERE user_id=$1 FOR UPDATE",
      [me],
    );
    let reason = null;
    if (item === "booster") {
      if ((await themesLeft(tx, me)) < 1)
        throw new HttpError(409, "Tu as déjà tous les thèmes.");
    } else {
      const { rows: owned } = await tx.query(
        "SELECT 1 FROM myvault.rewards WHERE user_id=$1 AND reward=$2",
        [me, item],
      );
      if (owned.length) throw new HttpError(409, "Tu l’as déjà.");
    }
    if (row.coins < price)
      throw new HttpError(409, "Pas assez d’éclats pour l’instant.");
    await tx.query(
      "UPDATE myvault.player_xp SET coins=coins-$2, updated_at=now() WHERE user_id=$1",
      [me, price],
    );
    const {
      rows: [purchase],
    } = await tx.query(
      "INSERT INTO myvault.purchases(user_id,item,price) VALUES ($1,$2,$3) RETURNING id",
      [me, item, price],
    );
    if (item === "booster") {
      reason = "achat-" + purchase.id.replace(/-/g, "").slice(0, 20);
      await tx.query(
        "INSERT INTO myvault.boosters(user_id,reason) VALUES ($1,$2)",
        [me, reason],
      );
    } else
      await tx.query(
        "INSERT INTO myvault.rewards(user_id,reward,seen) VALUES ($1,$2,true)",
        [me, item],
      );
    return { ...(await shopState(tx, me)), bought: item, reason };
  });
}

module.exports = { BOOSTER_PRICE, PRICES, readShop, buy };
