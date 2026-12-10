// Âge à l'entrée de l'Espace Commu (migrations 038 et 039, audit du
// 9 décembre 2026) : un ancien compte sans date de naissance garde sa
// collection mais n'entre dans l'Espace Commu qu'après avoir donné sa date.
// Moins de 13 ans : fermé ; 13-14 ans : ouvert après l'accord d'un parent.
// Son profil reste caché aux autres tant que l'Espace Commu lui est fermé.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
(async () => {
  const db = new PGlite();
  let server,
    checks = 0;
  const mails = [];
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
      devTesters: null,
      mailer: async (m) => mails.push(m),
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
      async join(name, born = "2000-01-01") {
        await this.call("auth/session");
        const password = "une phrase de test longue et unique";
        const r = await this.call("auth/register", {
          email: name.toLowerCase() + "@example.test",
          displayName: name,
          password,
          confirmPassword: password,
          birthDate: born,
          acceptTerms: true,
        });
        assert.equal(r.status, 201, "inscription " + name);
        this.id = r.data.user.id;
        await this.call("auth/session");
        return this;
      }
    }

    // Ancien compte (avant la migration 021) : pas de date de naissance.
    const legacy = async (name) => {
      const p = await new Player().join(name);
      await db.exec("RESET ROLE");
      await db.exec("SET session_replication_role = replica");
      await db.query("UPDATE myvault.users SET birth_date=NULL WHERE id=$1", [
        p.id,
      ]);
      await db.exec("SET session_replication_role = DEFAULT");
      await db.exec("SET ROLE myvault_authapp");
      return p;
    };
    const yearsAgo = (years) => {
      const d = new Date();
      d.setUTCFullYear(d.getUTCFullYear() - years);
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    };
    // Profil « Joueurs » : visible des autres comptes (si l'âge le permet).
    const settle = async (p) =>
      check(
        (
          await p.call("players/settings", {
            bio: "Salut",
            banner: "hall",
            visibility: "players",
          })
        ).status,
        200,
        "Profil visible des joueurs",
      );

    const alice = await new Player().join("Alice");
    check(
      (await alice.call("auth/session")).data.user.commuAge,
      "ok",
      "nouveau compte majeur : ouvert",
    );
    check((await alice.call("community/feed")).status, 200, "Alice lit le Fil");

    // Bob : ancien compte, date inconnue.
    const bob = await legacy("Bob");
    const s = (await bob.call("auth/session")).data.user;
    check(
      [s.commuAge, s.parentPending],
      ["missing", false],
      "Bob : date manquante, compte ouvert",
    );
    check(
      (await bob.call("collection")).status,
      200,
      "Bob garde sa collection",
    );
    check(
      (await bob.call("players/me")).status,
      200,
      "Bob voit son propre profil",
    );
    const refused = await bob.call("community/feed");
    check(
      [refused.status, refused.data.commuAge],
      [403, "missing"],
      "Fil fermé à Bob",
    );
    check((await bob.call("messages/")).status, 403, "Messages fermés à Bob");
    check(
      (await bob.call("community/notifications")).status,
      403,
      "Cloche fermée à Bob",
    );
    check(
      (await bob.call("players/alice")).status,
      403,
      "Profils des autres fermés à Bob",
    );
    check(
      (await bob.call("players/follow", { handle: "alice" })).status,
      403,
      "Bob ne peut pas suivre",
    );
    check(
      (await bob.call("friends/" + alice.id + "/collection")).status,
      403,
      "Collection d'un abonné fermée",
    );
    check(
      (await bob.call("friends")).status,
      200,
      "Sa liste d'abonnés reste ouverte",
    );
    await settle(bob);
    // Son profil est caché aux autres.
    check(
      (await alice.call("players/bob")).status === 200,
      false,
      "Alice ne voit pas Bob",
    );
    check(
      (await alice.call("players/follow", { handle: "bob" })).status === 200,
      false,
      "Alice ne peut pas suivre Bob",
    );

    check(
      (await bob.call("auth/age", { birthDate: "2030-01-01" })).status,
      400,
      "Date future refusée",
    );
    const ok = await bob.call("auth/age", { birthDate: "1990-05-05" });
    check([ok.status, ok.data.commuAge], [200, "ok"], "Bob majeur : ouvert");
    check(
      (await bob.call("auth/session")).data.user.commuAge,
      "ok",
      "Session à jour",
    );
    check((await bob.call("community/feed")).status, 200, "Bob lit le Fil");
    check((await alice.call("players/bob")).status, 200, "Alice voit Bob");
    check(
      (await bob.call("auth/age", { birthDate: "2000-01-01" })).status,
      409,
      "La date ne change plus",
    );
    // Même la base refuse de changer une date donnée.
    await assert.rejects(
      db.query("UPDATE myvault.users SET birth_date='2001-01-01' WHERE id=$1", [
        bob.id,
      ]),
      /naissance/,
    );
    checks++;

    // Carol : 10 ans. L'Espace Commu reste fermé, la collection ouverte.
    const carol = await legacy("Carol");
    const young = await carol.call("auth/age", { birthDate: yearsAgo(10) });
    check(
      [young.status, young.data.commuAge],
      [200, "too_young"],
      "Carol : trop jeune",
    );
    const cs = (await carol.call("auth/session")).data.user;
    check(
      [cs.commuAge, cs.parentPending],
      ["too_young", false],
      "Carol garde son compte",
    );
    check(
      (await carol.call("collection")).status,
      200,
      "Carol garde sa collection",
    );
    check(
      (await carol.call("community/feed")).data.commuAge,
      "too_young",
      "Fil fermé à Carol",
    );
    check(
      (await carol.call("auth/age", { birthDate: "1990-01-01" })).status,
      409,
      "Carol ne peut pas se vieillir",
    );

    // Dave : 14 ans. Un parent doit accepter.
    const dave = await legacy("Dave");
    check(
      (await dave.call("auth/age", { birthDate: yearsAgo(14) })).status,
      400,
      "E-mail du parent obligatoire",
    );
    check(
      (
        await dave.call("auth/age", {
          birthDate: yearsAgo(14),
          parentEmail: "dave@example.test",
        })
      ).status,
      400,
      "Pas sa propre adresse",
    );
    const sent = mails.length;
    const wait = await dave.call("auth/age", {
      birthDate: yearsAgo(14),
      parentEmail: "parent@example.test",
    });
    check(
      [wait.status, wait.data.commuAge],
      [200, "parent"],
      "Dave attend son parent",
    );
    const ds = (await dave.call("auth/session")).data.user;
    check(
      [ds.commuAge, ds.parentAsked, ds.parentPending],
      ["parent", true, false],
      "Dave garde son compte",
    );
    check(
      (await dave.call("collection")).status,
      200,
      "Dave garde sa collection",
    );
    check(
      (await dave.call("community/feed")).data.commuAge,
      "parent",
      "Fil fermé à Dave",
    );
    const mail = mails[sent];
    check(
      [mail?.to, mail?.purpose, mail?.commu],
      ["parent@example.test", "parent", true],
      "E-mail au parent pour l'Espace Commu",
    );
    check(
      (await dave.call("auth/resend-parent-commu", {})).status,
      200,
      "Renvoyer l'e-mail",
    );
    check(mails.length, sent + 2, "E-mail renvoyé");
    // Le parent ouvre le lien (sans être connecté).
    const parent = new Player();
    await parent.call("auth/session");
    const token = new URLSearchParams(mails.at(-1).url.split("#")[1]).get(
      "token",
    );
    check(
      (await parent.call("auth/parent", { token })).status,
      200,
      "Accord du parent",
    );
    check(
      (await dave.call("auth/session")).data.user.commuAge,
      "ok",
      "Dave : ouvert",
    );
    check((await dave.call("community/feed")).status, 200, "Dave lit le Fil");

    console.log(
      `PASS: âge de l'Espace Commu — ${checks} vérifications (ancien compte sans date, collection gardée, profil caché, moins de 13 ans, accord du parent, date figée).`,
    );
  } finally {
    server?.close();
    await db.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
