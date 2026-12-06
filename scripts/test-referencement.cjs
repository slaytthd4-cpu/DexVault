// Référencement : « www. » renvoie vers l'adresse principale, et la clé
// IndexNow (qui prévient Bing des nouvelles pages) est bien servie.
const fs = require("node:fs"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const { createApp } = require("../server/app.cjs");

const db = {
  query: async () => ({ rows: [] }),
  transaction: async (fn) => fn({ query: async () => ({ rows: [] }) }),
};

function request(port, { host, path, method = "GET" }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path, method, headers: { Host: host } },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({ statusCode: res.statusCode, headers: res.headers, body }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function withServer(origin, check) {
  const { app } = createApp(db, { origin, secret: "f".repeat(64) });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    await check(server.address().port);
  } finally {
    server.close();
  }
}

(async () => {
  await withServer("https://dexvault.fr", async (port) => {
    let res = await request(port, {
      host: "www.dexvault.fr",
      path: "/connexion?ami=sacha",
    });
    assert.equal(res.statusCode, 301, "www : redirection définitive");
    assert.equal(
      res.headers.location,
      "https://dexvault.fr/connexion?ami=sacha",
      "même page et mêmes paramètres",
    );
    res = await request(port, { host: "WWW.DexVault.fr", path: "/" });
    assert.equal(res.statusCode, 301, "majuscules : même redirection");
    res = await request(port, {
      host: "www.dexvault.fr",
      path: "/api/auth/login",
      method: "POST",
    });
    assert.equal(res.statusCode, 308, "un envoi reste un envoi");
    res = await request(port, {
      host: "www.dexvault.fr",
      path: "//ailleurs.fr",
    });
    assert.equal(
      res.headers.location,
      "https://dexvault.fr//ailleurs.fr",
      "jamais vers un autre site",
    );
    res = await request(port, { host: "dexvault.fr", path: "/connexion" });
    assert.equal(res.statusCode, 200, "adresse principale servie normalement");
    res = await request(port, {
      host: "autre.dexvault.fr",
      path: "/connexion",
    });
    assert.equal(res.statusCode, 200, "autres adresses inchangées");
  });

  // Site d'essai : caché des moteurs de recherche, page par page et robots.txt.
  await withServer("https://beta.dexvault.fr", async (port) => {
    let res = await request(port, {
      host: "beta.dexvault.fr",
      path: "/connexion",
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["x-robots-tag"], "noindex, nofollow");
    res = await request(port, {
      host: "beta.dexvault.fr",
      path: "/robots.txt",
    });
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /Disallow: \/\n/);
  });
  // Le vrai site, lui, reste visible.
  await withServer("https://dexvault.fr", async (port) => {
    const res = await request(port, {
      host: "dexvault.fr",
      path: "/connexion",
    });
    assert.equal(res.headers["x-robots-tag"], undefined);
  });

  // Aperçu local : aucune redirection.
  await withServer("http://127.0.0.1", async (port) => {
    const res = await request(port, { host: "127.0.0.1", path: "/connexion" });
    assert.equal(res.statusCode, 200);
  });

  // Clé IndexNow : un seul fichier dist/<32 caractères hexadécimaux>.txt dont
  // le contenu est la clé elle-même, servi à la racine du site.
  const keys = fs
    .readdirSync("dist")
    .filter((name) => /^[0-9a-f]{32}\.txt$/.test(name));
  assert.equal(keys.length, 1, "une seule clé IndexNow dans dist/");
  const key = keys[0].slice(0, 32);
  assert.equal(fs.readFileSync("dist/" + keys[0], "utf8").trim(), key);
  await withServer("https://dexvault.fr", async (port) => {
    const res = await request(port, {
      host: "dexvault.fr",
      path: "/" + keys[0],
    });
    assert.equal(res.statusCode, 200, "clé IndexNow servie");
    assert.equal(res.body.trim(), key);
  });

  // Le plan du site ne liste que l'adresse principale (celle envoyée à IndexNow).
  const sitemap = fs.readFileSync("dist/sitemap.xml", "utf8");
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert(urls.length > 0);
  for (const url of urls) assert(url.startsWith("https://dexvault.fr/"), url);

  console.log(
    "PASS: référencement — www renvoie vers dexvault.fr, clé IndexNow servie.",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
