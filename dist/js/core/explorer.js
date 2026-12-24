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
    return `<form class="explorer-search" role="search" aria-label="Explorer l’Espace Commu">
      <label class="cm-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input id="explorer-query" type="search" name="q" maxlength="70" value="${esc(this.query)}" placeholder="Joueurs, #hashtags, cartes…" aria-label="Chercher dans l’Espace Commu" autocomplete="off"></label>
    </form>
    <div class="explorer-feedback"></div>
    <div class="explorer-results"></div>`;
  },
  bind(root) {
    bindExplorerSearch(root);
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

function explorerSection(title, items, aside = "", name = "") {
  if (!items) return "";
  return `<section class="explorer-section ${name}">
    <h2 class="cm-section">${title}${aside ? `<small>${aside}</small>` : ""}</h2>
    ${items}
  </section>`;
}

// Tendances : des pastilles qu'on fait défiler.
function explorerTags(items) {
  if (!items.length) return "";
  return `<div class="cm-rail">${items
    .map(
      ({ tag, count }) =>
        `<button type="button" class="cm-tile cm-tag" data-explorer-tag="${esc(tag)}"><b>#${esc(tag)}</b><small>${count} publication${count === 1 ? "" : "s"}</small></button>`,
    )
    .join("")}</div>`;
}

// Cartes du moment : les cartes les plus partagées, numérotées.
function explorerCards(items, ranked = true) {
  const cards = items.flatMap(({ cardId, count }) => {
    const card = byCard.get(cardId);
    return card ? [{ card, count }] : [];
  });
  if (!cards.length) return "";
  return `<div class="cm-rail">${cards
    .map(({ card, count }, i) => {
      const src = avatarSource(card);
      return `<button type="button" class="cm-tile cm-moment" data-explorer-card="${esc(card.id)}">
        ${ranked ? `<i class="cm-rank">#${i + 1}</i>` : ""}
        <span class="cm-moment-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span>
        <b>${esc(card.name)}</b>
        <small>${typeof count === "number" ? `${count} post${count === 1 ? "" : "s"}` : esc(card.setName)}</small>
      </button>`;
    })
    .join("")}</div>`;
}

// Posts populaires : une mosaïque (la première en grand).
function explorerCatches(items) {
  if (!items.length) return "";
  return `<div class="cm-mosaic">${items
    .slice(0, 7)
    .map((post) => {
      const card = byCard.get(post.highlightCardId || post.cards[0]);
      const src =
        avatarSource(card) ||
        (post.photoCount
          ? POSTS_API + "/" + encodeURIComponent(post.id) + "/photo/1"
          : "");
      const title =
        card?.name ||
        (post.kind === "booster" ? "Ouverture de booster" : "Publication");
      return `<button type="button" class="cm-mosaic-item" data-explorer-post="${esc(post.id)}" aria-label="${esc(title)}, de ${esc(post.author.displayName)}">
        ${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : `<span>${esc(title)}</span>`}
        ${post.likes ? `<small>♥ ${post.likes}</small>` : ""}
      </button>`;
    })
    .join("")}</div>`;
}

// Joueurs : une ligne de verre, « Suivre » à droite.
function explorerCollectors(items, interests = true, follow = true) {
  if (!items.length) return "";
  return `<ul class="cm-list">${items
    .map((player) => {
      const grail = interests ? byCard.get(player.grailCardId) : null;
      const note =
        interests && player.favoritePokemon
          ? "Aime " + esc(player.favoritePokemon)
          : grail
            ? "Cherche " + esc(grail.name)
            : "";
      const me = player.id === Account.user.id;
      return `<li class="cm-row cm-player-row">
        <button type="button" class="cm-player-link" data-explorer-player="${esc(player.handle)}" aria-label="Voir le profil de ${esc(player.displayName)}">
          ${profileAvatar(player.displayName, player.avatarCardId, "small")}
          <span class="cm-player-name"><b>${esc(player.displayName)}</b><small>@${esc(player.handle)}${note ? " · " + note : ""}</small></span>
        </button>
        ${me || !follow ? "" : `<span class="cm-player-actions"><button type="button" class="cm-button white small" data-explorer-follow="${esc(player.id)}" aria-pressed="false">Suivre</button></span>`}
      </li>`;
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

  // Au centre les cartes et les publications ; à côté (dessous sur téléphone)
  // les hashtags et les joueurs. Une rubrique sans résultat ne s'affiche pas.
  function draw(center, side) {
    const block = (name, html) =>
      html ? `<div class="explorer-${name}">${html}</div>` : "";
    results.innerHTML = block("centre", center) + block("cote", side);
  }

  async function find(query, current) {
    const first = query.charAt(0);
    const cards =
      query && first !== "#" && first !== "@"
        ? explorerSection(
            "Cartes",
            explorerCards(explorerCatalogue(query), false),
          )
        : "";
    draw(cards, "");
    if (query === "#" || query === "@") return status.replaceChildren();
    // Les cartes sont déjà là : le reste arrive sans faire bouger la page.
    if (cards) status.replaceChildren();
    else message("Chargement…");
    try {
      const [data, trainers] = query
        ? [await explorerRead("/search", { q: query }), null]
        : await Promise.all([
            explorerRead(),
            explorerRead("/dresseurs").catch(() => ({ collectors: [] })),
          ]);
      if (!results.isConnected || current !== request) return;
      status.replaceChildren();
      posts = data.catches || [];
      players = [...data.collectors, ...(trainers?.collectors || [])];
      if (query)
        draw(
          cards,
          explorerSection(
            "Hashtags",
            first === "@" ? "" : explorerTags(data.hashtags),
          ) +
            explorerSection(
              "Joueurs",
              first === "#" ? "" : explorerCollectors(data.collectors),
            ),
        );
      else
        draw(
          explorerSection(
            "✨ Cartes du moment",
            explorerCards(data.cards),
            "les plus partagées",
          ) +
            explorerSection(
              "❤️ Posts populaires",
              explorerCatches(data.catches),
            ),
          explorerSection(
            "🔥 Tendances",
            explorerTags(data.hashtags),
            "cette semaine",
            "tendances",
          ) +
            explorerSection(
              "👋 Dresseurs à suivre",
              explorerCollectors(trainers.collectors, false),
            ) +
            explorerSection(
              "Suggestions pour toi",
              explorerCollectors(data.collectors),
            ),
        );
      if (!results.firstElementChild)
        results.innerHTML = `<p class="cm-empty">${query ? "Aucun résultat." : "Rien à découvrir pour l’instant."}</p>`;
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
      explorerPost,
      explorerPlayer,
      explorerTag,
      explorerFollow,
    } = button.dataset;
    const reload = () => results.isConnected && schedule(false);
    if (explorerCard) openExplorerCard(explorerCard, reload);
    if (explorerPlayer) openPlayer(explorerPlayer);
    if (explorerFollow) {
      const following = button.getAttribute("aria-pressed") === "true";
      const player = players.find((item) => item.id === explorerFollow);
      button.disabled = true;
      Players.act(following ? "unfollow" : "follow", { id: explorerFollow })
        .then((result) => {
          if (!result) return;
          for (const twin of results.querySelectorAll(
            `[data-explorer-follow="${CSS.escape(explorerFollow)}"]`,
          )) {
            twin.setAttribute("aria-pressed", String(result.following));
            twin.textContent = result.following ? "Suivi ✓" : "Suivre";
          }
          if (result.following && player)
            toast(`Tu suis ${player.displayName}.`);
        })
        .catch((e) => toast(e.message, "warning"))
        .finally(() => (button.disabled = false));
    }
    if (explorerPost || explorerTag)
      openCommunity("fil", "all", {
        ...(explorerPost ? { id: explorerPost } : { tag: explorerTag }),
        fromExplorer: true,
      });
  };
  schedule(false);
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
    <p class="note"><b>${esc(card.name)}</b> · ${japaneseFlag(card)}${esc(card.setName)} · ${cardNumber(card)}</p>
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
      explorerCollectors(collectors, false, false) ||
      '<p class="cm-empty" role="status">Personne pour l’instant.</p>';
    for (const player of list.querySelectorAll("[data-explorer-player]"))
      player.onclick = () => {
        closeModal();
        openPlayer(player.dataset.explorerPlayer);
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
