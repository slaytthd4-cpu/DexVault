// Base du site d'essai (scripts/beta-database.cjs) : installation complète
// dans une base vide, refus hors de myvault_beta ou sur une base déjà
// installée, faux joueurs écrits malgré la sécurité par ligne et sans
// doublon si on les relance.
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const beta = require("./beta-database.cjs");

// PGlite n'a qu'une base, « postgres », et ne connaît pas les commandes psql.
const local = (sql) =>
  sql
    .replace("\\set ON_ERROR_STOP on\n", "")
    .replaceAll(
      "current_database() <> 'myvault_beta'",
      "current_database() <> 'postgres'",
    )
    .replace("ON DATABASE myvault_beta TO", "ON DATABASE postgres TO");

(async () => {
  const install = beta.installation();
  const joueurs = beta.fauxJoueurs();
  assert(
    !/myvault_authapp|myvault_v2/.test(install),
    "noms de production remplacés",
  );
  assert(!/myvault_v2/.test(joueurs));
  assert.equal(install.match(/^BEGIN;$/gm).length, 1, "une seule transaction");
  assert.equal(install.match(/^COMMIT;$/gm).length, 1);
  // Nouvelles migrations : chaque fichier n'est appliqué que si sa version
  // manque, en une transaction, et jamais sur une base vide.
  const maj = beta.nouvellesMigrations();
  assert(
    !/myvault_authapp|myvault_v2/.test(maj),
    "noms remplacés (mise à jour)",
  );
  assert.equal(
    maj.match(/^BEGIN;$/gm).length,
    1,
    "une transaction (mise à jour)",
  );
  assert.equal(maj.match(/^COMMIT;$/gm).length, 1);
  assert.match(maj, /n''est pas encore installée/);
  for (const [, numero] of install.matchAll(/^-- (\d{3})_[a-z0-9_]+\.sql$/gm))
    assert(
      maj.includes(
        `WHERE version = ${Number(numero)}) AS deja \\gset\n\\if :deja\n\\else`,
      ),
      "migration " + numero + " protégée",
    );
  assert.equal(
    maj.match(/^\\if :deja$/gm).length,
    maj.match(/^\\endif$/gm).length,
  );
  for (const [handle] of beta.JOUEURS)
    assert.match(handle, /^[a-z0-9_]{3,20}$/, "pseudo valide : " + handle);

  const db = new PGlite();
  await assert.rejects(
    () => db.exec(install.replace("\\set ON_ERROR_STOP on\n", "")),
    /réservée à la base myvault_beta/,
    "refus dans une autre base",
  );
  await db.exec("ROLLBACK");
  await assert.rejects(
    () => db.exec(joueurs.replace("\\set ON_ERROR_STOP on\n", "")),
    /réservés à la base myvault_beta/,
  );
  await db.exec("ROLLBACK");
  await db.exec(`CREATE ROLE myvault_beta NOSUPERUSER NOBYPASSRLS;
    CREATE ROLE myvault_betaapp NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT CREATE ON DATABASE postgres TO myvault_beta;
    GRANT CREATE ON SCHEMA public TO myvault_beta;
    SET ROLE myvault_beta;`);
  await db.exec(local(install));
  const one = async (q) => (await db.query(q)).rows[0];
  const n = async (q) => Number((await one(q)).n);
  assert.equal(
    await n("SELECT max(version) n FROM myvault.schema_migrations"),
    Number(
      require("node:fs")
        .readdirSync("database/migrations")
        .sort()
        .pop()
        .slice(0, 3),
    ),
    "toutes les migrations",
  );
  assert(
    (await n("SELECT count(*) n FROM myvault.catalog_cards")) > 20000,
    "catalogue",
  );
  await assert.rejects(() => db.exec(local(install)), /déjà installée/);
  await db.exec("ROLLBACK");

  // Droits du site : alwaysdata les remplace par une lecture de tout quand
  // il ouvre la connexion ; « droits » doit rendre exactement les mêmes.
  const privileges = async () =>
    JSON.stringify(
      (
        await db.query(`SELECT 't' k, table_schema||'.'||table_name o, privilege_type p
          FROM information_schema.role_table_grants WHERE grantee='myvault_betaapp'
        UNION SELECT 'c', table_name||'.'||column_name, privilege_type
          FROM information_schema.column_privileges WHERE grantee='myvault_betaapp'
        UNION SELECT 'f', routine_name, privilege_type
          FROM information_schema.role_routine_grants WHERE grantee='myvault_betaapp'
        UNION SELECT 's', nspname, 'USAGE' FROM pg_namespace
          WHERE has_schema_privilege('myvault_betaapp', oid, 'USAGE') AND nspname LIKE 'myvault%'
        ORDER BY 1, 2, 3`)
      ).rows,
    );
  const avant = await privileges();
  await db.exec(`REVOKE ALL ON ALL TABLES IN SCHEMA myvault, myvault_auth FROM myvault_betaapp;
    GRANT SELECT ON ALL TABLES IN SCHEMA myvault, myvault_auth TO myvault_betaapp;`);
  assert.notEqual(await privileges(), avant);
  await db.exec(local(beta.droits()));
  assert.equal(
    await privileges(),
    avant,
    "droits du site rétablis à l'identique",
  );
  assert.equal(
    (
      await one(
        "SELECT has_table_privilege('myvault_betaapp','myvault.owned_copies','SELECT') AS r",
      )
    ).r,
    false,
    "le site ne lit pas les collections directement",
  );

  await db.exec(local(joueurs));
  await db.exec(local(joueurs)); // relancé : rien en double
  // Le propriétaire voit tout grâce à ses règles de sauvegarde.
  assert.equal(
    await n("SELECT count(*) n FROM myvault.users"),
    beta.JOUEURS.length,
  );
  assert.equal(
    await n("SELECT count(*) n FROM myvault.profiles"),
    beta.JOUEURS.length,
  );
  assert.equal(
    await n("SELECT count(*) n FROM myvault.follows"),
    beta.JOUEURS.length * 2,
  );
  assert.equal(await n("SELECT count(*) n FROM myvault.posts"), 5);
  assert.equal(
    await n(
      "SELECT count(*) n FROM myvault.users WHERE email NOT LIKE '%@faux-joueur.invalid'",
    ),
    0,
    "aucune vraie adresse",
  );

  // Le rôle du site garde ses limites : pas de lecture directe des collections.
  await db.exec("RESET ROLE; SET ROLE myvault_betaapp;");
  await assert.rejects(
    () => db.query("SELECT 1 FROM myvault.owned_copies"),
    /permission denied/,
  );
  await db.exec("RESET ROLE");
  console.log("PASS: base d'essai — installation, garde-fous et faux joueurs.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
