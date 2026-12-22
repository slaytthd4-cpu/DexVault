// Notifications de l'Espace Commu (migration 023), avec des comptes fictifs.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const crypto = require("node:crypto");
const { createApp } = require("../server/app.cjs");
const { vapidKeys } = require("../server/push.cjs");
const { pushEvent } = require("../server/notifications.cjs");

// Clés de notification de test et faux téléphone (aucun envoi réel).
function testKeys() {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const raw = ecdh.getPrivateKey();
  return vapidKeys({
    VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"),
    VAPID_PRIVATE_KEY: Buffer.concat([
      Buffer.alloc(32 - raw.length),
      raw,
    ]).toString("base64url"),
    VAPID_SUBJECT: "https://beta.example",
  });
}
function deviceKeys() {
  const ecdh = crypto.createECDH("prime256v1");
  return {
    p256dh: ecdh.generateKeys().toString("base64url"),
    auth: crypto.randomBytes(16).toString("base64url"),
  };
}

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
      "026_marche.sql",
      "027_messages_en_ligne.sql",
      "028_reactions_messages.sql",
      "029_authentification.sql",
      "030_echanges.sql",
      "031_envoyer_post.sql",
      "032_authentification_photos.sql",
      "036_notifications_completes.sql",
      "037_signaler_echanges.sql",
      "040_anciens_jaime.sql",
    ])
      await db.exec(read(file));
    await db.exec("RESET ROLE");
    await db.exec(read("021_age.sql"));
    await db.exec(read("038_age_espace_commu.sql"));
    await db.exec("SET ROLE proprio");
    await db.exec(read("039_commu_ferme_visibilite.sql"));
    await db.exec(read("041_montrer_en_ligne.sql"));
    await db.exec(read("042_mentions_abonnes.sql"));
    await db.exec(read("049_choix_notifications.sql"));
    await db.exec("RESET ROLE");
    await db.exec("SET ROLE myvault_authapp");

    const sent = [];
    const adapter = {
      query: (q, p) => db.query(q, p),
      transaction: (fn) => db.transaction(fn),
    };
    const config = {
      origin: "http://127.0.0.1",
      secret: "a".repeat(64),
      devTesters: ["alice", "bob", "chloe", "dan", "emma", "farid", "gael"],
      push: {
        keys: testKeys(),
        fetch: async (url) => {
          sent.push(url);
          return { status: 201, ok: true };
        },
        allowEndpoint: (e) => e.startsWith("https://push.test/"),
      },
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

    // ---------- Migration 036 : échanges, Authentification, téléphone ----------
    const emma = await new Player().join("Emma", "emma");
    const farid = await new Player().join("Farid", "farid");
    const gael = await new Player().join("Gaël", "gael");
    for (const p of [emma, farid, gael]) {
      await expect(p, "players/settings", 200, "Profil visible", {
        bio: "",
        favoritePokemon: "",
        grailCardId: null,
        showcaseCards: [],
        banner: "hall",
        visibility: "players",
      });
      await expect(p, "push/subscribe", 200, "Téléphone branché", {
        endpoint: "https://push.test/" + p.handle,
        keys: deviceKeys(),
      });
    }
    const settle = () => new Promise((r) => setTimeout(r, 200));
    const delivered = async () => {
      await settle();
      return sent
        .splice(0)
        .map((url) => url.slice("https://push.test/".length));
    };
    const only = async (player, kind) =>
      (await notes(player)).items.filter((n) => n.kind === kind);
    await delivered();

    // Réponse et @mention : prévenus sur le téléphone, jamais soi-même.
    // @mention : seulement les joueurs qui suivent l'auteur (audit M2).
    await post(emma, "Coucou @gael et @farid");
    check(await delivered(), [], "Mention d'un inconnu : pas de téléphone");
    check(
      (await only(gael, "mention")).length,
      1,
      "… mais la mention est dans la cloche",
    );
    for (const [p, nom] of [
      [farid, "Farid"],
      [gael, "Gaël"],
    ])
      await expect(p, "players/follow", 200, nom + " suit Emma", {
        id: emma.id,
      });
    await expect(emma, "players/follow", 200, "Emma suit Gaël", {
      id: gael.id,
    });
    await delivered();
    const emmaPost = await post(emma, "Ma belle carte, merci @gael et @farid");
    check(
      (await delivered()).sort(),
      ["farid", "gael"],
      "Les joueurs @mentionnés qui suivent l'auteur sont prévenus",
    );
    await expect(farid, "community/posts/reply", 201, "Farid répond", {
      id: emmaPost,
      body: "Bravo !",
    });
    check(await delivered(), ["emma"], "L'auteur est prévenu d'une réponse");
    await expect(emma, "community/posts/reply", 201, "Emma se répond", {
      id: emmaPost,
      body: "Merci à tous",
    });
    check(await delivered(), [], "Pas de notification pour soi-même");
    await post(gael, "Coucou @emma_inconnue et @emma");
    check(await delivered(), ["emma"], "Seulement le pseudo exact");

    // Types coupés (migration 049) : plus rien sur le téléphone, mais la
    // cloche garde tout.
    const setOff = (off, status = 200) =>
      expect(emma, "push/settings", status, "Choix des types", { off });
    await setOff(["inconnu"], 400);
    await setOff("messages", 400);
    check(await setOff(["publications"]), { off: ["publications"] }, "Coupé");
    check(
      await expect(emma, "push/settings", 200, "Relu"),
      { off: ["publications"] },
      "Le choix est gardé",
    );
    await expect(farid, "community/posts/reply", 201, "Farid répond encore", {
      id: emmaPost,
      body: "Encore bravo",
    });
    check(await delivered(), [], "Réponses coupées : pas de téléphone");
    check(
      (await only(emma, "reply")).length,
      2,
      "… mais la réponse est dans la cloche",
    );
    await expect(gael, "messages/start", 200, "Gaël écrit à Emma", {
      id: emma.id,
      text: "Salut",
    });
    check(await delivered(), ["emma"], "Les autres types arrivent toujours");
    await setOff([]);

    // Échanges : proposition, réponse, clôture, avis.
    const trades = "community/trades";
    const proposed = await expect(farid, trades + "/propose", 200, "Proposer", {
      to: emma.id,
      give: ["sv04.5-029"],
      want: ["sv03.5-025"],
    });
    check(
      await delivered(),
      ["emma"],
      "Proposition : message sur le téléphone",
    );
    let got = await only(emma, "trade");
    check(got.length, 1, "Emma voit la proposition dans la cloche");
    check(got[0].actor.handle, "farid", "… venant de Farid");
    check(got[0].ref, proposed.conversationId, "… qui ouvre la conversation");
    await expect(emma, trades + "/answer", 200, "Emma accepte", {
      id: proposed.id,
      action: "accept",
    });
    await delivered();
    got = await only(farid, "trade_accepted");
    check(got.length, 1, "Farid voit que son échange est accepté");
    check((await only(emma, "trade_accepted")).length, 0, "Pas chez Emma");
    await expect(emma, trades + "/answer", 200, "Emma clôture", {
      id: proposed.id,
      action: "close",
    });
    await delivered();
    check(
      (await only(farid, "trade_closed")).map((n) => n.actor.handle),
      ["emma"],
      "Farid voit qu'Emma a clôturé",
    );
    check((await only(emma, "trade_closed")).length, 0, "Pas pour qui clôture");
    check(
      (await only(farid, "trade_accepted")).length,
      1,
      "L'acceptation reste après la clôture",
    );
    await expect(emma, trades + "/review", 200, "Emma note Farid", {
      id: proposed.id,
      stars: 4,
      text: "Rapide et sympa",
    });
    check(await delivered(), ["farid"], "Farid prévenu de l'avis");
    got = await only(farid, "trade_review");
    check(
      [got[0].stars, got[0].excerpt, got[0].actor.handle],
      [4, "Rapide et sympa", "emma"],
      "L'avis et ses étoiles dans la cloche",
    );

    // Signaler un avis ou une proposition d'échange (migration 037) : la
    // modération peut les masquer partout (profil, note, cloche, fil).
    const reviewsOfFarid = await expect(
      gael,
      trades + "/reviews/" + farid.id,
      200,
      "Avis sur Farid",
    );
    const emmaReview = reviewsOfFarid.items[0];
    check(
      [typeof emmaReview.id, reviewsOfFarid.rating.count],
      ["string", 1],
      "Un avis a un identifiant pour être signalé",
    );
    await expect(emma, "community/posts/report", 404, "Pas son propre avis", {
      kind: "trade_review",
      id: emmaReview.id,
      reason: "harcelement",
    });
    const reportedReview = await expect(
      farid,
      "community/posts/report",
      200,
      "Farid signale l'avis d'Emma",
      { kind: "trade_review", id: emmaReview.id, reason: "harcelement" },
    );
    check(
      reportedReview.status,
      "reported",
      "Signalement de l'avis enregistré",
    );
    const emmaOffer = await expect(
      emma,
      trades + "/publish",
      201,
      "Emma publie une proposition",
      { give: ["sv03.5-025"], want: ["sv04.5-029"], text: "Qui échange ?" },
    );
    await expect(gael, "community/posts/report", 200, "Gaël la signale", {
      kind: "trade_offer",
      id: emmaOffer.id,
      reason: "spam",
    });
    await asOwner(() =>
      db.query("INSERT INTO myvault.moderators(user_id) VALUES ($1)", [dan.id]),
    );
    const modQueue = await expect(dan, "moderation", 200, "File de modération");
    const reviewReport = modQueue.reports.find(
      (r) => r.kind === "trade_review",
    );
    const offerReport = modQueue.reports.find((r) => r.kind === "trade_offer");
    check(
      [
        reviewReport?.reported?.handle,
        reviewReport?.excerpt,
        offerReport?.reported?.handle,
        offerReport?.excerpt.split("\n")[1],
      ],
      [
        "emma",
        "[Avis après un échange] 4/5\nRapide et sympa",
        "emma",
        "Qui échange ?",
      ],
      "La file montre l'avis et la proposition signalés",
    );
    for (const r of [reviewReport, offerReport])
      await expect(dan, "moderation/decide", 200, "Masquer", {
        id: r.id,
        kind: r.kind,
        decision: "hide",
      });
    const afterHide = await expect(
      gael,
      trades + "/reviews/" + farid.id,
      200,
      "Avis après modération",
    );
    check(
      [afterHide.items.length, afterHide.rating.count],
      [0, 0],
      "Un avis masqué disparaît du profil et de la note",
    );
    check((await only(farid, "trade_review")).length, 0, "… et de la cloche");
    check(
      (await expect(gael, trades, 200, "Fil Échanges")).items.some(
        (o) => o.id === emmaOffer.id,
      ),
      false,
      "Une proposition masquée disparaît du fil Échanges",
    );
    await expect(gael, "community/posts/report", 404, "Plus signalable", {
      kind: "trade_offer",
      id: emmaOffer.id,
      reason: "spam",
    });
    const refused = await expect(
      gael,
      trades + "/propose",
      200,
      "Gaël propose",
      {
        to: farid.id,
        give: ["sv04.5-029"],
        want: ["sv03.5-025"],
      },
    );
    await expect(farid, trades + "/answer", 200, "Farid refuse", {
      id: refused.id,
      action: "refuse",
    });
    await delivered();
    check(
      (await only(gael, "trade_refused")).map((n) => n.actor.handle),
      ["farid"],
      "Gaël voit le refus",
    );
    const cancelled = await expect(
      gael,
      trades + "/propose",
      200,
      "Gaël repropose",
      {
        to: emma.id,
        give: ["sv04.5-029"],
        want: ["sv03.5-025"],
      },
    );
    await expect(gael, trades + "/answer", 200, "Gaël annule", {
      id: cancelled.id,
      action: "cancel",
    });
    await delivered();
    check(
      (await only(emma, "trade")).map((n) => n.actor.handle),
      ["farid"],
      "Une proposition annulée disparaît",
    );

    // Authentification : avis sur ma demande, fin du vote avec verdict.
    const jpeg =
      "/9j/4AAQSkZJRgABAQAAAQABAAD/4QA2RXhpZgAATU0AKgAAAAgAAQEPAAIAAAAUAAAAGgAAAABURVNULVBSSVZBVEUtQ0FNRVJBAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAAgADAMBIgACEQEDEQH/xAAVAAEBAAAAAAAAAAAAAAAAAAAABv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AowAY3f/Z";
    const photo = "data:image/jpeg;base64," + jpeg;
    const { id: check1 } = await expect(
      emma,
      "community/legit/create",
      201,
      "Demande d'authentification",
      { caption: "Vraie ?", duration: "24h", photos: [photo, photo] },
    );
    await expect(gael, "community/legit/vote", 200, "Gaël vote", {
      id: check1,
      verdict: "fake",
    });
    await expect(farid, "community/legit/vote", 200, "Farid vote", {
      id: check1,
      verdict: "fake",
    });
    await expect(gael, "community/legit/review", 201, "Gaël donne son avis", {
      id: check1,
      body: "Le holo est trop terne",
    });
    check(await delivered(), ["emma"], "Emma prévenue de l'avis");
    await expect(emma, "community/legit/review", 201, "Emma répond", {
      id: check1,
      body: "Merci",
    });
    check(await delivered(), [], "Pas pour son propre avis");
    got = await only(emma, "legit_review");
    check(
      got.map((n) => [n.actor.handle, n.excerpt, n.ref]),
      [["gael", "Le holo est trop terne", check1]],
      "L'avis de Gaël dans la cloche, qui ouvre la demande",
    );
    check((await only(emma, "legit_done")).length, 0, "Vote encore en cours");
    await asOwner(() =>
      db.query(
        "UPDATE myvault.legit_checks SET created_at=now()-interval '2 days', ends_at=now()-interval '1 day' WHERE id=$1",
        [check1],
      ),
    );
    got = await only(emma, "legit_done");
    check(
      got.map((n) => [n.verdict, n.ref, n.actor.handle]),
      [["fake", check1, "emma"]],
      "Fin du vote : Contrefaçon",
    );
    check(
      (await only(gael, "legit_done")).length,
      0,
      "Seulement pour l'auteur",
    );

    // Les appareils ne se demandent pas à la main pour n'importe qui.
    check(
      (
        await asPlayer(
          farid,
          "SELECT * FROM myvault.event_push_targets('reply',$1,NULL)",
          [emmaPost],
        )
      ).rows.length,
      0,
      "Pas d'appareil sans réponse écrite par soi",
    );
    await expect(emma, "players/block", 200, "Emma bloque Gaël", {
      id: gael.id,
    });
    await post(emma, "Pour @gael");
    check(await delivered(), [], "Un joueur bloqué n'est pas prévenu");
    check(
      (await only(emma, "legit_review")).length,
      0,
      "Ni ses avis dans la cloche",
    );

    // Textes envoyés au téléphone.
    const sender = { displayName: "Emma", handle: "emma" };
    check(
      pushEvent("reply", sender, { text: "Super !", postId: "p1" }),
      {
        type: "publications",
        from: "Emma",
        title: "Emma a répondu à ta publication",
        body: "« Super ! »",
        many: "ont répondu à ta publication.",
        url: "/?vue=communaute&post=p1",
        tag: "post-p1",
      },
      "Texte d'une réponse",
    );
    check(
      pushEvent("reply", sender, {
        text: "Écris-moi au 06 12 34 56 78",
        postId: "p1",
      }).body,
      "",
      "Un numéro n'est jamais cité",
    );
    check(
      pushEvent("trade_review", sender, { stars: 4 }).body,
      "★★★★☆ après votre échange",
      "Étoiles d'un avis",
    );
    check(
      pushEvent("legit_review", sender, { text: "Vraie", checkId: "c1" }).url,
      "/?vue=communaute&authentification=c1",
      "Un avis ouvre la demande",
    );

    // Migration 040 : les j'aime que 023 vient de dater (même transaction)
    // prennent la date de leur publication ; ailleurs, rien ne change.
    const update040 = read("040_anciens_jaime.sql").match(
      /^UPDATE myvault\.post_likes[\s\S]*?;$/m,
    )[0];
    await asOwner(async () => {
      const likes = () =>
        db
          .query(
            "SELECT post_id, user_id, created_at FROM myvault.post_likes ORDER BY 1, 2",
          )
          .then((r) => r.rows);
      const before = await likes();
      check(before.length > 0, true, "Des j'aime à corriger");
      await db.exec(update040);
      check(await likes(), before, "040 seule : rien ne change");
      await db.exec(
        "UPDATE myvault.posts SET created_at = created_at - interval '90 days'",
      );
      await db.transaction(async (tx) => {
        await tx.query("UPDATE myvault.post_likes SET created_at = now()");
        await tx.query(update040);
      });
      const fixed = await db.query(
        `SELECT count(*)::int AS n FROM myvault.post_likes l JOIN myvault.posts p ON p.id = l.post_id
        WHERE l.created_at <> p.created_at OR l.created_at > now() - interval '30 days'`,
      );
      check(fixed.rows[0].n, 0, "Anciens j'aime à la date de leur publication");
    });

    console.log(
      `PASS: Notifications — ${checks} vérifications (j'aime, réponses, abonnés, mentions, échanges, authentification, téléphone, vues, blocages, 30 jours).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
