// Notifications (server/push.cjs, /api/push, migration 010) : chiffrement
// vérifié en déchiffrant comme un téléphone, signature VAPID, et parcours
// complet avec un faux service de notification (aucun envoi réel).
const fs = require("node:fs");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
const {
  allowedEndpoint,
  vapidKeys,
  vapidToken,
  encryptPayload,
} = require("../server/push.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
let checks = 0;
const check = (actual, expected, label) => {
  assert.deepEqual(actual, expected, label);
  checks++;
};

// Un « téléphone » : ses clés, et le déchiffrement d'un message reçu.
function device() {
  const ecdh = crypto.createECDH("prime256v1");
  const publicKey = ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return {
    keys: {
      p256dh: publicKey.toString("base64url"),
      auth: auth.toString("base64url"),
    },
    decrypt(body) {
      const salt = body.subarray(0, 16);
      const idlen = body[20];
      const senderKey = body.subarray(21, 21 + idlen);
      const data = body.subarray(21 + idlen);
      const shared = ecdh.computeSecret(senderKey);
      const ikm = Buffer.from(
        crypto.hkdfSync(
          "sha256",
          shared,
          auth,
          Buffer.concat([Buffer.from("WebPush: info\0"), publicKey, senderKey]),
          32,
        ),
      );
      const cek = Buffer.from(
        crypto.hkdfSync(
          "sha256",
          ikm,
          salt,
          Buffer.from("Content-Encoding: aes128gcm\0"),
          16,
        ),
      );
      const nonce = Buffer.from(
        crypto.hkdfSync(
          "sha256",
          ikm,
          salt,
          Buffer.from("Content-Encoding: nonce\0"),
          12,
        ),
      );
      const decipher = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
      decipher.setAuthTag(data.subarray(data.length - 16));
      const plain = Buffer.concat([
        decipher.update(data.subarray(0, data.length - 16)),
        decipher.final(),
      ]);
      assert.equal(plain[plain.length - 1], 2, "délimiteur de fin");
      return JSON.parse(plain.subarray(0, plain.length - 1).toString());
    },
  };
}

(async () => {
  // Clés VAPID jetables, propres à ce test.
  // Node rend la clé privée sans ses octets nuls de tête (environ une fois sur
  // 256) : on la complète à 32 octets. L'ancien remplissage par « A » en base64
  // décalait les bits et faisait échouer le test au hasard.
  const vapidEnv = (ecdh) => {
    const raw = ecdh.getPrivateKey();
    return {
      VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"),
      VAPID_PRIVATE_KEY: Buffer.concat([
        Buffer.alloc(32 - raw.length),
        raw,
      ]).toString("base64url"),
      VAPID_SUBJECT: "https://myvault.example",
    };
  };
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const env = vapidEnv(ecdh);
  const keys = vapidKeys(env);

  // 1. Chiffrement : seul l'appareil destinataire relit le message.
  const phone = device();
  const message = {
    title: "Essai",
    body: "Évoli ✨ et Pikachu",
    url: "/?vue=compte",
  };
  check(
    phone.decrypt(
      encryptPayload(
        JSON.stringify(message),
        phone.keys.p256dh,
        phone.keys.auth,
      ),
    ),
    message,
    "Message déchiffré à l'identique par l'appareil",
  );
  assert.throws(() =>
    device().decrypt(encryptPayload("x", phone.keys.p256dh, phone.keys.auth)),
  );
  checks++;

  // 2. Signature VAPID vérifiable avec la clé publique.
  const token = vapidToken("https://fcm.googleapis.com/fcm/send/abc", keys);
  const [h, c, s] = token.split(".");
  const claims = JSON.parse(Buffer.from(c, "base64url"));
  check(
    [claims.aud, claims.sub, claims.exp > Date.now() / 1000],
    ["https://fcm.googleapis.com", "https://myvault.example", true],
    "Jeton VAPID : destinataire, contact, échéance",
  );
  const publicJwk = {
    kty: "EC",
    crv: "P-256",
    x: Buffer.from(env.VAPID_PUBLIC_KEY, "base64url")
      .subarray(1, 33)
      .toString("base64url"),
    y: Buffer.from(env.VAPID_PUBLIC_KEY, "base64url")
      .subarray(33)
      .toString("base64url"),
  };
  check(
    crypto.verify(
      "sha256",
      Buffer.from(h + "." + c),
      {
        key: crypto.createPublicKey({ key: publicJwk, format: "jwk" }),
        dsaEncoding: "ieee-p1363",
      },
      Buffer.from(s, "base64url"),
    ),
    true,
    "Signature VAPID valide",
  );
  // Clé privée commençant par un octet nul (raccourcie par Node) : la
  // signature reste vérifiable avec la clé publique.
  let short = null;
  for (let i = 0; i < 20000 && !short; i++) {
    const e = crypto.createECDH("prime256v1");
    e.generateKeys();
    if (e.getPrivateKey().length < 32) short = e;
  }
  assert(short, "clé privée courte trouvée");
  const shortEnv = vapidEnv(short);
  const [sh, sc, ss] = vapidToken(
    "https://fcm.googleapis.com/fcm/send/abc",
    vapidKeys(shortEnv),
  ).split(".");
  const shortPublic = Buffer.from(shortEnv.VAPID_PUBLIC_KEY, "base64url");
  check(
    crypto.verify(
      "sha256",
      Buffer.from(sh + "." + sc),
      {
        key: crypto.createPublicKey({
          key: {
            kty: "EC",
            crv: "P-256",
            x: shortPublic.subarray(1, 33).toString("base64url"),
            y: shortPublic.subarray(33).toString("base64url"),
          },
          format: "jwk",
        }),
        dsaEncoding: "ieee-p1363",
      },
      Buffer.from(ss, "base64url"),
    ),
    true,
    "Signature VAPID valide avec une clé privée commençant par zéro",
  );
  check(vapidKeys({}), null, "Sans clés : notifications désactivées");
  assert.throws(() => vapidKeys({ ...env, VAPID_PRIVATE_KEY: "abc" }));
  checks++;

  // 3. Adresses des services de notification seulement.
  for (const [url, ok] of [
    ["https://fcm.googleapis.com/fcm/send/abc", true],
    ["https://updates.push.services.mozilla.com/wpush/v2/abc", true],
    ["https://web.push.apple.com/QGx", true],
    ["https://wns2-par02p.notify.windows.com/w/?token=x", true],
    ["http://fcm.googleapis.com/fcm/send/abc", false],
    ["https://evil.example/fcm.googleapis.com", false],
    ["https://fcm.googleapis.com.evil.example/x", false],
    ["https://user:pass@fcm.googleapis.com/x", false],
    ["https://127.0.0.1/x", false],
    ["pas une adresse", false],
  ])
    check(allowedEndpoint(url), ok, "Adresse " + url);

  // 4. Parcours complet avec la base (propriétaire ordinaire, comme en ligne).
  const db = new PGlite();
  for (const file of ["001_initial.sql", "002_auth.sql"])
    await db.exec(read(file));
  await db.exec("CREATE ROLE myvault_authapp NOLOGIN NOSUPERUSER NOBYPASSRLS");
  await db.exec(
    fs
      .readFileSync("database/auth-grants.sql", "utf8")
      .replace("GRANT CONNECT ON DATABASE myvault_v2 TO myvault_authapp;", ""),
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
  ])
    await db.exec(read(file));
  await db.exec("RESET ROLE");
  await db.exec(read("021_age.sql"));
  await db.exec(read("038_age_espace_commu.sql"));
  await db.exec("SET ROLE proprio");
  await db.exec(read("039_commu_ferme_visibilite.sql"));
  await db.exec(read("041_montrer_en_ligne.sql"));
  await db.exec(read("049_choix_notifications.sql"));
  await db.exec("RESET ROLE");
  await db.exec("SET ROLE myvault_authapp");
  const adapter = {
    query: (q, p) => db.query(q, p),
    transaction: (fn) => db.transaction(fn),
  };

  // Faux service de notification : garde les envois, répond 201 (ou 410).
  const sent = [];
  const gone = new Set();
  const fakeFetch = async (url, options) => {
    sent.push({ url, options });
    return { status: gone.has(url) ? 410 : 201, ok: !gone.has(url) };
  };
  const config = {
    origin: "http://127.0.0.1",
    secret: "d".repeat(64),
    push: {
      keys,
      fetch: fakeFetch,
      allowEndpoint: (e) => e.startsWith("https://push.test/"),
    },
  };
  const { app, auth } = createApp(adapter, config);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  config.origin = "http://127.0.0.1:" + server.address().port;
  auth.origin = config.origin;
  const settle = () => new Promise((r) => setTimeout(r, 150));

  class Player {
    constructor() {
      this.cookies = new Map();
      this.csrf = "";
    }
    async call(path, body, origin = config.origin) {
      const response = await fetch(origin + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          Cookie: [...this.cookies].map(([k, v]) => k + "=" + v).join("; "),
          Origin: origin,
          ...(body
            ? { "Content-Type": "application/json", "X-CSRF-Token": this.csrf }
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
        email: name + "@example.test",
        displayName: name,
        password,
        confirmPassword: password,
        birthDate: "2000-01-01",
        acceptTerms: true,
      });
      assert.equal(r.status, 201);
      this.id = r.data.user.id;
      await this.call("auth/session");
      this.device = device();
      return this;
    }
    subscribe(endpoint = "https://push.test/" + this.id, dev = this.device) {
      return this.call("push/subscribe", { endpoint, keys: dev.keys });
    }
  }
  const alice = await new Player().join("Alice");
  const bob = await new Player().join("Bob");
  const chloe = await new Player().join("Chloe");

  check(
    (await bob.call("push/key")).data.publicKey,
    env.VAPID_PUBLIC_KEY,
    "Clé publique donnée à l'appli",
  );
  check(
    (await new Player().call("push/key")).status,
    401,
    "Clé refusée sans session",
  );
  const noCsrf = new Player();
  noCsrf.cookies = new Map(bob.cookies);
  check(
    (await noCsrf.subscribe("https://push.test/x", bob.device)).status,
    403,
    "Abonnement sans jeton anti-CSRF refusé",
  );
  check(
    (
      await bob.call("push/subscribe", {
        endpoint: "https://ailleurs.example/x",
        keys: bob.device.keys,
      })
    ).status,
    400,
    "Adresse hors des services de notification refusée",
  );
  check(
    (
      await bob.call("push/subscribe", {
        endpoint: "https://push.test/x",
        keys: { p256dh: "court", auth: "x" },
      })
    ).status,
    400,
    "Clés d'appareil non valides refusées",
  );
  check((await bob.subscribe()).status, 200, "Bob active les notifications");

  // Alice suit Bob : Bob est prévenu, et lui seul peut lire le message.
  await alice.call("players/follow", { handle: "bob" });
  await settle();
  check(sent.length, 1, "Une notification envoyée à Bob");
  const delivery = sent[0];
  check(
    delivery.url,
    "https://push.test/" + bob.id,
    "Envoyée à l'appareil de Bob",
  );
  assert.match(
    delivery.options.headers.Authorization,
    /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/,
  );
  check(
    delivery.options.headers["Content-Encoding"],
    "aes128gcm",
    "Message chiffré",
  );
  check(
    bob.device.decrypt(delivery.options.body),
    {
      type: "abonnes",
      from: "Alice",
      title: "Nouvel abonné",
      body: "Alice s’est abonné à toi.",
      many: "se sont abonnés à toi.",
      url: "/?vue=notifications",
      tag: "abonnes",
    },
    "Bob lit : « Alice s’est abonné à toi »",
  );
  check(delivery.options.headers.Urgency, "normal", "Un abonné peut attendre");
  assert.throws(() => alice.device.decrypt(delivery.options.body));
  checks++;
  assert(
    !String(delivery.options.body).includes("Alice"),
    "Rien de lisible en clair",
  );
  checks++;

  // Bob la suit en retour : Alice est prévenue si elle a activé les
  // notifications.
  await alice.subscribe();
  await bob.call("players/follow", { handle: "alice" });
  await settle();
  check(sent.length, 2, "Alice prévenue de l'acceptation");
  check(
    alice.device.decrypt(sent[1].options.body).body,
    "Bob s’est abonné à toi en retour : vous vous suivez.",
    "Texte « vous vous suivez »",
  );

  // Un inconnu ne peut pas viser les appareils d'Alice.
  await db.exec(`SELECT set_config('myvault.user_id', '${chloe.id}', false)`);
  check(
    (await db.query("SELECT * FROM myvault.push_targets($1)", [alice.id])).rows
      .length,
    0,
    "Sans abonnement entre eux, aucun appareil",
  );
  check(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM myvault.push_subscriptions",
      )
    ).rows[0].n,
    0,
    "Chloé ne voit aucun appareil",
  );
  await db.exec(`SELECT set_config('myvault.user_id', '${bob.id}', false)`);
  check(
    (
      await db.query("SELECT endpoint FROM myvault.push_targets($1)", [
        alice.id,
      ])
    ).rows.length,
    1,
    "Un abonné réciproque obtient les appareils d'Alice",
  );
  check(
    (await db.query("SELECT * FROM myvault.push_targets($1)", [bob.id])).rows
      .length,
    0,
    "Jamais ses propres appareils par cette voie",
  );
  await db.exec("SELECT set_config('myvault.user_id', '', false)");

  // Message d'essai, puis abonnement expiré retiré automatiquement.
  check(
    (await bob.call("push/test", {})).data,
    { sent: 1 },
    "Essai envoyé à Bob",
  );
  check(
    sent.at(-1).options.headers.Urgency,
    "high",
    "Essai et messages : réveillent un Android en veille",
  );
  gone.add("https://push.test/" + bob.id);
  check(
    (await bob.call("push/test", {})).data,
    { sent: 0 },
    "Abonnement expiré",
  );
  await db.exec(`SELECT set_config('myvault.user_id', '${bob.id}', false)`);
  check(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM myvault.push_subscriptions",
      )
    ).rows[0].n,
    0,
    "Abonnement expiré supprimé",
  );
  await db.exec("SELECT set_config('myvault.user_id', '', false)");

  // Même navigateur repris par un autre compte : l'appareil change de compte.
  await chloe.subscribe("https://push.test/" + alice.id, alice.device);
  await db.exec(`SELECT set_config('myvault.user_id', '${alice.id}', false)`);
  check(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM myvault.push_subscriptions",
      )
    ).rows[0].n,
    0,
    "L'appareil n'est plus à Alice",
  );
  await db.exec("SELECT set_config('myvault.user_id', '', false)");

  // Au plus 10 appareils par compte ; désabonnement.
  for (let i = 0; i < 12; i++)
    await alice.subscribe(`https://push.test/a${i}`, device());
  await db.exec(`SELECT set_config('myvault.user_id', '${alice.id}', false)`);
  check(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM myvault.push_subscriptions",
      )
    ).rows[0].n,
    10,
    "10 appareils au plus",
  );
  await db.exec("SELECT set_config('myvault.user_id', '', false)");
  check(
    (
      await alice.call("push/unsubscribe", {
        endpoint: "https://push.test/a11",
      })
    ).status,
    200,
    "Désactiver sur un appareil",
  );
  await db.exec(`SELECT set_config('myvault.user_id', '${alice.id}', false)`);
  check(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM myvault.push_subscriptions WHERE endpoint='https://push.test/a11'",
      )
    ).rows[0].n,
    0,
    "Appareil retiré",
  );
  await db.exec("SELECT set_config('myvault.user_id', '', false)");

  // Suppression du compte : ses appareils partent avec lui.
  await alice.call("auth/delete-account", {
    password: "une phrase de test longue et unique",
    confirm: true,
  });
  await db.exec("RESET ROLE; SET ROLE proprio");
  check(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM myvault.push_subscriptions WHERE user_id=$1",
        [alice.id],
      )
    ).rows[0].n,
    0,
    "Appareils effacés avec le compte",
  );
  await db.exec("RESET ROLE; SET ROLE myvault_authapp");

  // Serveur sans clés : rien ne casse, l'appli sait que c'est indisponible.
  const plainConfig = { origin: "http://127.0.0.1", secret: "d".repeat(64) };
  const plain = createApp(adapter, plainConfig);
  const plainServer = plain.app.listen(0, "127.0.0.1");
  await new Promise((r) => plainServer.once("listening", r));
  const plainOrigin = "http://127.0.0.1:" + plainServer.address().port;
  plainConfig.origin = plainOrigin;
  plain.auth.origin = plainOrigin;
  const dan = new Player();
  await dan.call("auth/session", undefined, plainOrigin);
  const password = "une phrase de test longue et unique";
  await dan.call(
    "auth/register",
    {
      email: "dan@example.test",
      displayName: "Dan",
      password,
      confirmPassword: password,
      birthDate: "2000-01-01",
      acceptTerms: true,
    },
    plainOrigin,
  );
  await dan.call("auth/session", undefined, plainOrigin);
  check(
    (await dan.call("push/key", undefined, plainOrigin)).data,
    { publicKey: null },
    "Sans clés : pas de clé publique",
  );
  check(
    (
      await dan.call(
        "push/subscribe",
        { endpoint: "https://fcm.googleapis.com/x", keys: device().keys },
        plainOrigin,
      )
    ).status,
    503,
    "Sans clés : activation impossible, message clair",
  );
  plainServer.close();
  server.close();
  console.log(
    `PASS: notifications — ${checks} contrôles (chiffrement relu par l'appareil, signature VAPID, services autorisés, demande et acceptation d'ami, non-amis exclus, abonnement expiré, appareil repris, 10 au plus, suppression du compte, serveur sans clés).`,
  );
  // Côté navigateur (dist/js/core/push.js) : un abonnement fait avec
  // d'anciennes clés du serveur (renouvelées) est repéré pour être refait.
  {
    const vm = require("node:vm");
    const fs = require("node:fs");
    const context = {
      atob: (t) => Buffer.from(t, "base64").toString("latin1"),
      navigator: {},
      Account: { user: { id: "moi" } },
    };
    vm.createContext(context);
    vm.runInContext(
      fs.readFileSync(require.resolve("../dist/js/core/push.js"), "utf8") +
        "\nthis.Push = Push;",
      context,
    );
    const { Push } = context;
    const key = Buffer.from([1, 2, 250, 251]).toString("base64url");
    const sub = (bytes) => ({
      options: { applicationServerKey: Uint8Array.from(bytes).buffer },
    });
    assert.equal(Push.stale(sub([1, 2, 250, 251]), key), false);
    assert.equal(Push.stale(sub([1, 2, 250, 252]), key), true);
    assert.equal(Push.stale(sub([1, 2, 250]), key), true);
    assert.equal(Push.stale(null, key), false);
    assert.equal(Push.stale(sub([1]), null), false);

    // À l'ouverture : l'appareil est redéclaré au serveur, et coupé s'il a
    // été activé par un autre compte.
    const store = {};
    context.DisplayPreferences = {
      read: () => store,
      set: (name, value) => (store[name] = value),
    };
    context.Notification = { permission: "granted" };
    let current, calls;
    const fresh = () => ({
      ...sub([1, 2, 250, 251]),
      unsubscribe: async () => ((current = null), calls.push("coupe")),
      toJSON: () => ({ endpoint: "https://push.test/x", keys: {} }),
    });
    Object.assign(Push, {
      supported: () => true,
      serverKey: async () => key,
      registration: async () => ({
        pushManager: {
          getSubscription: async () => current,
          subscribe: async () => ((current = fresh()), current),
        },
      }),
      send: async (path) => void calls.push(path),
    });
    const open = async (subscription, owner) => {
      current = subscription;
      calls = [];
      Push.setOwner(null);
      if (owner) store.push = owner;
      await Push.renew();
      return calls.join();
    };
    const old = Date.now() - 13 * 3600000;
    assert.equal(await open(null, null), "", "Jamais activé : rien");
    assert.equal(await open(fresh(), null), "subscribe");
    assert.equal(Push.owner().id, "moi");
    assert.equal(await open(fresh(), { id: "moi", at: Date.now() }), "");
    assert.equal(await open(fresh(), { id: "moi", at: old }), "subscribe");
    assert.equal(
      await open(null, { id: "moi", at: Date.now() }),
      "subscribe",
      "Abonnement perdu : refait",
    );
    assert.equal(await open(fresh(), { id: "autre", at: Date.now() }), "coupe");
    assert.equal(Push.owner(), null);
    assert.equal(current, null);
    current = fresh();
    calls = [];
    Push.setOwner("moi");
    await Push.disable();
    assert.equal(calls.join(), "coupe,unsubscribe");
    assert.equal(Push.owner(), null);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
