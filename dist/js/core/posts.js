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
  // Publication, réponse… : objectifs du jour de l'Espace Commu.
  if (body && typeof Levels !== "undefined") Levels.soon();
  return result;
}

const Posts = {
  // Liste des publications (Fil, #hashtag, publication seule, profil).
  feedHtml() {
    return `<div class="posts-results" data-posts-feed></div>`;
  },
  bindFeed(root, filter) {
    mountPosts(root.querySelector("[data-posts-feed]"), filter);
  },
  profileHtml(id) {
    return `<div class="posts-results" data-posts-profile="${esc(id)}"></div>`;
  },
  bindProfile(id, root) {
    const host = root.querySelector(`[data-posts-profile="${CSS.escape(id)}"]`);
    if (host) mountPosts(host, { scope: "author", author: id });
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
    status.classList.remove("cm-empty");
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
        : "Aucune publication pour l’instant.";
      status.classList.toggle("cm-empty", !list.childElementCount);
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

// Un commentaire : rond, puis « @pseudo · il y a 5 min » et le texte dessous.
function drawReply(reply) {
  const { author, mine } = reply;
  const node = document.createElement("article");
  node.className = "cm-comment";
  const player = esc(mine ? "me" : author.handle);
  const title = esc(
    mine ? "Voir mon profil" : "Voir le profil de " + author.displayName,
  );
  node.innerHTML = `
    <button class="cm-comment-face" type="button" data-post-player="${player}" aria-label="${title}">${profileAvatar(author.displayName, author.avatarCardId, "small")}</button>
    <p class="cm-comment-head"><button type="button" data-post-player="${player}">@${esc(author.handle)}</button><time datetime="${esc(reply.createdAt)}">${communityAgo(reply.createdAt)}</time></p>
    <p class="cm-comment-text">${esc(reply.body.replace(/ (?=[?!:;»])/g, "\u00a0"))}</p>
    <button type="button" class="cm-icon-button cm-comment-menu" aria-label="Options du commentaire">${COMMU_ICONS.more}</button>`;
  bindPostAuthor(node);
  return node;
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

// Les cartes d'une publication en éventail (la meilleure prise devant).
function postFan(post) {
  const ordered = post.highlightCardId
    ? [
        post.highlightCardId,
        ...post.cards.filter((id) => id !== post.highlightCardId),
      ]
    : post.cards;
  const cards = ordered.map((id) => byCard.get(id)).filter(Boolean);
  if (!cards.length) return "";
  // Ordre d'affichage : gauche, droite, puis la carte du milieu par-dessus.
  const spots =
    cards.length === 1
      ? ["mid"]
      : cards.length === 2
        ? ["mid", "right"]
        : ["mid", "left", "right"];
  const shown = cards.slice(0, spots.length);
  return `<div class="cm-fan cm-fan-${shown.length}">${shown
    .map((card, i) => {
      const src = avatarSource(card);
      return `<button type="button" class="cm-fan-card cm-fan-${spots[i]}" data-post-card="${esc(card.id)}" aria-label="${esc(card.name)}, ${esc(card.setName || "")}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : `<span>${esc(card.name)}</span>`}</button>`;
    })
    .reverse()
    .join("")}</div>`;
}

// changed : prévenu après un j'aime ou un vote (publication affichée à côté de
// ses commentaires, alors que la même est dessous dans le Fil).
function drawPost(post, reload, changed = null) {
  const article = document.createElement("article");
  article.className = "post cm-post";
  const kind =
    post.kind === "text"
      ? ""
      : POST_KINDS.find(([key]) => key === post.kind)?.[1] || "";
  const media = postFan(post) + postPhotos(post);
  const textOnly = !media && !post.poll;
  const body = post.body ? postBody(post.body, post.hashtags || []) : "";
  const name = esc(post.author.displayName);
  article.innerHTML = `
    <div class="cm-post-head">
      <button class="cm-post-author" type="button" data-post-player="${esc(post.mine ? "me" : post.author.handle)}" aria-label="${esc(post.mine ? "Voir mon profil" : "Voir le profil de " + post.author.displayName)}">
        ${profileAvatar(post.author.displayName, post.author.avatarCardId, "small")}
        <span><b>${name}</b><small>${kind ? esc(kind) + " · " : ""}<time datetime="${esc(post.createdAt)}">${communityAgo(post.createdAt)}</time></small></span>
      </button>
      <button class="cm-icon-button" type="button" data-post-menu aria-label="Options de la publication">${COMMU_ICONS.more}</button>
    </div>
    ${textOnly && body ? `<p class="cm-post-big">${body}</p>` : ""}
    ${media ? `<div class="cm-post-media">${media}</div>` : ""}
    ${post.poll ? `${body ? `<p class="cm-post-big">${body}</p>` : ""}${postPoll(post.poll)}` : ""}
    <div class="cm-post-actions">
      <button type="button" class="cm-post-like" aria-pressed="${post.liked}" data-post-like aria-label="${post.liked ? "Je n’aime plus" : "J’aime"}">${COMMU_ICONS.heart}</button>
      <button type="button" data-post-replies aria-label="Commentaires">${COMMU_ICONS.comment}</button>
      <button type="button" data-post-share aria-label="Envoyer à…">${COMMU_ICONS.send}</button>
    </div>
    ${post.likes ? `<p class="cm-post-likes">${post.likes.toLocaleString("fr-FR")} j’aime</p>` : ""}
    ${!textOnly && !post.poll && body ? `<p class="cm-post-text"><b>${name}</b> ${body}</p>` : ""}
    ${post.replies ? `<button type="button" class="cm-post-comments" data-post-replies>${post.replies === 1 ? "Voir le commentaire" : `Voir les ${post.replies} commentaires`}</button>` : ""}`;
  const select = (s) => article.querySelector(s);
  // La publication est redessinée à chaque changement : on garde la dernière,
  // sinon le deuxième commentaire d'affilée ne se voyait plus dans le Fil.
  let shown = article;
  const refresh = async () => {
    if (!shown.isConnected) return;
    const latest = await postsRequest("/" + encodeURIComponent(post.id));
    if (shown.isConnected) {
      const next = drawPost(latest.post, reload, changed);
      shown.replaceWith(next);
      shown = next;
    }
    changed?.();
  };
  bindPostAuthor(article);
  select("[data-post-menu]").onclick = () => openPostMenu(post, "post", reload);
  for (const button of article.querySelectorAll("[data-post-replies]"))
    button.onclick = () => openPostReplies(post, refresh, reload);
  select("[data-post-share]").onclick = () => sendPostTo(post);
  postAction(
    select("[data-post-like]"),
    () => postsRequest("/like", { id: post.id, liked: !post.liked }),
    () => {
      if (!post.liked) navigator.vibrate?.(15);
      return refresh();
    },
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
  for (const button of article.querySelectorAll("[data-post-tag]"))
    button.onclick = () =>
      openCommunity("fil", "all", { tag: button.dataset.postTag });
  // Plusieurs photos : la première donne le format, les autres s'y logent.
  const first = post.photoCount > 1 && select(".posts-photo img");
  if (first)
    first.onload = () => {
      const row = first.closest(".posts-photos");
      row.classList.add("cadre");
      row.style.aspectRatio = Math.max(
        0.8,
        first.naturalWidth / first.naturalHeight,
      );
    };
  for (const button of article.querySelectorAll("[data-post-photo]"))
    button.onclick = () => openPostPhotos(post, button.dataset.postPhoto);
  return article;
}

// Photos en grand, plein écran, par-dessus la page ou les commentaires : on
// passe de l'une à l'autre en glissant, avec les ‹ › de core/rangees.js ou les
// flèches du clavier.
// Un appui à côté, ✕ ou Échap ramène là où on était.
function openPostPhotos(post, position) {
  const zoom = document.createElement("dialog");
  zoom.className = "photo-zoom";
  zoom.setAttribute("aria-label", "Photo en grand");
  const url = (n) => `${POSTS_API}/${encodeURIComponent(post.id)}/photo/${n}`;
  const photos = Array.from({ length: post.photoCount }, (_, i) => i + 1);
  zoom.innerHTML = `<img class="photo-zoom-decor" src="${url(position)}" alt="" aria-hidden="true">
    <div class="photo-zoom-track">${photos.map((n) => `<div><img src="${url(n)}" alt="Photo de carte ${n}"></div>`).join("")}</div>
    ${photos.length > 1 ? `<p class="photo-zoom-count" role="status"></p>` : ""}
    <button type="button" class="photo-zoom-close" aria-label="Fermer">×</button>`;
  document.body.append(zoom);
  const track = zoom.querySelector(".photo-zoom-track");
  const count = zoom.querySelector(".photo-zoom-count");
  const current = () => Math.round(track.scrollLeft / track.clientWidth) || 0;
  const step = (by) =>
    track.scrollTo({
      left: (current() + by) * track.clientWidth,
      behavior: "smooth",
    });
  const refresh = () => {
    if (count) count.textContent = `${current() + 1} / ${photos.length}`;
  };
  track.onscroll = refresh;
  zoom.onkeydown = (event) => {
    if (event.key === "ArrowLeft") step(-1);
    if (event.key === "ArrowRight") step(1);
  };
  zoom.onclick = (event) => {
    if (!event.target.closest(".photo-zoom-track img")) zoom.close();
  };
  zoom.onclose = () => zoom.remove();
  zoom.showModal();
  track.scrollLeft = (position - 1) * track.clientWidth;
  refresh();
}

// Lien de la publication (⋯ → Partager le lien) : feuille de partage du
// téléphone, sinon copié.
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
  modal(`<div class="posts-replies cm-comments">
    <h2>Commentaires</h2>
    <div class="cm-comments-scroll">
      <div class="cm-comments-post" data-post-reply-post></div>
      <div class="cm-comments-list">
        <div class="posts-reply-list" data-post-reply-list></div>
        <p class="note" role="status" data-post-reply-status>Chargement…</p>
        <button class="secondary posts-more" type="button" data-post-reply-more hidden>Voir plus</button>
      </div>
    </div>
    <form class="posts-reply-form cm-composer">
      <textarea id="post-reply-text" name="body" maxlength="500" required rows="1" aria-label="Ton commentaire" placeholder="Ton commentaire…"></textarea>
      <button class="cm-send" type="submit" aria-label="Publier le commentaire">${COMMU_ICONS.send}</button>
      <p class="auth-error" role="alert"></p>
    </form>
  </div>`);
  const root = $(".posts-replies");
  const list = root.querySelector("[data-post-reply-list]");
  const status = root.querySelector("[data-post-reply-status]");
  const more = root.querySelector("[data-post-reply-more]");
  // La publication est à gauche sur ordinateur, au-dessus sur téléphone : sa
  // bulle de commentaire ramène au champ de saisie.
  const side = root.querySelector("[data-post-reply-post]");
  side.append(drawPost(post, reload, refreshPost));
  side.addEventListener(
    "click",
    (event) => {
      if (!event.target.closest("[data-post-replies]")) return;
      event.stopPropagation();
      root.querySelector("#post-reply-text").focus();
    },
    true,
  );
  const reloadReplies = () => {
    reload();
    openPostReplies(post, refreshPost, reload);
  };
  const read = async (before) => {
    more.disabled = true;
    more.hidden = true;
    status.classList.remove("cm-tile", "cm-empty");
    status.textContent = "Chargement…";
    try {
      const query = before ? "?before=" + encodeURIComponent(before) : "";
      const result = await postsRequest(
        "/" + encodeURIComponent(post.id) + "/replies" + query,
      );
      if (!root.isConnected) return;
      const fragment = document.createDocumentFragment();
      for (const reply of result.items) {
        const node = drawReply(reply);
        node.querySelector(".cm-comment-menu").onclick = () =>
          openPostMenu(reply, "reply", reloadReplies);
        fragment.append(node);
      }
      if (!before) list.replaceChildren();
      list.append(fragment);
      status.textContent = list.childElementCount
        ? ""
        : "Aucun commentaire pour l’instant.";
      for (const name of ["cm-tile", "cm-empty"])
        status.classList.toggle(name, !list.childElementCount);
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
      // Sur téléphone, la liste est sous la publication : on montre le nouveau.
      list.firstElementChild?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
      await refreshPost();
    } catch (e) {
      error.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
}

// ⋯ d'une publication ou d'une réponse : un volet en bas (maquette).
function openPostMenu(item, kind, reload) {
  const name = item.author.displayName;
  const label = kind === "post" ? "la publication" : "le commentaire";
  const link =
    kind === "post"
      ? [
          {
            icon: "🔗",
            label: "Partager le lien",
            run: () => sharePost(item.id),
          },
        ]
      : [];
  if (item.mine) {
    commuSheet(kind === "post" ? "Ta publication" : "Ton commentaire", [
      ...link,
      {
        icon: "🗑",
        label: "Retirer " + label,
        danger: true,
        run: () =>
          commuConfirm(`Retirer ${label} ?`, "Retirer", async () => {
            const done = await postsRequest(
              kind === "post" ? "/remove" : "/remove-reply",
              { id: item.id },
            );
            if (!done) return false;
            toast(
              kind === "post" ? "Publication retirée." : "Commentaire retiré.",
            );
            reload();
          }),
      },
    ]);
    return;
  }
  const follow =
    kind === "post" && typeof item.author.iFollow === "boolean"
      ? [
          {
            icon: item.author.iFollow ? "－" : "＋",
            label: (item.author.iFollow ? "Ne plus suivre " : "Suivre ") + name,
            run: async () => {
              const result = await Players.act(
                item.author.iFollow ? "unfollow" : "follow",
                { id: item.author.id },
              );
              if (!result) return;
              toast(
                result.following
                  ? `Tu suis ${name}.`
                  : `Tu ne suis plus ${name}.`,
              );
              reload();
            },
          },
        ]
      : [];
  commuSheet(name, [
    ...follow,
    ...link,
    {
      icon: "⚑",
      label: "Signaler",
      danger: true,
      run: () =>
        openPostReport(
          { kind, id: item.id, name: item.author.displayName },
          reload,
        ),
    },
    {
      icon: "⛔",
      label: "Bloquer " + name,
      run: () =>
        commuConfirm(`Bloquer ${name} ?`, "Bloquer", async () => {
          const done = await Players.act("block", { id: item.author.id });
          if (!done) return false;
          toast(`${name} est bloqué.`);
          Friends.load();
          reload();
        }),
    },
  ]);
}

function openPostReport({ kind, id, name }, refresh) {
  const label = {
    post: "une publication",
    reply: "une réponse",
    profile: "un profil",
    listing: "une annonce",
    trade_offer: "une proposition d’échange",
    trade_review: "un avis",
  }[kind];
  modal(`<form class="auth-panel privacy-form chat-report-form" data-post-report-form>
    <h2>Signaler ${label}</h2>
    <div class="privacy-options" role="radiogroup" aria-label="Motif">
      ${MESSAGE_REASONS.map(
        ([key, text]) =>
          `<label class="privacy-option"><input type="radio" name="reason" value="${key}" required><span><b>${text}</b></span></label>`,
      ).join("")}
    </div>
    <label class="privacy-value"><input type="checkbox" name="block" checked><span><b>Bloquer aussi ${esc(name)}</b></span></label>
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

// Petites icônes de la fenêtre Publier (traits blancs, comme la maquette).
const POST_ICONS = {
  photos:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="11" r="2"/><path d="M21 16l-5-5-8 8"/></svg>',
  cards:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="11" height="16" rx="2"/><path d="M18 6.5l2.2.7-3.8 13-6.2-1.8"/></svg>',
  poll: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>',
  close:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
};

/**
 * Fenêtre Publier de l'Espace Commu (maquette validée) : une tuile de verre
 * avec l'auteur, le texte et trois boutons (Photos, Cartes, Sondage) ; chaque
 * pièce jointe s'ouvre dans sa propre tuile ; le bouton rouge Publier reste
 * toujours visible en bas. preset = { body, cards, back } : depuis la fiche
 * d'une carte, texte et carte déjà ajoutés, et « ‹ » ramène à la carte.
 */
function openPostComposer(done, preset = {}) {
  // Espace Commu fermé selon l'âge : d'abord l'écran de date de naissance.
  if (!CommuAge.open()) return CommuAge.enter();
  const back = typeof preset.back === "function" ? preset.back : null;
  const name = Account.user?.displayName || "";
  const avatarCard =
    typeof PlayerProfile === "object" ? PlayerProfile.data?.avatarCardId : "";
  const tileHead = (title, clear) =>
    `<div class="pc-tile-head"><b>${title}</b><button type="button" class="pc-round pc-small" data-post-clear="${clear}" aria-label="Retirer">${POST_ICONS.close}</button></div>`;
  modal(
    `<form class="post-composer" data-post-compose-form novalidate>
    <div class="pc-head"><div class="pc-bar">
      <button type="button" class="pc-round" data-post-cancel aria-label="${back ? "Retour à la carte" : "Fermer"}">${back ? POST_ICONS.back : POST_ICONS.close}</button>
      <h2 id="post-compose-title">Publier</h2>
    </div></div>
    <div class="pc-body">
      <section class="pc-tile pc-write">
        <div class="pc-author">${profileAvatar(name, avatarCard, "small")}<b>${esc(name)}</b></div>
        <textarea id="post-text" name="body" maxlength="1000" rows="4" aria-label="Texte de la publication" placeholder="Quoi de neuf ?"></textarea>
        <div class="pc-tools" role="group" aria-label="Ajouter">
          <button type="button" data-post-tool="photos" aria-pressed="false">${POST_ICONS.photos}<span>Photos</span></button>
          <button type="button" data-post-tool="cards" aria-pressed="false">${POST_ICONS.cards}<span>Cartes</span></button>
          <button type="button" data-post-tool="poll" aria-pressed="false">${POST_ICONS.poll}<span>Sondage</span></button>
          <button type="button" data-post-tool="trade" aria-pressed="false">${TRADE_ICON}<span>Échange</span></button>
        </div>
        <input id="post-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden>
      </section>
      <section class="pc-tile" data-post-tile="cards" aria-label="Cartes jointes" hidden>
        ${tileHead('Cartes <span data-post-count="cards"></span>', "cards")}
        <div class="pc-thumbs" data-post-selected></div>
      </section>
      <section class="pc-tile" data-post-tile="photos" aria-label="Photos" hidden>
        ${tileHead('Photos <span data-post-count="photos"></span>', "photos")}
        <div class="pc-thumbs" data-post-attachments></div>
      </section>
      <section class="pc-tile" data-post-tile="poll" aria-label="Sondage" hidden>
        ${tileHead("Choix du sondage", "poll")}
        ${Array.from(
          { length: 4 },
          (_, i) =>
            `<input class="pc-choice" type="text" name="poll-option" aria-label="Choix ${i + 1}" placeholder="Choix ${i + 1}" maxlength="80"${i >= 2 ? " hidden" : ""}>`,
        ).join("")}
        <button type="button" class="pc-add-choice" data-post-add-choice>＋ Ajouter un choix</button>
      </section>
      <section class="pc-tile tr-proposal" data-post-tile="trade" aria-label="Proposition d’échange" hidden>
        ${tileHead("Proposition d’échange", "trade")}
        <div class="tr-editor" data-post-trade></div>
      </section>
      <p class="auth-error pc-error" role="alert"></p>
    </div>
    <div class="pc-foot"><button class="pc-publish" type="submit">Publier</button></div>
  </form>`,
    back,
  );
  const form = $("[data-post-compose-form]");
  const select = (s) => form.querySelector(s);
  const tile = (key) => select(`[data-post-tile="${key}"]`);
  const pollInputs = [...form.querySelectorAll(".pc-choice")];
  const addChoice = select("[data-post-add-choice]");
  const photosInput = select("#post-photos");
  const textField = form.elements.body;
  const error = select(".pc-error");
  const submit = select(".pc-publish");
  const cards = [];
  const photos = [];
  // Proposition d'échange (core/echanges.js) : seule pièce jointe possible.
  const swap = { give: [], want: [] };
  let swapReady = false;
  const isTrade = () => !tile("trade").hidden;
  let loadingPhoto = false;
  let sending = false;
  const isPoll = () => !tile("poll").hidden;
  const drawTools = () => {
    for (const button of form.querySelectorAll("[data-post-tool]"))
      button.setAttribute(
        "aria-pressed",
        String(!tile(button.dataset.postTool).hidden),
      );
    textField.placeholder = isTrade()
      ? "Décris ton échange…"
      : isPoll()
        ? "Ta question"
        : "Quoi de neuf ?";
    const shown = pollInputs.filter((input) => !input.hidden).length;
    addChoice.hidden = shown >= 4;
  };
  const showTile = (key, on) => {
    tile(key).hidden = !on;
    drawTools();
  };
  const thumb = (card, attrs) => {
    const src = avatarSource(card);
    return `<button type="button" class="pc-thumb" ${attrs} aria-label="Retirer ${esc(card.name)}">
      <span class="pc-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span>
      <small>${esc(card.name)}</small><i aria-hidden="true">×</i></button>`;
  };
  const drawCards = () => {
    const container = select("[data-post-selected]");
    container.innerHTML =
      cards
        .map((id) =>
          thumb(byCard.get(id), `data-post-remove-card="${esc(id)}"`),
        )
        .join("") +
      (cards.length < 4
        ? `<button type="button" class="pc-thumb pc-add" data-post-more-cards aria-label="Ajouter une carte"><span class="pc-art">${POST_ICONS.plus}</span></button>`
        : "");
    select('[data-post-count="cards"]').textContent = `(${cards.length}/4)`;
    for (const button of container.querySelectorAll("[data-post-remove-card]"))
      button.onclick = () => {
        cards.splice(cards.indexOf(button.dataset.postRemoveCard), 1);
        drawCards();
      };
    const more = container.querySelector("[data-post-more-cards]");
    if (more) more.onclick = findCard;
  };
  // ＋ de la tuile Cartes : la recherche commune, plein cadre
  // (core/card-finder.js). Choisir une carte l'ajoute et revient ici.
  const findCard = () =>
    openCardFinder(form, {
      title: "Cartes",
      count: `(${cards.length}/4)`,
      label: "Chercher une carte du catalogue",
      suggest: cardFinderOwned,
      exclude: () => cards,
      onPick: (id) => {
        if (cards.length < 4 && !cards.includes(id)) cards.push(id);
        drawCards();
        showTile("cards", true);
        tile("cards").scrollIntoView({ block: "nearest" });
      },
      onBack: () => {
        if (!cards.length) showTile("cards", false);
        else tile("cards").scrollIntoView({ block: "nearest" });
      },
    });
  const drawPhotos = () => {
    const container = select("[data-post-attachments]");
    container.innerHTML =
      photos
        .map(
          (photo, i) =>
            `<button type="button" class="pc-thumb pc-photo" data-post-delete-photo="${i}" aria-label="Retirer la photo ${i + 1}"><span class="pc-art"><img src="${esc(photo)}" alt=""></span><i aria-hidden="true">×</i></button>`,
        )
        .join("") +
      (photos.length < 2
        ? `<button type="button" class="pc-thumb pc-photo pc-add" data-post-more-photos aria-label="Ajouter une photo"><span class="pc-art">${POST_ICONS.plus}</span></button>`
        : "");
    select('[data-post-count="photos"]').textContent = `(${photos.length}/2)`;
    for (const button of container.querySelectorAll("[data-post-delete-photo]"))
      button.onclick = () => {
        photos.splice(Number(button.dataset.postDeletePhoto), 1);
        drawPhotos();
      };
    const more = container.querySelector("[data-post-more-photos]");
    if (more) more.onclick = () => photosInput.click();
  };
  const syncSubmit = () => {
    submit.disabled = loadingPhoto || sending;
    submit.textContent = sending
      ? "Publication…"
      : loadingPhoto
        ? "Préparation des photos…"
        : "Publier";
  };
  for (const button of form.querySelectorAll("[data-post-tool]"))
    button.onclick = () => {
      const key = button.dataset.postTool;
      error.textContent = "";
      // Échange : remplace les autres pièces jointes, et inversement.
      if (key === "trade" && tile("trade").hidden) {
        for (const other of ["cards", "photos", "poll"])
          if (!tile(other).hidden)
            select(`[data-post-clear="${other}"]`).click();
        if (!swapReady) {
          swapReady = true;
          tradeEditor(select("[data-post-trade]"), swap, () => {
            error.textContent = "";
          });
        }
      } else if (key !== "trade" && isTrade())
        select('[data-post-clear="trade"]').click();
      if (key === "photos") {
        if (!photos.length) return photosInput.click();
        return tile("photos").scrollIntoView({ block: "nearest" });
      }
      const open = tile(key).hidden;
      showTile(key, open);
      if (!open) return;
      if (key === "cards" && !cards.length) return findCard();
      tile(key).scrollIntoView({ block: "nearest" });
      if (key === "poll") pollInputs[0].focus({ preventScroll: true });
    };
  for (const button of form.querySelectorAll("[data-post-clear]"))
    button.onclick = () => {
      const key = button.dataset.postClear;
      if (key === "cards") {
        cards.length = 0;
        drawCards();
      }
      if (key === "photos") {
        photos.length = 0;
        drawPhotos();
      }
      if (key === "poll")
        pollInputs.forEach((input, i) => {
          input.value = "";
          input.hidden = i >= 2;
        });
      if (key === "trade" && swapReady) {
        swap.give.length = 0;
        swap.want.length = 0;
        tradeEditor(select("[data-post-trade]"), swap, () => {
          error.textContent = "";
        });
      }
      showTile(key, false);
    };
  addChoice.onclick = () => {
    const next = pollInputs.find((input) => input.hidden);
    if (next) {
      next.hidden = false;
      next.focus();
    }
    drawTools();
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
      showTile("photos", true);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      loadingPhoto = false;
      syncSubmit();
    }
  };
  const leave = () => (back ? back() : closeModal());
  select("[data-post-cancel]").onclick = leave;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (loadingPhoto || sending) return;
    error.textContent = "";
    if (isTrade()) return publishTrade();
    const kind = isPoll() ? "poll" : "text";
    const body = textField.value.trim();
    const options = isPoll()
      ? pollInputs.map((input) => input.value.trim()).filter(Boolean)
      : [];
    if (kind === "poll" && !body) {
      error.textContent = "Écris la question de ton sondage.";
      return textField.focus();
    }
    if (kind === "poll" && options.length < 2) {
      error.textContent = "Ajoute au moins deux choix au sondage.";
      return;
    }
    if (!cards.length && !photos.length && !body) {
      error.textContent = "Écris un texte, ajoute une carte ou une photo.";
      return textField.focus();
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
      });
      if (!result) return;
      if (form.isConnected && form.closest("dialog").open) leave();
      toast("Ta publication a été ajoutée.");
      done();
      Push.inviteSoon();
    } catch (e) {
      error.textContent = e.message;
    } finally {
      sending = false;
      syncSubmit();
    }
  };
  // Publier → Échange : la proposition part dans Fil → Échanges.
  const publishTrade = async () => {
    if (!swap.give.length || !swap.want.length) {
      error.textContent = "Choisis au moins une carte de chaque côté.";
      return;
    }
    sending = true;
    syncSubmit();
    try {
      const result = await Trades.act("publish", {
        give: swap.give,
        want: swap.want,
        text: textField.value.trim(),
      });
      if (!result) return;
      Trades.changed();
      Trades.scope = "mes";
      if (form.isConnected && form.closest("dialog").open) closeModal();
      toast("Ta proposition d’échange est en ligne !");
      openCommunity("echanges");
    } catch (e) {
      error.textContent = e.message;
    } finally {
      sending = false;
      syncSubmit();
    }
  };
  // Partage depuis la fiche d'une carte : texte et carte déjà ajoutés.
  if (preset.body) textField.value = preset.body;
  for (const id of preset.cards || [])
    if (byCard.has(id) && !cards.includes(id) && cards.length < 4)
      cards.push(id);
  drawCards();
  drawPhotos();
  if (cards.length) tile("cards").hidden = false;
  drawTools();
  // Bouton rond de Fil → Échanges : la proposition d'échange déjà ouverte.
  if (preset.trade) select('[data-post-tool="trade"]').click();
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
