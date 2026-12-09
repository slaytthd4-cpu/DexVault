/**
 * Échanges de l'Espace Commu et avis après un échange (maquette validée,
 * docs/COMMUNAUTE.md « Échanges et avis », serveur : server/trades.cjs).
 * - Fil → Échanges : pastilles Pour toi (propositions qui offrent une carte
 *   de mes souhaits) / Tous / Mes échanges (mes propositions en ligne et mes
 *   échanges avec les autres joueurs).
 * - Publier → Échange : « Je propose » / « Je cherche », 1 à 3 cartes de
 *   chaque côté (tradeEditor, aussi utilisé par la fenêtre « Proposer un
 *   échange »).
 * - Proposition directe à un joueur (depuis une proposition, un profil ou une
 *   conversation) : elle part dans la conversation, où elle s'affiche en
 *   carte « Proposition d'échange » avec ses boutons.
 * - Accepter / Refuser, puis « ✓ Clôturer l'échange » et la fenêtre « Ton
 *   échange avec … » (étoiles + avis) ; l'onglet Avis du profil.
 */
const TRADES_API = "/api/community/trades";
const TRADE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>';
const TRADE_WORDS = ["", "Décevant", "Bof", "Correct", "Bien", "Parfait !"];

const Trades = {
  scope: "pour", // pastille choisie : pour | tous | mes
  pages: {}, // scope → { items, next } (ou { trades, offers, next } pour « mes »)
  loading: {},
  failed: {},
  async get(path) {
    const response = await fetch(TRADES_API + path, {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok)
      throw Error(
        result.error || "Les échanges sont momentanément indisponibles.",
      );
    return result;
  },
  async act(name, body) {
    if (!Offline.canWrite()) return null;
    const response = await fetch(TRADES_API + "/" + name, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": Account.csrf,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
    return result;
  },
  load(scope = this.scope) {
    if (this.loading[scope]) return this.loading[scope];
    const path =
      scope === "mes" ? "/mine" : scope === "pour" ? "?scope=match" : "";
    this.loading[scope] = this.get(path)
      .then((page) => {
        this.pages[scope] = page;
        this.failed[scope] = false;
      })
      .catch((e) => {
        this.failed[scope] = e.message;
      })
      .finally(() => {
        this.loading[scope] = null;
      });
    return this.loading[scope];
  },
  // Après une action : tout est relu à la prochaine visite.
  changed() {
    this.pages = {};
  },
};

/* ---------- Petites pièces ---------- */

function tradeCardThumb(id) {
  const card = byCard.get(id);
  const src = avatarSource(card);
  const name = card?.name || "Carte";
  return `<button type="button" class="tr-card" data-card="${esc(id)}" aria-label="${esc(name)}${card?.setName ? ", " + esc(card.setName) : ""}"><span class="tr-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span><small>${esc(name)}</small></button>`;
}

function tradeSides(give, want, giveLabel, wantLabel) {
  return `<div class="tr-sides">
    <div class="tr-side"><span class="tr-label">${esc(giveLabel)}</span><div class="tr-cards">${give.map(tradeCardThumb).join("")}</div></div>
    <span class="tr-arrow" aria-label="contre">${TRADE_ICON}</span>
    <div class="tr-side"><span class="tr-label">${esc(wantLabel)}</span><div class="tr-cards">${want.map(tradeCardThumb).join("")}</div></div>
  </div>`;
}

function tradeAuthor(player, when) {
  return `<button type="button" class="tr-author"${player?.handle ? ` data-trade-player="${esc(player.handle)}"` : ""}>${profileAvatar(player?.displayName, player?.avatarCardId, "small")}<span><b>${esc(player?.displayName || "Joueur")}</b><small>${esc(communityAgo(when))}</small></span></button>`;
}

// ⋯ d'une proposition ou d'un avis d'un autre joueur : Signaler ou Bloquer.
const tradeMoreButton = (label) =>
  `<button type="button" class="tr-more" data-trade-options aria-label="${label}">${COMMU_ICONS.more}</button>`;

function tradeOthersMenu(author, target, refresh) {
  const name = author?.displayName || "ce joueur";
  commuSheet(name, [
    {
      icon: "⚑",
      label:
        target.kind === "trade_offer"
          ? "Signaler la proposition"
          : "Signaler l’avis",
      danger: true,
      keep: true,
      run: () => Posts.openReport({ ...target, name }, refresh),
    },
    {
      icon: "⛔",
      label: "Bloquer " + name,
      keep: true,
      run: () =>
        commuConfirm(`Bloquer ${name} ?`, "Bloquer", async () => {
          const done = await Players.act("block", { id: author.id });
          if (!done) return false;
          toast(`${name} est bloqué.`);
          Friends.load();
          refresh();
        }),
    },
  ]);
}

const tradeStars = (n) => "★".repeat(n) + "☆".repeat(5 - n);
const tradeNames = (ids) =>
  ids.map((id) => byCard.get(id)?.name || "Carte").join(", ");

/* ---------- Fil → Échanges ---------- */

function tradeOfferHtml(o) {
  const mine = o.mine;
  return `<article class="cm-tile tr-item" data-offer="${esc(o.id)}">
    <div class="tr-head">${tradeAuthor(o.author, o.createdAt)}${o.match ? '<span class="tr-match">★ Dans tes souhaits</span>' : ""}${mine ? "" : tradeMoreButton("Options de la proposition")}</div>
    ${o.body ? `<p class="tr-text">${esc(o.body)}</p>` : ""}
    ${tradeSides(o.give, o.want, mine ? "JE PROPOSE" : "PROPOSE", mine ? "JE CHERCHE" : "CHERCHE")}
    ${mine ? '<p class="tr-status">En ligne · en attente de propositions</p>' : ""}
    <div class="tr-actions">${
      mine
        ? '<button type="button" class="cm-button" data-offer-withdraw>Retirer</button>'
        : '<button type="button" class="cm-button red" data-offer-propose>Proposer un échange</button>'
    }</div>
  </article>`;
}

// Un échange entre deux joueurs, vu par le compte connecté.
function tradeState(t) {
  const name = t.other?.displayName || "L’autre joueur";
  if (t.status === "pending")
    return t.iProposed
      ? `En attente de la réponse de ${name}`
      : `${name} attend ta réponse`;
  if (t.status === "accepted")
    return "Échange accepté ✓ Organisez l’envoi en message.";
  if (t.status === "refused")
    return t.iProposed
      ? `${name} a refusé cet échange.`
      : "Tu as refusé cet échange.";
  if (t.status === "cancelled") return "Proposition annulée.";
  return t.myStars
    ? `Échange terminé ✓ · Tu as donné ${tradeStars(t.myStars)}`
    : "Échange terminé ✓";
}

function tradeButtons(t, withMessage = true) {
  const name = t.other?.displayName || "";
  const buttons = [];
  if (t.status === "pending" && !t.iProposed)
    buttons.push(
      '<button type="button" class="cm-button white" data-trade-act="accept">Accepter</button>',
      '<button type="button" class="cm-button" data-trade-act="refuse">Refuser</button>',
    );
  if (t.status === "pending" && t.iProposed)
    buttons.push(
      '<button type="button" class="cm-button" data-trade-act="cancel">Annuler</button>',
    );
  const big =
    t.status === "accepted"
      ? '<button type="button" class="tr-big tr-close" data-trade-act="close">✓ Clôturer l’échange</button>'
      : t.status === "closed" && !t.myStars
        ? `<button type="button" class="tr-big tr-rate" data-trade-rate>★ Noter ${esc(name)}</button>`
        : "";
  if (withMessage && t.other?.handle)
    buttons.push(
      '<button type="button" class="cm-button" data-trade-write>Message</button>',
    );
  return (
    big +
    (buttons.length ? `<div class="tr-actions">${buttons.join("")}</div>` : "")
  );
}

function tradeItemHtml(t) {
  const mineSide = t.iProposed;
  return `<article class="cm-tile tr-item" data-trade="${esc(t.id)}">
    <div class="tr-head">${tradeAuthor(t.other, t.updatedAt)}</div>
    ${tradeSides(
      t.give,
      t.want,
      mineSide ? "TU PROPOSES" : "PROPOSE",
      mineSide ? "TU CHERCHES" : "CHERCHE",
    )}
    <p class="tr-status">${esc(tradeState(t))}</p>
    ${tradeButtons(t)}
  </article>`;
}

function tradesHtml() {
  const scope = Trades.scope;
  const chips = [
    ["pour", "Pour toi"],
    ["tous", "Tous"],
    ["mes", "Mes échanges"],
  ];
  const page = Trades.pages[scope];
  let list;
  if (!page)
    list = Trades.failed[scope]
      ? `<p class="cm-empty">${esc(Trades.failed[scope])}</p>`
      : '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>';
  else if (scope === "mes") {
    const items = [
      ...(page.offers || []).map(tradeOfferHtml),
      ...page.trades.map(tradeItemHtml),
    ];
    list = items.length
      ? items.join("")
      : '<p class="cm-empty">Aucun échange pour l’instant.</p>';
  } else
    list = page.items.length
      ? page.items.map(tradeOfferHtml).join("")
      : `<p class="cm-empty">${scope === "pour" ? "Aucune proposition avec une carte de tes souhaits." : "Aucune proposition pour l’instant."}</p>`;
  return `<div class="tr-chips" role="group" aria-label="Échanges">${chips
    .map(
      ([key, label]) =>
        `<button type="button" data-trade-scope="${key}" aria-pressed="${scope === key}">${label}</button>`,
    )
    .join("")}</div>
    <div class="tr-list">${list}</div>
    ${page?.next ? '<button type="button" class="cm-button wide" data-trade-more>Voir plus</button>' : ""}`;
}

// Dessine la liste dans `root` (la page Échanges du Fil).
function drawTrades(root) {
  const box = root.querySelector("[data-trades]");
  if (!box) return;
  box.innerHTML = tradesHtml();
  bindTradeList(box, () => drawTrades(root));
  box.querySelectorAll("[data-trade-scope]").forEach(
    (b) =>
      (b.onclick = () => {
        if (Trades.scope === b.dataset.tradeScope) return;
        Trades.scope = b.dataset.tradeScope;
        drawTrades(root);
        $(`[data-trade-scope="${Trades.scope}"]`)?.focus({
          preventScroll: true,
        });
      }),
  );
  const more = box.querySelector("[data-trade-more]");
  if (more)
    more.onclick = async () => {
      more.disabled = true;
      const scope = Trades.scope;
      const page = Trades.pages[scope];
      try {
        const path =
          (scope === "mes"
            ? "/mine?"
            : scope === "pour"
              ? "?scope=match&"
              : "?") +
          "before=" +
          encodeURIComponent(page.next);
        const next = await Trades.get(path);
        if (scope === "mes") page.trades.push(...next.trades);
        else page.items.push(...next.items);
        page.next = next.next;
      } catch (e) {
        toast(e.message, "warning");
      }
      drawTrades(root);
    };
  const scope = Trades.scope;
  if (!Trades.pages[scope] && !Trades.loading[scope] && !Trades.failed[scope])
    Trades.load(scope).then(() => {
      if (root.isConnected && Trades.scope === scope) drawTrades(root);
    });
}

function tradesSection() {
  return '<div class="tr-page" data-trades></div>';
}

// Boutons d'une liste de propositions et d'échanges (Fil, profil).
function bindTradeList(box, redraw) {
  box
    .querySelectorAll("[data-card]")
    .forEach((b) => (b.onclick = () => cardDetail(b.dataset.card)));
  box
    .querySelectorAll("[data-trade-player]")
    .forEach((b) => (b.onclick = () => openPlayer(b.dataset.tradePlayer)));
  const find = (el) => {
    const offer = el.closest("[data-offer]")?.dataset.offer;
    const trade = el.closest("[data-trade]")?.dataset.trade;
    const pages = Object.values(Trades.pages);
    return {
      offer:
        offer &&
        pages
          .flatMap((p) => [...(p.items || []), ...(p.offers || [])])
          .concat(Trades.extra || [])
          .find((o) => o.id === offer),
      trade:
        trade &&
        pages.flatMap((p) => p.trades || []).find((t) => t.id === trade),
    };
  };
  box.querySelectorAll("[data-offer] [data-trade-options]").forEach(
    (b) =>
      (b.onclick = () => {
        const { offer } = find(b);
        if (offer)
          tradeOthersMenu(
            offer.author,
            { kind: "trade_offer", id: offer.id },
            () => {
              Trades.changed();
              redraw();
            },
          );
      }),
  );
  box.querySelectorAll("[data-offer-withdraw]").forEach(
    (b) =>
      (b.onclick = () => {
        const { offer } = find(b);
        if (!offer) return;
        commuConfirm("Retirer ta proposition ?", "Retirer", async () => {
          const result = await Trades.act("withdraw", { id: offer.id });
          if (!result) return false;
          Trades.changed();
          toast("Proposition retirée.");
          redraw();
        });
      }),
  );
  box.querySelectorAll("[data-offer-propose]").forEach(
    (b) =>
      (b.onclick = () => {
        const { offer } = find(b);
        if (offer)
          openTradeProposal(offer.author, {
            give: offer.want,
            want: offer.give,
            offer: offer.id,
          });
      }),
  );
  box.querySelectorAll("[data-trade]").forEach((article) => {
    const { trade } = find(article);
    if (trade) bindTradeButtons(article, trade, redraw);
  });
}

// Boutons d'un échange (liste ou conversation).
function bindTradeButtons(root, trade, redraw) {
  root.querySelectorAll("[data-trade-act]").forEach(
    (b) =>
      (b.onclick = () => {
        const action = b.dataset.tradeAct;
        const name = trade.other?.displayName || "";
        const run = async () => {
          const result = await Trades.act("answer", { id: trade.id, action });
          if (!result) return false;
          Object.assign(trade, result.trade);
          Trades.changed();
          Messages.loadedAt = 0;
          toast(
            {
              accept: `Échange accepté ! Organisez l’envoi avec ${name}.`,
              refuse: "Échange refusé.",
              cancel: "Proposition annulée.",
              close: "Échange terminé !",
            }[action],
          );
          redraw();
          if (action === "close") openTradeReview(trade, redraw);
        };
        if (action === "accept") {
          b.disabled = true;
          return run()
            .catch((e) => toast(e.message, "warning"))
            .finally(() => (b.disabled = false));
        }
        commuConfirm(
          {
            refuse: "Refuser cet échange ?",
            cancel: "Annuler ta proposition ?",
            close: "Tu as bien reçu les cartes ?",
          }[action],
          {
            refuse: "Refuser",
            cancel: "Annuler la proposition",
            close: "✓ Clôturer l’échange",
          }[action],
          run,
        );
      }),
  );
  const rate = root.querySelector("[data-trade-rate]");
  if (rate) rate.onclick = () => openTradeReview(trade, redraw);
  const write = root.querySelector("[data-trade-write]");
  if (write)
    write.onclick = () =>
      writeTo({ handle: trade.other.handle }).catch((e) =>
        toast(e.message, "warning"),
      );
}

/* ---------- Choix des cartes : « Je propose » / « Je cherche » ---------- */

// Deux tuiles de verre dans une fenêtre .post-composer. `cards` est modifié
// en place : { give: [...], want: [...] }. Le ＋ ouvre la recherche à la place
// de la fenêtre (champ en haut, cartes juste dessous) : sur téléphone, les
// résultats restent au-dessus du clavier.
function tradeEditor(container, cards, onChange = () => {}) {
  container.innerHTML = ["give", "want"]
    .map(
      (side) => `<section class="pc-tile tr-pick" data-trade-side="${side}">
      <div class="pc-tile-head"><b>${side === "give" ? "Je propose" : "Je cherche"} <span data-trade-count></span></b></div>
      <div class="pc-thumbs" data-trade-thumbs></div>
    </section>`,
    )
    .join("");
  const suggestions = {
    give: () =>
      [
        ...new Set(
          state.cards.map((r) => r.cardId).filter((id) => byCard.has(id)),
        ),
      ]
        .map((id) => byCard.get(id))
        .sort((a, b) => (cardTrend(b.id) ?? -1) - (cardTrend(a.id) ?? -1)),
    want: () =>
      (typeof myWishCards === "function" ? myWishCards() : [])
        .map((id) => byCard.get(id))
        .filter(Boolean),
  };
  const draw = (side) => {
    const tile = container.querySelector(`[data-trade-side="${side}"]`);
    const list = cards[side];
    tile.querySelector("[data-trade-count]").textContent = `(${list.length}/3)`;
    tile.querySelector("[data-trade-thumbs]").innerHTML =
      list
        .map((id) => {
          const card = byCard.get(id);
          const src = avatarSource(card);
          return `<button type="button" class="pc-thumb" data-trade-remove="${esc(id)}" aria-label="Retirer ${esc(card?.name || "la carte")}"><span class="pc-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span><small>${esc(card?.name || "Carte")}</small><i aria-hidden="true">×</i></button>`;
        })
        .join("") +
      (list.length < 3
        ? `<button type="button" class="pc-thumb pc-add" data-trade-add aria-label="Ajouter une carte"><span class="pc-art">${POST_ICONS.plus}</span></button>`
        : "");
    tile.querySelectorAll("[data-trade-remove]").forEach(
      (b) =>
        (b.onclick = () => {
          list.splice(list.indexOf(b.dataset.tradeRemove), 1);
          draw(side);
          onChange();
        }),
    );
    const add = tile.querySelector("[data-trade-add]");
    if (add) add.onclick = () => openFinder(side);
  };

  // Recherche plein cadre.
  const form = container.closest(".post-composer");
  const openFinder = (side) => {
    closeFinder();
    const finder = document.createElement("section");
    finder.className = "tr-finder";
    finder.innerHTML = `<div class="pc-head"><div class="pc-bar">
        <button type="button" class="pc-round" data-finder-back aria-label="Revenir">${POST_ICONS.back}</button>
        <h3>${side === "give" ? "Je propose" : "Je cherche"} <span>(${cards[side].length}/3)</span></h3>
      </div>
      <label class="tr-finder-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" maxlength="100" placeholder="Nom, numéro, extension" aria-label="${side === "give" ? "Chercher une carte à proposer" : "Chercher une carte que tu cherches"}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label></div>
      <div class="pc-results tr-finder-results" data-finder-results></div>`;
    form.prepend(finder);
    form.classList.add("is-finding");
    const scroller = form.closest("dialog") || document.scrollingElement;
    const input = finder.querySelector("input");
    const box = finder.querySelector("[data-finder-results]");
    finder.querySelector("[data-finder-back]").onclick = () => {
      closeFinder();
      container
        .querySelector(`[data-trade-side="${side}"]`)
        ?.scrollIntoView({ block: "center" });
    };
    const results = () => {
      const query = input.value.trim();
      const taken = new Set([...cards.give, ...cards.want]);
      let list = [];
      if (!query) list = suggestions[side]().filter((c) => !taken.has(c.id));
      else {
        const search = cardSearch(query);
        const collect = () => {
          for (const card of byCard.values()) {
            if (!taken.has(card.id) && search.test(card)) list.push(card);
            if (list.length >= 36) break;
          }
        };
        collect();
        if (!list.length && search.relax()) collect();
      }
      list = list.slice(0, 36);
      box.innerHTML =
        list
          .map((card) => {
            const src = avatarSource(card);
            return `<button type="button" class="pc-pick" data-trade-pick="${esc(card.id)}" aria-label="${esc(card.name)} (${esc(card.setName || "")} · ${cardNumber(card)})"><span class="pc-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span><small>${esc(card.name)}</small><small class="pc-num">${cardNumber(card)}</small></button>`;
          })
          .join("") ||
        (query ? '<p class="pc-empty">Aucune carte trouvée.</p>' : "");
      box.querySelectorAll("[data-trade-pick]").forEach(
        (b) =>
          (b.onclick = () => {
            cards[side].push(b.dataset.tradePick);
            closeFinder();
            draw(side);
            onChange();
            container
              .querySelector(`[data-trade-side="${side}"]`)
              ?.scrollIntoView({ block: "center" });
          }),
      );
    };
    let wait = 0;
    input.oninput = () => {
      clearTimeout(wait);
      wait = setTimeout(results, 120);
    };
    // « Rechercher » du clavier : on le ferme pour voir toutes les cartes.
    input.onkeydown = (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      input.blur();
    };
    results();
    scroller.scrollTop = 0;
    input.focus({ preventScroll: true });
  };
  const closeFinder = () => {
    form.querySelector(":scope > .tr-finder")?.remove();
    form.classList.remove("is-finding");
  };
  closeFinder();
  for (const side of ["give", "want"]) draw(side);
}

/* ---------- Proposer un échange à un joueur ---------- */

// player : { id, handle, displayName, avatarCardId }. preset : { give, want,
// offer } (depuis une proposition publique : ses cartes, inversées).
function openTradeProposal(player, preset = {}, done = null) {
  if (!player?.id) return;
  const cards = {
    give: [...(preset.give || [])].filter((id) => byCard.has(id)).slice(0, 3),
    want: [...(preset.want || [])].filter((id) => byCard.has(id)).slice(0, 3),
  };
  modal(`<form class="post-composer tr-composer" novalidate>
    <div class="pc-head"><div class="pc-bar">
      <button type="button" class="pc-round" data-trade-cancel aria-label="Fermer">${POST_ICONS.close}</button>
      <h2>Proposer un échange</h2>
    </div></div>
    <div class="pc-body">
      <section class="pc-tile"><div class="pc-author">${profileAvatar(player.displayName, player.avatarCardId, "small")}<b>${esc(player.displayName || "Joueur")}</b></div></section>
      <div class="tr-editor" data-trade-editor></div>
      <p class="auth-error pc-error" role="alert"></p>
    </div>
    <div class="pc-foot"><button class="pc-publish" type="submit">Envoyer la proposition</button></div>
  </form>`);
  const form = $("#modalbody .tr-composer");
  const error = form.querySelector(".pc-error");
  tradeEditor(form.querySelector("[data-trade-editor]"), cards, () => {
    error.textContent = "";
  });
  form.querySelector("[data-trade-cancel]").onclick = closeModal;
  form.onsubmit = async (event) => {
    event.preventDefault();
    error.textContent = "";
    if (!cards.give.length || !cards.want.length) {
      error.textContent = "Choisis au moins une carte de chaque côté.";
      return;
    }
    const submit = form.querySelector(".pc-publish");
    submit.disabled = true;
    try {
      const result = await Trades.act("propose", {
        to: player.id,
        give: cards.give,
        want: cards.want,
        offer: preset.offer || null,
      });
      if (!result) return;
      Trades.changed();
      Messages.loadedAt = 0;
      closeModal();
      toast(`Proposition envoyée à ${player.displayName}.`);
      if (done) done(result);
      else openConversation(result.conversationId, player);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      submit.disabled = false;
    }
  };
}

/* ---------- Avis après un échange ---------- */

function openTradeReview(trade, done = () => {}) {
  const other = trade.other || {};
  let stars = 0;
  const cards = trade.iProposed
    ? `${tradeNames(trade.give)} ⇄ ${tradeNames(trade.want)}`
    : `${tradeNames(trade.want)} ⇄ ${tradeNames(trade.give)}`;
  const root = commuSheet("", [], {
    cancel: "",
    html: `<form class="tr-review" novalidate>
      <div class="tr-review-head">${profileAvatar(other.displayName, other.avatarCardId)}<span><b>Ton échange avec ${esc(other.displayName || "")}</b><small>${esc(cards)}</small></span></div>
      <div class="tr-stars" role="radiogroup" aria-label="Ta note">${[
        1, 2, 3, 4, 5,
      ]
        .map(
          (n) =>
            `<button type="button" role="radio" aria-checked="false" data-star="${n}" aria-label="${n} étoile${n > 1 ? "s" : ""}">★</button>`,
        )
        .join("")}</div>
      <p class="tr-word" aria-live="polite"></p>
      <textarea name="text" rows="3" maxlength="300" aria-label="Ton avis" placeholder="Ton avis (envoi rapide, carte bien protégée…)"></textarea>
      <p class="auth-error" role="alert"></p>
      <button type="submit" class="cm-button white wide" disabled>Publier mon avis</button>
      <button type="button" class="cm-button wide" data-review-later>Plus tard</button>
    </form>`,
  });
  const form = root.querySelector(".tr-review");
  const submit = form.querySelector('button[type="submit"]');
  const error = form.querySelector(".auth-error");
  const draw = () => {
    form.querySelectorAll("[data-star]").forEach((b) => {
      const on = Number(b.dataset.star) <= stars;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(Number(b.dataset.star) === stars));
    });
    form.querySelector(".tr-word").textContent = TRADE_WORDS[stars];
    submit.disabled = !stars;
  };
  form.querySelectorAll("[data-star]").forEach(
    (b) =>
      (b.onclick = () => {
        stars = Number(b.dataset.star);
        error.textContent = "";
        draw();
      }),
  );
  form.querySelector("[data-review-later]").onclick = closeModal;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!stars) return;
    submit.disabled = true;
    try {
      const result = await Trades.act("review", {
        id: trade.id,
        stars,
        text: form.elements.text.value,
      });
      if (!result) return (submit.disabled = false);
      trade.myStars = stars;
      Trades.changed();
      TradeReviews.cache.delete(other.id);
      closeModal();
      toast("Merci pour ton avis !");
      done();
    } catch (e) {
      error.textContent = e.message;
      submit.disabled = false;
    }
  };
}

/* ---------- Profil : note et onglet Avis ---------- */

const TradeReviews = {
  cache: new Map(), // id du joueur → promesse { rating, items, next }
  load(id) {
    if (!this.cache.has(id))
      this.cache.set(
        id,
        Trades.get("/reviews/" + encodeURIComponent(id)).catch((e) => {
          this.cache.delete(id);
          throw e;
        }),
      );
    return this.cache.get(id);
  },
};

const tradeAverage = (value) =>
  value == null ? "–" : Number(value).toFixed(1).replace(".", ",");

// Pastille « ★ 4,9 · 23 avis » sous la bio (« ★ – · 0 avis » sans avis,
// comme la maquette).
function drawTradeRating(button, playerId, open) {
  if (!button) return;
  TradeReviews.load(playerId)
    .then(({ rating }) => {
      if (!button.isConnected) return;
      const count = rating?.count || 0;
      const average = tradeAverage(count ? rating.average : null);
      button.innerHTML = `<b>★ ${average}</b><span>· ${count} avis</span>`;
      button.setAttribute(
        "aria-label",
        count ? `Note ${average} sur 5, ${count} avis` : "Pas encore d’avis",
      );
      button.hidden = false;
      button.onclick = open;
    })
    .catch(() => {});
}

function drawPlayerReviews(panel, p) {
  panel.innerHTML =
    '<span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span>';
  TradeReviews.load(p.id)
    .then(({ rating, items }) => {
      if (!panel.isConnected) return;
      const total = rating.count || 0;
      const bars = rating.bars
        .map(
          (n, i) =>
            `<span class="tr-bar"><b>${5 - i}</b><span><i style="width:${total ? Math.round((100 * n) / total) : 0}%"></i></span></span>`,
        )
        .join("");
      panel.innerHTML = `<div class="cm-tile tr-score">
        <span class="tr-average"><b>${tradeAverage(rating.average)}</b><span aria-hidden="true">${tradeStars(Math.round(rating.average || 0))}</span></span>
        <span class="tr-bars">${bars}<small>${total} avis après échange</small></span>
      </div>
      ${
        items.length
          ? items
              .map(
                (r) => `<article class="cm-tile tr-review-item">
        <div class="tr-head">${tradeAuthor(r.author, r.createdAt)}<span class="tr-given" aria-label="${r.stars} étoiles sur 5">${tradeStars(r.stars)}</span>${r.id && r.author?.id !== Account.user?.id ? tradeMoreButton("Options de l’avis") : ""}</div>
        <small class="tr-swap">${esc(tradeNames(r.give))} ⇄ ${esc(tradeNames(r.want))}</small>
        ${r.body ? `<p class="tr-text">${esc(r.body)}</p>` : ""}
      </article>`,
              )
              .join("")
          : '<p class="cm-empty">Pas encore d’avis.</p>'
      }`;
      panel
        .querySelectorAll("[data-trade-player]")
        .forEach((b) => (b.onclick = () => openPlayer(b.dataset.tradePlayer)));
      panel.querySelectorAll("[data-trade-options]").forEach((b, i) => {
        const r = items.filter(
          (x) => x.id && x.author?.id !== Account.user?.id,
        )[i];
        if (r)
          b.onclick = () =>
            tradeOthersMenu(
              r.author,
              { kind: "trade_review", id: r.id },
              () => {
                TradeReviews.cache.delete(p.id);
                drawPlayerReviews(panel, p);
              },
            );
      });
    })
    .catch((e) => {
      if (panel.isConnected)
        panel.innerHTML = `<p class="cm-empty">${esc(e.message)}</p>`;
    });
}

/* ---------- Dans une conversation ---------- */

// Échanges avec l'autre joueur : la bulle qui porte une proposition devient
// une carte « Proposition d'échange ».
async function loadConversationTrades(cur) {
  const id = cur?.player?.id;
  if (!id) return;
  try {
    const { trades } = await Trades.get("/with/" + encodeURIComponent(id));
    cur.trades = new Map(
      trades.filter((t) => t.messageId).map((t) => [t.messageId, t]),
    );
  } catch {
    /* sans les échanges, les messages restent lisibles */
  }
}

function tradeBubble(t) {
  return `<div class="tr-bubble" data-trade="${esc(t.id)}">
    <span class="tr-label">PROPOSITION D’ÉCHANGE</span>
    ${tradeSides(t.give, t.want, t.iProposed ? "TU PROPOSES" : "PROPOSE", t.iProposed ? "TU CHERCHES" : "CHERCHE")}
    <p class="tr-status">${esc(tradeState(t))}</p>
    ${tradeButtons(t, false)}
  </div>`;
}

function bindTradeBubbles(root, cur) {
  if (!cur?.trades) return;
  const byId = new Map([...cur.trades.values()].map((t) => [t.id, t]));
  root.querySelectorAll(".tr-bubble[data-trade]").forEach((box) => {
    const trade = byId.get(box.dataset.trade);
    if (trade)
      bindTradeButtons(box, trade, async () => {
        Messages.loadedAt = 0;
        await loadConversation();
        await loadConversationTrades(Messages.current);
        drawConversation(true);
      });
  });
}

// ＋ de la barre d'écriture : joindre une carte ou proposer un échange.
function chatPlusMenu(cur) {
  commuSheet("", [
    { icon: "🃏", label: "Joindre une carte", run: () => pickMessageCard() },
    ...(cur?.player?.id
      ? [
          {
            icon: "⇄",
            label: "Proposer un échange",
            run: () =>
              openTradeProposal(cur.player, {}, async () => {
                await loadConversation();
                await loadConversationTrades(Messages.current);
                drawConversation(true);
              }),
          },
        ]
      : []),
  ]);
}
