// Pièces et Boutique (migration 048, server/boutique.cjs) : solde de
// départ à 0, pièces gagnées avec l'XP (server/levels.cjs), achat d'un
// cadre, d'une couverture et d'un booster, pas d'achat sans assez de pièces
// ni en double, booster acheté qui s'ouvre comme les autres, plus de booster
// quand tous les thèmes sont promis, titres et décors légendaires jamais en
// vente, comptes bien séparés, et mêmes prix affichés que ceux du serveur.
// Comptes fictifs.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const boutique = require("../server/boutique.cjs");
const boosters = require("../server/boosters.cjs");
const rewards = require("../server/rewards.cjs");
const players = require("../server/players.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
(async () => {
  // Ce qui est en vente : boosters, cadres, couvertures ; jamais les titres
  // ni les décors légendaires.
  for (const item of Object.keys(boutique.PRICES))
    assert.match(item, /^(booster|frame:[a-z-]+|cover:[a-z-]+)$/);
  assert.equal(boutique.PRICES.booster, 1000);
  assert.equal(
    Object.keys(boutique.PRICES).length,
    1 + Object.keys(rewards.FRAMES).length + Object.keys(rewards.COVERS).length,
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

  const coins = (id, n) =>
    asAdmin("UPDATE myvault.player_xp SET coins=$2 WHERE user_id=$1", [id, n]);

  // Départ : 0 pièce, rien d'acheté.
  let s = await boutique.readShop(adapter, a);
  assert.equal(s.coins, 0);
  assert.deepEqual(s.booster, {
    price: 1000,
    left: boosters.BOOSTER_THEMES.length,
    total: boosters.BOOSTER_THEMES.length,
  });
  assert.ok(s.items.every((it) => !it.owned));

  // Articles inconnus ou interdits.
  for (const body of [
    null,
    { item: 42 },
    { item: "title:inarretable" },
    { item: "decor:legende-cosmos" },
    { item: "frame:inconnu" },
  ])
    await assert.rejects(
      boutique.buy(adapter, a, body),
      (e) => e.status === 400,
      JSON.stringify(body),
    );

  // Pas assez de pièces : rien ne bouge.
  await assert.rejects(
    boutique.buy(adapter, a, { item: "frame:holo-bleu" }),
    (e) => e.status === 409,
  );
  assert.equal((await boutique.readShop(adapter, a)).coins, 0);

  // Achat d'un cadre : pièces retirées, cadre gagné et portable.
  await coins(a, 2000);
  s = await boutique.buy(adapter, a, { item: "frame:holo-bleu" });
  assert.equal(s.coins, 1700);
  assert.equal(s.bought, "frame:holo-bleu");
  assert.ok(s.items.find((it) => it.item === "frame:holo-bleu").owned);
  let r = await rewards.readRewards(adapter, a);
  assert.ok(r.unlocked.includes("frame:holo-bleu"));
  assert.deepEqual(r.fresh, []);
  r = await rewards.wear(
    adapter,
    a,
    { kind: "frame", id: "holo-bleu" },
    players.BANNERS,
  );
  assert.equal(r.frame, "holo-bleu");
  // Pas deux fois.
  await assert.rejects(
    boutique.buy(adapter, a, { item: "frame:holo-bleu" }),
    (e) => e.status === 409,
  );
  assert.equal((await boutique.readShop(adapter, a)).coins, 1700);

  // Couverture.
  s = await boutique.buy(adapter, a, { item: "cover:johto" });
  assert.equal(s.coins, 1100);
  // Booster : arrive fermé, s'ouvre comme les autres.
  s = await boutique.buy(adapter, a, { item: "booster" });
  assert.equal(s.coins, 100);
  assert.match(s.reason, /^achat-[0-9a-f]{20}$/);
  assert.equal(s.booster.left, boosters.BOOSTER_THEMES.length - 1);
  const mine = await boosters.readBoosters(adapter, a);
  assert.deepEqual(mine.closed, [{ reason: s.reason }]);
  const opened = await boosters.openBooster(adapter, a, { reason: s.reason });
  assert.ok(boosters.BOOSTER_THEMES.includes(opened.theme));
  assert.equal(
    (await boutique.readShop(adapter, a)).booster.left,
    boosters.BOOSTER_THEMES.length - 1,
  );
  // Historique des achats.
  const { rows: bought } = await asAdmin(
    "SELECT item, price FROM myvault.purchases WHERE user_id=$1 ORDER BY created_at",
    [a],
  );
  assert.deepEqual(bought.map((p) => [p.item, p.price]).sort(), [
    ["booster", 1000],
    ["cover:johto", 600],
    ["frame:holo-bleu", 300],
  ]);

  // Tous les thèmes promis (gagnés ou dans un booster fermé) : plus de
  // booster en vente.
  await coins(a, 1000 * boosters.BOOSTER_THEMES.length);
  for (let i = 1; i < boosters.BOOSTER_THEMES.length; i++)
    await boutique.buy(adapter, a, { item: "booster" });
  s = await boutique.readShop(adapter, a);
  assert.equal(s.booster.left, 0);
  await assert.rejects(
    boutique.buy(adapter, a, { item: "booster" }),
    (e) => e.status === 409,
  );
  assert.equal(s.coins, 1000);

  // Comptes séparés : b n'a ni les pièces ni les achats de a.
  s = await boutique.readShop(adapter, b);
  assert.equal(s.coins, 0);
  assert.ok(s.items.every((it) => !it.owned));
  await assert.rejects(
    rewards.wear(
      adapter,
      b,
      { kind: "frame", id: "holo-bleu" },
      players.BANNERS,
    ),
    (e) => e.status === 403,
  );
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [b]);
  const { rows: seen } = await db.query(
    "SELECT count(*)::int AS n FROM myvault.purchases",
  );
  assert.equal(seen[0].n, 0);
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [a]);
  const { rows: own } = await db.query(
    "SELECT count(*)::int AS n FROM myvault.purchases",
  );
  assert.equal(own[0].n, 2 + boosters.BOOSTER_THEMES.length);

  // L'appli affiche les mêmes cadres et couvertures que ceux en vente.
  const dressing = fs.readFileSync("dist/js/core/dressing.js", "utf8");
  for (const id of Object.keys(rewards.FRAMES))
    assert.ok(
      dressing.includes(`"${id}": {`) || dressing.includes(`${id}: {`),
      id,
    );
  const covers = fs.readFileSync("dist/js/binders/cover-options.js", "utf8");
  for (const id of Object.keys(rewards.COVERS))
    assert.ok(covers.includes(`  ${id}: "`), id);

  console.log("Boutique : OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
