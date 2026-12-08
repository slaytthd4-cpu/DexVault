/** Publications de la Communauté (docs/COMMUNAUTE.md). */
const POSTS_API = "/api/community/posts";
const POST_KINDS = [
  ["text", "Texte"],
  ["catch", "Ma prise"],
  ["booster", "Ouverture de booster"],
  ["poll", "Sondage"],
];
const POST_TAG =
  /(^|[^\p{L}\p{M}\p{N}_])#([\p{L}\p{M}\p{N}_]{1,40})(?![\p{L}\p{M}\p{N}_])/gu;

async function postsRequest(path, body) {
  if (body && !Offline.canWrite()) return null;
  const response = await fetch(POSTS_API + path, {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(body?.photos?.length ? 45000 : 15000),
    ...(body && {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": Account.csrf,
      },
      body: JSON.stringify(body),
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
  return result;
}

const Posts = {
  feedHtml({ id, tag, fromExplorer }) {
    return `
      <div class="posts-toolbar">
        ${id || tag ? `<button type="button" class="secondary" data-posts-back>← ${fromExplorer ? "Explorer" : "Le fil"}</button>` : ""}
        <h2>${id ? "Publication" : tag ? "#" + esc(tag) : "Publications"}</h2>
        <button type="button" class="primary" data-posts-compose>Publier</button>
      </div>
      <div class="posts-results" data-posts-feed></div>`;
  },
  bindFeed(root, filter) {
    const host = root.querySelector("[data-posts-feed]");
    const reload = () => mountPosts(host, filter);
    root.querySelector("[data-posts-compose]").onclick = () =>
      openPostComposer(() => {
        if (page !== "Communauté" || !host.isConnected) return;
        if (filter.scope !== "all" || filter.tag || filter.id)
          return openCommunity();
        reload();
      });
    const back = root.querySelector("[data-posts-back]");
    if (back)
      back.onclick = () =>
        openCommunity(filter.fromExplorer ? "explorer" : "fil");
    reload();
  },
  profileHtml(id) {
    return `<details class="posts-profile" data-posts-profile="${esc(id)}">
      <summary>Publications</summary><div class="posts-results" data-posts-profile-feed></div>
    </details>`;
  },
  bindProfile(id, root) {
    const section = root.querySelector("[data-posts-profile]");
    if (!section || section.dataset.postsProfile !== id) return;
    section.ontoggle = () => {
      if (section.open)
        mountPosts(section.querySelector("[data-posts-profile-feed]"), {
          scope: "author",
          author: id,
        });
    };
  },
  openReport(target, refresh) {
    openPostReport(target, refresh);
  },
};

function mountPosts(host, filter) {
  if (!host.isConnected) return;
  const output = document.createElement("div");
  output.className = "posts-output";
  host.replaceChildren(output);
  const list = document.createElement("div");
  list.className = "posts-list";
  const status = document.createElement("p");
  status.className = "note posts-status";
  status.setAttribute("role", "status");
  const more = document.createElement("button");
  more.type = "button";
  more.className = "secondary posts-more";
  more.textContent = "Voir plus";
  more.hidden = true;
  output.append(list, status, more);
  const reload = () => mountPosts(host, filter);
  const query = new URLSearchParams({ scope: filter.scope });
  if (filter.author) query.set("author", filter.author);
  if (filter.tag) query.set("tag", filter.tag);

  const read = async (before) => {
    more.disabled = true;
    more.hidden = true;
    status.textContent = "Chargement…";
    if (before) query.set("before", before);
    try {
      const result = filter.id
        ? await postsRequest("/" + encodeURIComponent(filter.id))
        : await postsRequest("?" + query);
      if (!output.isConnected) return;
      const items = filter.id ? [result.post] : result.items;
      for (const post of items) list.append(drawPost(post, reload));
      status.textContent = list.childElementCount
        ? ""
        : "Aucune publication à afficher.";
      if (result.next) {
        more.textContent = "Voir plus";
        more.onclick = () => read(result.next);
        more.hidden = false;
      }
    } catch (e) {
      status.textContent = filter.id
        ? "Cette publication est momentanément indisponible."
        : e.message;
      more.textContent = "Réessayer";
      more.onclick = () => read(before);
      more.hidden = false;
    } finally {
      more.disabled = false;
    }
  };
  read();
}

function postAuthor({ author, mine, createdAt }) {
  const title = mine
    ? "Voir mon profil"
    : "Voir le profil de " + author.displayName;
  return `<div class="posts-author">
    <button class="posts-author-link" type="button" data-post-player="${esc(mine ? "me" : author.handle)}" aria-label="${esc(title)}">
      ${profileAvatar(author.displayName, author.avatarCardId, "small")}
      <span><b>${esc(author.displayName)}</b><small>@${esc(author.handle)}</small></span>
    </button>
    <time datetime="${esc(createdAt)}">${communityAgo(createdAt)}</time>
  </div>`;
}

function postBody(body, hashtags) {
  let index = 0;
  let html = "";
  for (const match of body.matchAll(POST_TAG)) {
    const [full, start, tag] = match;
    html += esc(body.slice(index, match.index) + start);
    const canonical = tag.normalize("NFC").toLowerCase();
    html += hashtags.includes(canonical)
      ? `<button type="button" class="posts-tag" data-post-tag="${esc(canonical)}">#${esc(tag)}</button>`
      : "#" + esc(tag);
    index = match.index + full.length;
  }
  return html + esc(body.slice(index));
}

function postCards(post) {
  const ordered = post.highlightCardId
    ? [
        post.highlightCardId,
        ...post.cards.filter((id) => id !== post.highlightCardId),
      ]
    : post.cards;
  const cards = ordered.map((id) => byCard.get(id)).filter(Boolean);
  if (!cards.length) return "";
  return `<div class="posts-cards">${cards
    .map((card) => {
      const src = avatarSource(card);
      const highlight = card.id === post.highlightCardId;
      return `<div class="posts-card${highlight ? " posts-card-highlight" : ""}">
      ${highlight ? '<span class="posts-highlight">★ Meilleure prise</span>' : ""}
      <button type="button" class="posts-card-view" data-post-card="${esc(card.id)}">
        ${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
        <b>${esc(card.name)}</b><small>${esc(card.setName || "")} · ${cardNumber(card)}</small>
      </button>
      <button type="button" class="secondary posts-wish" data-post-wish="${esc(card.id)}"${wished(card.id) ? " disabled" : ""}>${wished(card.id) ? "Dans tes souhaits" : "+ Souhaits"}</button>
    </div>`;
    })
    .join("")}</div>`;
}

function postPhotos(post) {
  if (!post.photoCount) return "";
  return `<div class="posts-photos">${Array.from(
    { length: post.photoCount },
    (_, i) =>
      `<button class="posts-photo" type="button" data-post-photo="${i + 1}" aria-label="Agrandir la photo ${i + 1}"><img src="${POSTS_API}/${encodeURIComponent(post.id)}/photo/${i + 1}" alt="Photo de carte ${i + 1}" loading="lazy"></button>`,
  ).join("")}</div>`;
}

function postPoll(poll) {
  if (!poll) return "";
  const total = poll.options.reduce(
    (sum, option) => sum + Number(option.votes || 0),
    0,
  );
  return `<div class="posts-poll" aria-label="Sondage">
    ${poll.options
      .map(({ position, text, votes }) => {
        if (!poll.showResults && !poll.closed)
          return `<button class="secondary posts-vote" type="button" data-post-vote="${position}">${esc(text)}</button>`;
        const percent = total ? Math.round((100 * votes) / total) : 0;
        const own = poll.myVote === position;
        return `<div class="posts-poll-result">
        <span>${own ? "✓ " : ""}${esc(text)}</span><b>${percent} %</b>
        <progress value="${percent}" max="100" aria-label="${esc(text)}"></progress>
      </div>`;
      })
      .join("")}
    <p class="note">${poll.showResults ? `${total} vote${total === 1 ? "" : "s"} · ` : ""}${poll.closed ? "Sondage terminé" : `Se termine le ${new Date(poll.closesAt).toLocaleDateString("fr-FR")}`}</p>
  </div>`;
}

function bindPostAuthor(root) {
  const author = root.querySelector("[data-post-player]");
  author.onclick = () => {
    if (author.closest("dialog")) closeModal();
    openPlayer(author.dataset.postPlayer || "me");
  };
}

function postAction(button, run, success) {
  button.onclick = async () => {
    button.disabled = true;
    try {
      const result = await run();
      if (result) await success?.(result);
    } catch (e) {
      toast(e.message, "warning");
    } finally {
      button.disabled = false;
    }
  };
}

function drawPost(post, reload) {
  const article = document.createElement("article");
  article.className = "post";
  const kind = POST_KINDS.find(([key]) => key === post.kind)?.[1];
  article.innerHTML = `
    <div class="posts-head">
      ${postAuthor(post)}
      ${post.mine ? "" : `<button class="secondary posts-follow" type="button" data-post-follow aria-pressed="${post.author.iFollow}">${post.author.iFollow ? "Abonné ✓" : "Suivre"}</button>`}
      <button class="community-more posts-menu" type="button" data-post-menu aria-label="Options de la publication">⋯</button>
    </div>
    ${kind && post.kind !== "text" ? `<p class="posts-kind">${kind}</p>` : ""}
    ${post.body ? `<p class="posts-body">${postBody(post.body, post.hashtags || [])}</p>` : ""}
    ${postCards(post)}
    ${postPhotos(post)}
    ${postPoll(post.poll)}
    <div class="posts-actions">
      <button class="secondary" type="button" aria-pressed="${post.liked}" data-post-like>${post.liked ? "♥" : "♡"} J’aime${post.likes ? ` · ${post.likes}` : ""}</button>
      <button class="secondary" type="button" data-post-replies>Répondre${post.replies ? ` · ${post.replies}` : ""}</button>
      <button class="secondary" type="button" data-post-share>Partager</button>
    </div>`;
  const select = (s) => article.querySelector(s);
  const refresh = async () => {
    if (!article.isConnected) return;
    const latest = await postsRequest("/" + encodeURIComponent(post.id));
    if (article.isConnected) article.replaceWith(drawPost(latest.post, reload));
  };
  bindPostAuthor(article);
  if (!post.mine)
    postAction(
      select("[data-post-follow]"),
      () =>
        Players.act(post.author.iFollow ? "unfollow" : "follow", {
          id: post.author.id,
        }),
      reload,
    );
  select("[data-post-menu]").onclick = () => openPostMenu(post, "post", reload);
  select("[data-post-replies]").onclick = () =>
    openPostReplies(post, refresh, reload);
  select("[data-post-share]").onclick = () => sharePost(post.id);
  postAction(
    select("[data-post-like]"),
    () => postsRequest("/like", { id: post.id, liked: !post.liked }),
    refresh,
  );
  for (const button of article.querySelectorAll("[data-post-vote]"))
    postAction(
      button,
      () =>
        postsRequest("/vote", {
          id: post.id,
          choice: Number(button.dataset.postVote),
        }),
      refresh,
    );
  for (const button of article.querySelectorAll("[data-post-card]"))
    button.onclick = () => cardDetail(button.dataset.postCard);
  for (const button of article.querySelectorAll("[data-post-wish]")) {
    if (button.disabled) continue;
    button.onclick = async () => {
      button.disabled = true;
      try {
        if (await putWish(byCard.get(button.dataset.postWish))) {
          button.textContent = "Dans tes souhaits";
          return;
        }
      } catch (e) {
        toast(e.message, "warning");
      }
      button.disabled = false;
    };
  }
  for (const button of article.querySelectorAll("[data-post-tag]"))
    button.onclick = () =>
      openCommunity("fil", "all", { tag: button.dataset.postTag });
  for (const button of article.querySelectorAll("[data-post-photo]"))
    button.onclick = () => {
      const position = Number(button.dataset.postPhoto);
      modal(
        `<div class="posts-photo-modal"><h2>Photo ${position}</h2><img src="${POSTS_API}/${encodeURIComponent(post.id)}/photo/${position}" alt="Photo de carte ${position}"></div>`,
      );
    };
  return article;
}

async function sharePost(id) {
  const url = new URL("/", location.origin);
  url.search = new URLSearchParams({ vue: "communaute", post: id });
  if (navigator.share) {
    try {
      await navigator.share({ title: "Publication DexVault", url: url.href });
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url.href);
    toast("Lien DexVault copié.");
  } catch {
    modal(
      `<div class="auth-panel"><h2>Partager la publication</h2><input aria-label="Lien DexVault" data-post-link readonly value="${esc(url.href)}"></div>`,
    );
    $("[data-post-link]").select();
  }
}

function openPostReplies(post, refreshPost, reload) {
  modal(`<div class="auth-panel posts-replies">
    <h2>Réponses</h2>
    <div class="posts-reply-list" data-post-reply-list></div>
    <p class="note" role="status" data-post-reply-status>Chargement…</p>
    <button class="secondary posts-more" type="button" data-post-reply-more hidden>Voir plus</button>
    <form class="posts-reply-form">
      <label for="post-reply-text">Ta réponse</label>
      <textarea id="post-reply-text" name="body" maxlength="500" required rows="3" aria-describedby="post-reply-visibility"></textarea>
      <p class="note" id="post-reply-visibility">Tes réponses suivent la visibilité de ton profil.</p>
      <p class="auth-error" role="alert"></p>
      <button class="primary" type="submit">Envoyer</button>
    </form>
  </div>`);
  const root = $(".posts-replies");
  const list = root.querySelector("[data-post-reply-list]");
  const status = root.querySelector("[data-post-reply-status]");
  const more = root.querySelector("[data-post-reply-more]");
  const reloadReplies = () => {
    reload();
    openPostReplies(post, refreshPost, reload);
  };
  const read = async (before) => {
    more.disabled = true;
    more.hidden = true;
    status.textContent = "Chargement…";
    try {
      const query = before ? "?before=" + encodeURIComponent(before) : "";
      const result = await postsRequest(
        "/" + encodeURIComponent(post.id) + "/replies" + query,
      );
      if (!root.isConnected) return;
      const fragment = document.createDocumentFragment();
      for (const reply of result.items) {
        const node = document.createElement("article");
        node.className = "posts-reply";
        node.innerHTML = `<div class="posts-head">${postAuthor(reply)}
          <button type="button" class="community-more posts-menu" aria-label="Options de la réponse">⋯</button></div>
          <p class="posts-body">${esc(reply.body)}</p>`;
        bindPostAuthor(node);
        node.querySelector(".posts-menu").onclick = () =>
          openPostMenu(reply, "reply", reloadReplies);
        fragment.append(node);
      }
      if (!before) list.replaceChildren();
      list.append(fragment);
      status.textContent = list.childElementCount
        ? ""
        : "Aucune réponse pour le moment.";
      if (result.next) {
        more.textContent = "Voir plus";
        more.onclick = () => read(result.next);
        more.hidden = false;
      }
    } catch (e) {
      status.textContent = e.message;
      more.textContent = "Réessayer";
      more.onclick = () => read(before);
      more.hidden = false;
    } finally {
      more.disabled = false;
    }
  };
  read();
  const form = root.querySelector("form");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const error = form.querySelector(".auth-error");
    const input = form.elements.body;
    button.disabled = true;
    error.textContent = "";
    try {
      if (
        !(await postsRequest("/reply", {
          id: post.id,
          body: input.value.trim(),
        }))
      )
        return;
      input.value = "";
      await read();
      await refreshPost();
    } catch (e) {
      error.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
}

function openPostMenu(item, kind, reload) {
  const name = esc(item.author.displayName);
  const label = kind === "post" ? "cette publication" : "cette réponse";
  if (item.mine) {
    modal(`<div class="auth-panel community-menu"><h2>Retirer ${label} ?</h2>
      <div class="profile-actions">
        <button type="button" class="secondary" data-post-cancel>Annuler</button>
        <button type="button" class="primary" data-post-remove>Retirer</button>
      </div></div>`);
    $("[data-post-cancel]").onclick = closeModal;
    postAction(
      $("[data-post-remove]"),
      () =>
        postsRequest(kind === "post" ? "/remove" : "/remove-reply", {
          id: item.id,
        }),
      () => {
        closeModal();
        reload();
      },
    );
    return;
  }
  modal(`<div class="auth-panel community-menu"><h2>${name}</h2>
    <div class="community-menu-actions">
      <button type="button" class="secondary" data-post-report>Signaler ${label}</button>
      <button type="button" class="secondary community-menu-block" data-post-block>Bloquer ${name}</button>
    </div></div>`);
  $("[data-post-report]").onclick = () =>
    openPostReport(
      { kind, id: item.id, name: item.author.displayName },
      reload,
    );
  postAction(
    $("[data-post-block]"),
    () => Players.act("block", { id: item.author.id }),
    () => {
      closeModal();
      toast(`${item.author.displayName} est bloqué.`);
      Friends.load();
      reload();
    },
  );
}

function openPostReport({ kind, id, name }, refresh) {
  const label = {
    post: "une publication",
    reply: "une réponse",
    profile: "un profil",
  }[kind];
  modal(`<form class="auth-panel privacy-form chat-report-form" data-post-report-form>
    <h2>Signaler ${label}</h2>
    <div class="privacy-options" role="radiogroup" aria-label="Motif">
      ${MESSAGE_REASONS.map(
        ([key, text]) =>
          `<label class="privacy-option"><input type="radio" name="reason" value="${key}" required><span><b>${text}</b></span></label>`,
      ).join("")}
    </div>
    <label class="privacy-value"><input type="checkbox" name="block" checked><span><b>Bloquer aussi ${esc(name)}</b><small>Ce joueur ne sera pas prévenu.</small></span></label>
    <p class="auth-error" role="alert"></p>
    <div class="profile-actions">
      <button type="button" class="secondary" data-post-cancel>Annuler</button>
      <button type="submit" class="primary">Signaler</button>
    </div>
  </form>`);
  const form = $("[data-post-report-form]");
  form.querySelector("[data-post-cancel]").onclick = closeModal;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await postsRequest("/report", {
        id,
        kind,
        reason: form.elements.reason.value,
        block: form.elements.block.checked,
      });
      if (!result) return;
      closeModal();
      toast(
        (result.status === "already"
          ? "Tu avais déjà envoyé ce signalement."
          : "Merci, ton signalement a été envoyé.") +
          (result.blocked ? " Ce joueur est bloqué." : ""),
      );
      if (result.blocked) {
        Friends.load();
        refresh?.();
      }
    } catch (e) {
      form.querySelector(".auth-error").textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
}

function openPostComposer(done, preset = {}) {
  modal(`<form class="auth-panel posts-compose" data-post-compose-form>
    <h2>Publier</h2>
    <p class="note">Tes publications suivent la visibilité de ton profil.</p>
    <div class="posts-field">
      <label for="post-kind">Type de publication</label>
      <select id="post-kind" name="kind">${POST_KINDS.map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}</select>
    </div>
    <div class="posts-field">
      <label for="post-text" data-post-body-label>Ton texte</label>
      <textarea id="post-text" name="body" maxlength="1000" rows="4" placeholder="Tu peux ajouter des #hashtags"></textarea>
    </div>
    <div class="posts-field" data-post-poll-options hidden>
      <label for="post-option-1">Choix du sondage</label>
      ${Array.from(
        { length: 4 },
        (_, i) =>
          `<input id="post-option-${i + 1}" type="text" name="poll-option" aria-label="Choix ${i + 1}${i >= 2 ? " (facultatif)" : ""}" placeholder="Choix ${i + 1}${i >= 2 ? " (facultatif)" : ""}" maxlength="80">`,
      ).join("")}
      <p class="note">Un vote par joueur. Le sondage se termine après 7 jours.</p>
    </div>
    <div class="posts-field">
      <label for="post-find-card">Cartes du catalogue</label>
      <input id="post-find-card" type="search" maxlength="100" placeholder="Nom, numéro ou extension" autocomplete="off">
      <div class="posts-picker" data-post-picker></div>
      <div class="posts-picked" data-post-selected></div>
      <div class="posts-field" data-post-featured-field hidden>
        <label for="post-featured">Meilleure prise</label>
        <select id="post-featured" name="featuredCardId"></select>
      </div>
    </div>
    <div class="posts-field">
      <label for="post-photos">Photos de tes cartes (2 maximum)</label>
      <input id="post-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-describedby="post-photos-note">
      <p class="note" id="post-photos-note">Cadre tes cartes et vérifie qu’aucune coordonnée n’est visible sur la photo.</p>
      <div class="posts-attachments" data-post-attachments></div>
    </div>
    <p class="auth-error" role="alert"></p>
    <div class="profile-actions">
      <button type="button" class="secondary" data-post-cancel>Annuler</button>
      <button class="primary" type="submit">Publier</button>
    </div>
  </form>`);
  const form = $("[data-post-compose-form]");
  const select = (s) => form.querySelector(s);
  const poll = select("[data-post-poll-options]");
  const pollInputs = [...poll.querySelectorAll("input")];
  const featured = form.elements.featuredCardId;
  const picker = select("[data-post-picker]");
  const cardSearchField = select("#post-find-card");
  const photosInput = select("#post-photos");
  const error = select(".auth-error");
  const submit = select('button[type="submit"]');
  const cards = [];
  const photos = [];
  let loadingPhoto = false;
  let sending = false;
  const drawOptions = () => {
    const isPoll = form.elements.kind.value === "poll";
    poll.hidden = !isPoll;
    form.elements.body.required = isPoll;
    select("[data-post-body-label]").textContent = isPoll
      ? "Ta question"
      : "Ton texte";
    pollInputs.forEach((input, i) => {
      input.disabled = !isPoll;
      input.required = isPoll && i < 2;
    });
    const isBooster = form.elements.kind.value === "booster";
    select("[data-post-featured-field]").hidden = !isBooster;
    featured.disabled = !isBooster;
    featured.required = isBooster;
  };
  const drawCards = () => {
    const container = select("[data-post-selected]");
    container.innerHTML = cards
      .map((id) => {
        const card = byCard.get(id);
        return `<button class="secondary posts-chip" type="button" data-post-remove-card="${esc(id)}" aria-label="Retirer ${esc(card.name)}">${esc(card.name)} <span aria-hidden="true">×</span></button>`;
      })
      .join("");
    for (const button of container.querySelectorAll("[data-post-remove-card]"))
      button.onclick = () => {
        cards.splice(cards.indexOf(button.dataset.postRemoveCard), 1);
        drawCards();
        drawMatches();
      };
    const previous = featured.value;
    featured.innerHTML = `<option value="">Choisir parmi les cartes ajoutées</option>${cards.map((id) => `<option value="${esc(id)}">${esc(byCard.get(id).name)}</option>`).join("")}`;
    if (cards.includes(previous)) featured.value = previous;
  };
  const drawMatches = () => {
    const query = cardSearchField.value.trim();
    if (!query) {
      picker.replaceChildren();
      return;
    }
    if (cards.length >= 4) {
      picker.innerHTML =
        '<p class="note">Tu peux joindre 4 cartes du catalogue.</p>';
      return;
    }
    const search = cardSearch(query);
    const matches = [];
    const collect = () => {
      for (const card of byCard.values()) {
        if (!cards.includes(card.id) && search.test(card)) matches.push(card);
        if (matches.length >= 12) break;
      }
    };
    collect();
    if (!matches.length && search.relax()) collect();
    picker.innerHTML =
      matches
        .map((card) => {
          const src = avatarSource(card);
          return `<button class="secondary posts-pick" type="button" data-post-pick="${esc(card.id)}">
        ${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
        <span><b>${esc(card.name)}</b><small>${esc(card.setName || "")} · ${cardNumber(card)}</small></span>
      </button>`;
        })
        .join("") || '<p class="note">Aucune carte trouvée.</p>';
    for (const button of picker.querySelectorAll("[data-post-pick]"))
      button.onclick = () => {
        cards.push(button.dataset.postPick);
        cardSearchField.value = "";
        drawCards();
        drawMatches();
        cardSearchField.focus({ preventScroll: true });
      };
  };
  const drawPhotos = () => {
    const container = select("[data-post-attachments]");
    container.innerHTML = photos
      .map(
        (photo, i) =>
          `<div class="posts-attachment"><img src="${esc(photo)}" alt="Photo ${i + 1}"><button type="button" class="secondary posts-chip" data-post-delete-photo="${i}">Retirer la photo ${i + 1}</button></div>`,
      )
      .join("");
    for (const button of container.querySelectorAll("[data-post-delete-photo]"))
      button.onclick = () => {
        photos.splice(Number(button.dataset.postDeletePhoto), 1);
        drawPhotos();
      };
  };
  const syncSubmit = () => {
    submit.disabled = loadingPhoto || sending;
    photosInput.disabled = submit.disabled;
    submit.textContent = sending
      ? "Publication…"
      : loadingPhoto
        ? "Préparation des photos…"
        : "Publier";
  };
  photosInput.onchange = async () => {
    const files = Array.from(photosInput.files);
    photosInput.value = "";
    error.textContent = "";
    if (!files.length) return;
    if (files.length + photos.length > 2) {
      error.textContent = "Tu peux ajouter jusqu’à 2 photos de cartes.";
      return;
    }
    loadingPhoto = true;
    syncSubmit();
    try {
      const added = [];
      for (const file of files) added.push(await preparePostPhoto(file));
      photos.push(...added);
      drawPhotos();
    } catch (e) {
      error.textContent = e.message;
    } finally {
      loadingPhoto = false;
      syncSubmit();
    }
  };
  let lookup;
  cardSearchField.oninput = () => {
    clearTimeout(lookup);
    lookup = setTimeout(drawMatches, 120);
  };
  cardSearchField.onkeydown = (event) => {
    if (event.key === "Enter") event.preventDefault();
  };
  form.elements.kind.onchange = drawOptions;
  select("[data-post-cancel]").onclick = closeModal;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (loadingPhoto || sending) return;
    error.textContent = "";
    const kind = form.elements.kind.value;
    const body = form.elements.body.value.trim();
    const options =
      kind === "poll"
        ? pollInputs.map((input) => input.value.trim()).filter(Boolean)
        : [];
    if (!cards.length && !photos.length && (kind === "catch" || !body)) {
      error.textContent =
        kind === "catch"
          ? "Ajoute une carte ou une photo pour montrer ta prise."
          : "Écris un texte, ajoute une carte ou joins une photo.";
      return;
    }
    sending = true;
    syncSubmit();
    try {
      const result = await postsRequest("/create", {
        kind,
        body,
        cardIds: cards,
        photos,
        options,
        ...(kind === "booster" ? { featuredCardId: featured.value } : {}),
      });
      if (!result) return;
      if (form.isConnected && form.closest("dialog").open) closeModal();
      toast("Ta publication a été ajoutée.");
      done();
    } catch (e) {
      error.textContent = e.message;
    } finally {
      sending = false;
      syncSubmit();
    }
  };
  // Partage depuis la fiche d'une carte : texte et carte déjà ajoutés.
  if (preset.body) form.elements.body.value = preset.body;
  for (const id of preset.cards || [])
    if (byCard.has(id) && !cards.includes(id) && cards.length < 4)
      cards.push(id);
  drawCards();
  drawOptions();
}

async function preparePostPhoto(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 16 * 1024 * 1024
  )
    throw Error("Choisis une photo JPEG, PNG ou WebP de 16 Mo maximum.");
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    const scale = Math.min(
      1,
      1200 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { alpha: false });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.5]) {
      const photo = canvas.toDataURL("image/jpeg", quality);
      if (photo.length <= 560000) return photo;
    }
    throw Error("Photo trop détaillée.");
  } catch {
    throw Error(
      "Cette photo n’a pas pu être préparée. Essaie une autre photo.",
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
