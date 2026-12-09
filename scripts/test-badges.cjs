// Badges (dist/js/collection/badges.js) : seuils, niveau atteint,
// progression vers le suivant, comptage des cartes (copies, différentes,
// extensions commencées et complètes, raretés spéciales, souhaits obtenus),
// secrets, médailles, rappel et grille.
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
  document: { addEventListener: () => {} },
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
    "\nthis.badgeMetrics = badgeMetrics; this.badgeLevel = badgeLevel; this.badgeSummary = badgeSummary; this.BADGE_FAMILIES = BADGE_FAMILIES; this.badgeGrid = badgeGrid; this.badgeEntries = badgeEntries; this.badgeNudge = badgeNudge; this.badgeMedal = badgeMedal; this.BADGE_SECRETS = BADGE_SECRETS;",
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
  wished: ["a-2", "b-2", "a-2"],
});
const { sets, ...rest } = m;
const plain = JSON.parse(JSON.stringify(rest));
check(
  JSON.stringify([...sets]),
  JSON.stringify([
    ["a", 2],
    ["b", 1],
  ]),
  "Cartes différentes par extension (extensions complétées du fil)",
);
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
    wishes: 1,
    perfectBinder: true,
    maxSame: 4,
    bothVersions: true,
    vintage: true,
    topValue: 150,
  },
  "Chiffres de la collection",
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
check(
  ctx.badgeLevel(family("wishes"), m).tier,
  0,
  "Un souhait obtenu : bronze",
);
check(
  ctx.badgeMetrics({ cards: [{ cardId: "a-1" }] }).wishes,
  null,
  "Souhaits inconnus : pas de niveau",
);
const summary = ctx.badgeSummary({
  copies: 5000,
  distinct: 0,
  started: 0,
  complete: 0,
  special: 0,
  filed: 0,
  value: 0,
  wishes: 0,
  maxSame: 10,
});
check(
  [summary.earned, summary.total],
  [5, 37],
  "4 niveaux + 1 secret sur 37 (8 badges × 4 + 5 secrets)",
);
check(
  ctx.BADGE_FAMILIES.map((f) => f.name).join(", "),
  "Collectionneur, Pokédex, Voyageur, Complétiste, Chasseur de raretés, Archiviste, Trésorier, Vœux exaucés",
  "Les 8 badges de la collection",
);
const entries = ctx.badgeEntries(m);
check(
  entries.some((e) => e.kind === "set" || e.key === "f:social"),
  false,
  "Plus de badges d'extension ni de badge Sociable",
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
// Médailles : une couleur d'anneau par niveau, dessin maison (pas d'emoji).
const collectorEntry = entries.find((e) => e.key === "f:collector");
const medals = [-1, 0, 1, 2, 3].map((tier) =>
  ctx.badgeMedal({ ...collectorEntry, tier }),
);
assert(
  new Set(medals.map((f) => f.replace(/medal\d+/g, ""))).size === 5,
  "5 médailles différentes (pas gagné, bronze, argent, or, diamant)",
);
assert(
  medals[4].includes("medal-shine") && !medals[3].includes("medal-shine"),
  "Seul le diamant a son anneau qui scintille",
);
assert(
  medals.every((html) => html.includes("medal-icon")) &&
    !/\p{Extended_Pictographic}/u.test(medals.join("")),
  "Dessin au centre, sans emoji",
);
const hidden = ctx.badgeMedal(
  entries.find((e) => e.kind === "secret" && !e.found),
);
assert(
  hidden.includes(">?<") && !hidden.includes("medal-icon"),
  "Secret pas découvert : « ? »",
);
checks += 4;
for (const f of ctx.BADGE_FAMILIES)
  assert(
    f.steps.every((s, i) => i === 0 || s > f.steps[i - 1]),
    "Seuils croissants : " + f.id,
  );
checks++;
const friendGrid = ctx.badgeGrid(m);
assert(
  friendGrid.includes("Ma collection") &&
    friendGrid.includes("Secrets") &&
    (friendGrid.match(/data-badge=/g) || []).length === 13,
  "Grille complète : 8 badges + 5 secrets",
);
const tab = ctx.badgeGrid(m, { tab: "secret" });
assert(
  (tab.match(/data-badge=/g) || []).length === 5 && tab.includes("???"),
  "Onglet Secrets : 5 badges, les cachés en « ??? »",
);
checks += 2;
console.log(
  `PASS: badges — ${checks} contrôles (seuils, niveaux, progression, comptage, extensions, secrets, souhaits, rappel, médailles, grille).`,
);
