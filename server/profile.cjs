// Profil du joueur (page Compte) : nom affiché, pseudo unique, avatar,
// « Qui peut voir ma collection ? » et choix de montrer la valeur.
// Pour l'instant, seul le propriétaire lit et modifie son profil : la sécurité
// par ligne de PostgreSQL l'impose (migration 007).
const { HttpError, displayName } = require("./security.cjs");
const { catalogId } = require("./collection-validation.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { containsLink } = require("./community-text.cjs");

// « Mes amis et mon lien » (link) a été retiré : il valait « Mes amis ».
const VISIBILITIES = ["private", "friends"];
// Pseudos qui pourraient faire croire à un compte officiel.
const RESERVED = new Set([
  "admin",
  "administrateur",
  "aide",
  "anonyme",
  "contact",
  "help",
  "moderateur",
  "moderation",
  "modo",
  "null",
  "officiel",
  "pokemon",
  "root",
  "staff",
  "support",
  "system",
  "systeme",
  "undefined",
]);

function handle(value) {
  if (value == null || value === "") return null;
  const h =
    typeof value === "string"
      ? value.trim().replace(/^@/, "").toLowerCase()
      : "";
  if (!/^[a-z0-9_]{3,20}$/.test(h))
    throw new HttpError(
      400,
      "Le pseudo doit faire de 3 à 20 caractères : lettres sans accent, chiffres ou _.",
    );
  if (RESERVED.has(h) || h.startsWith("myvault") || h.startsWith("dexvault"))
    throw new HttpError(400, "Ce pseudo est réservé. Choisis-en un autre.");
  return h;
}

const accountProfile = (user, row) => ({
  displayName: user.display_name,
  handle: row?.handle || null,
  avatarCardId: row?.avatar_card_id || null,
  visibility:
    row?.collection_visibility === "link"
      ? "friends"
      : row?.collection_visibility || "private",
  showValue: row?.show_value === true,
  showcase: Array.isArray(row?.showcase) ? row.showcase : [],
});

// Vitrine : au plus 3 clés de badges, sans doublon (famille, extension ou
// badge secret). Les badges sont calculés par l'appli à partir de la collection.
function showcaseKeys(value) {
  if (value === undefined) return null;
  if (
    !Array.isArray(value) ||
    value.length > 3 ||
    new Set(value).size !== value.length ||
    !value.every(
      (k) =>
        typeof k === "string" &&
        /^(f:[a-z]{2,20}|x:[a-z]{2,20}|s:[A-Za-z0-9._!-]{1,40})$/.test(k),
    )
  )
    throw new HttpError(400, "Vitrine non valide (3 badges au plus).");
  return value;
}

async function readProfile(db, userId) {
  return collectionTransaction(db, userId, async (tx) => {
    const {
      rows: [user],
    } = await tx.query("SELECT display_name FROM myvault.users WHERE id=$1", [
      userId,
    ]);
    const {
      rows: [row],
    } = await tx.query(
      "SELECT handle,avatar_card_id,collection_visibility,show_value,showcase FROM myvault.profiles WHERE user_id=$1",
      [userId],
    );
    return accountProfile(user, row);
  });
}

function profileIdentity(body) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new HttpError(400, "Profil non valide.");
  const name = displayName(body.displayName);
  const pseudo = handle(body.handle);
  const avatar =
    body.avatarCardId == null || body.avatarCardId === ""
      ? null
      : body.avatarCardId;
  if (avatar !== null && !catalogId(avatar))
    throw new HttpError(400, "Avatar non valide.");
  return { name, pseudo, avatar };
}

// Le nom est stocké dans le compte. La transaction appartient à l'appelant,
// qui enregistre aussi la ligne de profil.
async function writeProfileName(tx, userId, name) {
  if (containsLink(name)) {
    const {
      rows: [stored],
    } = await tx.query(
      "SELECT display_name FROM myvault.users WHERE id=$1 FOR UPDATE",
      [userId],
    );
    if (stored?.display_name !== name)
      throw new HttpError(
        400,
        "Les adresses de sites ne sont pas acceptées dans le nom affiché.",
      );
  }
  const {
    rows: [user],
  } = await tx.query(
    "UPDATE myvault.users SET display_name=$2 WHERE id=$1 RETURNING display_name",
    [userId, name],
  );
  return user;
}

async function writeProfile(db, userId, body) {
  const { name, pseudo, avatar } = profileIdentity(body);
  if (!VISIBILITIES.includes(body.visibility))
    throw new HttpError(400, "Réglage de confidentialité non valide.");
  if (typeof body.showValue !== "boolean")
    throw new HttpError(400, "Réglage de la valeur non valide.");
  const showcase = showcaseKeys(body.showcase);
  try {
    return await collectionTransaction(db, userId, async (tx) => {
      const user = await writeProfileName(tx, userId, name);
      const {
        rows: [previous],
      } = await tx.query(
        "SELECT handle FROM myvault.profiles WHERE user_id=$1",
        [userId],
      );
      // Un pseudo choisi ne peut plus être retiré, seulement changé.
      if (previous?.handle && !pseudo)
        throw new HttpError(400, "Choisis un pseudo.");
      const {
        rows: [row],
      } = await tx.query(
        `INSERT INTO myvault.profiles(user_id,handle,avatar_card_id,collection_visibility,show_value,showcase)
        VALUES ($1,$2,$3,$4,$5,coalesce($6::text[],'{}'))
        ON CONFLICT (user_id) DO UPDATE SET handle=EXCLUDED.handle,
          avatar_card_id=EXCLUDED.avatar_card_id,
          collection_visibility=EXCLUDED.collection_visibility,
          show_value=EXCLUDED.show_value,
          showcase=coalesce($6::text[],myvault.profiles.showcase), updated_at=now()
        RETURNING handle,avatar_card_id,collection_visibility,show_value,showcase`,
        [userId, pseudo, avatar, body.visibility, body.showValue, showcase],
      );
      return accountProfile(user, row);
    });
  } catch (e) {
    if (e.code === "23505")
      throw new HttpError(409, "Ce pseudo est déjà pris. Choisis-en un autre.");
    if (e.code === "22023") throw new HttpError(400, "Avatar non valide.");
    throw e;
  }
}

module.exports = {
  readProfile,
  writeProfile,
  handle,
  accountProfile,
  profileIdentity,
  writeProfileName,
};
