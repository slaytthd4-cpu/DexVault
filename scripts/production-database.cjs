// Base du vrai site dexvault.fr (docs/PASSAGE.md).
//
// Fabrique le SQL des migrations qui manquent à la base de production
// (myvault_v2). Rien n'est envoyé d'ici : deployment/production.py transmet ce
// SQL au serveur, avec le compte propriétaire de la base.
//
//   node scripts/production-database.cjs migrations
//
// - Chaque fichier de database/migrations/ dont la version manque dans
//   myvault.schema_migrations est appliqué, dans l'ordre. Les numéros absents
//   (025 n'existe pas) ne gênent pas.
// - Tout s'exécute en UNE transaction : à la moindre erreur, la base reste
//   exactement comme avant.
// - Le SQL refuse de tourner ailleurs que dans myvault_v2, et sur une base qui
//   n'a pas au moins la version 19 (la dernière de l'ancienne version).
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const BASE = "myvault_v2";
const VERSION_MINIMALE = 19;

function migrations() {
  return fs
    .readdirSync(path.join(root, "database/migrations"))
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
}

// Retire le BEGIN;/COMMIT; propre à chaque fichier : une seule transaction
// pour tout.
function sansTransaction(sql, file) {
  const lines = sql.split("\n");
  const begin = lines.filter((l) => l.trim() === "BEGIN;").length;
  const commit = lines.filter((l) => l.trim() === "COMMIT;").length;
  if (begin !== 1 || commit !== 1)
    throw Error(file + " : un BEGIN; et un COMMIT; attendus.");
  if (/myvault_beta/.test(sql))
    throw Error(file + " : nom de la base d'essai dans une migration.");
  return lines
    .filter((l) => l.trim() !== "BEGIN;" && l.trim() !== "COMMIT;")
    .join("\n");
}

function migrationsManquantes() {
  const parts = [];
  for (const file of migrations()) {
    const version = Number(file.slice(0, 3));
    const sql = sansTransaction(
      fs.readFileSync(path.join(root, "database/migrations", file), "utf8"),
      file,
    );
    parts.push(
      `-- ${file}`,
      `SELECT EXISTS (SELECT 1 FROM myvault.schema_migrations WHERE version = ${version}) AS deja \\gset`,
      "\\if :deja",
      "\\else",
      `\\echo 'Migration ${file}'`,
      sql,
      "\\endif",
    );
  }
  return [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    `DO $garde$
BEGIN
  IF current_database() <> '${BASE}' THEN
    RAISE EXCEPTION 'Refusé : réservé à la base ${BASE}.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'myvault') THEN
    RAISE EXCEPTION 'Refusé : la base ${BASE} n''est pas installée.';
  END IF;
  IF (SELECT coalesce(max(version), 0) FROM myvault.schema_migrations) < ${VERSION_MINIMALE} THEN
    RAISE EXCEPTION 'Refusé : la base doit être au moins à la version ${VERSION_MINIMALE}.';
  END IF;
END
$garde$;`,
    ...parts,
    "SELECT 'VERSION ' || max(version) FROM myvault.schema_migrations;",
    "COMMIT;",
    "",
  ].join("\n");
}

module.exports = { migrations, migrationsManquantes, BASE, VERSION_MINIMALE };

if (require.main === module) {
  if (process.argv[2] === "migrations")
    process.stdout.write(migrationsManquantes());
  else {
    console.error("Usage : node scripts/production-database.cjs migrations");
    process.exit(2);
  }
}
