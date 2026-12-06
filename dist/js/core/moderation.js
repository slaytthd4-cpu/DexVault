/**
 * Modération (docs/COMMUNAUTE.md, « Brique Modération ») : page réservée aux
 * modérateurs, ouverte depuis Mon compte → 🛡️ Modération. Serveur :
 * /api/moderation (server/moderation.cjs) ; la base vérifie elle-même que le
 * compte est modérateur.
 * - « À traiter » : signalements des messages, nouveautés, profils et posts, avec
 *   Masquer (le contenu disparaît pour tout le monde), Suspendre (avec un
 *   motif ; le contenu est aussi masqué) ou Classer (rien à faire).
 * - « Comptes suspendus » : Lever la suspension.
 */
const MODERATION_SUSPEND_MAX = 300;
const MODERATION_KINDS = {
  message: "💬 Message",
  activity: "📰 Nouveauté du fil",
  post: "📰 Publication",
  reply: "💬 Réponse",
  profile: "👤 Profil",
};

const Moderation = {
  data: null, // { reports, suspended }
  failed: false,
  loading: null,
  tab: "reports",
  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const response = await fetch("/api/moderation", {
          credentials: "same-origin",
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error();
        this.data = await response.json();
        this.failed = false;
      } catch {
        this.failed = !this.data;
      } finally {
        this.loading = null;
      }
      return this.data;
    })();
    return this.loading;
  },
  async act(action, body) {
    if (!Offline.canWrite()) return null;
    const response = await fetch("/api/moderation/" + action, {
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
};

function moderationPlayer(p) {
  if (!p) return "<i>compte supprimé</i>";
  return `<b>${esc(p.displayName)}</b>${p.handle ? ` <small>@${esc(p.handle)}</small>` : ""}`;
}

function moderationReport(r, i) {
  const notes = [
    r.reportsAgainst > 1
      ? `<b>${r.reportsAgainst} signalements</b> contre ce joueur`
      : "",
    r.reportedSuspended ? "déjà suspendu" : "",
    r.hidden ? "contenu déjà masqué" : "",
  ].filter(Boolean);
  return `<li class="moderation-item">
    <div class="moderation-head">
      <span class="moderation-kind">${MODERATION_KINDS[r.kind] || "Signalement"}</span>
      <b class="moderation-reason">${esc(r.reason)}</b>
      <small>${esc(communityAgo(r.at))}</small>
    </div>
    <blockquote class="moderation-excerpt">${esc(r.excerpt)}</blockquote>
    ${r.photos?.length ? `<div class="moderation-photos">${r.photos.map((url, index) => `<a href="${esc(url)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(url)}" alt="Voir la photo signalée ${index + 1} en grand"></a>`).join("")}</div>` : ""}
    <p class="moderation-who">Auteur : ${moderationPlayer(r.reported)}<br>Signalé par : ${moderationPlayer(r.reporter)}</p>
    ${notes.length ? `<p class="moderation-notes">${notes.join(" · ")}</p>` : ""}
    <div class="moderation-actions">
      <button type="button" class="secondary" data-decide="dismiss" data-i="${i}">Classer</button>
      <button type="button" class="secondary" data-decide="hide" data-i="${i}">Masquer</button>
      <button type="button" class="primary moderation-suspend" data-decide="suspend" data-i="${i}"${!r.reported || r.reportedSuspended ? " disabled" : ""}>Suspendre</button>
    </div>
  </li>`;
}

function moderationView() {
  const main = $("#main");
  if (!Moderation.data && !Moderation.failed) {
    main.innerHTML = `<section class="moderation-page"><span class="skeleton skeleton-row"></span><span class="skeleton skeleton-row"></span></section>`;
    Moderation.load().then(() => page === "Modération" && moderationView());
    return;
  }
  if (!Moderation.data) {
    main.innerHTML = `<section class="moderation-page"><p class="note">La page Modération est momentanément indisponible.</p><button type="button" class="secondary" id="moderation-retry">Réessayer</button></section>`;
    $("#moderation-retry").onclick = () => {
      Moderation.failed = false;
      moderationView();
    };
    return;
  }
  const { reports, suspended } = Moderation.data;
  const tabs = [
    ["reports", "À traiter", reports.length],
    ["suspended", "Comptes suspendus", suspended.length],
  ];
  const list =
    Moderation.tab === "reports"
      ? reports.length
        ? `<ul class="moderation-list">${reports.map(moderationReport).join("")}</ul>`
        : `<p class="moderation-empty">Rien à traiter pour l’instant 🎉</p>`
      : suspended.length
        ? `<ul class="moderation-list">${suspended
            .map(
              (s, i) => `<li class="moderation-item">
          <p class="moderation-who">${moderationPlayer(s)}<br><small>Suspendu ${esc(communityAgo(s.at))}</small></p>
          <blockquote class="moderation-excerpt">${esc(s.reason)}</blockquote>
          <div class="moderation-actions"><button type="button" class="secondary" data-lift="${i}">Lever la suspension</button></div>
        </li>`,
            )
            .join("")}</ul>`
        : `<p class="moderation-empty">Aucun compte suspendu.</p>`;
  main.innerHTML = `<section class="moderation-page">
    <div class="moderation-tabs" role="tablist" aria-label="Modération">${tabs
      .map(
        ([key, label, n]) =>
          `<button type="button" role="tab" class="moderation-tab" data-tab="${key}" aria-selected="${Moderation.tab === key}">${label}${n ? ` <span class="moderation-count">${n}</span>` : ""}</button>`,
      )
      .join("")}</div>
    <p class="note">Masquer fait disparaître le contenu pour tout le monde. Suspendre masque aussi le contenu et empêche le joueur de publier, réagir et écrire ; il peut toujours voir sa collection.</p>
    ${list}
  </section>`;
  main.querySelectorAll("[data-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        Moderation.tab = b.dataset.tab;
        moderationView();
      }),
  );
  main.querySelectorAll("[data-decide]").forEach(
    (b) =>
      (b.onclick = () => {
        const r = reports[Number(b.dataset.i)];
        if (b.dataset.decide === "suspend") return moderationSuspend(r);
        moderationRun(b, "decide", {
          kind: r.kind,
          id: r.id,
          decision: b.dataset.decide,
        });
      }),
  );
  main.querySelectorAll("[data-lift]").forEach(
    (b) =>
      (b.onclick = () =>
        moderationRun(b, "unsuspend", {
          id: suspended[Number(b.dataset.lift)].id,
        })),
  );
  // Liste rechargée à chaque ouverture (signalements arrivés entre-temps).
  if (!Moderation.loading && Date.now() - (Moderation.loadedAt || 0) > 30000) {
    Moderation.loadedAt = Date.now();
    Moderation.load().then(() => page === "Modération" && moderationView());
  }
}

const MODERATION_DONE = {
  hidden: "Contenu masqué.",
  dismissed: "Signalement classé.",
  suspended: "Compte suspendu et contenu masqué.",
  lifted: "Suspension levée.",
};

async function moderationRun(button, action, body) {
  button.disabled = true;
  try {
    const result = await Moderation.act(action, body);
    if (!result) return (button.disabled = false);
    await Moderation.load();
    if (page === "Modération") moderationView();
    toast(
      result.already
        ? "Ce signalement était déjà traité."
        : MODERATION_DONE[result.status] || "C’est fait.",
    );
  } catch (e) {
    button.disabled = false;
    toast(e.message, "warning");
  }
}

// Suspendre : le motif est obligatoire (il reste dans la base).
function moderationSuspend(r) {
  modal(`<form class="auth-panel moderation-form" id="moderation-suspend-form">
    <h2>Suspendre ${esc(r.reported.displayName)} ?</h2>
    <p class="note">Le contenu signalé est masqué. Ce joueur ne pourra plus publier, réagir, faire coucou, écrire ni demander quelqu’un en ami, jusqu’à ce que tu lèves la suspension.</p>
    <label for="moderation-reason">Motif</label>
    <textarea id="moderation-reason" maxlength="${MODERATION_SUSPEND_MAX}" rows="3" required placeholder="Ex. : insultes répétées dans les messages">${esc(r.reason)}</textarea>
    <p class="auth-error" id="moderation-error" role="alert"></p>
    <div class="profile-actions"><button type="button" class="secondary" id="moderation-cancel">Annuler</button><button type="submit" class="primary moderation-suspend" id="moderation-ok">Suspendre</button></div>
  </form>`);
  $("#moderation-cancel").onclick = closeModal;
  $("#moderation-suspend-form").onsubmit = async (event) => {
    event.preventDefault();
    const reason = $("#moderation-reason").value.trim();
    if (!reason)
      return ($("#moderation-error").textContent = "Écris le motif.");
    const button = $("#moderation-ok");
    button.disabled = true;
    try {
      const result = await Moderation.act("decide", {
        kind: r.kind,
        id: r.id,
        decision: "suspend",
        reason,
      });
      if (!result) return (button.disabled = false);
      closeModal();
      await Moderation.load();
      if (page === "Modération") moderationView();
      toast(MODERATION_DONE[result.status] || "C’est fait.");
    } catch (e) {
      $("#moderation-error").textContent = e.message;
      button.disabled = false;
    }
  };
}
