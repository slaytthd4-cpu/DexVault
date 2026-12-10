// Nouveautés en cours (server/dev-access.cjs) : Espace Commu et messagerie
// réservés au pseudo SlayTthd. Bob (autre compte) ne les voit pas et le
// serveur lui refuse leurs services ; le reste du site lui reste ouvert.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
const { devTesters, createDevAccess } = require("../server/dev-access.cjs");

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
      secret: "d".repeat(64),
      devTesters: devTesters(undefined),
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
      async join(name) {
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
        return this;
      }
      async page(path) {
        const response = await fetch(config.origin + path, {
          redirect: "manual",
          headers: {
            Cookie: [...this.cookies].map(([k, v]) => k + "=" + v).join("; "),
          },
        });
        return [response.status, response.headers.get("location") || ""];
      }
    }
    // ---------- Réglage ----------
    check(devTesters(undefined), ["slaytthd"], "sans réglage : SlayTthd seul");
    check(devTesters(""), ["slaytthd"], "réglage vide : SlayTthd seul");
    check(devTesters("*"), null, "« * » : tout le monde");
    check(devTesters(" @SlayTthd, Autre "), ["slaytthd", "autre"], "liste");

    const slay = await new Player().join("SlayTthd");
    const bob = await new Player().join("Bob");
    const anonymous = new Player();
    await anonymous.call("auth/session");

    // ---------- Session : l'appli sait quoi afficher ----------
    check((await slay.call("auth/session")).data.devAccess, true, "SlayTthd");
    check((await bob.call("auth/session")).data.devAccess, false, "Bob");
    check(
      (await anonymous.call("auth/session")).data.devAccess,
      false,
      "anonyme",
    );

    // ---------- Combats et Aventure : retirés ----------
    for (const path of ["/combat", "/aventure"])
      check((await slay.page(path))[0], 404, "page retirée : " + path);
    for (const path of ["duels", "aventure"])
      check((await slay.call(path)).status, 404, "service retiré : " + path);

    // ---------- Communauté (nouvelle navigation, docs/COMMUNAUTE.md) ----------
    check((await slay.call("community/feed")).status, 200, "SlayTthd : fil");
    check((await bob.call("community/feed")).status, 403, "Bob : fil refusé");
    for (const [action, body] of [
      ["news", { count: 1, cards: [] }],
      ["react", { id: "x", reaction: "bravo" }],
      ["poke", { id: slay.id }],
    ])
      check(
        (await bob.call("community/" + action, body)).status,
        403,
        "Bob : " + action + " refusé",
      );
    // ---------- Messagerie (docs/COMMUNAUTE.md) ----------
    check((await slay.call("messages")).status, 200, "SlayTthd : messages");
    check((await bob.call("messages")).status, 403, "Bob : messages refusés");
    check(
      (await bob.call("messages/start", { handle: "slaytthd", text: "Salut" }))
        .status,
      403,
      "Bob : envoi refusé",
    );
    check(
      (await slay.call("messages/target", { handle: "bob" })).data.access,
      "refused",
      "SlayTthd : Bob n'a pas encore la messagerie",
    );
    check(
      (await slay.call("messages/start", { handle: "bob", text: "Salut" }))
        .status,
      403,
      "SlayTthd : pas de message à un joueur sans la messagerie",
    );
    check(
      (await bob.call("messages")).data.error,
      "La messagerie est en développement.",
      "message clair",
    );
    check((await anonymous.call("messages")).status, 401, "sans compte : 401");

    // ---------- Le reste du site reste ouvert à Bob ----------
    check((await bob.call("collection")).status, 200, "collection");
    check((await bob.call("friends")).status, 200, "amis");
    check((await bob.call("profile")).status, 200, "profil");

    // ---------- Sans liste : ouvert à tous (tests, « * ») ----------
    const open = createDevAccess(adapter, null);
    check(await open.allowed(bob.id), true, "ouvert à tous");
    const closed = createDevAccess(adapter, ["slaytthd"]);
    check(await closed.allowed(bob.id), false, "Bob refusé");
    check(await closed.allowed(slay.id), true, "SlayTthd accepté");
    check(await closed.allowed(null), false, "sans compte refusé");

    console.log(
      `PASS: nouveautés en développement — ${checks} contrôles (SlayTthd seul : Communauté, Messagerie ; autres comptes refusés avec message ; Combats et Aventure retirés ; reste du site ouvert ; réglage ACCES_DEVELOPPEMENT).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
