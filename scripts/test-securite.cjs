// Règle de sécurité du navigateur (Content-Security-Policy) : envoyée avec les
// pages, stricte sur les scripts, et aucun code « en ligne » dans l'appli
// (qu'elle bloquerait).
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const {
  createApp,
  CONTENT_SECURITY_POLICY: csp,
} = require("../server/app.cjs");

const rule = (name) =>
  csp.split("; ").find((part) => part.startsWith(name + " ")) || "";
assert.match(
  rule("script-src"),
  /^script-src 'self'( 'wasm-unsafe-eval')?$/,
  "scripts : seulement ceux du site",
);
assert(
  !/'unsafe-inline'|'unsafe-eval'/.test(rule("script-src")),
  "aucun script en ligne ni eval",
);
assert.equal(rule("object-src"), "object-src 'none'");
assert.equal(rule("frame-ancestors"), "frame-ancestors 'none'");
assert.equal(rule("base-uri"), "base-uri 'self'");

// Aucun gestionnaire « onclick=… », « onerror=… » ni <script> en ligne.
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "vendor") walk(full);
    } else if (/\.(js|html)$/.test(entry.name)) files.push(full);
  }
};
walk("dist");
files.push("server/collection.html");
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  assert(
    !/\son[a-z]+\s*=\s*\\?["']/.test(text),
    "code en ligne interdit : " + file,
  );
  if (file.endsWith(".html"))
    assert(
      !/<script(?![^>]*\bsrc=)[^>]*>/.test(text),
      "script en ligne interdit : " + file,
    );
}

(async () => {
  const { app } = createApp(
    {
      query: async () => ({ rows: [] }),
      transaction: async (fn) => fn({ query: async () => ({ rows: [] }) }),
    },
    { origin: "http://127.0.0.1", secret: "f".repeat(64) },
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    for (const url of ["/connexion", "/css/base.css", "/api/inconnu"]) {
      const res = await fetch(
        `http://127.0.0.1:${server.address().port}${url}`,
      );
      assert.equal(
        res.headers.get("content-security-policy"),
        csp,
        "règle envoyée : " + url,
      );
    }
  } finally {
    server.close();
  }
  console.log(
    `PASS: sécurité du navigateur — règle stricte envoyée partout, aucun code en ligne dans ${files.length} fichiers.`,
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
