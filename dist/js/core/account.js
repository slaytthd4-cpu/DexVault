const Account = {
  user: null,
  csrf: "",
  emailAvailable: false,
  devAccess: false, // nouveautés en cours ouvertes à ce compte (server/dev-access.cjs)
  moderator: false, // page Modération (migration 016, server/moderation.cjs)
  channel: null,
  async init() {
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (
      ["verify", "reset"].includes(params.get("account")) &&
      params.has("token")
    ) {
      window.location.replace("/connexion" + window.location.hash);
      return;
    }
    const session = await authRequest("session");
    if (!session.user) {
      await Offline.forget();
      window.location.replace("/connexion");
      return;
    }
    // Moins de 15 ans sans l'accord d'un parent : écran d'attente.
    if (session.user.parentPending) {
      window.location.replace("/connexion?mode=attente");
      return;
    }
    this.user = session.user;
    this.csrf = session.csrf;
    this.emailAvailable = session.emailAvailable;
    this.devAccess = session.devAccess === true;
    this.moderator = session.moderator === true;
    CollectionSync.apply(await CollectionSync.request());
    this.showName();
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel("myvault-account");
      this.channel.onmessage = () => window.location.reload();
    }
    const refresh = () => {
      if (document.visibilityState === "visible") CollectionSync.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", () => {
      CollectionSync.retryAt = 0;
      refresh();
    });
    window.setInterval(refresh, 20000);
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) refresh();
    });
    return this.user;
  },
  showName() {
    $("#account").title = "Mon compte · " + this.user.displayName;
    $("#desktop-account-name").textContent = this.user.displayName;
    $("#desktop-account").title = $("#account").title;
  },
  // Avatar « Mon compte » en haut à droite sur téléphone (la barre du bas
  // n'a plus d'onglet Compte). Redessiné seulement quand il change, en
  // gardant la pastille des demandes d'amis (Friends.showBadge).
  drawHeaderAvatar() {
    const button = $("#account");
    if (!button || !this.user) return;
    const card = PlayerProfile.data?.avatarCardId || "";
    const key = `${this.user.displayName}|${card}|${card && byCard.has(card)}`;
    if (button.dataset.avatar === key) return;
    button.dataset.avatar = key;
    const badge = button.querySelector(".nav-badge");
    button.innerHTML = profileAvatar(this.user.displayName, card, "small");
    if (badge) button.append(badge);
  },
  friendsExpanded: false,
  profile() {
    const typed = $("#friend-handle")?.value;
    const previousPosts = $(".account-social [data-posts-profile]");
    if (typed && !Friends.invite) Friends.invite = typed;
    const copies = state.cards.reduce((n, r) => n + Number(r.qty || 1), 0);
    const wishCount = new Set(
      state.wishes.flatMap((list) => (list.entries || []).map((e) => e.cardId)),
    ).size;
    const p = PlayerProfile.data;
    const f = Friends.data;
    const friendsOpen = $("#account-friends")?.open ?? this.friendsExpanded;
    const attention = this.emailAvailable && !this.user.emailVerified;
    // Nouveautés en cours : visibles seulement des comptes autorisés
    // (server/dev-access.cjs).
    const dev = this.devAccess;
    // Comptes de test : la carte de profil public (js/core/player-profile.js)
    // remplace la carte de Dresseur ; nom, pseudo et avatar viennent de
    // l'appareil, les chiffres de la collection aussi (toujours à jour).
    const me =
      dev && Players.mine
        ? {
            ...Players.mine,
            displayName: this.user.displayName,
            handle: p?.handle ?? Players.mine.handle,
            avatarCardId: p ? p.avatarCardId : Players.mine.avatarCardId,
          }
        : null;
    const versions = new Map();
    for (const r of state.cards)
      if (r.cardId) {
        const key =
          r.cardId + "|" + (r.variant || "").trim().toLocaleLowerCase("fr");
        versions.set(key, (versions.get(key) || 0) + Number(r.qty || 1));
      }
    let doubles = 0;
    for (const q of versions.values()) doubles += Math.max(q - 1, 0);
    const sets = new Set(
      state.cards.map((r) => byCard.get(r.cardId)?.setId).filter(Boolean),
    ).size;
    const stats = { copies, doubles, sets, wishes: wishCount };
    const header = me
      ? `<header class="account-player">${playerCardHtml(me, { account: true, gearDot: attention, stats })}</header>`
      : dev && !Players.mineFailed
        ? `<header class="account-player"><span class="skeleton skeleton-row"></span></header>`
        : null;
    $("#main").innerHTML =
      `<section class="account-page account-social" aria-labelledby="profile-name">
      ${
        header ??
        `<header class="account-hero trainer-card">
        <div class="trainer-identity">
        <button type="button" class="account-avatar-button" id="profile-avatar" aria-label="Modifier mon profil">${profileAvatar(this.user.displayName, p?.avatarCardId)}</button>
        <div class="account-who"><h2 id="profile-name">${esc(this.user.displayName)}</h2>
        ${p?.handle ? `<p class="account-handle">@${esc(p.handle)}</p>` : p ? '<button type="button" class="account-handle-cta" id="profile-handle-cta">Choisir mon pseudo ›</button>' : ""}
        ${p ? `<button type="button" class="account-privacy-chip ${p.visibility === "private" ? "" : "open"}" id="privacy-chip">${p.visibility === "private" ? "🔒 Collection privée" : "👥 Visible par tes amis"}${p.visibility !== "private" && !p.showValue ? " · valeur cachée" : ""}</button>` : ""}${p ? badgeShowcase(myBadgeMetrics(), p.showcase || []) : ""}</div>
        <button type="button" class="account-gear" id="account-gear" aria-label="Réglages du compte"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>${attention ? '<i class="account-gear-dot" aria-label="Une action à faire"></i>' : ""}</button>
        </div>
        <dl class="trainer-stats">
          <div><dt>Cartes</dt><dd>${copies.toLocaleString("fr-FR")}</dd></div>
          <div><dt>Valeur estimée</dt><dd id="account-value">…</dd></div>
        </dl>
      </header>`
      }
      ${
        newNavigation()
          ? `<button type="button" class="trainer-link" id="wishes-open">
        <span aria-hidden="true">💖</span><b>Mes souhaits</b>
        <span>${wishCount ? wishCount.toLocaleString("fr-FR") : ""}</span><i aria-hidden="true">›</i>
      </button>`
          : ""
      }
      <button type="button" class="trainer-link" id="badges-open">
        <span aria-hidden="true">🏅</span><b>Mes badges</b>
        <span id="account-badge-count"></span><i aria-hidden="true">›</i>
      </button>
      ${
        this.moderator
          ? `<button type="button" class="trainer-link" id="moderation-open">
        <span aria-hidden="true">🛡️</span><b>Modération</b>
        <span>Signalements</span><i aria-hidden="true">›</i>
      </button>`
          : ""
      }
      <details id="account-friends"${friendsOpen ? " open" : ""}>
        <summary class="trainer-link">
          <svg class="trainer-friends-icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="9" cy="8" r="3.5"/><path d="M2 20v-2a7 7 0 0 1 14 0v2zm15.5-8a4.5 4.5 0 0 0 0-8 3.5 3.5 0 1 1 0 8M18 20v-2c0-1.9-.6-3.8-1.8-5.3 3.6 0 6.3 2.4 6.3 5.8V20z"/></svg>
          <b>Mes amis</b><span id="account-friend-count"></span><i aria-hidden="true">›</i>
        </summary>
        <div id="friends-host"><span class="skeleton skeleton-row"></span></div>
      </details>
      ${me?.handle ? Posts.profileHtml(me.id) : ""}
      </section>`;
    if ($("#profile-avatar"))
      $("#profile-avatar").onclick = () =>
        PlayerProfile.data && openProfileEditor();
    if ($("#profile-handle-cta"))
      $("#profile-handle-cta").onclick = () => openProfileEditor("handle");
    if ($("#privacy-chip"))
      $("#privacy-chip").onclick = () => openPrivacySettings();
    if ($("#account-gear"))
      $("#account-gear").onclick = () => this.openSettings();
    $("#badges-open").onclick = () => go("Badges");
    if (me) bindPlayerCard(me, $("#main"));
    if (me?.handle) {
      const posts = $(".account-social [data-posts-profile]");
      if (previousPosts?.dataset.postsProfile === me.id)
        posts.replaceWith(previousPosts);
      else Posts.bindProfile(me.id, $("#main"));
    }
    if ($("#moderation-open"))
      $("#moderation-open").onclick = () => go("Modération");
    if ($("#wishes-open"))
      $("#wishes-open").onclick = () => visitSection("Souhaits");
    const friendsPanel = $("#account-friends");
    friendsPanel.ontoggle = () => {
      this.friendsExpanded = friendsPanel.open;
    };
    this.refreshCounts();
    if (f || this.socialFailed) drawFriends();
    // Profil et amis sont chargés à l'ouverture, puis la page se redessine
    // (au plus une fois toutes les 30 secondes, pour voir les nouvelles demandes).
    if (!this.loadingSocial && Date.now() - (this.socialAt || 0) > 30000)
      this.loadingSocial = Promise.all([
        PlayerProfile.data ? null : PlayerProfile.load(),
        dev ? Players.loadMine() : null,
        Friends.load(),
      ]).then(() => {
        this.socialAt = Date.now();
        this.socialFailed = !Friends.data;
        this.loadingSocial = null;
        if (page === "Compte" && $(".account-social")) this.profile();
      });
    loadMarketPrices(
      state.cards.filter((r) => r.cardId).map((r) => r.cardId),
    ).then((ok) => {
      const el = $("#account-value");
      if (el)
        el.textContent = ok ? euros.format(collectionValuation().value) : "—";
      // Les cotes complètent le badge Trésorier.
      if (ok) this.refreshCounts();
    });
  },
  refreshCounts() {
    const counter = $("#account-badge-count");
    if (!counter) return;
    const { earned, total } = badgeSummary(myBadgeMetrics());
    counter.textContent = `${earned} / ${total}`;
    $("#badges-open").setAttribute(
      "aria-label",
      `Mes badges, ${earned} niveaux sur ${total}`,
    );
    $("#account-friend-count").textContent =
      Friends.data?.friends.length ?? (this.socialFailed ? "—" : "…");
  },
  // Fenêtre « Réglages » (engrenage) : profil, confidentialité, compte,
  // export, installation, déconnexion et zone sensible.
  openSettings() {
    const p = PlayerProfile.data;
    const unavailable = !p;
    const [visibilityLabel] = VISIBILITY_LABELS[p?.visibility || "private"];
    modal(`<div class="auth-panel account-v2 account-settings-sheet">
      <h2>Réglages</h2>
      <h3 class="account-section">Mon profil</h3>
      <div class="account-group">
        <button class="account-row" id="profile-edit" type="button" ${unavailable ? "disabled" : ""}><span aria-hidden="true">✎</span><span class="account-row-text">Modifier mon profil<small>${unavailable ? "Momentanément indisponible" : this.devAccess ? "Identité, présentation et visibilité" : "Nom, pseudo et avatar"}</small></span><i aria-hidden="true">›</i></button>
      </div>
      <h3 class="account-section">Notifications</h3>
      <div class="account-group">
        <button class="account-row" id="push-row" type="button"><span aria-hidden="true">🔔</span><span class="account-row-text">Notifications sur ce téléphone<small>…</small></span><i aria-hidden="true">›</i></button>
      </div>
      <h3 class="account-section">Apparence</h3>
      <div class="account-group account-theme">
        <div class="view-switch" role="group" aria-label="Mode nuit">${[
          ["auto", "🌗 Automatique"],
          ["jour", "☀︎ Toujours jour"],
          ["nuit", "☾ Toujours nuit"],
        ]
          .map(
            ([value, label]) =>
              `<button type="button" data-theme-choice="${value}" aria-pressed="${Theme.get() === value}">${label}</button>`,
          )
          .join("")}</div>
      </div>
      <h3 class="account-section">Confidentialité</h3>
      <div class="account-group">
        <button class="account-row" id="privacy-edit" type="button" ${unavailable ? "disabled" : ""}><span aria-hidden="true">🔒</span><span class="account-row-text">Qui peut voir ma collection ?<small>${p ? `${visibilityLabel} · valeur ${p.showValue ? "visible" : "cachée"}` : "Momentanément indisponible"}</small></span><i aria-hidden="true">›</i></button>
        ${newNavigation() ? `<button class="account-row" id="messages-setting" type="button"><span aria-hidden="true">💬</span><span class="account-row-text">Qui peut m’écrire ?<small>${Messages.data ? MESSAGE_SETTINGS[Messages.data.messagesFrom]?.[0] || "" : "Messages privés entre joueurs"}</small></span><i aria-hidden="true">›</i></button>` : ""}
        <a class="account-row" href="/confidentialite" target="_blank" rel="noopener"><span aria-hidden="true">📄</span><span class="account-row-text">Politique de confidentialité<small>Les données gardées par DexVault et tes droits</small></span><i aria-hidden="true">›</i></a>
      </div>
      <h3 class="account-section">Aide</h3>
      <div class="account-group">
        <button class="account-row" id="tutorial-replay" type="button"><span aria-hidden="true">🧭</span><span class="account-row-text">Revoir la visite guidée<small>Découvrir les rubriques de l’appli</small></span><i aria-hidden="true">›</i></button>
      </div>
      <h3 class="account-section">Mon compte</h3>
      <div class="account-group">
        <div class="account-row static"><span aria-hidden="true">✉</span><span class="account-row-text"><span class="auth-email">${esc(this.user.email)}</span><small class="account-badge ${this.user.emailVerified ? "ok" : "todo"}">${this.user.emailVerified ? "✓ Adresse confirmée · jamais visible des autres" : "Adresse à confirmer"}</small></span></div>
        ${this.emailAvailable && !this.user.emailVerified ? '<button class="account-row" id="auth-resend" type="button"><span aria-hidden="true">↻</span>Confirmer mon adresse e-mail<i aria-hidden="true">›</i></button>' : ""}
        <details class="account-settings account-row-details" id="settings">
          <summary class="account-row"><span aria-hidden="true">⚙︎</span>Paramètres et export<i aria-hidden="true">›</i></summary>
          <div class="settings-content"></div>
        </details>
        <section id="install-section" class="account-install" hidden><button type="button" class="account-row" id="install-app"><span aria-hidden="true">⬇</span>Installer DexVault sur cet appareil<i aria-hidden="true">›</i></button>
        <p class="note" id="install-help" role="status" hidden></p></section>
      </div>
      <p class="account-sync"><span aria-hidden="true">☁</span> Ta collection se synchronise sur tes appareils.</p>
      ${CollectionSync.pending ? '<button class="secondary" id="account-pending" type="button">Vérifier la modification en attente</button>' : ""}
      ${!this.emailAvailable ? '<p class="auth-help">La confirmation et la récupération par e-mail ne sont pas encore disponibles.</p>' : ""}
      <p id="auth-error" class="auth-error" role="alert"></p>
      <button class="secondary account-logout" id="auth-logout" type="button">Se déconnecter</button>
      <div class="account-danger"><button class="auth-link reset-link" id="collection-reset" type="button">Réinitialiser ma collection</button><button class="auth-link reset-link" id="account-delete" type="button">Supprimer mon compte</button></div>
    </div>`);
    for (const button of document.querySelectorAll("[data-theme-choice]"))
      button.onclick = () => {
        Theme.set(button.dataset.themeChoice);
        for (const other of document.querySelectorAll("[data-theme-choice]"))
          other.setAttribute("aria-pressed", String(other === button));
      };
    $("#profile-edit").onclick = () =>
      openProfileEditor(null, () => this.openSettings());
    $("#push-row").onclick = () => openPushSettings();
    drawPushRow($("#push-row"));
    $("#privacy-edit").onclick = () => openPrivacySettings();
    if ($("#messages-setting"))
      $("#messages-setting").onclick = () => openMessageSettings();
    $("#tutorial-replay").onclick = () => {
      closeModal();
      Tutorial.start();
    };
    if ($("#account-pending"))
      $("#account-pending").onclick = () => CollectionSync.review();
    const errorMessage = $("#auth-error");
    const settings = $("#settings");
    settings.ontoggle = () => {
      if (settings.open)
        renderAccountSettings(settings.querySelector(".settings-content"));
    };
    VaultInstall.bind($("#install-section"));
    $("#collection-reset").onclick = () => this.confirmCollectionReset();
    $("#account-delete").onclick = () => this.confirmAccountDeletion();
    if ($("#auth-resend"))
      $("#auth-resend").onclick = async (event) => {
        event.currentTarget.disabled = true;
        try {
          const result = await authRequest("resend", {}, this.csrf);
          toast(result.message);
        } catch (e) {
          errorMessage.textContent = e.message;
          event.target.disabled = false;
        }
      };
    $("#auth-logout").onclick = async (event) => {
      event.currentTarget.disabled = true;
      try {
        if (!(await CollectionSync.canLeave())) {
          event.target.disabled = false;
          return;
        }
        // Ce téléphone ne recevra plus les notifications de ce compte.
        await Push.disable({ quiet: true });
        await authRequest("logout", {}, this.csrf);
        await Offline.forget();
        this.channel?.postMessage("changed");
        window.location.replace("/connexion");
      } catch (e) {
        errorMessage.textContent = e.message;
        event.target.disabled = false;
      }
    };
  },
  // Droit à l'effacement : compte, collection, classeurs, souhaits et sessions
  // sont supprimés définitivement, après le mot de passe et une case cochée.
  confirmAccountDeletion() {
    modal(`<form class="auth-panel" id="delete-form">
      <h2>Supprimer mon compte ?</h2>
      <p>Le compte de <strong>${esc(this.user.displayName)}</strong> (${esc(this.user.email)}) et toutes ses données seront <strong>définitivement effacés</strong> : cartes, classeurs, listes de souhaits et connexions sur tous tes appareils.</p>
      <p class="note">Pense à exporter ta collection avant si tu veux la garder (Paramètres et export).</p>
      <label for="delete-password">Mot de passe</label>
      <input id="delete-password" type="password" autocomplete="current-password" required>
      <label class="delete-check"><input type="checkbox" id="delete-confirm" required> Je comprends que la suppression est définitive.</label>
      <p class="auth-error" id="delete-error" role="alert"></p>
      <button class="secondary" id="delete-cancel" type="button">Annuler</button>
      <button class="secondary reset-link" id="delete-submit" type="submit" disabled>Supprimer définitivement</button>
    </form>`);
    const form = $("#delete-form"),
      password = $("#delete-password"),
      confirm = $("#delete-confirm"),
      submit = $("#delete-submit"),
      error = $("#delete-error");
    const sync = () => (submit.disabled = !(password.value && confirm.checked));
    password.oninput = confirm.onchange = sync;
    password.focus();
    $("#delete-cancel").onclick = () => {
      closeModal();
      $("#account-gear")?.focus();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      submit.disabled = true;
      error.textContent = "";
      try {
        if (!(await CollectionSync.canLeave())) {
          error.textContent =
            "Une modification de ta collection est en attente.";
          sync();
          return;
        }
        await authRequest(
          "delete-account",
          { password: password.value, confirm: confirm.checked },
          this.csrf,
        );
        await Offline.forget();
        try {
          await (await Push.current())?.unsubscribe();
        } catch {}
        this.channel?.postMessage("changed");
        window.location.replace("/connexion?compte=supprime");
      } catch (e) {
        error.textContent = e.message;
        password.select();
        sync();
      }
    };
  },
  confirmCollectionReset() {
    const copies = state.cards.reduce((total, card) => total + card.qty, 0);
    const lists = state.wishes.length + state.lists.length;
    modal(`<div class="auth-panel">
      <h2>Réinitialiser ma collection ?</h2>
      <p>Les cartes et leurs détails, les classeurs et les listes de souhaits de <strong>${esc(this.user.displayName)}</strong> seront définitivement effacés sur tous tes appareils.</p>
      <p class="note">${copies} exemplaire${copies > 1 ? "s" : ""} · ${state.binders.length} classeur${state.binders.length > 1 ? "s" : ""} · ${lists} liste${lists > 1 ? "s" : ""}</p>
      <p>Tu garderas ton compte et tes identifiants de connexion.</p>
      <button class="secondary" id="reset-cancel" type="button">Annuler</button>
      <button class="secondary reset-link" id="reset-confirm" type="button">Effacer définitivement ma collection</button>
    </div>`);
    $("#reset-cancel").focus();
    $("#reset-cancel").onclick = () => {
      closeModal();
      $("#account-gear")?.focus();
    };
    $("#reset-confirm").onclick = async () => {
      if (!ready) {
        toast(
          "Le catalogue doit être chargé pour réinitialiser ta collection.",
        );
        return;
      }
      const saved = await CollectionSync.change(() => {
        state = { cards: [], binders: [], wishes: [], lists: [] };
      });
      if (!saved) return;
      setBulkTarget(null);
      binderMove = null;
      closeModal();
      go("Accueil");
      this.channel?.postMessage("collection-reset");
      toast("Ta collection a été réinitialisée.");
    };
  },
};
