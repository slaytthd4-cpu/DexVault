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
  // Authentifications fictives : 4 demandes (2 votes terminés), leurs votes
  // et leurs avis, sans doublon au second passage.
  assert.equal(await n("SELECT count(*) n FROM myvault.legit_checks"), 4);
  assert.equal(
    await n(
      "SELECT count(*) n FROM myvault.legit_checks WHERE ends_at < now()",
    ),
    2,
    "deux votes terminés",
  );
  assert.equal(await n("SELECT count(*) n FROM myvault.legit_votes"), 21);
  assert.equal(await n("SELECT count(*) n FROM myvault.legit_reviews"), 11);
  assert.equal(
    await n(
      "SELECT count(*) n FROM myvault.users WHERE email NOT LIKE '%@faux-joueur.invalid'",
    ),
    0,
    "aucune vraie adresse",
  );

  // Compte de démonstration : rempli une seule fois, sans rien effacer.
  await assert.rejects(
    () => db.exec(local(beta.compteDemo("Personne"))),
    /0 compte\(s\) trouvé/,
    "refus si aucun compte ne porte ce nom",
  );
  await db.exec("ROLLBACK");
  assert.throws(() => beta.compteDemo("x'; DROP TABLE"), /non valide/);
  const { id: testId } =
    await one(`INSERT INTO myvault.users(email, display_name, password_hash, birth_date)
    VALUES ('test@exemple.invalid', 'Test', 'compte-de-test-sans-mot-de-passe', '2000-01-01') RETURNING id`);
  await db.exec(`SELECT set_config('myvault.user_id', '${testId}', false);
    INSERT INTO myvault.profiles(user_id, handle, profile_visibility) VALUES ('${testId}', 'testeur', 'public');
    INSERT INTO myvault.collection_snapshots(owner_id, revision, content) VALUES ('${testId}', 4,
      '{"cards":[{"id":"perso","cardId":"base1-1","name":"Alakazam","qty":1}],"binders":[],"wishes":[],"lists":[]}');
    SELECT set_config('myvault.user_id', '', false);`);
  await db.exec(local(beta.compteDemo("Test")));
  await db.exec(local(beta.compteDemo("testeur"))); // relancé (par le pseudo) : rien en double
  const instantane = await one(
    `SELECT revision, content FROM myvault.collection_snapshots WHERE owner_id = '${testId}'`,
  );
  const demo = beta.collectionDemo();
  assert.equal(instantane.revision, 5, "une seule mise à jour");
  assert.equal(
    instantane.content.cards.length,
    demo.cards.length + 1,
    "carte d'origine gardée",
  );
  assert.equal(instantane.content.cards[0].id, "perso");
  assert.equal(instantane.content.binders.length, 4);
  require("../server/collection-validation.cjs").validateCollection(
    instantane.content,
  );
  const compte = (table, colonne) =>
    n(`SELECT count(*) n FROM myvault.${table} WHERE ${colonne} = '${testId}'`);
  assert.equal(await compte("posts", "author_id"), 3);
  assert.equal(
    await compte("follows", "followed_id"),
    beta.JOUEURS.length,
    "abonnés",
  );
  assert.equal(await compte("follows", "follower_id"), 4, "abonnements");
  assert.equal(await compte("value_history", "owner_id"), 30);
  assert.equal(await n("SELECT count(*) n FROM myvault.post_replies"), 3);
  assert((await n("SELECT count(*) n FROM myvault.post_likes")) > 5);
  assert((await n("SELECT count(*) n FROM myvault.post_votes")) > 2);
  // Messages de démonstration : 5 conversations (dont 2 demandes), sans
  // doublon au second passage, et 4 faux joueurs avec une présence.
  assert.equal(
    await n(
      `SELECT count(*) n FROM myvault.conversations WHERE '${testId}' IN (user_a, user_b)`,
    ),
    5,
    "conversations",
  );
  // + 2 messages qui portent une proposition d'échange (Noah, Léa).
  assert.equal(await n("SELECT count(*) n FROM myvault.messages"), 12);
  assert.equal(
    await n(
      `SELECT count(*) n FROM myvault.conversation_members WHERE user_id = '${testId}' AND accepted`,
    ),
    3,
    "3 conversations ouvertes, 2 demandes",
  );
  assert.equal(await n("SELECT count(*) n FROM myvault.presence"), 4);
  // Échanges : 4 propositions des faux joueurs, 4 échanges avec le compte
  // (en attente, accepté, 2 terminés), 3 avis ; rien en double.
  assert.equal(await n("SELECT count(*) n FROM myvault.trade_offers"), 4);
  assert.deepEqual(
    (
      await db.query(
        "SELECT status, count(*)::int n, count(message_id)::int m FROM myvault.trades GROUP BY status ORDER BY status",
      )
    ).rows,
    [
      { status: "accepted", n: 1, m: 1 },
      { status: "closed", n: 2, m: 0 },
      { status: "pending", n: 1, m: 1 },
    ],
    "échanges de démonstration",
  );
  assert.equal(
    await n(
      `SELECT count(*) n FROM myvault.trade_reviews WHERE target_id = '${testId}'`,
    ),
    2,
    "avis reçus par le compte",
  );
  assert.equal(await n("SELECT count(*) n FROM myvault.trade_reviews"), 3);

  // Le rôle du site garde ses limites : pas de lecture directe des collections.
  await db.exec("RESET ROLE; SET ROLE myvault_betaapp;");
  await assert.rejects(
    () => db.query("SELECT 1 FROM myvault.owned_copies"),
    /permission denied/,
  );
  await db.exec("RESET ROLE");

  // Mot de passe perdu : nouvelle empreinte, sessions fermées, adresse affichée.
  const security = require("../server/security.cjs");
  const empreinte = await security.hashPassword("NouveauMotDePasse-1");
  assert.throws(() => beta.motDePasse("Test", "abc"), /Empreinte/);
  assert.throws(() => beta.motDePasse("x'; DROP", empreinte), /non valide/);
  await assert.rejects(
    () => db.exec(local(beta.motDePasse("Personne", empreinte))),
    /0 compte\(s\) trouvé/,
  );
  await db.exec("ROLLBACK");
  await db.exec(`INSERT INTO myvault_auth.sessions(token_hash, user_id, expires_at, idle_expires_at)
    VALUES ('${"a".repeat(64)}', '${testId}', now() + interval '1 day', now() + interval '1 day')`);
  const sorties = await db.exec(local(beta.motDePasse("testeur", empreinte)));
  const affiche = sorties.flatMap((r) => r.rows).find((r) => r.adresse);
  assert.equal(affiche.adresse, "t***@exemple.invalid", "adresse masquée");
  const { password_hash } = await one(
    `SELECT password_hash FROM myvault.users WHERE id = '${testId}'`,
  );
  assert(await security.verifyPassword("NouveauMotDePasse-1", password_hash));
  assert.equal(
    await n(
      `SELECT count(*) n FROM myvault_auth.sessions WHERE user_id = '${testId}'`,
    ),
    0,
    "sessions fermées",
  );
  // Pièces pour essayer la Boutique : seulement un vrai compte, ajoutées au
  // solde, nombre borné.
  assert.throws(() => beta.pieces("Test", "0"), /non valide/);
  assert.throws(() => beta.pieces("Test", "100001"), /non valide/);
  assert.throws(() => beta.pieces("x'; DROP", "10"), /non valide/);
  await assert.rejects(
    () => db.exec(local(beta.pieces("Personne", "10"))),
    /0 compte\(s\) trouvé/,
  );
  await db.exec("ROLLBACK");
  await db.exec(local(beta.pieces("testeur", "500")));
  const soldes = await db.exec(local(beta.pieces("Test", "250")));
  const solde = soldes.flatMap((r) => r.rows).find((r) => r.pieces != null);
  assert.equal(solde.pieces, 750);
  // Décors légendaires offerts : tous, à un vrai compte seulement, rejouable,
  // comme propriétaire de la base soumis à la sécurité par ligne.
  const { LEGEND_DECORS } = require("../server/rewards.cjs");
  assert.throws(() => beta.decorsLegendaires("x'; DROP"), /non valide/);
  await assert.rejects(
    () =>
      db.exec(
        beta.decorsLegendaires("Test").replace("\\set ON_ERROR_STOP on\n", ""),
      ),
    /réservé à la base myvault_beta/,
  );
  await db.exec("ROLLBACK");
  await assert.rejects(
    () => db.exec(local(beta.decorsLegendaires("Personne"))),
    /0 compte\(s\) trouvé/,
  );
  await db.exec("ROLLBACK");
  await db.exec("SET ROLE myvault_beta");
  await db.exec(local(beta.decorsLegendaires("testeur")));
  const offerts = await db.exec(local(beta.decorsLegendaires("Test")));
  await db.exec("RESET ROLE");
  assert.deepEqual(
    offerts.flatMap((r) => r.rows).flatMap((r) => r.decor || []),
    Object.keys(LEGEND_DECORS)
      .map((id) => "decor:" + id)
      .sort(),
  );

  // « retirer-themes » : seulement les thèmes des boosters achetés.
  assert.throws(() => beta.retirerThemes("x'; DROP"), /non valide/);
  await assert.rejects(
    () => db.exec(local(beta.retirerThemes("Personne"))),
    /exactement un/,
  );
  await db.exec("ROLLBACK");
  const {
    rows: [testeur],
  } = await db.query(
    "SELECT user_id AS id FROM myvault.profiles WHERE handle='testeur'",
  );
  await db.query("SELECT set_config('myvault.user_id', $1, false)", [
    testeur.id,
  ]);
  await db.query(
    `INSERT INTO myvault.boosters(user_id,reason,theme,opened_at) VALUES
      ($1,'achat-a','volcan',now()), ($1,'achat-b','ocean',now()),
      ($1,'achat-c',NULL,NULL), ($1,'bienvenue','hiver',now())`,
    [testeur.id],
  );
  await db.query(
    "UPDATE myvault.profiles SET banner='volcan' WHERE user_id=$1",
    [testeur.id],
  );
  await db.exec(local(beta.retirerThemes("testeur", { essai: true })));
  await db.query("SELECT set_config('myvault.user_id', $1, false)", [
    testeur.id,
  ]);
  assert.equal(
    await n("SELECT count(*) n FROM myvault.boosters"),
    4,
    "voir-themes ne change rien",
  );
  const retrait = (await db.exec(local(beta.retirerThemes("testeur")))).flatMap(
    (r) => r.rows,
  );
  assert.deepEqual(
    retrait
      .filter((r) => r.theme_retire)
      .map((r) => r.theme_retire)
      .sort(),
    ["ocean", "volcan"],
  );
  assert.deepEqual(
    retrait
      .filter((r) => r.booster_garde)
      .map((r) => r.booster_garde)
      .sort(),
    ["achat-c", "bienvenue"],
  );
  const etat = retrait.find((r) => r.theme_porte);
  assert.equal(etat.theme_porte, "dexvault");
  assert.equal(etat.pieces, 750);
  // Suppression des faux joueurs : eux et leurs données partent, le compte
  // Test garde sa collection, ses publications et ses abonnés réels.
  const supprimer = beta.supprimerFauxJoueurs();
  await assert.rejects(
    () => db.exec(supprimer.replace("\\set ON_ERROR_STOP on\n", "")),
    /réservée à la base myvault_beta/,
  );
  await db.exec("ROLLBACK");
  const avantTest = await one(
    `SELECT revision FROM myvault.collection_snapshots WHERE owner_id = '${testId}'`,
  );
  // Comme sur le serveur : propriétaire de la base, sans super-pouvoirs, la
  // sécurité par ligne s'applique.
  await db.exec("SET ROLE myvault_beta");
  await db.exec(local(supprimer));
  await db.exec(local(supprimer)); // relancé : rien à faire, pas d'erreur
  await db.exec("RESET ROLE");
  assert.equal(
    await n(
      "SELECT count(*) n FROM myvault.users WHERE email LIKE '%@faux-joueur.invalid'",
    ),
    0,
    "faux joueurs supprimés",
  );
  for (const table of [
    "posts",
    "listings",
    "trade_offers",
    "legit_checks",
    "presence",
  ])
    assert.equal(
      await n(`SELECT count(*) n FROM myvault.${table}`),
      table === "posts" ? 3 : 0,
      "plus rien des faux joueurs : " + table,
    );
  assert.equal(
    await n(`SELECT count(*) n FROM myvault.users WHERE id = '${testId}'`),
    1,
    "le compte Test reste",
  );
  assert.equal(await compte("posts", "author_id"), 3, "ses publications");
  assert.deepEqual(
    await one(
      `SELECT revision FROM myvault.collection_snapshots WHERE owner_id = '${testId}'`,
    ),
    avantTest,
    "sa collection",
  );
  assert.equal(await compte("value_history", "owner_id"), 30);
  assert.equal(await n("SELECT count(*) n FROM myvault.post_replies"), 0);
  assert.equal(await n("SELECT count(*) n FROM myvault.follows"), 0);

  console.log("PASS: base d'essai — installation, garde-fous et faux joueurs.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
