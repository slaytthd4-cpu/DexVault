// Choix communs au formulaire et à la validation des classeurs synchronisés.
const coverColors = {
  classic: "Classique",
  ebony: "Ébène",
  slate: "Ardoise",
  pearl: "Perle",
  cloud: "Nuage",
  midnight: "Minuit",
  ocean: "Océan",
  sky: "Ciel",
  glacier: "Glacier",
  lagoon: "Lagon",
  turquoise: "Turquoise",
  mint: "Menthe",
  emerald: "Émeraude",
  forest: "Forêt",
  lime: "Citron vert",
  apple: "Pomme",
  sunshine: "Soleil",
  honey: "Miel",
  copper: "Cuivre",
  chocolate: "Chocolat",
  ember: "Braise",
  coral: "Corail",
  cherry: "Cerise",
  ruby: "Rubis",
  bordeaux: "Bordeaux",
  rose: "Rose",
  sakura: "Sakura",
  fuchsia: "Fuchsia",
  orchid: "Orchidée",
  lavender: "Lavande",
  violet: "Violet nuit",
  indigo: "Indigo",
};
// Effets proposés, sur le thème Pokémon.
const coverPatternChoices = {
  plain: "Uni",
  pokeballs: "Poké Balls",
  thunder: "Éclairs",
  flames: "Flammes",
  waves: "Vagues",
  leaves: "Feuilles",
  ghost: "Brume spectrale",
  psychic: "Ondes psy",
  scales: "Écailles de dragon",
  shiny: "Shiny",
  holo: "Holo de carte",
  snow: "Neige",
  crystals: "Cristaux de glace",
  bubbles: "Bulles",
  petals: "Pétales",
  hearts: "Cœurs",
  fireflies: "Lucioles",
  rainbow: "Arc-en-ciel",
  sandstorm: "Tempête de sable",
  galaxy: "Galaxie",
};
// Couvertures exclusives : bannières illustrées (img/couvertures/), gagnées
// avec les extensions complétées (Dressing, core/dressing.js et
// server/rewards.cjs) ; proposées seulement une fois gagnées.
const coverExclusives = {
  johto: "Légendes de Johto",
  evoli: "La famille Évoli",
  cosmos: "Voyage cosmique",
  spectres: "Royaume des spectres",
  flammes: "Flammes légendaires",
  hoenn: "Trio de Hoenn",
  kanto: "Départ de Kanto",
  mewtwo: "Mewtwo et Mew",
  dragons: "Puissance des dragons",
  sinnoh: "Créateurs de Sinnoh",
};
// Tous les effets acceptés : les anciens restent valables pour les classeurs
// qui les utilisent déjà, mais ne sont plus proposés.
const coverPatterns = {
  ...coverPatternChoices,
  ...coverExclusives,
  stars: "Étoiles",
  aurora: "Aurore boréale",
  prism: "Prisme",
  gold: "Poussière d’or",
  orbits: "Orbites",
};
// Une couverture = une couleur, un effet (pattern) et, en plus, une
// illustration exclusive (art). Les anciens classeurs rangeaient
// l'illustration dans pattern : elle est relue comme art, sans effet.
function coverLayers(cover) {
  const pattern = typeof cover?.pattern === "string" ? cover.pattern : "plain";
  const legacy = Object.hasOwn(coverExclusives, pattern);
  const art =
    typeof cover?.art === "string" && Object.hasOwn(coverExclusives, cover.art)
      ? cover.art
      : legacy
        ? pattern
        : "";
  return {
    color: typeof cover?.color === "string" ? cover.color : "classic",
    effect:
      legacy || !Object.hasOwn(coverPatterns, pattern) ? "plain" : pattern,
    art,
    // Pages du classeur transparentes, le décor de l'appli visible au travers
    // (option « Illustration en fond » du menu du classeur).
    fond: Boolean(art) && cover?.fond === true,
  };
}
// Attributs HTML d'une couverture (data-color, data-pattern, data-cover-art).
function coverAttrs(cover) {
  const { color, effect, art } = coverLayers(cover);
  const clean = (v) => String(v).replace(/[^a-z0-9-]/gi, "");
  return `data-color="${clean(color)}" data-pattern="${clean(effect)}"${art ? ` data-cover-art="${clean(art)}"` : ""}`;
}
// Attributs d'une page ouverte du classeur : sa couleur et, si l'option
// « Illustration en fond » est activée, sa transparence (data-transparent).
function coverPageAttrs(cover) {
  const { color, fond } = coverLayers(cover);
  const clean = (v) => String(v).replace(/[^a-z0-9-]/gi, "");
  return `data-color="${clean(color)}"${fond ? " data-transparent" : ""}`;
}
if (typeof module !== "undefined")
  module.exports = {
    coverColors,
    coverPatterns,
    coverPatternChoices,
    coverExclusives,
    coverLayers,
    coverPageAttrs,
  };
