/**
 * Recherche de cartes de l'Espace Commu, la même partout : Publier (Cartes
 * et Échange), Proposer un échange, Nouvelle annonce du Marché, Joindre une
 * carte dans une conversation, Vitrine du profil.
 *
 * Elle prend toute la fenêtre (le reste est caché le temps de chercher) :
 * en-tête en verre avec ‹ pour revenir, champ collé en haut, puis les cartes
 * juste dessous, 4 par rangée, pour rester au-dessus du clavier du téléphone.
 * Toucher une carte la choisit et revient à l'écran d'avant. Faire défiler
 * les cartes ou appuyer sur « Rechercher » ferme le clavier.
 * Styles : css/recherche-cartes.css.
 */

const CARD_FINDER_ICONS = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  search:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  clear:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>',
};

// Cartes trouvées pour une recherche, les plus proches du nom tapé d'abord
// (« lucario » montre Lucario avant Méga-Lucario).
function cardFinderMatches(query, { cards = null, skip, limit, lang = "" }) {
  const search = cardSearch(query);
  const found = [];
  const collect = () => {
    for (const card of cards || byCard.values()) {
      if (inLang(card, lang) && !skip.has(card.id) && search.test(card))
        found.push(card);
      if (found.length >= 400) break;
    }
  };
  collect();
  if (!found.length) search.relax() && collect();
  const typed = norm(search.fuzzy ? search.suggestion : query).trim();
  const rank = (card) => {
    const name = norm(card.name);
    if (name === typed) return 0;
    if (name.startsWith(typed + " ") || name.startsWith(typed)) return 1;
    return 2;
  };
  return {
    list: found
      .map((card, i) => ({ card, i, r: rank(card) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .slice(0, limit)
      .map((x) => x.card),
    // Faute de frappe corrigée : ce qu'on a cherché à la place.
    suggestion: search.fuzzy && found.length ? search.suggestion : "",
  };
}

/**
 * Ouvre la recherche dans `host` (la fenêtre : .post-composer ou le
 * formulaire du profil). Options :
 *  - title, count : titre de l'en-tête et compteur à côté (« (1/3) ») ;
 *  - label, placeholder : textes du champ ;
 *  - cards : liste où chercher (ex. ses propres cartes) ; sinon tout le
 *    catalogue ;
 *  - suggest() : cartes montrées quand le champ est vide ;
 *  - exclude() : identifiants à ne pas proposer (déjà choisis) ;
 *  - onPick(id) : carte choisie ; onBack() : retour sans choisir.
 * Rend { close }.
 */
function openCardFinder(host, options) {
  const {
    title = "Choisir une carte",
    count = "",
    label = "Chercher une carte",
    placeholder = "Nom, numéro, extension",
    cards = null,
    suggest = () => [],
    exclude = () => [],
    onPick = () => {},
    onBack = () => {},
    limit = 48,
  } = options;
  closeCardFinder(host);
  const finder = document.createElement("section");
  finder.className = "cf-finder";
  finder.setAttribute("aria-label", title);
  finder.innerHTML = `<div class="cf-head">
      <div class="cf-bar">
        <button type="button" class="cf-round" data-cf-back aria-label="Revenir">${CARD_FINDER_ICONS.back}</button>
        <h3>${esc(title)}${count ? ` <span>${esc(count)}</span>` : ""}</h3>
      </div>
      <label class="cf-search"><span class="cf-search-icon" aria-hidden="true">${CARD_FINDER_ICONS.search}</span><input type="search" maxlength="100" placeholder="${esc(placeholder)}" aria-label="${esc(label)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="cf-clear" data-cf-clear aria-label="Effacer" hidden>${CARD_FINDER_ICONS.clear}</button></label>
    </div>
    ${cards ? "" : langSwitch(catalogLang)}
    <p class="cf-hint" data-cf-hint hidden></p>
    <div class="cf-results" data-cf-results></div>`;
  host.prepend(finder);
  host.classList.add("is-finding");
  const scroller =
    host.closest(".profile-editor-content") ||
    host.closest("dialog") ||
    document.scrollingElement;
  const input = finder.querySelector("input");
  const clear = finder.querySelector("[data-cf-clear]");
  const hint = finder.querySelector("[data-cf-hint]");
  const box = finder.querySelector("[data-cf-results]");
  // Tout le catalogue : une langue à la fois, comme la page Catalogue.
  let lang = catalogLang;
  const langs = finder.querySelectorAll("[data-lang]");
  langs.forEach(
    (button) =>
      (button.onclick = () => {
        lang = button.dataset.lang;
        langs.forEach((b) =>
          b.setAttribute("aria-pressed", String(b === button)),
        );
        draw();
      }),
  );
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    finder.remove();
    host.classList.remove("is-finding");
  };
  finder.querySelector("[data-cf-back]").onclick = () => {
    close();
    onBack();
  };
  const draw = () => {
    const query = input.value.trim();
    clear.hidden = !input.value;
    const skip = new Set(exclude());
    let list;
    hint.hidden = true;
    if (!query) list = suggest().filter((card) => card && !skip.has(card.id));
    else {
      const found = cardFinderMatches(query, {
        cards,
        skip,
        limit,
        lang: cards ? "" : lang,
      });
      list = found.list;
      if (found.suggestion) {
        hint.textContent = `Résultats pour « ${found.suggestion} »`;
        hint.hidden = false;
      }
    }
    list = list.slice(0, limit);
    box.innerHTML =
      list
        .map((card) => {
          const src = avatarSource(card);
          return `<button type="button" class="cf-pick" data-cf-pick="${esc(card.id)}" aria-label="${esc(card.name)} (${esc(card.setName || "")} · ${cardNumber(card)})"><span class="cf-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : `<b>${esc(card.name)}</b>`}</span><small>${esc(card.name)}</small><small class="cf-num">${japaneseFlag(card)}${cardNumber(card)}</small></button>`;
        })
        .join("") ||
      (query ? '<p class="cf-empty">Aucune carte trouvée.</p>' : "");
    box.scrollTop = 0;
  };
  box.onclick = (event) => {
    const button = event.target.closest("[data-cf-pick]");
    if (!button) return;
    close();
    onPick(button.dataset.cfPick);
  };
  let wait = 0;
  input.oninput = () => {
    clearTimeout(wait);
    clear.hidden = !input.value;
    wait = setTimeout(draw, 120);
  };
  clear.onclick = () => {
    input.value = "";
    draw();
    input.focus({ preventScroll: true });
  };
  // « Rechercher » du clavier : on le ferme pour voir toutes les cartes.
  input.onkeydown = (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    input.blur();
  };
  // Faire glisser les cartes du doigt ferme aussi le clavier.
  box.addEventListener(
    "touchmove",
    () => {
      if (document.activeElement === input) input.blur();
    },
    { passive: true },
  );
  draw();
  scroller.scrollTop = 0;
  input.focus({ preventScroll: true });
  return { close };
}

function closeCardFinder(host) {
  host.querySelector(":scope > .cf-finder")?.remove();
  host.classList.remove("is-finding");
}

/**
 * La même recherche dans sa propre fenêtre (Joindre une carte d'une
 * conversation, Gérer ma vitrine) : ‹ ferme la fenêtre, sauf `onBack`.
 */
function openCardFinderWindow(options) {
  modal(`<div class="post-composer cf-window"></div>`);
  const host = $("#modalbody .cf-window");
  return openCardFinder(host, {
    ...options,
    onBack: options.onBack || closeModal,
  });
}

// Ses propres cartes, les plus en vogue d'abord : suggestions par défaut.
function cardFinderOwned() {
  return [
    ...new Set(state.cards.map((r) => r.cardId).filter((id) => byCard.has(id))),
  ]
    .map((id) => byCard.get(id))
    .sort((a, b) => (cardTrend(b.id) ?? -1) - (cardTrend(a.id) ?? -1));
}
