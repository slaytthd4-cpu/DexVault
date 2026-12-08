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

function binderAppearanceEditor(binder) {
  const first = binder ? "banner" : "logo";
  const sections = [
    ["logo", "Logo", binderIconPicker(binder?.icon)],
    [
      "banner",
      "Bannière",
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
        // Un ancien effet déjà choisi reste affiché pour pouvoir le garder.
        coverPatternChoices[binder?.cover?.pattern] || !binder?.cover?.pattern
          ? coverPatternChoices
          : {
              ...coverPatternChoices,
              [binder.cover.pattern]: coverPatterns[binder.cover.pattern],
            },
        binder?.cover?.pattern || "plain",
      ),
    ],
  ];
  return `<section class="appearance-editor" aria-label="Apparence du classeur">
    <div class="collectionitem cover-preview" aria-label="Aperçu du classeur"></div>
    <div class="appearance-sections" role="group" aria-label="Sections de personnalisation">${sections
      .map(
        ([id, label]) =>
          `<button type="button" data-section="${id}" aria-controls="appearance-${id}" aria-pressed="${first === id}">${label}</button>`,
      )
      .join("")}</div>
    ${sections.map(([id, , content]) => `<div id="appearance-${id}" data-pane="${id}" ${id === first ? "" : "hidden"}>${content}</div>`).join("")}
    <button type="button" id="classic-cover">Revenir au style classique</button>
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
  const preview = editor.querySelector(".cover-preview");
  const reset = editor.querySelector("#classic-cover");
  function updatePreview() {
    const draft = binder || {
      name: form.elements.name.value.trim() || form.elements.name.placeholder,
      slots: [],
      pageSize: Number(form.querySelector("#newpagesize").value),
      pageCount: 1,
    };
    preview.innerHTML =
      binderListContent({ ...draft, icon: form.elements.binderIcon.value }) +
      '<span class="arrow" aria-hidden="true">›</span>';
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

function customizeBinderCover() {
  const binder = currentBinder();
  modal(`<h2>Personnaliser la couverture</h2><form id="cover-form">
    ${binderAppearanceEditor(binder)}
    <div class="cover-actions"><button type="button" id="cancel-cover">Annuler</button><button class="primary" type="submit">Enregistrer</button></div>
  </form>`);
  const form = $("#cover-form");
  bindAppearanceEditor(form, binder);
  $("#cancel-cover").onclick = closeModal;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const cover = selectedBinderCover(form);
    const icon = form.elements.binderIcon.value;
    if (
      await CollectionSync.change(() => {
        const current = state.binders.find((item) => item.id === binder.id);
        if (!current) throw Error("Classeur introuvable.");
        current.icon = icon;
        if (cover) current.cover = cover;
        else delete current.cover;
      })
    ) {
      closeModal();
      render();
      toast("Couverture enregistrée");
    }
  };
}
