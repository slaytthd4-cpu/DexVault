/**
 * Animation d'ajout : la carte apparaît avec un reflet, le compteur de son
 * extension monte et la barre se remplit. « Nouvelle carte ! » la première
 * fois, « +1 exemplaire » ensuite, et des confettis quand une extension est
 * complète. Ne bloque rien : l'animation passe par-dessus et s'efface seule.
 */
let celebrateTimer = null;

// Avant l'ajout : progression des extensions concernées, cartes déjà possédées.
function celebrationSnapshot(cards) {
  const counts = countsBySet();
  const sets = new Map();
  for (const card of cards) {
    const id = catalogSetId(card.setId);
    if (!sets.has(id)) sets.set(id, counts.get(id) || 0);
  }
  return {
    sets,
    owned: new Set(cards.filter((c) => owned(c.id)).map((c) => c.id)),
  };
}

function celebrateAdd(cards, quantity, before, { place = "", wish = "" } = {}) {
  if (!cards.length) return;
  const card = cards[0];
  const counts = countsBySet();
  // L'extension mise en avant : celle qui a le plus progressé.
  let setId = catalogSetId(card.setId),
    gained = -1;
  for (const [id, was] of before.sets) {
    const now = counts.get(id) || 0;
    if (now - was > gained) [setId, gained] = [id, now - was];
  }
  const set = bySet.get(setId);
  const total = set?.available || 0;
  const from = before.sets.get(setId) || 0,
    to = counts.get(setId) || 0;
  const complete = total > 0 && to >= total && from < total;
  const fresh = cards.filter((c) => !before.owned.has(c.id)).length;
  const title = wish
    ? "❤️ Ajoutée aux souhaits"
    : complete
      ? "Extension complète !"
      : cards.length > 1
        ? `+${cards.length} cartes`
        : fresh
          ? "Nouvelle carte !"
          : `+${quantity} exemplaire${quantity > 1 ? "s" : ""}`;

  // Affichée juste après : la fenêtre d'ajout qui vient de servir se ferme
  // d'abord, sinon l'animation disparaîtrait avec elle.
  setTimeout(
    () =>
      showCelebration(cards, card, title, {
        complete,
        fresh,
        wish,
        place,
        set,
        total,
        from,
        to,
      }),
    60,
  );
}

function showCelebration(
  cards,
  card,
  title,
  { complete, fresh, wish, place, set, total, from, to },
) {
  document.querySelector(".celebrate")?.remove();
  clearTimeout(celebrateTimer);
  const host =
    [...document.querySelectorAll("dialog[open]:not(.filter-dock)")].pop() ||
    document.body;
  const box = document.createElement("div");
  box.className =
    "celebrate" +
    (complete ? " complete" : "") +
    (fresh && !wish ? " fresh" : "") +
    (wish ? " wish" : "");
  box.setAttribute("role", "status");
  box.innerHTML = `<div class="celebrate-cards">${cards
    .slice(0, 3)
    .reverse()
    .map(
      (c) =>
        `<div class="celebrate-card${holoClass(c)}">${art(c).replace(/<\/div>$/, '<span class="celebrate-shine" aria-hidden="true"></span></div>')}</div>`,
    )
    .join("")}</div>
    <div class="celebrate-info">
      <b class="celebrate-title"></b>
      <span class="celebrate-name"></span>
      ${place || wish ? '<span class="celebrate-place"></span>' : ""}
      ${
        total && !wish
          ? `<span class="celebrate-set"><span class="celebrate-set-name"></span><span class="celebrate-count"><b data-count>${from}</b> / ${total}</span></span>
      <span class="celebrate-bar"><i style="width:${(from / total) * 100}%"></i></span>`
          : ""
      }
    </div>
    ${complete ? '<div class="celebrate-confetti" aria-hidden="true">' + "<i></i>".repeat(24) + "</div>" : ""}
    <div class="celebrate-sparks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>`;
  box.querySelector(".celebrate-title").textContent = title;
  box.querySelector(".celebrate-name").textContent =
    cards.length > 1
      ? `${card.name} et ${cards.length - 1} autre${cards.length > 2 ? "s" : ""}`
      : card.name;
  const where = box.querySelector(".celebrate-place");
  // wish : le nom d'une liste, ou plusieurs noms (une carte mise dans
  // plusieurs listes d'un coup).
  const lists = [wish].flat().filter(Boolean);
  if (where)
    where.textContent = lists.length
      ? (lists.length > 1 ? "Listes " : "Liste ") +
        lists.map((name) => "« " + name + " »").join(", ")
      : place;
  const setName = box.querySelector(".celebrate-set-name");
  if (setName) setName.textContent = set?.name || card.setName;
  host.append(box);
  popBelowClose(box, host);
  navigator.vibrate?.(complete ? [30, 60, 30] : 20);

  // Le compteur monte et la barre se remplit, après l'apparition de la carte.
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const counter = box.querySelector("[data-count]"),
    bar = box.querySelector(".celebrate-bar i");
  setTimeout(
    () => {
      if (bar) bar.style.width = (to / total) * 100 + "%";
      if (!counter || from === to) return;
      if (calm) return (counter.textContent = to);
      const start = performance.now(),
        span = 650;
      const step = (now) => {
        const t = Math.min(1, (now - start) / span);
        counter.textContent = Math.round(
          from + (to - from) * (1 - (1 - t) ** 3),
        );
        if (t < 1) requestAnimationFrame(step);
        else counter.parentElement.classList.add("bump");
      };
      requestAnimationFrame(step);
    },
    calm ? 0 : 450,
  );

  celebrateTimer = setTimeout(
    () => {
      box.classList.add("leaving");
      setTimeout(() => box.remove(), 400);
    },
    complete ? 4200 : 2600,
  );
  box.onclick = () => box.remove();
}
