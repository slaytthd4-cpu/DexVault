/**
 * Espace Commu : les pièces communes de ses écrans (maquette validée).
 * - Barre du haut : « ‹ » sur les pages intérieures (Explorer, une
 *   conversation, le profil d'un joueur…), loupe Explorer sur le Fil, ☰
 *   Paramètres sur son propre profil. Leur affichage suit body[data-page],
 *   body[data-sub] et body[data-own] (css/commu.css).
 * - Volets en bas (⋯, Paramètres, confirmations) : commuSheet.
 * - Décor d'un profil : body[data-decor] (le décor choisi par le joueur).
 * - Bouton rouge ＋ de la barre du bas : la fenêtre Publier.
 */
// Petites icônes de l'Espace Commu (traits blancs, comme la maquette).
const COMMU_ICONS = {
  heart:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.4-9.2-9.3C1.7 7.9 3.9 4.5 7.3 4.5c2 0 3.5 1.1 4.7 2.8 1.2-1.7 2.7-2.8 4.7-2.8 3.4 0 5.6 3.4 4.5 6.7-1.7 4.9-9.2 9.3-9.2 9.3z"/></svg>',
  comment:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  search:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  inbox:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13h4.5l1.5 2.5h4l1.5-2.5H20"/><path d="M6.5 5h11L20 13v6H4v-6Z"/></svg>',
  chevron:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
};

// Page intérieure : titre et « ‹ » dans la barre du haut.
function commuSubPage(title, back) {
  $("#title").textContent = title;
  document.body.dataset.sub = "1";
  Commu.back = back;
}
// Bouton « retour » caché dans la page : le geste retour d'Android
// (core/navigation.js, backAction) et « ‹ » de la barre l'utilisent.
function commuBackButton(root) {
  const back = document.createElement("button");
  back.type = "button";
  back.id = "back";
  back.hidden = true;
  back.onclick = () => Commu.back?.();
  root.prepend(back);
}

const Commu = { back: null };

// Écran pas encore construit : une tuile « Bientôt », sans explication.
function commuSoon(icon, title) {
  return `<div class="cm-tile cm-soon"><span class="cm-soon-icon" aria-hidden="true">${icon}</span><h2>${esc(title)}</h2><span class="cm-soon-tag">Bientôt</span></div>`;
}

// Volet en bas de l'écran (au centre sur ordinateur) : un titre, des
// boutons en verre (rouges pour les choix délicats) et « Annuler ».
function commuSheet(title, actions, { cancel = "Annuler", html = "" } = {}) {
  modal(`<div class="cm-sheet">
    <span class="cm-sheet-grip" aria-hidden="true"></span>
    ${title ? `<h2>${esc(title)}</h2>` : ""}
    ${html}
    ${
      actions.length
        ? `<div class="cm-sheet-actions">${actions
            .map(
              (a, i) =>
                `<button type="button" class="cm-sheet-action${a.danger ? " danger" : ""}${a.on ? " on" : ""}" data-sheet="${i}"${a.disabled ? " disabled" : ""}>${a.icon ? `<span aria-hidden="true">${a.icon}</span>` : ""}<b>${esc(a.label)}</b>${a.value ? `<small>${esc(a.value)}</small>` : ""}</button>`,
            )
            .join("")}</div>`
        : ""
    }
    ${cancel ? `<button type="button" class="cm-sheet-cancel" data-sheet-cancel>${esc(cancel)}</button>` : ""}
  </div>`);
  const root = $("#modalbody .cm-sheet");
  root
    .querySelector("[data-sheet-cancel]")
    ?.addEventListener("click", closeModal);
  root.querySelectorAll("[data-sheet]").forEach((button) => {
    const action = actions[Number(button.dataset.sheet)];
    button.onclick = async () => {
      if (action.keep) return action.run(button);
      button.disabled = true;
      try {
        const stay = await action.run(button);
        if (stay !== true && $("#modalbody .cm-sheet") === root) closeModal();
      } catch (e) {
        toast(e.message, "warning");
        button.disabled = false;
      }
    };
  });
  return root;
}

// Confirmation : partout la même, « Annuler » à gauche et le bouton rouge
// de l'action à droite (comme pour supprimer un classeur).
function commuConfirm(title, label, run, cancel = "Annuler") {
  const root = commuSheet(title, [], {
    cancel: "",
    html: `<div class="cm-sheet-row cm-confirm"><button type="button" class="cm-sheet-cancel" data-sheet-cancel>${esc(cancel)}</button><button type="button" class="cm-button red" data-confirm>${esc(label)}</button></div>`,
  });
  const button = root.querySelector("[data-confirm]");
  button.onclick = async () => {
    button.disabled = true;
    try {
      const stay = (await run()) === false;
      if (!stay && $("#modalbody .cm-sheet") === root) closeModal();
    } catch (e) {
      toast(e.message, "warning");
    }
    button.disabled = false;
  };
  return root;
}

// Barre du haut de l'Espace Commu.
function bindCommuHeader() {
  const back = document.getElementById("commu-back");
  if (back) back.onclick = () => Commu.back?.();
  const search = document.getElementById("commu-search");
  if (search) search.onclick = () => openCommunity("explorer");
  const settings = document.getElementById("commu-settings");
  // ☰ : Paramètres du compte sur Mon compte (collection), de l'Espace Commu
  // sur son profil.
  if (settings)
    settings.onclick = () =>
      page === "Compte" ? Account.openSettings() : openCommuSettings();
  const write = document.getElementById("commu-write");
  if (write) write.onclick = () => newMessage();
  const publish = document.querySelectorAll("[data-commu-publish]");
  for (const button of publish)
    button.onclick = () =>
      openPostComposer(() => {
        if (page === "Communauté") openCommunity("fil");
        else if (page === "Profil") render();
      });
}
bindCommuHeader();

// ---------- Paramètres (☰ du profil) ----------
// Choix de « Qui peut voir mon profil ? » : libellé et icône.
const COMMU_VISIBILITY = {
  friends: ["Abonnés", "👥"],
  players: ["Joueurs DexVault", "🎮"],
  public: ["Tout le monde", "🌍"],
};
const COMMU_THEMES = { auto: "Automatique", jour: "Jour", nuit: "Nuit" };

async function openCommuSettings() {
  const me = Players.mine;
  const blocked = Friends.data?.blocked || [];
  const requests = Messages.counts?.requests || 0;
  const rows = [
    [
      "Confidentialité",
      [
        {
          icon: "🌍",
          label: "Qui peut voir mon profil ?",
          value: me ? COMMU_VISIBILITY[me.visibility]?.[0] || "" : "",
          run: () => openCommuVisibility(),
          keep: true,
        },
        {
          icon: "✉",
          label: "Qui peut m’écrire ?",
          value: MESSAGE_SETTINGS[Messages.data?.messagesFrom]?.[0] || "",
          keep: true,
          run: () => openMessageSettings(),
        },
        {
          icon: "🟢",
          label: "Montrer quand je suis en ligne",
          value: onlineSettingLabel(),
          keep: true,
          run: () => openOnlineSetting(),
        },
        {
          icon: "🃏",
          label: "Partage de mes doubles",
          value: "",
          keep: true,
          run: () => openDoublesSharing(),
        },
        {
          icon: "⛔",
          label: "Comptes bloqués",
          value: blocked.length ? String(blocked.length) : "",
          keep: true,
          run: () => openBlockedPlayers(),
        },
        {
          icon: "📄",
          label: "Politique de confidentialité",
          keep: true,
          run: () => window.open("/confidentialite", "_blank", "noopener"),
        },
      ],
    ],
    [
      "Messages et notifications",
      [
        {
          icon: "📥",
          label: "Demandes de message",
          value: requests ? String(requests) : "",
          run: () => openMessages("demandes"),
        },
        {
          icon: "🔔",
          label: "Notifications",
          keep: true,
          run: () => openPushSettings(),
        },
      ],
    ],
    [
      "Apparence",
      [
        {
          icon: "🌗",
          label: "Mode nuit",
          value: COMMU_THEMES[Theme.get()],
          keep: true,
          run: (button) => {
            const order = Theme.choices;
            const next = order[(order.indexOf(Theme.get()) + 1) % order.length];
            Theme.set(next);
            button.querySelector("small").textContent = COMMU_THEMES[next];
          },
        },
        {
          icon: "🎨",
          label: "Personnaliser",
          value: Boosters.summary(),
          run: () => Dressing.open("theme"),
        },
      ],
    ],
    [
      "Compte",
      [
        {
          icon: "👥",
          label: "Abonnés",
          value: me ? Number(me.followers || 0).toLocaleString("fr-FR") : "",
          run: () => friendsView(),
        },
        ...(Account.moderator
          ? [{ icon: "🛡️", label: "Modération", run: () => go("Modération") }]
          : []),
        {
          icon: "🔁",
          label: "Revoir le premier lancement",
          run: () => {
            DisplayPreferences.set("premierLancement", null);
            PremierLancement.open(() => openCommunity("fil"));
          },
        },
        {
          icon: "🏠",
          label: "Retour à l’accueil DexVault",
          run: () => Portes.open(),
        },
      ],
    ],
    [
      "Aide",
      [
        {
          icon: "💬",
          label: "Revoir le tuto Espace Commu",
          run: () => Tutorial.start("commu"),
        },
        {
          icon: "🧭",
          label: "Revoir le tuto Ma collection",
          run: () => Tutorial.start("collection"),
        },
      ],
    ],
  ];
  modal(`<aside class="cm-sheet cm-settings" aria-label="Paramètres">
    <div class="cm-settings-head"><h2>Paramètres</h2><button type="button" class="cm-round" data-sheet-cancel aria-label="Fermer">${POST_ICONS.close}</button></div>
    ${rows
      .map(
        ([title, actions], g) =>
          `<h3>${esc(title)}</h3><div class="cm-sheet-actions">${actions
            .map(
              (a, i) =>
                `<button type="button" class="cm-sheet-action" data-setting="${g}-${i}"><span aria-hidden="true">${a.icon}</span><b>${esc(a.label)}</b><small>${esc(a.value || "")}</small><i class="cm-chevron" aria-hidden="true">${COMMU_ICONS.chevron}</i></button>`,
            )
            .join("")}</div>`,
      )
      .join("")}
    <button type="button" class="cm-sheet-action danger cm-logout" id="commu-logout"><span aria-hidden="true">↩</span><b>Se déconnecter</b></button>
    <p class="auth-error" id="commu-settings-error" role="alert"></p>
  </aside>`);
  const root = $("#modalbody .cm-settings");
  root.querySelector("[data-sheet-cancel]").onclick = closeModal;
  // « Qui peut m’écrire ? » : le choix s'affiche même si les messages n'ont
  // pas encore été lus.
  if (!Messages.data)
    Messages.load()
      .then(() => {
        const value = root.querySelector('[data-setting="0-1"] small');
        if (value && Messages.data)
          value.textContent =
            MESSAGE_SETTINGS[Messages.data.messagesFrom]?.[0] || "";
      })
      .catch(() => {});
  root.querySelectorAll("[data-setting]").forEach((button) => {
    const [g, i] = button.dataset.setting.split("-").map(Number);
    const action = rows[g][1][i];
    button.onclick = () => {
      if (!action.keep) closeModal();
      action.run(button);
    };
  });
  $("#commu-logout").onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (!(await CollectionSync.canLeave())) return (button.disabled = false);
      await Push.disable({ quiet: true });
      await authRequest("logout", {}, Account.csrf);
      await Offline.forget();
      Account.channel?.postMessage("changed");
      window.location.replace("/connexion");
    } catch (e) {
      $("#commu-settings-error").textContent = e.message;
      button.disabled = false;
    }
  };
  if (!me)
    Players.loadMine().then(() => {
      if ($("#modalbody .cm-settings") === root) openCommuSettings();
    });
  if (!Messages.data && !Messages.loading) Messages.load();
  if (!Friends.data) Friends.load();
}

// « Qui peut voir mon profil » : trois choix, enregistrés tout de suite.
function openCommuVisibility() {
  const me = Players.mine;
  if (!me) return;
  commuSheet(
    "Qui peut voir mon profil ?",
    Object.entries(COMMU_VISIBILITY).map(([key, [label, icon]]) => ({
      icon,
      label,
      on: me.visibility === key,
      value: me.visibility === key ? "✓" : "",
      run: async () => {
        await savePlayerSettings({ visibility: key });
        toast("Profil mis à jour.");
      },
    })),
  );
}

// Réglages du profil public : on renvoie tous les champs, seul `changes`
// est modifié.
async function savePlayerSettings(changes) {
  const me = Players.mine || (await Players.loadMine());
  if (!me) throw Error("Ton profil est momentanément indisponible.");
  const result = await Players.act("settings", {
    bio: me.bio,
    favoritePokemon: me.favoritePokemon,
    grailCardId: me.grailCardId,
    showcaseCards: me.showcaseCards,
    banner: me.banner,
    visibility: me.visibility,
    ...changes,
  });
  if (result) Players.mine = result.player || result;
  return result;
}

// « Partage de mes doubles » (ancien réglage d'Explorer).
async function openDoublesSharing() {
  let shared = false;
  try {
    shared = (await explorerRead("/preferences")).shareDoubles === true;
  } catch (e) {
    return toast(e.message, "warning");
  }
  commuSheet("Partage de mes doubles", [
    {
      label: "Partager mes doubles",
      value: shared ? "✓" : "",
      run: () => saveDoublesSharing(true),
    },
    {
      label: "Ne pas les partager",
      value: shared ? "" : "✓",
      run: () => saveDoublesSharing(false),
    },
  ]);
}
async function saveDoublesSharing(value) {
  const result = await Community.act("explore/preferences", {
    shareDoubles: value,
  });
  if (result)
    toast(result.shareDoubles ? "Doubles partagés." : "Doubles plus partagés.");
}

// Comptes bloqués : Débloquer.
function openBlockedPlayers() {
  const blocked = Friends.data?.blocked || [];
  commuSheet(
    "Comptes bloqués",
    blocked.map((p) => ({
      icon: "⛔",
      label: p.displayName,
      value: "Débloquer",
      run: async () => {
        await Friends.act("unblock", { id: p.id });
        toast(`${p.displayName} est débloqué.`);
      },
    })),
    {
      html: blocked.length
        ? ""
        : '<p class="cm-sheet-empty">Aucun compte bloqué.</p>',
      cancel: "Fermer",
    },
  );
}
