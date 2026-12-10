// Messagerie (migration 015, /api/messages) avec une base comme chez
// alwaysdata : conversations, demandes, réglage, blocage, signalement.
// Comptes fictifs, aucun e-mail envoyé.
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
    // c'est lui qui possède les tables et applique les migrations 4 à 15.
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
    const mails = [];
    const config = {
      origin: "http://127.0.0.1",
      secret: "e".repeat(64),
      reportEmail: "proprio@example.test",
      // Les e-mails de confirmation d'inscription sont ignorés ici.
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
        // Beaucoup d'inscriptions depuis la même adresse : on remet le
        // compteur à zéro (seulement dans ce test).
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

    const asOwner = async (fn) => {
      await db.exec("RESET ROLE");
      try {
        return await fn();
      } finally {
        await db.exec("SET ROLE myvault_authapp");
      }
    };
    // Requête SQL directe au nom d'un joueur (sans passer par le site).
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
    const inbox = (p) => p.call("messages").then((r) => r.data);
    const unread = (p) => p.call("messages/unread").then((r) => r.data);
    const thread = (p, id, q = "") => p.call("messages/c/" + id + q);

    const alice = await new Player().join("Alice", "alice");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    const dan = await new Player().join("Dan", "dan");
    const eve = await new Player().join("Eve", "eve");
    const nopseudo = await new Player().join("Sans", null);
    await alice.call("players/follow", { handle: "bob" });
    await bob.call("players/follow", { handle: "alice" });

    // Accès et pseudo.
    check(
      (await new Player().call("messages")).status,
      401,
      "Messagerie sans session refusée",
    );
    const noCsrf = new Player();
    noCsrf.cookies = new Map(alice.cookies);
    check(
      (await noCsrf.call("messages/start", { handle: "bob", text: "x" }))
        .status,
      403,
      "Envoi sans jeton anti-CSRF refusé",
    );
    check((await inbox(nopseudo)).handle, false, "Sans pseudo : signalé");
    check(
      (await nopseudo.call("messages/start", { handle: "bob", text: "x" }))
        .status,
      400,
      "Sans pseudo : pas de message",
    );
    check(
      (await alice.call("messages/start", { handle: "sans", text: "x" }))
        .status,
      404,
      "Joueur sans pseudo introuvable",
    );
    check(
      (await alice.call("messages/start", { handle: "alice", text: "x" }))
        .status,
      404,
      "Pas de message à soi-même",
    );

    // Entre amis : conversation ouverte tout de suite.
    let r = await alice.call("messages/target", { handle: "@Bob" });
    check(
      [r.status, r.data.access, r.data.player.handle, r.data.conversationId],
      [200, "open", "bob", null],
      "Ami : accès direct",
    );
    r = await alice.call("messages/start", {
      handle: "bob",
      text: "  Salut Bob ! 👋  ",
    });
    check(r.status, 200, "Premier message à un ami");
    const ab = r.data.conversationId;
    check(r.data.message.text, "Salut Bob ! 👋", "Texte nettoyé");
    check(
      (await alice.call("messages/target", { id: bob.id })).data.conversationId,
      ab,
      "Conversation retrouvée par identifiant",
    );
    let box = await inbox(bob);
    check(
      [
        box.conversations.length,
        box.conversations[0].status,
        box.conversations[0].unread,
        box.unread,
        box.requests,
      ],
      [1, "open", 1, 1, 0],
      "Bob : une conversation non lue",
    );
    check(
      box.conversations[0].player.handle,
      "alice",
      "Bob voit le pseudo d'Alice",
    );
    check(await unread(bob), { unread: 1, requests: 0 }, "Pastille de Bob");
    r = await thread(bob, ab);
    check(
      [r.status, r.data.messages.length, r.data.messages[0].mine, r.data.more],
      [200, 1, false, false],
      "Bob lit la conversation",
    );
    check((await bob.call("messages/read", { id: ab })).status, 200, "Lu");
    check(await unread(bob), { unread: 0, requests: 0 }, "Plus de pastille");
    check(
      (await bob.call("messages/send", { id: ab, cardId: "me06-001" })).status,
      200,
      "Bob envoie une carte",
    );
    r = await thread(alice, ab);
    check(
      r.data.messages.map((m) => [m.mine, m.text, m.cardId]),
      [
        [true, "Salut Bob ! 👋", null],
        [false, "", "me06-001"],
      ],
      "Alice voit les deux messages dans l'ordre",
    );
    const since = r.data.messages[1].at;
    await bob.call("messages/send", { id: ab, text: "Ça va ?" });
    r = await thread(alice, ab, "?after=" + encodeURIComponent(since));
    check(
      r.data.messages.map((m) => m.text),
      ["Ça va ?"],
      "Rafraîchissement : seulement les nouveaux messages",
    );

    // « En ligne » et pastille Échanges (migration 027).
    box = await inbox(alice);
    check(
      [
        box.online.map((p) => p.handle),
        box.conversations[0].online,
        box.conversations[0].hasCard,
        typeof box.conversations[0].seenAt,
      ],
      [["bob"], true, true, "string"],
      "Alice voit Bob en ligne, et la carte de la conversation",
    );
    check(
      (await inbox(chloe)).online,
      [],
      "Chloe (ni abonnée réciproque ni conversation) ne voit personne en ligne",
    );
    // « Montrer quand je suis en ligne » (migration 041) : éteint, on n'est
    // plus vu et on ne voit plus les autres ; rallumé, tout revient.
    check(box.showOnline, true, "En ligne montré par défaut");
    check(
      (await bob.call("messages/settings", { showOnline: false })).data,
      { messagesFrom: "everyone", showOnline: false },
      "Bob cache quand il est en ligne (Qui peut m'écrire inchangé)",
    );
    box = await inbox(alice);
    check(
      [box.online, box.conversations[0].online, box.conversations[0].seenAt],
      [[], false, null],
      "Alice ne voit plus Bob en ligne ni « Vu il y a… »",
    );
    box = await inbox(bob);
    check(
      [box.showOnline, box.online, box.conversations[0].seenAt],
      [false, [], null],
      "Bob, caché, ne voit plus Alice non plus",
    );
    check(
      (await bob.call("messages/settings", { showOnline: "non" })).status,
      400,
      "Réglage En ligne non valide refusé",
    );
    check(
      (await bob.call("messages/settings", {})).status,
      400,
      "Réglage vide refusé",
    );
    await bob.call("messages/settings", { showOnline: true });
    check(
      (await inbox(alice)).online.map((p) => p.handle),
      ["bob"],
      "Rallumé : Alice revoit Bob en ligne",
    );
    check(
      (await asPlayer(chloe, "SELECT user_id FROM myvault.presence")).rows.map(
        (x) => x.user_id,
      ),
      [chloe.id],
      "SQL : chacun ne lit que sa propre présence",
    );
    // Réactions et « Vu » (migration 028).
    const bobMessage = (await thread(alice, ab)).data.messages.find(
      (m) => !m.mine,
    );
    check(
      (await alice.call("messages/react", { id: bobMessage.id, emoji: "❤️" }))
        .status,
      200,
      "Alice réagit ❤️",
    );
    check(
      (await alice.call("messages/react", { id: bobMessage.id, emoji: "🔥" }))
        .data.emoji,
      "🔥",
      "Une seule réaction par joueur : elle est remplacée",
    );
    check(
      (await thread(bob, ab)).data.reactions[bobMessage.id],
      [{ emoji: "🔥", mine: false }],
      "Bob voit la réaction d'Alice",
    );
    check(
      (await thread(alice, ab)).data.reactions[bobMessage.id],
      [{ emoji: "🔥", mine: true }],
      "Alice voit sa réaction",
    );
    check(
      (await alice.call("messages/react", { id: bobMessage.id, emoji: "💩" }))
        .status,
      400,
      "Emoji hors de la liste refusé",
    );
    check(
      (await chloe.call("messages/react", { id: bobMessage.id, emoji: "❤️" }))
        .status,
      403,
      "Pas de réaction hors de sa conversation",
    );
    await sqlRefused(
      chloe,
      "INSERT INTO myvault.message_reactions(message_id,user_id,emoji) VALUES ($1,$2,'❤️')",
      [bobMessage.id, chloe.id],
      "SQL : réaction hors de sa conversation refusée",
    );
    check(
      (await asPlayer(chloe, "SELECT * FROM myvault.message_reactions")).rows
        .length,
      0,
      "SQL : réactions des autres conversations invisibles",
    );
    await alice.call("messages/react", { id: bobMessage.id, emoji: null });
    check((await thread(bob, ab)).data.reactions, {}, "Réaction retirée");
    await bob.call("messages/read", { id: ab });
    const seenBy = (await thread(alice, ab)).data;
    const aliceLast = seenBy.messages.filter((m) => m.mine).pop();
    check(
      new Date(seenBy.seenAt) >= new Date(aliceLast.at),
      true,
      "« Vu » : Alice sait que Bob a lu",
    );
    check(
      (await thread(chloe, ab)).status,
      404,
      "Pas de « Vu » ni de réactions pour une conversation d'autrui",
    );
    await sqlRefused(
      chloe,
      "SELECT myvault.seen_at($1)",
      [alice.id],
      "SQL : présence d'un autre joueur refusée hors du site",
    );

    // « Envoyer à… » une publication (migration 031).
    const created = await alice.call("community/posts/create", {
      kind: "text",
      body: "Ma nouvelle carte préférée",
    });
    check(created.status, 201, "Alice publie dans le Fil");
    const postId = created.data.id;
    const gus = await new Player().join("Gus", "gus");
    const hal = await new Player().join("Hal", "hal");
    await alice.call("players/follow", { handle: "gus" });
    await gus.call("players/follow", { handle: "alice" });
    const shared = await alice.call("messages/share", {
      postId,
      to: [gus.id, hal.id],
      text: "Regarde !",
    });
    check(shared.status, 200, "Alice envoie sa publication à Gus et Hal");
    check(
      shared.data.sent.map((x) => x.id).sort(),
      [gus.id, hal.id].sort(),
      "Envoyée séparément à chacun " + JSON.stringify(shared.data.failed),
    );
    const ag = shared.data.sent.find((x) => x.id === gus.id).conversationId;
    check("notify" in shared.data, false, "Pas de détails internes renvoyés");
    const gusSees = (await thread(gus, ag)).data;
    const got = gusSees.messages[gusSees.messages.length - 1];
    check(
      [got.postId, got.text, got.mine],
      [postId, "Regarde !", false],
      "Gus reçoit la publication avec le message",
    );
    check(
      [
        gusSees.posts[postId].author.handle,
        gusSees.posts[postId].body,
        gusSees.posts[postId].kind,
      ],
      ["alice", "Ma nouvelle carte préférée", "text"],
      "Gus voit l'aperçu de la publication",
    );
    const halConversation = shared.data.sent.find(
      (x) => x.id === hal.id,
    ).conversationId;
    check(
      (await thread(hal, halConversation)).data.posts,
      { [postId]: null },
      "Hal ne voit pas la publication d'un profil privé (pas abonnée)",
    );
    check(
      (await thread(alice, halConversation)).data.posts[postId].body,
      "Ma nouvelle carte préférée",
      "Alice voit sa propre publication envoyée",
    );
    check(
      (await inbox(gus)).conversations.find((c) => c.id === ag).last.text,
      "Regarde !",
      "Dernier message dans la liste de Gus",
    );
    const bare = await alice.call("messages/share", { postId, to: [gus.id] });
    check(bare.status, 200, "Message facultatif");
    check(
      (await thread(gus, ag)).data.messages.pop().text,
      "",
      "Publication seule, sans texte",
    );
    for (const [body, status, label] of [
      [{ postId: "x", to: [gus.id] }, 400, "Publication non valide refusée"],
      [{ postId, to: [] }, 400, "Personne de choisi"],
      [{ postId, to: [alice.id] }, 400, "Pas à soi-même"],
      [{ postId, to: ["pas-un-id"] }, 400, "Joueur non valide refusé"],
      [
        { postId, to: Array.from({ length: 16 }, () => crypto.randomUUID()) },
        400,
        "15 joueurs au plus",
      ],
      [
        { postId: crypto.randomUUID(), to: [gus.id] },
        404,
        "Publication inexistante refusée",
      ],
      [{ postId, to: [gus.id], text: "www.arnaque.com" }, 400, "Lien refusé"],
    ])
      check((await alice.call("messages/share", body)).status, status, label);
    check(
      (await hal.call("messages/share", { postId, to: [gus.id] })).status,
      404,
      "On n'envoie pas une publication qu'on ne voit pas",
    );
    await alice.call("messages/send", { id: ag, text: "Et ça ?", postId });
    check(
      (await thread(gus, ag)).data.messages.pop().postId,
      null,
      "Un message ordinaire ne peut pas porter de publication",
    );
    check(
      (await alice.call("community/posts/remove", { id: postId })).status,
      200,
      "Alice retire sa publication",
    );
    check(
      (await thread(gus, ag)).data.posts[postId],
      null,
      "Publication retirée : plus disponible dans la conversation",
    );

    // Forme des messages.
    for (const [body, label] of [
      [{ id: ab, text: "   " }, "Message vide refusé"],
      [{ id: ab, text: "x".repeat(1001) }, "Message trop long refusé"],
      [{ id: ab, text: "Regarde www.arnaque.com" }, "Lien www refusé"],
      [{ id: ab, text: "https://exemple.net/x" }, "Lien https refusé"],
      [{ id: ab, text: "rejoins discord.gg/abc" }, "Lien discord refusé"],
      [{ id: ab, cardId: "../x" }, "Carte non valide refusée"],
      [{ id: ab, text: 42 }, "Texte non valide refusé"],
      [{ id: "pas-un-id", text: "x" }, "Conversation non valide refusée"],
    ])
      check((await alice.call("messages/send", body)).status, 400, label);
    check(
      (await alice.call("messages/send", { id: ab, text: "Je suis prêt. A+" }))
        .status,
      200,
      "Phrase avec un point accepté",
    );
    check(
      (
        await alice.call("messages/send", {
          id: ab,
          text: "Merci.ca marche, a+.to",
        })
      ).status,
      200,
      "Points collés à un mot acceptés",
    );

    // Inconnu : demande de message.
    r = await chloe.call("messages/target", { handle: "alice" });
    check(r.data.access, "request", "Inconnue : demande");
    r = await chloe.call("messages/start", {
      handle: "alice",
      text: "Bonjour, tu échanges ?",
    });
    check(r.status, 200, "Demande envoyée");
    const ca = r.data.conversationId;
    check(
      (await inbox(chloe)).conversations[0].status,
      "sent",
      "Chloe : en attente",
    );
    box = await inbox(alice);
    check(
      [
        box.requests,
        box.unread,
        box.conversations.find((c) => c.id === ca).status,
      ],
      [1, 0, "received"],
      "Alice : une demande (pas comptée comme message non lu)",
    );
    check(
      (await chloe.call("messages/send", { id: ca, text: "Allô ?" })).status,
      409,
      "Un seul message tant que la demande n'est pas acceptée",
    );
    check(
      (await chloe.call("messages/start", { handle: "alice", text: "Allô ?" }))
        .status,
      409,
      "Pas de deuxième demande par « Nouveau message »",
    );
    check(
      (await alice.call("messages/accept", { id: ca })).status,
      200,
      "Acceptée",
    );
    check(
      (await inbox(chloe)).conversations[0].status,
      "open",
      "Chloe : ouverte",
    );
    check(
      (await chloe.call("messages/send", { id: ca, text: "Merci !" })).status,
      200,
      "Chloe peut répondre après acceptation",
    );

    // Signalement.
    r = await thread(alice, ca);
    const fromChloe = r.data.messages.find((m) => !m.mine);
    const mine = r.data.messages.find((m) => m.mine) || null;
    check(
      (
        await alice.call("messages/report", {
          messageId: fromChloe.id,
          reason: "nimporte",
        })
      ).status,
      400,
      "Motif obligatoire",
    );
    r = await alice.call("messages/report", {
      messageId: fromChloe.id,
      reason: "arnaque",
    });
    check(
      [r.status, r.data.status, r.data.alert],
      [200, "reported", undefined],
      "Signalement enregistré (détails non renvoyés)",
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    check(
      [
        mails.length,
        mails[0]?.to,
        mails[0]?.purpose,
        mails[0]?.report.reason,
        mails[0]?.report.reported.handle,
        mails[0]?.report.reporter.handle,
        mails[0]?.report.excerpt,
      ],
      [
        1,
        "proprio@example.test",
        "report",
        "Arnaque",
        "chloe",
        "alice",
        "Bonjour, tu échanges ?",
      ],
      "E-mail au propriétaire",
    );
    r = await alice.call("messages/report", {
      messageId: fromChloe.id,
      reason: "spam",
    });
    check(r.data.status, "already", "Pas de double signalement");
    check(mails.length, 1, "Pas de second e-mail");
    const own = (await thread(chloe, ca)).data.messages.find((m) => m.mine);
    check(
      (
        await chloe.call("messages/report", {
          messageId: own.id,
          reason: "spam",
        })
      ).status,
      404,
      "On ne signale pas son propre message",
    );
    check(
      (
        await dan.call("messages/report", {
          messageId: fromChloe.id,
          reason: "spam",
        })
      ).status,
      404,
      "On ne signale pas un message d'une autre conversation",
    );
    check(
      (
        await asPlayer(
          chloe,
          "SELECT count(*)::int AS n FROM myvault.message_reports",
        )
      ).rows[0].n,
      0,
      "La personne signalée ne voit pas le signalement",
    );
    void mine;

    // Isolement : Dan ne voit rien des conversations des autres.
    check(
      (await thread(dan, ab)).status,
      404,
      "Conversation d'autrui : introuvable",
    );
    check(
      (await dan.call("messages/send", { id: ab, text: "intrus" })).status,
      404,
      "Envoi dans la conversation d'autrui refusé",
    );
    check(
      (await dan.call("messages/accept", { id: ab })).status,
      404,
      "Pas d'acceptation à la place d'un autre",
    );
    check(
      (await asPlayer(dan, "SELECT count(*)::int AS n FROM myvault.messages"))
        .rows[0].n,
      0,
      "SQL direct : aucun message d'autrui lisible",
    );
    check(
      (
        await asPlayer(
          dan,
          "SELECT count(*)::int AS n FROM myvault.conversations",
        )
      ).rows[0].n,
      0,
      "SQL direct : aucune conversation d'autrui lisible",
    );
    await sqlRefused(
      dan,
      "INSERT INTO myvault.messages(conversation_id,sender_id,body) VALUES ($1,$2,'x')",
      [ab, dan.id],
      "SQL direct : pas de message dans une conversation d'autrui",
    );
    await sqlRefused(
      dan,
      "INSERT INTO myvault.messages(conversation_id,sender_id,body) VALUES ($1,$2,'x')",
      [ab, alice.id],
      "SQL direct : pas de message au nom d'un autre",
    );
    await sqlRefused(
      dan,
      "INSERT INTO myvault.conversations(user_a,user_b,started_by) VALUES ($1,$2,$1)",
      [
        alice.id < bob.id ? alice.id : bob.id,
        alice.id < bob.id ? bob.id : alice.id,
      ],
      "SQL direct : pas de conversation entre deux autres joueurs",
    );
    await sqlRefused(
      dan,
      "INSERT INTO myvault.conversation_members(conversation_id,user_id,accepted) VALUES ($1,$2,true)",
      [ca, dan.id],
      "SQL direct : pas d'entrée dans une conversation d'autrui",
    );
    await sqlRefused(
      chloe,
      "UPDATE myvault.messages SET body='modifié'",
      [],
      "SQL direct : un message envoyé ne se modifie pas",
    );
    check(
      (await asPlayer(dan, "SELECT * FROM myvault.my_conversations(NULL)")).rows
        .length,
      0,
      "Fonction de lecture : rien d'autrui",
    );

    // « Qui peut m'écrire ? »
    check(
      (await alice.call("messages/settings", { messagesFrom: "partout" }))
        .status,
      400,
      "Réglage non valide refusé",
    );
    check(
      (await alice.call("messages/settings", { messagesFrom: "friends" })).data
        .messagesFrom,
      "friends",
      "Alice : mes amis seulement",
    );
    check((await inbox(alice)).messagesFrom, "friends", "Réglage relu");
    check(
      (await dan.call("messages/target", { handle: "alice" })).data.access,
      "refused",
      "Inconnu : refusé (amis seulement)",
    );
    check(
      (await dan.call("messages/start", { handle: "alice", text: "Yo" }))
        .status,
      403,
      "Inconnu : envoi refusé (amis seulement)",
    );
    check(
      (await bob.call("messages/send", { id: ab, text: "Toujours là" })).status,
      200,
      "Ami : toujours possible",
    );
    check(
      (await chloe.call("messages/send", { id: ca, text: "Et moi ?" })).status,
      200,
      "Demande déjà acceptée : reste ouverte",
    );
    await alice.call("messages/settings", { messagesFrom: "nobody" });
    check(
      (await bob.call("messages/send", { id: ab, text: "Ohé" })).status,
      403,
      "Personne : même un ami ne peut plus écrire",
    );
    check(
      (await alice.call("messages/target", { handle: "bob" })).data.access,
      "open",
      "Personne : Alice peut toujours écrire",
    );
    await alice.call("messages/settings", { messagesFrom: "everyone" });

    // Refuser une demande.
    r = await eve.call("messages/start", {
      handle: "bob",
      text: "Salut, échange ?",
    });
    const eb = r.data.conversationId;
    check((await inbox(bob)).requests, 1, "Bob : une demande d'Eve");
    check(
      (await bob.call("messages/remove", { id: eb })).status,
      200,
      "Bob refuse",
    );
    box = await inbox(bob);
    check(
      [box.requests, box.conversations.some((c) => c.id === eb)],
      [0, false],
      "Demande refusée : disparue",
    );
    check(
      (await eve.call("messages/send", { id: eb, text: "Allez !" })).status,
      409,
      "Après un refus : pas de nouveau message",
    );
    check(
      (await inbox(eve)).conversations[0].status,
      "sent",
      "Eve ne sait pas qu'elle a été refusée",
    );

    // Supprimer une conversation ouverte : pour soi seulement.
    check(
      (await alice.call("messages/remove", { id: ab })).status,
      200,
      "Alice supprime",
    );
    check(
      (await inbox(alice)).conversations.some((c) => c.id === ab),
      false,
      "Disparue chez Alice",
    );
    check(
      (await thread(bob, ab)).data.messages.length,
      6,
      "Bob garde l'historique",
    );
    await bob.call("messages/send", { id: ab, text: "Tu es là ?" });
    r = await thread(alice, ab);
    check(
      r.data.messages.map((m) => m.text),
      ["Tu es là ?"],
      "Nouveau message : la conversation revient, sans l'ancien historique",
    );

    // Bloquer depuis une conversation.
    r = await dan.call("messages/start", { handle: "bob", text: "Hé" });
    const db_ = r.data.conversationId;
    check(
      (await bob.call("messages/block", { id: db_ })).status,
      200,
      "Bob bloque Dan",
    );
    check(
      (await inbox(bob)).conversations.some((c) => c.id === db_),
      false,
      "Conversation disparue chez Bob",
    );
    check(
      (await bob.list()).blocked.map((p) => p.handle),
      ["dan"],
      "Dan dans les joueurs bloqués",
    );
    check(
      (await dan.call("messages/send", { id: db_, text: "?" })).status,
      409,
      "Bloqué pendant sa demande : refusé, sans révéler le blocage",
    );
    check(
      (await dan.call("messages/start", { handle: "bob", text: "?" })).status,
      404,
      "Bloqué : Bob introuvable",
    );
    check(
      (await bob.call("messages/target", { handle: "dan" })).status,
      404,
      "Celui qui bloque ne peut plus écrire non plus",
    );
    check(
      (
        await asPlayer(
          dan,
          "SELECT count(*)::int AS n FROM myvault.message_push_targets($1)",
          [db_],
        )
      ).rows[0].n,
      0,
      "Bloqué : aucune notification",
    );
    // Signaler et bloquer d'un coup.
    r = await eve.call("messages/start", {
      handle: "chloe",
      text: "Donne ton adresse",
    });
    const ec = r.data.conversationId;
    const bad = (await thread(chloe, ec)).data.messages[0];
    r = await chloe.call("messages/report", {
      messageId: bad.id,
      reason: "harcelement",
      block: true,
    });
    check([r.status, r.data.blocked], [200, true], "Signaler et bloquer");
    check(
      (await eve.call("messages/send", { id: ec, text: "?" })).status,
      409,
      "Eve bloquée",
    );
    // Blocage dans une conversation ouverte entre amis.
    check(
      (await alice.call("messages/block", { id: ab })).status,
      200,
      "Alice bloque Bob",
    );
    check(
      (await bob.call("messages/send", { id: ab, text: "?" })).status,
      403,
      "Conversation ouverte : plus de message après un blocage",
    );
    check(
      [
        (await inbox(bob)).online,
        (await thread(bob, ab)).data.conversation.seenAt,
      ],
      [[], null],
      "Blocage : plus de « En ligne » ni de « Vu »",
    );
    check(
      (
        await bob.call("messages/react", {
          id: (await thread(bob, ab)).data.messages[0].id,
          emoji: "👍",
        })
      ).status,
      403,
      "Blocage : plus de réaction",
    );
    check((await bob.list()).friends.length, 0, "Blocage : amitié retirée");
    check(
      (await thread(bob, ab)).data.conversation.canSend,
      false,
      "Bob voit qu'il ne peut plus écrire",
    );

    // Limite de demandes en attente.
    const others = [];
    for (let i = 0; i < 20; i++)
      others.push(await new Player().join("Joueur" + i, "joueur" + i));
    const spammer = await new Player().join("Spam", "spammeur");
    for (const o of others)
      await spammer.call("messages/start", { id: o.id, text: "Salut" });
    check(
      (await spammer.call("messages/start", { handle: "alice", text: "Salut" }))
        .status,
      409,
      "Au plus 20 demandes en attente",
    );

    // Suppression du compte : ses conversations disparaissent.
    check(
      (
        await chloe.call("auth/delete-account", {
          password: "une phrase de test longue et unique",
          confirm: true,
        })
      ).status,
      200,
      "Compte de Chloe supprimé",
    );
    check(
      (await inbox(alice)).conversations.some((c) => c.id === ca),
      false,
      "Conversation avec Chloe supprimée",
    );
    const left = await asOwner(() =>
      db.query(
        "SELECT count(*)::int AS n FROM myvault.message_reports WHERE reported_id IS NULL",
      ),
    );
    check(
      left.rows[0].n,
      1,
      "Signalement conservé, sans lien vers le compte supprimé",
    );

    console.log(
      `PASS: messagerie — ${checks} vérifications (amis, demandes, réglage « Qui peut m'écrire ? », cartes, liens refusés, refus, suppression, blocage, signalement par e-mail, isolement SQL, suppression du compte).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
