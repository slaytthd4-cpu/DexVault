function owned(id) {
  return state.cards
    .filter((c) => c.cardId === id)
    .reduce((n, c) => n + Number(c.qty || 1), 0);
}
function countsBySet() {
  const counts = new Map(),
    seen = new Set();
  for (const { cardId } of state.cards) {
    if (seen.has(cardId)) continue;
    const card = byCard.get(cardId);
    if (!card) continue;
    seen.add(cardId);
    const series = catalogSetId(card.setId);
    counts.set(series, (counts.get(series) || 0) + 1);
  }
  return counts;
}
function collectionCountLabel(id) {
  const quantity = owned(id);
  return quantity
    ? `Mes exemplaires · ${quantity}`
    : "Pas encore dans ta collection";
}
function addInventoryCopy(c, variant, quantity = 1, details) {
  const record =
    !details &&
    state.cards.find(
      (x) =>
        x.cardId === c.id &&
        x.variant === variant &&
        !x.binder &&
        !x.details &&
        x.qty + quantity <= 100000,
    );
  if (record) record.qty += quantity;
  else
    state.cards.push({
      id: crypto.randomUUID(),
      cardId: c.id,
      name: c.name,
      set: c.setId,
      variant,
      binder: "",
      qty: quantity,
      ...(details ? { details } : {}),
    });
}
async function addOwned(
  c,
  variant = "non précisée",
  binder = "",
  quantity = 1,
  details,
) {
  const target = binder && state.binders.find((entry) => entry.id === binder);
  if (binder && !target) {
    toast("Ce classeur n’est plus disponible.");
    return false;
  }
  if (
    target &&
    quantity >
      Math.min(
        40000 - state.cards.length,
        target.pageSize * 5000 - target.slots.filter(Boolean).length,
      )
  ) {
    toast(
      "Il reste trop peu de places pour ajouter cette quantité au classeur.",
    );
    return false;
  }
  const before = celebrationSnapshot([c]);
  const ok = await CollectionSync.change(() => {
    if (target) {
      const plan = BinderModel.bulkPlan(target, quantity);
      for (const position of plan.positions) {
        const record = BinderModel.put(
          state,
          target,
          position,
          c,
          variant,
          "new",
          crypto.randomUUID(),
        );
        if (details) record.details = details;
      }
      target.pageCount = plan.pages;
      return;
    }
    addInventoryCopy(c, variant, quantity, details);
  });
  if (!ok) return false;
  if (["Extension", "Catalogue", "Mes cartes"].includes(page) && $("#cardgrid"))
    drawCards();
  if (!["Extension", "Catalogue", "Mes cartes"].includes(page)) render();
  celebrateAdd([c], quantity, before);
  return ok;
}
// Retire un exemplaire d'une ligne de la collection ; la dernière libère sa
// case de classeur. Utilisé par la fiche et par la page des doubles.
function removeOneCopy(recordId) {
  return CollectionSync.change(() => {
    const x = state.cards.find((x) => x.id === recordId);
    if (!x) throw Error("Cet exemplaire n’est plus disponible.");
    if (--x.qty > 0) return;
    const binder = state.binders.find((entry) => entry.id === x.binder);
    if (binder) {
      const index = binder.slots.findIndex((slot) => slot?.recordId === x.id);
      if (index >= 0) binder.slots[index] = null;
    }
    state.cards = state.cards.filter((y) => y !== x);
  });
}
// Détails d'un exemplaire, toujours visibles et alignés dans la fiche.
function copyFacts(details) {
  if (!details) return "";
  const money = (cents) =>
    Number.isInteger(cents) ? euros.format(cents / 100) : "";
  const rows = [
    ["Acheté", money(details.purchasePriceCents)],
    ["Valeur estimée", money(details.estimatedValueCents)],
    [
      "Date d’achat",
      typeof details.purchaseDate === "string"
        ? details.purchaseDate.split("-").reverse().join("/")
        : "",
    ],
    ["Provenance", details.source],
    ["État", details.condition],
    ["Gradation", details.grade],
    ["Notes", details.notes],
  ].filter(([, value]) => value);
  return rows.length
    ? `<dl class="copy-facts">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>`
    : "";
}
function drawCopies(c) {
  const copies = state.cards.filter((x) => x.cardId === c.id);
  $("#copies").innerHTML = copies.length
    ? copies
        .map((x) => {
          const binder =
            state.binders.find((b) => b.id === x.binder)?.name ||
            "Cartes à ranger";
          const facts = copyFacts(x.details);
          return `<article class="copy-card"><div class="copy-head"><span class="copy-variant">${esc(x.variant && x.variant !== "non précisée" ? x.variant : "Version non précisée")}</span><span class="copy-qty">×${x.qty}</span><button class="copy-remove" type="button" data-minus="${esc(x.id)}" aria-label="Retirer un exemplaire">−</button></div><p class="copy-binder">${esc(binder)}</p>${facts}</article>`;
        })
        .join("")
    : "";
  document
    .querySelectorAll("[data-minus]")
    .forEach(
      (b) => (b.onclick = () => removeCopyFromDetail(c, b.dataset.minus)),
    );
}
// Retire un exemplaire depuis la fiche (bouton − d'un exemplaire ou
// « Retirer » sous le nombre possédé), puis rafraîchit la fiche et la page.
async function removeCopyFromDetail(c, recordId) {
  const ok = await removeOneCopy(recordId);
  if (!ok) return false;
  if ($("#owncount") && activeCard === c.id) {
    $("#owncount").textContent = collectionCountLabel(c.id);
    drawOwnedMini(c.id);
    drawCopies(c);
  }
  // Comme pour l'ajout : grille redessinée sur place, autres pages
  // (classeur ouvert, accueil…) rafraîchies tout de suite.
  if (["Extension", "Catalogue", "Mes cartes"].includes(page) && $("#cardgrid"))
    drawCards();
  else render();
  return true;
}
// Page Statistiques : la valeur et sa courbe d'abord, puis les chiffres clés,
// les cartes les plus chères et une seule liste « Mes extensions »
// (progression et valeur ensemble).
function stats() {
  const counts = countsBySet();
  const known = new Set(
    state.cards.filter((c) => c.cardId).map((c) => c.cardId),
  );
  const total = state.cards.reduce((n, c) => n + Number(c.qty || 1), 0);
  $("#main").innerHTML =
    `<section class="collection-value" id="collection-value" aria-live="polite"></section>
    <section class="value-history" id="value-history"></section>
    <div class="statgrid stats-key">${[
      [total, total > 1 ? "Exemplaires" : "Exemplaire"],
      [known.size, "Cartes différentes"],
      [counts.size, counts.size > 1 ? "Extensions" : "Extension"],
      [
        state.binders.length,
        state.binders.length > 1 ? "Classeurs" : "Classeur",
      ],
    ]
      .map(([n, t]) => `<div class="stat"><b>${n}</b><small>${t}</small></div>`)
      .join("")}</div>
    <button type="button" class="doubles-link" id="doubles-link" hidden></button>
    <section id="value-top"></section>
    <section id="stats-sets"></section>
    <div id="stats-notes"></div>`;
  drawStatsSets($("#stats-sets"), null);
  renderCollectionValue($("#collection-value"), {
    top: $("#value-top"),
    sets: $("#stats-sets"),
    notes: $("#stats-notes"),
  });
  renderValueHistory($("#value-history"));
  showDoublesLink($("#doubles-link"));
}

// « Mes extensions » : progression (cartes possédées / disponibles) et valeur,
// les plus précieuses d'abord ; 6 visibles, les autres sur demande.
const STATS_SETS_SHOWN = 6;
function drawStatsSets(host, valueBySet) {
  if (!host) return;
  const counts = countsBySet();
  const rows = catalog.sets
    .filter((s) => counts.get(s.id))
    .map((set) => ({
      set,
      have: counts.get(set.id),
      value: valueBySet?.get(set.id) || 0,
    }))
    .sort(
      (a, b) =>
        b.value - a.value ||
        b.have / (b.set.available || 1) - a.have / (a.set.available || 1),
    );
  if (!rows.length) {
    host.innerHTML =
      '<h3>Mes extensions</h3><div class="empty">Ajoute tes premières cartes depuis le catalogue.</div>';
    return;
  }
  const open = host.dataset.open === "1";
  host.innerHTML = `<h3>Mes extensions <small>${rows.length}</small></h3>
    <div class="stats-sets">${rows
      .map(({ set, have, value }, i) => {
        const pct = set.available
          ? Math.min(100, (have / set.available) * 100)
          : 0;
        return `<button type="button" class="stats-set${have >= set.available ? " complete" : ""}" data-set="${esc(set.id)}" ${i >= STATS_SETS_SHOWN && !open ? "hidden" : ""}>
          ${setLogo(set)}
          <span class="stats-set-name"><b>${esc(set.name)}</b><small>${have} / ${set.available} · ${Math.floor(pct)} %</small></span>
          <span class="stats-set-value">${valueBySet ? (value ? euros.format(value) : "—") : ""}</span>
          <span class="bar"><i style="width:${pct}%"></i></span>
        </button>`;
      })
      .join("")}</div>
    ${rows.length > STATS_SETS_SHOWN ? `<button type="button" class="stats-more" data-more-sets>${open ? "Voir moins" : `Voir les ${rows.length} extensions`}</button>` : ""}`;
  host
    .querySelectorAll("[data-set]")
    .forEach((b) => (b.onclick = () => openSet(b.dataset.set)));
  const more = host.querySelector("[data-more-sets]");
  if (more)
    more.onclick = () => {
      host.dataset.open = open ? "" : "1";
      drawStatsSets(host, valueBySet);
    };
}

// Raccourci vers « Mes doubles » (Statistiques et accueil), s'il y en a.
function showDoublesLink(button) {
  const { extra } = doublesSummary();
  if (!button || !extra) return;
  button.hidden = false;
  button.innerHTML = `<span class="doubles-link-icon" aria-hidden="true">⇄</span><span><b>Mes doubles</b><small>${extra} carte${extra > 1 ? "s" : ""} en trop à vendre ou échanger</small></span><i aria-hidden="true">›</i>`;
  button.onclick = () => go("Doubles");
}
