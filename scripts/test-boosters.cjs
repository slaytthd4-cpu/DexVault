// Boosters de thème (migration 043, server/boosters.cjs) : booster de
// bienvenue reçu une seule fois, thème tiré parmi ceux qu'on n'a pas,
// booster déjà ouvert qui redonne son thème, comptes bien séparés, et mêmes
// thèmes côté serveur et côté appli. Comptes fictifs.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const boosters = require("../server/boosters.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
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
  await db.exec(read("043_boosters.sql"));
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

  // Booster de bienvenue, une seule fois même après plusieurs lectures.
  assert.deepEqual(await boosters.readBoosters(adapter, a), {
    closed: [{ reason: "bienvenue" }],
    themes: [],
  });
  await boosters.readBoosters(adapter, a);
  assert.equal(
    (await boosters.readBoosters(adapter, a)).closed.length,
    1,
    "un seul booster de bienvenue",
  );

  // Demandes refusées.
  await assert.rejects(
    boosters.openBooster(adapter, a, { reason: "Bienvenue !" }),
    /Booster non valide/,
  );
  await assert.rejects(
    boosters.openBooster(adapter, a, { reason: "niveau-5" }),
    /n’existe pas/,
  );

  // Ouverture : un thème de la liste ; rouvrir redonne le même.
  const opened = await boosters.openBooster(
    adapter,
    a,
    { reason: "bienvenue" },
    () => 0.99,
  );
  assert.ok(boosters.BOOSTER_THEMES.includes(opened.theme));
  assert.deepEqual(
    await boosters.openBooster(adapter, a, { reason: "bienvenue" }),
    opened,
  );
  assert.deepEqual(await boosters.readBoosters(adapter, a), {
    closed: [],
    themes: [opened.theme],
  });

  // Plus de thème nouveau : le booster reste fermé (409) au lieu d'un doublon.
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [a]);
  await db.query(
    "INSERT INTO myvault.boosters(user_id,reason) VALUES ($1,'niveau-5')",
    [a],
  );
  if (boosters.BOOSTER_THEMES.length === 1)
    await assert.rejects(
      boosters.openBooster(adapter, a, { reason: "niveau-5" }),
      (e) => e.status === 409,
    );
  assert.equal((await boosters.readBoosters(adapter, a)).closed.length, 1);

  // Un compte ne voit ni n'ouvre les boosters d'un autre.
  assert.deepEqual(await boosters.readBoosters(adapter, b), {
    closed: [{ reason: "bienvenue" }],
    themes: [],
  });
  await db.query("SELECT set_config('myvault.user_id',$1,false)", [b]);
  const { rows } = await db.query("SELECT user_id FROM myvault.boosters");
  assert.ok(
    rows.every((r) => r.user_id === b),
    "RLS : seulement ses lignes",
  );
  await assert.rejects(
    db.query(
      "INSERT INTO myvault.boosters(user_id,reason) VALUES ($1,'niveau-10')",
      [a],
    ),
  );

  // Mêmes thèmes côté serveur et dans l'appli (images présentes).
  const app = fs.readFileSync("dist/js/core/boosters.js", "utf8");
  const block = app.slice(
    app.indexOf("const BOOSTER_THEMES"),
    app.indexOf("};", app.indexOf("const BOOSTER_THEMES")),
  );
  const appThemes = [...block.matchAll(/^ {2}([a-z0-9-]+): \{/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(appThemes, boosters.BOOSTER_THEMES);
  for (const [, file] of block.matchAll(/"((?:img|video)\/[^"?]+)/g))
    assert.ok(fs.existsSync("dist/" + file), file);
  // Vidéos d'ouverture : légères (elles se chargent à l'ouverture du booster).
  for (const [, file] of block.matchAll(/"(video\/[^"?]+\.(?:mp4|m4a))/g))
    assert.ok(fs.statSync("dist/" + file).size < 3e6, file + " trop lourde");
  const css = fs.readFileSync("dist/css/boosters.css", "utf8");
  for (const id of boosters.BOOSTER_THEMES)
    assert.ok(css.includes(`[data-decor-theme="${id}"]`), "décor de " + id);

  console.log("Boosters de thème : OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
