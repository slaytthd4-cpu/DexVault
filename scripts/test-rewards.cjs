// Récompenses et Dressing (migration 047, server/rewards.cjs) : titres
// gagnés avec les badges et les séries, décors légendaires avec le niveau ;
// cadres et couvertures achetés dans la Boutique (migration 048,
// scripts/test-boutique.cjs) ; récompenses gardées,
// annoncées une fois ; porter seulement ce qui est gagné ; titre et cadre
// visibles des autres seulement si le profil l'est ; comptes séparés.
// Comptes fictifs.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const rewards = require("../server/rewards.cjs");
const players = require("../server/players.cjs");
const levels = require("../server/levels.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
(async () => {
  // Conditions, sans base.
  const none = { xp: 0, bestStreak: 0, badges: [] };
  assert.deepEqual(rewards.eligible(none), []);
  assert.deepEqual(
    rewards
      .eligible({
        ...none,
        badges: ["f:collector:1", "f:explorer:2", "f:hunter:3", "x:twins"],
      })
      .sort(),
    ["title:chasseur-de-tresors", "title:double-vue", "title:globe-trotteur"],
  );
  assert.deepEqual(rewards.eligible({ ...none, bestStreak: 6 }), []);
  assert.deepEqual(rewards.eligible({ ...none, bestStreak: 30 }).sort(), [
    "title:fidele-au-poste",
    "title:inarretable",
  ]);
  assert.deepEqual(
    rewards.eligible({ ...none, xp: levels.xpForLevel(40) }).sort(),
    ["decor:legende-abysses", "decor:legende-cosmos"],
  );
  assert.deepEqual(
    rewards.eligible({ ...none, xp: levels.xpForLevel(19) }),
    [],
  );
  assert.deepEqual(
    rewards.eligible({ ...none, badges: ["s:sv1", "s:sv2", "s:sv3"] }),
    [],
  );
  // Chaque titre gagnable a un nom, et il y a bien 16 titres.
  assert.equal(rewards.TITLES.size, 16);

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
    "019_explorer.sql",
    "022_dresseurs.sql",
    "023_notifications.sql",
    "024_abonnes_vitrine.sql",
    "026_marche.sql",
    "027_messages_en_ligne.sql",
    "028_reactions_messages.sql",
    "029_authentification.sql",
    "030_echanges.sql",
    "031_envoyer_post.sql",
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
  await db.exec(read("046_objectifs_varies.sql"));
  await db.exec(read("047_recompenses.sql"));
  await db.exec(read("048_pieces_boutique.sql"));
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
  for (const [id, handle] of [
    [a, "alice"],
    [b, "bruno"],
  ])
    await db.query(
      "INSERT INTO myvault.profiles(user_id, handle, profile_visibility) VALUES ($1,$2,'friends') ON CONFLICT (user_id) DO UPDATE SET handle=$2, profile_visibility='friends'",
      [id, handle],
    );
  await db.exec("SET ROLE myvault_authapp");
  const adapter = {
    query: (q, p) => db.query(q, p),
    transaction: (fn) => db.transaction(fn),
  };
  const asAdmin = async (sql, params) => {
    await db.exec("RESET ROLE");
    try {
      return await db.query(sql, params);
    } finally {
      await db.exec("SET ROLE myvault_authapp");
    }
  };

  // Rien de gagné au départ.
  let s = await rewards.readRewards(adapter, a);
  assert.deepEqual(s.unlocked, []);
  assert.equal(s.title, null);
  assert.equal(s.frame, null);
  assert.equal(s.decor, "jardin");
  assert.equal(s.level, 1);

  // Badges envoyés par l'appli : titres et couvertures.
  for (const body of [
    null,
    { badges: "x" },
    { badges: [{ key: "f:inconnu", tier: 2 }] },
    { badges: [{ key: "f:collector", tier: 7 }] },
    { badges: Array.from({ length: 81 }, () => ({ key: "x:twins" })) },
  ])
    await assert.rejects(
      rewards.addBadges(adapter, a, body),
      (e) => e.status === 400,
    );
  const { writeCollection } = require("../server/collection.cjs");
  const { cards } = require("../dist/data/catalog.json");
  const binder = {
    id: "album",
    name: "Album",
    pageSize: 9,
    pageCount: 1,
    slots: [],
    cover: { pattern: "johto", color: "classic" },
  };
  const state = { cards: [], lists: [], wishes: [], binders: [binder] };
  const save = (owner, revision) =>
    writeCollection(adapter, owner, { accountId: owner, revision, state });
  await assert.rejects(save(a, 0), (e) => e.status === 403);
  // Même contrôle pour une illustration posée par-dessus un effet.
  binder.cover = { pattern: "snow", color: "classic", art: "hoenn" };
  await assert.rejects(save(a, 0), (e) => e.status === 403);
  binder.cover = { pattern: "johto", color: "classic" };
  state.binders = [];
  const claim = () =>
    rewards.addBadges(adapter, a, {
      badges: [
        { key: "f:collector", tier: 2 },
        { key: "f:explorer", tier: 1 },
        { key: "x:twins" },
        { key: "s:xya", tier: 3 },
        { key: "s:tk-ex-latio", tier: 3 },
      ],
    });
  assert.deepEqual((await claim()).unlocked, []);
  state.cards = cards
    .filter((c) => ["xya", "tk-ex-latio"].includes(c.setId))
    .map((c, i) => ({ id: "copy" + i, name: c.name, cardId: c.id, qty: 1 }));
  const last = state.cards.pop();
  state.cards.push({ ...state.cards[0], id: "reverse", variant: "Reverse" });
  state.cards[0].qty = 1000;
  await save(a, 0);
  assert.equal((await claim()).sets, 1);
  state.cards.push(last);
  await save(a, 1);
  s = await claim();
  assert.equal((await claim()).unlocked.length, 2);
  // Couverture achetée dans la Boutique (scripts/test-boutique.cjs).
  await asAdmin(
    "INSERT INTO myvault.rewards(user_id,reward,seen) VALUES ($1,'cover:johto',true)",
    [a],
  );
  state.binders = [binder];
  await save(a, 2);
  await assert.rejects(save(b, 0), (e) => e.status === 403);
  assert.deepEqual(s.unlocked.slice().sort(), [
    "title:double-vue",
    "title:grand-collectionneur",
  ]);
  assert.equal(s.sets, 2);
  assert.deepEqual(s.fresh.slice().sort(), s.unlocked.slice().sort());
  // Badge perdu ensuite (liste vide) : rien n'est retiré.
  s = await rewards.addBadges(adapter, a, { badges: [] });
  assert.equal(s.unlocked.length, 3);

  // Annoncées une fois.
  await assert.rejects(
    rewards.markSeen(adapter, a, { rewards: [] }),
    (e) => e.status === 400,
  );
  await rewards.markSeen(adapter, a, { rewards: s.fresh });
  s = await rewards.readRewards(adapter, a);
  assert.deepEqual(s.fresh, []);

  // Niveau 20 et série de 14 jours : décor légendaire et titre (plus de
  // cadre : ils s'achètent).
  await asAdmin(
    "UPDATE myvault.player_xp SET xp=$2, best_streak=14 WHERE user_id=$1",
    [a, levels.xpForLevel(20)],
  );
  s = await rewards.readRewards(adapter, a);
  assert.deepEqual(s.fresh.slice().sort(), [
    "decor:legende-cosmos",
    "title:fidele-au-poste",
  ]);
  assert.equal(s.level, 20);
  assert.equal(s.bestStreak, 14);
  assert.equal(s.currentStreak, 0);
  for (const [age, days] of [
    [0, 5],
    [1, 5],
    [2, 0],
  ]) {
    await asAdmin(
      "UPDATE myvault.player_xp SET streak=5, streak_day=(now() AT TIME ZONE 'Europe/Paris')::date - $2::integer WHERE user_id=$1",
      [a, age],
    );
    const snapshot = await rewards.readRewards(adapter, a);
    assert.equal(snapshot.currentStreak, days);
    assert.ok(snapshot.unlocked.includes("title:fidele-au-poste"));
  }

  // Porter : seulement ce qui est gagné ou acheté.
  await asAdmin(
    "INSERT INTO myvault.rewards(user_id,reward,seen) VALUES ($1,'frame:holo-vert',true)",
    [a],
  );
  for (const [body, status] of [
    [null, 400],
    [{ kind: "nimporte", id: "x" }, 400],
    [{ kind: "title", id: "Pas Bon" }, 400],
    [{ kind: "title", id: "inarretable" }, 403],
    [{ kind: "frame", id: "holo-or" }, 403],
    [{ kind: "decor", id: "legende-abysses" }, 403],
    [{ kind: "decor", id: null }, 400],
  ])
    await assert.rejects(
      rewards.wear(adapter, a, body, players.BANNERS),
      (e) => e.status === status,
      JSON.stringify(body),
    );
  s = await rewards.wear(
    adapter,
    a,
    { kind: "title", id: "grand-collectionneur" },
    players.BANNERS,
  );
  assert.equal(s.title, "grand-collectionneur");
  s = await rewards.wear(
    adapter,
    a,
    { kind: "frame", id: "holo-vert" },
    players.BANNERS,
  );
  assert.equal(s.frame, "holo-vert");
  s = await rewards.wear(
    adapter,
    a,
    { kind: "decor", id: "legende-cosmos" },
    players.BANNERS,
  );
  assert.equal(s.decor, "legende-cosmos");
  s = await rewards.wear(
    adapter,
    a,
    { kind: "decor", id: "hall" },
    players.BANNERS,
  );
  assert.equal(s.decor, "hall");
  s = await rewards.wear(
    adapter,
    a,
    { kind: "title", id: "dresseur" },
    players.BANNERS,
  );
  assert.equal(s.title, "dresseur");
  s = await rewards.wear(
    adapter,
    a,
    { kind: "title", id: null },
    players.BANNERS,
  );
  assert.equal(s.title, null);
  await rewards.wear(
    adapter,
    a,
    { kind: "title", id: "double-vue" },
    players.BANNERS,
  );

  // Le thème est personnel et suit le compte, même après une série interrompue.
  const equip = (who, id) =>
    rewards.wear(adapter, who, { kind: "theme", id }, players.BANNERS);
  await assert.rejects(equip(a, "spectre"), (e) => e.status === 403);
  await assert.rejects(equip(a, "legende-hooh"), (e) => e.status === 403);
  await asAdmin(
    "INSERT INTO myvault.boosters(user_id,reason,theme,opened_at) VALUES($1,'niveau-5','spectre',now())",
    [a],
  );
  await equip(a, "spectre");
  assert.equal((await rewards.readTheme(adapter, a)).theme, "spectre");
  await assert.rejects(equip(b, "spectre"), (e) => e.status === 403);
  assert.equal((await rewards.readTheme(adapter, b)).theme, "jardin");
  await equip(a, "dexvault");
  assert.equal((await rewards.readTheme(adapter, a)).theme, "dexvault");
  await equip(a, "legende-cosmos");
  // Modifier mon profil : un décor légendaire gagné passe, pas un autre.
  const profile = {
    bio: "",
    visibility: "friends",
    banner: "legende-cosmos",
    showcaseCards: [],
  };
  let player = await players.savePlayer(adapter, a, profile);
  assert.equal(player.banner, "legende-cosmos");
  await assert.rejects(
    players.savePlayer(adapter, b, { ...profile, banner: "spectre" }),
    (e) => e.status === 400,
  );
  await equip(a, "spectre");
  const kept = await players.savePlayer(adapter, a, {
    ...profile,
    keepTheme: true,
  });
  assert.equal(kept.banner, "spectre");
  await equip(a, "legende-cosmos");
  await assert.rejects(
    players.savePlayer(adapter, a, { ...profile, banner: "legende-mew" }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    players.savePlayer(adapter, a, { ...profile, banner: "constructor" }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    players.savePlayer(adapter, b, profile),
    (e) => e.status === 400,
  );

  // Titre et cadre des autres : seulement si le profil est visible.
  assert.deepEqual(await rewards.playerLook(adapter, a, a), {
    title: "double-vue",
    frame: "holo-vert",
  });
  assert.deepEqual(await rewards.playerLook(adapter, b, a), {
    title: null,
    frame: null,
  });
  await asAdmin(
    "UPDATE myvault.profiles SET profile_visibility='players' WHERE user_id=$1",
    [a],
  );
  // Adulte : l'Espace Commu lui est ouvert.
  await asAdmin(
    "UPDATE myvault.users SET birth_date='1990-01-01' WHERE id=$1",
    [a],
  );
  assert.deepEqual(await rewards.playerLook(adapter, b, a), {
    title: "double-vue",
    frame: "holo-vert",
  });
  await assert.rejects(
    rewards.playerLook(adapter, b, "abc"),
    (e) => e.status === 400,
  );

  // Chaque compte ne voit que ses lignes.
  state.binders = [];
  await save(b, 0);
  await rewards.addBadges(adapter, b, { badges: [{ key: "x:twins" }] });
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [b]);
  for (const table of ["rewards", "reward_badges"]) {
    const { rows } = await db.query(`SELECT user_id FROM myvault.${table}`);
    assert.ok(rows.length && rows.every((r) => r.user_id === b), table);
  }
  await assert.rejects(
    db
      .query(
        "UPDATE myvault.rewards SET seen=false WHERE user_id=$1 RETURNING 1",
        [a],
      )
      .then((r) => {
        if (!r.rows.length) throw Error("aucune ligne");
      }),
  );

  console.log("Récompenses : OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
