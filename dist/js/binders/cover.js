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
  if (
    current &&
    coverPatterns[current] &&
    !coverExclusives[current] &&
    !choices[current]
  )
    choices[current] = coverPatterns[current];
  return choices;
}

// Illustrations débloquées (Personnaliser, Boutique), plus celle déjà posée
// sur le classeur. Aucune : la liste n'apparaît pas.
function binderIllustrationChoices(current) {
  const won =
    typeof Dressing === "object" && Dressing.data ? Dressing.covers() : [];
  const choices = {};
  for (const id of won)
    if (coverExclusives[id]) choices[id] = coverExclusives[id];
  if (coverExclusives[current]) choices[current] = coverExclusives[current];
  return choices;
}

function illustrationChoices(options, selected) {
  if (!Object.keys(options).length) return "";
  return `<fieldset class="cover-options cover-illustrations"><legend>Illustrations</legend><div>${Object.entries(
    options,
  )
    .map(
      ([key, label]) =>
        `<label><input type="radio" name="pattern" value="${key}" ${selected === key ? "checked" : ""}><span><i class="cover-illustration-sample" data-pattern="${key}" aria-hidden="true"></i>${label}</span></label>`,
    )
    .join("")}</div></fieldset>`;
}

function binderAppearanceEditor(binder, withPreview = true) {
  const first = binder ? "banner" : "logo";
  const sections = [
    ["logo", "Logo", binderIconPicker(binder?.icon)],
    [
      "banner",
      "Bannière",
      illustrationChoices(
        binderIllustrationChoices(binder?.cover?.pattern),
        binder?.cover?.pattern,
      ) +
        coverChoices(
          "color",
          "Couleur de la bannière",
          coverColors,
          binder?.cover?.color || "classic",
        ),
    ],
    [
      "effect",
      "Effet",
      coverChoices(
        "pattern",
        "Effet de la bannière",
        binderPatternChoices(binder?.cover?.pattern),
        binder?.cover?.pattern || "plain",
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
  return color === "classic" && pattern === "plain"
    ? undefined
    : { color, pattern };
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
  reset.onclick = () => {
    form.elements.color.value = "classic";
    form.elements.pattern.value = "plain";
    updatePreview();
  };
  updatePreview();
}
