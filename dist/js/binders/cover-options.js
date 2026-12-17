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
if (typeof module !== "undefined")
  module.exports = {
    coverColors,
    coverPatterns,
    coverPatternChoices,
    coverExclusives,
  };
