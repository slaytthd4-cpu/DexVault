/**
 * Recherche de cartes qui tolère les fautes de frappe.
 *
 * 1. Recherche normale : chaque mot tapé doit se trouver dans la carte (nom,
 *    numéro, identifiant, extension), dans n'importe quel ordre, sans tenir
 *    compte des accents, des majuscules ni des tirets (« dracaufeu ex »
 *    trouve « Dracaufeu-ex »).
 * 2. Si rien ne correspond : recherche approchante. Chaque mot de 4 lettres
 *    ou plus peut avoir une faute (deux pour 7 lettres ou plus) : lettre en
 *    trop, en moins, remplacée ou inversée (« dracofeu », « pikahcu »).
 *    Les mots sont comparés au vocabulaire du catalogue (noms des cartes et
 *    des extensions), calculé une seule fois.
 */
const searchSplit = (text) =>
  norm(text)
    .replace(/[-‐-―'’.,:;/()«»"!?]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);

const cardSearchText = new WeakMap();
function cardWords(card) {
  let text = cardSearchText.get(card);
  if (text === undefined) {
    text =
      " " +
      searchSplit(
        [card.name, card.jp, card.localId, card.id, card.setName].join(" "),
      ).join(" ") +
      " ";
    cardSearchText.set(card, text);
  }
  return text;
}

// Tous les mots tapés se trouvent dans la carte (début ou milieu de mot).
function matchesWords(card, words) {
  if (!words.length) return true;
  const text = cardWords(card);
  return words.every((w) => text.includes(w));
}

// Distance entre deux mots (lettre ajoutée, retirée, remplacée ou deux
// lettres inversées), arrêtée dès qu'elle dépasse `max`.
let distanceRows = [new Int32Array(0), new Int32Array(0), new Int32Array(0)];
function typoDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  // Trois lignes réutilisées suffisent pour les transpositions.
  if (distanceRows[0].length <= b.length)
    distanceRows = Array.from(
      { length: 3 },
      () => new Int32Array(b.length + 1),
    );
  let [older, previous, row] = distanceRows;
  for (let j = 0; j <= b.length; j++) previous[j] = j;
  for (let i = 1; i <= a.length; i++) {
    row[0] = i;
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, older[j - 2] + 1);
      row[j] = d;
      if (d < best) best = d;
    }
    if (best > max) return max + 1;
    const reuse = older;
    older = previous;
    previous = row;
    row = reuse;
  }
  return previous[b.length];
}

// Vocabulaire du catalogue : mot normalisé → mot tel qu'écrit (pour la
// suggestion « Tu cherchais peut-être… »).
let searchVocabulary = null;
let vocabularyCards = null;
function vocabulary() {
  if (searchVocabulary && vocabularyCards === catalog.cards)
    return searchVocabulary;
  vocabularyCards = catalog.cards;
  closeWordsCache.clear();
  searchVocabulary = new Map();
  for (const card of catalog.cards)
    for (const raw of [card.name, card.setName]
      .join(" ")
      .split(/[\s\-‐-―'’.,:;/()]+/)) {
      const key = norm(raw);
      if (key.length >= 3 && !searchVocabulary.has(key))
        searchVocabulary.set(key, raw);
    }
  return searchVocabulary;
}

const typoAllowance = (word) =>
  word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0;

// Pour chaque mot tapé, les mots du catalogue assez proches (entiers, ou
// leur début si le mot tapé est plus court : « dracofe » → « dracaufeu »).
const closeWordsCache = new Map();
function closeWords(word) {
  vocabulary();
  if (closeWordsCache.has(word)) return closeWordsCache.get(word);
  const result = findCloseWords(word);
  if (closeWordsCache.size > 200) closeWordsCache.clear();
  closeWordsCache.set(word, result);
  return result;
}
function findCloseWords(word) {
  const max = typoAllowance(word);
  if (!max || /^\d+$/.test(word)) return null;
  const found = [];
  for (const [key, raw] of vocabulary()) {
    if (Math.abs(key.length - word.length) > max && key.length < word.length)
      continue;
    let d = typoDistance(word, key, max);
    if (d > max && key.length > word.length)
      for (let n = word.length - 1; n <= word.length + 1 && d > max; n++)
        if (n >= 3 && n < key.length)
          d = Math.min(d, typoDistance(word, key.slice(0, n), max));
    if (d <= max) found.push({ key, raw, d });
  }
  return found.sort((a, b) => a.d - b.d || a.key.length - b.key.length);
}

/**
 * Prépare une recherche. Rend { words, test(card), fuzzy, suggestion } :
 * `test` vaut la recherche normale ; `relax()` passe en recherche approchante
 * (à appeler quand la recherche normale ne trouve rien).
 */
function cardSearch(query) {
  const words = searchSplit(query);
  const search = {
    words,
    fuzzy: false,
    suggestion: "",
    test: (card) => matchesWords(card, words),
    relax() {
      if (!words.length || !ready) return false;
      const options = words.map((w) => ({ w, close: closeWords(w) }));
      if (!options.some((o) => o.close?.length)) return false;
      const sets = options.map((o) =>
        o.close?.length ? o.close.map((c) => " " + c.key) : null,
      );
      this.fuzzy = true;
      this.suggestion = options
        .map((o) => (o.close?.length ? o.close[0].raw : o.w))
        .join(" ");
      this.test = (card) => {
        const text = cardWords(card);
        return options.every(
          (o, i) =>
            text.includes(o.w) ||
            (sets[i] && sets[i].some((k) => text.includes(k))),
        );
      };
      return true;
    },
  };
  return search;
}
