const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
const { digest, verifyPassword } = require("../server/security.cjs");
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
      await db.exec(fs.readFileSync("database/migrations/" + file, "utf8"));
    await db.exec(
      "CREATE ROLE myvault_authapp NOLOGIN NOSUPERUSER NOBYPASSRLS;",
    );
    const grants = fs
      .readFileSync("database/auth-grants.sql", "utf8")
      .replace("GRANT CONNECT ON DATABASE myvault_v2 TO myvault_authapp;", "");
    await db.exec(grants);
    await db.exec(
      fs.readFileSync("database/migrations/003_collection_sync.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/005_account_deletion.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/006_value_history.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/007_profiles.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/008_friends.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/009_friend_collection.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/010_push_subscriptions.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/011_badge_showcase.sql", "utf8"),
    );
    await db.exec(fs.readFileSync("database/migrations/021_age.sql", "utf8"));
    await db.exec(
      fs.readFileSync("database/migrations/038_age_espace_commu.sql", "utf8"),
    );
    await db.exec(
      fs.readFileSync("database/migrations/035_connexion_pseudo.sql", "utf8"),
    );
    // Colonne « Qui peut voir mon profil ? » de la migration 017 (le reste
    // de 017 n'est pas utile ici), puis sa valeur par défaut de la 045.
    await db.exec(`ALTER TABLE myvault.profiles
      ADD COLUMN profile_visibility text NOT NULL DEFAULT 'friends'
        CHECK (profile_visibility IN ('friends', 'players', 'public'));`);
    await db.exec(
      fs.readFileSync(
        "database/migrations/045_profil_visible_joueurs.sql",
        "utf8",
      ),
    );
    await db.exec("SET ROLE myvault_authapp;");
    const adapter = {
      query: (q, p) => db.query(q, p),
      transaction: (fn) => db.transaction(fn),
    };
    const mails = [];
    const config = {
      origin: "http://127.0.0.1",
      secret: "f".repeat(64),
      mailer: async (m) => mails.push(m),
    };
    const { app, auth } = createApp(adapter, config);
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    config.origin = "http://127.0.0.1:" + server.address().port;
    auth.origin = config.origin;
    class Browser {
      constructor() {
        this.cookies = new Map();
        this.csrf = "";
      }
      async request(action, body, extra = {}) {
        const route =
          action === "collection" ||
          action === "collection/verifier" ||
          action === "profile"
            ? "/api/" + action
            : "/api/auth/" + action;
        const response = await fetch(config.origin + route, {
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
            ...extra,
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
        return { status: response.status, data, headers: response.headers };
      }
    }
    const a = new Browser(),
      b = new Browser();
    async function page(path, browser) {
      return fetch(config.origin + path, {
        redirect: "manual",
        headers: {
          Cookie: [...(browser?.cookies || [])]
            .map(([k, v]) => k + "=" + v)
            .join("; "),
        },
      });
    }
    // Sans compte, « / » montre la présentation publique (dist/presentation.html) :
    // aucune donnée ni script de l'appli, jamais mise en cache.
    for (const path of ["/", "/index.html"]) {
      const guest = await page(path);
      check(guest.status, 200, "Présentation publique " + path);
      check(
        guest.headers.get("cache-control"),
        "no-store",
        "Non mise en cache",
      );
      check(guest.headers.get("x-dexvault-public"), "1", "Marquée publique");
      const html = await guest.text();
      assert(
        html.includes("presentation.css") &&
          html.includes('href="/inscription"') &&
          !html.includes('id="bottomnav"') &&
          !html.includes("collection-sync.js"),
        "Présentation sans l'appli " + path,
      );
      checks++;
    }
    // Pages exigées par Google Play : publiques, sans compte.
    for (const [path, text] of [
      ["/confidentialite", "Politique de confidentialité"],
      ["/supprimer-compte", "Supprimer mon compte"],
    ]) {
      const guest = await page(path);
      check(guest.status, 200, "Page publique " + path);
      const html = await guest.text();
      assert(
        html.includes(text) && html.includes("support@dexvault.fr"),
        "Contenu de " + path,
      );
      checks++;
    }
    check(
      (await page("/?vue=compte")).headers.get("location"),
      "/connexion",
      "Lien vers un écran de l'appli : connexion",
    );
    check(
      (await page("/?ami=@Bob_1")).headers.get("location"),
      "/connexion?ami=bob_1",
      "Lien d'invitation gardé jusqu'à la connexion",
    );
    check(
      (await page("/?ami=%3Cscript%3E")).headers.get("location"),
      "/connexion",
      "Lien d'invitation non valide ignoré",
    );
    for (const path of ["/connexion", "/inscription", "/%69ndex.html"]) {
      const response = await page(path);
      check(response.status, 200, path);
      const html = await response.text();
      assert(
        html.includes("auth-page.js") && !html.includes('id="bottomnav"'),
        path,
      );
      checks++;
    }
    check((await a.request("session")).data.user, null, "Invité sans compte");
    await b.request("session");
    check((await a.request("register", {})).status, 400, "Champs invalides");
    const password = "une phrase de test longue et unique";
    const register = (email, name, pass = password) => ({
      email,
      displayName: name,
      password: pass,
      confirmPassword: pass,
      birthDate: "2000-01-01",
      acceptTerms: true,
    });
    check(
      (
        await a.request("register", register("a@example.test", "Alice"), {
          Origin: "https://evil.example",
        })
      ).status,
      403,
      "CSRF origine",
    );
    check(
      (
        await a.request("register", register("a@example.test", "Alice"), {
          "X-CSRF-Token": "forged",
        })
      ).status,
      403,
      "CSRF jeton",
    );
    const ra = await a.request(
      "register",
      register(" A@EXAMPLE.TEST ", "Alice"),
    );
    check(ra.status, 201, "Inscription A");
    // Un nouveau compte est visible des joueurs DexVault (Fil, profil).
    await db.exec("RESET ROLE;");
    check(
      (
        await db.query(
          "SELECT profile_visibility FROM myvault.profiles WHERE user_id=$1",
          [ra.data.user.id],
        )
      ).rows[0]?.profile_visibility,
      "players",
      "Profil visible des joueurs à l'inscription",
    );
    await db.exec("SET ROLE myvault_authapp;");
    const collection = await page("/", a);
    check(collection.status, 200, "Collection accessible après inscription");
    check(
      collection.headers.get("cache-control"),
      "no-store",
      "Collection non mise en cache",
    );
    assert((await collection.text()).includes('id="bottomnav"'));
    checks++;
    check(ra.data.user.email, "a@example.test", "Normalisation adresse");
    assert(!JSON.stringify(ra.data).includes("password"));
    checks++;
    check(
      (
        await b.request(
          "register",
          register("b@example.test", "Bob", "aB8!v3x"),
        )
      ).status,
      400,
      "Mot de passe de sept caractères refusé",
    );
    const rb = await b.request("register", {
      ...register("b@example.test", "Bob", "aB8!v3x9"),
      rememberMe: true,
    });
    check(rb.status, 201, "Inscription B");
    const unauthenticated = new Browser();
    check(
      (await unauthenticated.request("collection")).status,
      401,
      "Collection privée",
    );
    check(
      (await a.request("collection")).data.revision,
      0,
      "Compte sans collection en ligne",
    );
    const phone = new Browser();
    await phone.request("session");
    check(
      (await phone.request("login", { email: "a@example.test", password }))
        .status,
      200,
      "Même compte sur un second appareil",
    );
    const content = {
      cards: [
        {
          id: "copy-1",
          cardId: "base1-1",
          name: "Alakazam",
          binder: "binder-1",
          variant: "Reverse",
          qty: 1,
        },
      ],
      binders: [
        {
          id: "binder-1",
          name: "Classeur",
          pageSize: 9,
          pageCount: 1,
          slots: [{ recordId: "copy-1", cardId: "base1-1", reserved: false }],
        },
      ],
      wishes: [
        {
          id: "wishlist-1",
          name: "À trouver",
          entries: [{ cardId: "base1-2" }],
        },
      ],
      lists: [],
    };
    const save = { accountId: ra.data.user.id, revision: 0, state: content };
    check(
      (await a.request("collection", save, { "X-CSRF-Token": "invalid" }))
        .status,
      403,
      "Écriture protégée contre le CSRF",
    );
    // « Importer ma collection » : vérification sans enregistrement.
    const verifie = await a.request("collection/verifier", { state: content });
    check(verifie.status, 200, "Fichier importé vérifié");
    check(verifie.data.binders, content.binders.length, "… classeurs comptés");
    check(
      (await db.query("SELECT 1 FROM myvault.collection_snapshots")).rows
        .length,
      0,
      "… sans rien enregistrer",
    );
    check(
      (await a.request("collection/verifier", { state: { cards: "x" } }))
        .status,
      400,
      "Fichier importé non valide refusé",
    );
    check(
      [401, 403].includes(
        (
          await unauthenticated.request("collection/verifier", {
            state: content,
          })
        ).status,
      ),
      true,
      "Vérification réservée aux comptes connectés",
    );
    check(
      (await a.request("collection", save)).data.revision,
      1,
      "Sauvegarde initiale",
    );
    check(
      (await a.request("collection", save)).data.revision,
      1,
      "Nouvel essai sans doublon",
    );
    check(
      (await phone.request("collection")).data.state,
      content,
      "Cartes, classeurs et souhaits synchronisés",
    );
    check(
      (await b.request("collection")).data.revision,
      0,
      "Autre compte isolé",
    );
    check(
      (await b.request("collection", save)).status,
      409,
      "Écriture refusée avec le compte d'une autre personne",
    );
    const invalid = structuredClone(content);
    invalid.binders[0].slots.push(invalid.binders[0].slots[0]);
    check(
      (
        await phone.request("collection", {
          ...save,
          revision: 1,
          state: invalid,
        })
      ).status,
      400,
      "Double emplacement refusé",
    );
    const changed = structuredClone(content);
    changed.binders[0].name = "Collection du téléphone";
    check(
      (
        await phone.request("collection", {
          ...save,
          revision: 1,
          state: changed,
        })
      ).data.revision,
      2,
      "Écriture depuis le téléphone",
    );
    check(
      (await a.request("collection", { ...save, revision: 1 })).status,
      409,
      "Version périmée refusée",
    );
    check(
      (await a.request("collection")).data.state,
      changed,
      "Version récente conservée",
    );
    // Issue #8 : références réelles du catalogue avec points et Zarbi.
    const catalogRefs = {
      cards: [
        {
          id: "copy-151",
          cardId: "sv03.5-001",
          name: "Bulbizarre",
          binder: "binder-1",
          variant: "Reverse",
          qty: 1,
        },
        {
          id: "copy-zarbi",
          cardId: "exu-!",
          name: "Zarbi !",
          binder: "",
          variant: "non précisée",
          qty: 2,
        },
        {
          id: "copy-zarbi-q",
          cardId: "exu-%3F",
          name: "Zarbi ?",
          binder: "",
          qty: 1,
        },
      ],
      binders: [
        {
          id: "binder-1",
          name: "Classeur",
          pageSize: 9,
          pageCount: 1,
          slots: [
            { recordId: "copy-151", cardId: "sv03.5-001", reserved: false },
            { cardId: "swsh12.5-001", name: "Réservée", reserved: true },
            null,
            { cardId: "me02.5-001", variant: "Normale", reserved: true },
          ],
        },
      ],
      wishes: [
        {
          id: "wishlist-1",
          name: "À trouver",
          entries: [{ cardId: "sv04.5-001" }, { cardId: "exu-%3F" }],
        },
      ],
      lists: [{ id: "list-1", name: "Liste", entries: [{ cardId: "exu-!" }] }],
    };
    check(
      (
        await phone.request("collection", {
          ...save,
          revision: 2,
          state: catalogRefs,
        })
      ).data.revision,
      3,
      "Identifiants du catalogue avec points et Zarbi enregistrés",
    );
    check(
      (await a.request("collection")).data.state,
      catalogRefs,
      "Identifiants du catalogue relus à l'identique",
    );
    const unsafe = structuredClone(catalogRefs);
    unsafe.wishes[0].entries.push({ cardId: "sv03.5-001<img>" });
    check(
      (await a.request("collection", { ...save, revision: 3, state: unsafe }))
        .status,
      400,
      "Référence catalogue malformée refusée",
    );
    const dottedInternal = structuredClone(catalogRefs);
    dottedInternal.cards[1].id = "copy.zarbi";
    check(
      (
        await a.request("collection", {
          ...save,
          revision: 3,
          state: dottedInternal,
        })
      ).status,
      400,
      "Identifiant interne avec point toujours refusé",
    );
    check(
      (await db.query("SELECT owner_id FROM myvault.collection_snapshots")).rows
        .length,
      0,
      "Aucune lecture sans contexte de compte",
    );
    const sessionCookie = (response) =>
      response.headers
        .getSetCookie()
        .find((c) => c.startsWith("myvault_dev_session="));
    assert(!/Max-Age|Expires/i.test(sessionCookie(ra)));
    checks++;
    assert(sessionCookie(rb).includes("Max-Age=34560000"));
    checks++;
    const rememberedExpiry = await db.query(
      "SELECT idle_expires_at = 'infinity' AS remembered FROM myvault_auth.sessions WHERE token_hash=$1",
      [digest(b.cookies.get("myvault_dev_session"))],
    );
    check(
      rememberedExpiry.rows[0].remembered,
      true,
      "Session mémorisée sans expiration après une journée",
    );
    const rememberedToken = digest(b.cookies.get("myvault_dev_session"));
    await db.query(
      "UPDATE myvault_auth.sessions SET expires_at=now()+interval '1 day' WHERE token_hash=$1",
      [rememberedToken],
    );
    const renewed = await b.request("session");
    assert(sessionCookie(renewed).includes("Max-Age=34560000"));
    checks++;
    const renewal = await db.query(
      "SELECT expires_at > now()+interval '399 days' AS renewed FROM myvault_auth.sessions WHERE token_hash=$1",
      [rememberedToken],
    );
    check(
      renewal.rows[0].renewed,
      true,
      "Session mémorisée renouvelée côté serveur",
    );
    check(
      sessionCookie(await a.request("session")),
      undefined,
      "Session temporaire sans cookie persistant",
    );
    assert(ra.data.user.id !== rb.data.user.id);
    checks++;
    check(
      (await a.request("session")).data.user.id,
      ra.data.user.id,
      "Session A",
    );
    check(
      (await b.request("session")).data.user.id,
      rb.data.user.id,
      "Session B",
    );
    check(
      (await a.request("session", undefined, { "X-User-Id": rb.data.user.id }))
        .data.user.id,
      ra.data.user.id,
      "Identité non fournie par client",
    );
    const hashes = await db.query("SELECT password_hash FROM myvault.users");
    assert(hashes.rows.every((u) => u.password_hash !== password));
    checks++;
    assert(hashes.rows[0].password_hash !== hashes.rows[1].password_hash);
    checks++;
    check(
      await verifyPassword(password, hashes.rows[0].password_hash),
      true,
      "Vérification scrypt",
    );
    const tokenA = a.cookies.get("myvault_dev_session");
    check(
      (
        await db.query(
          "SELECT token_hash FROM myvault_auth.sessions WHERE token_hash=$1",
          [tokenA],
        )
      ).rows.length,
      0,
      "Pas de jeton brut",
    );
    check(
      (
        await db.query(
          "SELECT token_hash FROM myvault_auth.sessions WHERE token_hash=$1",
          [digest(tokenA)],
        )
      ).rows.length,
      1,
      "Empreinte session",
    );
    assert(
      ra.headers
        .getSetCookie()
        .some((c) => c.includes("HttpOnly") && c.includes("SameSite=Lax")),
    );
    checks++;
    check(
      (await a.request("register", register("a@example.test", "Autre"))).status,
      409,
      "Doublon adresse",
    );
    check((await a.request("logout", {})).status, 200, "Déconnexion");
    {
      const closed = await page("/", a);
      check(closed.status, 200, "Collection fermée après déconnexion");
      assert(
        !(await closed.text()).includes('id="bottomnav"'),
        "Plus l'appli après déconnexion",
      );
      checks++;
    }
    check((await a.request("session")).data.user, null, "Session révoquée");
    const stolen = new Browser();
    stolen.cookies.set("myvault_dev_session", tokenA);
    check(
      (await stolen.request("session")).data.user,
      null,
      "Ancien cookie révoqué",
    );
    check(
      (
        await a.request("login", {
          email: "a@example.test",
          password: "mot de passe incorrect",
        })
      ).status,
      401,
      "Mauvais mot de passe",
    );
    const absent = await a.request("login", {
      email: "absent@example.test",
      password,
    });
    check(absent.status, 401, "Compte inconnu");
    // « E-mail ou pseudo » (migration 035) : @pseudo ou pseudo, sans casse.
    for (const typed of ["@ALICE", "alice"]) {
      const byHandle = new Browser();
      await byHandle.request("session");
      const viaPseudo = await byHandle.request("login", {
        email: typed,
        password,
      });
      check(viaPseudo.status, 200, "Connexion avec le pseudo " + typed);
      check(viaPseudo.data.user.email, "a@example.test", "Compte du pseudo");
    }
    check(
      (await a.request("login", { email: "alice", password: "faux faux" }))
        .status,
      401,
      "Pseudo et mauvais mot de passe",
    );
    check(
      (await a.request("login", { email: "inconnu_42", password })).status,
      401,
      "Pseudo inconnu",
    );
    // Pseudo public bloqué par des essais ratés : l'e-mail marche toujours.
    let blocked;
    for (let i = 0; i < 12 && !blocked; i++)
      await auth
        .login({ email: "@alice", password: "faux faux" }, "10.9.9.9")
        .catch((e) => {
          if (e.status === 429) blocked = e;
        });
    check(blocked?.status, 429, "Pseudo bloqué après 10 essais");
    assert(/ton e-mail/.test(blocked.message));
    checks++;
    const byMail = await auth.login(
      { email: "a@example.test", password },
      "10.9.9.9",
    );
    check(!!byMail.token, true, "Connexion par e-mail malgré le pseudo bloqué");
    const login = await a.request("login", {
      email: "a@example.test",
      password,
      rememberMe: true,
    });
    check(login.status, 200, "Connexion A");
    assert(sessionCookie(login).includes("Max-Age=34560000"));
    checks++;
    assert(a.cookies.get("myvault_dev_session") !== tokenA);
    checks++;
    check(
      mails.filter((m) => m.purpose === "verify").length,
      2,
      "Confirmation générée",
    );
    const verifyToken = new URLSearchParams(
      new URL(mails[0].url).hash.slice(1),
    ).get("token");
    check(
      (await a.request("verify", { token: verifyToken })).status,
      200,
      "Confirmation adresse",
    );
    check(
      (await a.request("verify", { token: verifyToken })).status,
      400,
      "Confirmation à usage unique",
    );
    check(
      (await a.request("session")).data.user.emailVerified,
      true,
      "Adresse confirmée",
    );
    const unknown = await a.request("forgot", { email: "absent@example.test" });
    const known = await a.request("forgot", { email: "a@example.test" });
    check(known.data, unknown.data, "Récupération non révélatrice");
    const resetToken = new URLSearchParams(
      new URL(mails.at(-1).url).hash.slice(1),
    ).get("token");
    const secondSession = new Browser();
    await secondSession.request("session");
    const temporaryLogin = await secondSession.request("login", {
      email: "a@example.test",
      password,
      rememberMe: "true",
    });
    assert(!/Max-Age|Expires/i.test(sessionCookie(temporaryLogin)));
    checks++;
    const newPassword = "zP6!x2qa";
    check(
      (
        await a.request("reset", {
          token: resetToken,
          password: newPassword,
          confirmPassword: newPassword,
          birthDate: "2000-01-01",
          acceptTerms: true,
        })
      ).status,
      200,
      "Réinitialisation",
    );
    check(
      (await secondSession.request("session")).data.user,
      null,
      "Révocation de toutes les sessions",
    );
    check(
      (await b.request("session")).data.user.id,
      rb.data.user.id,
      "Compte B inchangé",
    );
    check(
      (await b.request("logout", {})).status,
      200,
      "Déconnexion d'une session mémorisée",
    );
    check(
      (await b.request("session")).data.user,
      null,
      "Session mémorisée révoquée",
    );
    check(
      (
        await a.request("reset", {
          token: resetToken,
          password: newPassword,
          confirmPassword: newPassword,
          birthDate: "2000-01-01",
          acceptTerms: true,
        })
      ).status,
      400,
      "Réinitialisation usage unique",
    );
    check(
      (await a.request("login", { email: "a@example.test", password })).status,
      401,
      "Ancien mot de passe refusé",
    );
    check(
      (
        await a.request("login", {
          email: "a@example.test",
          password: newPassword,
        })
      ).status,
      200,
      "Nouveau mot de passe",
    );
    await db.query(
      "UPDATE myvault_auth.sessions SET idle_expires_at=now()-interval '1 second' WHERE user_id=$1",
      [ra.data.user.id],
    );
    check((await a.request("session")).data.user, null, "Session expirée");
    await assert.rejects(
      () => db.query("SELECT * FROM myvault.owned_copies"),
      (e) => e.code === "42501",
    );
    checks++;
    await assert.rejects(
      () => db.query("UPDATE myvault.users SET email='intrusion@example.test'"),
      (e) => e.code === "42501",
    );
    checks++;
    await auth.limit("test-limit", "same", 1, 60);
    await assert.rejects(
      () => auth.limit("test-limit", "same", 1, 60),
      (e) => e.status === 429,
    );
    checks++;
    const buckets = await db.query(
      "SELECT bucket FROM myvault_auth.rate_limits",
    );
    assert(
      buckets.rows.every(
        (r) => !r.bucket.includes("@") && !r.bucket.includes("127.0.0.1"),
      ),
    );
    checks++;
    // Suppression de compte : mot de passe exigé, collection et compte effacés.
    const resetRegisterLimit = () =>
      db.query(
        "DELETE FROM myvault_auth.rate_limits WHERE bucket LIKE 'register-ip:%'",
      );
    await resetRegisterLimit();
    const c = new Browser();
    await c.request("session");
    const rc = await c.request(
      "register",
      register("c@example.test", "Compte_C"),
    );
    check(rc.status, 201, "Compte C créé");
    await c.request("session");
    check(
      (
        await c.request("collection", {
          accountId: rc.data.user.id,
          revision: 0,
          state: content,
        })
      ).status,
      200,
      "Collection du compte C enregistrée",
    );
    // Profil : valeurs par défaut privées, pseudo unique, avatar, isolation.
    const profileBase = {
      displayName: "Compte C",
      handle: "compte_c",
      avatarCardId: "sv10.5w-001",
      visibility: "private",
      showValue: false,
    };
    const defaults = await c.request("profile");
    check(
      [defaults.status, defaults.data],
      [
        200,
        {
          displayName: "Compte_C",
          handle: "compte_c",
          avatarCardId: null,
          visibility: "private",
          showValue: false,
          showcase: [],
        },
      ],
      "Profil créé à l'inscription : pseudo (majuscules pour l'affichage), collection privée, valeur cachée",
    );
    check(
      (await new Browser().request("profile")).status,
      401,
      "Profil sans session refusé",
    );
    const noCsrf = new Browser();
    noCsrf.cookies = new Map(c.cookies);
    check(
      (await noCsrf.request("profile", profileBase)).status,
      403,
      "Modification du profil sans jeton anti-CSRF refusée",
    );
    const saved = await c.request("profile", {
      ...profileBase,
      handle: "@Compte_C",
      displayName: "  Céline  ",
    });
    check(
      [saved.status, saved.data.handle, saved.data.displayName],
      [200, "compte_c", "Céline"],
      "Pseudo enregistré en minuscules sans @, nom affiché modifié",
    );
    check(
      (await c.request("session")).data.user.displayName,
      "Céline",
      "Nouveau nom dans la session",
    );
    for (const [body, label] of [
      [{ ...profileBase, handle: "ab" }, "Pseudo trop court"],
      [{ ...profileBase, handle: "élise" }, "Pseudo avec accent"],
      [{ ...profileBase, handle: "admin" }, "Pseudo réservé"],
      [
        { ...profileBase, handle: "MyVault_officiel" },
        "Pseudo MyVault réservé",
      ],
      [
        { ...profileBase, handle: "DexVault_officiel" },
        "Pseudo DexVault réservé",
      ],
      [{ ...profileBase, handle: "" }, "Pseudo retiré"],
      [{ ...profileBase, avatarCardId: "../x" }, "Avatar non valide"],
      [{ ...profileBase, visibility: "public" }, "Visibilité inconnue"],
      [{ ...profileBase, visibility: "link" }, "Choix « lien » retiré"],
      [{ ...profileBase, showValue: "oui" }, "Valeur non booléenne"],
      [{ ...profileBase, displayName: "x" }, "Nom trop court"],
    ])
      check((await c.request("profile", body)).status, 400, label);
    const d = new Browser();
    await d.request("session");
    check(
      (await d.request("register", register("d@example.test", "Compte_D")))
        .status,
      201,
      "Compte D créé",
    );
    await d.request("session");
    check(
      (await d.request("profile", { ...profileBase, handle: "COMPTE_C" }))
        .status,
      409,
      "Pseudo déjà pris (sans tenir compte des majuscules)",
    );
    check(
      (await d.request("profile")).data.handle,
      "compte_d",
      "D garde son pseudo, sans rien voir de celui de C",
    );
    // Âge (migration 021) : 13 ans minimum, accord d'un parent avant 15 ans.
    await resetRegisterLimit();
    const yearsAgo = (years, days = 0) => {
      const d = new Date();
      d.setUTCFullYear(d.getUTCFullYear() - years);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };
    const kid = new Browser();
    await kid.request("session");
    for (const [body, status, label] of [
      [{ birthDate: undefined }, 400, "Date de naissance obligatoire"],
      [{ birthDate: "2010-02-30" }, 400, "Date impossible refusée"],
      [{ birthDate: yearsAgo(-1) }, 400, "Date future refusée"],
      [{ birthDate: yearsAgo(13, 1) }, 403, "Moins de 13 ans refusé"],
      [{ birthDate: yearsAgo(14) }, 400, "14 ans sans parent refusé"],
      [
        { birthDate: yearsAgo(14), parentEmail: "kid@example.test" },
        400,
        "Parent avec la même adresse refusé",
      ],
      [{ acceptTerms: false }, 400, "Politique de confidentialité à accepter"],
    ]) {
      await resetRegisterLimit();
      check(
        (
          await kid.request("register", {
            ...register("kid@example.test", "Petit_Dresseur"),
            ...body,
          })
        ).status,
        status,
        label,
      );
    }
    await resetRegisterLimit();
    const mailsBefore = mails.length;
    const young = await kid.request("register", {
      ...register("kid@example.test", "Petit_Dresseur"),
      birthDate: yearsAgo(13),
      parentEmail: " Parent@Example.test ",
    });
    check(young.status, 201, "Inscription à 13 ans avec un parent");
    check(young.data.user.parentPending, true, "Compte en attente du parent");
    const parentMail = mails
      .slice(mailsBefore)
      .find((m) => m.purpose === "parent");
    check(parentMail?.to, "parent@example.test", "E-mail envoyé au parent");
    check(parentMail?.account, "kid@example.test", "Compte nommé au parent");
    check(
      (await kid.request("collection")).status,
      403,
      "Collection bloquée avant l'accord",
    );
    check(
      (await kid.request("session")).data.user.parentPending,
      true,
      "Session en attente",
    );
    const parentToken = new URLSearchParams(
      new URL(parentMail.url).hash.slice(1),
    ).get("token");
    const parent = new Browser();
    await parent.request("session");
    check(
      (await parent.request("verify", { token: parentToken })).status,
      400,
      "Lien du parent inutilisable pour confirmer une adresse",
    );
    check(
      (await parent.request("parent", { token: parentToken })).status,
      200,
      "Accord du parent",
    );
    check(
      (await kid.request("session")).data.user.parentPending,
      false,
      "Compte activé",
    );
    check(
      (await kid.request("collection")).status,
      200,
      "Collection ouverte après l'accord",
    );
    check(
      (await parent.request("parent", { token: parentToken })).status,
      400,
      "Accord à usage unique",
    );
    const teen = new Browser();
    await teen.request("session");
    await resetRegisterLimit();
    const older = await teen.request("register", {
      ...register("teen@example.test", "Grand_Dresseur"),
      birthDate: yearsAgo(15),
    });
    check(older.status, 201, "15 ans : pas besoin de parent");
    check(older.data.user.parentPending, false, "15 ans : compte actif");
    // Inscription : le pseudo est le @pseudo unique.
    await resetRegisterLimit();
    const e = new Browser();
    await e.request("session");
    check(
      (await e.request("register", register("e@example.test", "COMPTE_c"))).data
        .error,
      "Ce pseudo est déjà pris. Choisis-en un autre.",
      "Inscription refusée avec un pseudo déjà pris",
    );
    check(
      (await e.request("register", register("e@example.test", "Élise B")))
        .status,
      400,
      "Inscription refusée avec un pseudo non valide (accent, espace)",
    );
    check(
      (await e.request("register", register("e@example.test", "admin"))).status,
      400,
      "Inscription refusée avec un pseudo réservé",
    );
    const re = await e.request(
      "register",
      register("e@example.test", "@SlayTthd"),
    );
    await e.request("session");
    check(
      [
        re.status,
        re.data.user.displayName,
        (await e.request("profile")).data.handle,
      ],
      [201, "SlayTthd", "slaytthd"],
      "Inscription : nom affiché avec majuscules, pseudo en minuscules",
    );
    check(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM myvault.users WHERE email='e@example.test'",
        )
      ).rows[0].n,
      1,
      "Aucun compte à moitié créé après les refus",
    );
    check(
      (
        await d.request("profile", {
          ...profileBase,
          displayName: "Compte D",
          handle: "compte_d",
          visibility: "friends",
          showValue: true,
        })
      ).data,
      {
        displayName: "Compte D",
        handle: "compte_d",
        avatarCardId: "sv10.5w-001",
        visibility: "friends",
        showValue: true,
        showcase: [],
      },
      "Profil de D enregistré",
    );
    // Vitrine de badges : 3 au plus, clés de badges seulement, gardée si absente.
    const vitrine = ["f:collector", "s:sv10.5w", "x:vintage"];
    check(
      (
        await d.request("profile", {
          ...profileBase,
          displayName: "Compte D",
          handle: "compte_d",
          showcase: vitrine,
        })
      ).data.showcase,
      vitrine,
      "Vitrine de 3 badges enregistrée",
    );
    check(
      (
        await d.request("profile", {
          ...profileBase,
          displayName: "Compte D",
          handle: "compte_d",
        })
      ).data.showcase,
      vitrine,
      "Vitrine conservée quand elle n'est pas envoyée",
    );
    for (const [bad, label] of [
      [["f:a1", "f:b", "f:c", "f:d"], "Plus de 3 badges"],
      [["f:collector", "f:collector"], "Doublon"],
      [["<script>"], "Clé inconnue"],
      ["f:collector", "Pas une liste"],
    ])
      check(
        (
          await d.request("profile", {
            ...profileBase,
            displayName: "Compte D",
            handle: "compte_d",
            showcase: bad,
          })
        ).status,
        400,
        "Vitrine refusée : " + label,
      );
    check(
      (await db.query("SELECT count(*)::int AS n FROM myvault.profiles"))
        .rows[0].n,
      0,
      "Sans compte fixé, la base ne montre aucun profil au site",
    );
    await d.request("delete-account", { password, confirm: true });
    check(
      (await c.request("delete-account", { password })).status,
      400,
      "Suppression sans confirmation refusée",
    );
    check(
      (
        await c.request("delete-account", {
          password: "mauvais mot de passe",
          confirm: true,
        })
      ).status,
      401,
      "Suppression avec un mauvais mot de passe refusée",
    );
    check(
      (
        await new Browser().request("delete-account", {
          password,
          confirm: true,
        })
      ).status,
      403,
      "Suppression sans session ni jeton refusée",
    );
    check(
      (await c.request("delete-account", { password, confirm: true })).status,
      200,
      "Compte C supprimé",
    );
    check(
      (await c.request("session")).data.user,
      null,
      "Session du compte supprimé fermée",
    );
    check(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM myvault.users WHERE email='c@example.test'",
        )
      ).rows[0].n,
      0,
      "Compte effacé de la base",
    );
    await db.exec("RESET ROLE");
    check(
      (
        await db.query(
          "SELECT (SELECT count(*) FROM myvault.profiles)::int - (SELECT count(*) FROM myvault.users)::int AS n",
        )
      ).rows[0].n,
      0,
      "Profils effacés avec les comptes (un profil par compte restant)",
    );
    await db.exec("SET ROLE myvault_authapp");
    check(
      (await c.request("login", { email: "c@example.test", password })).status,
      401,
      "Connexion impossible après suppression",
    );
    check(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM myvault.users WHERE email IN ('a@example.test','b@example.test')",
        )
      ).rows[0].n,
      2,
      "Autres comptes intacts",
    );
    await resetRegisterLimit();
    await c.request("session");
    check(
      (await c.request("register", register("c@example.test", "Compte_C")))
        .status,
      201,
      "Adresse réutilisable après suppression",
    );
    // Vérifie les en-têtes de production sans connexion externe ni TLS désactivé.
    const prod = createApp(adapter, {
      origin: "https://myvault.example",
      secret: "f".repeat(64),
      trustProxy: 1,
    });
    const prodServer = prod.app.listen(0, "127.0.0.1");
    await new Promise((r) => prodServer.once("listening", r));
    try {
      const response = await fetch(
        "http://127.0.0.1:" + prodServer.address().port + "/api/auth/session",
        { headers: { "X-Forwarded-Proto": "https" } },
      );
      check(response.status, 200, "Session via proxy HTTPS");
      assert(
        response.headers
          .getSetCookie()
          .some(
            (c) =>
              c.startsWith("__Host-") &&
              c.includes("Secure") &&
              c.includes("HttpOnly") &&
              !c.includes("Domain="),
          ),
      );
      checks++;
      const insecure = await fetch(
        "http://127.0.0.1:" + prodServer.address().port + "/api/auth/session",
      );
      check(insecure.status, 400, "HTTP API refusé");
      for (const url of [
        "/server/.env.example",
        "/.env",
        "/database/migrations/002_auth.sql",
      ]) {
        const r = await fetch(
          "http://127.0.0.1:" + prodServer.address().port + url,
        );
        check(r.status, 404, "Fichier privé non servi");
      }
      // Adresse inconnue : une page DexVault, pas le « Cannot GET » du serveur.
      const lost = await fetch(
        "http://127.0.0.1:" + prodServer.address().port + "/page-inconnue",
      );
      check(lost.status, 404, "Adresse inconnue : 404");
      check(
        /Page introuvable/.test(await lost.text()),
        true,
        "Adresse inconnue : page DexVault",
      );
    } finally {
      await new Promise((r) => prodServer.close(r));
    }
    console.log(
      `PASS: ${checks} contrôles d’authentification, deux comptes, sessions, CSRF, mots de passe, e-mails simulés et droits limités.`,
    );
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await db.close();
  }
})().catch((e) => {
  console.error({
    message: e.message,
    code: e.code,
    stack: e.stack?.split("\n").slice(0, 5).join("\n"),
  });
  process.exitCode = 1;
});
