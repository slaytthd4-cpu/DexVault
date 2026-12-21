// Compression des fichiers du site (server/http/compression.cjs) : contenu
// identique une fois décompressé, mise en mémoire inchangée, demandes
// conditionnelles, et aucun accès hors de dist/ ni aux fichiers cachés.
const fs = require("node:fs");
const http = require("node:http");
const zlib = require("node:zlib");
const assert = require("node:assert/strict");
const { createApp } = require("../server/app.cjs");

let checks = 0;
const check = (actual, expected, label) => {
  assert.deepEqual(actual, expected, label);
  checks++;
};

(async () => {
  const { app } = createApp(
    {
      query: async () => ({ rows: [] }),
      transaction: async (fn) => fn({ query: async () => ({ rows: [] }) }),
    },
    { origin: "http://127.0.0.1", secret: "c".repeat(64) },
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  // Requête brute : chemin envoyé tel quel, en-têtes choisis, corps non décodé.
  const get = (path, headers = {}, method = "GET") =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: server.address().port,
          path,
          method,
          headers,
        },
        (res) => {
          const parts = [];
          res.on("data", (c) => parts.push(c));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(parts),
            }),
          );
        },
      );
      req.on("error", reject);
      req.end();
    });
  try {
    const css = fs.readFileSync("dist/css/theme.css");
    const js = fs.readFileSync("dist/js/catalog/filters.js");

    // ---------- Brotli, gzip, sans compression ----------
    let r = await get("/css/theme.css?v=1", { "Accept-Encoding": "br, gzip" });
    check(r.status, 200, "styles servis");
    check(r.headers["content-encoding"], "br", "Brotli préféré");
    check(zlib.brotliDecompressSync(r.body).equals(css), true, "contenu exact");
    check(r.headers["content-type"], "text/css; charset=utf-8", "type");
    check(
      r.headers["cache-control"],
      "public, max-age=31536000, immutable",
      "fichier versionné gardé un an, comme avant",
    );
    assert.match(r.headers.vary, /Accept-Encoding/);
    checks++;
    assert(r.body.length < css.length / 3, "au moins trois fois plus léger");
    checks++;
    check(
      r.headers["content-security-policy"] !== undefined,
      true,
      "règle de sécurité toujours envoyée",
    );
    const etag = r.headers.etag;

    r = await get("/js/catalog/filters.js", { "Accept-Encoding": "gzip" });
    check(r.headers["content-encoding"], "gzip", "gzip si pas de Brotli");
    check(zlib.gunzipSync(r.body).equals(js), true, "contenu exact (gzip)");
    check(r.headers["cache-control"], "no-cache", "sans ?v= : revérifié");

    r = await get("/css/theme.css?v=1", {});
    check(r.headers["content-encoding"], undefined, "sans demande : brut");
    check(r.body.equals(css), true, "contenu brut exact");

    r = await get("/css/theme.css?v=1", { "Accept-Encoding": "identity" });
    check(r.headers["content-encoding"], undefined, "identity : brut");

    // ---------- Demandes conditionnelles et partielles ----------
    r = await get("/css/theme.css?v=1", {
      "Accept-Encoding": "br",
      "If-None-Match": etag,
    });
    check(r.status, 304, "inchangé : réponse vide");
    check(r.body.length, 0, "304 sans corps");

    r = await get("/css/theme.css", {
      "Accept-Encoding": "br",
      Range: "bytes=0-9",
    });
    check(r.status, 206, "demande partielle : comme avant");
    check(r.headers["content-encoding"], undefined, "partielle non compressée");

    r = await get("/css/theme.css", { "Accept-Encoding": "br" }, "HEAD");
    check(r.status, 200, "HEAD");
    check(r.body.length, 0, "HEAD sans corps");

    // ---------- Fichiers non concernés ----------
    r = await get("/assets/dexvault-512.png", { "Accept-Encoding": "br" });
    check(
      r.headers["content-encoding"],
      undefined,
      "image PNG non recompressée",
    );
    r = await get("/js/catalog/types.js", { "Accept-Encoding": "br" });
    check(r.status, 200, "fichier existant");
    r = await get("/robots.txt", { "Accept-Encoding": "br" });
    check(r.headers["content-encoding"], undefined, "petit fichier : brut");
    check(r.status, 200, "petit fichier servi");
    r = await get("/inexistant.js", { "Accept-Encoding": "br" });
    check(r.status, 404, "fichier absent : 404");

    // ---------- Sécurité : rien hors de dist/, pas de fichier caché ----------
    for (const path of [
      "/../server/app.cjs",
      "/..%2fserver%2fapp.cjs",
      "/%2e%2e/server/app.cjs",
      "/css/..%2f..%2fserver%2fapp.cjs",
      "/..%5cserver%5capp.cjs",
      "/.git/config",
      "/%2egit/config",
      "/css/%00theme.css",
      "/%E0%A4%A.js",
    ]) {
      r = await get(path, { "Accept-Encoding": "br, gzip" });
      assert(
        r.status >= 400 && !/createApp/.test(r.body.toString()),
        "refusé : " + path + " (" + r.status + ")",
      );
      checks++;
    }

    // ---------- Mémoire : fichier modifié sur le disque ----------
    const tmp = "dist/css/zz-test-compression.css";
    try {
      fs.writeFileSync(tmp, "a{color:red}".repeat(200));
      r = await get("/css/zz-test-compression.css", {
        "Accept-Encoding": "br",
      });
      const first = zlib.brotliDecompressSync(r.body).toString();
      await new Promise((resolve) => setTimeout(resolve, 20));
      fs.writeFileSync(tmp, "b{color:blue}".repeat(200));
      const later = new Date(Date.now() + 5000);
      fs.utimesSync(tmp, later, later);
      r = await get("/css/zz-test-compression.css", {
        "Accept-Encoding": "br",
      });
      const second = zlib.brotliDecompressSync(r.body).toString();
      check(
        [first.startsWith("a{"), second.startsWith("b{")],
        [true, true],
        "un fichier modifié est recompressé",
      );
    } finally {
      fs.rmSync(tmp, { force: true });
    }

    // ---------- Catalogue : gzip tout de suite, puis Brotli ----------
    const catalog = fs.readFileSync("dist/data/catalog.json");
    r = await get("/data/catalog.json", { "Accept-Encoding": "br, gzip" });
    check(r.headers["content-encoding"], "gzip", "catalogue : gzip d'abord");
    check(
      zlib.gunzipSync(r.body).equals(catalog),
      true,
      "catalogue exact (gzip)",
    );
    let brotliReady = null;
    for (let i = 0; i < 300 && !brotliReady; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      r = await get("/data/catalog.json", { "Accept-Encoding": "br, gzip" });
      if (r.headers["content-encoding"] === "br") brotliReady = r;
    }
    check(!!brotliReady, true, "catalogue : Brotli une fois prêt");
    check(
      zlib.brotliDecompressSync(brotliReady.body).equals(catalog),
      true,
      "catalogue exact (Brotli)",
    );
    assert(brotliReady.body.length < (catalog.length * 6) / 100);
    checks++;
    r = await get("/data/catalog.json", {
      "Accept-Encoding": "br",
      "If-None-Match": brotliReady.headers.etag,
    });
    check(r.status, 304, "catalogue inchangé : 304");
    r = await get("/data/catalog.json", { "Accept-Encoding": "gzip" });
    check(r.headers["content-encoding"], "gzip", "catalogue : gzip si demandé");
    r = await get("/data/catalog.json", {});
    check(
      r.headers["content-encoding"],
      undefined,
      "catalogue brut sans demande",
    );
    check(r.body.equals(catalog), true, "catalogue brut exact");

    console.log(
      `PASS: compression — ${checks} contrôles (Brotli/gzip, contenu exact, mise en mémoire inchangée, 304, Range, HEAD, images et petits fichiers bruts, catalogue en gzip puis Brotli, aucun accès hors de dist/ ni aux fichiers cachés).`,
    );
  } finally {
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
