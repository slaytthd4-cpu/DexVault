let binderBadges = true;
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
function renderBinder() {
  document.body.classList.add("binder-view");
  const b = currentBinder();
  if (!b) return go("Classeurs");
  binderPage = Math.min(binderPage, b.pageCount - 1);
  $("#title").textContent = b.name;
  $("#main").innerHTML =
    `<div class="binder-topbar"><button id="bindersback" class="binder-pill" aria-label="Retour aux classeurs"><span aria-hidden="true">‹</span><span class="pill-text"> Classeurs</span></button><div class="binder-banner collectionitem" data-color="${esc(b.cover?.color || "classic")}" data-pattern="${esc(b.cover?.pattern || "plain")}">${binderBannerContent(b)}<button type="button" id="bindercover" class="binder-cover-button" aria-label="Modifier le classeur"><span aria-hidden="true">🎨</span><span class="pill-text">Couverture</span></button></div><button id="bindermenu" class="binder-pill" aria-label="Options du classeur" aria-haspopup="dialog"><span aria-hidden="true">···</span><span class="pill-text"> Options</span></button></div>${binderMove !== null ? `<p class="selectionnotice reorder-notice" role="status">Carte ${binderMove + 1} sélectionnée : touche une autre carte pour les intervertir, ou une case vide pour la déplacer. Tu peux changer de page.<button id="cancelmove">Annuler la sélection</button></p>` : ""}<div class="binder-canvas" data-color="${esc(b.cover?.color || "classic")}"><div class="binder-sheet cols-${b.pageSize === 12 ? 4 : 3}">${'<button type="button" class="binder-slot"></button>'.repeat(b.pageSize)}</div></div><div class="binder-pagination" data-color="${esc(b.cover?.color || "classic")}"><button id="prevpage" ${binderPage === 0 ? "disabled" : ""} aria-label="Page précédente">←</button><select id="binderpage" aria-label="Page du classeur">${Array.from({ length: b.pageCount }, (_, i) => `<option value="${i}" ${i === binderPage ? "selected" : ""}>Page ${i + 1} sur ${b.pageCount}</option>`).join("")}</select><button id="nextpage" ${binderPage === b.pageCount - 1 ? "disabled" : ""} aria-label="Page suivante">→</button></div><section id="bindertray" aria-label="Cartes à ranger"></section>`;
  $(".binder-sheet").addEventListener(
    "load",
    (event) => {
      const img = event.target;
      if (img instanceof HTMLImageElement && img.naturalHeight)
        img.parentElement.style.setProperty(
          "--scan-ratio",
          img.naturalWidth / img.naturalHeight,
        );
    },
    true,
  );
  showBinderPage(b, binderPage);
  renderInventoryTray(b);
  $("#bindersback").onclick = () => go("Classeurs");
  $("#prevpage").onclick = () => showBinderPage(b, binderPage - 1);
  $("#nextpage").onclick = () => showBinderPage(b, binderPage + 1);
  $("#binderpage").onchange = (e) => showBinderPage(b, Number(e.target.value));
  $("#bindermenu").onclick = binderMenu;
  $("#bindercover").onclick = editBinder;
  watchBinderFit();
  if ($("#cancelmove"))
    $("#cancelmove").onclick = () => {
      binderMove = null;
      renderBinder();
    };
  document.querySelectorAll("[data-slot]").forEach(
    (el) =>
      (el.onclick = async () => {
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
  binderPage = Math.max(0, Math.min(b.pageCount - 1, requestedPage));
  const offset = binderPage * b.pageSize;
  const wanted = new Set(
    b.slots
      .slice(offset, offset + b.pageSize)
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
  $(".binder-sheet")
    .querySelectorAll(".binder-slot")
    .forEach((el, j) => {
      const i = binderPage * b.pageSize + j,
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
        ? `${c ? art(c) : '<div class="cardart"><span>◈</span></div>'}${binderBadges ? `<span class="pocket-badges"><span>FR</span><span>${s.reserved ? "À trouver" : esc(s.variant === "non précisée" ? "NV" : s.variant || "NV")}</span>${c ? `<span>${esc(imageMap[c.setId] || c.setId.toUpperCase())}</span>` : ""}${r?.qty > 1 ? `<span>×${r.qty}</span>` : ""}</span>` : ""}`
        : '<div class="slot-empty" aria-hidden="true"></div>';
    });
  $("#binderpage").value = String(binderPage);
  $("#prevpage").disabled = binderPage === 0;
  $("#nextpage").disabled = binderPage === b.pageCount - 1;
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
  const where = `Page ${Math.floor(index / b.pageSize) + 1}, case ${(index % b.pageSize) + 1}`;
  cardDetail(c.id, [c], "Collection", null, {
    html: `<h3 class="detail-place-title">Dans « ${esc(b.name)} »</h3><p class="detail-place-where">${where}${s.reserved ? " · Réservée (pas encore possédée)" : ""}</p>
      <div class="menu-list"><button type="button" class="menu-row" id="slotmove"><span class="menu-ico" aria-hidden="true">⇄</span><span class="menu-text">Déplacer / échanger<small>Touche ensuite une autre case</small></span><i aria-hidden="true">›</i></button>${
        s.reserved
          ? `<button type="button" class="menu-row" id="slotacquire"><span class="menu-ico" aria-hidden="true">✓</span><span class="menu-text">Je possède cette carte</span><i aria-hidden="true">›</i></button>`
          : '<div class="menu-row static detail-place-variant"><span class="menu-ico" aria-hidden="true">✦</span><span class="menu-text"><label for="slotvariant">Version de mon exemplaire</label><span class="variant-line"><select id="slotvariant"></select><button class="secondary" id="savevariant" type="button">Enregistrer</button></span></span></div>'
      }${s.reserved ? `<button type="button" class="menu-row danger" id="slotclear"><span class="menu-ico" aria-hidden="true">✕</span><span class="menu-text">Retirer la réservation</span><i aria-hidden="true">›</i></button>` : `<button type="button" class="menu-row" id="slotclear"><span class="menu-ico" aria-hidden="true">↩</span><span class="menu-text">Libérer l’emplacement<small>La carte retourne dans « Cartes à ranger »</small></span><i aria-hidden="true">›</i></button>`}</div>`,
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
    $("#savevariant").onclick = async () => {
      const value = $("#slotvariant").value;
      if (
        await CollectionSync.change(() => {
          s.variant = value;
          const r = state.cards.find((r) => r.id === s.recordId);
          if (r) r.variant = value;
        })
      ) {
        closeModal();
        renderBinder();
        binderFeedback("Version enregistrée");
      }
    };
  }
}
// Fiche manuelle (hors catalogue) : pas de fiche complète, actions de base.
function manualSlotActions(index) {
  const b = currentBinder(),
    s = b.slots[index];
  modal(
    `<h2>${esc(s.name || "Carte")}</h2><p class="note">Page ${Math.floor(index / b.pageSize) + 1}, case ${(index % b.pageSize) + 1}</p><div class="menu-list"><button type="button" class="menu-row" id="slotmove"><span class="menu-ico" aria-hidden="true">⇄</span><span class="menu-text">Déplacer / échanger<small>Touche ensuite une autre case</small></span><i aria-hidden="true">›</i></button><button type="button" class="menu-row" id="slotclear"><span class="menu-ico" aria-hidden="true">↩</span><span class="menu-text">Libérer l’emplacement</span><i aria-hidden="true">›</i></button></div>`,
  );

  bindSlotActions(b, index, s, null);
}
function binderPlaceDialog(c, index = binderTarget, acquire = false) {
  const b = currentBinder(),
    reservation = acquire ? b.slots[index] : null;
  modal(
    `${art(c, true)}<span class="tag">${esc(c.setName)} · ${esc(c.localId)}/${c.official || "—"}</span><h2>${esc(c.name)}</h2><p class="note">${esc(b.name)} · Emplacement ${index + 1}</p><label for="placementkind">Ajouter comme</label><select id="placementkind"><option value="new">Nouvel exemplaire possédé (+1)</option>${state.cards
      .filter((r) => r.cardId === c.id && !r.binder)
      .map(
        (r) =>
          `<option value="existing:${esc(r.id)}">Déplacer un exemplaire existant · ${esc(r.variant || "Non précisée")} · ${r.qty} disponible(s)</option>`,
      )
      .join(
        "",
      )}${!acquire ? '<option value="reserve">Carte manquante · réserver la place</option>' : ""}</select><label for="placementvariant">Version de la carte</label><select id="placementvariant"></select><p class="note">Choisis la version indiquée sur ta carte ; toutes les finitions ne sont pas disponibles pour chaque carte. La version d’un exemplaire existant est conservée. Une place réservée n’augmente pas ta collection.</p><button class="primary" id="placeconfirm">${acquire ? "Marquer comme possédée" : "Placer dans le classeur"}</button><button class="secondary" id="placecancel">Annuler</button>`,
  );
  variantOptions($("#placementvariant"), c, reservation?.variant);
  $("#placementkind").onchange = (e) => {
    $("#placementvariant").disabled = e.target.value.startsWith("existing:");
  };
  $("#placecancel").onclick = () => {
    closeModal();
    if (acquire) renderBinder();
  };
  $("#placeconfirm").onclick = async () => {
    const kind = $("#placementkind").value,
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
  modal(
    `<div class="binder-menu-head"><h2>${esc(b.name)}</h2><button type="button" class="help-pill" id="menuhelp" aria-label="Aide du classeur">?</button></div>
    <h3 class="menu-section">Affichage</h3>
    <div class="menu-list"><label class="menu-row switch-row" for="menubadges"><span class="menu-ico" aria-hidden="true">🏷️</span><span class="menu-text">Afficher les étiquettes<small>FR, version et extension sur les cartes</small></span><input type="checkbox" role="switch" id="menubadges" ${binderBadges ? "checked" : ""}><i aria-hidden="true"></i></label></div>
    <h3 class="menu-section">Classeur</h3>
    <div class="menu-list"><button type="button" class="menu-row" id="menusettings"><span class="menu-ico" aria-hidden="true">✎</span><span class="menu-text">Modifier le classeur<small>Nom, format, logo, bannière et effet</small></span><i aria-hidden="true">›</i></button><button type="button" class="menu-row" id="menucatalog"><span class="menu-ico" aria-hidden="true">＋</span><span class="menu-text">Ajouter plusieurs cartes<small>Depuis le catalogue</small></span><i aria-hidden="true">›</i></button><button type="button" class="menu-row" id="addpage"><span class="menu-ico" aria-hidden="true">📄</span><span class="menu-text">Ajouter une page</span><i aria-hidden="true">›</i></button></div>
    <h3 class="menu-section">Suppression</h3>
    <div class="menu-list danger">${b.pageCount > 1 ? `<button type="button" class="menu-row danger" id="removepage"><span class="menu-ico" aria-hidden="true">🗑</span><span class="menu-text">Supprimer la page ${binderPage + 1}<small>Ses cartes retournent à ranger</small></span><i aria-hidden="true">›</i></button>` : ""}<button type="button" class="menu-row danger" id="removebinder"><span class="menu-ico" aria-hidden="true">🗑</span><span class="menu-text">Supprimer le classeur<small>Une confirmation sera demandée</small></span><i aria-hidden="true">›</i></button></div>`,
  );

  if ($("#removepage")) $("#removepage").onclick = confirmRemovePage;
  $("#menubadges").onchange = (event) => {
    binderBadges = event.target.checked;
    showBinderPage(b, binderPage);
  };
  $("#menuhelp").onclick = showBinderHelp;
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
    content = BinderModel.pageContent(b, page),
    after =
      page + 1 < b.pageCount
        ? "Les pages suivantes avanceront d’une page, dans le même ordre."
        : "C’est la dernière page du classeur.";
  modal(
    `<h2>Supprimer la page ${page + 1} ?</h2>${
      content.cards || content.reserved
        ? `<ul class="remove-summary">${content.cards ? `<li><b>${content.cards}</b> carte(s) : conservées dans ta collection, elles retournent dans « Cartes à ranger ».</li>` : ""}${content.reserved ? `<li><b>${content.reserved}</b> réservation(s) : supprimées (ce ne sont pas des cartes possédées).</li>` : ""}</ul>`
        : '<p class="note">Cette page est vide.</p>'
    }<p class="note">${after} Le classeur passera à ${b.pageCount - 1} page(s).</p><button class="primary" id="removecancel">Annuler</button><button class="secondary danger" id="removeconfirm">Supprimer la page ${page + 1}</button>`,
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
  modal(
    `<h2>Supprimer « ${esc(b.name)} » ?</h2><ul class="remove-summary"><li><b>${copies}</b> carte(s) rangée(s) : conservées dans ta collection, elles retournent dans « Cartes à ranger ».</li><li><b>${reserved}</b> réservation(s) : supprimées (ce ne sont pas des cartes possédées).</li><li><b>${b.pageCount}</b> page(s) : supprimées avec le classeur.</li></ul><p class="note">Cette suppression ne peut pas être annulée ensuite.</p><button class="primary" id="removecancel">Annuler</button><button class="secondary danger" id="removeconfirm">Supprimer le classeur</button>`,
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
