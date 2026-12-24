let binderBadges = true;
// Étiquette d'une case : le symbole de rareté et le code de la série, en
// petit ; « À trouver » sur une place réservée, « ×2 » pour un doublon.
function pocketBadges(slot, card, record) {
  const key = card ? canonicalRarity(cardRarities().get(card.id) || "") : "";
  const rarity =
    key && key !== "Sans Rareté"
      ? `<b aria-hidden="true">${raritySymbol(key, card.setId)}</b>`
      : "";
  const parts = [
    slot.reserved ? '<span class="a-trouver">À trouver</span>' : "",
    card
      ? `<span>${rarity}${esc(imageMap[card.setId] || card.setId.toUpperCase())}</span>`
      : "",
    record?.qty > 1 ? `<span>×${record.qty}</span>` : "",
  ];
  return `<span class="pocket-badges">${parts.join("")}</span>`;
}
let binderId = null,
  binderPage = 0,
  binderMove = null,
  binderTarget = null;
function currentBinder() {
  return state.binders.find((b) => b.id === binderId);
}
function openBinder(id) {
  binderId = id;
  binderMove = null;
  binderPage = 0;
  context = null;
  page = "Classeur";
  closeModal();
  const b = currentBinder();
  if (!b) return go("Classeurs");
  render();
  window.scrollTo(0, 0);
}
// Ordinateur (≥ 1 100 px) : le classeur s'ouvre en double page, comme un
// vrai classeur posé à plat (pages 1-2, 3-4…). Téléphone : une page.
let binderDoubleMedia = null;
function binderSpread() {
  if (!binderDoubleMedia) {
    binderDoubleMedia = window.matchMedia("(min-width: 1100px)");
    binderDoubleMedia.addEventListener("change", () => {
      if (page === "Classeur") renderBinder();
    });
  }
  return binderDoubleMedia.matches ? 2 : 1;
}
// Choix de la page : « Page 2 sur 5 », ou « Pages 3-4 sur 5 » en double page.
function binderPageOptions(b) {
  const spread = binderSpread();
  const options = [];
  for (let i = 0; i < b.pageCount; i += spread) {
    const label =
      spread > 1 && i + 1 < b.pageCount
        ? `Pages ${i + 1}-${i + 2} sur ${b.pageCount}`
        : `Page ${i + 1} sur ${b.pageCount}`;
    options.push(`<option value="${i}">${label}</option>`);
  }
  return options.join("");
}
function renderBinder() {
  document.body.classList.add("binder-view");
  const b = currentBinder();
  if (!b) return go("Classeurs");
  binderPage = Math.min(binderPage, b.pageCount - 1);
  const spread = binderSpread();
  $("#title").textContent = b.name;
  $("#main").innerHTML =
    `<div class="binder-topbar">${backButton("Retour aux classeurs", { id: "bindersback" })}<div class="binder-banner collectionitem" ${coverAttrs(b.cover)}>${binderBannerContent(b)}<button type="button" id="bindercover" class="binder-cover-button" aria-label="Modifier le classeur"><span aria-hidden="true">🎨</span><span class="pill-text">Couverture</span></button></div><button id="bindermenu" class="binder-pill" aria-label="Options du classeur" aria-haspopup="dialog"><span aria-hidden="true">···</span><span class="pill-text"> Options</span></button></div>${binderMove !== null ? `<p class="selectionnotice reorder-notice" role="status">Carte ${binderMove + 1} sélectionnée : touche une autre carte pour les intervertir, ou une case vide pour la déplacer. Tu peux changer de page.<button id="cancelmove">Annuler la sélection</button></p>` : ""}<div class="binder-canvas${spread > 1 ? " double" : ""}" ${coverPageAttrs(b.cover)}>${`<div class="binder-sheet cols-${b.pageSize === 12 ? 4 : 3}">${'<button type="button" class="binder-slot"></button>'.repeat(b.pageSize)}</div>`.repeat(spread)}</div><div class="binder-pagination" data-color="${esc(b.cover?.color || "classic")}"><button id="prevpage" ${binderPage === 0 ? "disabled" : ""} aria-label="Page précédente">‹</button><select id="binderpage" aria-label="Page du classeur">${binderPageOptions(b)}</select><button id="nextpage" ${binderPage + spread >= b.pageCount ? "disabled" : ""} aria-label="Page suivante">›</button></div><section id="bindertray" aria-label="Cartes à ranger"></section>`;
  showBinderPage(b, binderPage);
  renderInventoryTray(b);
  $("#bindersback").onclick = () => go("Classeurs");
  $("#prevpage").onclick = () => BinderTurn.go(b, binderPage - spread);
  $("#nextpage").onclick = () => BinderTurn.go(b, binderPage + spread);
  $("#binderpage").onchange = (e) => BinderTurn.go(b, Number(e.target.value));
  $("#bindermenu").onclick = binderMenu;
  $("#bindercover").onclick = editBinder;
  watchBinderFit();
  if ($("#cancelmove"))
    $("#cancelmove").onclick = () => {
      binderMove = null;
      renderBinder();
    };
  // Toutes les pochettes (une page vide en fin de classeur n'en a pas).
  document.querySelectorAll(".binder-canvas .binder-slot").forEach(
    (el) =>
      (el.onclick = async () => {
        if (el.dataset.slot === undefined) return;
        const index = Number(el.dataset.slot);
        if (binderMove !== null) {
          if (index === binderMove) {
            binderMove = null;
            renderBinder();
            return;
          }
          await moveBinderSlot(b, binderMove, index);
        } else if (b.slots[index]) slotActions(index);
        else binderFeedback("Glisse une carte depuis « Cartes à ranger »");
      }),
  );
}
function showBinderPage(b, requestedPage) {
  const spread = binderSpread();
  binderPage = Math.max(0, Math.min(b.pageCount - 1, requestedPage));
  binderPage -= binderPage % spread;
  const offset = binderPage * b.pageSize;
  const wanted = new Set(
    b.slots
      .slice(offset, offset + b.pageSize * spread)
      .map((slot) => slot?.recordId)
      .filter(Boolean),
  );
  const records = new Map();
  if (wanted.size) {
    for (const copy of state.cards) {
      if (wanted.has(copy.id)) records.set(copy.id, copy);
      if (records.size === wanted.size) break;
    }
  }
  document.querySelectorAll(".binder-sheet").forEach((sheet, k) => {
    // Double page en fin de classeur impair : la page de droite reste vide.
    const blank = binderPage + k >= b.pageCount;
    sheet.classList.toggle("binder-blank", blank);
    sheet.querySelectorAll(".binder-slot").forEach((el, j) => {
      el.disabled = blank;
      if (blank) {
        el.className = "binder-slot";
        delete el.dataset.slot;
        el.removeAttribute("aria-label");
        el.tabIndex = -1;
        el.innerHTML = "";
        return;
      }
      el.removeAttribute("tabindex");
      const i = (binderPage + k) * b.pageSize + j,
        s = b.slots[i],
        c = s && byCard.get(s.cardId),
        r = records.get(s?.recordId);
      el.className = [
        "binder-slot",
        s && "filled",
        s?.reserved && "reserved",
        binderMove === i && "moving",
      ]
        .filter(Boolean)
        .join(" ");
      el.dataset.slot = String(i);
      el.setAttribute(
        "aria-label",
        "Emplacement " +
          (i + 1) +
          (s
            ? " : " +
              (c?.name || s.name || "Carte") +
              (s.reserved ? ", réservée" : "")
            : ", vide"),
      );
      el.innerHTML = s
        ? `${c ? art(c) : '<div class="cardart"><span>◈</span></div>'}${binderBadges ? pocketBadges(s, c, r) : ""}`
        : '<div class="slot-empty" aria-hidden="true"></div>';
    });
  });
  $("#binderpage").value = String(binderPage);
  $("#prevpage").disabled = binderPage === 0;
  $("#nextpage").disabled = binderPage + spread >= b.pageCount;
  BinderTurn.preload(b);
}

// Sur téléphone, le classeur, sa pagination et « Cartes à ranger » tiennent
// au-dessus de la barre du bas : la largeur de la vitrine est calculée depuis
// la hauteur qui reste (cartes au format 0,716). Écran trop court : taille
// normale, la page défile.
let binderFitObserver;
function fitBinder() {
  const main = $("#main");
  const canvas = $(".binder-canvas");
  const sheet = $(".binder-sheet");
  if (!main || !canvas || !sheet) return;
  main.style.removeProperty("--binder-width");
  if (!window.matchMedia("(max-width: 650px)").matches) return;
  const nav = $("#bottomnav");
  const bottom =
    nav && !nav.hidden ? nav.getBoundingClientRect().top : window.innerHeight;
  const box = getComputedStyle(canvas);
  const after = [".binder-pagination", "#bindertray"]
    .map($)
    .filter(Boolean)
    .reduce(
      (sum, el) =>
        sum +
        el.getBoundingClientRect().height +
        parseFloat(getComputedStyle(el).marginTop || 0),
      0,
    );
  const top = canvas.getBoundingClientRect().top + window.scrollY;
  const height =
    bottom -
    10 -
    top -
    after -
    parseFloat(box.paddingTop) -
    parseFloat(box.paddingBottom);
  const gap = parseFloat(getComputedStyle(sheet).rowGap) || 0;
  const columns = sheet.classList.contains("cols-4") ? 4 : 3;
  const cardWidth = ((height - 2 * gap) / 3) * 0.716;
  if (cardWidth < 58) return;
  const width =
    columns * cardWidth +
    (columns - 1) * gap +
    parseFloat(box.paddingLeft) +
    parseFloat(box.paddingRight);
  main.style.setProperty("--binder-width", `${Math.floor(width)}px`);
}
function watchBinderFit() {
  binderFitObserver?.disconnect();
  binderFitObserver = new ResizeObserver(() => fitBinder());
  if ($("#bindertray")) binderFitObserver.observe($("#bindertray"));
  fitBinder();
}
window.addEventListener("resize", () => {
  if (document.body.classList.contains("binder-view")) fitBinder();
});

// Confirmations du classeur : la petite fenêtre en haut, comme partout.
function binderFeedback(message) {
  toast(message);
}

// Bannière du classeur : logo, nom, cartes rangées, aux couleurs de la couverture.
function binderBannerContent(b) {
  const icon = binderIcons.has(b.icon) ? b.icon : "poke-ball";
  const filled = b.slots.filter((slot) => slot?.recordId).length;
  const capacity = b.pageSize * b.pageCount;
  return `<img class="binder-avatar${animatedBinderIcons.has(icon) ? " animated" : ""}" src="${binderIconSrc(icon)}" width="46" height="46" alt="${binderIcons.get(icon)}"><div><h1>${esc(b.name)}</h1><small>${filled} / ${capacity} cartes</small></div>`;
}

async function returnBinderCard(b, index) {
  if (!b.slots[index]?.recordId) return;
  if (await CollectionSync.change(() => BinderModel.clear(state, b, index))) {
    binderMove = null;
    renderBinder();
    binderFeedback("Carte remise dans l’inventaire");
  }
}

async function moveBinderSlot(binder, from, to) {
  const swapping = !!binder.slots[to];
  if (await CollectionSync.change(() => BinderModel.swap(binder, from, to))) {
    binderMove = null;
    renderBinder();
    binderFeedback(swapping ? "Cartes interverties" : "Carte déplacée");
  }
}
// Modifier le classeur : la même fenêtre que « Nouveau classeur » (aperçu,
// nom, format, logo, bannière, effet), préremplie.
function editBinder() {
  const b = currentBinder();
  modal(
    `<h2>Modifier le classeur</h2><form id="binderform" class="binder-create">${binderCoverPreview()}<input id="bindername" name="name" required maxlength="70" placeholder="Nom du classeur" aria-label="Nom du classeur" autocomplete="off" value="${esc(b.name)}">${binderPageFormat(b.pageSize)}${binderAppearanceEditor(b, false)}<div class="cover-actions"><button class="primary">Enregistrer</button></div></form>`,
  );
  const form = $("#binderform");
  bindAppearanceEditor(form, b);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) return;
    const icon = form.elements.binderIcon.value;
    const size = Number(form.elements.pageSize.value);
    const cover = selectedBinderCover(form);
    // L'option « Illustration en fond » suit l'illustration gardée.
    if (cover?.art && b.cover?.fond === true) cover.fond = true;
    if (
      await CollectionSync.change(() => {
        const current = state.binders.find((item) => item.id === b.id);
        if (!current) throw Error("Classeur introuvable.");
        current.name = name;
        current.icon = icon;
        if (cover) current.cover = cover;
        else delete current.cover;
        BinderModel.resize(current, size);
      })
    ) {
      closeModal();
      renderBinder();
      toast("Classeur enregistré");
    }
  };
}
function slotActions(index) {
  const b = currentBinder(),
    s = b.slots[index],
    c = byCard.get(s.cardId);
  if (!c) return manualSlotActions(index);
  cardDetail(c.id, [c], "Collection", null, {
    html: slotPlaceHtml(b, index, s, true),
    bind: () => bindSlotActions(b, index, s, c),
  });
}
function bindSlotActions(b, index, s, c) {
  $("#slotmove").onclick = () => {
    binderMove = index;
    closeModal();
    renderBinder();
  };
  $("#slotclear").onclick = async () => {
    if (await CollectionSync.change(() => BinderModel.clear(state, b, index))) {
      closeModal();
      renderBinder();
    }
  };
  if (s.reserved && c)
    $("#slotacquire").onclick = () => binderPlaceDialog(c, index, true);
  if (!s.reserved && c) {
    variantOptions($("#slotvariant"), c, s.variant);
    $("#slotvariant").onchange = async (event) => {
      const value = event.target.value;
      if (
        await CollectionSync.change(() => {
          s.variant = value;
          const r = state.cards.find((r) => r.id === s.recordId);
          if (r) r.variant = value;
        })
      ) {
        showBinderPage(b, binderPage);
        toast("Version enregistrée");
      }
    };
  }
}
// Encadré « dans le classeur » d'une case : où est la carte, sa version, et
// deux boutons (déplacer, libérer). Une réservation : « Je l'ai » à la place
// de la version.
function slotPlaceHtml(b, index, s, known) {
  const where = `Page ${Math.floor(index / b.pageSize) + 1} · case ${(index % b.pageSize) + 1}`;
  const button = (id, icon, label, extra = "") =>
    `<button type="button" class="slot-btn${extra}" id="${id}"><span aria-hidden="true">${icon}</span>${label}</button>`;
  return `<div class="slot-place"><p class="slot-where"><b>${esc(b.name)}</b><span>${where}${s.reserved ? " · à trouver" : ""}</span></p>${
    known && !s.reserved
      ? '<label class="slot-version"><span>Version</span><select id="slotvariant"></select></label>'
      : ""
  }<div class="slot-actions">${button("slotmove", "⇄", "Déplacer")}${
    s.reserved && known ? button("slotacquire", "✓", "Je l’ai", " ok") : ""
  }${s.reserved ? button("slotclear", "✕", "Retirer", " danger") : button("slotclear", "↩", "Libérer")}</div></div>`;
}
// Fiche manuelle (hors catalogue) : pas de fiche complète, actions de base.
function manualSlotActions(index) {
  const b = currentBinder(),
    s = b.slots[index];
  modal(
    `<div class="pop"><h2>${esc(s.name || "Carte")}</h2>${slotPlaceHtml(b, index, s, false)}</div>`,
  );
  bindSlotActions(b, index, s, null);
}
function binderPlaceDialog(c, index = binderTarget, acquire = false) {
  const b = currentBinder(),
    reservation = acquire ? b.slots[index] : null;
  const kinds = [
    ["new", "Nouvelle carte"],
    ...state.cards
      .filter((r) => r.cardId === c.id && !r.binder)
      .map((r) => [
        "existing:" + r.id,
        `À ranger · ${r.variant && r.variant !== "non précisée" ? r.variant : "version ?"}${r.qty > 1 ? " ×" + r.qty : ""}`,
      ]),
    ...(acquire ? [] : [["reserve", "Réserver la place"]]),
  ];
  modal(
    `<div class="pop place-pop"><h2>${acquire ? "Je possède cette carte" : "Placer dans « " + esc(b.name) + " »"}</h2>
    <div class="place-card">${art(c)}<p><b>${esc(c.name)}</b><span>${japaneseFlag(c)}${esc(c.setName)} · ${esc(c.localId)}/${c.official || "—"}</span><span>Page ${Math.floor(index / b.pageSize) + 1} · case ${(index % b.pageSize) + 1}</span></p></div>
    <div class="pop-field" role="radiogroup" aria-label="Quelle carte ?">${kinds
      .map(
        ([value, label], i) =>
          `<label class="pop-pill"><input type="radio" name="placementkind" value="${esc(value)}" ${i ? "" : "checked"}><span>${esc(label)}</span></label>`,
      )
      .join("")}</div>
    <label class="pop-select"><span>Version</span><select id="placementvariant"></select></label>
    <div class="pop-actions"><button type="button" class="pop-btn" id="placecancel">Annuler</button><button type="button" class="pop-btn primary" id="placeconfirm">${acquire ? "C’est fait" : "Placer"}</button></div></div>`,
  );
  variantOptions($("#placementvariant"), c, reservation?.variant);
  const placementKind = () =>
    $('input[name="placementkind"]:checked')?.value || "new";
  $("#modalbody")
    .querySelectorAll('input[name="placementkind"]')
    .forEach(
      (input) =>
        (input.onchange = () => {
          const kind = placementKind();
          $("#placementvariant").disabled = kind.startsWith("existing:");
          $(".pop-select").hidden = kind.startsWith("existing:");
        }),
    );
  $("#placecancel").onclick = () => {
    closeModal();
    if (acquire) renderBinder();
  };
  $("#placeconfirm").onclick = async () => {
    const kind = placementKind(),
      variant = $("#placementvariant").value;
    const before = celebrationSnapshot([c]);
    if (
      await CollectionSync.change(() => {
        if (acquire) b.slots[index] = null;
        BinderModel.put(state, b, index, c, variant, kind, crypto.randomUUID());
      })
    ) {
      context = null;
      page = "Classeur";
      binderPage = Math.floor(index / b.pageSize);
      closeModal();
      render();
      if (kind === "new")
        celebrateAdd([c], 1, before, {
          place: "Rangée dans « " + b.name + " »",
        });
      else
        binderFeedback(
          kind === "reserve"
            ? "Emplacement réservé"
            : "Carte placée dans le classeur",
        );
    }
  };
}

function binderMenu() {
  const b = currentBinder();
  const row = (id, icon, label, extra = "") =>
    `<button type="button" class="pop-row${extra}" id="${id}"><span class="pop-ico" aria-hidden="true">${icon}</span><span class="pop-label">${label}</span><i aria-hidden="true">›</i></button>`;
  modal(
    `<div class="pop"><h2>${esc(b.name)}</h2>
    <div class="pop-list"><label class="pop-row pop-switch" for="menubadges"><span class="pop-ico" aria-hidden="true">🏷️</span><span class="pop-label">Étiquettes sur les cartes</span><input type="checkbox" role="switch" id="menubadges" ${binderBadges ? "checked" : ""}><i aria-hidden="true"></i></label>${coverLayers(b.cover).art ? `<label class="pop-row pop-switch" for="menufond"><span class="pop-ico" aria-hidden="true">🏞️</span><span class="pop-label">Illustration en fond</span><input type="checkbox" role="switch" id="menufond" ${coverLayers(b.cover).fond ? "checked" : ""}><i aria-hidden="true"></i></label>` : ""}${row("menusettings", "✎", "Modifier le classeur")}${row("menucatalog", "＋", "Ajouter plusieurs cartes")}${row("addpage", "📄", "Ajouter une page")}</div>
    <div class="pop-list">${b.pageCount > 1 ? row("removepage", "🗑", `Supprimer la page ${binderPage + 1}`, " danger") : ""}${row("removebinder", "🗑", "Supprimer le classeur", " danger")}</div></div>`,
  );

  if ($("#removepage")) $("#removepage").onclick = confirmRemovePage;
  $("#menubadges").onchange = (event) => {
    binderBadges = event.target.checked;
    showBinderPage(b, binderPage);
  };
  if ($("#menufond"))
    $("#menufond").onchange = async (event) => {
      const on = event.target.checked;
      const saved = await CollectionSync.change(() => {
        const current = state.binders.find((item) => item.id === b.id);
        if (!current?.cover) throw Error("Classeur introuvable.");
        if (on) current.cover.fond = true;
        else delete current.cover.fond;
      });
      if (!saved) event.target.checked = !on;
      const { art, fond } = coverLayers(currentBinder()?.cover);
      const canvas = $(".binder-canvas");
      if (canvas && fond) canvas.dataset.pageArt = art;
      else if (canvas) delete canvas.dataset.pageArt;
    };
  $("#removebinder").onclick = confirmRemoveBinder;
  $("#menucatalog").onclick = chooseBinderCards;
  $("#menusettings").onclick = editBinder;
  $("#addpage").onclick = async () => {
    if (await CollectionSync.change(() => b.pageCount++)) {
      binderPage = b.pageCount - 1;
      closeModal();
      renderBinder();
    }
  };
}
function confirmRemovePage() {
  const b = currentBinder(),
    page = binderPage,
    content = BinderModel.pageContent(b, page);
  const lost = [
    content.cards &&
      `${content.cards} carte${content.cards > 1 ? "s" : ""} ${content.cards > 1 ? "retournent" : "retourne"} dans « Cartes à ranger ».`,
    content.reserved &&
      `${content.reserved} réservation${content.reserved > 1 ? "s" : ""} ${content.reserved > 1 ? "seront effacées" : "sera effacée"}.`,
  ].filter(Boolean);
  modal(
    `<div class="pop"><h2>Supprimer la page ${page + 1} ?</h2>${lost.length ? `<p class="pop-text">${lost.join("<br>")}</p>` : ""}<div class="pop-actions"><button class="pop-btn" id="removecancel">Annuler</button><button class="pop-btn danger" id="removeconfirm">Supprimer</button></div></div>`,
  );
  $("#removecancel").onclick = closeModal;
  $("#removeconfirm").onclick = async () => {
    const id = b.id;
    let result;
    if (
      await CollectionSync.change(() => {
        result = BinderModel.removePage(
          state,
          state.binders.find((entry) => entry.id === id),
          page,
        );
      })
    ) {
      binderMove = null;
      binderPage = Math.max(0, Math.min(page, currentBinder().pageCount - 1));
      closeModal();
      renderBinder();
      toast(
        `Page ${page + 1} supprimée` +
          (result.copies
            ? ` · ${result.copies} carte(s) remise(s) dans « Cartes à ranger »`
            : ""),
      );
    }
  };
}
function confirmRemoveBinder() {
  const b = currentBinder(),
    copies = state.cards
      .filter((record) => record.binder === b.id)
      .reduce((n, record) => n + Number(record.qty || 1), 0),
    reserved = b.slots.filter((slot) => slot?.reserved).length;
  const lost = [
    copies &&
      `${copies} carte${copies > 1 ? "s" : ""} ${copies > 1 ? "retournent" : "retourne"} dans « Cartes à ranger ».`,
    reserved &&
      `${reserved} réservation${reserved > 1 ? "s" : ""} ${reserved > 1 ? "seront effacées" : "sera effacée"}.`,
  ].filter(Boolean);
  modal(
    `<div class="pop"><h2>Supprimer « ${esc(b.name)} » ?</h2>${lost.length ? `<p class="pop-text">${lost.join("<br>")}</p>` : ""}<div class="pop-actions"><button class="pop-btn" id="removecancel">Annuler</button><button class="pop-btn danger" id="removeconfirm">Supprimer</button></div></div>`,
  );
  $("#removecancel").onclick = closeModal;
  $("#removeconfirm").onclick = async () => {
    const id = b.id,
      name = b.name;
    let result;
    if (
      await CollectionSync.change(() => {
        result = BinderModel.removeBinder(state, id);
      })
    ) {
      binderId = null;
      binderMove = null;
      closeModal();
      go("Classeurs");
      toast(
        `« ${name} » supprimé · ${result.copies} carte(s) remise(s) dans « Cartes à ranger »`,
      );
    }
  };
}
