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
    Dressing.scope();
    const [remote] = await Promise.all([
      CollectionSync.request(),
      Boosters.refreshTheme().catch(() => {}),
    ]);
    CollectionSync.apply(remote);
    this.showName();
    Push.renew().catch(() => {});
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel("myvault-account");
      this.channel.onmessage = () => window.location.reload();
    }
    const refresh = () => {
      if (document.visibilityState === "visible") CollectionSync.refresh();
    };
    document.addEventListener("visibilitychange", refresh);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible")
        Boosters.refreshTheme().catch(() => {});
    });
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
    const handle = PlayerProfile.data?.handle || Players.mine?.handle || "";
    // Le @pseudo du menu de gauche (ordinateur) vient du profil : chargé une
    // fois s'il ne l'est pas encore.
    if (
      !PlayerProfile.data &&
      !this.sidebarProfile &&
      window.matchMedia("(min-width: 651px)").matches
    )
      this.sidebarProfile = PlayerProfile.load().then(() =>
        this.drawHeaderAvatar(),
      );
    const key = `${this.user.displayName}|${card}|${card && byCard.has(card)}|${handle}`;
    if (button.dataset.avatar === key) return;
    button.dataset.avatar = key;
    // Menu de gauche (ordinateur) : photo, nom et @pseudo en bas.
    for (const me of document.querySelectorAll(".sidebar-me")) {
      me.querySelector(".sidebar-me-avatar").innerHTML = profileAvatar(
        this.user.displayName,
        card,
        "small",
      );
      me.querySelector(".sidebar-me-name").textContent = this.user.displayName;
      me.querySelector(".sidebar-me-handle").textContent = handle
        ? "@" + handle
        : "";
    }
    const badge = button.querySelector(".nav-badge");
    button.innerHTML = profileAvatar(this.user.displayName, card, "small");
    if (badge) button.append(badge);
  },
  // Page « Mon compte » : la même page que son Profil de l'Espace Commu
  // (player-profile.js : profileTopHtml, puis les onglets). Le pseudo est le titre de la barre du haut, où se trouve
  // aussi le ☰ des Paramètres. Le décor de fond est celui choisi pour son
  // profil (css/compte.css).
  profile() {
    const saved = PlayerProfile.data;
    const attention = this.emailAvailable && !this.user.emailVerified;
    // Nouveautés en cours : visibles seulement des comptes autorisés
    // (server/dev-access.cjs).
    const dev = this.devAccess;
    const mine = dev ? Players.mine : null;
    const handle = saved?.handle ?? mine?.handle;
    $("#title").textContent = handle || this.user.displayName;
    const settings = $("#commu-settings");
    if (settings) settings.toggleAttribute("data-dot", attention);
    const p = {
      id: this.user.id,
      displayName: mine?.displayName || this.user.displayName,
      avatarCardId: saved?.avatarCardId ?? mine?.avatarCardId,
      bio: mine?.bio || "",
      followers: mine?.followers,
      following: mine?.following,
    };
    const actions = `<button type="button" class="cm-button" data-player-edit>Modifier le profil</button>
      <button type="button" class="cm-button" data-dressing>🎨 Personnaliser</button>
      ${handle && dev ? `<button type="button" class="cm-round" data-player-share aria-label="Partager le profil">${COMMU_ICONS.send}</button>` : ""}`;
    document.body.dataset.decorProfil =
      Boosters.current() === "dexvault" ? "jardin" : Boosters.current();
    // Les onglets du Profil de l'Espace Commu (Posts, Vitrine, Souhaits,
    // Classeurs, Avis), une fois son profil chargé.
    const tabs = !!(dev && mine);
    if (!PLAYER_TABS.some(([key]) => key === Players.tab))
      Players.tab = "posts";
    $("#main").innerHTML =
      `<section class="account-page account-social cv-compte cm-profile" aria-labelledby="profile-name">
      ${profileTopHtml(p, { coll: myCollectionStats(), actions })}
      ${tabs ? profileTabsHtml(PLAYER_TABS) : ""}
      </section>`;
    const root = $("#main");
    const edit = () => {
      if (PlayerProfile.data) openProfileEditor();
    };
    root.querySelector("[data-player-edit]").onclick = edit;
    const avatar = root.querySelector(".cm-profile-avatar");
    avatar.setAttribute("role", "button");
    avatar.tabIndex = 0;
    avatar.setAttribute("aria-label", "Modifier mon profil");
    avatar.onclick = edit;
    if (typeof Levels !== "undefined") Levels.decorate(root, p.id, true);
    // Titre et cadre gagnés (Dressing).
    Dressing.decorate(root, p.id, true);
    root.querySelector("[data-dressing]").onclick = () => Dressing.open();
    avatar.onkeydown = (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        edit();
      }
    };
    const share = root.querySelector("[data-player-share]");
    if (share)
      share.onclick = () =>
        sharePlayer({ ...mine, handle, displayName: p.displayName });
    // Publications et note : onglets Posts et Avis de la page.
    if (dev)
      bindProfileTop(p, root, {
        mine: true,
        openPosts: () =>
          root.querySelector('[data-player-tab="posts"]')?.click(),
        openReviews: () =>
          root.querySelector('[data-player-tab="avis"]')?.click(),
      });
    else
      root
        .querySelectorAll(".cm-counts button")
        .forEach((b) => (b.disabled = true));
    if (tabs) {
      bindProfileTabs(mine, root, true);
      drawPlayerTab(mine, true);
    }
    // Profil chargé à l'ouverture, puis la page se redessine (au plus une
    // fois toutes les 30 secondes, pour suivre les nouveaux abonnés).
    if (!this.loadingSocial && Date.now() - (this.socialAt || 0) > 30000)
      this.loadingSocial = Promise.all([
        PlayerProfile.data ? null : PlayerProfile.load(),
        dev ? Players.loadMine() : null,
      ]).then(() => {
        this.socialAt = Date.now();
        this.loadingSocial = null;
        if (page === "Compte" && $(".cv-compte")) this.profile();
      });
  },
  // Nombre de badges, sur la ligne « Mes badges » des Paramètres.
  refreshCounts() {
    const counter = $("#account-badge-count");
    if (!counter) return;
    const { earned, total } = badgeSummary(myBadgeMetrics());
    counter.textContent = `${earned} / ${total}`;
    $("#badges-open").setAttribute(
      "aria-label",
      `Mes badges, ${earned} niveaux sur ${total}`,
    );
  },
  // Une ligne des Paramètres : icône, texte, valeur à droite et ›.
  row(id, icon, label, value = "", extra = "") {
    return `<button type="button" class="cv-ligne" id="${id}"${extra}><span class="cv-ico" aria-hidden="true">${icon}</span><span class="cv-txt">${label}</span><span class="cv-val">${value}</span><i aria-hidden="true">›</i></button>`;
  },
  // Fenêtre « Paramètres », la même dans Ma collection et dans l'Espace
  // Commu (openCommuSettings) : le décor du thème porté en fond, une tuile
  // de verre par rubrique, une ligne par réglage (row), sans sous-texte.
  // Plein écran sur téléphone, au centre sur ordinateur (css/compte.css).
  settingsWindow(groups) {
    modal(`<div class="cv-fenetre cv-reglages">
      <div class="cv-tete"><h2>Paramètres</h2><button type="button" class="cv-fermer" id="cv-close" aria-label="Fermer">✕</button></div>
      <div class="cv-corps">
      ${groups
        .map(
          ([title, rows]) =>
            `<section class="cv-groupe">${title ? `<h3 class="cv-section">${title}</h3>` : ""}${rows}</section>`,
        )
        .join("")}
      <p id="auth-error" class="auth-error" role="alert"></p>
      </div>
    </div>`);
    const root = $("#modalbody .cv-reglages");
    Boosters.paintWindow(root);
    $("#cv-close").onclick = closeModal;
    return root;
  },
  // Ouvre les Paramètres (☰ de Mon compte, menu de gauche sur ordinateur).
  openSettings() {
    const p = PlayerProfile.data;
    const theme = {
      auto: "Automatique",
      jour: "Jour",
      nuit: "Nuit",
    };
    const themeIcon = { auto: "🌗", jour: "☀️", nuit: "🌙" };
    const visibility = p
      ? (VISIBILITY_LABELS[p.visibility] || VISIBILITY_LABELS.private)[0]
      : "";
    const off = p ? "" : " disabled";
    this.settingsWindow([
      [
        "Mon profil",
        this.row("profile-edit", "✎", "Modifier mon profil", "", off) +
          this.row(
            "badges-open",
            "🏅",
            "Mes badges",
            '<span id="account-badge-count"></span>',
          ),
      ],
      [
        "Notifications",
        this.row("push-row", "🔔", "Notifications sur cet appareil", "…"),
      ],
      [
        "Apparence",
        this.row(
          "theme-row",
          themeIcon[Theme.get()],
          "Mode nuit",
          theme[Theme.get()],
        ) +
          this.row(
            "themes-row",
            "🎨",
            "Personnaliser",
            esc(Boosters.summary()),
          ),
      ],
      [
        "Confidentialité",
        this.row(
          "privacy-edit",
          "🔒",
          "Qui peut voir ma collection ?",
          esc(visibility),
          off,
        ) +
          (newNavigation()
            ? this.row(
                "messages-setting",
                "💬",
                "Qui peut m’écrire ?",
                Messages.data
                  ? esc(MESSAGE_SETTINGS[Messages.data.messagesFrom]?.[0] || "")
                  : "",
              ) +
              this.row(
                "online-setting",
                "🟢",
                "Montrer quand je suis en ligne",
                esc(onlineSettingLabel()),
              )
            : "") +
          `<a class="cv-ligne" href="/confidentialite" target="_blank" rel="noopener"><span class="cv-ico" aria-hidden="true">📄</span><span class="cv-txt">Politique de confidentialité</span><span class="cv-val"></span><i aria-hidden="true">›</i></a>`,
      ],
      [
        "Aide",
        this.row("tuto-collection", "🧭", "Revoir le tuto Ma collection") +
          (newNavigation()
            ? this.row("tuto-commu", "💬", "Revoir le tuto Espace Commu")
            : ""),
      ],
      [
        "Mon compte",
        (this.moderator
          ? this.row("moderation-open", "🛡️", "Modération")
          : "") +
          this.row(
            "email-row",
            "✉",
            "Adresse e-mail",
            this.user.emailVerified ? "Confirmée" : "À confirmer",
          ) +
          this.row("settings-export", "⚙︎", "Paramètres et export") +
          `<section id="install-section" class="cv-installer" hidden>${this.row("install-app", "⬇", "Installer DexVault sur cet appareil")}<p class="cv-aide" id="install-help" role="status" hidden></p></section>` +
          (CollectionSync.pending
            ? this.row(
                "account-pending",
                "☁",
                "Vérifier la modification en attente",
              )
            : "") +
          (newNavigation() && typeof Portes !== "undefined"
            ? this.row("portes-open", "🏠", "Retour à l’accueil DexVault")
            : "") +
          this.row(
            "auth-logout",
            "↩",
            "Se déconnecter",
            "",
            ' data-danger="1"',
          ) +
          this.row("collection-reset", "♻", "Réinitialiser ma collection") +
          this.row("account-delete", "🗑", "Supprimer mon compte"),
      ],
    ]);
    const back = () => this.openSettings();
    $("#profile-edit").onclick = () => openProfileEditor(null, back);
    $("#badges-open").onclick = () => {
      closeModal();
      go("Badges");
    };
    this.refreshCounts();
    $("#push-row").onclick = () => openPushSettings();
    Push.state()
      .catch(() => "unsupported")
      .then((s) => {
        const value = $("#push-row .cv-val");
        if (value)
          value.textContent =
            {
              on: "Activées",
              off: "Coupées",
              denied: "Bloquées",
              "install-ios": "À installer",
              unsupported: "Indisponibles",
              server: "Bientôt",
            }[s] || "";
      });
    // « Qui peut m’écrire ? » : le choix s'affiche même si les messages
    // n'ont pas encore été lus depuis l'ouverture de l'appli.
    if (newNavigation() && !Messages.data)
      Messages.load()
        .then(() => {
          const value = $("#messages-setting .cv-val");
          if (value && Messages.data)
            value.textContent =
              MESSAGE_SETTINGS[Messages.data.messagesFrom]?.[0] || "";
        })
        .catch(() => {});
    $("#theme-row").onclick = () => {
      const next = { auto: "nuit", nuit: "jour", jour: "auto" }[Theme.get()];
      Theme.set(next);
      $("#theme-row .cv-ico").textContent = themeIcon[next];
      $("#theme-row .cv-val").textContent = theme[next];
    };
    $("#themes-row").onclick = () => Dressing.open("theme");
    // Boosters encore fermés : chargés à l'ouverture des Paramètres.
    Boosters.load()
      .then(() => {
        const value = $("#themes-row .cv-val");
        if (value) value.textContent = Boosters.summary();
      })
      .catch(() => {});
    $("#privacy-edit").onclick = () => openPrivacySettings(back);
    if ($("#messages-setting"))
      $("#messages-setting").onclick = () => openMessageSettings();
    if ($("#online-setting"))
      $("#online-setting").onclick = () => openOnlineSetting();
    $("#tuto-collection").onclick = () => {
      closeModal();
      Tutorial.start("collection");
    };
    if ($("#tuto-commu"))
      $("#tuto-commu").onclick = () => {
        closeModal();
        Tutorial.start("commu");
      };
    if ($("#moderation-open"))
      $("#moderation-open").onclick = () => {
        closeModal();
        go("Modération");
      };
    $("#email-row").onclick = () => this.openEmail();
    $("#settings-export").onclick = () => this.openExport();
    if ($("#account-pending"))
      $("#account-pending").onclick = () => CollectionSync.review();
    if ($("#portes-open"))
      $("#portes-open").onclick = () => {
        closeModal();
        Portes.back();
      };
    VaultInstall.bind($("#install-section"));
    $("#collection-reset").onclick = () => this.confirmCollectionReset();
    $("#account-delete").onclick = () => this.confirmAccountDeletion();
    const errorMessage = $("#auth-error");
    $("#auth-logout").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        if (!(await CollectionSync.canLeave())) {
          button.disabled = false;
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
        button.disabled = false;
      }
    };
  },
  // Petite fenêtre de verre (en bas sur téléphone, au centre sur
  // ordinateur) : titre, texte, pastille, contenu et boutons empilés.
  sheet({
    id = "",
    title,
    text = "",
    note = "",
    body = "",
    buttons = "",
    form = false,
  }) {
    const tag = form ? "form" : "div";
    return `<${tag} class="cv-fenetre cv-feuille"${id ? ` id="${id}"` : ""}${form ? " novalidate" : ""}>
      <span class="cv-poignee" aria-hidden="true"></span>
      <h2>${title}</h2>
      ${text ? `<p class="cv-texte">${text}</p>` : ""}
      ${note ? `<p class="cv-pastille">${note}</p>` : ""}
      ${body}
      <div class="cv-boutons">${buttons}</div>
    </${tag}>`;
  },
  openEmail() {
    const verified = this.user.emailVerified;
    modal(
      this.sheet({
        title: "Adresse e-mail",
        text: `<span class="auth-email">${esc(this.user.email)}</span>`,
        note: verified
          ? "✓ Adresse confirmée · jamais visible des autres"
          : "Adresse à confirmer",
        body: '<p class="auth-error" id="email-error" role="alert"></p>',
        buttons:
          (this.emailAvailable && !verified
            ? '<button type="button" class="cv-blanc" id="auth-resend">Confirmer mon adresse e-mail</button>'
            : "") +
          `<button type="button" class="${this.emailAvailable && !verified ? "cv-verre-bouton" : "cv-blanc"}" id="email-close">Fermer</button>`,
      }),
      () => this.openSettings(),
    );
    $("#email-close").onclick = () => this.openSettings();
    if ($("#auth-resend"))
      $("#auth-resend").onclick = async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          const result = await authRequest("resend", {}, this.csrf);
          toast(result.message);
        } catch (e) {
          $("#email-error").textContent = e.message;
          button.disabled = false;
        }
      };
  },
  openExport() {
    modal(
      this.sheet({
        title: "Paramètres et export",
        body: '<div class="settings-content"></div>',
        buttons:
          '<button type="button" class="cv-verre-bouton" id="export-close">Fermer</button>',
      }),
      () => this.openSettings(),
    );
    renderAccountSettings($(".cv-feuille .settings-content"));
    $("#export-close").onclick = () => this.openSettings();
  },
  // Droit à l'effacement : compte, collection, classeurs, souhaits et sessions
  // sont supprimés définitivement, après le mot de passe et une case cochée.
  confirmAccountDeletion() {
    modal(
      this.sheet({
        id: "delete-form",
        form: true,
        title: "Supprimer mon compte ?",
        text: `Le compte de <strong>${esc(this.user.displayName)}</strong> et toutes ses données seront définitivement effacés : cartes, classeurs, listes de souhaits, publications et connexions sur tous tes appareils.`,
        note: "Pense à exporter ta collection avant si tu veux la garder.",
        body: `<label for="delete-password">Mot de passe</label>
      <input id="delete-password" type="password" autocomplete="current-password" required>
      <label class="cv-case"><input type="checkbox" id="delete-confirm" required><span>Je comprends que la suppression est définitive.</span></label>
      <p class="auth-error" id="delete-error" role="alert"></p>`,
        buttons: `<button type="button" class="cv-blanc" id="delete-cancel">Annuler</button>
      <button type="submit" class="cv-rouge" id="delete-submit" disabled>Supprimer définitivement</button>`,
      }),
      () => this.openSettings(),
    );
    const form = $("#delete-form"),
      password = $("#delete-password"),
      confirm = $("#delete-confirm"),
      submit = $("#delete-submit"),
      error = $("#delete-error");
    const sync = () => (submit.disabled = !(password.value && confirm.checked));
    password.oninput = confirm.onchange = sync;
    password.focus();
    $("#delete-cancel").onclick = () => this.openSettings();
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
          Push.setOwner(null);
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
    modal(
      this.sheet({
        title: "Réinitialiser ma collection ?",
        text: `Les cartes, le scellé, les classeurs et les listes de souhaits de <strong>${esc(this.user.displayName)}</strong> seront définitivement effacés sur tous tes appareils. Tu garderas ton compte et tes identifiants de connexion.`,
        note: `${copies} exemplaire${copies > 1 ? "s" : ""} · ${sealedCount() ? `${sealedPlural(sealedCount())} scellé${sealedCount() > 1 ? "s" : ""} · ` : ""}${state.binders.length} classeur${state.binders.length > 1 ? "s" : ""} · ${lists} liste${lists > 1 ? "s" : ""}`,
        buttons: `<button type="button" class="cv-blanc" id="reset-cancel">Annuler</button>
      <button type="button" class="cv-rouge" id="reset-confirm">Effacer définitivement ma collection</button>`,
      }),
      () => this.openSettings(),
    );
    $("#reset-cancel").focus();
    $("#reset-cancel").onclick = () => this.openSettings();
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
      toast("Ta collection a été réinitialisée.", "success");
    };
  },
};
