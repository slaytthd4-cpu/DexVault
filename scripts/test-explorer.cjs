// Explorer (migration 019), avec des comptes fictifs et le rôle du site.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
const vm = require("node:vm");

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
    const config = {
      origin: "http://127.0.0.1",
      secret: "a".repeat(64),
      devTesters: ["alice", "bob", "chloe", "dan", "elise", "fanny", "gaby"],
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
    const explorer = "community/explore";
    const mainCard = "sv03.5-025"; // Pikachu, extension 151
    const otherCard = "sv03.5-199"; // Dracaufeu-ex, extension 151
    const hiddenCard = "sv03.5-006";
    const unusualCard = "exu-%3F"; // Zarbi ?
    const players = {};
    for (const [handle, name] of [
      ["alice", "Alice"],
      ["bob", "Bob du Parc"],
      ["chloe", "Chloe"],
      ["dan", "Dan"],
      ["elise", "Elise"],
      ["fanny", "Fanny"],
      ["gaby", "Gaby"],
      ["nora", "Nora"],
    ])
      players[handle] = await new Player().join(name, handle);
    const { alice, bob, chloe, dan, elise, fanny, gaby, nora } = players;
    const visitor = new Player();
    const settings = (player, choices = {}) =>
      expect(player, "players/settings", 200, "Préférences du profil", {
        bio: "",
        favoritePokemon: "",
        grailCardId: null,
        showcaseCards: [],
        banner: "hall",
        visibility: "players",
        ...choices,
      });
    const dashboard = (player) => expect(player, explorer, 200, "Explorer");
    const trainers = (player) =>
      expect(player, explorer + "/dresseurs", 200, "Dresseurs à suivre");
    const apiSearch = (player, query, status = 200) =>
      expect(
        player,
        explorer + "/search?q=" + encodeURIComponent(query),
        status,
        "Recherche Explorer",
      );
    const cardDoubles = (player, id, status = 200) =>
      expect(
        player,
        explorer + "/doubles?card=" + encodeURIComponent(id),
        status,
        "Joueurs qui montrent leurs doubles",
      );
    const preferences = (player, value, status = 200) =>
      expect(
        player,
        explorer + "/preferences",
        status,
        "Réglage des doubles",
        value === undefined ? undefined : { shareDoubles: value },
      );
    const handles = (users) => users.map((player) => player.handle).sort();
    const resultMap = (items, key) =>
      Object.fromEntries(items.map((entry) => [entry[key], entry.count]));

    // L'écran, le partage et la recherche restent réservés aux comptes de test.
    await preferences(visitor, true, 403);
    await expect(
      visitor,
      "auth/session",
      200,
      "Session de visiteur sans compte",
    );
    for (const [player, status] of [
      [visitor, 401],
      [nora, 403],
    ]) {
      await expect(player, explorer, status, "Accueil Explorer protégé");
      await apiSearch(player, "pikachu", status);
      await cardDoubles(player, mainCard, status);
      await preferences(player, true, status);
      await preferences(player, undefined, status);
    }
    const dashboardResponse = await alice.request("/api/" + explorer);
    check(
      dashboardResponse.headers.get("cache-control"),
      "private, no-store",
      "Résultats liés au compte, droits revérifiés à chaque visite",
    );
    await dashboardResponse.arrayBuffer();

    await settings(alice, {
      favoritePokemon: "Pikachu",
      grailCardId: mainCard,
      showcaseCards: [otherCard],
    });
    await settings(bob, { favoritePokemon: "Pikachu" });
    await settings(chloe);
    await settings(dan, { visibility: "friends", grailCardId: mainCard });
    await settings(elise, { showcaseCards: [otherCard] });
    await settings(fanny, { favoritePokemon: "Pikachu" });
    await settings(gaby, { grailCardId: mainCard });
    await asOwner(() =>
      db.query(
        "UPDATE myvault.profiles SET profile_visibility='players', favorite_pokemon='Pikachu' WHERE user_id=$1",
        [nora.id],
      ),
    );
    const putCollection = (player, cards, wishes = []) =>
      asPlayer(
        player,
        `INSERT INTO myvault.collection_snapshots(owner_id,revision,content) VALUES ($1,1,$2)
      ON CONFLICT(owner_id) DO UPDATE SET revision=myvault.collection_snapshots.revision+1,content=excluded.content`,
        [player.id, JSON.stringify({ cards, wishes })],
      );
    const secretCopy = {
      cardId: mainCard,
      qty: 2,
      variant: "Reverse",
      value: 599,
      price: 99,
      notes: "Donnée de collection réservée à Bob",
      source: "Provenance privée",
    };
    const sharedWishlist = [
      { name: "Mes souhaits", entries: [{ cardId: mainCard }] },
    ];
    await putCollection(alice, [{ cardId: mainCard, qty: 3 }], sharedWishlist);
    await putCollection(bob, [
      { ...secretCopy, qty: 1 },
      { cardId: mainCard, variant: "  reverse " },
      { cardId: otherCard, qty: 3 },
      { cardId: unusualCard, qty: 2 },
    ]);
    await putCollection(
      chloe,
      [
        { cardId: mainCard, variant: "Normal" },
        { cardId: mainCard, variant: "Reverse" },
        { cardId: otherCard },
        { cardId: otherCard, variant: " Non précisée ", qty: 1 },
      ],
      sharedWishlist,
    );
    for (const player of [dan, elise, fanny, gaby, nora])
      await putCollection(player, [secretCopy]);

    check(
      await preferences(alice),
      { shareDoubles: false },
      "Le partage est coupé par défaut",
    );
    check(
      await preferences(bob),
      { shareDoubles: false },
      "Les doubles des collections existantes restent privés",
    );
    check(
      await cardDoubles(alice, mainCard),
      { collectors: [] },
      "Une collection de doubles ne suffit pas sans consentement",
    );
    await preferences(bob, "true", 400);
    check(
      await preferences(bob, true),
      { shareDoubles: true },
      "Bob accepte de montrer ses doubles",
    );
    check(
      await preferences(bob),
      { shareDoubles: true },
      "Le choix est enregistré",
    );
    for (const player of [alice, chloe, dan, elise, fanny, gaby])
      await preferences(player, true);
    await asPlayer(nora, "SELECT myvault.explore_doubles_setting(true)");

    const eligible = await cardDoubles(alice, mainCard);
    check(
      handles(eligible.collectors),
      ["bob", "elise", "fanny", "gaby"],
      "Un doublon de même version est partagé dans le respect des profils, des tests et des choix",
    );
    const holder = eligible.collectors.find(
      (player) => player.handle === "bob",
    );
    check(
      Object.keys(holder).sort(),
      ["avatarCardId", "displayName", "handle", "id"],
      "Aucun champ de collection, de prix ou de quantité ne sort de la recherche",
    );
    check(
      eligible.collectors.every(
        (player) => !JSON.stringify(player).includes("Donnée de collection"),
      ),
      true,
      "Aucun texte privé de la collection n'apparaît",
    );
    check(
      (await expect(alice, "players/bob", 200, "Profil de Bob")).collection,
      null,
      "Le partage explicite ne modifie pas la confidentialité de la collection",
    );
    check(
      handles((await cardDoubles(alice, otherCard)).collectors),
      ["bob", "chloe"],
      "Quantité et exemplaires séparés sont comptés pour la carte précise",
    );
    check(
      handles((await cardDoubles(alice, unusualCard)).collectors),
      ["bob"],
      "Le Zarbi au numéro spécial reste recherchable",
    );
    await cardDoubles(alice, "absente-000", 400);
    await expect(alice, explorer + "/doubles", 400, "Une carte est requise");
    check(
      await preferences(bob, false),
      { shareDoubles: false },
      "Bob coupe le partage",
    );
    check(
      (await cardDoubles(alice, mainCard)).collectors.some(
        (u) => u.handle === "bob",
      ),
      false,
      "Bob disparaît immédiatement après le retrait",
    );
    await preferences(bob, true);

    check(
      handles((await dashboard(alice)).collectors),
      ["bob", "elise", "fanny", "gaby"],
      "Les suggestions tiennent compte des préférences visibles, sans consulter les souhaits ou collections",
    );
    const before = handles((await trainers(alice)).collectors);
    check(
      before.includes("alice"),
      false,
      "Les dresseurs à suivre ne proposent pas son propre profil",
    );
    check(
      before.includes("bob"),
      true,
      "Les dresseurs à suivre ne dépendent pas des goûts du joueur",
    );
    await expect(alice, "players/follow", 200, "Alice suit Bob", {
      id: bob.id,
    });
    check(
      handles((await trainers(alice)).collectors).includes("bob"),
      false,
      "Les dresseurs déjà suivis ne sont plus proposés",
    );
    check(
      handles((await dashboard(alice)).collectors),
      ["elise", "fanny", "gaby"],
      "Les joueurs déjà suivis sont retirés des suggestions",
    );
    await expect(alice, "players/follow", 200, "Alice suit Dan", {
      handle: dan.handle,
    });
    await expect(dan, "players/follow", 200, "Dan la suit en retour", {
      handle: alice.handle,
    });
    check(
      handles((await dashboard(alice)).collectors),
      ["elise", "fanny", "gaby"],
      "Un joueur suivi n'est pas suggéré, même en abonnement réciproque",
    );
    check(
      handles((await cardDoubles(alice, mainCard)).collectors),
      ["bob", "dan", "elise", "fanny", "gaby"],
      "Le partage des doubles de Dan devient visible pour son amie",
    );
    await settings(dan, { grailCardId: mainCard });

    const post = (player, body, kind, cardIds) =>
      expect(player, "community/posts/create", 201, "Publication de test", {
        kind,
        body,
        cardIds,
        ...(kind === "booster" ? { featuredCardId: cardIds[0] } : {}),
      }).then((data) => data.id);
    const catchId = await post(
      bob,
      "#Captures #captures #parc Jolie trouvaille",
      "catch",
      [mainCard],
    );
    const boosterId = await post(dan, "#captures Une ouverture", "booster", [
      mainCard,
      otherCard,
    ]);
    const earlier = await post(bob, "#captures Hier", "catch", [otherCard]);
    const expired = await post(bob, "#depassé Ancienne trouvaille", "catch", [
      hiddenCard,
    ]);
    const hidden = await post(bob, "#modéré Un post masqué", "catch", [
      hiddenCard,
    ]);
    const fannyPost = await post(
      fanny,
      "#bloqué Dans le fil de Fanny",
      "catch",
      [hiddenCard],
    );
    const suspended = await post(
      gaby,
      "#suspendu Dans le fil de Gaby",
      "catch",
      [hiddenCard],
    );
    const hiddenProfile = await post(
      elise,
      "#caché Dans le fil d’Elise",
      "catch",
      [hiddenCard],
    );
    await post(bob, "#captures Ici du texte", "text", [mainCard]);
    await asPlayer(
      nora,
      "SELECT myvault.post_create('#hors_tests Une ancienne publication','catch',ARRAY[$1],NULL,'{}','{}')",
      [hiddenCard],
    );
    await asOwner(async () => {
      await db.query(
        "UPDATE myvault.posts SET created_at=now()-interval '25 hours' WHERE id=$1",
        [earlier],
      );
      await db.query(
        "UPDATE myvault.posts SET created_at=now()-interval '8 days' WHERE id=$1",
        [expired],
      );
      await db.query(
        "INSERT INTO myvault.hidden_content(kind,target_id) VALUES ('post',$1),('profile',$2)",
        [hidden, elise.id],
      );
    });
    for (const [player, id] of [
      [alice, catchId],
      [dan, catchId],
      [chloe, boosterId],
      [gaby, boosterId],
      [fanny, boosterId],
    ])
      await expect(player, "community/posts/like", 200, "J’aime fictif", {
        id,
        liked: true,
      });
    await expect(fanny, "players/block", 200, "Fanny bloque Alice", {
      id: alice.id,
    });
    await asOwner(() =>
      db.query(
        "INSERT INTO myvault.suspensions(user_id,reason) VALUES ($1,'Test local')",
        [gaby.id],
      ),
    );
    const overview = await dashboard(alice);
    check(
      resultMap(overview.hashtags, "tag"),
      { captures: 4, parc: 1 },
      "Tendances sur sept jours, sans comptage des hashtags répétés ou des posts invisibles",
    );
    check(
      resultMap(overview.cards, "cardId"),
      { [mainCard]: 3, [otherCard]: 2 },
      "Les cartes tendance comptent les publications visibles récentes",
    );
    check(
      overview.catches.map((p) => p.id),
      [catchId, boosterId],
      "Les belles prises du jour excluent textes, posts masqués, anciens et auteurs inaccessibles",
    );
    check(
      overview.catches.map((p) => p.likes),
      [2, 1],
      "Les J’aime des joueurs suspendus ou bloqués n'affectent pas le classement",
    );
    await expect(
      alice,
      "community/posts/like",
      200,
      "Alice retire son J’aime",
      {
        id: catchId,
        liked: false,
      },
    );
    check(
      (await dashboard(alice)).catches.map((p) => p.id),
      [boosterId, catchId],
      "À égalité de J’aime, la prise la plus récente vient en premier",
    );
    check(
      handles(overview.collectors),
      [],
      "Les suggestions écartent les profils masqués, suspendus, bloqués et déjà suivis",
    );
    check(
      handles((await cardDoubles(alice, mainCard)).collectors),
      ["bob", "dan"],
      "La même confidentialité s'applique à la recherche de doubles",
    );
    check(
      (await dashboard(fanny)).catches.find((p) => p.id === catchId).likes,
      1,
      "Le sens inverse du blocage masque aussi les interactions",
    );
    check(
      (await cardDoubles(fanny, mainCard)).collectors.some(
        ({ handle }) => handle === "alice",
      ),
      false,
      "Le joueur qui a bloqué ne voit pas non plus les doubles de l’autre",
    );
    check(
      !overview.catches.some((p) =>
        [fannyPost, suspended, hiddenProfile].includes(p.id),
      ),
      true,
      "Aucune publication d’un auteur retiré ne réapparaît dans les belles prises",
    );

    check(
      await preferences(gaby, false),
      { shareDoubles: false },
      "Même suspendu, un joueur peut couper son partage",
    );
    await preferences(gaby, true, 403);
    check(
      await preferences(alice, false),
      { shareDoubles: false },
      "Alice retire son propre accord",
    );
    check(
      handles((await cardDoubles(alice, mainCard)).collectors),
      ["bob", "dan"],
      "Le lecteur n’a pas à partager ses propres doubles pour consulter les résultats",
    );

    const tagsOnly = await apiSearch(alice, "#CAP");
    check(
      resultMap(tagsOnly.hashtags, "tag"),
      { captures: 4 },
      "Le préfixe # recherche les hashtags sans tenir compte de la casse",
    );
    check(tagsOnly.collectors, [], "Le préfixe # ne recherche pas de joueurs");
    const handlesOnly = await apiSearch(alice, "@BO");
    check(
      handles(handlesOnly.collectors),
      ["bob"],
      "Le préfixe @ recherche des pseudos",
    );
    check(
      handlesOnly.hashtags,
      [],
      "Le préfixe @ ne recherche pas de hashtags",
    );
    const plainSearch = await apiSearch(alice, "parc");
    check(
      resultMap(plainSearch.hashtags, "tag"),
      { parc: 1 },
      "La recherche libre trouve les hashtags",
    );
    check(
      handles(plainSearch.collectors),
      ["bob"],
      "La recherche libre trouve aussi le nom affiché",
    );
    for (const term of ["@nora", "@fanny", "@gaby", "@elise"])
      check(
        (await apiSearch(alice, term)).collectors,
        [],
        "La recherche masque les profils auxquels le lecteur n’a pas accès",
      );
    for (const term of [
      "#modéré",
      "#bloqué",
      "#suspendu",
      "#caché",
      "#hors_tests",
    ])
      check(
        (await apiSearch(alice, term)).hashtags,
        [],
        "La recherche ne divulgue pas les hashtags exclus",
      );
    check(
      (await apiSearch(alice, "#depassé")).hashtags,
      [{ tag: "depassé", count: 1 }],
      "Un hashtag ancien visible reste accessible par la recherche",
    );
    for (const term of ["", "#", "@", "#deux mots", "@joker!", "x".repeat(71)])
      await apiSearch(alice, term, 400);

    await sqlRefused(
      alice,
      "SELECT * FROM myvault.explorer_doubles_opt_ins",
      [],
      "Le rôle du site n’accède pas directement aux préférences des autres",
    );
    check(
      (
        await asPlayer(
          alice,
          "SELECT content FROM myvault.collection_snapshots WHERE owner_id=$1",
          [bob.id],
        )
      ).rows,
      [],
      "Le résultat Explorer n’autorise pas l’accès direct à une autre collection",
    );
    const emptyDash = { hashtags: [], cards: [], catches: [], collectors: [] };
    for (const player of [nora, null]) {
      const {
        rows: [{ result }],
      } = await asPlayer(
        player,
        "SELECT myvault.explore_dashboard($1) AS result",
        [config.devTesters],
      );
      check(
        result,
        emptyDash,
        "La base protège aussi les résultats pour un lecteur non autorisé",
      );
    }
    const {
      rows: [doublesResult],
    } = await asPlayer(
      alice,
      "SELECT myvault.explore_doubles($1,$2) AS result",
      [mainCard, config.devTesters],
    );
    check(
      doublesResult.result,
      await cardDoubles(alice, mainCard),
      "La fonction SQL ne remonte elle-même que l’identité des détenteurs visibles",
    );
    await expect(bob, "auth/delete-account", 200, "Bob supprime son compte", {
      password,
      confirm: true,
    });
    const { rows: optIns } = await asOwner(() =>
      db.query(
        "SELECT user_id FROM myvault.explorer_doubles_opt_ins WHERE user_id=$1",
        [bob.id],
      ),
    );
    check(optIns, [], "Le réglage de partage disparaît avec le compte");

    // L'écran travaille avec les objets bruts du vrai catalogue dans byCard.
    const catalog = JSON.parse(
      fs.readFileSync("dist/data/catalog.json", "utf8"),
    );
    const browser = vm.createContext({
      catalog,
      byCard: new Map(catalog.cards.map((card) => [card.id, card])),
      ready: true,
      norm: (text) =>
        String(text ?? "")
          .normalize("NFD")
          .replace(/\p{M}/gu, "")
          .toLowerCase(),
    });
    for (const file of [
      "dist/js/catalog/fuzzy-search.js",
      "dist/js/core/explorer.js",
    ])
      vm.runInContext(fs.readFileSync(file, "utf8"), browser, {
        filename: file,
      });
    check(
      Array.from(
        browser.explorerCatalogue("pikachu 025"),
        (entry) => entry.cardId,
      ).includes(mainCard),
      true,
      "La recherche simple retrouve la carte du catalogue brut",
    );
    check(
      Array.from(
        browser.explorerCatalogue("dracofeu 199"),
        (entry) => entry.cardId,
      ).includes(otherCard),
      true,
      "La recherche de carte tolère une faute et conserve le numéro exact",
    );
    for (const term of ["#pikachu", "@pikachu", " "])
      check(
        browser.explorerCatalogue(term).length,
        0,
        "Les préfixes sociaux excluent les cartes",
      );

    console.log(
      `PASS: Explorer — ${checks} vérifications (recherche, tendances, préférences et confidentialité des doubles).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
