// Amis (migration 008, /api/friends) avec une base comme chez alwaysdata :
// le propriétaire n'est ni superutilisateur ni BYPASSRLS, et c'est lui qui
// applique les migrations 007 et 008. Trois comptes fictifs, aucun e-mail.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
(async () => {
  const db = new PGlite();
  let server,
    checks = 0;
  const check = (actual, expected, label) => {
    assert.deepEqual(actual, expected, label);
    checks++;
  };
  try {
    for (const file of ["001_initial.sql", "002_auth.sql"])
      await db.exec(read(file));
    await db.exec(
      "CREATE ROLE myvault_authapp NOLOGIN NOSUPERUSER NOBYPASSRLS",
    );
    await db.exec(
      fs
        .readFileSync("database/auth-grants.sql", "utf8")
        .replace(
          "GRANT CONNECT ON DATABASE myvault_v2 TO myvault_authapp;",
          "",
        ),
    );
    await db.exec(read("003_collection_sync.sql"));
    // Propriétaire ordinaire, comme le compte de sauvegarde d'alwaysdata :
    // c'est lui qui possède les tables et applique les migrations 4 à 9.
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
    ])
      await db.exec(read(file));
    await db.exec("RESET ROLE");
    await db.exec(read("021_age.sql"));
    await db.exec("SET ROLE myvault_authapp");

    const adapter = {
      query: (q, p) => db.query(q, p),
      transaction: (fn) => db.transaction(fn),
    };
    const config = { origin: "http://127.0.0.1", secret: "e".repeat(64) };
    const { app, auth } = createApp(adapter, config);
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    config.origin = "http://127.0.0.1:" + server.address().port;
    auth.origin = config.origin;

    class Player {
      constructor() {
        this.cookies = new Map();
        this.csrf = "";
      }
      async call(path, body) {
        const response = await fetch(config.origin + "/api/" + path, {
          method: body ? "POST" : "GET",
          headers: {
            Cookie: [...this.cookies].map(([k, v]) => k + "=" + v).join("; "),
            Origin: config.origin,
            ...(body
              ? {
                  "Content-Type": "application/json",
                  "X-CSRF-Token": this.csrf,
                }
              : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        for (const value of response.headers.getSetCookie()) {
          const [pair] = value.split(";"),
            at = pair.indexOf("=");
          this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
        }
        const data = await response.json();
        if (data.csrf) this.csrf = data.csrf;
        return { status: response.status, data };
      }
      async join(name, handle) {
        await this.call("auth/session");
        const password = "une phrase de test longue et unique";
        const r = await this.call("auth/register", {
          email: name.toLowerCase() + "@example.test",
          displayName: name,
          password,
          confirmPassword: password,
          birthDate: "2000-01-01",
          acceptTerms: true,
        });
        assert.equal(r.status, 201, "inscription " + name);
        this.id = r.data.user.id;
        await this.call("auth/session");
        if (handle === null) {
          // Ancien compte, créé avant le pseudo à l'inscription.
          await db.exec("RESET ROLE");
          await db.query(
            "UPDATE myvault.profiles SET handle=NULL WHERE user_id=$1",
            [this.id],
          );
          await db.exec("SET ROLE myvault_authapp");
        }
        if (handle)
          assert.equal(
            (
              await this.call("profile", {
                displayName: name,
                handle,
                avatarCardId: null,
                visibility: "private",
                showValue: false,
              })
            ).status,
            200,
          );
        return this;
      }
      list() {
        return this.call("friends").then((r) => r.data);
      }
    }
    const names = (list) => list.map((p) => p.handle);
    const alice = await new Player().join("Alice", "alice");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    const sans = await new Player().join("Sans", null);

    check(
      await alice.list(),
      { friends: [], incoming: [], outgoing: [], blocked: [] },
      "Liste vide au départ",
    );
    check(
      (await new Player().call("friends")).status,
      401,
      "Liste sans session refusée",
    );
    const noCsrf = new Player();
    noCsrf.cookies = new Map(alice.cookies);
    check(
      (await noCsrf.call("friends/request", { handle: "bob" })).status,
      403,
      "Demande sans jeton anti-CSRF refusée",
    );
    check(
      (await sans.call("friends/request", { handle: "alice" })).status,
      400,
      "Pas de demande sans pseudo à soi",
    );
    check(
      (await alice.call("friends/request", { handle: "alice" })).status,
      400,
      "Pas de demande à soi-même",
    );
    check(
      (await alice.call("friends/request", { handle: "inconnu" })).status,
      404,
      "Pseudo inconnu",
    );
    check(
      (await alice.call("friends/request", { handle: "bo" })).status,
      400,
      "Pseudo mal formé",
    );
    check(
      (await alice.call("friends/request", { handle: " @BOB " })).data,
      { status: "pending" },
      "Demande envoyée (avec @ et majuscules)",
    );
    check(
      (await alice.call("friends/request", { handle: "bob" })).status,
      409,
      "Pas de deuxième demande",
    );
    const bobView = await bob.list();
    check(
      [names(bobView.incoming), bobView.incoming[0].displayName],
      [["alice"], "Alice"],
      "Bob voit la demande d'Alice (nom et pseudo)",
    );
    assert(
      !JSON.stringify(bobView).includes("example.test"),
      "Aucune adresse e-mail renvoyée",
    );
    assert(
      !JSON.stringify(bobView).includes("visibility"),
      "Aucun réglage de confidentialité renvoyé",
    );
    checks += 2;
    check(
      names((await alice.list()).outgoing),
      ["bob"],
      "Alice voit sa demande",
    );
    check(
      await chloe.list(),
      { friends: [], incoming: [], outgoing: [], blocked: [] },
      "Chloé ne voit rien des autres",
    );
    check(
      (await chloe.call("friends/respond", { id: alice.id, accept: true }))
        .status,
      404,
      "Un tiers ne peut pas accepter",
    );
    check(
      (await alice.call("friends/respond", { id: bob.id, accept: true }))
        .status,
      404,
      "L'expéditeur ne peut pas accepter sa propre demande",
    );
    check(
      (await bob.call("friends/respond", { id: alice.id, accept: true })).data,
      { status: "accepted" },
      "Bob accepte",
    );
    check(names((await alice.list()).friends), ["bob"], "Amis des deux côtés");
    check(
      names((await bob.list()).friends),
      ["alice"],
      "Amis des deux côtés (Bob)",
    );
    check(
      (await bob.call("friends/request", { handle: "alice" })).status,
      409,
      "Déjà amis",
    );

    // Demande croisée : acceptée d'office.
    await chloe.call("friends/request", { handle: "alice" });
    check(
      (await alice.call("friends/request", { handle: "chloe" })).data,
      { status: "accepted" },
      "Demande croisée acceptée d'office",
    );
    check(
      names((await alice.list()).friends).sort(),
      ["bob", "chloe"],
      "Alice a deux amis",
    );
    check(
      (await alice.call("friends/remove", { id: chloe.id })).data,
      { status: "removed" },
      "Retirer une amie",
    );
    check((await chloe.list()).friends, [], "Retrait des deux côtés");

    // Refus, puis blocage.
    await chloe.call("friends/request", { handle: "bob" });
    check(
      (await bob.call("friends/respond", { id: chloe.id, accept: false })).data,
      { status: "declined" },
      "Refus",
    );
    check((await chloe.list()).outgoing, [], "Demande refusée retirée");
    await chloe.call("friends/request", { handle: "bob" });
    check(
      (await bob.call("friends/block", { id: chloe.id })).data,
      { status: "blocked" },
      "Bob bloque Chloé",
    );
    check(
      names((await bob.list()).blocked),
      ["chloe"],
      "Bob voit qui il a bloqué",
    );
    check((await chloe.list()).outgoing, [], "La demande de Chloé disparaît");
    check(
      (await chloe.call("friends/request", { handle: "bob" })).status,
      404,
      "Chloé ne trouve plus Bob",
    );
    check(
      (await bob.call("friends/request", { handle: "chloe" })).status,
      404,
      "Bob ne trouve plus Chloé tant qu'il la bloque",
    );
    check(
      (await bob.call("friends/block", { id: sans.id })).status,
      404,
      "On ne bloque que quelqu'un avec qui on a un lien",
    );
    check(
      (await bob.call("friends/block", { id: "pas-un-id" })).status,
      400,
      "Identifiant non valide",
    );
    check(
      (await bob.call("friends/unblock", { id: chloe.id })).data,
      { status: "unblocked" },
      "Débloquer",
    );
    check(
      (await chloe.call("friends/request", { handle: "bob" })).data,
      { status: "pending" },
      "Après déblocage, la demande est de nouveau possible",
    );

    // La base elle-même : rien sans compte fixé, chacun ne voit que ses liens.
    const count = async (table) =>
      (await db.query(`SELECT count(*)::int AS n FROM myvault.${table}`))
        .rows[0].n;
    check(
      [
        await count("friendships"),
        await count("blocks"),
        await count("profiles"),
      ],
      [0, 0, 0],
      "Sans compte fixé, le site ne voit aucun lien ni profil",
    );
    await db.exec(`SELECT set_config('myvault.user_id', '${chloe.id}', false)`);
    check(await count("friendships"), 1, "Chloé ne voit que sa demande");
    check(await count("profiles"), 2, "Chloé voit son profil et celui de Bob");
    await assert.rejects(
      db.query(
        "INSERT INTO myvault.friendships(requester_id,addressee_id,status) VALUES ($1,$2,'accepted')",
        [chloe.id, alice.id],
      ),
      "Impossible de créer une amitié déjà acceptée",
    );
    await assert.rejects(
      db.query(
        "INSERT INTO myvault.friendships(requester_id,addressee_id) VALUES ($1,$2)",
        [alice.id, chloe.id],
      ),
      "Impossible de faire une demande au nom d'un autre",
    );
    checks += 2;
    check(
      (
        await db.query(
          "UPDATE myvault.friendships SET status='accepted' WHERE requester_id=$1 RETURNING 1",
          [chloe.id],
        )
      ).rows.length,
      0,
      "L'expéditeur ne peut pas accepter à la place du destinataire",
    );
    await db.exec("SELECT set_config('myvault.user_id', '', false)");

    // Collection d'un ami : seulement entre amis, seulement si elle est
    // ouverte, et jamais les détails privés.
    const catalog = JSON.parse(
      fs.readFileSync("dist/data/catalog.json", "utf8"),
    );
    const [id1, id2] = catalog.cards.slice(0, 2).map((c) => c.id);
    const bobState = {
      cards: [
        {
          id: "c1",
          name: "Carte",
          cardId: id1,
          variant: "Reverse",
          qty: 2,
          details: {
            purchasePriceCents: 1234,
            estimatedValueCents: 99900,
            notes: "note-secrete",
            source: "boutique-secrete",
            purchaseDate: "2026-01-02",
          },
        },
        {
          id: "c2",
          name: "Carte",
          cardId: id1,
          variant: "reverse",
          qty: 1,
          binder: "b1",
        },
        { id: "c3", name: "Carte-manuelle-privee", qty: 1 },
      ],
      binders: [
        {
          id: "b1",
          name: "Mon classeur",
          pageSize: 9,
          pageCount: 1,
          slots: [
            { recordId: "c2", cardId: id1, variant: "reverse" },
            { reserved: true, cardId: id2 },
          ],
        },
      ],
      wishes: [{ id: "w1", name: "Envies", entries: [{ cardId: id2 }] }],
      lists: [],
    };
    check(
      (
        await bob.call("collection", {
          accountId: bob.id,
          revision: 0,
          state: bobState,
        })
      ).status,
      200,
      "Collection de Bob enregistrée",
    );
    // Alice et Bob redeviennent amis.
    await alice.call("friends/request", { handle: "bob" });
    await bob.call("friends/respond", { id: alice.id, accept: true });
    check(
      (await alice.list()).friends.find((f) => f.handle === "bob").shared,
      false,
      "Collection de Bob privée par défaut",
    );
    check(
      (await alice.call(`friends/${bob.id}/collection`)).status,
      403,
      "Collection privée : refusée même à un ami",
    );
    const bobProfile = {
      displayName: "Bob",
      handle: "bob",
      avatarCardId: null,
      visibility: "friends",
      showValue: false,
    };
    await bob.call("profile", bobProfile);
    check(
      (await alice.list()).friends.find((f) => f.handle === "bob").shared,
      true,
      "Collection de Bob ouverte aux amis",
    );
    await bob.call("profile", {
      ...bobProfile,
      showcase: ["f:collector", "x:vintage"],
    });
    const seen = await alice.call(`friends/${bob.id}/collection`);
    check(seen.status, 200, "Alice voit la collection de Bob");
    check(
      seen.data.player.showcase,
      ["f:collector", "x:vintage"],
      "Alice voit la vitrine de badges de Bob",
    );
    check(
      [seen.data.player.handle, seen.data.showValue, seen.data.cards],
      ["bob", false, [{ cardId: id1, variant: "Reverse", qty: 3 }]],
      "Cartes regroupées par version, valeur cachée, carte manuelle exclue",
    );
    check(
      [seen.data.binders, seen.data.wishes],
      [
        [
          {
            name: "Mon classeur",
            icon: null,
            cover: null,
            pageSize: 9,
            pageCount: 1,
            slots: [{ cardId: id1 }, { cardId: id2, reserved: true }],
          },
        ],
        [{ name: "Envies", cards: [id2] }],
      ],
      "Classeurs page par page (cartes rangées et places réservées) et souhaits",
    );
    const raw = JSON.stringify(seen.data);
    for (const secret of [
      "note-secrete",
      "boutique-secrete",
      "1234",
      "99900",
      "2026-01-02",
      "Carte-manuelle-privee",
      "example.test",
      "visibility",
      "recordId",
    ])
      assert(!raw.includes(secret), "Détail privé absent : " + secret);
    checks++;
    await bob.call("profile", { ...bobProfile, showValue: true });
    check(
      (await alice.call(`friends/${bob.id}/collection`)).data.showValue,
      true,
      "Valeur visible si Bob l'a choisi",
    );
    check(
      (await chloe.call(`friends/${bob.id}/collection`)).status,
      404,
      "Un joueur qui n'est pas ami ne voit rien",
    );
    check(
      (await alice.call("friends/pas-un-id/collection")).status,
      400,
      "Identifiant non valide",
    );
    check(
      (await bob.call(`friends/${alice.id}/collection`)).status,
      403,
      "La collection d'Alice reste privée pour Bob",
    );
    await db.exec(`SELECT set_config('myvault.user_id', '${chloe.id}', false)`);
    check(
      (await db.query("SELECT * FROM myvault.friend_collection($1)", [bob.id]))
        .rows.length,
      0,
      "La base refuse aussi la collection d'un non-ami",
    );
    await db.exec(`SELECT set_config('myvault.user_id', '${alice.id}', false)`);
    check(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM myvault.collection_snapshots",
        )
      ).rows[0].n,
      0,
      "La lecture directe des collections reste interdite",
    );
    await db.exec("SELECT set_config('myvault.user_id', '', false)");
    await alice.call("friends/remove", { id: bob.id });
    check(
      (await alice.call(`friends/${bob.id}/collection`)).status,
      404,
      "Plus amis : plus de collection",
    );

    // Suppression du compte : liens et blocages partent avec lui.
    await bob.call("friends/block", { id: chloe.id });
    const r = await bob.call("auth/delete-account", {
      password: "une phrase de test longue et unique",
      confirm: true,
    });
    check(r.status, 200, "Bob supprime son compte");
    check((await alice.list()).friends, [], "Bob disparaît des amis d'Alice");
    await db.exec("RESET ROLE; SET ROLE proprio");
    check(
      [await count("friendships"), await count("blocks")],
      [0, 0],
      "Liens et blocages effacés avec le compte (lecture du propriétaire)",
    );
    await db.exec("RESET ROLE");
    console.log(
      `PASS: amis — ${checks} contrôles (demande par pseudo exact, acceptation, refus, retrait, demande croisée, blocage, collection d'un ami sans détails privés, isolation en base, suppression du compte).`,
    );
  } finally {
    server?.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
