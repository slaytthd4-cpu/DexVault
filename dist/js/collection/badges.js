/**
 * Badges, calculés à partir de la collection (rien n'est enregistré : ils
 * suivent les ajouts et les retraits). Deux sortes :
 * - 8 badges à niveaux (bronze, argent, or, diamant) : Collectionneur… ;
 * - 5 badges secrets, cachés jusqu'à leur découverte.
 * Médailles rondes en verre : anneau de la couleur du niveau, dessin au
 * centre (icônes maison, pas d'emoji). Page en deux onglets (Ma collection,
 * Secrets) ; toucher un badge ouvre sa fiche avec les 4 niveaux.
 * Un badge gagné pendant un ajout s'annonce par une petite fenêtre en verre
 * en haut de l'écran, qui disparaît seule (bronze et argent). Les grands
 * badges (or, diamant, secrets) ont droit à une vraie fête plein écran
 * (demande d'Evan, 09/12/2026) : médaille qui arrive en tournant, onde de
 * choc, rayons, confettis, tuile en verre.
 * Pas de vitrine de badges sous le pseudo (choix d'Evan, 07/12/2026).
 */
const BADGE_TIERS = [
  { key: "bronze", label: "Bronze" },
  { key: "silver", label: "Argent" },
  { key: "gold", label: "Or" },
  { key: "diamond", label: "Diamant" },
];

// Dessins du centre des médailles (traits blancs, grille 24 × 24).
const BADGE_ICONS = {
  cards:
    '<rect x="6" y="4" width="11" height="15" rx="2"/><path d="M9 20h9a2 2 0 0 0 2-2V8"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 8h6"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  trophy:
    '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M10 17h4"/>',
  spark:
    '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16v4M17 18h4"/>',
  binder:
    '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M3 8h4M3 16h4"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5a3.5 3.5 0 1 0 0 5M8 11h5M8 13h5"/>',
  heart:
    '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  full: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18M14 3v18"/>',
  twins:
    '<rect x="3" y="5" width="8" height="12" rx="1.5"/><rect x="13" y="7" width="8" height="12" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gem: '<path d="M6 4h12l3 5-9 11L3 9z"/><path d="M3 9h18M9 4l3 16 3-16"/>',
  repeat:
    '<path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4"/>',
};

// Les identifiants restent ceux de l'ancienne version (fil de l'Espace Commu).
const BADGE_FAMILIES = [
  {
    id: "collector",
    icon: "cards",
    name: "Collectionneur",
    unit: ["carte dans la collection", "cartes dans la collection"],
    steps: [50, 250, 1000, 5000],
    metric: "copies",
  },
  {
    id: "encyclopedist",
    icon: "book",
    name: "Pokédex",
    unit: ["carte différente", "cartes différentes"],
    steps: [25, 150, 600, 2500],
    metric: "distinct",
  },
  {
    id: "explorer",
    icon: "compass",
    name: "Voyageur",
    unit: ["extension commencée", "extensions commencées"],
    steps: [3, 10, 25, 60],
    metric: "started",
  },
  {
    id: "completist",
    icon: "trophy",
    name: "Complétiste",
    unit: ["extension complète", "extensions complètes"],
    steps: [1, 3, 10, 25],
    metric: "complete",
  },
  {
    id: "hunter",
    icon: "spark",
    name: "Chasseur de raretés",
    unit: ["carte spéciale", "cartes spéciales"],
    steps: [1, 15, 60, 200],
    metric: "special",
  },
  {
    id: "archivist",
    icon: "binder",
    name: "Archiviste",
    unit: ["carte rangée", "cartes rangées"],
    steps: [25, 200, 1000, 4000],
    metric: "filed",
  },
  {
    id: "treasurer",
    icon: "coin",
    name: "Trésorier",
    unit: ["de valeur estimée", "de valeur estimée"],
    steps: [100, 500, 2500, 10000],
    metric: "value",
  },
  {
    id: "wishes",
    icon: "heart",
    name: "Vœux exaucés",
    unit: ["souhait obtenu", "souhaits obtenus"],
    steps: [1, 10, 50, 200],
    metric: "wishes",
  },
];

const BADGE_SECRETS = [
  {
    id: "perfect",
    icon: "full",
    name: "Classeur parfait",
    hint: "Un classeur rempli sans aucune case vide",
    test: (m) => m.perfectBinder,
  },
  {
    id: "twins",
    icon: "twins",
    name: "Jumelles",
    hint: "La même carte en version normale et en Reverse",
    test: (m) => m.bothVersions,
  },
  {
    id: "vintage",
    icon: "clock",
    name: "Vintage",
    hint: "Une carte d’une extension sortie avant 2003",
    test: (m) => m.vintage,
  },
  {
    id: "nugget",
    icon: "gem",
    name: "Pépite",
    hint: "Une carte qui vaut 100 € ou plus",
    test: (m) => m.topValue !== null && m.topValue >= 100,
  },
  {
    id: "obsessed",
    icon: "repeat",
    name: "Obsessionnel",
    hint: "10 exemplaires de la même carte",
    test: (m) => m.maxSame >= 10,
  },
];

const isReverse = (variant) => /reverse/i.test(variant || "");

/**
 * Chiffres de la collection utiles aux badges.
 * cards : [{ cardId, qty, variant }] ; binders : [{ capacity, filled }] ;
 * filed : cartes rangées ; wished : cartes des listes de souhaits ;
 * value, topValue : null si inconnus.
 */
function badgeMetrics({
  cards,
  binders = [],
  filed = 0,
  value = null,
  topValue = null,
  wished = null,
  catalog = null,
}) {
  const index = catalog || {
    byCard,
    bySet,
    cardRarities,
    catalogSetId,
    rarityHolo,
  };
  const distinct = new Set();
  const perCard = new Map();
  const versions = new Map();
  let copies = 0;
  for (const x of cards) {
    const qty = Number(x.qty || 1);
    copies += qty;
    if (!x.cardId || !index.byCard.has(x.cardId)) continue;
    distinct.add(x.cardId);
    perCard.set(x.cardId, (perCard.get(x.cardId) || 0) + qty);
    const seen = versions.get(x.cardId) || new Set();
    seen.add(isReverse(x.variant));
    versions.set(x.cardId, seen);
  }
  const sets = new Map();
  const rarities = index.cardRarities();
  let special = 0,
    vintage = false;
  for (const id of distinct) {
    const card = index.byCard.get(id);
    const setId = index.catalogSetId(card.setId);
    sets.set(setId, (sets.get(setId) || 0) + 1);
    if (
      ["art", "gold", "shiny"].includes(
        index.rarityHolo(rarities.get(id) || ""),
      )
    )
      special++;
    if ((index.bySet.get(setId)?.releaseDate || "9999") < "2003-01-01")
      vintage = true;
  }
  let complete = 0;
  for (const [id, have] of sets) {
    const set = index.bySet.get(id);
    if (set?.available && have >= set.available) complete++;
  }
  return {
    copies,
    distinct: distinct.size,
    started: sets.size,
    complete,
    special,
    filed,
    value,
    sets,
    wishes: wished
      ? [...new Set(wished)].filter((id) => distinct.has(id)).length
      : null,
    perfectBinder: binders.some(
      (b) => b.capacity > 0 && b.filled >= b.capacity,
    ),
    maxSame: Math.max(0, ...perCard.values()),
    bothVersions: [...versions.values()].some((v) => v.size === 2),
    vintage,
    topValue,
  };
}

function myBadgeMetrics(source = state) {
  const priced = source.cards
    .filter((r) => r.cardId)
    .every((r) => marketPrices.has(r.cardId));
  const priceOf = (id) => marketPrices.get(id);
  return badgeMetrics({
    cards: source.cards,
    binders: source.binders.map((b) => ({
      capacity: b.pageSize * b.pageCount,
      filled: b.slots.filter((s) => s?.recordId).length,
    })),
    filed: source.cards
      .filter((r) => r.binder)
      .reduce((n, r) => n + Number(r.qty || 1), 0),
    value: priced ? collectionValuation(source.cards).value : null,
    topValue: priced
      ? Math.max(
          0,
          ...source.cards.map((r) => recordUnitValue(r, priceOf) ?? 0),
        )
      : null,
    wished: (source.wishes || []).flatMap((w) =>
      (w.entries || []).map((e) => e.cardId).filter(Boolean),
    ),
  });
}

// Niveau d'un badge (-1 : aucun) et ce qu'il reste à faire.
function badgeLevel(family, metrics) {
  const amount = metrics[family.metric];
  if (amount === null || amount === undefined) return null;
  let tier = -1;
  family.steps.forEach((step, i) => amount >= step && (tier = i));
  const next = family.steps[tier + 1] ?? null;
  const previous = tier >= 0 ? family.steps[tier] : 0;
  return {
    amount,
    tier,
    next,
    progress: next ? Math.max(0, (amount - previous) / (next - previous)) : 1,
  };
}

// Toutes les entrées : badges à niveaux puis secrets.
function badgeEntries(metrics) {
  const entries = BADGE_FAMILIES.map((family) => {
    const level = badgeLevel(family, metrics);
    return {
      key: "f:" + family.id,
      kind: "family",
      family,
      icon: family.icon,
      name: family.name,
      level,
      tier: level ? level.tier : -1,
    };
  });
  for (const secret of BADGE_SECRETS) {
    const found = secret.test(metrics) === true;
    entries.push({
      key: "x:" + secret.id,
      kind: "secret",
      secret,
      icon: secret.icon,
      name: secret.name,
      tier: found ? 0 : -1,
      found,
    });
  }
  return entries;
}

// Compteur : un point par niveau gagné et par secret découvert.
function badgeSummary(metrics) {
  const entries = badgeEntries(metrics);
  const families = entries.filter((e) => e.kind === "family");
  const secrets = entries.filter((e) => e.kind === "secret" && e.found).length;
  return {
    entries,
    levels: families.map((e) => ({ family: e.family, level: e.level })),
    earned: families.reduce((n, e) => n + e.tier + 1, 0) + secrets,
    total: BADGE_FAMILIES.length * BADGE_TIERS.length + BADGE_SECRETS.length,
    secrets,
  };
}

// « 1 carte rangée », « 3 cartes rangées » (0 et 1 au singulier).
const badgeUnit = (family, n) => family.unit[n > 1 ? 1 : 0];
const badgeNumber = (family, n) =>
  family.metric === "value"
    ? historyAxis.format(n)
    : Number(n).toLocaleString("fr-FR");

// Médaille : anneau métal (bronze, argent, or, diamant), disque de verre
// bleu nuit, dessin blanc au centre. Grise et « ? » si pas encore gagnée.
let medalSeq = 0;
const MEDAL_COLORS = {
  bronze: ["#f0b07a", "#a35d2c", "#6e3816"],
  silver: ["#ffffff", "#b9c4d4", "#6f7c90"],
  gold: ["#fff1a8", "#f0b623", "#9a6508"],
  diamond: ["#ffffff", "#9fe4ff", "#3a8fd6"],
  secret: ["#fff1a8", "#f0b623", "#9a6508"],
  locked: ["#d7deea", "#8995a8", "#4c5668"],
};
function medalFrame(kind, inner = "") {
  const id = "medal" + ++medalSeq;
  const [light, mid, dark] = MEDAL_COLORS[kind];
  const stops =
    kind === "diamond"
      ? `<stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="${mid}"/><stop offset=".5" stop-color="#fff"/><stop offset=".75" stop-color="#5fb6f0"/><stop offset="1" stop-color="#fff"/>`
      : `<stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/>`;
  const ring = `<circle cx="50" cy="50" r="46" fill="url(#${id}r)"/>`;
  return `<svg class="medal-frame" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient><radialGradient id="${id}f" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#2b4a80"/><stop offset="1" stop-color="#0c1a36"/></radialGradient></defs>${kind === "diamond" ? `<g class="medal-shine">${ring}</g>` : ring}<circle cx="50" cy="50" r="36" fill="url(#${id}f)" stroke="rgb(255 255 255 / 35%)" stroke-width="1"/><path d="M22 34a32 32 0 0 1 56 0" fill="none" stroke="rgb(255 255 255 / 35%)" stroke-width="3" stroke-linecap="round"/>${inner}</svg>`;
}

function medalKind(entry) {
  if (entry.kind === "secret") return entry.found ? "secret" : "locked";
  return entry.tier >= 0 ? BADGE_TIERS[entry.tier].key : "locked";
}
function badgeMedal(entry, size = "") {
  const kind = medalKind(entry);
  // Extension complétée (fil de l'Espace Commu) : trophée sur anneau diamant.
  const icon =
    BADGE_ICONS[
      entry.kind === "set"
        ? "trophy"
        : entry.family?.icon || entry.secret?.icon || entry.icon
    ];
  const hidden = entry.kind === "secret" && !entry.found;
  const inner =
    hidden || !icon
      ? '<text x="50" y="62" text-anchor="middle" font-size="34" font-weight="900" fill="#fff">?</text>'
      : `<svg x="26" y="26" width="48" height="48" viewBox="0 0 24 24" class="medal-icon">${icon}</svg>`;
  return `<span class="medal ${kind} ${size}${kind === "locked" ? "" : " earned"}" aria-hidden="true">${medalFrame(kind, inner)}</span>`;
}

// Tuile d'un badge dans la grille (le toucher ouvre sa fiche).
function badgeTile(entry) {
  const kind = medalKind(entry);
  const hidden = entry.kind === "secret" && !entry.found;
  const name = hidden ? "???" : entry.name;
  const level =
    entry.kind === "family" && entry.tier >= 0
      ? " · " + BADGE_TIERS[entry.tier].label
      : "";
  const pips =
    entry.kind === "family"
      ? `<span class="badge-pips">${BADGE_TIERS.map((t, i) => `<i class="${t.key}${i <= entry.tier ? " on" : ""}"></i>`).join("")}</span>`
      : "";
  return `<button type="button" class="glass badge-tile ${kind}" data-badge="${esc(entry.key)}" aria-label="${esc(name + level)}">
    ${badgeMedal(entry)}<span class="badge-name">${esc(name)}</span>${pips}
  </button>`;
}

const BADGE_TABS = [
  ["family", "Ma collection"],
  ["secret", "Secrets"],
];
// Grille des badges. Avec tab : un seul onglet (ma page) ; sans : les deux
// parties l'une sous l'autre (collection d'un ami).
function badgeGrid(metrics, { tab = null } = {}) {
  const entries = badgeEntries(metrics);
  const grid = (kind) =>
    `<div class="badge-grid">${entries
      .filter((e) => e.kind === kind)
      .map(badgeTile)
      .join("")}</div>`;
  BadgeSheet.metrics = metrics;
  if (tab) return grid(tab);
  return BADGE_TABS.map(
    ([kind, label]) => `<h3 class="badge-section">${label}</h3>${grid(kind)}`,
  ).join("");
}

// Fiche d'un badge : médaille, niveau atteint et les 4 niveaux.
const BadgeSheet = {
  metrics: null,
  open(key) {
    const entry = badgeEntries(this.metrics || myBadgeMetrics()).find(
      (e) => e.key === key,
    );
    if (!entry) return;
    if (entry.kind === "secret") {
      modal(`<div class="badge-sheet">${badgeMedal(entry, "huge")}
        <h2>${esc(entry.found ? entry.name : "Badge secret")}</h2>
        <p class="badge-sheet-now">${esc(entry.found ? entry.secret.hint : "???")}</p></div>`);
      return;
    }
    const f = entry.family,
      level = entry.level;
    const now = !level
      ? "—"
      : `${entry.tier >= 0 ? BADGE_TIERS[entry.tier].label + " · " : ""}${badgeNumber(f, level.amount)} ${badgeUnit(f, level.amount)}`;
    const bar =
      level?.next != null
        ? `<span class="badge-bar"><i style="width:${Math.round(Math.min(1, level.amount / level.next) * 100)}%"></i></span>`
        : "";
    const steps = f.steps
      .map(
        (step, i) =>
          `<li class="${i <= entry.tier ? "done" : ""}${i === entry.tier + 1 ? " next" : ""}">${badgeMedal({ ...entry, tier: i <= entry.tier ? i : -1 }, "small")}<span>${BADGE_TIERS[i].label} · ${badgeNumber(f, step)} ${badgeUnit(f, step)}</span><b aria-label="${i <= entry.tier ? "Gagné" : ""}">${i <= entry.tier ? "✓" : ""}</b></li>`,
      )
      .join("");
    modal(`<div class="badge-sheet">${badgeMedal(entry, "huge")}
      <h2>${esc(entry.name)}</h2>
      <p class="badge-sheet-now">${esc(now)}</p>${bar}
      <ol class="badge-levels">${steps}</ol></div>`);
  },
};
if (typeof document !== "undefined")
  document.addEventListener("click", (event) => {
    const tile = event.target.closest?.("[data-badge]");
    if (tile) BadgeSheet.open(tile.dataset.badge);
  });

// Rappel sur l'accueil quand un niveau est tout proche.
function badgeNudge(metrics) {
  let best = null;
  for (const e of badgeEntries(metrics)) {
    if (e.kind !== "family" || !e.level?.next) continue;
    if (e.family.metric === "value") continue;
    const left = e.level.next - e.level.amount;
    // Seulement si c'est bien commencé et vraiment tout proche.
    if (e.level.amount <= 0 || left <= 0) continue;
    if (left > 2 && e.level.progress < 0.9) continue;
    if (!best || left < best.left) best = { e, left };
  }
  if (!best) return "";
  const { e, left } = best;
  const goal = BADGE_TIERS[e.tier + 1].label;
  return `<button type="button" class="badge-nudge glass" id="badge-nudge">${badgeMedal({ ...e, tier: e.tier + 1 }, "small")}<span><b>Plus que ${left} ${badgeUnit(e.family, left)} !</b><small>${esc(e.name)} · ${goal}</small></span><i aria-hidden="true">›</i></button>`;
}
function drawBadgeNudge(after) {
  if (!after || !ready) return;
  document.querySelector("#badge-nudge")?.remove();
  const html = badgeNudge(myBadgeMetrics());
  if (!html) return;
  after.insertAdjacentHTML("afterend", html);
  $("#badge-nudge").onclick = () => go("Badges");
}

let badgesTab = "family";
function badgesView() {
  const ids = state.cards.filter((r) => r.cardId).map((r) => r.cardId);
  const draw = () => {
    if (page !== "Badges") return;
    const metrics = myBadgeMetrics();
    const { earned, total } = badgeSummary(metrics);
    $("#main").innerHTML = `<section class="badges-page">
      <div class="glass badges-hero">
        <button class="back badges-back" id="back" type="button" aria-label="Retour à mon compte"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>
        <span class="badges-ring" style="--p:${Math.round((earned / total) * 100)}%" role="img" aria-label="${earned} badges gagnés sur ${total}"><b>${earned}</b><small>/ ${total}</small></span>
      </div>
      <div class="glass badges-tabs" role="tablist">${BADGE_TABS.map(
        ([kind, label]) =>
          `<button type="button" role="tab" data-badges-tab="${kind}" aria-selected="${kind === badgesTab}">${label}</button>`,
      ).join("")}</div>
      <div role="tabpanel">${badgeGrid(metrics, { tab: badgesTab })}</div>
    </section>`;
    $("#back").onclick = () => go("Compte");
    document.querySelectorAll("[data-badges-tab]").forEach(
      (b) =>
        (b.onclick = () => {
          badgesTab = b.dataset.badgesTab;
          draw();
        }),
    );
  };
  draw();
  loadMarketPrices(ids).then(draw);
}

// Annonce ce qu'une modification de la collection a fait gagner.
const Badges = {
  celebrateNew(previous) {
    try {
      const rank = (e) => (e.kind === "secret" ? (e.found ? 2 : -1) : e.tier);
      const before = new Map(
        badgeEntries(myBadgeMetrics(previous)).map((e) => [e.key, rank(e)]),
      );
      const gained = badgeEntries(myBadgeMetrics(state)).filter(
        (e) => rank(e) > (before.get(e.key) ?? -1),
      );
      if (!gained.length) return;
      const best = gained.sort((a, b) => rank(b) - rank(a))[0];
      setTimeout(() => showBadgeUnlock(best, gained.length), 2900);
    } catch {
      /* jamais bloquant */
    }
  },
};

// Grand badge : niveau or ou diamant, ou badge secret.
const isBigBadge = (entry) =>
  entry.kind === "secret" || (entry.kind === "family" && entry.tier >= 2);

// Petite fenêtre en verre en haut de l'écran (bronze, argent) ; fête plein
// écran pour les grands badges.
function showBadgeUnlock(entry, count) {
  document.querySelector(".badge-unlock, .badge-party")?.remove();
  if (isBigBadge(entry)) return showBadgeParty(entry, count);
  navigator.vibrate?.([30, 50, 30]);
  const host =
    [...document.querySelectorAll("dialog[open]:not(.filter-dock)")].pop() ||
    document.body;
  const box = document.createElement("button");
  box.type = "button";
  box.className = "badge-unlock";
  box.setAttribute("role", "status");
  const name =
    entry.name +
    (entry.kind === "family" ? " · " + BADGE_TIERS[entry.tier].label : "");
  box.innerHTML = `${badgeMedal(entry, "small")}<span><b>Nouveau badge !</b><small>${esc(name)}${count > 1 ? ` · et ${count - 1} autre${count > 2 ? "s" : ""}` : ""}</small></span>`;
  box.onclick = () => {
    box.remove();
    closeModal?.();
    go("Badges");
  };
  host.append(box);
  setTimeout(() => box.classList.add("leaving"), 3000);
  setTimeout(() => box.remove(), 3400);
}

// Fête d'un grand badge. Tout est animé en CSS (transform et opacity
// seulement, fluide sur téléphone) ; les confettis partent du centre de la
// médaille dans des directions tirées au hasard.
function showBadgeParty(entry, count) {
  const kind = medalKind(entry);
  navigator.vibrate?.([40, 60, 40, 60, 90]);
  const host =
    [...document.querySelectorAll("dialog[open]:not(.filter-dock)")].pop() ||
    document.body;
  const label =
    entry.kind === "secret"
      ? "Badge secret"
      : "Niveau " + BADGE_TIERS[entry.tier].label;
  const detail =
    entry.kind === "secret"
      ? entry.secret.hint
      : `${badgeNumber(entry.family, entry.family.steps[entry.tier])} ${badgeUnit(entry.family, entry.family.steps[entry.tier])}`;
  const confetti = Array.from({ length: 34 }, (_, i) => {
    // Gerbe vers le haut et les côtés, puis chute.
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
    const reach = 110 + Math.random() * 150;
    const x = Math.round(Math.cos(angle) * reach);
    const y = Math.round(Math.sin(angle) * reach);
    const turn = Math.round((Math.random() - 0.5) * 1080);
    const delay = Math.round(Math.random() * 120);
    return `<i style="--x:${x}px;--y:${y}px;--r:${turn}deg;--d:${delay}ms" class="c${i % 4}"></i>`;
  }).join("");
  const layer = document.createElement("div");
  layer.className = "badge-party " + kind;
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  layer.setAttribute("aria-labelledby", "badge-party-name");
  layer.innerHTML = `<div class="badge-party-stage" aria-hidden="true">
      <span class="badge-party-rays"></span>
      <span class="badge-party-glow"></span>
      <span class="badge-party-wave"></span><span class="badge-party-wave late"></span>
      <span class="badge-party-medal">${badgeMedal(entry, "party")}<span class="badge-party-shine"></span></span>
      <span class="badge-party-sparks">${"<i></i>".repeat(8)}</span>
      <span class="badge-party-confetti">${confetti}</span>
    </div>
    <div class="glass badge-party-card">
      <span class="badge-party-tier"></span>
      <h2 id="badge-party-name"></h2>
      <p></p>
      <div class="badge-party-actions">
        <button type="button" class="primary" data-go>Voir mes badges</button>
        <button type="button" class="badge-party-later" data-close>Continuer</button>
      </div>
    </div>`;
  layer.querySelector(".badge-party-tier").textContent = label;
  layer.querySelector("h2").textContent = entry.name;
  layer.querySelector("p").textContent =
    detail +
    (count > 1 ? ` · et ${count - 1} autre${count > 2 ? "s" : ""}` : "");
  const shownAt = Date.now();
  const close = () => {
    if (layer.classList.contains("leaving")) return;
    document.removeEventListener("keydown", onKey);
    layer.classList.add("leaving");
    setTimeout(() => layer.remove(), 320);
  };
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };
  document.addEventListener("keydown", onKey);
  layer.querySelector("[data-close]").onclick = close;
  layer.querySelector("[data-go]").onclick = () => {
    close();
    closeModal?.();
    go("Badges");
  };
  // Toucher le fond ferme, sauf juste après l'arrivée (doigt encore posé).
  layer.onclick = (event) =>
    !event.target.closest(".badge-party-card") &&
    Date.now() - shownAt > 900 &&
    close();
  // Les confettis ne servent plus une fois tombés.
  layer
    .querySelector(".badge-party-confetti")
    .addEventListener("animationend", (event) => event.target.remove());
  host.append(layer);
  layer.querySelector("[data-go]").focus({ preventScroll: true });
}
if (typeof module !== "undefined")
  module.exports = { badgeMetrics, badgeEntries };
