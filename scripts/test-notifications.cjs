// Notifications de l'Espace Commu (migration 023), avec des comptes fictifs.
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
      "027_messages_en_ligne.sql",
      "028_reactions_messages.sql",
      "031_envoyer_post.sql",
    ])
      await db.exec(read(file));
    await db.exec("RESET ROLE");
    await db.exec(read("021_age.sql"));
    await db.exec("SET ROLE myvault_authapp");

    const adapter = {
      query: (q, p) => db.query(q, p),
      transaction: (fn) => db.transaction(fn),
    };
    const config = {
      origin: "http://127.0.0.1",
      secret: "a".repeat(64),
      devTesters: ["alice", "bob", "chloe", "dan"],
    };
    const { app, auth } = createApp(adapter, config);
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    config.origin = "http://127.0.0.1:" + server.address().port;
    auth.origin = config.origin;

    const password = "une phrase de test longue et unique";
    class Player {
      constructor() {
        this.cookies = new Map();
        this.csrf = "";
      }
      async request(path, body) {
        const response = await fetch(config.origin + path, {
          redirect: "manual",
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
        return response;
      }
      async call(path, body) {
        const response = await this.request("/api/" + path, body);
        const data = await response.json();
        if (data.csrf) this.csrf = data.csrf;
        return { status: response.status, data };
      }
      async join(name, handle) {
        await db.query(
          "DELETE FROM myvault_auth.rate_limits WHERE bucket LIKE 'register-ip:%'",
        );
        await this.call("auth/session");
        const r = await this.call("auth/register", {
          email: handle + "@example.test",
          displayName: handle,
          password,
          confirmPassword: password,
          birthDate: "2000-01-01",
          acceptTerms: true,
        });
        assert.equal(r.status, 201, "inscription " + name);
        this.id = r.data.user.id;
        this.handle = handle;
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
    }
    const asOwner = async (fn) => {
      await db.exec("RESET ROLE");
      try {
        return await fn();
      } finally {
        await db.exec("SET ROLE myvault_authapp");
      }
    };
    const asPlayer = (p, sql, params = []) =>
      db.transaction(async (tx) => {
        await tx.query("SELECT set_config('myvault.user_id',$1,true)", [
          p?.id ?? "",
        ]);
        return tx.query(sql, params);
      });
    const sqlRefused = async (p, sql, params, label) => {
      let error = null;
      try {
        await asPlayer(p, sql, params);
      } catch (e) {
        error = e;
      }
      check(!!error, true, label);
    };
    const expect = async (player, path, status, label, body) => {
      const result = await player.call(path, body);
      check(
        result.status,
        status,
        result.data.error ? `${label} (${result.data.error})` : label,
      );
      return result.data;
    };
    const players = {};
    for (const [handle, name] of [
      ["alice", "Alice"],
      ["bob", "Bob"],
      ["chloe", "Chloe"],
      ["dan", "Dan"],
    ])
      players[handle] = await new Player().join(name, handle);
    const { alice, bob, chloe, dan } = players;
    for (const p of [alice, bob, chloe, dan])
      await expect(p, "players/settings", 200, "Profil visible", {
        bio: "",
        favoritePokemon: "",
        grailCardId: null,
        showcaseCards: [],
        banner: "hall",
        visibility: "players",
      });
    const card = "sv03.5-025";
    const post = (player, body) =>
      expect(player, "community/posts/create", 201, "Publication", {
        kind: "catch",
        body,
        cardIds: [card],
      }).then((data) => data.id);
    const notes = (player) =>
      expect(player, "community/notifications", 200, "Notifications");
    const kinds = (data) =>
      data.items.map((n) => n.kind + ":" + n.actor.handle);

    check((await notes(alice)).items, [], "Aucune notification au départ");
    const mine = await post(alice, "Ma nouvelle prise");
    await expect(bob, "community/posts/like", 200, "Bob aime", {
      id: mine,
      liked: true,
    });
    await expect(alice, "community/posts/like", 200, "Alice aime sa prise", {
      id: mine,
      liked: true,
    });
    await expect(chloe, "community/posts/reply", 201, "Chloe répond", {
      id: mine,
      body: "Superbe carte !",
    });
    await expect(dan, "players/follow", 200, "Dan suit Alice", {
      id: alice.id,
    });
    await post(bob, "Regarde ça @alice");
    await post(chloe, "Pas pour @alicette");
    let data = await notes(alice);
    check(
      kinds(data).sort(),
      ["follow:dan", "like:bob", "mention:bob", "reply:chloe"],
      "J'aime, réponse, abonné et @mention, sans ses propres actions",
    );
    check(data.unread, 4, "Quatre nouvelles notifications");
    check(
      data.items.find((n) => n.kind === "reply").excerpt,
      "Superbe carte !",
      "La réponse est citée",
    );
    check(
      data.items.find((n) => n.kind === "like").postId,
      mine,
      "Le j'aime mène à la publication",
    );
    check(
      Object.keys(data.items[0].actor).sort(),
      ["avatarCardId", "displayName", "handle", "id"],
      "Seule l'identité publique de l'auteur est envoyée",
    );
    check(
      (await notes(bob)).items.map((n) => n.kind),
      [],
      "Bob ne voit pas les notifications d'Alice",
    );

    await expect(alice, "community/notifications/vues", 200, "Vues", {});
    data = await notes(alice);
    check(data.unread, 0, "Ouvrir la page marque tout comme vu");
    check(
      data.items.every((n) => !n.fresh),
      true,
      "Les anciennes restent dans la liste",
    );
    await expect(dan, "community/posts/like", 200, "Dan aime", {
      id: mine,
      liked: true,
    });
    data = await notes(alice);
    check(data.unread, 1, "Un nouveau j'aime après la visite");

    await expect(alice, "players/block", 200, "Alice bloque Chloe", {
      id: chloe.id,
    });
    check(
      kinds(await notes(alice)).some((k) => k.endsWith(":chloe")),
      false,
      "Un joueur bloqué disparaît des notifications",
    );
    await asOwner(() =>
      db.query(
        "UPDATE myvault.follows SET created_at=now()-interval '31 days' WHERE follower_id=$1",
        [dan.id],
      ),
    );
    check(
      kinds(await notes(alice)).includes("follow:dan"),
      false,
      "Au-delà de 30 jours, la notification disparaît",
    );
    const visitor = new Player();
    await visitor.call("auth/session");
    check(
      (await visitor.call("community/notifications")).status,
      401,
      "Réservé aux comptes connectés",
    );
    await asPlayer(
      alice,
      "UPDATE myvault.profiles SET notifications_seen_at='2000-01-01' WHERE user_id=$1",
      [bob.id],
    );
    check(
      (
        await asOwner(() =>
          db.query(
            "SELECT notifications_seen_at IS NULL AS ok FROM myvault.profiles WHERE user_id=$1",
            [bob.id],
          ),
        )
      ).rows[0].ok,
      true,
      "Un joueur ne peut changer que sa propre date de visite",
    );

    console.log(
      `PASS: Notifications — ${checks} vérifications (j'aime, réponses, abonnés, mentions, vues, blocages, 30 jours).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
