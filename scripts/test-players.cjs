// Profils publics (migration 017, /api/players, /@pseudo) avec une base comme
// chez alwaysdata : « Qui peut voir mon profil ? », chiffres de la collection,
// réglages, Suivre, blocage, page publique sans compte. Comptes fictifs.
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
      "024_abonnes_vitrine.sql",
      "027_messages_en_ligne.sql",
      "028_reactions_messages.sql",
      "034_photo_profil.sql",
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
      reportEmail: "proprio@example.test",
      mailer: async (m) => m.purpose === "report" && mails.push(m),
    };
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
        await db.query(
          "DELETE FROM myvault_auth.rate_limits WHERE bucket LIKE 'register-ip:%'",
        );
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
        assert.equal(
          (
            await this.call("profile", {
              displayName: name,
              handle,
              avatarCardId: null,
              visibility: "friends",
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
    const befriend = async (a, b) => {
      await a.call("players/follow", { handle: b.handle });
      await b.call("players/follow", { handle: a.handle });
    };

    const alice = await new Player().join("Alice", "alice");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    Object.assign(alice, { handle: "alice" });
    Object.assign(bob, { handle: "bob" });
    Object.assign(chloe, { handle: "chloe" });
    await befriend(alice, bob);
    await asPlayer(
      bob,
      `INSERT INTO myvault.collection_snapshots(owner_id,revision,content) VALUES ($1,1,$2)
      ON CONFLICT (owner_id) DO UPDATE SET content=EXCLUDED.content`,
      [
        bob.id,
        JSON.stringify({
          cards: [
            { cardId: "sv03.5-199", qty: 3 },
            { cardId: "sv03.5-199", variant: "Reverse" },
            { cardId: "me05-001" },
          ],
          wishes: [{ name: "A", entries: [{ cardId: "sv01-001" }] }],
        }),
      ],
    );

    // Son profil, puis « Abonnés » (abonnés réciproques) par défaut.
    let r = await bob.call("players/me");
    check(
      [r.status, r.data.mine, r.data.visibility, r.data.collection?.copies],
      [200, true, "friends", 5],
      "Mon profil",
    );
    r = await alice.call("players/bob");
    check(
      [r.status, r.data.friends, r.data.collection?.doubles, r.data.visibility],
      [200, true, 2, undefined],
      "Une abonnée réciproque voit le profil et ses chiffres",
    );
    check(
      [
        r.data.collection.sets,
        r.data.collection.wishes,
        r.data.collection.value,
      ],
      [2, 1, null],
      "Extensions, souhaits, valeur cachée",
    );
    check((await chloe.call("players/bob")).status, 404, "Inconnue : refus");
    check(
      (await chloe.call("players/follow", { id: bob.id })).data,
      { following: true, mutual: false, id: bob.id },
      "On peut suivre un profil réservé à ses abonnés (comme une demande)",
    );
    check(
      (await chloe.call("players/bob")).status,
      404,
      "Le suivre ne suffit pas pour voir son profil",
    );
    await chloe.call("players/unfollow", { id: bob.id });
    check((await new Player().call("players/bob")).status, 401, "Sans compte");

    // Réglages.
    const settings = {
      bio: "Fan de Dracaufeu",
      favoritePokemon: "Dracaufeu",
      grailCardId: "sv03.5-006",
      showcaseCards: ["sv03.5-199", "me05-001"],
      banner: "hall",
      visibility: "players",
    };
    check(
      (
        await bob.call("players/settings", {
          ...settings,
          bio: "Viens sur www.arnaque.com",
        })
      ).status,
      400,
      "Lien refusé dans la bio",
    );
    check(
      (await bob.call("players/settings", { ...settings, banner: "../x" }))
        .status,
      400,
      "Bannière inconnue refusée",
    );
    r = await bob.call("players/settings", settings);
    check(
      [r.status, r.data.bio, r.data.banner, r.data.showcaseCards],
      [200, "Fan de Dracaufeu", "hall", ["sv03.5-199", "me05-001"]],
      "Réglages enregistrés",
    );
    const six = [
      "sv03.5-199",
      "me05-001",
      "sv01-001",
      "sv03.5-006",
      "sv01-002",
      "sv01-003",
    ];
    r = await bob.call("players/settings", { ...settings, showcaseCards: six });
    check([r.status, r.data.showcaseCards], [200, six], "Vitrine de 6 cartes");
    check(
      (
        await bob.call("players/settings", {
          ...settings,
          showcaseCards: [...six, "sv01-004"],
        })
      ).status,
      400,
      "Pas plus de 6 cartes en vitrine",
    );
    await sqlRefused(
      bob,
      "UPDATE myvault.profiles SET showcase_cards=$2::text[] WHERE user_id=$1",
      [bob.id, [...six, "sv01-004"]],
      "SQL : la base refuse aussi une 7e carte",
    );
    await bob.call("players/settings", settings);

    // Tous les joueurs : Chloé voit et suit.
    r = await chloe.call("players/bob");
    check([r.status, r.data.iFollow], [200, false], "Visible de tous");
    check(
      (await chloe.call("players/follow", { id: bob.id })).data,
      { following: true, mutual: false, id: bob.id },
      "Chloé suit Bob",
    );
    check(
      (await bob.call("players/me")).data.followers,
      2,
      "Deux abonnés (Alice et Chloé)",
    );
    check((await chloe.call("players/me")).data.following, 1, "Un abonnement");
    await sqlRefused(
      chloe,
      "INSERT INTO myvault.follows(follower_id,followed_id) VALUES ($1,$2)",
      [alice.id, bob.id],
      "SQL : on ne suit pas au nom d'un autre",
    );

    // Page publique : seulement si « Tout le monde ».
    const page = (h) => fetch(config.origin + "/@" + h, { redirect: "manual" });
    check((await page("bob")).status, 302, "Page publique fermée");
    await bob.call("players/settings", { ...settings, visibility: "public" });
    let html = await page("BOB");
    check(html.status, 200, "Page publique ouverte");
    html = await html.text();
    check(
      [
        html.includes("@bob"),
        html.includes("Fan de Dracaufeu"),
        /<script/i.test(html),
      ],
      [true, true, false],
      "Page publique : profil, sans script",
    );
    check((await page("inconnu")).status, 302, "Pseudo inconnu");

    // Blocage depuis le profil.
    check(
      (await chloe.call("players/block", { id: bob.id })).data,
      { status: "blocked" },
      "Chloé bloque Bob",
    );
    check((await chloe.call("players/bob")).status, 404, "Plus de profil");
    check((await bob.call("players/chloe")).status, 404, "Dans les deux sens");
    check(
      (await bob.call("players/me")).data.followers,
      1,
      "Abonnement de Chloé retiré",
    );

    // Le même formulaire enregistre le compte et le profil dans une transaction.
    const privateSettings = {
      displayName: "Bob",
      handle: "bob",
      avatarCardId: null,
      visibility: "friends",
      showValue: true,
      showcase: ["f:collectionneur"],
    };
    check(
      (await bob.call("profile", privateSettings)).status,
      200,
      "Prépare les réglages de collection et de badges",
    );
    const identity = {
      displayName: "Bobby",
      handle: "@Bobby",
      avatarCardId: "sv03.5-199",
    };
    const combined = { ...settings, bio: "Ma nouvelle bio", identity };
    check(
      (
        await bob.call("players/settings", {
          ...combined,
          identity: { ...identity, handle: "alice" },
        })
      ).status,
      409,
      "Profil unifié : pseudo déjà pris",
    );
    const [priorAccount, priorPlayer] = [
      await bob.call("profile"),
      await bob.call("players/me"),
    ];
    check(
      priorAccount.data,
      privateSettings,
      "Identité conservée après le refus",
    );
    check(priorPlayer.data.bio, settings.bio, "Bio conservée après le refus");

    r = await bob.call("players/settings", combined);
    check(r.status, 200, "Profil unifié enregistré");
    check(
      r.data.profile,
      { ...privateSettings, ...identity, handle: "bobby" },
      "Identité modifiée sans toucher à la valeur ni aux badges",
    );
    check(
      [
        r.data.player.displayName,
        r.data.player.handle,
        r.data.player.bio,
        r.data.player.visibility,
      ],
      ["Bobby", "bobby", combined.bio, "players"],
      "Carte de profil actualisée avec les deux modifications",
    );
    check(
      (await bob.call("profile")).data,
      r.data.profile,
      "Le profil du compte renvoie les données enregistrées",
    );
    check(
      (await alice.call("players/bobby")).data.bio,
      combined.bio,
      "La nouvelle identité ouvre le profil actualisé",
    );

    // Photo de profil importée (migration 034).
    {
      const jpeg =
        "/9j/4AAQSkZJRgABAQAAAQABAAD/4QA2RXhpZgAATU0AKgAAAAgAAQEPAAIAAAAUAAAAGgAAAABURVNULVBSSVZBVEUtQ0FNRVJBAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAAgADAMBIgACEQEDEQH/xAAVAAEBAAAAAAAAAAAAAAAAAAAABv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AowAY3f/Z";
      const image = async (token, who = null) => {
        const response = await fetch(config.origin + "/api/avatars/" + token, {
          headers: who
            ? {
                Cookie: [...who.cookies]
                  .map(([k, v]) => k + "=" + v)
                  .join("; "),
              }
            : {},
        });
        return {
          status: response.status,
          bytes: Buffer.from(await response.arrayBuffer()),
        };
      };
      r = await alice.call("players/avatar", {
        photo: "data:image/jpeg;base64," + jpeg,
      });
      check(r.status, 200, "Photo de profil importée");
      const avatar = r.data.avatarCardId;
      check(/^photo-[0-9a-f]{32}$/.test(avatar), true, "Avatar photo-<jeton>");
      const token = avatar.slice(6);
      check(
        (await alice.call("players/me")).data.avatarCardId,
        avatar,
        "La photo devient l'avatar",
      );
      const seen = await image(token, chloe);
      check(
        [seen.status, seen.bytes[0], seen.bytes[1]],
        [200, 0xff, 0xd8],
        "Un joueur connecté voit la photo",
      );
      check(
        seen.bytes.includes(Buffer.from("TEST-PRIVATE")),
        false,
        "Infos cachées de la photo effacées",
      );
      check(
        (await image(token)).status,
        404,
        "Sans compte : photo d'un profil qui n'est pas « Tout le monde » refusée",
      );
      check(
        (
          await alice.call("players/avatar", {
            photo: "data:image/png;base64,iVBORw0KGgo=",
          })
        ).status,
        400,
        "Une image qui n'est pas un JPEG redessiné est refusée",
      );
      r = await chloe.call("profile", {
        displayName: "Chloe",
        handle: "chloe",
        avatarCardId: avatar,
        visibility: "friends",
        showValue: false,
      });
      check(
        r.status,
        400,
        "La photo d'un autre joueur ne peut pas servir d'avatar",
      );
      // Un modérateur retire la photo d'un profil signalé.
      await asOwner(() =>
        db.query("INSERT INTO myvault.moderators(user_id) VALUES ($1)", [
          chloe.id,
        ]),
      );
      await sqlRefused(
        bob,
        "SELECT myvault.avatar_photo_remove($1)",
        [alice.id],
        "Seul un modérateur retire une photo de profil",
      );
      await asPlayer(chloe, "SELECT myvault.avatar_photo_remove($1)", [
        alice.id,
      ]);
      check(
        [
          (await alice.call("players/me")).data.avatarCardId,
          (await image(token, chloe)).status,
        ],
        [null, 404],
        "Photo retirée par la modération",
      );
      await asOwner(() =>
        db.query("DELETE FROM myvault.moderators WHERE user_id=$1", [chloe.id]),
      );
      // Choisir un autre avatar efface la photo.
      r = await alice.call("players/avatar", {
        photo: "data:image/jpeg;base64," + jpeg,
      });
      const second = r.data.avatarCardId.slice(6);
      check(second !== token, true, "Nouvelle photo, nouveau jeton");
      await alice.call("profile", {
        displayName: "Alice",
        handle: "alice",
        avatarCardId: "me05-001",
        visibility: "friends",
        showValue: false,
      });
      check(
        [
          (await image(second, chloe)).status,
          (
            await asOwner(() =>
              db.query("SELECT count(*)::int AS n FROM myvault.avatar_photos"),
            )
          ).rows[0].n,
        ],
        [404, 0],
        "Un autre avatar choisi : la photo est effacée",
      );
    }

    console.log(
      `PASS: profils publics — ${checks} vérifications (visibilité, chiffres, réglages, liens refusés, Suivre, page publique, blocage).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
