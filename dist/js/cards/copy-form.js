// États d'une carte : les cinq mêmes dans la collection et au Marché
// (core/market.js). Une carte notée avant avec l'un des deux états retirés
// s'affiche dans l'état juste en dessous, pour ne jamais la surévaluer ;
// sa fiche enregistrée n'est pas modifiée.
const CARD_CONDITIONS = ["Mint", "Near Mint", "Good", "Played", "Poor"];
const CARD_CONDITIONS_RETIRED = { Excellent: "Good", "Light Played": "Played" };
function cardCondition(value) {
  const text = typeof value === "string" ? value : "";
  return CARD_CONDITIONS_RETIRED[text] || text;
}

// Fenêtre « Ajouter à ma collection » (css/ajout.css) : un pop-up en verre
// au centre. En haut le titre et ✕ ; la carte et la quantité (− 1 +) ; la
// version en pastilles (« Normale » cochée d'office) ; le classeur ; « Plus
// de détails » repliable ; le bouton vert ＋ Ajouter en bas.
function openCopyForm(card, onSaved) {
  const dialog = $("#copy-dialog");
  if (dialog.open) return;
  const variantChip = (value, label = value, checked = false) =>
    `<label class="ca-chip"><input type="radio" name="variant" value="${esc(value)}" ${checked ? "checked" : ""}><span>${esc(label)}</span></label>`;
  dialog.innerHTML = `<form id="copy-form" class="ca">
    <div class="ca-head"><div class="ca-bar">
      <button type="button" class="ca-round ca-close" aria-label="Fermer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <h2 id="copy-title" tabindex="-1" autofocus>Ajouter à ma collection</h2>
    </div></div>
    <div class="ca-body">
      <div class="ca-tile ca-card">
        ${art(card)}
        <div class="ca-card-side">
          <p id="copy-card"><b>${esc(card.name)}</b><span>${japaneseFlag(card)}${esc(card.setName)} · ${cardNumber(card)}</span></p>
          <div class="ca-stepper" role="group" aria-label="Quantité">
            <button type="button" class="ca-round" data-step="-1" aria-label="Une de moins">−</button>
            <input name="quantity" type="number" inputmode="numeric" min="1" max="100000" step="1" value="1" required aria-label="Quantité">
            <button type="button" class="ca-round" data-step="1" aria-label="Une de plus">+</button>
          </div>
        </div>
      </div>
      <div class="ca-tile" role="radiogroup" aria-labelledby="copy-variant-title">
        <span class="ca-title" id="copy-variant-title">Version</span>
        <div class="ca-chips">${variantChip("Normale", "Normale", true)}</div>
      </div>
      <label class="ca-tile">
        <span class="ca-title">Classeur</span>
        <select name="binder"><option value="">Cartes à ranger</option>${state.binders.map((b) => `<option value="${esc(b.id)}" ${context?.key === "binders" && context.id === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select>
      </label>
      <details class="ca-tile ca-more">
        <summary class="ca-title">Plus de détails<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
        <div class="ca-grid">
          <label>État<select name="condition">
            <option value="">—</option>${CARD_CONDITIONS.map((name) => `<option>${name}</option>`).join("")}
          </select></label>
          <label>Gradation<input name="grade" type="text" maxlength="80" placeholder="PSA 10…"></label>
          <label>Prix payé / carte<input name="purchasePrice" type="text" inputmode="decimal" maxlength="13" pattern="[0-9]+([,.][0-9]{1,2})?" placeholder="12,50 €"></label>
          <label>Valeur / carte<input name="estimatedValue" type="text" inputmode="decimal" maxlength="13" pattern="[0-9]+([,.][0-9]{1,2})?" placeholder="15,00 €"></label>
          <label>Date d’achat<input name="purchaseDate" type="date" max="9999-12-31"></label>
          <label>Provenance<input name="source" type="text" maxlength="160" placeholder="Boutique…"></label>
          <label class="ca-wide">Notes<textarea name="notes" maxlength="2000" rows="2"></textarea></label>
        </div>
      </details>
      <p id="copy-error" class="ca-error" role="alert" hidden></p>
    </div>
    <div class="ca-foot">
      <button type="submit" class="ca-add"><span aria-hidden="true">＋</span> <span class="ca-add-text">Ajouter</span></button>
    </div>
  </form>`;
  const form = dialog.querySelector("form");
  const submit = form.querySelector('[type="submit"]');
  const cancel = form.querySelector(".ca-close");
  const error = form.querySelector('[role="alert"]');
  fetchCardDetails(card, 10000)
    .then((details) => {
      if (!form.isConnected) return;
      // Les versions qui existent pour cette carte ; « Normale » cochée
      // si elle existe, sinon la première (une carte seulement holo, par
      // exemple). Sans réponse, « Normale » reste seule.
      const labels = cardVariantLabels(details);
      if (!labels.length) return;
      const chips = form.querySelector(".ca-chips");
      const picked = chips.querySelector("input:checked")?.value;
      const keep = labels.includes(picked)
        ? picked
        : labels.includes("Normale")
          ? "Normale"
          : labels[0];
      chips.innerHTML = labels
        .map((label) => variantChip(label, label, label === keep))
        .join("");
    })
    .catch(() => {});
  cancel.onclick = () => dialog.close();
  // Quantité : boutons − et + (entre 1 et 100 000).
  const quantity = form.elements.quantity;
  const less = form.querySelector('[data-step="-1"]');
  const addText = form.querySelector(".ca-add-text");
  const syncQuantity = () => {
    const n = Math.floor(Number(quantity.value)) || 1;
    less.disabled = !(n > 1);
    addText.textContent = n > 1 ? `Ajouter ${n} cartes` : "Ajouter";
  };
  for (const button of form.querySelectorAll("[data-step]"))
    button.onclick = () => {
      const current = Math.floor(Number(quantity.value)) || 1;
      quantity.value = Math.min(
        100000,
        Math.max(1, current + Number(button.dataset.step)),
      );
      syncQuantity();
    };
  quantity.oninput = syncQuantity;
  syncQuantity();
  // « Plus de détails » reste ouvert ou fermé comme la dernière fois, et
  // s'ouvre si un champ replié est mal rempli (sinon l'erreur serait cachée).
  const more = form.querySelector(".ca-more");
  more.open =
    DisplayPreferences.get("detailsAjout", ["ouvert", "ferme"], "ferme") ===
    "ouvert";
  more.ontoggle = () =>
    DisplayPreferences.set("detailsAjout", more.open ? "ouvert" : "ferme");
  form.addEventListener(
    "invalid",
    (event) => {
      if (more.contains(event.target)) more.open = true;
    },
    true,
  );
  dialog.oncancel = (event) => {
    if (submit.disabled) event.preventDefault();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const values = new FormData(form);
    const details = {};
    for (const key of [
      "condition",
      "grade",
      "purchaseDate",
      "source",
      "notes",
    ]) {
      const value = values.get(key).trim();
      if (value) details[key] = value;
    }
    for (const key of ["purchasePrice", "estimatedValue"]) {
      const value = values.get(key);
      if (value) {
        const [euros, cents = ""] = value.replace(",", ".").split(".");
        details[key + "Cents"] =
          Number(euros) * 100 + Number(cents.padEnd(2, "0"));
      }
    }
    submit.disabled = cancel.disabled = true;
    error.hidden = true;
    try {
      const saved = await addOwned(
        card,
        values.get("variant"),
        values.get("binder"),
        Number(values.get("quantity")),
        Object.keys(details).length ? details : undefined,
      );
      if (saved) {
        dialog.close();
        onSaved?.();
      } else {
        error.textContent =
          $("#toast .toast-text")?.textContent ||
          "L’ajout n’a pas pu être confirmé.";
        error.hidden = false;
      }
    } finally {
      submit.disabled = cancel.disabled = false;
    }
  };
  dialog.showModal();
  dialog.scrollTop = 0;
}
