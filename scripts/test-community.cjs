// Communauté, brique 1 (migration 014, /api/community) avec une base comme
// chez alwaysdata : fil d'actu des amis, réactions et « Coucou ! ».
// Trois comptes fictifs, aucun e-mail.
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
  // Badge « Vœux exaucés » partagé ; « Sociable » jamais.
  const { badgeKey } = require("../server/community.cjs");
  check(
    [
      badgeKey({ key: "f:wishes", tier: 0 }),
      badgeKey({ key: "f:social", tier: 0 }),
    ],
    ["f:wishes:0", null],
    "Vœux exaucés partagé, Sociable ignoré",
  );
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
    // c'est lui qui possède les tables et applique les migrations 4 à 14.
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
      "024_abonnes_vitrine.sql",
      "027_messages_en_ligne.sql",
      "028_reactions_messages.sql",
      "031_envoyer_post.sql",
    ])
      await db.exec(read(file));
    await db.exec("RESET ROLE");
    await db.exec(read("021_age.sql"));
    await db.exec(read("038_age_espace_commu.sql"));
    await db.exec("SET ROLE proprio");
    await db.exec(read("039_commu_ferme_visibilite.sql"));
    await db.exec(read("041_montrer_en_ligne.sql"));
    await db.exec("RESET ROLE");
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

    const card = (id, cardId, qty = 1) => ({ id, name: cardId, cardId, qty });
    const save = (p, revision, cards) =>
      p.call("collection", {
        accountId: p.id,
        revision,
        state: { cards, binders: [], wishes: [], lists: [] },
      });
    const setProfile = (p, name, handle, visibility, showValue = false) =>
      p.call("profile", {
        displayName: name,
        handle,
        avatarCardId: null,
        visibility,
        showValue,
      });
    const feed = (p, query = "") =>
      p.call("community/feed" + query).then((r) => r.data);
    const keys = (data) => data.items.map((i) => i.key).sort();

    const alice = await new Player().join("Alice", "alice");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    await alice.call("players/follow", { handle: "bob" });
    await bob.call("players/follow", { handle: "alice" });

    check(
      (await new Player().call("community/feed")).status,
      401,
      "Fil sans session refusé",
    );
    const noCsrf = new Player();
    noCsrf.cookies = new Map(bob.cookies);
    check(
      (await noCsrf.call("community/news", { cards: { count: 1, ids: [] } }))
        .status,
      403,
      "Nouveauté sans jeton anti-CSRF refusée",
    );

    check(
      (await save(bob, 0, [card("c1", "me06-001", 2), card("c2", "me06-002")]))
        .status,
      200,
      "Collection de Bob enregistrée",
    );
    const cardsNews = {
      cards: {
        count: 3,
        ids: ["me06-001", "me06-002", "xy1-999"],
        special: ["me06-002"],
      },
    };
    check(
      (await bob.call("community/news", cardsNews)).data,
      { shared: 0, private: true },
      "Collection privée : rien n'est partagé",
    );
    await setProfile(bob, "Bob", "bob", "friends");
    check(
      (await bob.call("community/news", cardsNews)).data,
      { shared: 1 },
      "Cartes ajoutées partagées",
    );
    check(
      (
        await bob.call("community/news", {
          badges: [
            { key: "f:collector", tier: 1 },
            { key: "f:social", tier: 0 },
            { key: "x:nugget" },
            { key: "s:me06", tier: 3 },
            { key: "s:me06", tier: 2 },
            { key: "s:sv01", tier: 3 },
            { key: "f:collector:1", tier: 1 },
            { key: "z:hack" },
          ],
        })
      ).data,
      { shared: 3 },
      "Badges : Sociable, extension sans carte et clés inconnues ignorés",
    );
    check(
      (
        await bob.call("community/news", {
          badges: [{ key: "f:collector", tier: 1 }],
        })
      ).data,
      { shared: 0 },
      "Un même badge n'est partagé qu'une fois",
    );
    check(
      (await bob.call("community/news", { cards: { count: 0, ids: [] } }))
        .status,
      400,
      "Nombre de cartes non valide",
    );
    check(
      (
        await bob.call("community/news", {
          badges: Array(21).fill({ key: "x:vintage" }),
        })
      ).status,
      400,
      "Trop de badges d'un coup",
    );
    await save(bob, 1, [
      card("c1", "me06-001", 2),
      card("c2", "me06-002"),
      card("c3", "me06-003"),
    ]);
    await bob.call("community/news", {
      cards: { count: 1, ids: ["me06-003"], special: [] },
    });
    const bobFeed = await feed(bob);
    const day = bobFeed.items.find((i) => i.kind === "cards");
    check(
      [day.data.count, day.data.special, day.data.cards],
      [4, ["me06-002"], ["me06-002", "me06-003", "me06-001"]],
      "Cartes du jour regroupées, cartes spéciales d'abord, carte absente retirée",
    );
    check(
      keys(bobFeed),
      [day.key, "f:collector:1", "s:me06", "x:nugget"].sort(),
      "Bob voit toutes ses nouveautés",
    );
    check(bobFeed.sharing, true, "Bob partage ses nouveautés");

    let aliceFeed = await feed(alice);
    check(
      keys(aliceFeed),
      [day.key, "f:collector:1", "s:me06"].sort(),
      "Alice voit Bob, sans le badge Pépite (valeur cachée)",
    );
    check(
      aliceFeed.items[0].author.handle,
      "bob",
      "Auteur affiché par son pseudo",
    );
    check(
      aliceFeed.items.every((i) => !("reactors" in i)),
      true,
      "Pas de liste des réactions chez les autres",
    );
    check(aliceFeed.sharing, false, "Alice ne partage pas (collection privée)");
    check(keys(await feed(chloe)), [], "Chloé (pas amie) ne voit rien");

    const target = aliceFeed.items.find((i) => i.kind === "cards").id;
    check(
      (await chloe.call("community/react", { id: target, reaction: "bravo" }))
        .status,
      404,
      "Chloé ne peut pas réagir",
    );
    check(
      (await alice.call("community/react", { id: target, reaction: "lol" }))
        .status,
      400,
      "Réaction inconnue refusée",
    );
    check(
      (await alice.call("community/react", { id: target, reaction: "bravo" }))
        .data,
      { reaction: "bravo" },
      "Alice applaudit",
    );
    await bob.call("community/react", { id: target, reaction: "coeur" });
    let mine = (await feed(bob)).items.find((i) => i.id === target);
    check(
      [
        mine.reactions,
        mine.myReaction,
        mine.reactors.map((r) => r.name).sort(),
      ],
      [{ bravo: 1, coeur: 1 }, "coeur", ["Alice", "Bob"]],
      "Bob voit les réactions et qui a réagi",
    );
    await alice.call("community/react", { id: target, reaction: "feu" });
    aliceFeed = await feed(alice);
    check(
      [
        aliceFeed.items.find((i) => i.id === target).myReaction,
        aliceFeed.items.find((i) => i.id === target).reactions,
      ],
      ["feu", { feu: 1, coeur: 1 }],
      "Une seule réaction par personne, qu'on peut changer",
    );
    await alice.call("community/react", { id: target, reaction: null });
    check(
      (await feed(alice)).items.find((i) => i.id === target).myReaction,
      null,
      "Réaction retirée",
    );

    await setProfile(bob, "Bob", "bob", "friends", true);
    check(
      (await feed(alice)).items.length,
      4,
      "Valeur montrée : Pépite visible",
    );
    await setProfile(bob, "Bob", "bob", "private");
    check(
      keys(await feed(alice)),
      [],
      "Collection refermée : plus rien dans le fil d'Alice",
    );
    check(
      (await alice.call("community/react", { id: target, reaction: "bravo" }))
        .status,
      404,
      "Plus de réaction sur une collection privée",
    );
    await setProfile(bob, "Bob", "bob", "friends");

    // Coucou.
    check(
      (await alice.call("community/poke", { id: bob.id })).data,
      { status: "sent" },
      "Alice fait coucou à Bob",
    );
    check(
      (await alice.call("community/poke", { id: bob.id })).status,
      409,
      "Pas deux coucous de suite",
    );
    check(
      (await chloe.call("community/poke", { id: bob.id })).status,
      404,
      "Pas de coucou sans être amis",
    );
    check(
      (await alice.call("community/poke", { id: alice.id })).status,
      400,
      "Pas de coucou à soi-même",
    );
    check(
      (await feed(bob)).pokes.map((p) => p.from.handle),
      ["alice"],
      "Bob reçoit le coucou d'Alice",
    );
    check(
      (await feed(alice)).pokedRecently,
      [bob.id],
      "Alice sait qu'elle a déjà fait coucou",
    );
    check((await feed(alice)).pokes, [], "Alice n'a reçu aucun coucou");

    // Pages et retrait.
    check(
      (await alice.call("community/feed?before=pas-une-date")).status,
      400,
      "Date de page non valide",
    );
    const older = await feed(
      alice,
      "?before=" + encodeURIComponent("2000-01-01T00:00:00Z"),
    );
    check(
      [older.items, "pokes" in older],
      [[], false],
      "Page plus ancienne vide, sans les coucous",
    );
    check(
      (await alice.call("community/forget", { id: target })).status,
      404,
      "Alice ne peut pas retirer une nouveauté de Bob",
    );
    check(
      (await bob.call("community/forget", { id: target })).data,
      { status: "removed" },
      "Bob retire sa nouveauté",
    );
    check(
      (await feed(alice)).items.some((i) => i.id === target),
      false,
      "Nouveauté retirée pour tout le monde",
    );

    // Isolation en base : le rôle du site ne lit que ses propres lignes.
    await db.query("SELECT set_config('myvault.user_id',$1,false)", [alice.id]);
    check(
      (await db.query("SELECT count(*)::int AS n FROM myvault.activities"))
        .rows[0].n,
      0,
      "En base, Alice ne lit pas directement les nouveautés de Bob",
    );
    await assert.rejects(
      db.query(
        "INSERT INTO myvault.activities(user_id,kind,key) VALUES ($1,'badge','x:vintage')",
        [bob.id],
      ),
      "Impossible d'écrire une nouveauté au nom de Bob",
    );
    checks++;
    await assert.rejects(
      db.query("INSERT INTO myvault.pokes(from_id,to_id) VALUES ($1,$2)", [
        alice.id,
        chloe.id,
      ]),
      "Pas de coucou en base sans amitié",
    );
    checks++;
    await db.query("SELECT set_config('myvault.user_id','',false)");

    // Ils ne se suivent plus : le coucou reçu disparaît.
    await alice.call("players/unfollow", { id: bob.id });
    check((await feed(bob)).pokes, [], "Plus réciproque : plus de coucou");
    check(keys(await feed(alice)), [], "Plus amis : plus de nouveautés");

    // Suppression du compte : tout part avec lui.
    check(
      (
        await bob.call("auth/delete-account", {
          password: "une phrase de test longue et unique",
          confirm: true,
        })
      ).status,
      200,
      "Bob supprime son compte",
    );
    await db.exec("RESET ROLE; SET ROLE proprio");
    const count = async (table) =>
      (await db.query(`SELECT count(*)::int AS n FROM myvault.${table}`))
        .rows[0].n;
    check(
      [
        await count("activities"),
        await count("activity_reactions"),
        await count("pokes"),
      ],
      [0, 0, 0],
      "Nouveautés, réactions et coucous effacés avec le compte",
    );
    await db.exec("RESET ROLE");
    console.log(
      `PASS: communauté — ${checks} contrôles (fil des amis, collection privée, valeur cachée, réactions, coucou, retrait, isolation en base, suppression du compte).`,
    );
  } finally {
    server?.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
