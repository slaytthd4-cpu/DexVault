// Choix communs au formulaire et à la validation des classeurs synchronisés.
const coverColors = {
  classic: "Classique",
  slate: "Ardoise",
  pearl: "Perle",
  midnight: "Minuit",
  ocean: "Océan",
  glacier: "Glacier",
  lagoon: "Lagon",
  emerald: "Émeraude",
  forest: "Forêt",
  lime: "Citron vert",
  honey: "Miel",
  copper: "Cuivre",
  ember: "Braise",
  coral: "Corail",
  ruby: "Rubis",
  rose: "Rose",
  sakura: "Sakura",
  orchid: "Orchidée",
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
};
// Tous les effets acceptés : les anciens restent valables pour les classeurs
// qui les utilisent déjà, mais ne sont plus proposés.
const coverPatterns = {
  ...coverPatternChoices,
  stars: "Étoiles",
  aurora: "Aurore boréale",
  prism: "Prisme",
  gold: "Poussière d’or",
  orbits: "Orbites",
};
if (typeof module !== "undefined")
  module.exports = { coverColors, coverPatterns, coverPatternChoices };
