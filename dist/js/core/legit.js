/**
 * Authentification de cartes (Espace Commu, maquette validée) : pastille
 * « Authentification de cartes » du Fil. Serveur : /api/community/legit
 * (server/legit.cjs, migration 029).
 * - Pastilles Toutes (les demandes des autres) · Mes demandes, puis une tuile
 *   de verre par demande : joueur, « Vote en cours » ou le verdict, la carte,
 *   les photos Recto / Verso / Gros plan, le message, les boutons
 *   ✅ Authentique / ❌ Contrefaçon, ou les résultats en barres une fois
 *   qu'on a voté (l'auteur et tout le monde après la fin du vote les voient
 *   aussi), le nombre de votes, le temps restant et « 💬 N avis › ».
 * - Toucher une demande ouvre sa page (« ‹ Authentification ») : verdict
 *   final, la demande, les avis avec le vote de chacun et « Donne ton avis… ».
 * - Bouton rond (bouclier + ＋) : la fenêtre « Authentifier » (message, carte,
 *   photos recto et verso obligatoires, gros plan conseillé, durée du vote).
 */
const LEGIT_API = "/api/community/legit";
const LEGIT_SCOPES = [
  ["all", "Toutes"],
  ["mine", "Mes demandes"],
];
const LEGIT_DURATIONS = [
  ["24h", "24 h"],
  ["3j", "3 jours"],
  ["7j", "7 jours"],
];
const LEGIT_PHOTOS = [
  ["Recto", "obligatoire"],
  ["Verso", "obligatoire"],
  ["Gros plan", "conseillé"],
];
const LEGIT_ICONS = {
  shield:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  zoom: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8v6M8 11h6"/></svg>',
  camera:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  check:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  card: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h5"/></svg>',
  send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
};

const Legit = {
  scope: "all",
  items: [],
  next: null,
  failed: false,
  loading: false,
  ticket: 0,
  open: null, // id de la demande ouverte (page « Authentification »)
  detail: null, // { check, reviews }
};

async function legitRequest(path, body) {
  if (body && !Offline.canWrite()) return null;
  const response = await fetch(LEGIT_API + path, {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(body?.photos?.length ? 60000 : 15000),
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

// « encore 23 h », « encore 3 j », « encore 12 min ».
function legitLeft(endsAt) {
  const minutes = (new Date(endsAt).getTime() - Date.now()) / 60000;
  if (minutes < 60) return `encore ${Math.max(1, Math.ceil(minutes))} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `encore ${hours} h`;
  return `encore ${Math.round(hours / 24)} j`;
}

function legitClosed(check) {
  return check.closed || new Date(check.endsAt).getTime() <= Date.now();
}

function legitPercents(check) {
  const total = (check.ok || 0) + (check.fake || 0);
  const ok = total ? Math.round((100 * check.ok) / total) : 0;
  return { total, ok, fake: total ? 100 - ok : 0 };
}

function legitCardLine(check) {
  const card = byCard.get(check.cardId);
  return card
    ? `${card.setName || ""} · ${card.localId}${card.official ? "/" + card.official : ""}`
    : "";
}

// Pastille en haut à droite : « Vote en cours » ou le verdict final.
function legitPill(check) {
  if (!legitClosed(check)) return '<span class="lg-pill">Vote en cours</span>';
  const { total, ok } = legitPercents(check);
  if (!total) return '<span class="lg-pill">Vote terminé</span>';
  return ok >= 50
    ? '<span class="lg-pill ok">Authentique ✅</span>'
    : '<span class="lg-pill fake">Contrefaçon ❌</span>';
}

function legitPhotoSrc(check, position) {
  return `${LEGIT_API}/${encodeURIComponent(check.id)}/photo/${position}`;
}

// Photos Recto / Verso / Gros plan. Sans photo (demandes fictives de
// l'essai), l'image de la carte du catalogue et un dos dessiné.
function legitPhotos(check) {
  const card = byCard.get(check.cardId);
  const shots = check.photoCount
    ? LEGIT_PHOTOS.slice(0, check.photoCount).map(([label], i) => ({
        label,
        html: `<img src="${legitPhotoSrc(check, i + 1)}" alt="" loading="lazy" data-on-error="remove">`,
      }))
    : [
        {
          label: "Recto",
          html: avatarSource(card)
            ? `<img src="${esc(avatarSource(card))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">`
            : "",
        },
        { label: "Verso", html: "", back: true },
      ];
  return `<div class="lg-photos" role="group" aria-label="Photos de la carte">${shots
    .map(
      (shot, i) =>
        `<button type="button" class="lg-shot${shot.back ? " back" : ""}" data-lg-photo="${i}" aria-label="Agrandir : ${shot.label}">${shot.html}<span>${shot.label}</span></button>`,
    )
    .join("")}</div>`;
}

function legitResults(check) {
  const { ok, fake } = legitPercents(check);
  const mine = (verdict) => (check.myVote === verdict ? " · ton vote" : "");
  return `<div class="lg-results">
    <div class="lg-bar ok"><i style="width:${ok}%"></i><span><b>✅ Authentique${mine("ok")}</b><b>${ok} %</b></span></div>
    <div class="lg-bar fake"><i style="width:${fake}%"></i><span><b>❌ Contrefaçon${mine("fake")}</b><b>${fake} %</b></span></div>
  </div>`;
}

function legitArticle(check, { page = false } = {}) {
  const closed = legitClosed(check);
  const canVote = !closed && !check.mine && !check.myVote;
  const votes = `${check.votes} vote${check.votes > 1 ? "s" : ""} · ${closed ? "vote terminé" : legitLeft(check.endsAt)}`;
  const name = check.mine ? "Moi" : check.author.displayName;
  return `<article class="cm-post lg-card" data-lg-id="${esc(check.id)}">
    <div class="cm-post-head">
      <button class="cm-post-author" type="button" data-lg-author aria-label="${esc(check.mine ? "Voir mon profil" : "Voir le profil de " + check.author.displayName)}">
        ${profileAvatar(check.author.displayName, check.author.avatarCardId, "small")}
        <span><b>${esc(name)}</b><small>Authentification · <time datetime="${esc(check.createdAt)}">${communityAgo(check.createdAt)}</time></small></span>
      </button>
      ${legitPill(check)}
      ${page ? `<button class="cm-icon-button lg-menu" type="button" data-lg-menu aria-label="Options">${COMMU_ICONS.more}</button>` : ""}
    </div>
    <button type="button" class="lg-title" data-lg-open${page ? ' tabindex="-1"' : ""}><b>${esc(check.cardName)}</b><small>${esc(legitCardLine(check))}</small></button>
    ${legitPhotos(check)}
    ${check.caption ? `<p class="lg-caption">${esc(check.caption)}</p>` : ""}
    ${
      canVote
        ? `<div class="lg-vote"><button type="button" class="ok" data-lg-vote="ok">✅ Authentique</button><button type="button" class="fake" data-lg-vote="fake">❌ Contrefaçon</button></div>`
        : check.showResults
          ? legitResults(check)
          : ""
    }
    <div class="lg-foot">
      <span>${votes}</span>
      ${
        page
          ? `<span>💬 ${check.reviews} avis</span>`
          : `<button type="button" data-lg-open>💬 ${check.reviews} avis ›</button>`
      }
    </div>
  </article>`;
}

// ---------- Liste (pastille du Fil) ----------
function legitView(main) {
  if (Legit.open) return legitPage(main);
  main.innerHTML = `<section class="cm-page lg-page" aria-label="Authentification de cartes">
    ${communityTabs()}
    <div class="lg-scopes" role="group" aria-label="Demandes">${LEGIT_SCOPES.map(
      ([id, label]) =>
        `<button type="button" data-lg-scope="${id}" aria-pressed="${Legit.scope === id}">${label}</button>`,
    ).join("")}</div>
    <div class="lg-list" id="lg-list"></div>
    <p class="cm-empty" id="lg-empty"></p>
    <button type="button" class="cm-button wide" id="lg-more" hidden>Voir plus</button>
  </section>
  <button type="button" class="mk-fab lg-fab" id="lg-new" aria-label="Faire authentifier une carte">${LEGIT_ICONS.shield}<span aria-hidden="true">${COMMU_ICONS.plus}</span></button>`;
  bindCommunityTabs(main);
  for (const button of main.querySelectorAll("[data-lg-scope]"))
    button.onclick = () => {
      if (Legit.scope === button.dataset.lgScope) return;
      Legit.scope = button.dataset.lgScope;
      for (const b of main.querySelectorAll("[data-lg-scope]"))
        b.setAttribute("aria-pressed", String(b === button));
      loadLegit();
    };
  $("#lg-more").onclick = () => loadLegit(true);
  $("#lg-new").onclick = () => openLegitComposer();
  $("#lg-list").onclick = (event) => legitClick(event, Legit.items);
  drawLegit();
  loadLegit();
}

async function loadLegit(more = false) {
  const ticket = ++Legit.ticket;
  const params = new URLSearchParams();
  if (Legit.scope !== "all") params.set("scope", Legit.scope);
  if (more && Legit.next) params.set("before", Legit.next);
  Legit.loading = true;
  if (!more) drawLegit();
  try {
    const query = params.toString();
    const result = await legitRequest(query ? "?" + query : "");
    if (ticket !== Legit.ticket) return;
    Legit.items = more ? [...Legit.items, ...result.items] : result.items;
    Legit.next = result.next;
    Legit.failed = false;
  } catch {
    if (ticket !== Legit.ticket) return;
    Legit.failed = true;
    if (!more) Legit.items = [];
  }
  Legit.loading = false;
  drawLegit();
}

function drawLegit() {
  const list = $("#lg-list");
  if (!list) return;
  if (Legit.loading && !Legit.items.length)
    list.innerHTML =
      '<span class="cm-post lg-skeleton" aria-hidden="true"></span>'.repeat(2);
  else list.innerHTML = Legit.items.map((c) => legitArticle(c)).join("");
  $("#lg-empty").textContent = Legit.loading
    ? ""
    : Legit.failed
      ? "Les authentifications n’ont pas pu être chargées."
      : Legit.items.length
        ? ""
        : Legit.scope === "mine"
          ? "Tu n’as encore rien fait vérifier."
          : "Aucune carte à vérifier pour l’instant.";
  $("#lg-more").hidden = !Legit.next || Legit.loading;
}

// Un appui dans une demande (liste ou page).
function legitClick(event, items) {
  const article = event.target.closest("[data-lg-id]");
  const check = items.find((c) => c.id === article?.dataset.lgId);
  if (!check) return;
  const photo = event.target.closest("[data-lg-photo]");
  const vote = event.target.closest("[data-lg-vote]");
  if (vote) return legitVote(check, vote.dataset.lgVote, vote);
  if (event.target.closest("[data-lg-author]"))
    return openPlayer(check.mine ? "me" : check.author.handle);
  if (event.target.closest("[data-lg-menu]")) return legitMenu(check);
  if (photo && Legit.open === check.id)
    return openLegitPhotos(check, Number(photo.dataset.lgPhoto));
  if (photo || event.target.closest("[data-lg-open]")) openLegit(check.id);
}

async function legitVote(check, verdict, button) {
  const group = button.closest(".lg-vote");
  for (const b of group.querySelectorAll("button")) b.disabled = true;
  try {
    if (!(await legitRequest("/vote", { id: check.id, verdict }))) return;
    navigator.vibrate?.(15);
    const { check: fresh } = await legitRequest(
      "/" + encodeURIComponent(check.id),
    );
    // La demande se redessine là où elle est (liste ou page).
    const replace = (list) => {
      const i = list.findIndex((c) => c.id === fresh.id);
      if (i >= 0) list[i] = fresh;
    };
    replace(Legit.items);
    if (Legit.detail?.check.id === fresh.id) Legit.detail.check = fresh;
    const article = document.querySelector(
      `[data-lg-id="${CSS.escape(fresh.id)}"]`,
    );
    if (article)
      article.outerHTML = legitArticle(fresh, {
        page: Legit.open === fresh.id,
      });
  } catch (e) {
    toast(e.message, "warning");
    for (const b of group.querySelectorAll("button")) b.disabled = false;
  }
}

// ---------- Page d'une demande ----------
function openLegit(id) {
  Legit.open = id;
  Legit.detail = null;
  openCommunity("vraifaux");
  window.scrollTo(0, 0);
}

function closeLegit() {
  Legit.open = null;
  Legit.detail = null;
  openCommunity("vraifaux");
}

async function legitPage(main) {
  commuSubPage("Authentification", closeLegit);
  const id = Legit.open;
  main.innerHTML = `<section class="cm-page lg-page lg-detail" aria-label="Authentification">
    <div id="lg-detail"><span class="cm-post lg-skeleton" aria-hidden="true"></span></div>
  </section>`;
  commuBackButton(main);
  try {
    Legit.detail = await legitRequest("/" + encodeURIComponent(id));
  } catch (e) {
    if (Legit.open !== id) return;
    $("#lg-detail").innerHTML = `<p class="cm-empty">${esc(e.message)}</p>`;
    return;
  }
  if (Legit.open !== id || page !== "Communauté") return;
  drawLegitPage();
}

function drawLegitPage() {
  const host = $("#lg-detail");
  if (!host || !Legit.detail) return;
  const { check, reviews } = Legit.detail;
  const { total, ok, fake } = legitPercents(check);
  const verdict =
    legitClosed(check) && total
      ? `<div class="lg-verdict ${ok >= 50 ? "ok" : "fake"}">
        <span aria-hidden="true">${ok >= 50 ? "✅" : "❌"}</span>
        <b>${ok >= 50 ? `Authentique à ${ok} %` : `Contrefaçon à ${fake} %`}</b>
        <small>Verdict final · ${total} vote${total > 1 ? "s" : ""}</small>
      </div>`
      : "";
  host.innerHTML = `${verdict}
    ${legitArticle(check, { page: true })}
    <p class="lg-note">Avis de la communauté, pas une expertise officielle.</p>
    <h2 class="cm-section">${reviews.length} avis</h2>
    <div class="lg-reviews">${
      reviews.length
        ? reviews.map((r) => legitReview(r, check)).join("")
        : '<p class="cm-tile lg-none">Pas encore d’avis.</p>'
    }</div>
    <form class="lg-write" id="lg-write" novalidate>
      <input id="lg-review-text" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Donne ton avis…" aria-label="Donne ton avis">
      <button type="submit" aria-label="Publier l’avis">${LEGIT_ICONS.send}</button>
    </form>
    <p class="auth-error lg-error" id="lg-review-error" role="alert"></p>`;
  host.onclick = (event) => {
    const more = event.target.closest("[data-lg-review-menu]");
    if (more) {
      const review = reviews.find((r) => r.id === more.dataset.lgReviewMenu);
      if (review) return legitReviewMenu(review);
    }
    const author = event.target.closest("[data-lg-review-author]");
    if (author) return openPlayer(author.dataset.lgReviewAuthor || "me");
    legitClick(event, [check]);
  };
  const form = $("#lg-write");
  const input = $("#lg-review-text");
  const error = $("#lg-review-error");
  input.oninput = () => (error.textContent = "");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      if (!(await legitRequest("/review", { id: check.id, body }))) return;
      input.value = "";
      await reloadLegitPage();
      window.scrollTo(0, document.body.scrollHeight);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
}

async function reloadLegitPage() {
  const id = Legit.open;
  if (!id) return;
  try {
    const detail = await legitRequest("/" + encodeURIComponent(id));
    if (Legit.open !== id) return;
    Legit.detail = detail;
    drawLegitPage();
  } catch (e) {
    toast(e.message, "warning");
    closeLegit();
  }
}

function legitReview(review, check) {
  const byAuthor = review.author.id === check.author.id;
  const tag = byAuthor
    ? '<span class="lg-tag">Auteur</span>'
    : review.vote === "ok"
      ? '<span class="lg-tag ok">✅ Authentique</span>'
      : review.vote === "fake"
        ? '<span class="lg-tag fake">❌ Contrefaçon</span>'
        : '<span class="lg-tag">Pas voté</span>';
  const name = review.mine ? "Moi" : review.author.displayName;
  return `<div class="cm-tile lg-review">
    <button type="button" class="lg-review-avatar" data-lg-review-author="${esc(review.mine ? "me" : review.author.handle)}" aria-label="${esc("Voir le profil de " + review.author.displayName)}">${profileAvatar(review.author.displayName, review.author.avatarCardId, "small")}</button>
    <div class="lg-review-body">
      <div class="lg-review-head"><b>${esc(name)}</b>${tag}<time datetime="${esc(review.createdAt)}">${communityAgo(review.createdAt)}</time></div>
      <p>${esc(review.body)}</p>
    </div>
    <button type="button" class="lg-review-more" data-lg-review-menu="${esc(review.id)}" aria-label="Options de l’avis">${COMMU_ICONS.more}</button>
  </div>`;
}

// ⋯ de la demande : la retirer (la mienne) ou la signaler / bloquer.
function legitMenu(check) {
  if (check.mine)
    return commuSheet("Ta demande", [
      {
        icon: "🗑",
        label: "Retirer la demande",
        danger: true,
        keep: true,
        run: () =>
          commuConfirm("Retirer la demande ?", "Retirer", async () => {
            if (!(await legitRequest("/remove", { id: check.id })))
              return false;
            toast("Demande retirée.");
            closeLegit();
          }),
      },
    ]);
  legitOthersMenu(check.author, { kind: "legit", id: check.id });
}

function legitReviewMenu(review) {
  if (review.mine)
    return commuSheet("Ton avis", [
      {
        icon: "🗑",
        label: "Retirer mon avis",
        danger: true,
        keep: true,
        run: () =>
          commuConfirm("Retirer ton avis ?", "Retirer", async () => {
            if (!(await legitRequest("/remove-review", { id: review.id })))
              return false;
            toast("Avis retiré.");
            reloadLegitPage();
          }),
      },
    ]);
  legitOthersMenu(review.author, { kind: "legit_review", id: review.id });
}

function legitOthersMenu(author, target) {
  const name = author.displayName;
  const refresh = () => {
    if (Legit.open) reloadLegitPage();
  };
  commuSheet(name, [
    {
      icon: "⚑",
      label:
        target.kind === "legit" ? "Signaler la demande" : "Signaler l’avis",
      danger: true,
      keep: true,
      run: () => legitReport({ ...target, name }, refresh),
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
          if (target.kind === "legit") closeLegit();
          else refresh();
        }),
    },
  ]);
}

// Même fenêtre de signalement que le reste de l'Espace Commu.
function legitReport({ kind, id, name }, refresh) {
  modal(`<form class="auth-panel privacy-form chat-report-form" data-lg-report-form>
    <h2>${kind === "legit" ? "Signaler une authentification" : "Signaler un avis"}</h2>
    <div class="privacy-options" role="radiogroup" aria-label="Motif">
      ${MESSAGE_REASONS.map(
        ([key, text]) =>
          `<label class="privacy-option"><input type="radio" name="reason" value="${key}" required><span><b>${text}</b></span></label>`,
      ).join("")}
    </div>
    <label class="privacy-value"><input type="checkbox" name="block" checked><span><b>Bloquer aussi ${esc(name)}</b></span></label>
    <p class="auth-error" role="alert"></p>
    <div class="profile-actions">
      <button type="button" class="secondary" data-lg-cancel>Annuler</button>
      <button type="submit" class="primary">Signaler</button>
    </div>
  </form>`);
  const form = $("[data-lg-report-form]");
  form.querySelector("[data-lg-cancel]").onclick = closeModal;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    if (!form.elements.reason.value) {
      form.querySelector(".auth-error").textContent = "Choisis un motif.";
      return;
    }
    button.disabled = true;
    try {
      const result = await legitRequest("/report", {
        kind,
        id,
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
        if (kind === "legit") closeLegit();
        else refresh?.();
      }
    } catch (e) {
      form.querySelector(".auth-error").textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
}

// Les photos en grand, avec Recto / Verso / Gros plan pour passer de l'une à
// l'autre.
function openLegitPhotos(check, start = 0) {
  const card = byCard.get(check.cardId);
  const shots = check.photoCount
    ? LEGIT_PHOTOS.slice(0, check.photoCount).map(([label], i) => ({
        label,
        src: legitPhotoSrc(check, i + 1),
      }))
    : avatarSource(card, true)
      ? [{ label: "Recto", src: avatarSource(card, true), remote: true }]
      : [];
  if (!shots.length) return;
  let index = Math.min(start, shots.length - 1);
  modal(`<div class="post-composer lg-viewer" role="dialog" aria-label="Photos de ${esc(check.cardName)}">
    <div class="pc-head"><div class="pc-bar">
      <button type="button" class="pc-round" data-lg-close aria-label="Fermer">${POST_ICONS.close}</button>
      <h2>${esc(check.cardName)}</h2>
    </div></div>
    <div class="pc-body">
      <div class="lg-viewer-photo"></div>
      ${
        shots.length > 1
          ? `<div class="cm-pills cm-pills-fill" role="group" aria-label="Photo">${shots
              .map(
                (s, i) =>
                  `<button type="button" data-lg-shot="${i}" aria-pressed="${i === index}">${s.label}</button>`,
              )
              .join("")}</div>`
          : ""
      }
    </div>
  </div>`);
  const root = $("#modalbody .lg-viewer");
  root.querySelector("[data-lg-close]").onclick = closeModal;
  const draw = () => {
    const shot = shots[index];
    root.querySelector(".lg-viewer-photo").innerHTML =
      `<img src="${esc(shot.src)}" alt="${esc(shot.label)}"${shot.remote ? ' referrerpolicy="no-referrer"' : ""} data-on-error="remove">`;
    for (const b of root.querySelectorAll("[data-lg-shot]"))
      b.setAttribute(
        "aria-pressed",
        String(Number(b.dataset.lgShot) === index),
      );
  };
  for (const b of root.querySelectorAll("[data-lg-shot]"))
    b.onclick = () => {
      index = Number(b.dataset.lgShot);
      draw();
    };
  draw();
}

/**
 * Fenêtre « Authentifier » (maquette) : 1. Ton message et la carte, 2. Photos
 * de ta carte (recto et verso obligatoires, gros plan conseillé), 3. Sondage
 * Authentique / Contrefaçon ajouté d'office et la durée du vote. Le bouton
 * rouge « Lancer l'authentification » s'allume quand le recto, le verso et la
 * carte sont là.
 */
function openLegitComposer() {
  const draft = { cardId: null, duration: "24h", photos: [null, null, null] };
  modal(`<form class="post-composer lg-compose" novalidate>
    <div class="pc-head"><div class="pc-bar">
      <button type="button" class="pc-round" data-lg-cancel aria-label="Fermer">${POST_ICONS.close}</button>
      <h2>Authentifier</h2>
    </div></div>
    <div class="pc-body">
      <section class="pc-tile">
        <b class="lg-step">1. Ton message</b>
        <textarea id="lg-caption" rows="3" maxlength="500" class="lg-textarea" placeholder="D’où vient ta carte ? Qu’est-ce qui te fait douter ?" aria-label="Ton message"></textarea>
        <div class="lg-chosen" data-lg-chosen hidden></div>
        <label class="lg-find"><span aria-hidden="true">${COMMU_ICONS.search}</span><input id="lg-find-card" type="search" maxlength="100" autocomplete="off" enterkeyhint="search" placeholder="Quelle carte ?" aria-label="Chercher ta carte"></label>
        <div class="pc-results" data-lg-results></div>
      </section>
      <section class="pc-tile">
        <div class="lg-step-row"><b class="lg-step">2. Photos de ta carte</b><span class="lg-required">Obligatoire</span></div>
        <div class="lg-slots">${LEGIT_PHOTOS.map(
          ([label], i) =>
            `<button type="button" class="lg-slot" data-lg-slot="${i}" aria-label="${label}"></button>`,
        ).join("")}</div>
        <input id="lg-photo-input" type="file" accept="image/jpeg,image/png,image/webp" hidden>
      </section>
      <section class="pc-tile">
        <div class="lg-step-row"><b class="lg-step">3. Sondage</b><small class="lg-auto">${LEGIT_ICONS.check}Ajouté automatiquement</small></div>
        <div class="lg-vote lg-vote-preview" aria-hidden="true"><span class="ok">✅ Authentique</span><span class="fake">❌ Contrefaçon</span></div>
        <b class="lg-sub">Durée du vote</b>
        <div class="lg-durations" role="group" aria-label="Durée du vote">${LEGIT_DURATIONS.map(
          ([id, label]) =>
            `<button type="button" data-lg-duration="${id}" aria-pressed="${id === draft.duration}">${label}</button>`,
        ).join("")}</div>
      </section>
      <p class="lg-compose-error" role="alert"></p>
    </div>
    <div class="pc-foot"><button class="pc-publish lg-launch" type="submit">Lancer l’authentification</button></div>
  </form>`);
  const form = $("#modalbody .lg-compose");
  const select = (s) => form.querySelector(s);
  const error = select(".lg-compose-error");
  const find = select("#lg-find-card");
  const results = select("[data-lg-results]");
  const chosen = select("[data-lg-chosen]");
  const photoInput = select("#lg-photo-input");
  const launch = select(".lg-launch");
  let slot = 0;
  let sending = false;
  select("[data-lg-cancel]").onclick = closeModal;

  const ready = () => !!(draft.cardId && draft.photos[0] && draft.photos[1]);
  const drawLaunch = () => launch.classList.toggle("ready", ready());

  for (const button of form.querySelectorAll("[data-lg-duration]"))
    button.onclick = () => {
      draft.duration = button.dataset.lgDuration;
      for (const b of form.querySelectorAll("[data-lg-duration]"))
        b.setAttribute("aria-pressed", String(b === button));
    };

  // Carte : recherche dans le catalogue, une seule carte.
  const drawChosen = () => {
    const card = draft.cardId ? byCard.get(draft.cardId) : null;
    chosen.hidden = !card;
    select(".lg-find").hidden = !!card;
    results.hidden = !!card;
    drawLaunch();
    if (!card) return chosen.replaceChildren();
    const src = avatarSource(card);
    chosen.innerHTML = `<span class="pc-art">${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span>
      <span class="lg-chosen-text"><b>${esc(card.name)}</b><small>${esc(card.setName || "")} · ${cardNumber(card)}</small></span>
      <button type="button" class="pc-round pc-small" data-lg-unpick aria-label="Changer de carte">${POST_ICONS.close}</button>`;
    chosen.querySelector("[data-lg-unpick]").onclick = () => {
      draft.cardId = null;
      drawChosen();
      find.focus();
    };
  };
  const drawResults = () => {
    const query = find.value.trim();
    if (!query) return results.replaceChildren();
    const search = cardSearch(query);
    const matches = [];
    const collect = () => {
      for (const card of byCard.values()) {
        if (search.test(card)) matches.push(card);
        if (matches.length >= 12) break;
      }
    };
    collect();
    if (!matches.length && search.relax()) collect();
    results.innerHTML =
      matches
        .map((card) => {
          const src = avatarSource(card);
          return `<button type="button" class="pc-pick" data-lg-pick="${esc(card.id)}" aria-label="${esc(card.name)} (${esc(card.setName || "")} · ${cardNumber(card)})">
        <span class="pc-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span>
        <small>${esc(card.name)}</small><small class="pc-num">${cardNumber(card)}</small></button>`;
        })
        .join("") || '<p class="pc-empty">Aucune carte trouvée.</p>';
    for (const button of results.querySelectorAll("[data-lg-pick]"))
      button.onclick = () => {
        draft.cardId = button.dataset.lgPick;
        find.value = "";
        results.replaceChildren();
        error.textContent = "";
        drawChosen();
      };
  };
  let pending = 0;
  find.oninput = () => {
    clearTimeout(pending);
    pending = setTimeout(drawResults, 150);
  };

  // Photos : recto, verso, gros plan.
  const drawSlots = () => {
    for (const button of form.querySelectorAll("[data-lg-slot]")) {
      const i = Number(button.dataset.lgSlot);
      const [label, need] = LEGIT_PHOTOS[i];
      const photo = draft.photos[i];
      button.classList.toggle("on", !!photo);
      button.innerHTML = photo
        ? `<img src="${esc(photo)}" alt=""><span>${label}</span>`
        : `${i === 2 ? LEGIT_ICONS.zoom : LEGIT_ICONS.camera}<b>${label}</b><small>${need}</small>`;
    }
    drawLaunch();
  };
  for (const button of form.querySelectorAll("[data-lg-slot]"))
    button.onclick = () => {
      slot = Number(button.dataset.lgSlot);
      photoInput.value = "";
      photoInput.click();
    };
  photoInput.onchange = async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    try {
      draft.photos[slot] = await preparePostPhoto(file);
      error.textContent = "";
    } catch (e) {
      error.textContent = e.message;
    }
    drawSlots();
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sending) return;
    if (!draft.photos[0] || !draft.photos[1]) {
      error.textContent = "Ajoute au moins le recto et le verso de ta carte 📷";
      return;
    }
    if (!draft.cardId) {
      error.textContent = "Choisis ta carte.";
      return;
    }
    sending = true;
    launch.disabled = true;
    try {
      const created = await legitRequest("/create", {
        cardId: draft.cardId,
        caption: select("#lg-caption").value,
        duration: draft.duration,
        photos: draft.photos.filter(Boolean),
      });
      if (!created) return;
      closeModal();
      toast("Ta carte est en vérification ! Le vote est lancé.");
      Legit.scope = "mine";
      Legit.open = null;
      openCommunity("vraifaux");
    } catch (e) {
      error.textContent = e.message;
    } finally {
      sending = false;
      launch.disabled = false;
    }
  };
  drawChosen();
  drawSlots();
}
