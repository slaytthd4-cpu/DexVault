/**
 * Reconnaissance d'une carte vue par la caméra : combine l'empreinte de
 * l'image (card-hash.js) et le numéro lu en bas de la carte (« 165/086 »,
 * code d'extension « WHT »).
 *
 * Résultat de `identifyCard` :
 *   { status: "sure", card, alternatives }   → une seule carte, on l'affiche
 *   { status: "choice", cards }              → 2 ou 3 cartes possibles
 *   { status: "none" }                       → rien de fiable, on continue
 */
const SCAN_SURE = 150, // distance d'image (sur 512) sous laquelle on est sûr…
  SCAN_GAP = 22, // …si la 2e carte est nettement plus loin
  // Ressemblance évidente : la fiche s'affiche dès la première image.
  SCAN_INSTANT = 110,
  SCAN_INSTANT_GAP = 30,
  SCAN_WITH_NUMBER = 190, // avec le bon numéro lu, on accepte plus loin
  // Détail minimum de l'image : une surface unie ou floue n'est jamais une carte
  // (mesuré : surfaces unies ≤ 1, vraies cartes ≥ 11).
  SCAN_MIN_DETAIL = 6;

// Numéro et code d'extension dans le texte lu en bas de la carte.
function readCardNumber(text, knownCodes = new Set()) {
  const raw = String(text || "").toUpperCase();
  const clean = raw
    .replace(/[OQD](?=\d)|(?<=\d)[OQD]/g, "0")
    .replace(/[IL|](?=\d)|(?<=\d)[IL|]/g, "1");
  const found = /(?:^|[^\d])(\d{1,3})\s*\/\s*(\d{2,3})(?!\d)/.exec(clean);
  const codes = [...raw.matchAll(/\b([A-Z0-9]{2,5})\b/g)]
    .map((m) => m[1])
    .filter((c) => knownCodes.has(c));
  return {
    number: found ? Number(found[1]) : null,
    total: found ? Number(found[2]) : null,
    codes: [...new Set(codes)],
  };
}

// Une langue à la fois : la même illustration existe souvent en français et en
// japonais, l'image seule ne peut pas les départager.
function createCardMatcher(source, index, lang = "fr") {
  const inLanguage = (x) => (x.lang || "fr") === lang;
  const catalog = {
    sets: source.sets.filter(inLanguage),
    cards: source.cards.filter(inLanguage),
  };
  const cards = new Map(catalog.cards.map((c) => [c.id, c]));
  // Empreintes : un seul tableau d'octets, 64 par carte, dans l'ordre de `ids`.
  const allHashes = index ? atob(index.hashes) : "";
  const kept = (index?.ids || [])
    .map((id, i) => [id, i])
    .filter(([id]) => cards.has(id));
  const ids = kept.map(([id]) => id);
  const hashes = new Uint8Array(ids.length * HASH_BYTES);
  kept.forEach(([, from], to) => {
    for (let k = 0; k < HASH_BYTES; k++)
      hashes[to * HASH_BYTES + k] = allHashes.charCodeAt(from * HASH_BYTES + k);
  });
  const position = new Map(ids.map((id, i) => [id, i]));
  // Lecture par mots de 32 bits : 4 fois plus rapide que par octet.
  const words = new Uint32Array(
    hashes.buffer,
    hashes.byteOffset,
    hashes.length >> 2,
  );
  const WORDS = HASH_BYTES >> 2;
  // Empreintes anormales (image du catalogue presque vide ou abîmée : bien
  // moins ou bien plus de 256 bits à 1 sur 512) : elles ressemblent à
  // n'importe quel fond sombre, par exemple une page de classeur. Ces cartes
  // ne sont reconnues que par leur numéro. Catalogue actuel : 3 cartes
  // concernées (moins de 160 bits à 1), contre 222 à 281 pour 98 % des cartes.
  const unusable = new Uint8Array(ids.length);
  for (let i = 0; i < ids.length; i++) {
    let ones = 0;
    for (let k = 0; k < HASH_BYTES; k++)
      ones += POPCOUNT[hashes[i * HASH_BYTES + k]];
    unusable[i] = Math.abs(ones - 256) > 96 ? 1 : 0;
  }
  // Extensions regroupées par l'appli : leurs sous-extensions ont leur code.
  const allSets = catalog.sets.flatMap((s) => [s, ...(s.subsets || [])]);
  // Au Japon, le code n'est imprimé que depuis Soleil et Lune (et sur les CP).
  const printed = (s) =>
    s.abbr && (lang !== "ja" || /^(M|S|SV|SM|CP)\d/.test(s.abbr));
  const codeOfSet = new Map(
    // Le texte lu est mis en majuscules (« SV2a » devient « SV2A »).
    allSets.filter(printed).map((s) => [s.id, s.abbr.toUpperCase()]),
  );
  const knownCodes = new Set(codeOfSet.values());
  const byNumber = new Map();
  for (const card of catalog.cards) {
    if (!/^\d+$/.test(card.localId) || !card.official) continue;
    const key = Number(card.localId) + "/" + Number(card.official);
    if (!byNumber.has(key)) byNumber.set(key, []);
    byNumber.get(key).push(card);
  }

  // Les `count` cartes les plus proches de l'empreinte.
  function nearest(hash, count = 6) {
    const best = [];
    const h = new Uint32Array(hash.buffer, hash.byteOffset, WORDS);
    for (let i = 0, base = 0; i < ids.length; i++, base += WORDS) {
      if (unusable[i]) continue;
      let d = 0;
      for (let k = 0; k < WORDS; k++) {
        let v = words[base + k] ^ h[k];
        v -= (v >>> 1) & 0x55555555;
        v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
        d += Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
      }
      if (best.length < count || d < best[best.length - 1].d) {
        best.push({ id: ids[i], d });
        best.sort((a, b) => a.d - b.d);
        if (best.length > count) best.pop();
      }
    }
    return best.map((b) => ({ card: cards.get(b.id), d: b.d }));
  }
  function distanceTo(hash, id) {
    const i = position.get(id);
    return i === undefined ? null : hashDistance(hashes, i * HASH_BYTES, hash);
  }

  // Plusieurs cadrages autour du cadre (décalés, plus grands, plus petits) :
  // on garde celui qui ressemble le plus à une carte du catalogue. Ainsi il
  // n'est pas nécessaire de viser parfaitement.
  function bestFraming(candidates) {
    let best = null;
    for (const candidate of candidates) {
      const [first, second] = nearest(candidate.hash, 2);
      if (!first) continue;
      const score =
        first.d - Math.min(12, (second?.d ?? first.d) - first.d) / 4;
      if (!best || score < best.score) best = { ...candidate, score };
    }
    return best;
  }

  function identifyCard({ hash: rawHash, text }) {
    const hash =
      rawHash && !(rawHash.detail < SCAN_MIN_DETAIL) ? rawHash : null;
    const read = readCardNumber(text, knownCodes);
    let numbered =
      read.number !== null
        ? byNumber.get(read.number + "/" + read.total) || []
        : [];
    if (read.codes.length && numbered.length) {
      const sameCode = numbered.filter((c) =>
        read.codes.includes(codeOfSet.get(c.setId)),
      );
      // Un code explicite incompatible interdit une confirmation par numéro.
      // Les anciennes extensions sans code restent identifiables par l'image.
      if (sameCode.length) numbered = sameCode;
      else numbered = [];
    }
    const near = hash && ids.length ? nearest(hash) : [];

    // 1. Le numéro lu désigne des cartes : l'image choisit parmi elles.
    if (numbered.length) {
      const scored = numbered
        .map((card) => ({ card, d: hash ? distanceTo(hash, card.id) : null }))
        .sort((a, b) => (a.d ?? 999) - (b.d ?? 999));
      const [first, second] = scored;
      // Si le numéro et une image très convaincante désignent deux cartes
      // différentes, demander un choix plutôt que confirmer la mauvaise carte.
      const [visual, visualSecond] = near;
      if (
        visual &&
        visual.d <= SCAN_SURE &&
        (!visualSecond || visualSecond.d - visual.d >= SCAN_GAP) &&
        !numbered.some((card) => card.id === visual.card.id)
      )
        return {
          status: "choice",
          by: "conflict",
          cards: [visual.card, ...scored.slice(0, 2).map((s) => s.card)],
        };
      if (
        scored.length === 1 &&
        (first.d === null || first.d <= SCAN_WITH_NUMBER)
      )
        return {
          status: "sure",
          card: first.card,
          by: "number",
          alternatives: [],
        };
      if (
        first.d !== null &&
        first.d <= SCAN_WITH_NUMBER &&
        (!second || second.d === null || second.d - first.d >= SCAN_GAP / 2)
      )
        return {
          status: "sure",
          card: first.card,
          by: "number+image",
          alternatives: scored.slice(1, 3).map((s) => s.card),
        };
      if (
        scored.length <= 4 &&
        (first.d === null || first.d <= SCAN_WITH_NUMBER)
      )
        return {
          status: "choice",
          by: "number",
          cards: scored.slice(0, 3).map((s) => s.card),
        };
    }

    // 2. L'image seule.
    if (near.length) {
      const [first, second] = near;
      const incompatible =
        read.codes.length &&
        codeOfSet.has(first.card.setId) &&
        !read.codes.includes(codeOfSet.get(first.card.setId));
      if (incompatible && first.d <= SCAN_SURE)
        return {
          status: "choice",
          by: "conflict",
          cards: near.slice(0, 3).map((n) => n.card),
        };
      if (first.d <= SCAN_SURE && (!second || second.d - first.d >= SCAN_GAP))
        return {
          status: "sure",
          card: first.card,
          by: "image",
          instant:
            first.d <= SCAN_INSTANT &&
            (!second || second.d - first.d >= SCAN_INSTANT_GAP),
          alternatives: near.slice(1, 3).map((n) => n.card),
        };
      // Même illustration (réimpressions) : plusieurs cartes à égalité.
      if (first.d <= SCAN_SURE) {
        const close = near.filter((n) => n.d - first.d < SCAN_GAP).slice(0, 3);
        return {
          status: "choice",
          by: "image",
          cards: close.map((n) => n.card),
        };
      }
    }
    return { status: "none", near: near.slice(0, 3), read };
  }

  return {
    identifyCard,
    bestFraming,
    nearest,
    readCardNumber: (t) => readCardNumber(t, knownCodes),
    setCode: (setId) => allSets.find((s) => s.id === setId)?.abbr || "",
  };
}

// Seules les observations consécutives d'un même résultat sont stables.
function stableScanResult(history, key, required) {
  history.push(key);
  if (history.length > 4) history.shift();
  return (
    key !== "none" &&
    history.length >= required &&
    history.slice(-required).every((value) => value === key)
  );
}

if (typeof module !== "undefined")
  module.exports = {
    createCardMatcher,
    readCardNumber,
    stableScanResult,
    SCAN_SURE,
    SCAN_GAP,
    SCAN_INSTANT,
  };
