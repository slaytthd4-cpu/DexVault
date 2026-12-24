const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const root = path.resolve(__dirname, "..");
(async () => {
  const db = new PGlite();
  let checks = 0;
  const sql = async (q, p = []) => db.query(q, p);
  const one = async (q, p = []) => (await sql(q, p)).rows[0];
  const reject = async (label, q, p, code) => {
    await assert.rejects(
      () => sql(q, p),
      (e) => e.code === code,
      label,
    );
    checks++;
  };
  try {
    await db.exec(
      fs.readFileSync(
        path.join(root, "database/migrations/001_initial.sql"),
        "utf8",
      ),
    );
    const seed = fs.readFileSync(
      path.join(root, "database/seeds/002_catalog.sql"),
      "utf8",
    );
    await db.exec(seed);
    await db.exec(seed); // Un nouvel import doit être sans doublon.
    const cat = JSON.parse(
      fs.readFileSync(path.join(root, "dist/data/catalog.json"), "utf8"),
    );
    // Le catalogue SQL reste français (scripts/build-database-seed.cjs).
    for (const key of ["sets", "cards"])
      cat[key] = cat[key].filter((x) => x.lang !== "ja");
    assert.equal(
      Number((await one("SELECT count(*) n FROM myvault.catalog_cards")).n),
      cat.cards.length,
    );
    assert.equal(
      Number((await one("SELECT count(*) n FROM myvault.catalog_sets")).n),
      cat.sets.length,
    );
    assert.equal(
      Number((await one("SELECT count(*) n FROM myvault.catalog_variants")).n),
      0,
    );
    const ref = await one(
      "SELECT source FROM myvault.catalog_cards WHERE id=$1",
      [cat.cards[0].id],
    );
    assert.deepEqual(ref.source, cat.cards[0]);
    checks += 4;
    const [card1, card2] = cat.cards.slice(0, 2).map((c) => c.id);
    const a = (
      await one(
        "INSERT INTO myvault.users(email,display_name,password_hash) VALUES ('a@example.test','A',$1) RETURNING id",
        ["test-only-not-a-real-password-hash"],
      )
    ).id;
    const b = (
      await one(
        "INSERT INTO myvault.users(email,display_name,password_hash) VALUES ('b@example.test','B',$1) RETURNING id",
        ["test-only-not-a-real-password-hash"],
      )
    ).id;
    await reject(
      "Email dupliqué",
      "INSERT INTO myvault.users(email,display_name,password_hash) VALUES ('a@example.test','A',$1)",
      ["test-only-not-a-real-password-hash"],
      "23505",
    );
    const variant = (
      await one(
        "INSERT INTO myvault.catalog_variants(card_id,code,label,evidence) VALUES ($1,'holo','Holographique','fixture de test uniquement') RETURNING id",
        [card1],
      )
    ).id;
    await reject(
      "Variante d’une autre carte",
      "INSERT INTO myvault.owned_copies(owner_id,card_id,variant_id) VALUES ($1,$2,$3)",
      [a, card2, variant],
      "23503",
    );
    await reject(
      "Etat invalide",
      "INSERT INTO myvault.owned_copies(owner_id,card_id,condition) VALUES ($1,$2,'invented')",
      [a, card1],
      "23514",
    );
    const copies = [];
    for (let i = 0; i < 3; i++)
      copies.push(
        (
          await one(
            "INSERT INTO myvault.owned_copies(owner_id,card_id) VALUES ($1,$2) RETURNING id",
            [a, card1],
          )
        ).id,
      );
    const foreignCopy = (
      await one(
        "INSERT INTO myvault.owned_copies(owner_id,card_id) VALUES ($1,$2) RETURNING id",
        [b, card1],
      )
    ).id;
    const binder = (
      await one(
        "INSERT INTO myvault.binders(owner_id,name,page_size,page_count) VALUES ($1,'Test',9,2) RETURNING id",
        [a],
      )
    ).id;
    const second = (
      await one(
        "INSERT INTO myvault.binders(owner_id,name) VALUES ($1,'Second') RETURNING id",
        [a],
      )
    ).id;
    const foreignBinder = (
      await one(
        "INSERT INTO myvault.binders(owner_id,name) VALUES ($1,'Autre compte') RETURNING id",
        [b],
      )
    ).id;
    const place =
      "INSERT INTO myvault.binder_slots(owner_id,binder_id,slot_index,copy_id) VALUES ($1,$2,$3,$4)";
    await sql(place, [a, binder, 0, copies[0]]);
    await sql(place, [a, binder, 12, copies[1]]);
    await reject("Double placement", place, [a, second, 0, copies[0]], "23505");
    await reject(
      "Exemplaire d’un autre compte",
      place,
      [a, binder, 1, foreignCopy],
      "23503",
    );
    await reject(
      "Propriétaire du classeur différent",
      place,
      [a, foreignBinder, 1, copies[2]],
      "23514",
    );
    await reject(
      "Case déjà occupée",
      place,
      [a, binder, 0, copies[2]],
      "23505",
    );
    await reject(
      "Case hors capacité",
      place,
      [a, binder, 18, copies[2]],
      "23514",
    );
    await reject(
      "Réduction avec case occupée",
      "UPDATE myvault.binders SET page_count=1 WHERE id=$1",
      [binder],
      "23514",
    );
    await db.exec("BEGIN; SET CONSTRAINTS ALL DEFERRED;");
    await sql(
      "UPDATE myvault.binder_slots SET slot_index=CASE slot_index WHEN 0 THEN 12 ELSE 0 END WHERE binder_id=$1",
      [binder],
    );
    await db.exec("COMMIT;");
    assert.equal(
      (
        await one(
          "SELECT copy_id FROM myvault.binder_slots WHERE binder_id=$1 AND slot_index=12",
          [binder],
        )
      ).copy_id,
      copies[0],
    );
    checks++;
    await sql("UPDATE myvault.binders SET page_size=12 WHERE id=$1", [binder]);
    await sql("UPDATE myvault.binders SET page_size=9 WHERE id=$1", [binder]);
    assert.equal(
      (
        await one(
          "SELECT copy_id FROM myvault.binder_slots WHERE binder_id=$1 AND slot_index=12",
          [binder],
        )
      ).copy_id,
      copies[0],
    );
    checks++;
    const reserve =
      "INSERT INTO myvault.binder_slots(owner_id,binder_id,slot_index,reserved_card_id) VALUES ($1,$2,$3,$4)";
    await sql(reserve, [a, binder, 2, card1]);
    await sql(reserve, [a, binder, 3, card1]);
    assert.equal(
      Number(
        (
          await one(
            "SELECT count(*) n FROM myvault.owned_copies WHERE owner_id=$1",
            [a],
          )
        ).n,
      ),
      3,
    );
    checks++;
    await reject(
      "Case à la fois réservée et possédée",
      "UPDATE myvault.binder_slots SET copy_id=$1 WHERE binder_id=$2 AND slot_index=2",
      [copies[2], binder],
      "23514",
    );
    await sql("DELETE FROM myvault.owned_copies WHERE id=$1", [copies[0]]);
    assert.equal(
      Number(
        (
          await one(
            "SELECT count(*) n FROM myvault.binder_slots WHERE binder_id=$1 AND slot_index=12",
            [binder],
          )
        ).n,
      ),
      0,
    );
    checks++;
    const list = (
      await one(
        "INSERT INTO myvault.wishlists(owner_id,name) VALUES ($1,'À trouver') RETURNING id",
        [a],
      )
    ).id;
    const wish =
      "INSERT INTO myvault.wishlist_entries(owner_id,wishlist_id,card_id,variant_id) VALUES ($1,$2,$3,$4)";
    await sql(wish, [a, list, card1, null]);
    await reject(
      "Souhait en double sans variante",
      wish,
      [a, list, card1, null],
      "23505",
    );
    await sql(wish, [a, list, card1, variant]);
    await reject(
      "Souhait en double avec variante",
      wish,
      [a, list, card1, variant],
      "23505",
    );
    await reject(
      "Liste d’un autre compte",
      wish,
      [b, list, card2, null],
      "23503",
    );
    await db.exec("BEGIN;");
    await sql(
      "INSERT INTO myvault.owned_copies(owner_id,card_id) VALUES ($1,$2)",
      [a, card2],
    );
    await reject("Echec du lot", place, [a, binder, 99, copies[2]], "23514");
    await db.exec("ROLLBACK;");
    assert.equal(
      Number(
        (
          await one(
            "SELECT count(*) n FROM myvault.owned_copies WHERE owner_id=$1",
            [a],
          )
        ).n,
      ),
      2,
    );
    checks++;
    const requestId = "00000000-0000-4000-8000-000000000001";
    const request =
      "INSERT INTO myvault.mutation_requests(owner_id,request_id,operation,payload_sha256,result) VALUES ($1,$2,'add',$3,'{}')";
    await sql(request, [a, requestId, "a".repeat(64)]);
    await reject(
      "Même identifiant de requête",
      request,
      [a, requestId, "a".repeat(64)],
      "23505",
    );
    // Le futur service utilisera cette condition pour détecter une version obsolète.
    assert.equal(
      (
        await sql(
          "UPDATE myvault.binders SET revision=revision+1 WHERE id=$1 AND revision=1 RETURNING id",
          [binder],
        )
      ).rows.length,
      1,
    );
    assert.equal(
      (
        await sql(
          "UPDATE myvault.binders SET revision=revision+1 WHERE id=$1 AND revision=1 RETURNING id",
          [binder],
        )
      ).rows.length,
      0,
    );
    checks += 2;
    await db.exec(`CREATE ROLE myvault_test_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA myvault TO myvault_test_runtime;
    GRANT EXECUTE ON FUNCTION myvault.current_user_id() TO myvault_test_runtime;
    GRANT SELECT ON myvault.catalog_sets,myvault.catalog_cards,myvault.catalog_aliases,myvault.catalog_variants TO myvault_test_runtime;
    GRANT SELECT,INSERT,UPDATE,DELETE ON myvault.owned_copies,myvault.binders,myvault.binder_slots,myvault.wishlists,myvault.wishlist_entries,myvault.mutation_requests TO myvault_test_runtime;
    SET ROLE myvault_test_runtime;`);
    assert.equal(
      Number((await one("SELECT count(*) n FROM myvault.owned_copies")).n),
      0,
    );
    checks++;
    await reject(
      "Pas d’identité",
      "INSERT INTO myvault.owned_copies(owner_id,card_id) VALUES ($1,$2)",
      [a, card1],
      "42501",
    );
    await db.exec("BEGIN;");
    await sql("SELECT set_config('myvault.user_id',$1,true)", [a]);
    assert.equal(
      Number((await one("SELECT count(*) n FROM myvault.owned_copies")).n),
      2,
    );
    assert.equal(
      (await sql("SELECT * FROM myvault.binders WHERE id=$1", [foreignBinder]))
        .rows.length,
      0,
    );
    assert.equal(
      (
        await sql(
          "UPDATE myvault.binders SET name='intrusion' WHERE id=$1 RETURNING id",
          [foreignBinder],
        )
      ).rows.length,
      0,
    );
    checks += 3;
    // Les droits doivent permettre les opérations légitimes, pas seulement bloquer les intrusions.
    const runtimeCopy = (
      await one(
        "INSERT INTO myvault.owned_copies(owner_id,card_id) VALUES ($1,$2) RETURNING id",
        [a, card2],
      )
    ).id;
    await sql(place, [a, second, 0, runtimeCopy]);
    assert.equal(
      (
        await one(
          "SELECT copy_id FROM myvault.binder_slots WHERE binder_id=$1 AND slot_index=0",
          [second],
        )
      ).copy_id,
      runtimeCopy,
    );
    checks++;
    await sql("DELETE FROM myvault.owned_copies WHERE id=$1", [runtimeCopy]);
    assert.equal(
      (
        await sql("SELECT * FROM myvault.binder_slots WHERE binder_id=$1", [
          second,
        ])
      ).rows.length,
      0,
    );
    checks++;
    await db.exec("SAVEPOINT forbidden_owner;");
    await reject(
      "Ecriture au nom d’un autre compte avec une session active",
      "INSERT INTO myvault.owned_copies(owner_id,card_id) VALUES ($1,$2)",
      [b, card1],
      "42501",
    );
    await db.exec("ROLLBACK TO SAVEPOINT forbidden_owner;");
    await db.exec("SAVEPOINT forbidden_users;");
    await reject(
      "Comptes hors du rôle de collection",
      "SELECT * FROM myvault.users",
      [],
      "42501",
    );
    await db.exec("ROLLBACK TO SAVEPOINT forbidden_users;");
    await db.exec("SAVEPOINT readonly_catalog;");
    await reject(
      "Catalogue en lecture seule",
      "UPDATE myvault.catalog_cards SET name='intrusion' WHERE id=$1",
      [card1],
      "42501",
    );
    await db.exec("ROLLBACK TO SAVEPOINT readonly_catalog;");
    await db.exec("COMMIT;");
    assert.equal(
      Number((await one("SELECT count(*) n FROM myvault.owned_copies")).n),
      0,
    );
    checks++;
    await db.exec("RESET ROLE;");
    const remaining = Number(
      (
        await one(
          "SELECT count(*) n FROM myvault.owned_copies WHERE owner_id=$1",
          [a],
        )
      ).n,
    );
    await sql("DELETE FROM myvault.binders WHERE id=$1", [binder]);
    assert.equal(
      Number(
        (
          await one(
            "SELECT count(*) n FROM myvault.owned_copies WHERE owner_id=$1",
            [a],
          )
        ).n,
      ),
      remaining,
    );
    assert.equal(
      Number(
        (
          await one(
            "SELECT count(*) n FROM myvault.binder_slots WHERE binder_id=$1",
            [binder],
          )
        ).n,
      ),
      0,
    );
    assert.equal(
      Number(
        (
          await one(
            "SELECT count(*) n FROM myvault.wishlist_entries WHERE wishlist_id=$1",
            [list],
          )
        ).n,
      ),
      2,
    );
    checks += 3;
    console.log(
      `PASS: ${checks} vérifications PostgreSQL ; catalogue importé deux fois, variantes, propriétaires, RLS, places uniques, réservations, swaps, suppression, rollback et versions obsolètes.`,
    );
    console.log("Moteur de test : " + (await one("SELECT version() v")).v);
  } finally {
    await db.close();
  }
})().catch((e) => {
  console.error({
    message: e.message,
    code: e.code,
    detail: e.detail,
    stack: e.stack?.split("\n").slice(0, 5).join("\n"),
  });
  process.exitCode = 1;
});
