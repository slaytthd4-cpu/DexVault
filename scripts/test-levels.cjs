// Niveaux (migration 044, server/levels.cjs) : courbe d'XP, objectifs du
// jour tirés pour chaque joueur, progression plafonnée côté collection,
// objectifs de l'Espace Commu comptés par le serveur, bonus des 3 objectifs,
// pièces gagnées avec l'XP (migration 048, plus de booster offert tous les
// 5 niveaux), niveau visible des autres seulement si le
// profil l'est, comptes bien séparés. Migration 046 : objectifs variés
// (likes, messages, échanges, annonces), série de jours, XP des badges de
// collection une seule fois. Comptes fictifs.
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
    // Jamais deux objectifs du même groupe (Range 3 / Range 10…).
    const [g1, g2] = kinds.map((k) => levels.OBJECTIVES[k].group);
    assert.ok(!g1 || g1 !== g2, kinds.join());
  }
  // Tous les objectifs finissent par tomber.
  const seen = new Set();
  for (let i = 0; i < 400; i++)
    levels
      .pickObjectives("joueur-" + i, "2026-12-16")
      .forEach((k) => seen.add(k));
  assert.equal(seen.size, Object.keys(levels.OBJECTIVES).length);

  // Série et badges : barèmes.
  assert.deepEqual(
    [1, 2, 3, 7, 14, 30, 45, 60, 90].map(levels.streakReward),
    [0, 0, 30, 100, 150, 300, 0, 300, 300],
  );
  assert.deepEqual(
    ["f:collector:0", "f:collector:3", "x:twins", "s:sv1"].map(levels.badgeXp),
    [20, 150, 60, 50],
  );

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

  // Super-utilisateur du test : écrit sans les règles par ligne.
  const asAdmin = async (sql, params) => {
    await db.exec("RESET ROLE");
    try {
      return await db.query(sql, params);
    } finally {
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
  // J'aime sur 3 publications des autres (le sien ne compte pas).
  const likable = [post.id];
  for (const body of ["Deux", "Trois"]) {
    const {
      rows: [p],
    } = await asOwner(
      "INSERT INTO myvault.posts(author_id,kind,body,cards,hashtags,options) VALUES ($1,'text',$2,ARRAY[]::text[],ARRAY[]::text[],ARRAY[]::text[]) RETURNING id",
      [b, body],
    );
    likable.push(p.id);
  }
  // Son propre post ne compte pas.
  const {
    rows: [mine],
  } = await asOwner("SELECT id FROM myvault.posts WHERE author_id=$1", [a]);
  for (const id of [...likable, mine.id])
    await asOwner(
      "INSERT INTO myvault.post_likes(post_id,user_id) VALUES ($1,$2)",
      [id, a],
    );
  const [ua, ub] = [a, b].sort();
  const {
    rows: [conv],
  } = await asAdmin(
    "INSERT INTO myvault.conversations(user_a,user_b,started_by) VALUES ($1,$2,$3) RETURNING id",
    [ua, ub, a],
  );
  await asAdmin(
    "INSERT INTO myvault.messages(conversation_id,sender_id,body) VALUES ($1,$2,'Salut')",
    [conv.id, a],
  );
  await asAdmin(
    "INSERT INTO myvault.trade_offers(author_id,give_ids,want_ids) VALUES ($1,ARRAY['base1-4'],ARRAY['base1-2'])",
    [a],
  );
  await asAdmin(
    "INSERT INTO myvault.listings(seller_id,source,title,card_id,card_name,price_cents,condition,delivery) VALUES ($1,'dexvault','Dracaufeu','base1-4','Dracaufeu',1000,'good','envoi')",
    [a],
  );
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [a]);
  const {
    rows: [counts],
  } = await db.query("SELECT * FROM myvault.level_commu_today()");
  assert.deepEqual(counts, {
    posts: 1,
    replies: 2,
    votes: 2,
    likes: 3,
    messages: 1,
    trades: 1,
    listings: 1,
  });
  for (const o of Object.values(levels.OBJECTIVES))
    if (o.side === "commu") assert.ok(counts[o.count] >= o.target, o.label);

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

  // Série : 1 jour aujourd'hui (un objectif réussi).
  assert.deepEqual(
    { days: s.streak.days, today: s.streak.today, best: s.streak.best },
    { days: 1, today: true, best: 1 },
  );
  assert.deepEqual(s.streak.next, { days: 3, xp: 30 });

  // Badges de collection : XP une seule fois par badge, demandes refusées.
  for (const body of [
    null,
    { badges: [] },
    { badges: [{ key: "f:inconnu", tier: 0 }] },
    { badges: [{ key: "f:collector", tier: 7 }] },
    { badges: Array(41).fill({ key: "x:twins" }) },
  ])
    await assert.rejects(
      levels.addBadges(adapter, a, body),
      (e) => e.status === 400,
    );
  const claimed = [
    { key: "f:collector", tier: 0 },
    { key: "f:collector", tier: 1 },
    { key: "x:twins" },
    { key: "s:tk-ex-latio", tier: 3 },
  ];
  // Sans collection enregistrée, aucun badge n'est vérifié : pas d'XP.
  s = await levels.addBadges(adapter, a, { badges: claimed });
  assert.deepEqual(s.gained, []);
  assert.equal(s.xp, expected);
  // Avec la collection qui les justifie : 310 cartes (Collectionneur Argent),
  // la même carte en normale et en Reverse, une extension complète.
  const { writeCollection } = require("../server/collection.cjs");
  const { cards } = require("../dist/data/catalog.json");
  const saveCards = (owner, list) =>
    writeCollection(adapter, owner, {
      accountId: owner,
      revision: 0,
      state: { cards: list, lists: [], wishes: [], binders: [] },
    });
  const latio = cards
    .filter((c) => c.setId === "tk-ex-latio")
    .map((c, i) => ({ id: "copy" + i, name: c.name, cardId: c.id, qty: 1 }));
  latio[0].qty = 300;
  latio.push({ ...latio[0], id: "reverse", variant: "Reverse", qty: 1 });
  await saveCards(a, latio);
  // Une extension inventée ou un niveau pas atteint ne rapportent rien.
  s = await levels.addBadges(adapter, a, {
    badges: [
      ...claimed,
      { key: "s:inventee", tier: 3 },
      { key: "f:collector", tier: 3 },
    ],
  });
  assert.deepEqual(
    s.gained.map((g) => [g.key, g.xp]),
    [
      ["f:collector:0", 20],
      ["f:collector:1", 40],
      ["x:twins", 60],
      ["s:tk-ex-latio", 50],
    ],
  );
  expected += 170;
  assert.equal(s.xp, expected);
  s = await levels.addBadges(adapter, a, {
    badges: [{ key: "f:collector", tier: 1 }, { key: "x:twins" }],
  });
  assert.deepEqual(s.gained, []);
  assert.equal(s.xp, expected);

  // Série sur plusieurs jours : continue la veille, repart à 1 sinon,
  // récompense au 3e jour.
  const today = s.day;
  const shift = (n) => {
    const d = new Date(today + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  await asOwner(
    "UPDATE myvault.player_xp SET streak=2, streak_day=$2 WHERE user_id=$1",
    [a, shift(-1)],
  );
  await asOwner(
    "DELETE FROM myvault.daily_objectives WHERE user_id=$1 AND day=$2",
    [a, today],
  );
  s = await levels.readLevel(adapter, a);
  assert.deepEqual(
    s.gained.map((g) => g.kind),
    [s.objectives[2].kind, "serie"],
  );
  assert.equal(s.gained[1].xp, 30);
  assert.equal(s.streak.days, 3);
  expected += s.objectives[2].xp + 30;
  assert.equal(s.xp, expected);
  await asOwner(
    "UPDATE myvault.player_xp SET streak=9, streak_day=$2 WHERE user_id=$1",
    [a, shift(-2)],
  );
  s = await levels.readLevel(adapter, a);
  assert.equal(s.streak.days, 0);
  assert.equal(s.streak.best, 3);
  await asOwner(
    "DELETE FROM myvault.daily_objectives WHERE user_id=$1 AND day=$2",
    [a, today],
  );
  s = await levels.readLevel(adapter, a);
  assert.equal(s.streak.days, 1);
  assert.deepEqual(
    s.gained.map((g) => g.kind),
    [s.objectives[2].kind],
  );
  expected += s.objectives[2].xp;
  assert.equal(s.xp, expected);

  // Une journée déjà commencée garde ses objectifs.
  await asOwner(
    "DELETE FROM myvault.daily_objectives WHERE user_id=$1 AND day=$2 AND kind<>'bonus'",
    [a, today],
  );
  await asOwner(
    "INSERT INTO myvault.daily_objectives(user_id,day,kind,position,target,xp) VALUES ($1,$2,'ancien',0,5,20)",
    [a, today],
  );
  s = await levels.readLevel(adapter, a);
  assert.deepEqual(
    s.objectives.map((o) => o.kind),
    ["ancien"],
  );

  // Palier de 5 niveaux : plus de booster offert (ils s'achètent dans la
  // Boutique) ; l'XP gagnée rapporte autant de pièces.
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [a]);
  await asOwner("DELETE FROM myvault.daily_objectives WHERE user_id=$1", [a]);
  // La nouvelle journée peut déjà donner l'objectif Espace Commu (compté par
  // le serveur) : on le laisse passer, puis 480 XP = niveau 4, et le moins
  // payé des objectifs (20 XP) suffit pour le niveau 5 (500 XP), quel que
  // soit l'objectif tiré ce jour-là.
  await levels.readLevel(adapter, a);
  await asOwner("UPDATE myvault.player_xp SET xp=480 WHERE user_id=$1", [a]);
  s = await levels.readLevel(adapter, a);
  assert.equal(s.level, 4);
  const coinsBefore = s.coins;
  const xpBefore = s.xp;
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
  assert.deepEqual(given, []);
  assert.equal(s.coins - coinsBefore, s.xp - xpBefore);
  assert.ok(s.coins > coinsBefore);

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
  await saveCards(b, [
    { id: "n", name: latio[1].name, cardId: latio[1].cardId, qty: 1 },
    {
      id: "r",
      name: latio[1].name,
      cardId: latio[1].cardId,
      qty: 1,
      variant: "Reverse",
    },
  ]);
  await levels.addBadges(adapter, b, { badges: [{ key: "x:twins" }] });
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [b]);
  for (const table of ["player_xp", "daily_objectives", "level_badges"]) {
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
