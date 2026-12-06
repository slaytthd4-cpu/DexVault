/** Explorer dans la Communauté (docs/COMMUNAUTE.md). */
const EXPLORER_API = "/api/community/explore";

async function explorerRead(path = "", params) {
  const response = await fetch(
    EXPLORER_API + path + (params ? "?" + new URLSearchParams(params) : ""),
    {
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(data.error || "Explorer est momentanément indisponible.");
  return data;
}

const Explorer = {
  query: "",
  html() {
    return `<form class="explorer-search" role="search" aria-label="Explorer la communauté">
      <label for="explorer-query">Rechercher</label>
      <input id="explorer-query" type="search" name="q" maxlength="70" value="${esc(this.query)}" placeholder="Une carte, un #hashtag, un @pseudo" autocomplete="off">
    </form>
    <details class="explorer-preferences">
      <summary>Partage de mes doubles <small data-explorer-sharing-state aria-live="polite"></small></summary>
      <p class="note" id="explorer-doubles-visibility">Les joueurs qui peuvent voir ton profil peuvent trouver ton nom quand ils recherchent une carte que tu as en double. Seule la présence d’un double est indiquée. Ta collection peut rester privée.</p>
      <label for="explorer-share-doubles"><input id="explorer-share-doubles" type="checkbox" disabled aria-describedby="explorer-doubles-visibility"> <b>Partager mes doubles</b></label>
      <div class="explorer-preference-status"></div>
    </details>
    <div class="explorer-feedback"></div>
    <div class="explorer-results"></div>`;
  },
  bind(root) {
    bindExplorerSearch(root);
    bindExplorerPreferences(root);
  },
};

function explorerCatalogue(query) {
  query = query.trim();
  if (!query || /^[#@]/.test(query)) return [];
  const search = cardSearch(query);
  function collect() {
    const cards = [];
    for (const card of byCard.values()) {
      if (search.test(card)) cards.push({ cardId: card.id });
      if (cards.length === 12) break;
    }
    return cards;
  }
  const exact = collect();
  return exact.length || !search.relax() ? exact : collect();
}

function explorerSection(title, items, empty) {
  return `<section class="explorer-section">
    <h2>${title}</h2>
    ${items || `<p class="note">${empty}</p>`}
  </section>`;
}

function explorerTags(items) {
  if (!items.length) return "";
  return `<ul class="explorer-tags">${items
    .map(
      ({ tag, count }) => `
    <li><button type="button" class="secondary" data-explorer-tag="${esc(tag)}">#${esc(tag)}
      <small aria-label="${count} publication${count === 1 ? "" : "s"}">${esc(count)}</small>
    </button></li>`,
    )
    .join("")}</ul>`;
}

function explorerCards(items) {
  const rows = items.flatMap(({ cardId, count }) => {
    const card = byCard.get(cardId);
    if (!card) return [];
    const src = avatarSource(card);
    return `<li class="explorer-card-row">
      <button type="button" class="explorer-item" data-explorer-card="${esc(card.id)}">
        ${src ? `<img class="explorer-card-thumb" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
        <span><b>${esc(card.name)}</b><small>${esc(card.setName)} · ${cardNumber(card)}</small>
        ${typeof count === "number" ? `<small>${count} publication${count === 1 ? "" : "s"}</small>` : ""}</span>
      </button>
      <button type="button" class="secondary explorer-card-doubles" data-explorer-doubles="${esc(card.id)}" aria-label="Qui a ${esc(card.name)} en double ?">Qui l’a en double&nbsp;?</button>
    </li>`;
  });
  return rows.length ? `<ul class="explorer-list">${rows.join("")}</ul>` : "";
}

function explorerCatches(items) {
  if (!items.length) return "";
  return `<ul class="explorer-list">${items
    .map((post) => {
      const card = byCard.get(post.highlightCardId || post.cards[0]);
      const src =
        avatarSource(card) ||
        (post.photoCount
          ? POSTS_API + "/" + encodeURIComponent(post.id) + "/photo/1"
          : "");
      const title =
        card?.name ||
        (post.kind === "booster" ? "Ouverture de booster" : "Photo de carte");
      return `<li class="explorer-result-row"><button type="button" class="explorer-item" data-explorer-post="${esc(post.id)}">
      ${src ? `<img class="explorer-card-thumb" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
      <span><b>${esc(title)}</b><small>${esc(post.author.displayName)} · ${communityAgo(post.createdAt)}</small>
      ${post.body ? `<small class="explorer-excerpt">${esc(post.body)}</small>` : ""}</span>
    </button><button type="button" class="community-more explorer-menu" data-explorer-post-menu="${esc(post.id)}" aria-label="Options de la publication">⋯</button></li>`;
    })
    .join("")}</ul>`;
}

function explorerCollectors(items, interests = true) {
  if (!items.length) return "";
  return `<ul class="explorer-list">${items
    .map((player) => {
      const grail = interests ? byCard.get(player.grailCardId) : null;
      return `<li class="explorer-result-row"><button type="button" class="explorer-item" data-explorer-player="${esc(player.handle)}">
      ${profileAvatar(player.displayName, player.avatarCardId, "small")}
      <span><b>${esc(player.displayName)}</b><small>@${esc(player.handle)}</small>
      ${interests && player.favoritePokemon ? `<small>Pokémon préféré · ${esc(player.favoritePokemon)}</small>` : ""}
      ${grail ? `<small>Carte Graal · ${esc(grail.name)}</small>` : ""}</span>
    </button>${
      player.id !== Account.user.id
        ? `<button type="button" class="community-more explorer-menu" data-explorer-player-menu="${esc(player.id)}" aria-label="Options du profil de ${esc(player.displayName)}">⋯</button>`
        : ""
    }</li>`;
    })
    .join("")}</ul>`;
}

function bindExplorerSearch(root) {
  const form = root.querySelector(".explorer-search");
  const input = form.elements.q;
  const results = root.querySelector(".explorer-results");
  const status = root.querySelector(".explorer-feedback");
  let request = 0;
  let timer;
  let posts = [];
  let players = [];

  function message(text, retry = false) {
    const note = document.createElement("p");
    note.className = "note";
    note.setAttribute("role", "status");
    note.textContent = text;
    status.replaceChildren(note);
    if (!retry) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.textContent = "Réessayer";
    button.onclick = () => schedule(false);
    status.append(button);
  }

  async function find(query, current) {
    const cards = query ? explorerCatalogue(query) : [];
    const first = query.charAt(0);
    const cardSection =
      query && first !== "#" && first !== "@"
        ? explorerSection(
            "Cartes",
            explorerCards(cards),
            "Aucune carte trouvée.",
          )
        : "";
    results.innerHTML = cardSection;
    if (query === "#" || query === "@") {
      message(
        query === "#"
          ? "Saisis le début d’un hashtag."
          : "Saisis le début d’un pseudo.",
      );
      return;
    }
    message("Chargement…");
    try {
      const data = query
        ? await explorerRead("/search", { q: query })
        : await explorerRead();
      if (!results.isConnected || current !== request) return;
      status.replaceChildren();
      posts = data.catches || [];
      players = data.collectors;
      results.innerHTML = query
        ? cardSection +
          (first !== "@"
            ? explorerSection(
                "Hashtags",
                explorerTags(data.hashtags),
                "Aucun hashtag trouvé.",
              )
            : "") +
          (first !== "#"
            ? explorerSection(
                "Joueurs",
                explorerCollectors(data.collectors),
                "Aucun joueur trouvé.",
              )
            : "")
        : explorerSection(
            "Hashtags du moment",
            explorerTags(data.hashtags),
            "Aucun hashtag récent.",
          ) +
          explorerSection(
            "Cartes tendance",
            explorerCards(data.cards),
            "Aucune carte tendance pour le moment.",
          ) +
          explorerSection(
            "Belles prises du jour",
            explorerCatches(data.catches),
            "Aucune prise à découvrir aujourd’hui.",
          ) +
          explorerSection(
            "Collectionneurs comme toi",
            explorerCollectors(data.collectors),
            "Aucun collectionneur avec des goûts en commun pour le moment.",
          );
    } catch (e) {
      if (results.isConnected && current === request) message(e.message, true);
    }
  }

  function schedule(debounce) {
    clearTimeout(timer);
    Explorer.query = input.value;
    const current = ++request;
    const query = input.value.trim();
    if (debounce)
      timer = setTimeout(
        () => results.isConnected && find(query, current),
        270,
      );
    else find(query, current);
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    schedule(false);
  };
  input.oninput = () => schedule(true);
  results.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const {
      explorerCard,
      explorerDoubles,
      explorerPost,
      explorerPlayer,
      explorerTag,
      explorerPostMenu,
      explorerPlayerMenu,
    } = button.dataset;
    const reload = () => results.isConnected && schedule(false);
    if (explorerCard) openExplorerCard(explorerCard, reload);
    if (explorerDoubles)
      openExplorerDoubles(byCard.get(explorerDoubles), reload);
    if (explorerPlayer) openPlayer(explorerPlayer);
    if (explorerPostMenu) {
      const post = posts.find((item) => item.id === explorerPostMenu);
      if (post) openPostMenu(post, "post", reload);
    }
    if (explorerPlayerMenu) {
      const player = players.find((item) => item.id === explorerPlayerMenu);
      if (player) playerMenu(player, reload);
    }
    if (explorerPost || explorerTag)
      openCommunity("fil", "all", {
        ...(explorerPost ? { id: explorerPost } : { tag: explorerTag }),
        fromExplorer: true,
      });
  };
  schedule(false);
}

function bindExplorerPreferences(root) {
  const input = root.querySelector("#explorer-share-doubles");
  const state = root.querySelector("[data-explorer-sharing-state]");
  const status = root.querySelector(".explorer-preference-status");
  let saved = false;
  const showSaved = () => {
    input.checked = saved;
    state.textContent = saved ? "Activé" : "Désactivé";
  };
  async function load() {
    input.disabled = true;
    status.textContent = "";
    state.textContent = "…";
    try {
      const result = await explorerRead("/preferences");
      saved = result.shareDoubles === true;
      showSaved();
      input.disabled = false;
    } catch {
      state.textContent = "Indisponible";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "secondary";
      retry.textContent = "Recharger le réglage de partage";
      retry.onclick = load;
      status.append(retry);
    }
  }
  input.onchange = async () => {
    const requested = input.checked;
    input.disabled = true;
    try {
      const result = await Community.act("explore/preferences", {
        shareDoubles: requested,
      });
      if (!result) return;
      saved = result.shareDoubles === true;
      toast(
        saved
          ? "Partage des doubles activé."
          : "Partage des doubles désactivé.",
      );
    } catch (e) {
      toast(e.message, "warning");
    } finally {
      showSaved();
      input.disabled = false;
    }
  };
  load();
}

function openExplorerCard(cardId, refresh) {
  cardDetail(cardId, undefined, "Collection", null, (card) => ({
    compact: true,
    html: '<button type="button" class="secondary" data-explorer-detail-doubles>Qui l’a en double&nbsp;?</button>',
    bind() {
      $("[data-explorer-detail-doubles]").onclick = () =>
        openExplorerDoubles(card, refresh, () =>
          openExplorerCard(card.id, refresh),
        );
    },
  }));
}

async function openExplorerDoubles(card, refresh, onBack = null) {
  if (!card) return;
  modal(
    `<div class="auth-panel explorer-doubles">
    <h2>Qui l’a en double&nbsp;?</h2>
    <p class="note"><b>${esc(card.name)}</b> · ${esc(card.setName)} · ${cardNumber(card)}</p>
    <div data-explorer-doubles-list><p class="note" role="status">Recherche des joueurs…</p></div>
    ${onBack ? '<button type="button" class="secondary" data-explorer-doubles-back>← Fiche de la carte</button>' : ""}
  </div>`,
    onBack,
  );
  const list = $("[data-explorer-doubles-list]");
  if (onBack) $("[data-explorer-doubles-back]").onclick = onBack;
  try {
    const { collectors } = await explorerRead("/doubles", { card: card.id });
    if (!list.isConnected || !$("#modal").open) return;
    list.innerHTML =
      explorerCollectors(collectors, false) ||
      '<p class="note" role="status">Aucun joueur ne partage de double visible pour cette carte.</p>';
    for (const player of list.querySelectorAll("[data-explorer-player]"))
      player.onclick = () => {
        closeModal();
        openPlayer(player.dataset.explorerPlayer);
      };
    for (const button of list.querySelectorAll("[data-explorer-player-menu]"))
      button.onclick = () => {
        const player = collectors.find(
          (item) => item.id === button.dataset.explorerPlayerMenu,
        );
        if (player)
          playerMenu(player, () => {
            refresh();
            openExplorerDoubles(card, refresh, onBack);
          });
      };
  } catch (e) {
    if (!list.isConnected || !$("#modal").open) return;
    const note = list.querySelector("p");
    note.textContent = e.message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "secondary";
    retry.textContent = "Réessayer";
    retry.onclick = () => openExplorerDoubles(card, refresh, onBack);
    list.append(retry);
  }
}
