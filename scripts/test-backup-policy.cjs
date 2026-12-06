// Migration 004 : le propriétaire de la base (compte de la sauvegarde) peut lire
// toutes les lignes personnelles ; il ne peut pas écrire pour un autre compte ;
// le rôle du site reste limité à son propre compte.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
const tables = [
  "owned_copies",
  "binders",
  "binder_slots",
  "wishlists",
  "wishlist_entries",
  "mutation_requests",
  "collection_snapshots",
];
(async () => {
  const db = new PGlite();
  for (const file of ["001_initial.sql", "002_auth.sql"])
    await db.exec(read(file));
  await db.exec("CREATE ROLE myvault_authapp NOLOGIN NOSUPERUSER NOBYPASSRLS");
  await db.exec(
    fs
      .readFileSync("database/auth-grants.sql", "utf8")
      .replace("GRANT CONNECT ON DATABASE myvault_v2 TO myvault_authapp;", ""),
  );
  await db.exec(read("003_collection_sync.sql"));
  // Deux comptes avec chacun une collection.
  const ids = [];
  for (const email of ["a@example.com", "b@example.com"]) {
    const { rows } = await db.query(
      "INSERT INTO myvault.users(email, display_name, password_hash) VALUES ($1, 'T', repeat('x', 40)) RETURNING id",
      [email],
    );
    ids.push(rows[0].id);
    await db.query(
      "INSERT INTO myvault.collection_snapshots(owner_id, revision, content) VALUES ($1, 1, '{}')",
      [rows[0].id],
    );
  }
  // Propriétaire comme chez alwaysdata : ni superutilisateur ni BYPASSRLS.
  await db.exec("CREATE ROLE proprio NOSUPERUSER NOBYPASSRLS");
  await db.exec("GRANT USAGE ON SCHEMA myvault TO proprio");
  await db.exec(
    "GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA myvault TO proprio",
  );
  for (const t of [...tables, "schema_migrations"])
    await db.exec(`ALTER TABLE myvault.${t} OWNER TO proprio`);
  await db.exec("ALTER FUNCTION myvault.current_user_id() OWNER TO proprio");

  await db.exec("SET ROLE proprio");
  const count = async () =>
    (
      await db.query(
        "SELECT count(*)::int AS n FROM myvault.collection_snapshots",
      )
    ).rows[0].n;
  assert.equal(
    await count(),
    0,
    "avant 004, la sécurité forcée cache tout au propriétaire",
  );
  await db.exec(read("004_backup_read.sql"));
  assert.equal(
    await count(),
    2,
    "après 004, le propriétaire lit tous les comptes",
  );
  for (const t of tables) await db.query(`SELECT * FROM myvault.${t}`);
  await assert.rejects(
    db.query(
      "INSERT INTO myvault.collection_snapshots(owner_id, revision, content) VALUES ($1, 2, '{}')",
      [ids[0]],
    ),
    "aucune écriture ouverte",
  );

  await db.exec("RESET ROLE; SET ROLE myvault_authapp");
  assert.equal(await count(), 0, "le site ne voit rien sans compte fixé");
  await db.exec(`SELECT set_config('myvault.user_id', '${ids[0]}', false)`);
  assert.equal(await count(), 1, "le site ne voit que le compte fixé");
  console.log(
    "PASS: sauvegarde — le propriétaire lit tout (lecture seule), le site reste limité à son compte.",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
