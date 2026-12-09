// Marché (migration 026) : annonces par lien et annonces DexVault, filtres,
// gestion par le vendeur, blocage, modération. Comptes fictifs.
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
    const market = "community/market";
    const jpeg =
      "/9j/4AAQSkZJRgABAQAAAQABAAD/4QA2RXhpZgAATU0AKgAAAAgAAQEPAAIAAAAUAAAAGgAAAABURVNULVBSSVZBVEUtQ0FNRVJBAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAAgADAMBIgACEQEDEQH/xAAVAAEBAAAAAAAAAAAAAAAAAAAABv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AowAY3f/Z";
    const photo = "data:image/jpeg;base64," + jpeg;
    const create = (player, body, label) =>
      expect(player, market + "/create", 201, label, body).then((d) => d.id);
    const refuse = (player, body, label, status = 400) =>
      expect(player, market + "/create", status, label, body);
    const ids = (player, query, label) =>
      expect(player, market + query, 200, label).then((d) =>
        d.items.map((item) => item.id),
      );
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
    for (const p of [alice, bob, chloe]) await settings(p, "players");

    await expect(unknown, market, 401, "Marché réservé aux joueurs connectés");
    await expect(nora, market, 403, "Marché réservé aux comptes de test");

    // Annonce par lien : nom, carte, prix et état obligatoires, pas de photo.
    const link = {
      url: "https://www.vinted.fr/items/123-dracaufeu",
      title: "Dracaufeu ex 199/165",
      cardId: "sv03.5-199",
      price: 8900,
      condition: "near_mint",
      description: "Sorti du booster, direct en sleeve.",
    };
    const vinted = await create(alice, link, "Annonce Vinted");
    await refuse(alice, { ...link, title: "" }, "Nom obligatoire (lien)");
    await refuse(
      alice,
      { ...link, cardId: "inconnue-999" },
      "Carte du catalogue",
    );
    await refuse(alice, { ...link, price: 0 }, "Prix obligatoire");
    await refuse(alice, { ...link, price: 12.5 }, "Prix en centimes");
    await refuse(alice, { ...link, condition: "abime" }, "État connu");
    for (const url of [
      "http://www.vinted.fr/items/1",
      "https://vinted.fr.evil.example/items/1",
      "https://www.leboncoin.fr/annonce",
      "javascript:alert(1)",
      "https://www.ebay.fr/itm/1 x",
    ])
      await refuse(alice, { ...link, url }, "Lien refusé : " + url);
    await refuse(
      alice,
      { ...link, photos: [photo, photo] },
      "Pas de photo sur une annonce par lien",
    );
    await refuse(
      alice,
      { ...link, description: "Écris-moi sur insta www.exemple.com" },
      "Pas de lien dans la description",
    );
    const ebay = await create(
      bob,
      {
        url: "https://www.ebay.fr/itm/987654",
        title: "Nymphali ex enchère",
        cardId: "sv08.5-156",
        price: 1250,
        condition: "mint",
      },
      "Annonce eBay",
    );
    const cardmarket = await create(
      chloe,
      {
        url: "https://www.cardmarket.com/fr/Pokemon/Products/Singles/151/Mew-ex",
        title: "Mew ex doré",
        cardId: "sv03.5-205",
        price: 4500,
        condition: "good",
      },
      "Annonce Cardmarket",
    );

    // Annonce DexVault : recto + verso et remise obligatoires.
    const dex = {
      cardId: "me06-078",
      price: 600,
      condition: "played",
      delivery: "deux",
      trade: true,
      photos: [photo, photo],
    };
    const dexvault = await create(alice, dex, "Annonce DexVault");
    await refuse(alice, { ...dex, photos: [photo] }, "Recto et verso");
    await refuse(alice, { ...dex, delivery: undefined }, "Remise obligatoire");
    await refuse(alice, { ...dex, trade: "oui" }, "Échange oui ou non");

    // Le fil du Marché, ses filtres et la recherche sans accents.
    check(
      (await ids(bob, "", "Tout le Marché")).sort(),
      [vinted, ebay, cardmarket, dexvault].sort(),
      "Toutes les annonces",
    );
    check(await ids(bob, "?scope=vinted", "Vinted"), [vinted], "Filtre Vinted");
    check(
      await ids(bob, "?scope=dexvault", "DexVault"),
      [dexvault],
      "Filtre DexVault",
    );
    check(
      await ids(bob, "?scope=cardmarket", "Cardmarket"),
      [cardmarket],
      "Filtre Cardmarket",
    );
    check(await ids(bob, "?q=evoli", "Recherche"), [dexvault], "Sans accents");
    check(
      await ids(bob, "?q=DRACAU", "Recherche"),
      [vinted],
      "Sans majuscules",
    );
    check(await ids(bob, "?q=%25", "Recherche %"), [], "% n'est pas un joker");
    await expect(bob, market + "?scope=autre", 400, "Filtre inconnu");

    const seen = await expect(bob, market + "/" + dexvault, 200, "Fiche");
    check(
      [
        seen.listing.source,
        seen.listing.title,
        seen.listing.cardName,
        seen.listing.photoCount,
        seen.listing.delivery,
        seen.listing.trade,
        seen.listing.mine,
        seen.listing.seller.handle,
      ],
      ["dexvault", "Évoli", "Évoli", 2, "deux", true, false, "alice"],
      "La fiche donne la carte, les photos et le vendeur",
    );
    const photoResponse = await bob.request(
      "/api/" + market + "/" + dexvault + "/photo/2",
    );
    check(photoResponse.status, 200, "Photo du verso");
    check(
      photoResponse.headers.get("content-type"),
      "image/jpeg",
      "Photo en JPEG",
    );
    check(
      (await bob.request("/api/" + market + "/" + dexvault + "/photo/3"))
        .status,
      400,
      "Pas de troisième photo",
    );

    // Seul le vendeur gère son annonce.
    for (const [action, body] of [
      ["price", { id: vinted, price: 100 }],
      ["sold", { id: vinted, sold: true }],
      ["remove", { id: vinted }],
    ])
      await expect(
        bob,
        market + "/" + action,
        404,
        "Pas l'annonce de Bob : " + action,
        body,
      );
    await expect(alice, market + "/price", 200, "Nouveau prix", {
      id: vinted,
      price: 7500,
    });
    check(
      (await expect(bob, market + "/" + vinted, 200, "Prix lu")).listing.price,
      7500,
      "Le prix est à jour",
    );
    await expect(alice, market + "/sold", 200, "Vendue", {
      id: vinted,
      sold: true,
    });
    check(
      (await ids(bob, "", "Marché sans la vendue")).includes(vinted),
      false,
      "Une annonce vendue quitte le Marché",
    );
    await expect(bob, market + "/" + vinted, 404, "Vendue : fiche fermée");
    const mine = await expect(
      alice,
      market + "?scope=mine",
      200,
      "Mes annonces",
    );
    check(
      [mine.items.map((i) => [i.id, i.sold]).sort(), mine.counts],
      [
        [
          [dexvault, false],
          [vinted, true],
        ].sort(),
        { onSale: 1, sold: 1 },
      ],
      "Mes annonces : vendues comprises, avec le compte",
    );
    await expect(alice, market + "/sold", 200, "Remise en vente", {
      id: vinted,
      sold: false,
    });
    check(
      (await ids(bob, "?scope=vinted", "Remise en vente")).includes(vinted),
      true,
      "Remise en vente",
    );

    // La base refuse tout accès direct du rôle du site aux tables.
    await sqlRefused(
      alice,
      "SELECT * FROM myvault.listings",
      [],
      "Lecture directe refusée",
    );
    await sqlRefused(
      alice,
      "UPDATE myvault.listings SET price_cents = 1",
      [],
      "Écriture directe refusée",
    );
    await sqlRefused(
      bob,
      "SELECT myvault.market_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [
        "https://evil.example/x",
        "Titre",
        "sv03.5-199",
        "Dracaufeu-ex",
        100,
        "mint",
        null,
        false,
        "",
        [],
      ],
      "La base refuse un lien hors liste",
    );
    await sqlRefused(
      bob,
      "SELECT myvault.market_create($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [
        null,
        "Titre",
        "sv03.5-199",
        "Dracaufeu-ex",
        100,
        "mint",
        "envoi",
        false,
        "",
        [],
      ],
      "La base exige les photos d'une annonce DexVault",
    );

    // Signalement et modération.
    const reported = await expect(bob, market + "/report", 200, "Signaler", {
      id: dexvault,
      reason: "arnaque",
      block: false,
    });
    check(reported.status, "reported", "Signalement envoyé");
    check(
      (
        await expect(bob, market + "/report", 200, "Signaler deux fois", {
          id: dexvault,
          reason: "arnaque",
        })
      ).status,
      "already",
      "Un signalement par annonce",
    );
    await expect(alice, market + "/report", 404, "Pas sa propre annonce", {
      id: dexvault,
      reason: "spam",
    });
    check(
      mails.filter((m) => m.report.kind === "listing").length,
      1,
      "Le propriétaire reçoit l'e-mail",
    );
    const queue = await expect(moderator, "moderation", 200, "File");
    const entry = queue.reports.find((r) => r.kind === "listing");
    check(
      [entry?.reported?.id, entry?.photos?.length],
      [alice.id, 2],
      "La file montre l'annonce et ses photos",
    );
    await expect(moderator, "moderation/decide", 200, "Masquer", {
      id: entry.id,
      kind: "listing",
      decision: "hide",
    });
    check(
      (await ids(chloe, "", "Masquée")).includes(dexvault),
      false,
      "Une annonce masquée disparaît",
    );

    // Blocage : plus rien de l'autre.
    await expect(bob, market + "/report", 200, "Signaler et bloquer", {
      id: cardmarket,
      reason: "spam",
      block: true,
    });
    check(
      (await ids(bob, "", "Après blocage")).includes(cardmarket),
      false,
      "Un joueur bloqué disparaît du Marché",
    );
    check(
      (await ids(chloe, "", "Côté bloqué")).includes(ebay),
      false,
      "Et le bloqué ne voit plus le Marché de l'autre",
    );

    // Retrait par le vendeur, puis suppression du compte.
    await expect(bob, market + "/remove", 200, "Retirer", { id: ebay });
    await expect(bob, market + "/" + ebay, 404, "Retirée");
    await asOwner(() =>
      db.query("DELETE FROM myvault.users WHERE id = $1", [alice.id]),
    );
    check(
      await asOwner(async () => [
        Number(
          (
            await db.query(
              "SELECT count(*) n FROM myvault.listings WHERE seller_id = $1",
              [alice.id],
            )
          ).rows[0].n,
        ),
        Number(
          (
            await db.query(
              "SELECT count(*) n FROM myvault.content_reports WHERE kind = 'listing'",
            )
          ).rows[0].n,
        ),
      ]),
      [0, 1],
      "Compte supprimé : ses annonces et les signalements qui le visent partent",
    );

    console.log(
      `PASS: Marché — ${checks} vérifications (liens, photos, filtres, vente, blocage et modération).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
