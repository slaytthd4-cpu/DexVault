// Authentification de cartes (migration 029) : demandes avec photos, votes
// Authentique / Contrefaçon, résultats cachés avant de voter, avis, fin du
// vote, blocage et modération. Comptes fictifs.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
const { mac } = require("../server/security.cjs");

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
    await db.exec("RESET ROLE");
    await db.exec("SET ROLE myvault_authapp");

    const adapter = {
      query: (q, p) => db.query(q, p),
      transaction: (fn) => db.transaction(fn),
    };
    const mails = [];
    const config = {
      origin: "http://127.0.0.1",
      secret: "a".repeat(64),
      devTesters: ["alice", "bob", "chloe", "emile", "dan"],
      reportEmail: "proprio@example.test",
      mailer: async (m) => m.purpose === "report" && mails.push(m),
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
          email: name.toLowerCase() + "@example.test",
          displayName: name,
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
        await tx.query("SELECT set_config('myvault.user_id',$1,true)", [p.id]);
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
    const api = "community/legit";
    const jpeg =
      "/9j/4AAQSkZJRgABAQAAAQABAAD/4QA2RXhpZgAATU0AKgAAAAgAAQEPAAIAAAAUAAAAGgAAAABURVNULVBSSVZBVEUtQ0FNRVJBAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAAgADAMBIgACEQEDEQH/xAAVAAEBAAAAAAAAAAAAAAAAAAAABv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AowAY3f/Z";
    const photo = "data:image/jpeg;base64," + jpeg;
    const create = (player, body, label) =>
      expect(player, api + "/create", 201, label, body).then((d) => d.id);
    const refuse = (player, body, label, status = 400) =>
      expect(player, api + "/create", status, label, body);
    const list = (player, query, label) =>
      expect(player, api + query, 200, label).then((d) => d.items);
    const ids = (player, query, label) =>
      list(player, query, label).then((items) => items.map((i) => i.id));
    const settings = (player, visibility) =>
      expect(player, "players/settings", 200, "Réglages du profil", {
        bio: "",
        favoritePokemon: "",
        grailCardId: null,
        showcaseCards: [],
        banner: "hall",
        visibility,
      });

    const alice = await new Player().join("Alice", "alice");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    const nora = await new Player().join("Nora", "nora");
    const moderator = await new Player().join("Emile", "emile");
    const unknown = new Player();
    await asOwner(() =>
      db.query("INSERT INTO myvault.moderators(user_id) VALUES ($1)", [
        moderator.id,
      ]),
    );
    for (const p of [alice, bob, chloe, moderator])
      await settings(p, "players");

    await expect(unknown, api, 401, "Réservé aux joueurs connectés");
    await expect(nora, api, 403, "Réservé aux comptes de test");

    // Une demande : le recto et le verso obligatoires. Plus de carte du
    // catalogue (migration 032) : une carte envoyée quand même est ignorée.
    const base = {
      cardId: "sv03.5-199",
      caption: "Achetée en brocante, le holo me paraît terne.",
      duration: "24h",
      photos: [photo, photo, photo],
    };
    const dracaufeu = await create(alice, base, "Demande avec gros plan");
    const mew = await create(
      alice,
      { duration: "7j", photos: [photo, photo] },
      "Demande sans message ni gros plan",
    );
    await refuse(alice, { ...base, photos: [photo] }, "Recto et verso");
    await refuse(alice, { ...base, photos: [] }, "Photos obligatoires");
    await refuse(
      alice,
      { ...base, photos: [photo, photo, photo, photo] },
      "Trois photos au plus",
    );
    await refuse(alice, { ...base, duration: "2j" }, "Durée connue");
    await refuse(
      alice,
      { ...base, caption: "Écris-moi sur insta www.exemple.com" },
      "Pas de lien dans le message",
    );
    await refuse(
      alice,
      { ...base, photos: [photo, "data:image/png;base64,AAAA"] },
      "JPEG seulement",
    );

    // « Toutes » montre les demandes des autres, « Mes demandes » les miennes.
    check(await ids(alice, "", "Toutes (Alice)"), [], "Pas les miennes");
    check(
      await ids(alice, "?scope=mine", "Mes demandes"),
      [mew, dracaufeu],
      "Mes demandes, la plus récente d'abord",
    );
    check(
      await ids(bob, "", "Toutes (Bob)"),
      [mew, dracaufeu],
      "Bob voit les demandes d'Alice",
    );
    await expect(bob, api + "?scope=autre", 400, "Filtre inconnu");

    // Avant de voter, les résultats sont cachés (le total reste visible).
    let seen = (await expect(bob, api + "/" + dracaufeu, 200, "Fiche")).check;
    check(
      [
        seen.cardName,
        seen.photoCount,
        seen.showResults,
        seen.ok,
        seen.fake,
        seen.mine,
        seen.closed,
        seen.author.handle,
      ],
      [null, 3, false, null, null, false, false, "alice"],
      "Avant le vote : pas de résultats",
    );
    const photoResponse = await bob.request(
      "/api/" + api + "/" + dracaufeu + "/photo/3",
    );
    check(
      [photoResponse.status, photoResponse.headers.get("content-type")],
      [200, "image/jpeg"],
      "Photo du gros plan",
    );
    check(
      (await bob.request("/api/" + api + "/" + mew + "/photo/3")).status,
      404,
      "Pas de gros plan sur cette demande",
    );
    check(
      (await bob.request("/api/" + api + "/" + mew + "/photo/4")).status,
      400,
      "Pas de quatrième photo",
    );

    // Voter : une fois, pas sur sa propre carte, puis les résultats.
    await expect(bob, api + "/vote", 200, "Vote de Bob", {
      id: dracaufeu,
      verdict: "fake",
    });
    await expect(bob, api + "/vote", 200, "Même vote renvoyé", {
      id: dracaufeu,
      verdict: "fake",
    });
    await expect(bob, api + "/vote", 409, "Pas de changement de vote", {
      id: dracaufeu,
      verdict: "ok",
    });
    await expect(chloe, api + "/vote", 200, "Vote de Chloé", {
      id: dracaufeu,
      verdict: "ok",
    });
    await expect(moderator, api + "/vote", 200, "Vote d'Émile", {
      id: dracaufeu,
      verdict: "fake",
    });
    await expect(alice, api + "/vote", 400, "Pas sur sa propre carte", {
      id: dracaufeu,
      verdict: "ok",
    });
    await expect(bob, api + "/vote", 400, "Vote inconnu", {
      id: mew,
      verdict: "peut-etre",
    });
    seen = (await expect(bob, api + "/" + dracaufeu, 200, "Après le vote"))
      .check;
    check(
      [seen.showResults, seen.ok, seen.fake, seen.votes, seen.myVote],
      [true, 1, 2, 3, "fake"],
      "Après le vote : les résultats et mon vote",
    );
    seen = (await expect(alice, api + "/" + dracaufeu, 200, "Côté auteur"))
      .check;
    check(
      [seen.showResults, seen.ok, seen.fake, seen.mine],
      [true, 1, 2, true],
      "L'auteur voit les résultats",
    );

    // Avis : texte obligatoire, sans coordonnées, avec le vote de leur auteur.
    const avis = await expect(bob, api + "/review", 201, "Avis de Bob", {
      id: dracaufeu,
      body: "La police des PV est trop épaisse.",
    });
    await expect(alice, api + "/review", 201, "L'auteur répond", {
      id: dracaufeu,
      body: "Merci, je vais comparer.",
    });
    await expect(chloe, api + "/review", 400, "Avis vide", {
      id: dracaufeu,
      body: "   ",
    });
    await expect(chloe, api + "/review", 400, "Pas de numéro", {
      id: dracaufeu,
      body: "Appelle-moi au 06 12 34 56 78",
    });
    const detail = await expect(chloe, api + "/" + dracaufeu, 200, "Avis lus");
    check(
      [
        detail.check.reviews,
        detail.reviews.map((r) => [r.author.handle, r.vote, r.mine]),
      ],
      [
        2,
        [
          ["bob", "fake", false],
          ["alice", null, false],
        ],
      ],
      "Les avis, dans l'ordre, avec le vote de chacun",
    );
    await expect(chloe, api + "/remove-review", 404, "Pas l'avis de Chloé", {
      id: avis.id,
    });

    // Fin du vote : plus de vote, résultats pour tous.
    await asOwner(() =>
      db.query(
        "UPDATE myvault.legit_checks SET created_at = now() - interval '2 days', ends_at = now() - interval '1 day' WHERE id = $1",
        [dracaufeu],
      ),
    );
    const late = await new Player().join("Dan", "dan");
    await settings(late, "players");
    seen = (await expect(late, api + "/" + dracaufeu, 200, "Vote terminé"))
      .check;
    check(
      [seen.closed, seen.showResults, seen.ok, seen.fake],
      [true, true, 1, 2],
      "Vote terminé : résultats pour tous",
    );
    await expect(late, api + "/vote", 400, "Trop tard pour voter", {
      id: dracaufeu,
      verdict: "ok",
    });

    // La base refuse tout accès direct du rôle du site aux tables.
    await sqlRefused(
      alice,
      "SELECT * FROM myvault.legit_votes",
      [],
      "Lecture directe des votes refusée",
    );
    await sqlRefused(
      bob,
      "UPDATE myvault.legit_checks SET ends_at = now() + interval '1 day'",
      [],
      "Écriture directe refusée",
    );
    await sqlRefused(
      bob,
      "SELECT myvault.legit_create($1,$2,$3,$4,$5)",
      [null, null, "", 24, []],
      "La base exige le recto et le verso",
    );
    await sqlRefused(
      bob,
      "SELECT myvault.legit_create($1,$2,$3,$4,$5)",
      [null, null, "", 1000, []],
      "La base refuse une durée inconnue",
    );
    await sqlRefused(
      bob,
      "SELECT myvault.legit_create($1,$2,$3,$4,$5)",
      [
        "sv03.5-199",
        null,
        "",
        24,
        [Buffer.from(jpeg, "base64"), Buffer.from(jpeg, "base64")],
      ],
      "La base refuse une carte sans nom",
    );

    // Signalements et modération : la demande (avec ses photos) et un avis.
    check(
      (
        await expect(bob, api + "/report", 200, "Signaler une demande", {
          kind: "legit",
          id: mew,
          reason: "arnaque",
        })
      ).status,
      "reported",
      "Signalement envoyé",
    );
    check(
      (
        await expect(bob, api + "/report", 200, "Signaler deux fois", {
          kind: "legit",
          id: mew,
          reason: "arnaque",
        })
      ).status,
      "already",
      "Un signalement par demande",
    );
    await expect(alice, api + "/report", 404, "Pas sa propre demande", {
      kind: "legit",
      id: mew,
      reason: "spam",
    });
    await expect(bob, api + "/report", 400, "Type inconnu", {
      kind: "listing",
      id: mew,
      reason: "spam",
    });
    const aliceReview = detail.reviews.find((r) => r.author.handle === "alice");
    await expect(chloe, api + "/report", 200, "Signaler un avis", {
      kind: "legit_review",
      id: aliceReview.id,
      reason: "harcelement",
    });
    check(
      mails.filter((m) => ["legit", "legit_review"].includes(m.report.kind))
        .length,
      2,
      "Le propriétaire reçoit les e-mails",
    );
    const queue = await expect(moderator, "moderation", 200, "File");
    const entry = queue.reports.find((r) => r.kind === "legit");
    check(
      [entry?.reported?.id, entry?.photos?.length],
      [alice.id, 2],
      "La file montre la demande et ses photos",
    );
    check(
      entry?.excerpt?.split("\n")[0],
      "[Authentification]",
      "Extrait d'une demande sans carte du catalogue",
    );
    check(
      (await moderator.request(entry.photos[1])).status,
      200,
      "Le modérateur voit la photo signalée",
    );
    await expect(moderator, "moderation/decide", 200, "Masquer", {
      id: entry.id,
      kind: "legit",
      decision: "hide",
    });
    check(
      (await ids(chloe, "", "Masquée")).includes(mew),
      false,
      "Une demande masquée disparaît",
    );
    const reviewEntry = queue.reports.find((r) => r.kind === "legit_review");
    await expect(moderator, "moderation/decide", 200, "Masquer l'avis", {
      id: reviewEntry.id,
      kind: "legit_review",
      decision: "hide",
    });
    check(
      (await expect(chloe, api + "/" + dracaufeu, 200, "Avis masqué")).reviews
        .length,
      1,
      "Un avis masqué disparaît",
    );

    // Blocage : plus rien de l'autre.
    await expect(bob, "community/posts/report", 200, "Bloquer Alice", {
      kind: "profile",
      id: alice.id,
      reason: "spam",
      block: true,
    });
    check(
      await ids(bob, "", "Après blocage"),
      [],
      "Un joueur bloqué disparaît des authentifications",
    );
    await expect(bob, api + "/" + dracaufeu, 404, "Fiche fermée après blocage");

    // Retrait par l'auteur, puis suppression du compte.
    await expect(bob, api + "/remove", 404, "Pas la demande de Bob", {
      id: dracaufeu,
    });
    await expect(bob, api + "/remove-review", 200, "Bob retire son avis", {
      id: avis.id,
    });
    await expect(alice, api + "/remove", 200, "Alice retire sa demande", {
      id: dracaufeu,
    });
    await expect(chloe, api + "/" + dracaufeu, 404, "Demande retirée");
    await asOwner(() =>
      db.query("DELETE FROM myvault.users WHERE id = $1", [alice.id]),
    );
    check(
      await asOwner(async () =>
        Number(
          (
            await db.query(
              "SELECT (SELECT count(*) FROM myvault.legit_checks) + (SELECT count(*) FROM myvault.content_reports WHERE kind IN ('legit', 'legit_review')) AS n",
            )
          ).rows[0].n,
        ),
      ),
      0,
      "Compte supprimé : ses demandes et les signalements qui le visent partent",
    );

    console.log(
      `PASS: Authentification — ${checks} vérifications (photos, votes, résultats cachés, avis, fin du vote, blocage et modération).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
