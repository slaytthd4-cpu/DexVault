/**
 * Collection d'un ami, en lecture seule (page « Ami », depuis Amis).
 * Serveur : GET /api/friends/:id/collection — seulement si l'ami a ouvert sa
 * collection à ses amis ; jamais ses prix d'achat, notes ou provenance.
 *
 * Onglets : Extensions, Classeurs, Souhaits (avec « ✓ Possédée » sur les
 * cartes que tu possèdes aussi). Sa valeur en € n'apparaît que
 * s'il l'a choisi.
 */
let currentFriend = null; // { id, data, tab, open }
const friendTabs = ["Extensions", "Classeurs", "Souhaits", "Badges"];

function openFriend(id) {
  currentFriend = { id, data: null, tab: "Extensions", open: null };
  go("Ami");
}

async function friendCollectionView() {
  if (!currentFriend) return go("Compte");
  const main = $("#main");
  const friend = currentFriend;
  if (!friend.data) {
    main.innerHTML =
      '<section class="friend-page"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></section>';
    try {
      const response = await fetch(
        `/api/friends/${encodeURIComponent(friend.id)}/collection`,
        { credentials: "same-origin", signal: AbortSignal.timeout(20000) },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw Object.assign(
          Error(result.error || "La collection de ton ami est indisponible."),
          { status: response.status },
        );
      friend.data = result;
    } catch (e) {
      if (page !== "Ami" || currentFriend !== friend) return;
      drawFriendUnavailable(friend.id, e);
      return;
    }
    if (page !== "Ami" || currentFriend !== friend) return;
    // Cotes de ses cartes, pour la valeur (si autorisée).
    if (friend.data.showValue)
      loadMarketPrices(friend.data.cards.map((x) => x.cardId)).then((ok) => {
        friend.pricesReady = ok;
        if (page === "Ami" && currentFriend === friend) drawFriendCollection();
      });
  }
  drawFriendCollection();
}

// Collection privée (ou plus amis) : on montre quand même l'ami, et ce
// qu'il doit faire pour l'ouvrir.
function drawFriendUnavailable(id, error) {
  const p = Friends.data?.friends.find((f) => f.id === id);
  const locked = error.status === 403 && p;
  // La liste des amis est rafraîchie : le bouton devient « Privée ».
  if (error.status === 403 || error.status === 404) Friends.load();
  // Chiffres des badges (vitrine et onglet Badges).
  const badgeData = badgeMetrics({
    cards: known,
    binders: d.binders.map((b) => ({
      capacity: b.pageSize * b.pageCount,
      filled: b.slots.filter((x) => x && !x.reserved).length,
    })),
    filed: d.binders.reduce(
      (n, b) => n + b.slots.filter((x) => x && !x.reserved).length,
      0,
    ),
    value,
    topValue:
      value === null
        ? null
        : Math.max(
            0,
            ...known.map(
              (x) =>
                marketUnitValue(
                  marketPrices.get(x.cardId),
                  isReverse(x.variant),
                ) ?? 0,
            ),
          ),
  });
  $("#main").innerHTML = `<section class="friend-page">
    ${friendBack()}
    ${
      p
        ? `<header class="friend-hero">${profileAvatar(p.displayName, p.avatarCardId, "big")}<div><h2>${esc(p.displayName)}</h2>${p.handle ? `<p class="account-handle">@${esc(p.handle)}</p>` : ""}</div></header>`
        : ""
    }
    <div class="friend-locked">
      <div class="friend-lock-art" aria-hidden="true"><i></i><i></i><i></i><span>${locked ? "🔒" : "⚠︎"}</span></div>
      <h2>${locked ? "Collection privée" : "Collection indisponible"}</h2>
      <p>${
        locked
          ? `${esc(p.displayName)} n’a pas encore ouvert sa collection à ses amis.`
          : esc(error.message)
      }</p>
      ${
        locked
          ? `<ol class="friend-lock-steps">
        <li>Ouvrir DexVault, onglet <b>Compte</b></li>
        <li>Toucher l’engrenage <b>⚙</b></li>
        <li><b>Qui peut voir ma collection ?</b> → <b>Mes amis</b></li>
      </ol>
      <button type="button" class="primary" id="friend-nudge">Lui demander d’ouvrir sa collection</button>
      <p class="note">Il ne voit pas que tu as essayé : le message part seulement si tu l’envoies.</p>`
          : ""
      }
    </div>
  </section>`;
  $("#back").onclick = () => go("Compte");
  if ($("#friend-nudge"))
    $("#friend-nudge").onclick = () => {
      const text = `Salut ${p.displayName} ! Ouvre ta collection DexVault à tes amis pour que je puisse la voir : Compte → ⚙ → « Qui peut voir ma collection ? » → « Mes amis ».`;
      shareText(text, "Message copié : envoie-le à ton ami.");
    };
}

// Partage d'un texte (partage du téléphone, sinon copie, sinon fenêtre).
async function shareText(text, copied) {
  if (navigator.share)
    try {
      await navigator.share({ text });
      return;
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  try {
    await navigator.clipboard.writeText(text);
    toast(copied);
  } catch {
    modal(
      `<div class="auth-panel"><h2>Message</h2><p>Copie ce message et envoie-le :</p><textarea class="doubles-text" rows="4" readonly>${esc(text)}</textarea></div>`,
    );
  }
}

const friendBack = () =>
  '<div class="catalog-selection-tools"><button class="back" id="back" type="button">← Mon compte</button></div>';

function drawFriendCollection() {
  const friend = currentFriend;
  const d = friend?.data;
  if (!d || page !== "Ami") return;
  const p = d.player;
  const known = d.cards.filter((x) => byCard.has(x.cardId));
  const copies = known.reduce((n, x) => n + x.qty, 0);
  const distinct = new Set(known.map((x) => x.cardId));
  const sets = new Map();
  for (const id of distinct) {
    const setId = catalogSetId(byCard.get(id).setId);
    sets.set(setId, (sets.get(setId) || 0) + 1);
  }
  // Valeur : même calcul que pour ma collection (cote Cardmarket, version
  // Reverse comprise). Ses valeurs saisies à la main restent privées.
  const value =
    d.showValue && friend.pricesReady
      ? valueTotals(known, (id) => marketPrices.get(id)).value
      : null;
  // Chiffres des badges (vitrine et onglet Badges).
  const badgeData = badgeMetrics({
    cards: known,
    binders: d.binders.map((b) => ({
      capacity: b.pageSize * b.pageCount,
      filled: b.slots.filter((x) => x && !x.reserved).length,
    })),
    filed: d.binders.reduce(
      (n, b) => n + b.slots.filter((x) => x && !x.reserved).length,
      0,
    ),
    value,
    topValue:
      value === null
        ? null
        : Math.max(
            0,
            ...known.map(
              (x) =>
                marketUnitValue(
                  marketPrices.get(x.cardId),
                  isReverse(x.variant),
                ) ?? 0,
            ),
          ),
  });
  $("#main").innerHTML = `<section class="friend-page">
    ${friendBack()}
    <header class="friend-hero">
      ${profileAvatar(p.displayName, p.avatarCardId, "big")}
      <div><h2>${esc(p.displayName)}</h2>${p.handle ? `<p class="account-handle">@${esc(p.handle)}</p>` : ""}${badgeShowcase(badgeData, p.showcase || [], { self: false })}</div>
    </header>
    <div class="friend-stats">
      <div><b>${copies.toLocaleString("fr-FR")}</b><small>carte${copies > 1 ? "s" : ""}</small></div>
      <div><b>${sets.size}</b><small>extension${sets.size > 1 ? "s" : ""}</small></div>
      <div><b>${!d.showValue ? "🔒" : value === null ? "…" : euros.format(value)}</b><small>${d.showValue ? "valeur estimée" : "valeur privée"}</small></div>
    </div>
    <div class="friend-tabs" role="tablist">${friendTabs
      .map(
        (t) =>
          `<button type="button" role="tab" data-friend-tab="${t}" aria-selected="${t === friend.tab}">${t}</button>`,
      )
      .join("")}</div>
    <div id="friend-tab" role="tabpanel"></div>
    <p class="note friend-readonly">Collection de ${esc(p.displayName)} en lecture seule. Tu ne vois ni ses prix d’achat, ni ses notes.</p>
  </section>`;
  $("#back").onclick = () => go("Compte");
  $("#main")
    .querySelectorAll("[data-friend-tab]")
    .forEach(
      (b) =>
        (b.onclick = () => {
          friend.tab = b.dataset.friendTab;
          friend.open = null;
          friend.binder = null;
          drawFriendCollection();
        }),
    );
  const host = $("#friend-tab");
  if (friend.tab === "Extensions") drawFriendSets(host, known, sets);
  else if (friend.tab === "Classeurs") drawFriendBinders(host, d);
  else if (friend.tab === "Souhaits") drawFriendWishes(host, d);
  else host.innerHTML = badgeGrid(badgeData, { self: false });
  host.querySelectorAll("[data-friend-card]").forEach(
    (b) =>
      (b.onclick = () => {
        const list = [
          ...b.closest(".friend-grid").querySelectorAll("[data-friend-card]"),
        ]
          .map((x) => byCard.get(x.dataset.friendCard))
          .filter(Boolean);
        cardDetail(b.dataset.friendCard, list);
      }),
  );
}

// Ce que MOI j'ai : pour marquer les cartes (« ✓ Possédée »).
function myCopies() {
  const owned = new Map();
  for (const r of state.cards)
    if (r.cardId)
      owned.set(r.cardId, (owned.get(r.cardId) || 0) + Number(r.qty || 1));
  return owned;
}
function friendCardTile(cardId, { variant = "", badge = "", tone = "" } = {}) {
  const c = byCard.get(cardId);
  if (!c) return "";
  const version = plainVersion(variant);
  return `<button type="button" class="friend-card ${tone}" data-friend-card="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName)}">
    ${art(c)}
    ${badge ? `<span class="friend-badge">${badge}</span>` : ""}
    <b>${esc(c.name)}</b>
    <small>${esc(c.setName)} · ${cardNumber(c)}${version ? ` · ${esc(version)}` : ""}</small>
  </button>`;
}
const friendGrid = (tiles, empty) =>
  tiles.length
    ? `<div class="friend-grid">${tiles.join("")}</div>`
    : `<p class="empty friend-empty">${empty}</p>`;
function drawFriendSets(host, known, sets) {
  const friend = currentFriend;
  const owned = myCopies();
  const rows = [...sets]
    .map(([id, have]) => ({ set: bySet.get(id), have }))
    .filter((x) => x.set)
    .sort(
      (a, b) =>
        b.have / (b.set.available || 1) - a.have / (a.set.available || 1),
    );
  if (!rows.length) {
    host.innerHTML = '<p class="empty friend-empty">Pas encore de cartes.</p>';
    return;
  }
  host.innerHTML = `<div class="stats-sets">${rows
    .map(({ set, have }) => {
      const pct = set.available
        ? Math.min(100, (have / set.available) * 100)
        : 0;
      const open = friend.open === set.id;
      const cards = open
        ? known
            .filter((x) => catalogSetId(byCard.get(x.cardId).setId) === set.id)
            .map((x) => x.cardId)
            .filter((id, i, all) => all.indexOf(id) === i)
            .map((id) => byCard.get(id))
            .sort((a, b) =>
              cardNumber(a).localeCompare(cardNumber(b), "fr", {
                numeric: true,
              }),
            )
        : [];
      return `<button type="button" class="stats-set${have >= set.available ? " complete" : ""}" data-friend-set="${esc(set.id)}" aria-expanded="${open}">
          ${setLogo(set)}
          <span class="stats-set-name"><b>${esc(set.name)}</b><small>${have} / ${set.available} · ${Math.floor(pct)} %</small></span>
          <span class="stats-set-value">${open ? "▴" : "▾"}</span>
          <span class="bar"><i style="width:${pct}%"></i></span>
        </button>${
          open
            ? friendGrid(
                cards.map((c) =>
                  friendCardTile(c.id, {
                    badge: owned.has(c.id) ? "✓ Possédée" : "",
                    tone: owned.has(c.id) ? "mine" : "",
                  }),
                ),
                "",
              )
            : ""
        }`;
    })
    .join("")}</div>`;
  host.querySelectorAll("[data-friend-set]").forEach(
    (b) =>
      (b.onclick = () => {
        friend.open =
          friend.open === b.dataset.friendSet ? null : b.dataset.friendSet;
        drawFriendCollection();
      }),
  );
}

// Classeurs : même présentation que les miens (icône, décor), puis un appui
// ouvre le classeur page par page, comme dans un vrai classeur.
function drawFriendBinders(host, d) {
  const friend = currentFriend;
  if (!d.binders.length) {
    host.innerHTML =
      '<p class="empty friend-empty">Pas encore de classeur.</p>';
    return;
  }
  const opened = d.binders[friend.binder?.index];
  if (opened) return drawFriendBinderPage(host, opened);
  host.innerHTML = `<div class="friend-binders">${d.binders
    .map((b, i) => {
      // binderListContent compte les cases avec un exemplaire (recordId).
      const view = {
        ...b,
        slots: b.slots.map((slot) =>
          slot && !slot.reserved ? { recordId: "x" } : null,
        ),
      };
      return `<button type="button" class="collectionitem" ${b.cover ? `data-color="${esc(b.cover.color)}" data-pattern="${esc(b.cover.pattern)}"` : ""} data-friend-binder="${i}">${binderListContent(view)}<span class="arrow">›</span></button>`;
    })
    .join("")}</div>`;
  host.querySelectorAll("[data-friend-binder]").forEach(
    (b) =>
      (b.onclick = () => {
        friend.binder = { index: Number(b.dataset.friendBinder), page: 0 };
        drawFriendCollection();
      }),
  );
}

function drawFriendBinderPage(host, b) {
  const friend = currentFriend;
  const owned = myCopies();
  const pageIndex = Math.min(friend.binder.page, b.pageCount - 1);
  const start = pageIndex * b.pageSize;
  const slots = Array.from(
    { length: b.pageSize },
    (_, i) => b.slots[start + i] || null,
  );
  const pageCards = slots
    .filter((slot) => slot && !slot.reserved && byCard.has(slot.cardId))
    .map((slot) => byCard.get(slot.cardId));
  host.innerHTML = `<div class="friend-binder-view">
    <div class="friend-binder-head">
      <button type="button" class="back" id="friend-binder-close">← Ses classeurs</button>
      <b>${esc(b.name)}</b>
    </div>
    <div class="friend-binder-page size-${b.pageSize}" aria-label="Page ${pageIndex + 1} sur ${b.pageCount}">${slots
      .map((slot) => {
        const c = slot && byCard.get(slot.cardId);
        if (!c)
          return '<span class="friend-slot empty" aria-hidden="true"></span>';
        if (slot.reserved)
          return `<span class="friend-slot reserved" title="Place réservée : ${esc(c.name)}">${art(c)}<small>Réservée</small></span>`;
        return `<button type="button" class="friend-slot${owned.has(c.id) ? " mine" : ""}" data-slot-card="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName)}">${art(c)}${owned.has(c.id) ? '<i class="friend-slot-owned" aria-label="Possédée">✓</i>' : ""}</button>`;
      })
      .join("")}</div>
    <div class="friend-binder-nav">
      <button type="button" id="friend-page-prev" ${pageIndex === 0 ? "disabled" : ""} aria-label="Page précédente">‹</button>
      <span>Page ${pageIndex + 1} / ${b.pageCount}</span>
      <button type="button" id="friend-page-next" ${pageIndex >= b.pageCount - 1 ? "disabled" : ""} aria-label="Page suivante">›</button>
    </div>
  </div>`;
  const turn = (step) => {
    friend.binder.page = Math.max(
      0,
      Math.min(b.pageCount - 1, pageIndex + step),
    );
    drawFriendCollection();
  };
  $("#friend-binder-close").onclick = () => {
    friend.binder = null;
    drawFriendCollection();
  };
  $("#friend-page-prev").onclick = () => turn(-1);
  $("#friend-page-next").onclick = () => turn(1);
  // Glisser le doigt pour tourner la page.
  const view = host.querySelector(".friend-binder-page");
  let startX = null;
  view.addEventListener("pointerdown", (e) => (startX = e.clientX));
  view.addEventListener("pointerup", (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 50) turn(dx < 0 ? 1 : -1);
  });
  host
    .querySelectorAll("[data-slot-card]")
    .forEach(
      (button) =>
        (button.onclick = () => cardDetail(button.dataset.slotCard, pageCards)),
    );
}

function drawFriendWishes(host, d) {
  const owned = myCopies();
  const lists = d.wishes.filter((l) => l.cards.length);
  if (!lists.length) {
    host.innerHTML =
      '<p class="empty friend-empty">Pas encore de souhaits.</p>';
    return;
  }
  host.innerHTML = lists
    .map(
      (
        l,
      ) => `<h3 class="friend-section">${esc(l.name)} <small>${l.cards.length}</small></h3>
      ${friendGrid(
        l.cards.map((id) =>
          friendCardTile(id, {
            badge: owned.has(id) ? "✓ Possédée" : "",
            tone: owned.has(id) ? "mine" : "",
          }),
        ),
        "",
      )}`,
    )
    .join("");
}
