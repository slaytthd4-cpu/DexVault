// Échanges et avis (migration 030) : propositions publiques, propositions
// directes dans la conversation, réponses, clôture, avis et note du profil,
// blocage. Comptes fictifs.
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
      "024_abonnes_vitrine.sql",
      "027_messages_en_ligne.sql",
      "028_reactions_messages.sql",
      "030_echanges.sql",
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
    const mails = [];
    const config = {
      origin: "http://127.0.0.1",
      secret: "a".repeat(64),
      devTesters: ["alice", "bob", "chloe", "emile"],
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
    const trades = "community/trades";
    const settings = (player, visibility) =>
      expect(player, "players/settings", 200, "Réglages du profil", {
        bio: "",
        favoritePokemon: "",
        grailCardId: null,
        showcaseCards: [],
        banner: "hall",
        visibility,
      });
    const wishes = (player, cards) =>
      asOwner(() =>
        db.query(
          `INSERT INTO myvault.collection_snapshots(owner_id, revision, content)
          VALUES ($1, 1, $2::jsonb)`,
          [
            player.id,
            JSON.stringify({
              cards: [],
              binders: [],
              wishes: [
                {
                  id: "w",
                  name: "Souhaits",
                  entries: cards.map((cardId) => ({ cardId })),
                },
              ],
              lists: [],
            }),
          ],
        ),
      );
    const count = async (sql, params = []) =>
      asOwner(async () => Number((await db.query(sql, params)).rows[0].n));

    const alice = await new Player().join("Alice", "alice");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    const nora = await new Player().join("Nora", "nora");
    const unknown = new Player();
    for (const p of [alice, bob, chloe]) await settings(p, "players");

    await expect(
      unknown,
      trades,
      401,
      "Échanges réservés aux joueurs connectés",
    );
    await expect(nora, trades, 403, "Échanges réservés aux comptes de test");

    // Proposition publique : 1 à 3 cartes de chaque côté.
    const offer = {
      give: ["sv03.5-199", "sv03.5-025"],
      want: ["sv04.5-029"],
      text: "Je cherche un Gardevoir, je propose ces deux cartes.",
    };
    const published = await expect(
      alice,
      trades + "/publish",
      201,
      "Publier une proposition",
      offer,
    );
    for (const [bad, label] of [
      [{ ...offer, give: [] }, "Au moins une carte proposée"],
      [{ ...offer, want: [] }, "Au moins une carte cherchée"],
      [
        {
          ...offer,
          give: ["sv03.5-199", "sv03.5-025", "sv04.5-029", "sv08.5-051"],
        },
        "3 cartes au plus",
      ],
      [
        { ...offer, give: ["sv03.5-199", "sv03.5-199"] },
        "Pas deux fois la même carte",
      ],
      [{ ...offer, want: ["inconnue-999"] }, "Carte du catalogue"],
      [
        { ...offer, text: "Écris-moi sur www.exemple.com" },
        "Pas de lien dans le texte",
      ],
      [{ ...offer, text: "x".repeat(501) }, "500 caractères au plus"],
    ])
      await expect(alice, trades + "/publish", 400, label, bad);
    await sqlRefused(
      alice,
      "INSERT INTO myvault.trade_offers(author_id, give_ids, want_ids) VALUES ($1, '{a}', '{b}')",
      [alice.id],
      "Pas d'écriture directe dans les propositions",
    );

    const feed = await expect(bob, trades, 200, "Tous les échanges");
    check(
      feed.items.map((i) => i.id),
      [published.id],
      "Bob voit la proposition d'Alice",
    );
    check(
      [
        feed.items[0].author.handle,
        feed.items[0].give,
        feed.items[0].want,
        feed.items[0].mine,
        feed.items[0].match,
      ],
      ["alice", offer.give, offer.want, false, false],
      "Contenu de la proposition",
    );
    check(
      (await expect(bob, trades + "?scope=match", 200, "Pour toi")).items,
      [],
      "Pour toi : rien sans souhait",
    );
    await wishes(bob, ["sv03.5-025"]);
    const match = await expect(
      bob,
      trades + "?scope=match",
      200,
      "Pour toi avec un souhait",
    );
    check(
      [match.items.length, match.items[0].match],
      [1, true],
      "Pour toi : elle propose une carte de mes souhaits",
    );
    check(
      (
        await expect(
          chloe,
          trades + "?scope=player&player=" + alice.id,
          200,
          "Onglet du profil",
        )
      ).items.length,
      1,
      "Les propositions d'Alice sur son profil",
    );
    await expect(bob, trades + "?scope=nimporte", 400, "Filtre inconnu");
    await expect(
      bob,
      trades + "/withdraw",
      404,
      "On ne retire que les siennes",
      { id: published.id },
    );

    // Proposition directe depuis la proposition d'Alice : elle part dans la
    // conversation, avec la première carte.
    const direct = {
      to: alice.id,
      give: ["sv04.5-029"],
      want: ["sv03.5-025"],
      offer: published.id,
    };
    await expect(bob, trades + "/propose", 403, "Pas d'échange avec soi-même", {
      ...direct,
      to: bob.id,
    });
    await expect(
      bob,
      trades + "/propose",
      403,
      "Pas d'échange avec un compte hors essai",
      { ...direct, to: nora.id },
    );
    await expect(
      chloe,
      trades + "/propose",
      404,
      "La proposition publique doit être celle du destinataire",
      { ...direct, to: bob.id },
    );
    const proposed = await expect(
      bob,
      trades + "/propose",
      200,
      "Proposer un échange",
      direct,
    );
    const thread = await expect(
      alice,
      "messages/c/" + proposed.conversationId,
      200,
      "Conversation d'Alice",
    );
    const carrier = thread.messages.at(-1);
    check(
      [
        carrier.mine,
        carrier.cardId,
        carrier.text.startsWith("⇄ Proposition d’échange"),
      ],
      [false, "sv04.5-029", true],
      "Le message de la proposition arrive chez Alice",
    );
    const aliceSide = await expect(
      alice,
      trades + "/with/" + bob.id,
      200,
      "Échanges avec Bob",
    );
    check(
      [
        aliceSide.trades.length,
        aliceSide.trades[0].status,
        aliceSide.trades[0].iProposed,
        aliceSide.trades[0].messageId,
        aliceSide.trades[0].other.handle,
      ],
      [1, "pending", false, carrier.id, "bob"],
      "Alice voit la proposition de Bob, rattachée au message",
    );
    const id = proposed.id;
    check(
      (await expect(chloe, trades + "/with/" + bob.id, 200, "Chloé")).trades,
      [],
      "Chloé ne voit pas l'échange des autres",
    );

    // Réponses : seulement la bonne personne, au bon moment.
    await expect(
      bob,
      trades + "/answer",
      409,
      "L'auteur n'accepte pas sa propre proposition",
      { id, action: "accept" },
    );
    await expect(
      chloe,
      trades + "/answer",
      409,
      "Un autre joueur ne répond pas",
      { id, action: "accept" },
    );
    await expect(
      alice,
      trades + "/answer",
      409,
      "Pas de clôture avant d'accepter",
      { id, action: "close" },
    );
    await expect(alice, trades + "/review", 409, "Pas d'avis avant la fin", {
      id,
      stars: 5,
    });
    await expect(alice, trades + "/answer", 400, "Action inconnue", {
      id,
      action: "payer",
    });
    const accepted = await expect(
      alice,
      trades + "/answer",
      200,
      "Alice accepte",
      { id, action: "accept" },
    );
    check(accepted.trade.status, "accepted", "Échange accepté");
    const afterAccept = await expect(
      bob,
      "messages/c/" + proposed.conversationId,
      200,
      "Conversation de Bob",
    );
    check(
      afterAccept.messages.at(-1).text,
      "✓ J’accepte l’échange !",
      "Un message prévient Bob",
    );
    await expect(
      bob,
      trades + "/answer",
      409,
      "On n'annule plus après acceptation",
      { id, action: "cancel" },
    );
    const closed = await expect(bob, trades + "/answer", 200, "Bob clôture", {
      id,
      action: "close",
    });
    check(
      [closed.trade.status, !!closed.trade.closedAt],
      ["closed", true],
      "Échange terminé",
    );

    // Avis : une fois chacun, de 1 à 5 étoiles.
    await expect(alice, trades + "/review", 400, "6 étoiles refusées", {
      id,
      stars: 6,
    });
    await expect(alice, trades + "/review", 400, "Pas de numéro de téléphone", {
      id,
      stars: 5,
      text: "Appelle-moi au 06 12 34 56 78",
    });
    await expect(
      chloe,
      trades + "/review",
      409,
      "Seuls les deux joueurs notent",
      { id, stars: 1 },
    );
    await expect(alice, trades + "/review", 200, "Alice note Bob", {
      id,
      stars: 5,
      text: "Rapide et sympa 👍",
    });
    await expect(alice, trades + "/review", 409, "Une seule fois", {
      id,
      stars: 1,
    });
    await expect(bob, trades + "/review", 200, "Bob note Alice", {
      id,
      stars: 4,
    });
    const mine = await expect(alice, trades + "/mine", 200, "Mes échanges");
    check(
      [mine.trades.length, mine.trades[0].myStars, mine.offers.length],
      [1, 5, 1],
      "Mes échanges : l'échange noté et ma proposition en ligne",
    );
    const bobReviews = await expect(
      chloe,
      trades + "/reviews/" + bob.id,
      200,
      "Avis sur Bob",
    );
    check(
      [
        bobReviews.rating,
        bobReviews.items.map((r) => [
          r.stars,
          r.body,
          r.author.handle,
          r.give,
          r.want,
        ]),
      ],
      [
        { count: 1, average: 5, bars: [1, 0, 0, 0, 0] },
        [[5, "Rapide et sympa 👍", "alice", ["sv03.5-025"], ["sv04.5-029"]]],
      ],
      "Note et avis de Bob, visibles par les autres joueurs",
    );
    await settings(bob, "friends");
    check(
      (await expect(chloe, trades + "/reviews/" + bob.id, 200, "Profil privé"))
        .rating.count,
      1,
      "Les avis restent visibles même si le profil est réservé aux abonnés",
    );
    await settings(bob, "players");

    // Annuler et refuser.
    const second = await expect(
      chloe,
      trades + "/propose",
      200,
      "Chloé propose à Bob",
      {
        to: bob.id,
        give: ["sv08.5-051"],
        want: ["sv04.5-029"],
      },
    );
    await expect(chloe, trades + "/answer", 200, "Chloé annule", {
      id: second.id,
      action: "cancel",
    });
    await expect(bob, trades + "/answer", 409, "Plus rien à accepter", {
      id: second.id,
      action: "accept",
    });

    // Blocage : plus d'échange ni de proposition visible.
    await expect(alice, "players/block", 200, "Alice bloque Chloé", {
      id: chloe.id,
    });
    check(
      (await expect(chloe, trades, 200, "Chloé")).items,
      [],
      "La bloquée ne voit plus les propositions d'Alice",
    );
    await expect(
      chloe,
      trades + "/propose",
      403,
      "Ni ne lui propose d'échange",
      { ...direct, to: alice.id, offer: null },
    );
    await expect(chloe, trades + "/reviews/" + alice.id, 200, "Avis");
    check(
      (await expect(chloe, trades + "/reviews/" + alice.id, 200, "Avis")).rating
        .count,
      0,
      "Ni ne lit ses avis",
    );

    // Retirer, puis supprimer un compte : tout part avec lui.
    await expect(
      alice,
      trades + "/withdraw",
      200,
      "Alice retire sa proposition",
      { id: published.id },
    );
    check(
      (await expect(bob, trades, 200, "Tous")).items,
      [],
      "Proposition retirée",
    );
    await asOwner(() =>
      db
        .query("DELETE FROM myvault.collection_snapshots WHERE owner_id = $1", [
          bob.id,
        ])
        .then(() =>
          db.query("DELETE FROM myvault.users WHERE id = $1", [bob.id]),
        ),
    );
    check(
      [
        await count("SELECT count(*) n FROM myvault.trades"),
        await count("SELECT count(*) n FROM myvault.trade_reviews"),
      ],
      [0, 0],
      "Compte supprimé : ses échanges et les avis liés partent",
    );

    console.log(
      `PASS: Échanges — ${checks} vérifications (propositions, conversation, réponses, avis, blocage).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
