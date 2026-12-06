function unfiledRecords() {
  return state.cards.filter((record) => !record.binder && record.qty > 0);
}

// Exemplaires à ranger identiques (même carte, même version, mêmes détails)
// regroupés sous une seule vignette : une carte sortie d'un classeur revient
// en exemplaire séparé, mais doit s'afficher avec les autres.
function unfiledGroups() {
  const groups = new Map();
  for (const record of unfiledRecords()) {
    const key = [
      record.cardId || "record:" + record.id,
      (record.variant || "non précisée").trim().toLocaleLowerCase("fr"),
      JSON.stringify(record.details || {}),
    ].join("|");
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { records: [], qty: 0 }));
    group.records.push(record);
    group.qty += Number(record.qty || 1);
  }
  // L'exemplaire utilisé quand on range : celui qui en a le plus.
  return [...groups.values()].map((group) => ({
    ...group,
    record: group.records.reduce((a, b) => (b.qty > a.qty ? b : a)),
  }));
}

function showBinderHelp(event) {
  event.currentTarget.focus({ preventScroll: true });
  modal(`<h2 id="binder-help-title">Utiliser mon classeur</h2>
    <dl class="binder-help">
      <dt>Ranger une carte</dt><dd>Glisse une carte depuis « Cartes à ranger », en bas de l’écran, sur une case libre.</dd>
      <dt>Déplacer ou échanger</dt><dd>Glisse une carte sur une autre case. Si elle est occupée, les deux cartes échangent leur place. Pour changer de page en chemin, maintiens la carte sur une flèche.</dd>
      <dt>Remettre dans l’inventaire</dt><dd>Glisse une carte du classeur vers « Cartes à ranger », en bas de l’écran. Elle reste dans ta collection.</dd>
      <dt>Ajouter à ta collection</dt><dd>« Ajouter à ma collection » ouvre le catalogue. Les exemplaires ajoutés apparaissent dans l’inventaire, prêts à être rangés.</dd>
      <dt>Gérer le classeur</dt><dd>Utilise les flèches pour tourner les pages. Le bouton « Options » permet d’ajouter une page, de changer le format, de personnaliser la couverture, ou de supprimer une page ou le classeur (leurs cartes retournent dans « Cartes à ranger »).</dd>
    </dl>`);
  $("#modal").setAttribute("aria-labelledby", "binder-help-title");
}

function renderInventoryTray(binder) {
  const tray = $("#bindertray");
  const records = unfiledRecords();
  const groups = unfiledGroups();
  const copies = records.reduce((n, r) => n + Number(r.qty || 1), 0);
  tray.innerHTML = `<div class="tray-head"><h2 class="tray-label">Cartes à ranger${copies ? `<span class="tray-count">${copies}</span>` : ""}</h2>
    <button type="button" class="tray-add" aria-label="Ajouter des cartes à ma collection"><span aria-hidden="true">＋</span>Ajouter</button></div>
    <div class="tray-rail">${records.length ? "" : '<span class="tray-empty"><span aria-hidden="true">✓</span> Tout est rangé</span>'}</div>
    ${records.length ? '<p class="tray-hint">Glisse une carte sur une case pour la ranger.</p>' : ""}`;

  const rail = tray.querySelector(".tray-rail");
  let rendered = 0;
  function appendBatch() {
    const batch = groups.slice(rendered, rendered + 32);
    rendered += batch.length;
    rail.insertAdjacentHTML(
      "beforeend",
      batch
        .map(({ record, qty }) => {
          const card = byCard.get(record.cardId);
          const name = record.name || card?.name || "Carte";
          // Ce qui distingue cet exemplaire des autres de la même carte.
          const tags = [
            record.variant && record.variant !== "non précisée"
              ? record.variant
              : "",
            record.details?.condition || "",
          ].filter(Boolean);
          return `<button type="button" class="tray-card" data-record="${esc(record.id)}" aria-label="${esc([name, ...tags].join(" · "))}, ${qty} disponible(s)">
      ${card ? art(card) : '<span class="tray-placeholder" aria-hidden="true">▱</span>'}<b>×${qty}</b>${tags.length ? `<span class="tray-tag">${esc(tags.join(" · "))}</span>` : ""}<span class="tray-name">${esc(name)}</span></button>`;
        })
        .join(""),
    );
  }
  function loadNearEnd() {
    if (
      rendered < groups.length &&
      (rail.scrollWidth - rail.scrollLeft - rail.clientWidth < 400 ||
        rail.scrollHeight - rail.scrollTop - rail.clientHeight < 400)
    )
      appendBatch();
  }
  appendBatch();
  rail.addEventListener("scroll", loadNearEnd, { passive: true });
  rail.addEventListener("focusin", loadNearEnd);
  tray.querySelector(".tray-add").onclick = () =>
    openCatalog(
      "",
      { key: "inventory", id: binder.id, name: "Inventaire", multiple: true },
      "Cartes",
    );
  rail.onclick = (event) => {
    const button = event.target.closest("[data-record]");
    const record =
      button && records.find((r) => r.id === button.dataset.record);
    if (record) openUnfiledCard(record);
  };
  const sheet = $(".binder-sheet");
  bindPocketDrag(rail, "[data-record]", binder);
  bindPocketDrag(sheet, "[data-slot].filled", binder);
}

function bindPocketDrag(surface, selector, binder) {
  let drag = null;
  let suppressClick = false;
  function dropTarget(hit) {
    if (
      drag.source !== null &&
      binder.slots[drag.source]?.recordId &&
      hit?.closest("#bindertray")
    )
      return $("#bindertray");
    const pocket = hit?.closest(".binder-sheet [data-slot]");
    if (!pocket) return null;
    const index = Number(pocket.dataset.slot);
    if (index === drag.source || (drag.source === null && binder.slots[index]))
      return null;
    return pocket;
  }
  function highlight(target) {
    if (drag.highlight === target) return;
    drag.highlight?.classList.remove("drop-target");
    target?.classList.add("drop-target");
    drag.highlight = target;
  }
  function pageHover(arrow) {
    if (drag.arrow === arrow) return;
    clearTimeout(drag.timer);
    drag.arrow?.classList.remove("turn-target");
    drag.arrow = arrow;
    if (!arrow) return;
    arrow.classList.add("turn-target");
    drag.timer = setTimeout(() => {
      if (!surface.isConnected || currentBinder() !== binder || arrow.disabled)
        return;
      showBinderPage(binder, binderPage + (arrow.id === "nextpage" ? 1 : -1));
      arrow.classList.remove("turn-target");
    }, 650);
  }
  function finish(event, drop) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const pocket =
      drop &&
      drag.ghost &&
      dropTarget(document.elementFromPoint(event.clientX, event.clientY));
    pageHover(null);
    highlight(null);
    const { button, ghost, source } = drag;
    drag = null;
    if (button.hasPointerCapture(event.pointerId))
      button.releasePointerCapture(event.pointerId);
    if (!ghost) return;
    suppressClick = true;
    ghost.remove();
    $("#bindertray")?.classList.remove("accepts-return");
    button.classList.remove("is-dragging");
    if (!pocket || currentBinder() !== binder) return;
    if (pocket.id === "bindertray") {
      returnBinderCard(binder, source);
      return;
    }
    const index = Number(pocket.dataset.slot);
    if (source !== null) {
      moveBinderSlot(binder, source, index);
    } else {
      const record = state.cards.find(
        (r) => r.id === button.dataset.record && !r.binder,
      );
      if (record) placeInventoryRecord(binder, record, index);
    }
  }
  surface.onpointerdown = (event) => {
    suppressClick = false;
    const button = event.target.closest(selector);
    if (!button || !event.isPrimary || event.button !== 0 || drag) return;
    button.setPointerCapture(event.pointerId);
    drag = {
      pointer: event.pointerId,
      source: button.hasAttribute("data-slot")
        ? Number(button.dataset.slot)
        : null,
      arrow: null,
      timer: null,
      button,
      x: event.clientX,
      y: event.clientY,
      ghost: null,
    };
  };
  surface.onpointermove = (event) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!drag.ghost) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8)
        return;
      const dx = Math.abs(event.clientX - drag.x);
      const dy = Math.abs(event.clientY - drag.y);
      // Les glissements dans le sens du défilement de l'inventaire le font
      // défiler (vertical dans le tiroir, horizontal sinon).
      const vertical = surface.scrollHeight > surface.clientHeight + 2;
      if (
        drag.source === null &&
        event.pointerType === "touch" &&
        (vertical ? dy > dx : dx > dy)
      )
        return;
      drag.ghost = drag.button.cloneNode(true);
      drag.ghost.classList.add("tray-ghost");
      drag.ghost.setAttribute("aria-hidden", "true");
      if (event.pointerType === "touch")
        drag.ghost.style.setProperty("--ghost-lift", "calc(-100% - 12px)");
      if (drag.source !== null && binder.slots[drag.source]?.recordId)
        $("#bindertray").classList.add("accepts-return");
      drag.ghost.tabIndex = -1;
      document.body.append(drag.ghost);
      drag.button.classList.add("is-dragging");
    }
    drag.ghost.style.transform = `translate3d(${event.clientX}px,${event.clientY}px,0) translate(-50%,var(--ghost-lift, -85%)) rotate(-5deg)`;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    pageHover(hit?.closest("#prevpage:enabled, #nextpage:enabled") || null);
    const pocket = dropTarget(hit);
    highlight(pocket);
    if (event.clientY < 60) window.scrollBy(0, -24);
  };
  surface.onpointerup = (event) => finish(event, true);
  surface.onpointercancel = surface.onlostpointercapture = (event) =>
    finish(event, false);
  surface.ondragstart = (event) => event.preventDefault();
  surface.addEventListener(
    "click",
    (event) => {
      if (suppressClick && event.detail) {
        suppressClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}

// Fiche d'une carte à ranger, avec un rappel de la façon de la ranger.
function openUnfiledCard(record) {
  const card = byCard.get(record.cardId);
  if (!card) return toast("Cette fiche manuelle n’a pas de fiche détaillée.");
  cardDetail(card.id, [card], "Collection", null, {
    compact: true,
    html: `<p class="detail-place-hint"><b>À ranger</b> · glisse-la dans un classeur</p>`,
  });
}

async function placeInventoryRecord(binder, record, slot) {
  const placed = await CollectionSync.change(() => {
    BinderModel.put(
      state,
      binder,
      slot,
      { id: record.cardId, name: record.name },
      record.variant,
      "existing:" + record.id,
      crypto.randomUUID(),
    );
    binder.pageCount = Math.max(
      binder.pageCount,
      Math.floor(slot / binder.pageSize) + 1,
    );
  });
  if (placed) {
    if (page === "Classeur") binderPage = Math.floor(slot / binder.pageSize);
    closeModal();
    render();
    binderFeedback("Carte rangée dans " + binder.name);
  }
}
