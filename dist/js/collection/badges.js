/**
 * Badges, calculés à partir de la collection (rien n'est enregistré : ils
 * suivent les ajouts et les retraits). Trois sortes :
 * - familles à niveaux (bronze, argent, or, diamant) : Collectionneur… ;
 * - un badge par extension commencée : 25 %, 50 %, 75 %, 100 % ;
 * - badges secrets, cachés jusqu'à leur découverte.
 * Médailles dessinées (SVG) selon le niveau. Visibles par soi (Compte → Mes
 * badges) et par ses amis qui voient sa collection. Vitrine : 3 badges
 * choisis, affichés sous le pseudo (profil, champ `showcase`).
 * Un badge gagné pendant un ajout est fêté (CollectionSync.change) : bulle
 * pour bronze et argent, plein écran pour or, diamant et secrets.
 */
const BADGE_TIERS = [
  { key: "bronze", label: "Bronze" },
  { key: "silver", label: "Argent" },
  { key: "gold", label: "Or" },
  { key: "diamond", label: "Diamant" },
];
const BADGE_GOALS = ["le bronze", "l’argent", "l’or", "le diamant"];
const SET_STEPS = [0.25, 0.5, 0.75, 1];
const SHOWCASE_SIZE = 3;

const BADGE_FAMILIES = [
  {
    id: "collector",
    icon: "🗂️",
    name: "Collectionneur",
    unit: ["carte", "cartes"],
    steps: [50, 250, 1000, 5000],
    metric: "copies",
  },
  {
    id: "encyclopedist",
    icon: "📖",
    name: "Encyclopédiste",
    unit: ["carte différente", "cartes différentes"],
    steps: [25, 150, 600, 2500],
    metric: "distinct",
  },
  {
    id: "explorer",
    icon: "🧭",
    name: "Explorateur",
    unit: ["extension commencée", "extensions commencées"],
    steps: [3, 10, 25, 60],
    metric: "started",
  },
  {
    id: "completist",
    icon: "🏆",
    name: "Complétiste",
    unit: ["extension complète", "extensions complètes"],
    steps: [1, 3, 10, 25],
    metric: "complete",
  },
  {
    id: "hunter",
    icon: "✨",
    name: "Chasseur de raretés",
    unit: ["carte spéciale", "cartes spéciales"],
    hint: "Illustrations rares, cartes dorées et chromatiques",
    steps: [1, 15, 60, 200],
    metric: "special",
  },
  {
    id: "archivist",
    icon: "📒",
    name: "Archiviste",
    unit: ["carte rangée", "cartes rangées"],
    hint: "Cartes rangées dans un classeur",
    steps: [25, 200, 1000, 4000],
    metric: "filed",
  },
  {
    id: "treasurer",
    icon: "💶",
    name: "Trésorier",
    unit: ["", ""],
    hint: "Valeur estimée de la collection (cote Cardmarket)",
    steps: [100, 500, 2500, 10000],
    metric: "value",
  },
  {
    id: "social",
    icon: "👥",
    name: "Sociable",
    unit: ["ami", "amis"],
    steps: [1, 5, 15, 30],
    metric: "friends",
  },
];

const BADGE_SECRETS = [
  {
    id: "perfect",
    icon: "📘",
    name: "Classeur parfait",
    hint: "Un classeur entièrement rempli, sans aucune case vide",
    test: (m) => m.perfectBinder,
  },
  {
    id: "obsessed",
    icon: "🔁",
    name: "Obsessionnel",
    hint: "10 exemplaires de la même carte",
    test: (m) => m.maxSame >= 10,
  },
  {
    id: "twins",
    icon: "🪞",
    name: "Jumelles",
    hint: "La même carte en version normale et en Reverse",
    test: (m) => m.bothVersions,
  },
  {
    id: "vintage",
    icon: "🕰️",
    name: "Vintage",
    hint: "Une carte d’une extension sortie avant 2003",
    test: (m) => m.vintage,
  },
  {
    id: "nugget",
    icon: "💰",
    name: "Pépite",
    hint: "Une carte qui vaut 100 € ou plus",
    test: (m) => m.topValue !== null && m.topValue >= 100,
  },
];

const isReverse = (variant) => /reverse/i.test(variant || "");

/**
 * Chiffres de la collection utiles aux badges.
 * cards : [{ cardId, qty, variant }] ; binders : [{ capacity, filled }] ;
 * filed : cartes rangées ; value, topValue, friends : null si inconnus.
 */
function badgeMetrics({
  cards,
  binders = [],
  filed = 0,
  value = null,
  topValue = null,
  friends = null,
}) {
  const distinct = new Set();
  const perCard = new Map();
  const versions = new Map();
  let copies = 0;
  for (const x of cards) {
    const qty = Number(x.qty || 1);
    copies += qty;
    if (!x.cardId || !byCard.has(x.cardId)) continue;
    distinct.add(x.cardId);
    perCard.set(x.cardId, (perCard.get(x.cardId) || 0) + qty);
    const seen = versions.get(x.cardId) || new Set();
    seen.add(isReverse(x.variant));
    versions.set(x.cardId, seen);
  }
  const sets = new Map();
  const rarities = cardRarities();
  let special = 0,
    vintage = false;
  for (const id of distinct) {
    const card = byCard.get(id);
    const setId = catalogSetId(card.setId);
    sets.set(setId, (sets.get(setId) || 0) + 1);
    if (["art", "gold", "shiny"].includes(rarityHolo(rarities.get(id) || "")))
      special++;
    if ((bySet.get(setId)?.releaseDate || "9999") < "2003-01-01")
      vintage = true;
  }
  let complete = 0;
  for (const [id, have] of sets) {
    const set = bySet.get(id);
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
    friends,
    sets,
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
    friends: Friends.data ? Friends.data.friends.length : null,
  });
}

// Niveau d'une famille (-1 : aucun) et ce qu'il reste à faire.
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

// Toutes les entrées : familles, extensions, secrets (clé, niveau, textes).
function badgeEntries(metrics, { self = true } = {}) {
  const entries = [];
  for (const family of BADGE_FAMILIES) {
    if (!self && family.metric === "friends") continue;
    const level = badgeLevel(family, metrics);
    entries.push({
      key: "f:" + family.id,
      kind: "family",
      family,
      icon: family.icon,
      name: family.name,
      level,
      tier: level ? level.tier : -1,
    });
  }
  const sets = [...(metrics.sets || [])]
    .map(([id, have]) => ({ set: bySet.get(id), have }))
    .filter((x) => x.set?.available)
    .sort((a, b) => b.have / b.set.available - a.have / a.set.available);
  for (const { set, have } of sets) {
    const steps = SET_STEPS.map((s) => Math.ceil(set.available * s));
    let tier = -1;
    steps.forEach((step, i) => have >= step && (tier = i));
    const next = steps[tier + 1] ?? null;
    const previous = tier >= 0 ? steps[tier] : 0;
    entries.push({
      key: "s:" + set.id,
      kind: "set",
      set,
      name: set.name,
      tier,
      level: {
        amount: have,
        tier,
        next,
        progress: next ? (have - previous) / (next - previous) : 1,
        total: set.available,
      },
    });
  }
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

function badgeSummary(metrics, options) {
  const entries = badgeEntries(metrics, options);
  const families = entries.filter((e) => e.kind === "family");
  return {
    entries,
    levels: families.map((e) => ({ family: e.family, level: e.level })),
    earned: families.reduce((n, e) => n + e.tier + 1, 0),
    total: BADGE_FAMILIES.length * BADGE_TIERS.length,
    sets: entries.filter((e) => e.kind === "set" && e.tier >= 0).length,
    secrets: entries.filter((e) => e.kind === "secret" && e.found).length,
  };
}

// « 1 extension commencée », « 3 extensions commencées » (0 et 1 au singulier).
const badgeUnit = (family, n) => family.unit[n > 1 ? 1 : 0];
const badgeNumber = (family, n) =>
  family.metric === "value"
    ? historyAxis.format(n)
    : Number(n).toLocaleString("fr-FR");

// Médaille dessinée : disque (bronze), ruban (argent), lauriers (or),
// pierre taillée (diamant), étoiles (secret), grise si non obtenue.
let medalSeq = 0;
const MEDAL_COLORS = {
  bronze: ["#ffd2a8", "#c27a3c", "#5a2c0c", "#cd8a4f"],
  silver: ["#ffffff", "#b9c3cf", "#4f5a66", "#e6edf3"],
  gold: ["#fff6c4", "#f1b52c", "#7a4e04", "#ffd45c"],
  diamond: ["#f2feff", "#6fe0ff", "#6c4cff", "#b6f7ff"],
  secret: ["#f6e2ff", "#b26cff", "#3b1673", "#e2b8ff"],
  locked: ["#56636f", "#2c3946", "#141d27", "#3d4a56"],
};
function medalFrame(kind) {
  const id = "medal" + ++medalSeq;
  const [light, mid, dark, rim] = MEDAL_COLORS[kind];
  const defs = `<defs><radialGradient id="${id}" cx="35%" cy="28%" r="80%"><stop offset="0" stop-color="${light}"/><stop offset=".5" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs>`;
  const ribbonColor = {
    silver: "#2f7be0",
    gold: "#d6453a",
    diamond: "#6c4cff",
    secret: "#8a3fe0",
  }[kind];
  const ribbon = ribbonColor
    ? `<path d="M33 66 23 97l12-6 7 9 7-28Z M67 66l10 31-12-6-7 9-7-28Z" fill="${ribbonColor}"/><path d="M33 66 23 97l12-6 7 9 7-28Z M67 66l10 31-12-6-7 9-7-28Z" fill="#fff" opacity=".18"/>`
    : "";
  let laurel = "";
  if (kind === "gold" || kind === "diamond") {
    const leaf = kind === "gold" ? "#f1b52c" : "#9ff6ff";
    // Six feuilles de chaque côté, le long du bas de la médaille.
    for (let i = 0; i < 6; i++) {
      const degrees = 78 + i * 19;
      const angle = (degrees * Math.PI) / 180;
      for (const side of [-1, 1]) {
        const x = (50 + side * 45 * Math.sin(angle)).toFixed(1);
        const y = (50 - 45 * Math.cos(angle)).toFixed(1);
        laurel += `<ellipse cx="${x}" cy="${y}" rx="6.5" ry="3" fill="${leaf}" stroke="${dark}" stroke-width=".6" transform="rotate(${side * (degrees - 90)} ${x} ${y})"/>`;
      }
    }
  }
  const body =
    kind === "diamond"
      ? `<polygon points="50,9 85,29 85,71 50,91 15,71 15,29" fill="url(#${id})" stroke="${rim}" stroke-width="3"/><path d="M50 9v82M15 29l70 42M85 29 15 71" stroke="#fff" stroke-width="1" opacity=".3"/><polygon points="50,24 72,37 72,63 50,76 28,63 28,37" fill="none" stroke="#fff" stroke-width="1.2" opacity=".4"/><path d="m88 9 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z m-77 70 1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6Z" fill="#fff"/>`
      : `<circle cx="50" cy="50" r="38" fill="url(#${id})" stroke="${rim}" stroke-width="3.5"${kind === "locked" ? ' stroke-dasharray="5 4"' : ""}/><circle cx="50" cy="50" r="31" fill="none" stroke="${dark}" stroke-width="1.5" opacity=".55"/>${kind === "secret" ? '<path d="m50 4 2.4 5.6 6 .4-4.6 4 1.5 5.9L50 16.7l-5.3 3.2 1.5-5.9-4.6-4 6-.4Z" fill="#f6e2ff"/>' : ""}`;
  return `<svg class="medal-frame" viewBox="0 0 100 100" aria-hidden="true">${defs}${ribbon}${laurel}${body}</svg>`;
}

function medalKind(entry) {
  if (entry.kind === "secret") return entry.found ? "secret" : "locked";
  return entry.tier >= 0 ? BADGE_TIERS[entry.tier].key : "locked";
}
function badgeMedal(entry, size = "") {
  const kind = medalKind(entry);
  const face =
    entry.kind === "set"
      ? `<span class="medal-face set">${setLogo(entry.set)}</span>`
      : `<span class="medal-face">${entry.kind === "secret" && !entry.found ? "?" : entry.icon}</span>`;
  return `<span class="medal ${kind} ${size}${kind === "locked" ? "" : " earned"}" aria-hidden="true">${medalFrame(kind)}${face}</span>`;
}

// Texte d'une entrée (nom, niveau, progression).
function badgeCard(entry, { self, showcase = [] } = {}) {
  const kind = medalKind(entry);
  const tierLabel =
    entry.kind === "secret"
      ? entry.found
        ? "Secret"
        : ""
      : entry.tier >= 0
        ? BADGE_TIERS[entry.tier].label
        : "";
  let detail = "",
    progress = "";
  if (entry.kind === "family") {
    const f = entry.family,
      level = entry.level;
    if (!level)
      detail =
        f.metric === "value"
          ? self
            ? "Valeur en cours de calcul…"
            : "Valeur privée"
          : "Indisponible";
    else {
      detail = `${f.hint ? f.hint + " · " : ""}${badgeNumber(f, level.amount)} ${badgeUnit(f, level.amount)}`;
      progress = level.next
        ? `<span class="badge-bar"><i style="width:${Math.round(level.progress * 100)}%"></i></span><small class="badge-next">${badgeNumber(f, level.next)} ${badgeUnit(f, level.next)} pour ${BADGE_GOALS[entry.tier + 1]}</small>`
        : '<small class="badge-next max">Niveau maximum atteint 💎</small>';
    }
  } else if (entry.kind === "set") {
    const l = entry.level;
    detail = `${l.amount} / ${l.total} cartes · ${Math.floor((l.amount / l.total) * 100)} %`;
    progress = l.next
      ? `<span class="badge-bar"><i style="width:${Math.round(l.progress * 100)}%"></i></span><small class="badge-next">${l.next} cartes (${SET_STEPS[entry.tier + 1] * 100} %) pour ${BADGE_GOALS[entry.tier + 1]}</small>`
      : '<small class="badge-next max">Extension complète 💎</small>';
  } else {
    detail = entry.found
      ? entry.secret.hint
      : "Badge secret : continue ta collection pour le découvrir";
  }
  const steps =
    entry.kind === "secret"
      ? ""
      : `<span class="badge-steps">${BADGE_TIERS.map((t, i) => `<i class="${t.key}${i <= entry.tier ? " on" : ""}"></i>`).join("")}</span>`;
  const pinned = showcase.includes(entry.key);
  const canPin = self && kind !== "locked";
  return `<div class="badge-card ${kind}${kind === "locked" ? "" : " earned"}">
    ${badgeMedal(entry)}
    <span class="badge-text">
      <b>${esc(entry.kind === "secret" && !entry.found ? "???" : entry.name)}${tierLabel ? ` <em>${tierLabel}</em>` : ""}</b>
      <small>${esc(detail)}</small>
      ${progress}${steps}
    </span>
    ${canPin ? `<button type="button" class="badge-pin" data-pin="${esc(entry.key)}" aria-pressed="${pinned}" aria-label="${pinned ? "Retirer de" : "Mettre dans"} ma vitrine">${pinned ? "★" : "☆"}</button>` : ""}
  </div>`;
}

// Grille complète (page Mes badges, ou onglet Badges d'un ami).
function badgeGrid(metrics, { self = true, showcase = [] } = {}) {
  const entries = badgeEntries(metrics, { self });
  const part = (kind) => entries.filter((e) => e.kind === kind);
  const sets = part("set");
  const secrets = part("secret");
  return `<h3 class="badge-section">Niveaux</h3>
    <div class="badge-grid">${part("family")
      .map((e) => badgeCard(e, { self, showcase }))
      .join("")}</div>
    ${sets.length ? `<h3 class="badge-section">Extensions <small>${sets.filter((e) => e.tier >= 0).length} / ${sets.length}</small></h3><div class="badge-grid">${sets.map((e) => badgeCard(e, { self, showcase })).join("")}</div>` : ""}
    <h3 class="badge-section">Secrets <small>${secrets.filter((e) => e.found).length} / ${secrets.length}</small></h3>
    <div class="badge-grid">${secrets.map((e) => badgeCard(e, { self, showcase })).join("")}</div>`;
}

// Vitrine : les badges choisis (et encore obtenus), sous le pseudo.
function badgeShowcase(metrics, keys = [], { self = true } = {}) {
  const byKey = new Map(badgeEntries(metrics, { self }).map((e) => [e.key, e]));
  const shown = keys
    .map((k) => byKey.get(k))
    .filter((e) => e && medalKind(e) !== "locked");
  if (!shown.length) return "";
  return `<span class="badge-showcase" aria-label="Vitrine de badges">${shown
    .map(
      (e) =>
        `<span class="badge-showcase-item" title="${esc(e.name)}">${badgeMedal(e, "small")}</span>`,
    )
    .join("")}</span>`;
}

// Rappel sur l'accueil quand un niveau est tout proche.
function badgeNudge(metrics) {
  let best = null;
  for (const e of badgeEntries(metrics)) {
    if (e.kind === "secret" || !e.level?.next) continue;
    if (e.kind === "family" && e.family.metric === "value") continue;
    const left = e.level.next - e.level.amount;
    // Seulement si c'est bien commencé et vraiment tout proche.
    if (e.level.amount <= 0 || left <= 0) continue;
    if (left > 2 && e.level.progress < 0.9) continue;
    if (!best || left < best.left) best = { e, left };
  }
  if (!best) return "";
  const { e, left } = best;
  const what =
    e.kind === "family"
      ? `${left} ${badgeUnit(e.family, left)}`
      : `${left} carte${left > 1 ? "s" : ""}`;
  const goal = BADGE_TIERS[e.tier + 1].label;
  return `<button type="button" class="badge-nudge" id="badge-nudge">${badgeMedal({ ...e, tier: e.tier + 1 }, "small")}<span><b>Plus que ${what} !</b><small>pour ${esc(e.name)} · ${goal}</small></span><i aria-hidden="true">›</i></button>`;
}
function drawBadgeNudge(after) {
  if (!after || !ready) return;
  document.querySelector("#badge-nudge")?.remove();
  const html = badgeNudge(myBadgeMetrics());
  if (!html) return;
  after.insertAdjacentHTML("afterend", html);
  $("#badge-nudge").onclick = () => go("Badges");
}

function badgesView() {
  const ids = state.cards.filter((r) => r.cardId).map((r) => r.cardId);
  const draw = () => {
    if (page !== "Badges") return;
    const metrics = myBadgeMetrics();
    const showcase = PlayerProfile.data?.showcase || [];
    const { earned, total, sets, secrets } = badgeSummary(metrics);
    $("#main").innerHTML = `<section class="badges-page">
      <div class="catalog-selection-tools"><button class="back" id="back" type="button">← Mon compte</button></div>
      <div class="badges-hero">
        <span class="badges-hero-count"><b>${earned}</b> / ${total} niveaux</span>
        <span>${sets} extension${sets > 1 ? "s" : ""} récompensée${sets > 1 ? "s" : ""} · ${secrets} secret${secrets > 1 ? "s" : ""} découvert${secrets > 1 ? "s" : ""}</span>
        <span class="badges-hero-showcase">${badgeShowcase(metrics, showcase) || "<small>Touche ☆ sur un badge obtenu pour le mettre dans ta vitrine (3 au plus) : il s’affiche sous ton pseudo, aussi pour tes amis.</small>"}</span>
      </div>
      ${badgeGrid(metrics, { self: true, showcase })}
      <p class="note">Les badges sont calculés à partir de ta collection : ils suivent tes ajouts et tes retraits. Tes amis les voient s’ils peuvent voir ta collection.</p>
    </section>`;
    $("#back").onclick = () => go("Compte");
    document.querySelectorAll("[data-pin]").forEach(
      (b) =>
        (b.onclick = async () => {
          const key = b.dataset.pin;
          const current = [...(PlayerProfile.data?.showcase || [])];
          const next = current.includes(key)
            ? current.filter((k) => k !== key)
            : [...current, key];
          if (next.length > SHOWCASE_SIZE)
            return toast(
              "Ta vitrine contient déjà 3 badges : retire-en un d’abord.",
              "warning",
            );
          b.disabled = true;
          try {
            if (await PlayerProfile.save({ showcase: next })) draw();
          } catch (e) {
            toast(e.message, "warning");
          }
          b.disabled = false;
        }),
    );
  };
  draw();
  if (!PlayerProfile.data) PlayerProfile.load().then(draw);
  if (!Friends.data) Friends.load().then(draw);
  loadMarketPrices(ids).then(draw);
}

// Fête ce qu'une modification de la collection a fait gagner.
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

const tierTitle = (entry) =>
  entry.kind === "secret"
    ? "Badge secret découvert !"
    : `Badge ${BADGE_TIERS[entry.tier].label.toLowerCase()} débloqué !`;

function showBadgeUnlock(entry, count) {
  document.querySelector(".badge-unlock, .badge-celebration")?.remove();
  const big = entry.kind === "secret" || entry.tier >= 2;
  navigator.vibrate?.(big ? [40, 60, 40, 60, 80] : [30, 50, 30]);
  const host =
    [...document.querySelectorAll("dialog[open]")].pop() || document.body;
  if (big) {
    const layer = document.createElement("div");
    layer.className = "badge-celebration " + medalKind(entry);
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-label", tierTitle(entry));
    layer.innerHTML = `<div class="badge-celebration-rays" aria-hidden="true"></div>
      <div class="badge-celebration-confetti" aria-hidden="true">${"<i></i>".repeat(36)}</div>
      <div class="badge-celebration-box">
        ${badgeMedal(entry, "huge")}
        <small>${tierTitle(entry)}</small>
        <b>${esc(entry.name)}</b>
        <span>${esc(entry.kind === "secret" ? entry.secret.hint : entry.kind === "set" ? `${Math.round(SET_STEPS[entry.tier] * 100)} % de l’extension` : entry.family.name + " · " + BADGE_TIERS[entry.tier].label)}${count > 1 ? ` · et ${count - 1} autre${count > 2 ? "s" : ""}` : ""}</span>
        <button type="button" class="primary" data-go>Voir mes badges</button>
        <button type="button" class="secondary" data-close>Continuer</button>
      </div>`;
    const close = () => layer.remove();
    layer.querySelector("[data-close]").onclick = close;
    layer.querySelector("[data-go]").onclick = () => {
      close();
      closeModal?.();
      go("Badges");
    };
    layer.onclick = (event) => event.target === layer && close();
    host.append(layer);
    layer.querySelector("[data-go]").focus();
    return;
  }
  const box = document.createElement("button");
  box.type = "button";
  box.className = "badge-unlock " + medalKind(entry);
  box.setAttribute("role", "status");
  box.innerHTML = `${badgeMedal(entry, "big")}<span><small>${tierTitle(entry)}</small><b>${esc(entry.name)}${entry.kind === "family" ? " · " + BADGE_TIERS[entry.tier].label : ""}</b>${count > 1 ? `<small>et ${count - 1} autre${count > 2 ? "s" : ""}</small>` : ""}</span><span class="badge-unlock-sparks" aria-hidden="true">${"<i></i>".repeat(10)}</span>`;
  box.onclick = () => {
    box.remove();
    go("Badges");
  };
  host.append(box);
  setTimeout(() => box.classList.add("leaving"), 4200);
  setTimeout(() => box.remove(), 4700);
}
