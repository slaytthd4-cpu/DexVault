// Niveaux (migration 044, server/levels.cjs) : courbe d'XP, objectifs du
// jour tirés pour chaque joueur, progression plafonnée côté collection,
// objectifs de l'Espace Commu comptés par le serveur, bonus des 3 objectifs,
// booster tous les 5 niveaux, niveau visible des autres seulement si le
// profil l'est, comptes bien séparés. Comptes fictifs.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const levels = require("../server/levels.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
(async () => {
  // Courbe : passer de n à n+1 demande 50 × n XP ; jamais au-delà de 100.
  assert.equal(levels.xpForLevel(1), 0);
  assert.equal(levels.xpForLevel(2), 50);
  assert.equal(levels.xpForLevel(10), 2250);
  for (const [xp, level] of [
    [0, 1],
    [49, 1],
    [50, 2],
    [149, 2],
    [150, 3],
    [2249, 9],
    [2250, 10],
    [247500, 100],
    [10 ** 7, 100],
  ])
    assert.equal(levels.levelOf(xp), level, xp + " XP");
  for (let l = 1; l <= 100; l++)
    assert.equal(levels.levelOf(levels.xpForLevel(l)), l);

  // Tirage : 2 objectifs collection différents + 1 Espace Commu, stable.
  for (let i = 0; i < 200; i++) {
    const id = "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
    const kinds = levels.pickObjectives(id, "2026-12-13");
    assert.deepEqual(kinds, levels.pickObjectives(id, "2026-12-13"));
    assert.equal(new Set(kinds).size, 3);
    assert.deepEqual(
      kinds.map((k) => levels.OBJECTIVES[k].side),
      ["collection", "collection", "commu"],
    );
  }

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
  await db.exec("CREATE ROLE proprio NOSUPERUSER NOBYPASSRLS");
  await db.exec("ALTER SCHEMA myvault OWNER TO proprio");
  for (const t of [
    "users",
    "schema_migrations",
    "owned_copies",
    "binders",
    "binder_slots",
    "wishlists",
    "wishlist_entries",
    "mutation_requests",
    "collection_snapshots",
  ])
    await db.exec(`ALTER TABLE myvault.${t} OWNER TO proprio`);
  await db.exec("ALTER FUNCTION myvault.current_user_id() OWNER TO proprio");
  await db.exec("GRANT myvault_authapp TO proprio");
  await db.exec("SET ROLE proprio");
  for (const file of [
    "004_backup_read.sql",
    "005_account_deletion.sql",
    "006_value_history.sql",
    "007_profiles.sql",
    "008_friends.sql",
    "009_friend_collection.sql",
    "010_push_subscriptions.sql",
    "011_badge_showcase.sql",
    "014_community.sql",
    "015_messages.sql",
    "016_moderation.sql",
    "017_public_profiles.sql",
    "018_posts.sql",
    "026_marche.sql",
    "029_authentification.sql",
    "032_authentification_photos.sql",
  ])
    await db.exec(read(file));
  await db.exec("RESET ROLE");
  await db.exec(read("021_age.sql"));
  await db.exec(read("038_age_espace_commu.sql"));
  await db.exec("SET ROLE proprio");
  await db.exec(read("039_commu_ferme_visibilite.sql"));
  await db.exec(read("043_boosters.sql"));
  await db.exec(read("044_niveaux.sql"));
  await db.exec("RESET ROLE");

  const ids = [];
  for (const email of ["a@example.com", "b@example.com"]) {
    const { rows } = await db.query(
      "INSERT INTO myvault.users(email, display_name, password_hash) VALUES ($1, 'T', repeat('x', 40)) RETURNING id",
      [email],
    );
    ids.push(rows[0].id);
  }
  const [a, b] = ids;
  await db.exec("SET ROLE myvault_authapp");
  const adapter = {
    query: (q, p) => db.query(q, p),
    transaction: (fn) => db.transaction(fn),
  };
  const asOwner = async (sql, params) => {
    await db.exec("RESET ROLE");
    await db.exec("SET ROLE proprio");
    try {
      return await db.query(sql, params);
    } finally {
      await db.exec("RESET ROLE");
      await db.exec("SET ROLE myvault_authapp");
    }
  };

  // Premier passage : niveau 1, 3 objectifs, rien de gagné.
  let s = await levels.readLevel(adapter, a);
  assert.equal(s.level, 1);
  assert.equal(s.xp, 0);
  assert.equal(s.levelNeed, 50);
  assert.equal(s.objectives.length, 3);
  assert.equal(s.bonus.done, false);
  assert.deepEqual(s.gained, []);

  // Demandes refusées.
  const commuKind = s.objectives[2].kind;
  for (const body of [
    null,
    { kind: "nimporte", count: 1 },
    { kind: commuKind, count: 1 },
    { kind: s.objectives[0].kind, count: 0 },
    { kind: s.objectives[0].kind, count: 1.5 },
  ])
    await assert.rejects(
      levels.addProgress(adapter, a, body),
      (e) => e.status === 400,
    );

  // Objectif collection pas tiré aujourd'hui : rien ne bouge.
  const other = Object.keys(levels.OBJECTIVES).find(
    (k) =>
      levels.OBJECTIVES[k].side === "collection" &&
      !s.objectives.some((o) => o.kind === k),
  );
  s = await levels.addProgress(adapter, a, { kind: other, count: 50 });
  assert.equal(s.xp, 0);

  // Objectifs collection : progression, réussite, plafond.
  let expected = 0;
  for (const o of s.objectives.slice(0, 2)) {
    if (o.target > 1) {
      s = await levels.addProgress(adapter, a, {
        kind: o.kind,
        count: o.target - 1,
      });
      assert.deepEqual(s.gained, []);
    }
    s = await levels.addProgress(adapter, a, { kind: o.kind, count: 5 });
    assert.deepEqual(
      s.gained.map((g) => g.kind),
      [o.kind],
    );
    expected += o.xp;
    assert.equal(s.xp, expected);
    s = await levels.addProgress(adapter, a, { kind: o.kind, count: 5 });
    assert.deepEqual(s.gained, []);
    assert.equal(
      s.objectives.find((x) => x.kind === o.kind).progress,
      o.target,
    );
  }
  assert.equal(s.bonus.done, false);

  // Espace Commu : compté par le serveur d'après ce que le joueur a fait.
  const {
    rows: [post],
  } = await asOwner(
    "INSERT INTO myvault.posts(author_id,kind,body,cards,hashtags,options) VALUES ($1,'text','Salut',ARRAY[]::text[],ARRAY[]::text[],ARRAY[]::text[]) RETURNING id",
    [b],
  );
  await asOwner(
    "INSERT INTO myvault.posts(author_id,kind,body,cards,hashtags,options) VALUES ($1,'text','Coucou',ARRAY[]::text[],ARRAY[]::text[],ARRAY[]::text[])",
    [a],
  );
  for (const body of ["Super", "Bravo"])
    await asOwner(
      "INSERT INTO myvault.post_replies(post_id,author_id,body) VALUES ($1,$2,$3)",
      [post.id, a, body],
    );
  for (let i = 0; i < 2; i++) {
    const {
      rows: [check],
    } = await asOwner(
      "INSERT INTO myvault.legit_checks(author_id,card_id,card_name,ends_at) VALUES ($1,'base1-4','Dracaufeu',now()+interval '1 day') RETURNING id",
      [b],
    );
    await asOwner(
      "INSERT INTO myvault.legit_votes(check_id,user_id,verdict) VALUES ($1,$2,'ok')",
      [check.id, a],
    );
  }
  s = await levels.readLevel(adapter, a);
  const commu = s.objectives[2];
  assert.equal(commu.done, true);
  assert.deepEqual(
    s.gained.map((g) => g.kind),
    [commu.kind, "bonus"],
  );
  expected += commu.xp + 50;
  assert.equal(s.xp, expected);
  assert.equal(s.bonus.done, true);
  s = await levels.readLevel(adapter, a);
  assert.deepEqual(s.gained, []);
  assert.equal(s.xp, expected);

  // Palier de 5 niveaux : un booster « niveau-5 », une seule fois.
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [a]);
  await asOwner("DELETE FROM myvault.daily_objectives WHERE user_id=$1", [a]);
  await asOwner("UPDATE myvault.player_xp SET xp=440 WHERE user_id=$1", [a]);
  s = await levels.readLevel(adapter, a);
  assert.equal(s.level, 4);
  s = await levels.addProgress(adapter, a, {
    kind: s.objectives[0].kind,
    count: 100,
  });
  assert.deepEqual(s.levelUp, { before: 4, after: 5 });
  assert.equal(s.level, 5);
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [a]);
  const { rows: given } = await db.query(
    "SELECT reason FROM myvault.boosters WHERE user_id=$1",
    [a],
  );
  assert.deepEqual(
    given.map((r) => r.reason),
    ["niveau-5"],
  );

  // Niveau des autres : seulement si leur profil est visible.
  assert.deepEqual(await levels.playerLevel(adapter, a, a), { level: 5 });
  await assert.rejects(
    levels.playerLevel(adapter, b, a),
    (e) => e.status === 404,
  );
  await assert.rejects(
    levels.playerLevel(adapter, b, "abc"),
    (e) => e.status === 400,
  );

  // Chaque compte ne voit et ne modifie que ses lignes.
  await levels.readLevel(adapter, b);
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [b]);
  for (const table of ["player_xp", "daily_objectives"]) {
    const { rows } = await db.query(`SELECT user_id FROM myvault.${table}`);
    assert.ok(rows.length && rows.every((r) => r.user_id === b), table);
  }
  await assert.rejects(
    db
      .query(
        "UPDATE myvault.player_xp SET xp=99999 WHERE user_id=$1 RETURNING 1",
        [a],
      )
      .then((r) => {
        if (!r.rows.length) throw Error("aucune ligne");
      }),
  );

  console.log("Niveaux : OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
