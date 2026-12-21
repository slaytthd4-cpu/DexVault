// Appli Android : fichier /.well-known/assetlinks.json (server/android.cjs)
// et icône adaptative du manifeste.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { createApp } = require("../server/app.cjs");
const { assetLinks, ANDROID_PACKAGE } = require("../server/android.cjs");

const KEY = Array.from({ length: 32 }, (_, i) =>
  i.toString(16).padStart(2, "0").toUpperCase(),
).join(":");
let checks = 0;
const check = (ok, label) => {
  assert(ok, label);
  checks++;
};

check(ANDROID_PACKAGE === "fr.dexvault.app", "nom définitif de l'appli");
check(assetLinks({ fingerprints: [] }) === null, "sans empreinte : rien");
const links = assetLinks({ fingerprints: [KEY.toLowerCase(), " " + KEY] });
check(
  links[0].target.package_name === "fr.dexvault.app" &&
    links[0].target.namespace === "android_app" &&
    links[0].relation[0] === "delegate_permission/common.handle_all_urls",
  "format attendu par Android",
);
check(
  JSON.stringify(links[0].target.sha256_cert_fingerprints) ===
    JSON.stringify([KEY]),
  "empreinte en majuscules, sans doublon",
);
for (const bad of [
  "AB:CD",
  KEY + ":00",
  KEY.replaceAll(":", ""),
  "ZZ" + KEY.slice(2),
])
  check(
    assert.throws(() => assetLinks({ fingerprints: [bad] })) === undefined,
    "empreinte invalide refusée : " + bad,
  );
check(
  assert.throws(() =>
    assetLinks({ packageName: "DexVault", fingerprints: [KEY] }),
  ) === undefined,
  "nom d'appli invalide refusé",
);
// Les empreintes enregistrées dans le code doivent être valides.
check(assetLinks() === null || assetLinks().length === 1, "réglage du code");

// Icône adaptative : fichier présent, carré de 512 px (en-tête PNG).
const manifest = JSON.parse(
  fs.readFileSync("dist/manifest.webmanifest", "utf8"),
);
const maskable = manifest.icons.find((i) => i.purpose === "maskable");
const png = fs.readFileSync("dist" + maskable.src);
check(
  png.readUInt32BE(16) === 512 && png.readUInt32BE(20) === 512,
  "icône adaptative 512 × 512",
);

// Écran d'ouverture de l'appli installée : même bleu nuit que l'intro
// (sinon un écran blanc passe entre le lancement et l'intro sombre).
const introBg = fs
  .readFileSync("dist/css/intro.css", "utf8")
  .match(/data-theme="sombre"\] #intro \{\s*--intro-bg: (#[0-9a-f]{6})/)?.[1];
check(
  !!introBg &&
    manifest.background_color === introBg &&
    manifest.theme_color === introBg,
  "écran d'ouverture du bleu de l'intro",
);

// Configuration de l'appli (android/twa-manifest.json) : même nom que le lien
// de confiance, adresse du site, icônes publiées par le site.
const twa = JSON.parse(fs.readFileSync("android/twa-manifest.json", "utf8"));
check(twa.packageId === ANDROID_PACKAGE, "même nom d'appli partout");
check(
  twa.host === "dexvault.fr" && twa.fullScopeUrl === "https://dexvault.fr/",
  "adresse du site",
);
check(
  twa.backgroundColor.toLowerCase() === introBg,
  "écran d'ouverture de l'appli Android du bleu de l'intro",
);
check(
  /^\/\?/.test(twa.startUrl),
  "ouverture sur « / » avec paramètre (connexion directe sans compte)",
);
for (const key of ["iconUrl", "maskableIconUrl", "monochromeIconUrl"]) {
  const url = new URL(twa[key]);
  check(
    url.origin === "https://dexvault.fr" &&
      fs.existsSync("dist" + url.pathname),
    "icône publiée par le site : " + key,
  );
}
check(
  twa.signingKey.alias === "dexvault" && twa.enableNotifications === true,
  "clé et notifications",
);
// La bibliothèque Android de Google exige Android 7 (version 24) au minimum.
check(twa.minSdkVersion >= 24, "Android 7 minimum");
const pinned = JSON.parse(fs.readFileSync("android/package.json", "utf8"));
check(
  /^\d+\.\d+\.\d+$/.test(pinned.dependencies["@bubblewrap/cli"]),
  "version de Bubblewrap figée",
);

const db = {
  query: async () => ({ rows: [] }),
  transaction: async (fn) => fn({ query: async () => ({ rows: [] }) }),
};
async function serve(android) {
  const { app } = createApp(db, {
    origin: "http://127.0.0.1",
    secret: "f".repeat(64),
    android,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${server.address().port}/.well-known/assetlinks.json`;
  try {
    return await fetch(url, { redirect: "manual" });
  } finally {
    server.close();
  }
}

(async () => {
  const empty = await serve({ fingerprints: [] });
  check(empty.status === 404, "sans appli : 404");
  const res = await serve({ fingerprints: [KEY] });
  check(res.status === 200, "réponse directe, sans redirection");
  check(
    res.headers.get("content-type").startsWith("application/json"),
    "type JSON",
  );
  check(
    (await res.json())[0].target.sha256_cert_fingerprints[0] === KEY,
    "empreinte servie",
  );
  console.log(
    `PASS: appli Android — ${checks} contrôles (assetlinks.json : format, empreintes, 404 sans appli ; icônes ; configuration de l'appli).`,
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
