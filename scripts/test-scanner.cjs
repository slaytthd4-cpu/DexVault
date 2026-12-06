// Scanner : lecture du numéro, choix par l'image, réimpressions à même
// illustration, et refus de proposer une carte au hasard.
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const ctx = { console, atob, Uint8Array, Map, Set, Math };
vm.createContext(ctx);
for (const file of [
  "dist/js/scanner/card-hash.js",
  "dist/js/scanner/matcher.js",
])
  vm.runInContext(fs.readFileSync(file, "utf8"), ctx, { filename: file });
const run = (code, values = {}) => {
  Object.assign(ctx, values);
  return vm.runInContext(code, ctx);
};

// Empreintes de test : 64 octets ; on règle la distance en inversant des bits.
const base = (seed) => {
  // mulberry32 : suite pseudo-aléatoire de bonne qualité
  let a = seed * 2654435761;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) & 255;
  };
  return Uint8Array.from({ length: 64 }, next);
};
const flip = (hash, bits) => {
  const h = Uint8Array.from(hash);
  for (let i = 0; i < bits; i++) h[i >> 3] ^= 1 << (i & 7);
  return h;
};
const catalog = {
  sets: [
    { id: "sv10.5w", abbr: "WHT" },
    { id: "sv10.5b", abbr: "BLK" },
    { id: "old", abbr: "" },
  ],
  cards: [
    {
      id: "sv10.5w-165",
      setId: "sv10.5w",
      localId: "165",
      official: 86,
      name: "Farfaduvet-ex",
    },
    {
      id: "sv10.5w-001",
      setId: "sv10.5w",
      localId: "001",
      official: 86,
      name: "Larveyette",
    },
    {
      id: "sv10.5b-001",
      setId: "sv10.5b",
      localId: "001",
      official: 86,
      name: "Pomdepik",
    },
    {
      id: "reprint-a",
      setId: "sv10.5w",
      localId: "050",
      official: 86,
      name: "Pikachu",
    },
    {
      id: "reprint-b",
      setId: "sv10.5b",
      localId: "051",
      official: 86,
      name: "Pikachu",
    },
    {
      id: "blank-7",
      setId: "old",
      localId: "7",
      official: 102,
      name: "Image vide",
    },
    {
      id: "old-4",
      setId: "old",
      localId: "4",
      official: 102,
      name: "Dracaufeu",
    },
  ],
};
const hashes = {
  "sv10.5w-165": base(1),
  "sv10.5w-001": base(2),
  "sv10.5b-001": base(3),
  "reprint-a": base(4),
  "reprint-b": flip(base(4), 6), // même illustration, presque identique
  "blank-7": new Uint8Array(64), // image du catalogue vide : empreinte anormale
};
const ids = Object.keys(hashes);
const bytes = Buffer.concat(ids.map((id) => Buffer.from(hashes[id])));
run("matcher = createCardMatcher(catalog, index)", {
  catalog,
  index: { ids, hashes: bytes.toString("base64") },
});
const identify = (input) => run("matcher.identifyCard(input)", { input });

// Lecture du numéro, malgré les O et I confondus.
const read = run("readCardNumber(t, new Set(['WHT','BLK']))", {
  t: "H WHT FR 1O5/O86 ©2025",
});
assert.equal(read.number, 105);
assert.equal(read.total, 86);
assert.deepEqual([...read.codes], ["WHT"]);
assert.equal(run("readCardNumber('aucun numéro').number"), null);

// Image seule, nette : sûr.
let r = identify({ hash: flip(hashes["sv10.5w-165"], 60) });
assert.equal(r.status, "sure");
assert.equal(r.card.id, "sv10.5w-165");
// Ressemblance évidente : affichée dès la première image…
assert.equal(r.instant, true);
// …moins nette mais sûre : il faut la revoir une fois.
r = identify({ hash: flip(hashes["sv10.5w-165"], 130) });
assert.equal(r.status, "sure");
assert.equal(r.instant, false);
// Seuil élargi (150 bits) : encore sûr à 145, plus rien au-delà.
r = identify({ hash: flip(hashes["sv10.5w-165"], 145) });
assert.equal(r.status, "sure");
assert.equal(r.card.id, "sv10.5w-165");
assert.equal(
  identify({ hash: flip(hashes["sv10.5w-165"], 160) }).status,
  "none",
);
// Une réimpression à la même illustration n'est jamais affichée d'emblée.
assert.notEqual(identify({ hash: flip(hashes["reprint-a"], 2) }).instant, true);

// Image floue mais bon numéro lu : sûr grâce au numéro.
r = identify({ hash: flip(hashes["sv10.5w-165"], 170), text: "WHT 165/086" });
assert.equal(r.status, "sure");
assert.equal(r.card.id, "sv10.5w-165");

// Même numéro dans deux extensions : le code d'extension tranche…
r = identify({ text: "BLK 001/086" });
assert.equal(r.status, "sure");
assert.equal(r.card.id, "sv10.5b-001");
// …sinon l'image…
r = identify({ hash: flip(hashes["sv10.5w-001"], 40), text: "001/086" });
assert.equal(r.card.id, "sv10.5w-001");
// …et sans image ni code, on demande.
r = identify({ text: "001/086" });
assert.equal(r.status, "choice");
assert.equal(r.cards.length, 2);

// Réimpressions à la même illustration : on demande laquelle.
r = identify({ hash: flip(hashes["reprint-a"], 10) });
assert.equal(r.status, "choice");
assert.deepEqual([...r.cards.map((c) => c.id)].sort(), [
  "reprint-a",
  "reprint-b",
]);

// Carte sans empreinte (ancienne) : reconnue par son numéro seul.
r = identify({ text: "4/102" });
assert.equal(r.status, "sure");
assert.equal(r.card.id, "old-4");

// Un code d'extension contradictoire ne valide pas un numéro seul.
assert.equal(identify({ text: "BLK 165/086" }).status, "none");
// Une image nette et un numéro contradictoires exigent une confirmation.
r = identify({ hash: flip(hashes["sv10.5w-165"], 10), text: "BLK 001/086" });
assert.equal(r.status, "choice");
assert.equal(r.by, "conflict");
assert(r.cards.some((c) => c.id === "sv10.5w-165"));
assert(r.cards.some((c) => c.id === "sv10.5b-001"));
// Deux observations non consécutives ne suffisent pas.
assert.equal(run(`stableScanResult(["sure:a", "none"], "sure:a", 2)`), false);
assert.equal(run(`stableScanResult(["none", "sure:a"], "sure:a", 2)`), true);
assert.equal(
  run(`stableScanResult(["choice:a", "none", "choice:a"], "choice:a", 3)`),
  false,
);

// Rien de fiable : aucune carte proposée.
r = identify({ hash: base(99) });
assert.equal(r.status, "none");
r = identify({ hash: flip(hashes["sv10.5w-165"], 200), text: "illisible" });
assert.equal(r.status, "none");

// Image sans détail (surface unie, flou) : jamais une carte, même proche.
const flat = flip(hashes["sv10.5w-165"], 10);
flat.detail = 1;
assert.equal(identify({ hash: flat }).status, "none");
flat.detail = 15;
assert.equal(identify({ hash: flat }).status, "sure");

// Empreinte : même image → distance 0 ; image très différente → loin.
const rgba = (f) =>
  Uint8ClampedArray.from({ length: 32 * 44 * 4 }, (_, i) =>
    f(Math.floor(i / 4)),
  );
const h1 = run("hashFromRgba(p)", { p: rgba((i) => (i * 7) % 255) });
const h2 = run("hashFromRgba(p)", { p: rgba((i) => (i * 7) % 255) });
const h3 = run("hashFromRgba(p)", { p: rgba((i) => 255 - ((i * 13) % 255)) });
assert.equal(run("hashDistance(a, 0, b)", { a: h1, b: h2 }), 0);
assert(run("hashDistance(a, 0, b)", { a: h1, b: h3 }) > 100);
const uniform = run("hashFromRgba(p)", { p: rgba(() => 120) });
assert(uniform.detail < 1, "surface unie : aucun détail");
assert(h1.detail > 6, "image variée : du détail");

// Cadrages autour d'une carte repérée : plus grands et légèrement penchés.
const framings = run(
  "cardFramings({ x: 100, y: 100, w: 200, h: 280 }, { x: 90, y: 90, w: 220, h: 300 })",
);
assert(
  framings.some((b) => b.w > 200 && !b.angle),
  "cadrage agrandi",
);
assert(
  framings.some((b) => b.angle > 0) && framings.some((b) => b.angle < 0),
  "cadrages penchés",
);
// Empreinte anormale (image vide) : jamais reconnue par l'image seule, même
// face à une image presque identique ; son numéro la retrouve toujours.
assert.equal(identify({ hash: flip(hashes["blank-7"], 4) }).status, "none");
r = identify({ text: "7/102" });
assert.equal(r.status, "sure");
assert.equal(r.card.id, "blank-7");
// Affinage : six petits cadrages autour du meilleur, penché compris.
const refined = run("refineFramings(b)", {
  b: { x: 10, y: 20, w: 100, h: 140, angle: 0.04 },
});
assert.equal(refined.length, 6);
assert(refined.every((b) => b.angle === 0.04 && Math.abs(b.w - 100) <= 3));
// Moyenne d'images : le bruit s'annule, une carte qui bouge repart de zéro.
const avg = run("createFrameAverager(4)");
const box = { x: 0, y: 0, w: 100, h: 140 };
avg.add(Uint8ClampedArray.from([100, 200]), box);
const mean = avg.add(Uint8ClampedArray.from([120, 180]), box);
assert.equal(mean.count, 2);
assert.deepEqual([...mean.rgba], [110, 190]);
assert.equal(
  avg.add(Uint8ClampedArray.from([0, 0]), { ...box, x: 50 }).count,
  1,
);

console.log(
  "PASS: scanner — numéro lu (O/I corrigés), code d'extension, image, réimpressions à confirmer, cartes sans image, aucune carte au hasard.",
);
