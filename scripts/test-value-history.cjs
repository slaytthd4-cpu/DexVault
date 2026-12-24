// Historique de la valeur : même calcul que l'appli, un point par jour et par
// compte, mis à jour à l'enregistrement d'une collection, rien sans cotes,
// comptes isolés, points supprimés avec le compte.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");

const read = (file) => fs.readFileSync("database/migrations/" + file, "utf8");
(async () => {
  const db = new PGlite();
  for (const file of ["001_initial.sql", "002_auth.sql"])
    await db.exec(read(file));
  await db.exec("CREATE ROLE myvault_authapp NOLOGIN NOSUPERUSER NOBYPASSRLS");
  await db.exec(
    fs
      .readFileSync("database/auth-grants.sql", "utf8")
      .replace("GRANT CONNECT ON DATABASE myvault_v2 TO myvault_authapp;", ""),
  );
  for (const file of [
    "003_collection_sync.sql",
    "005_account_deletion.sql",
    "006_value_history.sql",
    "007_profiles.sql",
    "008_friends.sql",
    "009_friend_collection.sql",
    "010_push_subscriptions.sql",
    "021_age.sql",
    "038_age_espace_commu.sql",
    "011_badge_showcase.sql",
    "051_valeur_scelle.sql",
  ])
    await db.exec(read(file));
  await db.exec("SET ROLE myvault_authapp");
  const adapter = {
    query: (q, p) => db.query(q, p),
    transaction: (fn) => db.transaction(fn),
  };

  // Deux vraies cartes du catalogue, avec des cotes choisies pour le test.
  const catalog = JSON.parse(fs.readFileSync("dist/data/catalog.json", "utf8"));
  const [c1, c2] = catalog.cards.filter((c) => Number.isInteger(c.cm));
  let table = new Map([
    [c1.id, { trend: 10, trendHolo: 25 }],
    [c2.id, { trend: 2.5 }],
    ["sc-10", { trend: 100, avg: 110 }],
  ]);
  let available = true,
    updated = "2026-11-20T02:43:56+0100",
    clock = new Date("2026-11-20T10:00:00Z");
  const priceService = {
    current: () =>
      available ? { updated, priceOf: (id) => table.get(id) || null } : null,
    prices: async () => {
      if (!available) throw Error("indisponible");
      return {};
    },
    trends: async () => ({}),
  };
  const config = {
    origin: "http://127.0.0.1",
    secret: "f".repeat(64),
    priceService,
    now: () => clock,
  };
  const { app, history } = createApp(adapter, config);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  config.origin = "http://127.0.0.1:" + server.address().port;

  class Browser {
    constructor() {
      this.cookies = new Map();
      this.csrf = "";
    }
    async request(route, body) {
      const response = await fetch(config.origin + route, {
        method: body ? "POST" : "GET",
        headers: {
          Cookie: [...this.cookies].map(([k, v]) => k + "=" + v).join("; "),
          Origin: config.origin,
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
  }
  const password = "une phrase de test longue et unique";
  async function account(email) {
    const b = new Browser();
    await b.request("/api/auth/session");
    const r = await b.request("/api/auth/register", {
      email,
      displayName: "test_" + email.split("@")[0].replace(/[^a-z0-9_]/gi, ""),
      password,
      confirmPassword: password,
      birthDate: "2000-01-01",
      acceptTerms: true,
    });
    assert.equal(r.status, 201);
    await b.request("/api/auth/session");
    b.id = r.data.user.id;
    b.revision = 0;
    b.save = async (cards, extra = {}) => {
      const s = await b.request("/api/collection", {
        accountId: b.id,
        revision: b.revision,
        state: { cards, binders: [], wishes: [], lists: [], ...extra },
      });
      assert.equal(s.status, 200, JSON.stringify(s.data));
      b.revision = s.data.revision;
      await new Promise((r) => setTimeout(r, 150)); // mise à jour en arrière-plan
    };
    return b;
  }
  const rec = (card, qty, extra = {}) => ({
    id: crypto.randomUUID(),
    cardId: card.id,
    name: card.name,
    set: card.setId,
    variant: "non précisée",
    binder: "",
    qty,
    ...extra,
  });
  let checks = 0;
  const check = (actual, expected, label) => {
    assert.deepEqual(actual, expected, label);
    checks++;
  };

  try {
    const a = await account("histo-a@example.test");
    check(
      (await a.request("/api/collection/history")).data.points,
      [],
      "Pas de collection : aucun point",
    );

    // 2 × 10 € + 1 Reverse à 25 € + 3 × 2,50 € + 1 valeur saisie à 40 € = 92,50 €
    await a.save([
      rec(c1, 2),
      rec(c1, 1, { variant: "Reverse" }),
      rec(c2, 3),
      rec(c2, 1, { details: { estimatedValueCents: 4000 } }),
    ]);
    let h = (await a.request("/api/collection/history")).data;
    check(h.points.length, 1, "Un point après l'enregistrement");
    check(
      h.points[0].value,
      92.5,
      "Même calcul que l'appli (cote, Reverse, valeur saisie)",
    );
    check(h.points[0].copies, 7, "Exemplaires comptés");

    // Le scellé est compté à part de la collection ; un produit ouvert ne
    // compte pas.
    const sealed = (state) => ({
      id: state,
      productId: "sc-10",
      qty: 2,
      state,
      language: "fr",
    });
    await a.save([rec(c1, 1)], {
      sealed: [sealed("scelle"), sealed("ouvert")],
    });
    h = (await a.request("/api/collection/history")).data;
    check(
      [h.points[0].value, h.points[0].sealed, h.points[0].copies],
      [10, 200, 1],
      "Valeur des cartes et valeur du scellé séparées",
    );

    await a.save([rec(c1, 1)]);
    h = (await a.request("/api/collection/history")).data;
    check(h.points.length, 1, "Le point du jour est mis à jour, pas dupliqué");
    check(h.points[0].value, 10, "Valeur du jour à jour");

    // Lendemain : nouvelles cotes, enregistrement automatique de tous les comptes.
    clock = new Date("2026-11-21T03:00:00Z");
    updated = "2026-11-21T02:44:00+0100";
    table = new Map([
      [c1.id, { trend: 12 }],
      [c2.id, { trend: 2.5 }],
    ]);
    const b = await account("histo-b@example.test");
    await b.save([rec(c2, 2)]);
    check(
      await history.recordAll(),
      2,
      "Point du jour pour chaque compte avec collection",
    );
    check(
      await history.recordAll(),
      0,
      "Pas de second passage pour les mêmes cotes",
    );
    h = (await history.read(a.id)).points;
    check(
      h.map((p) => [p.day, p.value]),
      [
        ["2026-11-20", 10],
        ["2026-11-21", 12],
      ],
      "Un point par jour",
    );

    // Cotes indisponibles : aucun point, aucune fausse valeur à zéro.
    clock = new Date("2026-11-22T03:00:00Z");
    available = false;
    check(await history.recordAll(), 0, "Rien sans cotes");
    await a.save([rec(c1, 5)]);
    check(
      (await history.read(a.id)).points.length,
      2,
      "Pas de point sans cotes, même après un enregistrement",
    );

    // Comptes isolés.
    check(
      (await b.request("/api/collection/history")).data.points.map(
        (p) => p.value,
      ),
      [5],
      "Chaque compte ne voit que ses points",
    );
    check(
      (await new Browser().request("/api/collection/history")).status,
      401,
      "Historique réservé au compte connecté",
    );

    // Suppression du compte : ses points partent avec lui.
    await a.request("/api/auth/delete-account", { password, confirm: true });
    await db.exec("RESET ROLE");
    check(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM myvault.value_history WHERE owner_id=$1",
          [a.id],
        )
      ).rows[0].n,
      0,
      "Points supprimés avec le compte",
    );
    check(
      (
        await db.query(
          "SELECT count(*)::int AS n FROM myvault.value_history WHERE owner_id=$1",
          [b.id],
        )
      ).rows[0].n,
      1,
      "Points des autres comptes intacts",
    );
    console.log(
      `PASS: historique de la valeur — ${checks} contrôles (calcul, un point par jour, rien sans cotes, comptes isolés, suppression).`,
    );
  } finally {
    server.close();
    await db.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
