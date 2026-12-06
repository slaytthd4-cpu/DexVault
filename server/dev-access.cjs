// Fonctions en développement : la nouvelle navigation avec l'Espace Commu,
// la messagerie et les profils publics (docs/COMMUNAUTE.md).
// Elles sont réservées aux pseudos listés ici ; les autres joueurs ne voient
// pas leurs boutons et le serveur leur refuse l'accès.
//
// En production, la liste vient de ACCES_DEVELOPPEMENT dans myvault.env
// (pseudos séparés par des virgules, « * » pour tout le monde) ; sans ce
// réglage, elle vaut DEFAULT_TESTERS. Pour tout ouvrir : ACCES_DEVELOPPEMENT=*
// (c'est le cas sur le site d'essai, docs/BETA.md).
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");

const DEFAULT_TESTERS = ["slaytthd"];
// Un pseudo change rarement : on le relit au plus une fois par minute.
const CACHE_MS = 60000;

// null = tout le monde ; sinon la liste des pseudos autorisés (en minuscules).
function devTesters(value) {
  if (value == null || value.trim() === "") return DEFAULT_TESTERS;
  if (value.trim() === "*") return null;
  return value
    .split(",")
    .map((h) => h.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
}

function createDevAccess(db, testers = null, now = () => Date.now()) {
  const allowedHandles = testers && new Set(testers);
  const cache = new Map();
  async function allowed(userId) {
    if (!allowedHandles) return true;
    if (!userId) return false;
    const known = cache.get(userId);
    if (known && now() - known.at < CACHE_MS) return known.ok;
    const {
      rows: [row],
    } = await collectionTransaction(db, userId, (tx) =>
      tx.query("SELECT handle FROM myvault.profiles WHERE user_id=$1", [
        userId,
      ]),
    );
    const ok = !!row?.handle && allowedHandles.has(row.handle);
    if (cache.size > 5000) cache.clear();
    cache.set(userId, { ok, at: now() });
    return ok;
  }
  // Sans compte, la route répond elle-même « Reconnectez-vous » ; avec un
  // compte non autorisé, refus.
  const guard =
    (session, message = "Cette partie est en développement.") =>
    async (req, res, next) => {
      const user = await session.currentUser(req, res);
      if (user && !(await allowed(user.id))) throw new HttpError(403, message);
      next();
    };
  return { restricted: !!allowedHandles, allowed, guard };
}

module.exports = { createDevAccess, devTesters, DEFAULT_TESTERS };
