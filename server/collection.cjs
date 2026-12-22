const { HttpError } = require("./security.cjs");

const { validateCollection } = require("./collection-validation.cjs");
const { coverExclusives } = require("../dist/js/binders/cover-options.js");

const emptyCollection = { cards: [], binders: [], wishes: [], lists: [] };

async function collectionTransaction(db, owner, fn) {
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('myvault.user_id',$1,true)", [owner]);
    return fn(tx);
  });
}

async function readCollection(db, owner, knownRevision) {
  return collectionTransaction(db, owner, async (tx) => {
    const {
      rows: [row],
    } = await tx.query(
      "SELECT revision,CASE WHEN revision=$2 THEN NULL ELSE content END AS state FROM myvault.collection_snapshots WHERE owner_id=$1",
      [owner, knownRevision],
    );
    return row || { revision: 0, state: emptyCollection };
  });
}

async function writeCollection(db, owner, body) {
  if (body.accountId !== owner)
    throw new HttpError(409, "Le compte actif a changé. Rechargez DexVault.");
  const revision = body.revision;
  if (!Number.isInteger(revision) || revision < 0 || revision >= 2147483647)
    throw new HttpError(400, "Version de collection non valide.");
  const state = validateCollection(body.state);
  const content = JSON.stringify(state);
  return collectionTransaction(db, owner, async (tx) => {
    const exclusive = [
      ...new Set(
        state.binders
          .flatMap((b) => [b.cover?.pattern, b.cover?.art])
          .filter((pattern) => Object.hasOwn(coverExclusives, pattern || "")),
      ),
    ];
    if (exclusive.length) {
      const { rows } = await tx.query(
        "SELECT reward FROM myvault.rewards WHERE user_id=$1 AND reward = ANY($2::text[])",
        [owner, exclusive.map((pattern) => "cover:" + pattern)],
      );
      if (rows.length !== exclusive.length)
        throw new HttpError(403, "Cette couverture n’est pas encore gagnée.");
    }
    const params = [owner, content];
    const { rows } =
      revision === 0
        ? await tx.query(
            "INSERT INTO myvault.collection_snapshots(owner_id,content,revision) VALUES($1,$2::jsonb,1) ON CONFLICT DO NOTHING RETURNING revision",
            params,
          )
        : await tx.query(
            "UPDATE myvault.collection_snapshots SET content=$2::jsonb,revision=revision+1 WHERE owner_id=$1 AND revision=$3 RETURNING revision",
            [...params, revision],
          );
    if (rows.length === 1) return rows[0];
    // Un nouvel essai après une réponse perdue est sans effet si l'état est déjà enregistré.
    const { rows: replay } = await tx.query(
      "SELECT 1 FROM myvault.collection_snapshots WHERE owner_id=$1 AND content=$2::jsonb AND revision=$3",
      [...params, revision + 1],
    );
    if (replay.length === 1) return { revision: revision + 1 };
    throw new HttpError(
      409,
      "La collection a changé sur un autre appareil. La version en ligne va être rechargée.",
    );
  });
}

module.exports = { readCollection, writeCollection, collectionTransaction };
