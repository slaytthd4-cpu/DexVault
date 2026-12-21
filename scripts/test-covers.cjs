// Décorations de classeur : effets Pokémon proposés, anciens effets toujours
// acceptés (classeurs existants), logos animés présents.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const {
  coverPatterns,
  coverPatternChoices,
  coverExclusives,
  coverLayers,
  coverPageAttrs,
} = require("../dist/js/binders/cover-options.js");
const { validateCollection } = require("../server/collection-validation.cjs");

const binder = (pattern) => ({
  cards: [],
  binders: [
    {
      id: "b",
      name: "B",
      icon: "rayquaza",
      pageSize: 9,
      pageCount: 1,
      slots: [],
      cover: { color: "ocean", pattern },
    },
  ],
  wishes: [],
  lists: [],
});
for (const pattern of Object.keys(coverPatterns))
  validateCollection(binder(pattern));
for (const legacy of ["stars", "aurora", "prism", "gold", "orbits"]) {
  assert(coverPatterns[legacy], "ancien effet toujours accepté : " + legacy);
  assert(!coverPatternChoices[legacy], "ancien effet plus proposé : " + legacy);
}
assert.throws(() => validateCollection(binder("inconnu")));

// Illustration (art) par-dessus un effet ; les anciens classeurs qui
// rangeaient l'illustration dans pattern la relisent comme art.
const withArt = (art) => {
  const state = binder("snow");
  state.binders[0].cover.art = art;
  return state;
};
for (const art of Object.keys(coverExclusives))
  validateCollection(withArt(art));
assert.throws(() => validateCollection(withArt("snow")));
assert.throws(() => validateCollection(withArt(42)));
assert.deepEqual(coverLayers({ color: "ocean", pattern: "johto" }), {
  color: "ocean",
  effect: "plain",
  art: "johto",
  fond: false,
});
assert.deepEqual(
  coverLayers({ color: "ocean", pattern: "snow", art: "hoenn" }),
  { color: "ocean", effect: "snow", art: "hoenn", fond: false },
);
assert.deepEqual(coverLayers(undefined), {
  color: "classic",
  effect: "plain",
  art: "",
  fond: false,
});

// Option « Illustration en fond » : les pages prennent le décor sans
// Pokémon de l'illustration, seulement si le classeur en a une.
const withFond = (fond, art = "flammes") => {
  const state = withArt(art);
  state.binders[0].cover.fond = fond;
  return state;
};
validateCollection(withFond(true));
validateCollection(withFond(false));
assert.throws(() => validateCollection(withFond("oui")));
assert.equal(
  coverPageAttrs({
    color: "ocean",
    pattern: "snow",
    art: "flammes",
    fond: true,
  }),
  'data-color="ocean" data-page-art="flammes"',
);
assert.equal(
  coverPageAttrs({ color: "ocean", pattern: "snow", art: "flammes" }),
  'data-color="ocean"',
);
assert.equal(
  coverPageAttrs({ color: "ocean", pattern: "snow", fond: true }),
  'data-color="ocean"',
);
const dressing = fs.readFileSync("dist/css/dressing.css", "utf8");
for (const art of Object.keys(coverExclusives)) {
  assert(
    fs.existsSync(`dist/img/couvertures/${art}-fond.webp`),
    "décor sans Pokémon manquant : " + art,
  );
  assert.match(dressing, new RegExp(`\\[data-page-art="${art}"\\]`));
}

const css = fs.readFileSync("dist/css/classeurs.css", "utf8");
for (const pattern of Object.keys(coverPatternChoices).filter(
  (p) => p !== "plain",
))
  assert.match(css, new RegExp(`\\[data-pattern="${pattern}"\\]::before`));

const lists = fs.readFileSync("dist/js/collection/lists-view.js", "utf8");
const animated = [...lists.matchAll(/\["([a-z]+)", "[^"]+"\]/g)]
  .map((m) => m[1])
  .filter((id) => !id.endsWith("-ball"));
assert(animated.length >= 16);
for (const id of animated)
  assert(
    fs.existsSync(`dist/assets/binder-anim-${id}.gif`),
    "logo animé manquant : " + id,
  );

console.log(
  `PASS: décorations — ${Object.keys(coverPatternChoices).length} effets proposés, anciens effets acceptés, ${animated.length} logos animés.`,
);
