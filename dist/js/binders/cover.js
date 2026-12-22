function coverChoices(name, legend, options, selected) {
  return `<fieldset class="cover-options"><legend>${legend}</legend><div>${Object.entries(
    options,
  )
    .map(([key, label]) => {
      const sample =
        name === "color"
          ? `<i class="cover-swatch" data-color="${key}" aria-hidden="true"></i>`
          : `<i class="cover-effect-sample" data-pattern="${key}" aria-hidden="true"></i>`;
      return `<label><input type="radio" name="${name}" value="${key}" ${selected === key ? "checked" : ""}><span>${sample}${label}</span></label>`;
    })
    .join("")}</div></fieldset>`;
}

// Aperçu en direct : la même tuile que sur la page Classeurs.
function binderCoverPreview() {
  return `<div class="binder-shelf single cover-live"><div class="binder-tile cover-preview" aria-label="Aperçu du classeur"></div><button type="button" id="classic-cover" aria-label="Revenir au style classique">↺ Classique</button></div>`;
}

// Format des pages : deux choix côte à côte, avec la grille dessinée.
function binderPageFormat(selected = 9) {
  return `<fieldset class="page-format"><legend class="visually-hidden">Format des pages</legend>${[
    [9, 3, "3 × 3"],
    [12, 4, "4 × 3"],
  ]
    .map(
      ([size, columns, grid]) =>
        `<label><input type="radio" name="pageSize" value="${size}" ${size === selected ? "checked" : ""}><span><i class="page-grid" style="--columns:${columns}" aria-hidden="true">${"<b></b>".repeat(size)}</i><span><strong>${size} cartes</strong><small>${grid}</small></span></span></label>`,
    )
    .join("")}</fieldset>`;
}

// Effets proposés : ceux de tout le monde et l'effet déjà choisi, même
// ancien, pour pouvoir le garder. Les illustrations ont leur propre liste.
function binderPatternChoices(current) {
  const choices = { ...coverPatternChoices };
  if (current && coverPatterns[current] && !choices[current])
    choices[current] = coverPatterns[current];
  return choices;
}

// Illustrations débloquées (Personnaliser, Boutique), plus celle déjà posée
// sur le classeur. Elles se posent par-dessus l'effet.
function binderIllustrationChoices(current) {
  const won =
    typeof Dressing === "object" && Dressing.data ? Dressing.covers() : [];
  const choices = {};
  for (const id of won)
    if (coverExclusives[id]) choices[id] = coverExclusives[id];
  if (coverExclusives[current]) choices[current] = coverExclusives[current];
  return choices;
}
// Encore des illustrations à acheter : raccourci vers la Boutique.
function moreIllustrations(owned) {
  return typeof Boutique === "object" &&
    Object.keys(coverExclusives).some((id) => !owned[id])
    ? `<button type="button" class="cover-more" data-cover-more><b aria-hidden="true">＋</b>Plus d’illustrations</button>`
    : "";
}

function illustrationChoices(options, selected) {
  const more = moreIllustrations(options);
  if (!Object.keys(options).length)
    return more
      ? `<div class="cover-options cover-illustrations"><div>${more}</div></div>`
      : "";
  const choice = (key, label, sample) =>
    `<label><input type="radio" name="art" value="${key}" ${selected === key ? "checked" : ""}><span>${sample}${label}</span></label>`;
  return `<fieldset class="cover-options cover-illustrations"><legend>Illustrations</legend><div>${choice(
    "",
    "Aucune",
    '<i class="cover-illustration-sample cover-no-art" aria-hidden="true"></i>',
  )}${Object.entries(options)
    .map(([key, label]) =>
      choice(
        key,
        label,
        `<i class="cover-illustration-sample" data-pattern="${key}" aria-hidden="true"></i>`,
      ),
    )
    .join("")}${more}</div></fieldset>`;
}

function binderAppearanceEditor(binder, withPreview = true) {
  const first = binder ? "banner" : "logo";
  const layers = coverLayers(binder?.cover);
  const sections = [
    ["logo", "Logo", binderIconPicker(binder?.icon)],
    [
      "banner",
      "Bannière",
      illustrationChoices(binderIllustrationChoices(layers.art), layers.art) +
        coverChoices(
          "color",
          "Couleur de la bannière",
          coverColors,
          layers.color,
        ),
    ],
    [
      "effect",
      "Effet",
      coverChoices(
        "pattern",
        "Effet de la bannière",
        binderPatternChoices(layers.effect),
        layers.effect,
      ),
    ],
  ];
  return `<section class="appearance-editor" aria-label="Apparence du classeur">
    ${withPreview ? binderCoverPreview() : ""}
    <div class="appearance-sections" role="group" aria-label="Sections de personnalisation">${sections
      .map(
        ([id, label]) =>
          `<button type="button" data-section="${id}" aria-controls="appearance-${id}" aria-pressed="${first === id}">${label}</button>`,
      )
      .join("")}</div>
    <div class="appearance-panes">${sections.map(([id, , content]) => `<div id="appearance-${id}" data-pane="${id}" ${id === first ? "" : "hidden"}>${content}</div>`).join("")}</div>
  </section>`;
}

function selectedBinderCover(form) {
  const color = form.elements.color.value;
  const pattern = form.elements.pattern.value;
  const art = form.elements.art?.value || "";
  if (color === "classic" && pattern === "plain" && !art) return undefined;
  return art ? { color, pattern, art } : { color, pattern };
}

function bindAppearanceEditor(form, binder) {
  const editor = form.querySelector(".appearance-editor");
  const preview = form.querySelector(".cover-preview");
  const reset = form.querySelector("#classic-cover");
  function updatePreview() {
    // Le nom et le format en cours de saisie s'affichent tout de suite.
    const draft = {
      ...(binder || { slots: [], pageCount: 1 }),
      name:
        form.elements.name.value.trim() || binder?.name || "Nouveau classeur",
      pageSize: Number(form.elements.pageSize.value),
    };
    preview.innerHTML = binderTileContent({
      ...draft,
      icon: form.elements.binderIcon.value,
    });
    editor.dataset.color = preview.dataset.color = form.elements.color.value;
    preview.dataset.pattern = form.elements.pattern.value;
    const art = form.elements.art?.value || "";
    if (art) preview.dataset.coverArt = art;
    else delete preview.dataset.coverArt;
    reset.disabled = !selectedBinderCover(form);
  }
  const buttons = editor.querySelectorAll("[data-section]");
  for (const button of buttons) {
    button.onclick = () => {
      for (const choice of buttons)
        choice.setAttribute("aria-pressed", String(choice === button));
      for (const pane of editor.querySelectorAll("[data-pane]"))
        pane.hidden = pane.dataset.pane !== button.dataset.section;
      editor.querySelector(".appearance-panes").scrollTop = 0;
    };
  }
  form.addEventListener("input", updatePreview);
  const more = form.querySelector("[data-cover-more]");
  if (more) more.onclick = () => Boutique.open("cover");
  reset.onclick = () => {
    form.elements.color.value = "classic";
    form.elements.pattern.value = "plain";
    if (form.elements.art) form.elements.art.value = "";
    updatePreview();
  };
  updatePreview();
}
