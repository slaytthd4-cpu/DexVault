// Publications (migration 018) : HTTP, droits PostgreSQL et modération,
// avec le rôle applicatif de production et des comptes fictifs.
// réglages, Suivre, blocage, page publique sans compte. Comptes fictifs.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
const { mac } = require("../server/security.cjs");
const { readPhotos } = require("../server/post-photos.cjs");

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
      "031_envoyer_post.sql",
      "033_publications_profil.sql",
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
    const posts = "community/posts";
    const view = (player, id, label) =>
      expect(player, posts + "/" + id, 200, label).then((data) => data.post);
    const list = (player, query, label) =>
      expect(player, posts + query, 200, label).then((data) =>
        data.items.map((post) => post.id),
      );
    const create = (player, body, label) =>
      expect(player, posts + "/create", 201, label, body).then(
        (data) => data.id,
      );
    const report = (player, id, kind, status, label, block = false) =>
      expect(player, posts + "/report", status, label, {
        id,
        kind,
        reason: "spam",
        block,
      });
    const settings = (player, visibility, bio = "") =>
      expect(player, "players/settings", 200, "Réglages du profil", {
        bio,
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
    await expect(alice, "players/follow", 200, "Alice suit Bob", {
      handle: bob.handle,
    });
    await expect(bob, "players/follow", 200, "Bob la suit en retour", {
      handle: alice.handle,
    });
    await settings(alice, "players");
    await settings(chloe, "players");
    await expect(unknown, posts, 401, "Fil réservé aux joueurs connectés");
    await expect(nora, posts, 403, "Fil réservé aux comptes de test");
    await expect(
      nora,
      posts + "/create",
      403,
      "Publication réservée aux comptes de test",
      {
        kind: "text",
        body: "Hors test",
      },
    );

    // JPEG de 12 × 8 pixels avec un nom d'appareil fictif dans les métadonnées.
    const jpeg =
      "/9j/4AAQSkZJRgABAQAAAQABAAD/4QA2RXhpZgAATU0AKgAAAAgAAQEPAAIAAAAUAAAAGgAAAABURVNULVBSSVZBVEUtQ0FNRVJBAP/bAEMACAYGBwYFCAcHBwkJCAoMFA0MCwsMGRITDxQdGh8eHRocHCAkLicgIiwjHBwoNyksMDE0NDQfJzk9ODI8LjM0Mv/bAEMBCQkJDAsMGA0NGDIhHCEyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMv/AABEIAAgADAMBIgACEQEDEQH/xAAVAAEBAAAAAAAAAAAAAAAAAAAABv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AowAY3f/Z";
    const photo = "data:image/jpeg;base64," + jpeg;
    // Safari (iPhone) : intervalle de reprise (DRI), marqueurs RST dans les
    // données et octets de remplissage 0xFF sont acceptés ; un autre marqueur
    // au milieu des données reste refusé.
    {
      const raw = Buffer.from(jpeg, "base64");
      const sos = raw.indexOf(Buffer.from([0xff, 0xda]));
      const data = sos + 2 + raw.readUInt16BE(sos + 2) + 2;
      const safari = Buffer.concat([
        raw.subarray(0, sos),
        Buffer.from([0xff, 0xff, 0xdd, 0, 4, 0, 1]),
        raw.subarray(sos, data),
        Buffer.from([0xff, 0xd0]),
        raw.subarray(data),
      ]);
      const [clean] = readPhotos([
        "data:image/jpeg;base64," + safari.toString("base64"),
      ]);
      check(
        clean.includes(Buffer.from([0xff, 0xdd, 0, 4])),
        true,
        "Une photo de Safari avec intervalle de reprise est acceptée",
      );
      check(
        clean.includes("TEST-PRIVATE-CAMERA"),
        false,
        "Les métadonnées de la photo de Safari sont retirées",
      );
      const stray = Buffer.concat([
        raw.subarray(0, data),
        Buffer.from([0xff, 0xd8]),
        raw.subarray(data),
      ]);
      check(
        (() => {
          try {
            readPhotos(["data:image/jpeg;base64," + stray.toString("base64")]);
            return "acceptée";
          } catch {
            return "refusée";
          }
        })(),
        "refusée",
        "Un marqueur inconnu dans les données de la photo est refusé",
      );
    }
    const pick = await create(
      bob,
      {
        kind: "catch",
        body: "Ma prise du jour #Dracaufeu #dracaufeu",
        cardIds: ["sv03.5-199"],
        photos: [photo],
      },
      "Bob publie volontairement avec une collection privée",
    );
    const pickData = await view(alice, pick, "L'amie de Bob voit sa prise");
    const sharedUrl = "/?vue=communaute&post=" + pick;
    const sharedPage = await unknown.request(sharedUrl);
    check(
      [sharedPage.status, sharedPage.headers.get("location")],
      [302, "/connexion?post=" + pick],
      "Un lien partagé garde la publication après connexion",
    );
    check(
      (await sharedPage.text()).includes(pickData.body),
      false,
      "Le lien ne dévoile pas le contenu avant la connexion",
    );
    check(
      pickData.cards,
      ["sv03.5-199"],
      "La carte garde son identifiant de catalogue",
    );
    check(
      pickData.hashtags,
      ["dracaufeu"],
      "Le hashtag répété n'apparaît qu'une fois",
    );
    check(pickData.photoCount, 1, "La prise indique une photo");
    check(
      (await alice.call("players/bob")).data.collection,
      null,
      "La collection privée de Bob reste protégée",
    );
    await expect(
      chloe,
      posts + "/" + pick,
      404,
      "L'inconnue ne peut pas ouvrir le lien",
    );
    await expect(
      chloe,
      posts + "/" + pick + "/replies",
      404,
      "Les réponses du post privé restent inaccessibles",
    );
    check(
      await list(chloe, "?tag=dracaufeu", "Fil du hashtag pour une inconnue"),
      [],
      "Le hashtag ne révèle pas le post privé",
    );
    check(
      (await asPlayer(chloe, "SELECT myvault.post_detail($1) AS post", [pick]))
        .rows[0].post,
      null,
      "PostgreSQL applique aussi la visibilité",
    );
    await sqlRefused(
      chloe,
      "SELECT myvault.post_like($1,true)",
      [pick],
      "PostgreSQL interdit d'aimer un post invisible",
    );
    await report(
      chloe,
      pick,
      "post",
      404,
      "On ne signale pas un post invisible",
    );
    await report(bob, pick, "post", 404, "On ne signale pas son propre post");

    const photoPath = "/api/" + posts + "/" + pick + "/photo/1";
    for (const [player, status] of [
      [unknown, 401],
      [nora, 403],
      [chloe, 404],
    ]) {
      const response = await player.request(photoPath);
      check(
        response.status,
        status,
        "La photo suit les droits de lecture du post",
      );
      await response.arrayBuffer();
    }
    const photoResponse = await alice.request(photoPath);
    check(photoResponse.status, 200, "L'amie ouvre la photo");
    check(
      photoResponse.headers.get("content-type"),
      "image/jpeg",
      "La photo est un JPEG",
    );
    check(
      /no-store/.test(photoResponse.headers.get("cache-control")),
      true,
      "La photo ne reste pas en cache",
    );
    const bytes = Buffer.from(await photoResponse.arrayBuffer());
    check(
      bytes.subarray(0, 2).toString("hex"),
      "ffd8",
      "L'image nettoyée garde son en-tête JPEG",
    );
    check(
      bytes.includes("TEST-PRIVATE-CAMERA"),
      false,
      "Le nom de l'appareil a été retiré",
    );
    const unfoundPhoto = await alice.request(photoPath.replace(/1$/, "2"));
    check(unfoundPhoto.status, 404, "Photo absente");
    await unfoundPhoto.arrayBuffer();

    for (const [body, label] of [
      [
        { kind: "text", body: "Va sur https://exemple.test" },
        "Lien externe refusé",
      ],
      [{ kind: "text", body: "Écris à essai@example.test" }, "E-mail refusé"],
      [
        { kind: "text", body: "Appelle-moi au 06 01 02 03 04" },
        "Téléphone refusé",
      ],
      [{ kind: "text", body: "x".repeat(1001) }, "Texte trop long refusé"],
      [{ kind: "catch", cardIds: ["absente-000"] }, "Carte inconnue refusée"],
      [
        {
          kind: "booster",
          cardIds: ["sv03.5-199"],
          featuredCardId: "sv01-001",
        },
        "La meilleure prise doit faire partie des cartes jointes",
      ],
      [
        { kind: "poll", body: "On vote ?", options: ["Oui"] },
        "Sondage avec un seul choix refusé",
      ],
      [
        { kind: "poll", body: "On vote ?", options: ["www.exemple.fr", "Non"] },
        "Lien refusé dans les choix",
      ],
      [
        { kind: "text", body: "Une photo", photos: [photo, photo, photo] },
        "Troisième photo refusée",
      ],
      [
        {
          kind: "text",
          body: "Une photo",
          photos: ["data:image/jpeg;base64,SGVsbG8="],
        },
        "Faux JPEG refusé",
      ],
    ])
      await expect(bob, posts + "/create", 400, label, body);

    const poll = await create(
      chloe,
      {
        kind: "poll",
        body: "Ton Pokémon préféré ? #Dracaufeu",
        options: ["Pikachu", "Dracaufeu"],
      },
      "Sondage de Chloé",
    );
    check(
      await list(alice, "", "Pour toi"),
      [poll, pick],
      "Publications les plus récentes d'abord",
    );
    check(
      await list(alice, "?scope=following", "Abonnements"),
      [pick],
      "Une amie voit les posts de ses amis",
    );
    await expect(alice, "players/follow", 200, "Alice suit Chloé", {
      id: chloe.id,
    });
    await expect(alice, "players/follow", 200, "Alice suit aussi son ami Bob", {
      id: bob.id,
    });
    check(
      await list(alice, "?scope=following", "Abonnements avec suivi"),
      [poll, pick],
      "Suivis et amis apparaissent une fois",
    );
    check(
      await list(
        alice,
        "?scope=author&author=" + bob.id,
        "Publications du profil",
      ),
      [pick],
      "Le profil connecté liste les publications",
    );
    check(
      await list(
        chloe,
        "?scope=author&author=" + bob.id,
        "Publications d'un profil privé",
      ),
      [],
      "Le filtre par auteur ne contourne pas la confidentialité",
    );
    // Compteur « Publications » du haut du profil (migration 033).
    check(
      (
        await expect(
          alice,
          posts + "/count?author=" + bob.id,
          200,
          "Nombre de publications",
        )
      ).count,
      1,
      "Le compteur compte les publications visibles du profil",
    );
    check(
      (
        await expect(
          chloe,
          posts + "/count?author=" + bob.id,
          200,
          "Nombre de publications d'un profil privé",
        )
      ).count,
      0,
      "Le compteur ne contourne pas la confidentialité",
    );
    await expect(
      alice,
      posts + "/count?author=pas-un-joueur",
      400,
      "Compteur pour un joueur inconnu",
    );
    check(
      await list(alice, "?tag=dracaufeu", "Publications du hashtag"),
      [poll, pick],
      "Le hashtag liste les publications visibles",
    );

    await expect(
      alice,
      "profile",
      200,
      "Alice ouvre sa collection à ses amis",
      {
        displayName: "Alice",
        handle: "alice",
        avatarCardId: null,
        visibility: "friends",
        showValue: false,
      },
    );
    const {
      rows: [activity],
    } = await asPlayer(
      alice,
      `INSERT INTO myvault.activities(user_id,kind,key,data)
      VALUES ($1,'cards','cards:2026-12-04','{"count":3,"cards":["sv01-001"]}') RETURNING id`,
      [alice.id],
    );
    const oldFeed = await expect(
      bob,
      "community/feed",
      200,
      "Le fil Amis garde son adresse",
    );
    check(
      oldFeed.items.some((item) => item.id === activity.id),
      true,
      "La nouveauté automatique reste dans Amis",
    );
    check(
      (await list(bob, "", "Pour toi après ajout de cartes")).includes(
        activity.id,
      ),
      false,
      "La nouveauté est absente de Pour toi",
    );
    check(
      (
        await list(bob, "?scope=following", "Abonnements après ajout de cartes")
      ).includes(activity.id),
      false,
      "La nouveauté est absente d'Abonnements",
    );

    await settings(bob, "players");
    const booster = await create(
      bob,
      {
        kind: "booster",
        body: "J'ai ouvert un booster",
        cardIds: ["sv01-001", "sv03.5-199"],
        featuredCardId: "sv03.5-199",
      },
      "Bob raconte son ouverture",
    );
    check(
      (await view(chloe, booster, "Le profil de Bob est visible des joueurs"))
        .highlightCardId,
      "sv03.5-199",
      "La meilleure prise est mise en avant",
    );

    const like = (player, id, liked, status = 200) =>
      expect(player, posts + "/like", status, "Action J’aime", { id, liked });
    await like(alice, booster, true);
    await like(alice, booster, true);
    let post = await view(alice, booster, "Publication aimée");
    check(
      [post.liked, post.likes],
      [true, 1],
      "Un seul J’aime, même après un second envoi",
    );
    await like(alice, booster, false);
    post = await view(alice, booster, "J’aime retiré");
    check([post.liked, post.likes], [false, 0], "Le compteur suit le retrait");

    const reply = (player, id, body, status = 201) =>
      expect(player, posts + "/reply", status, "Action Répondre", { id, body });
    await reply(chloe, booster, "Écris-moi à essai@example.test", 400);
    const replyId = (await reply(chloe, booster, "Jolie prise !")).id;
    const replies = () =>
      expect(
        alice,
        posts + "/" + booster + "/replies",
        200,
        "Réponses du booster",
      );
    check(
      (await replies()).items.map((item) => item.id),
      [replyId],
      "La réponse est attachée à la publication",
    );
    check(
      (await view(alice, booster, "Voir le nombre de réponses")).replies,
      1,
      "Une réponse visible",
    );
    await expect(
      alice,
      posts + "/remove-reply",
      404,
      "On ne retire pas la réponse d'un autre",
      { id: replyId },
    );

    const vote = (player, choice, status = 200) =>
      expect(player, posts + "/vote", status, "Action Voter", {
        id: poll,
        choice,
      });
    let pollData = (await view(alice, poll, "Sondage avant le vote")).poll;
    check(pollData.showResults, false, "Résultats masqués avant de voter");
    check(
      pollData.options.every((option) => option.votes == null),
      true,
      "Aucun vote transmis avant de voter",
    );
    await vote(alice, 5, 400);
    await vote(alice, 1);
    await vote(alice, 1);
    await vote(alice, 2, 409);
    pollData = (await view(alice, poll, "Sondage après le vote")).poll;
    check(
      [
        pollData.myVote,
        pollData.showResults,
        pollData.options.map((option) => option.votes),
      ],
      [1, true, [1, 0]],
      "Un seul vote enregistré et résultats affichés",
    );
    const ends =
      new Date(pollData.closesAt).getTime() -
      new Date(
        (await view(alice, poll, "Date de départ du sondage")).createdAt,
      ).getTime();
    check(ends, 7 * 24 * 60 * 60 * 1000, "Sondage ouvert pendant sept jours");
    await asOwner(() =>
      db.query(
        "UPDATE myvault.posts SET created_at=now()-interval '8 days' WHERE id=$1",
        [poll],
      ),
    );
    pollData = (await view(bob, poll, "Sondage expiré visible sans vote")).poll;
    check(
      [
        pollData.closed,
        pollData.showResults,
        pollData.options.map((option) => option.votes),
      ],
      [true, true, [1, 0]],
      "Le sondage fermé montre ses résultats",
    );
    await sqlRefused(
      bob,
      "SELECT myvault.post_vote($1,2)",
      [poll],
      "PostgreSQL refuse un vote après la fermeture",
    );

    // Un signalement garde une copie, apparaît pour le modérateur, et peut
    // masquer une réponse sans retirer la publication qui la contient.
    check(
      (await report(alice, replyId, "reply", 200, "Signalement d'une réponse"))
        .status,
      "reported",
      "Réponse signalée",
    );
    check(
      (await report(alice, replyId, "reply", 200, "Tentative en double"))
        .status,
      "already",
      "Un signalement par joueur et par contenu",
    );
    await expect(
      alice,
      "moderation",
      403,
      "Le joueur ne lit pas la file de modération",
    );
    const queue = () =>
      expect(moderator, "moderation", 200, "File du modérateur").then(
        (data) => data.reports,
      );
    const queuedReport = async (kind, author) => {
      const report = (await queue()).find(
        (entry) => entry.kind === kind && entry.reported?.id === author.id,
      );
      assert.ok(report, `Signalement ${kind} de ${author.handle} reçu`);
      return report;
    };
    const decide = (entry, decision, reason) =>
      expect(moderator, "moderation/decide", 200, "Traiter le signalement", {
        id: entry.id,
        kind: entry.kind,
        decision,
        reason,
      });
    const replyReport = await queuedReport("reply", chloe);
    check(
      [replyReport.kind, replyReport.excerpt],
      ["reply", "Jolie prise !"],
      "La copie de la réponse figure dans Modération",
    );
    check(
      mails.filter(
        (m) =>
          m.report.kind === "reply" && m.report.excerpt === "Jolie prise !",
      ).length,
      1,
      "Un seul e-mail de signalement",
    );
    await decide(replyReport, "hide");
    check((await replies()).items, [], "Réponse masquée dans la discussion");
    check(
      (await view(alice, booster, "Le booster reste visible")).replies,
      0,
      "Le compteur exclut la réponse masquée",
    );

    const alicePost = await create(
      alice,
      { kind: "text", body: "Mon premier post" },
      "Publication de texte",
    );
    await like(chloe, alicePost, true);
    await like(alice, poll, true);
    await report(
      alice,
      poll,
      "post",
      200,
      "Signalement et blocage en une action",
      true,
    );
    await expect(
      chloe,
      posts + "/" + alicePost,
      404,
      "Le joueur bloqué ne voit plus le post",
    );
    await expect(
      alice,
      posts + "/" + poll,
      404,
      "Le blocage fonctionne dans les deux sens",
    );
    check(
      (await view(alice, alicePost, "Post après blocage")).likes,
      0,
      "Les J’aime du compte bloqué disparaissent du compteur",
    );
    check(
      (
        await list(alice, "?tag=dracaufeu", "Fil du hashtag après blocage")
      ).includes(poll),
      false,
      "Le hashtag respecte le blocage",
    );
    check(
      (
        await list(alice, "?scope=following", "Abonnements après blocage")
      ).includes(poll),
      false,
      "Abonnements respecte le blocage",
    );
    await like(chloe, alicePost, true, 404);
    const pollReport = await queuedReport("post", chloe);
    check(pollReport.kind, "post", "Signalement du sondage reçu");
    const activePoll = await create(
      bob,
      { kind: "poll", body: "On rejoue ?", options: ["Oui", "Demain"] },
      "Un autre sondage reste ouvert",
    );
    await decide(pollReport, "suspend", "Essai de suspension");
    await expect(
      bob,
      posts + "/" + poll,
      404,
      "Le post suspendu disparaît aussi pour un tiers",
    );
    await expect(
      chloe,
      posts + "/create",
      403,
      "Un compte suspendu ne peut plus publier",
      { kind: "text", body: "Non autorisé" },
    );
    await reply(chloe, booster, "Non autorisé", 403);
    await like(chloe, booster, true, 403);
    await sqlRefused(
      chloe,
      "SELECT myvault.post_like($1,true)",
      [booster],
      "PostgreSQL refuse un J'aime d'un compte suspendu",
    );
    await sqlRefused(
      chloe,
      "SELECT myvault.post_vote($1,2)",
      [activePoll],
      "PostgreSQL refuse un vote d'un compte suspendu",
    );
    await sqlRefused(
      chloe,
      "SELECT myvault.post_reply($1,'Non autorisé')",
      [booster],
      "PostgreSQL refuse une réponse d'un compte suspendu",
    );

    await expect(
      alice,
      posts + "/remove",
      404,
      "On ne retire pas le post d'un autre",
      { id: pick },
    );
    await report(
      alice,
      pick,
      "post",
      200,
      "Signalement d'une prise avec photo",
    );
    const photoReport = await queuedReport("post", bob);
    check(photoReport.kind, "post", "Signalement de la prise reçu");
    const reportPhotoPath = `/api/moderation/reports/${photoReport.id}/photo/1`;
    check(
      photoReport.photos,
      [reportPhotoPath],
      "La file donne accès à la photo signalée",
    );
    const moderatorPhoto = async () => {
      const response = await moderator.request(reportPhotoPath);
      check(
        response.status,
        200,
        "Le modérateur peut consulter la photo signalée",
      );
      return Buffer.from(await response.arrayBuffer());
    };
    check(
      (await moderatorPhoto()).equals(bytes),
      true,
      "La photo signalée correspond à la prise",
    );
    check(
      (
        await asPlayer(
          alice,
          "SELECT myvault.post_report_photo($1,1) AS bytes",
          [photoReport.id],
        )
      ).rows[0].bytes,
      null,
      "PostgreSQL réserve la copie de la photo au modérateur",
    );
    const regularReportPhoto = await alice.request(reportPhotoPath);
    check(
      regularReportPhoto.status,
      403,
      "Un joueur ordinaire ne reçoit pas la copie signalée",
    );
    await regularReportPhoto.arrayBuffer();
    await expect(
      bob,
      posts + "/remove",
      200,
      "L'auteur retire sa publication",
      { id: pick },
    );
    await expect(
      alice,
      posts + "/" + pick,
      404,
      "La prise n'est plus accessible",
    );
    const removedPhoto = await alice.request(photoPath);
    check(removedPhoto.status, 404, "La photo retirée disparaît avec sa prise");
    await removedPhoto.arrayBuffer();
    check(
      (await moderatorPhoto()).equals(bytes),
      true,
      "La copie signalée reste visible au modérateur",
    );

    await settings(bob, "public", "Une bio de test");
    const page = await unknown.request("/@bob");
    check(
      page.status,
      200,
      "Un visiteur peut ouvrir le profil que Bob a rendu public",
    );
    check(
      (await page.text()).includes("Une bio de test"),
      true,
      "La page publique montre la bio",
    );
    await report(
      alice,
      bob.id,
      "profile",
      200,
      "Signaler un profil depuis son menu",
    );
    const profileReport = await queuedReport("profile", bob);
    check(profileReport.kind, "profile", "Signalement du profil reçu");
    await decide(profileReport, "hide");
    await expect(
      alice,
      "players/bob",
      404,
      "Le profil masqué disparaît dans l'appli",
    );
    const hiddenPage = await unknown.request("/@bob");
    check(
      hiddenPage.status,
      302,
      "Le profil masqué disparaît de sa page publique",
    );
    check(
      (await hiddenPage.text()).includes("Une bio de test"),
      false,
      "Le visiteur ne reçoit plus la bio",
    );

    await expect(
      bob,
      "auth/delete-account",
      200,
      "L'auteur supprime son compte",
      { password, confirm: true },
    );
    const deleted = await asOwner(() =>
      db.query(
        `SELECT
        (SELECT count(*)::int FROM myvault.posts WHERE author_id=$1) AS posts,
        (SELECT count(*)::int FROM myvault.content_reports WHERE id=ANY($2::uuid[])) AS reports`,
        [bob.id, [photoReport.id, profileReport.id]],
      ),
    );
    check(
      deleted.rows[0],
      { posts: 0, reports: 0 },
      "La suppression du compte efface ses posts et les copies signalées",
    );

    // Des publications à la même seconde doivent rester paginées sans doublon.
    await asOwner(() =>
      db.query(
        `INSERT INTO myvault.posts(author_id,kind,body,cards,hashtags,options,created_at)
      SELECT $1,'text','Publication ' || num,'{}','{}','{}','2026-01-01T10:00:00Z'::timestamptz
      FROM generate_series(1,21) AS num`,
        [alice.id],
      ),
    );
    const authorFilter = posts + "?scope=author&author=" + alice.id;
    const firstPage = await expect(
      alice,
      authorFilter,
      200,
      "Première page du profil",
    );
    check(firstPage.items.length, 20, "Vingt publications par page");
    check(
      (
        await expect(
          alice,
          posts + "/count?author=" + alice.id,
          200,
          "Compteur",
        )
      ).count,
      22,
      "Le compteur va au-delà d'une page",
    );
    check(
      typeof firstPage.next,
      "string",
      "La première page fournit un curseur",
    );
    const secondPage = await expect(
      alice,
      authorFilter + "&before=" + encodeURIComponent(firstPage.next),
      200,
      "Page suivante du profil",
    );
    check(
      [secondPage.items.length, secondPage.next],
      [2, null],
      "Dernière page du profil",
    );
    check(
      new Set([...firstPage.items, ...secondPage.items].map((item) => item.id))
        .size,
      22,
      "Chaque publication apparaît une seule fois",
    );

    await db.query(
      "UPDATE myvault_auth.rate_limits SET hits=20 WHERE bucket=$1",
      ["posts-create:" + mac(config.secret, alice.id)],
    );
    await expect(
      alice,
      posts + "/create",
      429,
      "La limite de publications par heure est active",
      {
        kind: "text",
        body: "Encore une publication",
      },
    );

    console.log(
      `PASS: publications — ${checks} vérifications (fils, confidentialité, photos, votes, blocage et modération).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
