// Modération (migration 016, /api/community/report, /api/moderation) avec
// une base comme chez alwaysdata : signalement d'une nouveauté du fil, file
// des signalements, masquer, suspendre, lever la suspension, isolement SQL.
// Comptes fictifs, aucun e-mail envoyé.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
const { SUSPENDED_MESSAGE } = require("../server/moderation.cjs");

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
      secret: "f".repeat(64),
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

    const modo = await new Player().join("Maya", "maya");
    const bob = await new Player().join("Bob", "bob");
    const chloe = await new Player().join("Chloe", "chloe");
    const dan = await new Player().join("Dan", "dan");
    Object.assign(modo, { handle: "maya" });
    Object.assign(bob, { handle: "bob" });
    Object.assign(chloe, { handle: "chloe" });
    Object.assign(dan, { handle: "dan" });
    await befriend(bob, chloe);
    await asOwner(() =>
      db.query("INSERT INTO myvault.moderators(user_id) VALUES ($1)", [
        modo.id,
      ]),
    );

    // Le modérateur est signalé à l'appli ; les autres non.
    check(
      (await modo.call("auth/session")).data.moderator,
      true,
      "Modo signalé",
    );
    check(
      (await chloe.call("auth/session")).data.moderator,
      false,
      "Joueur ordinaire",
    );

    // Bob partage une nouveauté ; Chloé (amie) la voit, Dan non.
    const {
      rows: [news],
    } = await asPlayer(
      bob,
      `INSERT INTO myvault.activities(user_id,kind,key,data)
      VALUES ($1,'cards','cards:2026-12-04','{"count":3,"cards":["sv01-001"]}') RETURNING id`,
      [bob.id],
    );
    const feedHas = async (p) =>
      (await p.call("community/feed")).data.items.some((i) => i.id === news.id);
    check(await feedHas(chloe), true, "Chloé voit la nouveauté de Bob");

    // Signalements.
    let r = await chloe.call("community/report", {
      id: news.id,
      reason: "nope",
    });
    check(r.status, 400, "Motif obligatoire");
    r = await bob.call("community/report", { id: news.id, reason: "spam" });
    check(r.status, 404, "On ne signale pas sa propre nouveauté");
    r = await dan.call("community/report", { id: news.id, reason: "spam" });
    check(r.status, 404, "On ne signale pas ce qu'on ne voit pas");
    r = await chloe.call("community/report", {
      id: news.id,
      reason: "arnaque",
    });
    check([r.status, r.data.status], [200, "reported"], "Nouveauté signalée");
    await new Promise((res) => setTimeout(res, 50));
    check(
      [
        mails.length,
        mails[0]?.report.kind,
        mails[0]?.report.reported.handle,
        mails[0]?.report.reporter.handle,
      ],
      [1, "activity", "bob", "chloe"],
      "E-mail au propriétaire",
    );
    r = await chloe.call("community/report", {
      id: news.id,
      reason: "spam",
    });
    check(r.data.status, "already", "Un seul signalement par contenu");
    await sqlRefused(
      chloe,
      `INSERT INTO myvault.content_reports(reporter_id,reported_id,kind,target_id,reason,excerpt,status)
      VALUES ($1,$2,'activity',$3,'spam','x','dismissed')`,
      [chloe.id, bob.id, news.id],
      "SQL : pas de signalement déjà « traité »",
    );

    // Page Modération : réservée aux modérateurs.
    check((await chloe.call("moderation")).status, 403, "Chloé : refus");
    check(
      (await chloe.call("moderation/decide", {})).status,
      400,
      "Requête vide refusée",
    );
    let q = (await modo.call("moderation")).data;
    check(
      q.reports.map((x) => [x.kind, x.reported.handle, x.reporter.handle]),
      [["activity", "bob", "chloe"]],
      "File : la nouveauté signalée",
    );
    const report = q.reports[0];
    check(
      (
        await chloe.call("moderation/decide", {
          kind: "activity",
          id: report.id,
          decision: "hide",
        })
      ).status,
      403,
      "Chloé ne décide pas",
    );
    await sqlRefused(
      chloe,
      "INSERT INTO myvault.hidden_content(kind,target_id,created_by) VALUES ('activity',$1,$2)",
      [news.id, chloe.id],
      "SQL : Chloé ne masque pas",
    );

    // Masquer.
    r = await modo.call("moderation/decide", {
      kind: "activity",
      id: report.id,
      decision: "hide",
    });
    check(r.data, { status: "hidden" }, "Nouveauté masquée");
    check(await feedHas(chloe), false, "Disparue du fil de Chloé");
    check(
      (await chloe.call("community/react", { id: news.id, reaction: "feu" }))
        .status,
      404,
      "Plus de réaction possible",
    );
    r = await modo.call("moderation/decide", {
      kind: "activity",
      id: report.id,
      decision: "dismiss",
    });
    check(r.data.already, true, "Signalement déjà traité");
    check((await modo.call("moderation")).data.reports, [], "File vide");

    // Message signalé, puis auteur suspendu.
    r = await bob.call("messages/start", { handle: "chloe", text: "Salut" });
    const conv = r.data.conversationId;
    const msg = (await chloe.call("messages/c/" + conv)).data.messages.find(
      (m) => !m.mine,
    );
    await chloe.call("messages/report", {
      messageId: msg.id,
      reason: "harcelement",
    });
    q = (await modo.call("moderation")).data;
    check(q.reports[0]?.kind, "message", "File : le message signalé");
    check(
      (
        await modo.call("moderation/decide", {
          kind: "message",
          id: q.reports[0].id,
          decision: "suspend",
        })
      ).status,
      400,
      "Motif de suspension obligatoire",
    );
    r = await modo.call("moderation/decide", {
      kind: "message",
      id: q.reports[0].id,
      decision: "suspend",
      reason: "Harcèlement",
    });
    check(r.data, { status: "suspended" }, "Bob suspendu");
    check(
      (await chloe.call("messages/c/" + conv)).data.messages.some(
        (m) => m.id === msg.id,
      ),
      false,
      "Message masqué",
    );
    r = await bob.call("messages/send", { id: conv, text: "Encore moi" });
    check(
      [r.status, r.data.error],
      [403, SUSPENDED_MESSAGE],
      "Compte suspendu : plus de message",
    );
    r = await bob.call("community/poke", { id: chloe.id });
    check(r.status, 403, "Compte suspendu : plus de coucou");
    await sqlRefused(
      bob,
      "INSERT INTO myvault.activities(user_id,kind,key) VALUES ($1,'badge','x:vintage')",
      [bob.id],
      "SQL : compte suspendu, plus de nouveauté",
    );
    check(
      (await bob.call("collection")).status,
      200,
      "Compte suspendu : la collection reste lisible",
    );
    q = (await modo.call("moderation")).data;
    check(
      q.suspended.map((s) => [s.handle, s.reason]),
      [["bob", "Harcèlement"]],
      "Liste des comptes suspendus",
    );
    await sqlRefused(
      modo,
      "INSERT INTO myvault.suspensions(user_id,reason,created_by) VALUES ($1,'x',$1)",
      [modo.id],
      "SQL : un modérateur ne se suspend pas",
    );
    check(
      (
        await asPlayer(
          bob,
          "DELETE FROM myvault.suspensions WHERE user_id=$1 RETURNING 1",
          [bob.id],
        )
      ).rows.length,
      0,
      "SQL : Bob ne lève pas sa suspension",
    );

    // Lever la suspension.
    check(
      (await chloe.call("moderation/unsuspend", { id: bob.id })).status,
      403,
      "Chloé ne lève pas",
    );
    r = await modo.call("moderation/unsuspend", { id: bob.id });
    check(r.data, { status: "lifted" }, "Suspension levée");
    r = await bob.call("messages/send", { id: conv, text: "Pardon" });
    check(r.status, 200, "Bob peut de nouveau écrire");

    console.log(
      `PASS: modération — ${checks} vérifications (signalement d'une nouveauté, e-mail, file réservée aux modérateurs, masquer, suspendre, lever, isolement SQL).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
