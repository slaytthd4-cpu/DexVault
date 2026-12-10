// Abonnés réciproques (migration 024, /api/players et /api/friends) avec une
// base comme chez alwaysdata : le propriétaire n'est ni superutilisateur ni
// BYPASSRLS, et c'est lui qui applique les migrations. Comptes fictifs, aucun
// vrai e-mail. Vérifie aussi que les anciennes amitiés deviennent des
// abonnements.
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
    // c'est lui qui possède les tables et applique les migrations.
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
    ])
      await db.exec(read(file));
    await db.exec("RESET ROLE");
    await db.exec(read("021_age.sql"));
    await db.exec(read("038_age_espace_commu.sql"));

    // Anciennes amitiés (avant la migration 024) : une acceptée (A et B), une
    // demande en attente (C vers A). Elles deviennent des abonnements.
    const old = {};
    for (const h of ["ancien_a", "ancien_b", "ancien_c"])
      old[h] = (
        await db.query(
          `INSERT INTO myvault.users(email, display_name, password_hash)
          VALUES ($1, $2, 'compte-fictif-sans-mot-de-passe') RETURNING id`,
          [h + "@exemple.invalid", h],
        )
      ).rows[0].id;
    await db.query(
      `INSERT INTO myvault.friendships(requester_id, addressee_id, status, accepted_at)
      VALUES ($1, $2, 'accepted', now()), ($3, $1, 'pending', NULL)`,
      [old.ancien_a, old.ancien_b, old.ancien_c],
    );
    await db.exec("SET ROLE proprio");
    await db.exec(read("024_abonnes_vitrine.sql"));
    await db.exec(read("027_messages_en_ligne.sql"));
    await db.exec(read("028_reactions_messages.sql"));
    await db.exec(read("031_envoyer_post.sql"));
    await db.exec(read("039_commu_ferme_visibilite.sql"));
    await db.exec(read("041_montrer_en_ligne.sql"));
    const converted = (
      await db.query(
        `SELECT a.display_name || '>' || b.display_name AS link
        FROM myvault.follows f
        JOIN myvault.users a ON a.id = f.follower_id
        JOIN myvault.users b ON b.id = f.followed_id ORDER BY 1`,
      )
    ).rows.map((r) => r.link);
    check(
      converted,
      ["ancien_a>ancien_b", "ancien_b>ancien_a", "ancien_c>ancien_a"],
      "Amitié → deux abonnements ; demande en attente → un abonnement",
    );
    check(
      (
        await db.query(
          "SELECT relforcerowsecurity AS f FROM pg_class WHERE oid = 'myvault.follows'::regclass",
        )
      ).rows[0].f,
      true,
      "La sécurité par ligne des abonnements est remise en place",
    );
    await db.exec("RESET ROLE");
    await db.query("DELETE FROM myvault.users WHERE id = ANY($1::uuid[])", [
      Object.values(old),
    ]);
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
      follow(who) {
        return this.call(
          "players/follow",
          typeof who === "string" ? { handle: who } : { id: who.id },
        );
      }
      unfollow(who, remove = false) {
        return this.call("players/unfollow", { id: who.id, remove });
      }
      people(of, list) {
        return this.call(`players/${of}/${list}`).then((r) =>
          r.status === 200 ? r.data.players : r.status,
        );
      }
    }
    const names = (list) => list.map((p) => p.handle);
    const alice = await new Player().join("Alice", "alice");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    const sans = await new Player().join("Sans", null);
    const settings = (p, visibility) =>
      p.call("players/settings", {
        bio: "",
        favoritePokemon: "",
        grailCardId: null,
        showcaseCards: [],
        banner: "jardin",
        visibility,
      });

    check(
      await alice.list(),
      { friends: [], blocked: [] },
      "Liste vide au départ",
    );
    check(
      (await new Player().call("friends")).status,
      401,
      "Liste sans session refusée",
    );
    check(
      (await new Player().call("players/me/abonnes")).status,
      401,
      "Abonnés sans session refusés",
    );
    const noCsrf = new Player();
    noCsrf.cookies = new Map(alice.cookies);
    check(
      (await noCsrf.call("players/follow", { handle: "bob" })).status,
      403,
      "Suivre sans jeton anti-CSRF refusé",
    );
    check((await sans.follow("alice")).status, 400, "Pas de pseudo à soi");
    check((await alice.follow("alice")).status, 400, "Pas soi-même");
    check((await alice.follow("inconnu")).status, 404, "Pseudo inconnu");
    check((await alice.follow("bo")).status, 400, "Pseudo mal formé");
    check(
      (await alice.call("players/follow", { id: "pas-un-id" })).status,
      400,
      "Identifiant non valide",
    );

    // Le profil de Bob est réservé à ses abonnés : Alice le suit par son
    // pseudo exact, comme une demande.
    check(
      (await alice.follow(" @BOB ")).data,
      { following: true, mutual: false, id: bob.id },
      "Alice suit Bob (avec @ et majuscules)",
    );
    check(
      (await alice.follow("bob")).data,
      { following: true, mutual: false, id: bob.id },
      "Suivre deux fois ne change rien",
    );
    check(
      (await alice.call("players/bob")).status,
      404,
      "Profil de Bob encore fermé à Alice",
    );
    const bobFollowers = await bob.people("me", "abonnes");
    check(
      bobFollowers.map((p) => [
        p.handle,
        p.displayName,
        p.iFollow,
        p.followsMe,
      ]),
      [["alice", "Alice", false, true]],
      "Bob voit Alice dans ses abonnés (nom, pseudo, « Suivre en retour »)",
    );
    assert(
      !/example\.test|visibility/.test(JSON.stringify(bobFollowers)),
      "Ni e-mail ni réglage renvoyés",
    );
    checks++;
    check(
      names(await alice.people("me", "abonnements")),
      ["bob"],
      "Alice voit Bob dans ses abonnements",
    );
    check(
      await chloe.people("bob", "abonnes"),
      404,
      "Chloé ne voit pas les listes d'un profil fermé",
    );
    check(await alice.people("me", "amis"), 404, "Liste inconnue refusée");
    check((await alice.list()).friends, [], "Pas encore réciproque");

    // Bob suit Alice en retour : ils se suivent.
    check(
      (await bob.follow(alice)).data,
      { following: true, mutual: true, id: alice.id },
      "Bob suit Alice en retour",
    );
    check(names((await alice.list()).friends), ["bob"], "Vous vous suivez");
    check(
      names((await bob.list()).friends),
      ["alice"],
      "Vous vous suivez (Bob)",
    );
    let r = await alice.call("players/bob");
    check(
      [r.status, r.data.friends],
      [200, true],
      "Alice voit le profil de Bob",
    );
    check(
      (await bob.people("me", "abonnes")).map((p) => [p.handle, p.iFollow]),
      [["alice", true]],
      "Alice apparaît comme « Abonné ✓ »",
    );
    check(
      names(await alice.people("bob", "abonnements")),
      ["alice"],
      "Alice lit la liste des abonnements de Bob",
    );

    // Ne plus suivre, puis retirer un abonné.
    await alice.unfollow(bob);
    check((await bob.list()).friends, [], "Plus réciproque si Alice arrête");
    check(
      (await alice.call("players/bob")).status,
      404,
      "Profil refermé pour Alice",
    );
    await alice.follow("bob");
    await bob.unfollow(alice, true);
    check(
      [await bob.people("me", "abonnes"), (await alice.list()).friends],
      [[], []],
      "Bob retire Alice de ses abonnés",
    );
    await alice.follow("bob");

    // Listes d'un profil ouvert : seulement les joueurs que l'on peut voir.
    await settings(bob, "players");
    check(
      await chloe.people("bob", "abonnes"),
      [],
      "Abonnée au profil fermé invisible pour Chloé",
    );
    await settings(alice, "players");
    check(
      names(await chloe.people("bob", "abonnes")),
      ["alice"],
      "Visible une fois son profil ouvert",
    );

    // Blocage : plus aucun lien, plus moyen de se suivre.
    await chloe.follow("bob");
    await bob.follow(chloe);
    check(
      names((await bob.list()).friends),
      ["alice", "chloe"],
      "Bob suit en retour Alice et Chloé",
    );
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
    check(
      [
        names(await bob.people("me", "abonnes")),
        names(await chloe.people("me", "abonnements")),
      ],
      [["alice"], []],
      "Abonnements retirés dans les deux sens",
    );
    check((await chloe.follow("bob")).status, 404, "Chloé ne trouve plus Bob");
    check((await chloe.follow(bob)).status, 404, "Ni par son identifiant");
    check(
      (await bob.follow("chloe")).status,
      404,
      "Bob ne trouve plus Chloé tant qu'il la bloque",
    );
    check(
      (await bob.call("friends/block", { id: sans.id })).status,
      404,
      "On ne bloque ici que quelqu'un avec qui on a un lien",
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
      (await chloe.follow("bob")).data.following,
      true,
      "Après déblocage, on peut de nouveau suivre",
    );

    // La base elle-même : rien sans compte fixé, chacun ne voit que ses liens.
    const count = async (table) =>
      (await db.query(`SELECT count(*)::int AS n FROM myvault.${table}`))
        .rows[0].n;
    check(
      [await count("follows"), await count("blocks"), await count("profiles")],
      [0, 0, 0],
      "Sans compte fixé, le site ne voit aucun lien ni profil",
    );
    await db.exec(`SELECT set_config('myvault.user_id', '${chloe.id}', false)`);
    check(await count("follows"), 1, "Chloé ne voit que son abonnement");
    check(await count("profiles"), 2, "Chloé voit son profil et celui de Bob");
    await assert.rejects(
      db.query(
        "INSERT INTO myvault.follows(follower_id,followed_id) VALUES ($1,$2)",
        [alice.id, chloe.id],
      ),
      "Impossible de suivre au nom d'un autre",
    );
    await assert.rejects(
      db.query(
        "INSERT INTO myvault.follows(follower_id,followed_id) VALUES ($1,$2)",
        [chloe.id, sans.id],
      ),
      "Impossible de suivre un compte sans pseudo",
    );
    checks += 2;
    check(
      (await db.query("SELECT myvault.can_follow($1) AS ok", [chloe.id]))
        .rows[0].ok,
      false,
      "On ne se suit pas soi-même",
    );
    await db.exec("SELECT set_config('myvault.user_id', '', false)");

    // Collection d'un abonné réciproque : seulement si vous vous suivez, si
    // elle est ouverte, et jamais les détails privés.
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
    // Alice et Bob se suivent de nouveau.
    await bob.follow(alice);
    check(
      (await alice.list()).friends.find((f) => f.handle === "bob").shared,
      false,
      "Collection de Bob privée par défaut",
    );
    check(
      (await alice.call(`friends/${bob.id}/collection`)).status,
      403,
      "Collection privée : refusée même à un abonné réciproque",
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
      "Collection de Bob ouverte à ses abonnés",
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
      "Une abonnée que Bob ne suit pas ne voit rien",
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
      "La base refuse aussi la collection sans abonnement réciproque",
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
    await bob.unfollow(alice);
    check(
      (await alice.call(`friends/${bob.id}/collection`)).status,
      404,
      "Plus réciproque : plus de collection",
    );

    // Suppression du compte : liens et blocages partent avec lui.
    await bob.follow(alice);
    await bob.call("friends/block", { id: chloe.id });
    r = await bob.call("auth/delete-account", {
      password: "une phrase de test longue et unique",
      confirm: true,
    });
    check(r.status, 200, "Bob supprime son compte");
    check(
      [(await alice.list()).friends, await alice.people("me", "abonnes")],
      [[], []],
      "Bob disparaît des listes d'Alice",
    );
    await db.exec("RESET ROLE; SET ROLE proprio");
    check(
      [
        (
          await db.query(
            "SELECT count(*)::int AS n FROM myvault.follows WHERE $1 IN (follower_id, followed_id)",
            [bob.id],
          )
        ).rows[0].n,
        await count("blocks"),
      ],
      [0, 0],
      "Abonnements et blocages effacés avec le compte (lecture du propriétaire)",
    );
    await db.exec("RESET ROLE");
    console.log(
      `PASS: abonnés — ${checks} contrôles (anciennes amitiés converties, suivre par pseudo exact, suivre en retour, abonnés réciproques, listes abonnés/abonnements, retrait, blocage, collection d'un abonné réciproque sans détails privés, isolation en base, suppression du compte).`,
    );
  } finally {
    server?.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
