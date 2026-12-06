// Badges à niveaux (dist/js/collection/badges.js) : seuils, niveau atteint,
// progression vers le suivant, comptage des cartes (copies, différentes,
// extensions commencées et complètes, raretés spéciales).
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");

const cards = [
  { id: "a-1", setId: "a", rarity: "Commune" },
  { id: "a-2", setId: "a", rarity: "Illustration rare" },
  { id: "b-1", setId: "b", rarity: "Hyper rare" },
  { id: "b-2", setId: "b", rarity: "Commune" },
];
const ctx = {
  byCard: new Map(cards.map((c) => [c.id, c])),
  bySet: new Map([
    ["a", { id: "a", name: "Alpha", available: 2, releaseDate: "1999-01-09" }],
    ["b", { id: "b", name: "Bêta", available: 5, releaseDate: "2024-03-01" }],
  ]),
  setLogo: (set) => `<span class="set-logo">${set.id}</span>`,
  esc: (s) => String(s),
  catalogSetId: (id) => id,
  cardRarities: () => new Map(cards.map((c) => [c.id, c.rarity])),
  rarityHolo: (r) =>
    ({ "Illustration rare": "art", "Hyper rare": "gold" })[r] || "",
  historyAxis: new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }),
};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync("dist/js/collection/badges.js", "utf8") +
    "\nthis.badgeMetrics = badgeMetrics; this.badgeLevel = badgeLevel; this.badgeSummary = badgeSummary; this.BADGE_FAMILIES = BADGE_FAMILIES; this.badgeGrid = badgeGrid; this.badgeEntries = badgeEntries; this.badgeShowcase = badgeShowcase; this.badgeNudge = badgeNudge; this.medalFrame = medalFrame;",
  ctx,
);
let checks = 0;
const check = (a, b, label) => {
  assert.deepEqual(a, b, label);
  checks++;
};
const family = (id) => ctx.BADGE_FAMILIES.find((f) => f.id === id);

const m = ctx.badgeMetrics({
  cards: [
    { cardId: "a-1", qty: 3, variant: "Normale" },
    { cardId: "a-1", qty: 1, variant: "Reverse" },
    { cardId: "a-2", qty: 1 },
    { cardId: "b-1", qty: 2 },
    { cardId: "inconnue", qty: 5 },
  ],
  binders: [{ capacity: 9, filled: 9 }],
  filed: 4,
  value: 120,
  topValue: 150,
  friends: null,
});
const { sets, ...plain } = m;
check(
  plain,
  {
    copies: 12,
    distinct: 3,
    started: 2,
    complete: 1,
    special: 2,
    filed: 4,
    value: 120,
    friends: null,
    perfectBinder: true,
    maxSame: 4,
    bothVersions: true,
    vintage: true,
    topValue: 150,
  },
  "Chiffres de la collection",
);
check(
  JSON.stringify([...sets]),
  JSON.stringify([
    ["a", 2],
    ["b", 1],
  ]),
  "Cartes différentes par extension",
);
const collector = family("collector");
check(ctx.badgeLevel(collector, { copies: 0 }).tier, -1, "Aucun niveau");
check(
  ctx.badgeLevel(collector, { copies: 49 }).tier,
  -1,
  "Juste avant le bronze",
);
check(
  ctx.badgeLevel(collector, { copies: 50 }).tier,
  0,
  "Bronze au seuil exact",
);
check(ctx.badgeLevel(collector, { copies: 250 }).tier, 1, "Argent");
check(ctx.badgeLevel(collector, { copies: 1000 }).tier, 2, "Or");
const top = ctx.badgeLevel(collector, { copies: 99999 });
check(
  [top.tier, top.next, top.progress],
  [3, null, 1],
  "Diamant : niveau maximum",
);
const mid = ctx.badgeLevel(collector, { copies: 150 });
check(
  [mid.tier, mid.next, mid.progress],
  [0, 250, 0.5],
  "Progression vers l'argent",
);
check(
  ctx.badgeLevel(family("treasurer"), { value: null }),
  null,
  "Valeur inconnue : pas de niveau",
);
check(
  ctx.badgeLevel(family("completist"), m).tier,
  0,
  "Une extension complète : bronze",
);
check(ctx.badgeLevel(family("hunter"), m).tier, 0, "Cartes spéciales comptées");
const summary = ctx.badgeSummary({
  copies: 5000,
  distinct: 0,
  started: 0,
  complete: 0,
  special: 0,
  filed: 0,
  value: 0,
  friends: 0,
});
check([summary.earned, summary.total], [4, 32], "4 niveaux sur 32");

// Badges d'extension : 25 / 50 / 75 / 100 % (arrondi au-dessus).
const entries = ctx.badgeEntries(m);
const setA = entries.find((e) => e.key === "s:a"),
  setB = entries.find((e) => e.key === "s:b");
check([setA.tier, setA.level.next], [3, null], "Extension complète : diamant");
check(
  [setB.tier, setB.level.next],
  [-1, 2],
  "1 carte sur 5 : 2 cartes (25 %) pour le bronze",
);
// Badges secrets.
const found = entries
  .filter((e) => e.kind === "secret" && e.found)
  .map((e) => e.key)
  .sort();
check(
  JSON.stringify(found),
  JSON.stringify(["x:nugget", "x:perfect", "x:twins", "x:vintage"]),
  "Secrets découverts",
);
check(
  JSON.stringify(
    ctx
      .badgeEntries(ctx.badgeMetrics({ cards: [{ cardId: "b-2", qty: 10 }] }))
      .filter((e) => e.found)
      .map((e) => e.key),
  ),
  JSON.stringify(["x:obsessed"]),
  "Obsessionnel : 10 exemplaires de la même carte",
);
const unknownValue = ctx.badgeEntries(
  ctx.badgeMetrics({ cards: [{ cardId: "b-2", qty: 1 }] }),
);
assert(
  !unknownValue.find((e) => e.key === "x:nugget").found,
  "Valeur inconnue : pas de Pépite",
);
checks++;
// Vitrine : seulement les badges obtenus, dans l'ordre choisi.
const showcase = ctx.badgeShowcase(m, ["x:vintage", "f:collector", "s:a"]);
assert(
  showcase.includes("🕰️") &&
    showcase.includes("set-logo") &&
    !showcase.includes("🗂️"),
  "Vitrine : badge non obtenu ignoré",
);
checks++;
// Rappel : 48 cartes → plus que 2 pour Collectionneur bronze.
const nudge = ctx.badgeNudge({
  ...ctx.badgeMetrics({ cards: [{ cardId: "zz", qty: 48 }] }),
  value: null,
});
assert(
  nudge.includes("Plus que 2 cartes") && nudge.includes("Collectionneur"),
  nudge,
);
checks++;
// Médailles : un dessin différent par niveau.
const frames = ["bronze", "silver", "gold", "diamond", "secret", "locked"].map(
  (k) => ctx.medalFrame(k),
);
assert(
  new Set(frames.map((f) => f.replace(/medal\d+/g, ""))).size === 6,
  "6 médailles différentes",
);
assert(
  frames[2].includes("<ellipse") &&
    frames[3].includes("<polygon") &&
    !frames[0].includes('<path d="M33'),
  "Lauriers pour l'or, pierre pour le diamant, pas de ruban pour le bronze",
);
checks += 2;
for (const f of ctx.BADGE_FAMILIES)
  assert(
    f.steps.every((s, i) => i === 0 || s > f.steps[i - 1]),
    "Seuils croissants : " + f.id,
  );
checks++;
const friendGrid = ctx.badgeGrid({ ...m, friends: null }, { self: false });
assert(
  !friendGrid.includes("Sociable"),
  "Le nombre d'amis d'un ami n'est pas affiché",
);
checks++;
console.log(
  `PASS: badges — ${checks} contrôles (seuils, niveaux, progression, comptage, extensions, secrets, vitrine, rappel, médailles, vue d'un ami).`,
);
