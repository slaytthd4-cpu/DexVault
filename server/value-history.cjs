// Historique de la valeur : un point par compte et par jour (jour de Paris).
//
// - Chaque heure, le serveur enregistre le point du jour de chaque compte dès
//   qu'un nouveau jour commence ou que Cardmarket a publié de nouvelles cotes.
// - Quand une collection est enregistrée, le point du jour est mis à jour.
// - Le calcul est celui de l'appli (dist/js/collection/valuation-core.js).
// - Sans cotes Cardmarket en mémoire, rien n'est enregistré : pas de fausse
//   chute à zéro sur la courbe.
const {
  sealedTotals,
  valueTotals,
} = require("../dist/js/collection/valuation-core.js");
const { collectionTransaction } = require("./collection.cjs");

const parisDay = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(date);

function createValueHistory(db, priceService, { now = () => new Date() } = {}) {
  let lastRun = null;

  // Enregistre (ou met à jour) le point du jour d'un compte. `state` : la
  // collection qui vient d'être enregistrée ; sinon elle est lue en base.
  async function record(owner, state) {
    const prices = priceService.current();
    if (!prices) return false;
    return collectionTransaction(db, owner, async (tx) => {
      let content = state;
      if (!content) {
        const {
          rows: [row],
        } = await tx.query(
          "SELECT content FROM myvault.collection_snapshots WHERE owner_id=$1",
          [owner],
        );
        if (!row) return false; // aucune collection : aucun point
        content = row.content;
      }
      const cards = Array.isArray(content?.cards) ? content.cards : [];
      const totals = valueTotals(cards, prices.priceOf);
      // Le scellé a sa propre valeur et sa propre courbe.
      const sealed = sealedTotals(
        Array.isArray(content?.sealed) ? content.sealed : [],
        prices.priceOf,
      );
      await tx.query(
        `INSERT INTO myvault.value_history(owner_id,day,value_cents,copies,valued,unvalued,prices_date,sealed_cents)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT(owner_id,day) DO UPDATE SET value_cents=EXCLUDED.value_cents,
          copies=EXCLUDED.copies,valued=EXCLUDED.valued,unvalued=EXCLUDED.unvalued,
          prices_date=EXCLUDED.prices_date,sealed_cents=EXCLUDED.sealed_cents,
          recorded_at=now()`,
        [
          owner,
          parisDay(now()),
          totals.cents,
          totals.copies,
          totals.valued,
          totals.unvalued,
          prices.updated,
          sealed.cents,
        ],
      );
      return true;
    });
  }

  // Cotes du jour de tous les produits scellés (migration 050) : Cardmarket ne
  // donne pas leur passé, DexVault le note pour dessiner leur courbe.
  async function recordSealedQuotes(prices) {
    const quotes = prices.sealedQuotes?.();
    if (!quotes || !Object.keys(quotes).length) return false;
    await db.query(
      `INSERT INTO myvault.sealed_quotes(day,quotes) VALUES($1,$2::jsonb)
      ON CONFLICT(day) DO UPDATE SET quotes=EXCLUDED.quotes,recorded_at=now()`,
      [parisDay(now()), JSON.stringify(quotes)],
    );
    return true;
  }

  // Cotes d'un produit scellé sur un an, de la plus ancienne à la plus récente.
  async function readSealedQuotes(product) {
    const { rows } = await db.query(
      `SELECT to_char(day,'YYYY-MM-DD') AS day,(quotes->>$1)::bigint AS cents
      FROM myvault.sealed_quotes
      WHERE day > $2::date - 366 AND quotes ? $1 ORDER BY day`,
      [String(product), parisDay(now())],
    );
    return rows.map((r) => ({ day: r.day, value: Number(r.cents) / 100 }));
  }

  // Point du jour de tous les comptes, une fois par jour et par fichier de cotes.
  async function recordAll() {
    try {
      await priceService.prices([]); // recharge les cotes si elles ont vieilli
    } catch {
      return 0; // Cardmarket indisponible : on réessaiera à la prochaine heure
    }
    const prices = priceService.current();
    if (!prices) return 0;
    const key = parisDay(now()) + "|" + prices.updated;
    if (key === lastRun) return 0;
    await recordSealedQuotes(prices).catch(() => false);
    const { rows } = await db.query("SELECT id FROM myvault.users");
    let done = 0;
    for (const { id } of rows) if (await record(id).catch(() => false)) done++;
    lastRun = key;
    return done;
  }

  // Points d'un compte, du plus ancien au plus récent. Le point du jour est
  // ajouté s'il manque encore (premier passage de la journée).
  async function read(owner) {
    const day = parisDay(now());
    const load = () =>
      collectionTransaction(db, owner, (tx) =>
        tx.query(
          `SELECT to_char(day,'YYYY-MM-DD') AS day,value_cents,copies,valued,unvalued,sealed_cents
          FROM myvault.value_history WHERE owner_id=$1 ORDER BY day`,
          [owner],
        ),
      );
    let { rows } = await load();
    if (rows.at(-1)?.day !== day && (await record(owner).catch(() => false)))
      ({ rows } = await load());
    return {
      today: day,
      points: rows.map((r) => ({
        day: r.day,
        value: Number(r.value_cents) / 100,
        copies: r.copies,
        valued: r.valued,
        unvalued: r.unvalued,
        // null : jour d'avant la valeur du scellé (migration 051).
        sealed: r.sealed_cents === null ? null : Number(r.sealed_cents) / 100,
      })),
    };
  }

  return { record, recordAll, read, readSealedQuotes };
}

module.exports = { createValueHistory, parisDay };
