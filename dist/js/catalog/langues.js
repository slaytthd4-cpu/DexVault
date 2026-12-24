/**
 * Cartes françaises et japonaises (demande d'Evan du 24 décembre 2026).
 *
 * Une seule collection, les deux langues ensemble. Une carte ou une extension
 * japonaise porte `lang: "ja"` et `jp` (son nom japonais) ; son identifiant
 * commence par « ja- ». L'Accueil, le Catalogue, la recherche de cartes et le
 * Scanner montrent une langue à la fois : un seul choix pour tous, gardé sur
 * l'appareil. « Mes cartes » les montre toutes.
 */
const flagFr =
  '<svg class="flag" viewBox="0 0 3 2" role="img" aria-label="Française"><rect width="1" height="2" fill="#0055a4"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#ef4135"/></svg>';
const flagJa =
  '<svg class="flag" viewBox="0 0 3 2" role="img" aria-label="Japonaise"><rect width="3" height="2" fill="#fff"/><circle cx="1.5" cy="1" r=".6" fill="#d7263d"/></svg>';

const isJapanese = (x) => x?.lang === "ja";
const cardLang = (x) => (isJapanese(x) ? "ja" : "fr");
const langFlag = (x) => (isJapanese(x) ? flagJa : flagFr);
// Dans les listes, seules les japonaises sont signalées.
const japaneseFlag = (x) => (isJapanese(x) ? flagJa + " " : "");
// Pour les textes à copier ou à publier.
const japaneseNote = (x) => (isJapanese(x) ? " · version japonaise" : "");

const cardLanguages = [
  ["fr", "Françaises", flagFr],
  ["ja", "Japonaises", flagJa],
];
let catalogLang = DisplayPreferences.get("langue", ["fr", "ja"], "fr");
let mineLang = ""; // « Mes cartes » : "" = toutes

function setCatalogLang(lang) {
  catalogLang = lang;
  DisplayPreferences.set("langue", lang);
}

function langButtons(value, all = false) {
  return [...(all ? [["", "Toutes", ""]] : []), ...cardLanguages]
    .map(
      ([lang, label, flag]) =>
        `<button type="button" data-lang="${lang}" aria-pressed="${lang === value}">${flag.replace('role="img"', 'aria-hidden="true"')}${label}</button>`,
    )
    .join("");
}
function langSwitch(value, all = false) {
  return `<div class="view-switch lang-switch" role="group" aria-label="Langue des cartes">${langButtons(value, all)}</div>`;
}
// Marque la langue choisie dans un choix déjà affiché.
function pressLang(root, value) {
  root
    .querySelectorAll("[data-lang]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.lang === value)),
    );
}

const ownsJapanese = () =>
  state.cards.some((r) => isJapanese(byCard.get(r.cardId)));

// Langue montrée sur la page ouverte ; "" = les deux.
function pageLang() {
  if (page === "Catalogue") return catalogLang;
  return page === "Mes cartes" && ownsJapanese() ? mineLang : "";
}
const inLang = (x, lang) => !lang || cardLang(x) === lang;

// Code court d'une extension (« MEW », « SV2a »).
const setCode = (s) =>
  isJapanese(s)
    ? s.abbr
    : setLogos[s.id] || imageMap[s.id] || s.id.toUpperCase();

// Sur la fiche d'une carte japonaise : la même carte en français.
function frenchVersionTile(card) {
  const french = byCard.get(card.fr);
  if (!french) return "";
  return `<button type="button" class="fc-tile fc-french" id="french-version">${art(french)}<span class="fc-french-text"><small>${flagFr} Version française</small><b>${esc(french.setName)} · ${cardNumber(french)}</b><span>${owned(french.id) ? "Dans ta collection" : "Pas encore dans ta collection"}</span></span><span aria-hidden="true">›</span></button>`;
}
