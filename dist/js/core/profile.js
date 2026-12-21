/**
 * Profil du joueur (page Compte) : nom affiché, pseudo unique (@pseudo),
 * avatar (une carte de sa collection, recadrée sur l'illustration) et
 * confidentialité (« Qui peut voir ma collection ? », valeur visible ou non).
 * Serveur : /api/profile (server/profile.cjs). « Abonnés » ouvre la
 * collection aux abonnés qui se suivent mutuellement (pour l'instant la
 * liste d'amis du serveur, core/friend-collection.js).
 */
const VISIBILITY_LABELS = {
  private: ["Moi seul"],
  friends: ["Abonnés"],
};

const PlayerProfile = {
  data: null,
  failed: false,
  async load() {
    try {
      const response = await fetch("/api/profile", {
        credentials: "same-origin",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error();
      this.data = await response.json();
      this.failed = false;
    } catch {
      this.failed = !this.data;
    }
    return this.data;
  },
  async save(changes) {
    if (!Offline.canWrite()) return null;
    const body = {
      displayName: Account.user.displayName,
      handle: this.data?.handle || null,
      avatarCardId: this.data?.avatarCardId || null,
      visibility: this.data?.visibility || "private",
      showValue: this.data?.showValue === true,
      showcase: this.data?.showcase || [],
      ...changes,
    };
    const response = await fetch("/api/profile", {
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
    if (!response.ok)
      throw Error(result.error || "Le profil n’a pas pu être enregistré.");
    this.apply(result);
    return result;
  },
  apply(result) {
    this.data = result;
    this.failed = false;
    Account.user.displayName = result.displayName;
    Account.showName();
  },
};

// Image d'une carte pour un avatar : TCGdex d'abord (même cadrage pour
// toutes les cartes), sinon la première image connue.
function avatarSource(card, high = false) {
  if (!card) return null;
  if (card.image && !card.imageUnavailable)
    return card.image + (high ? "/high.webp" : "/low.webp");
  return imageSources(card)[0] || null;
}
// Avatar rond : l'illustration de la carte choisie, sinon l'initiale du nom.
// Avatar « photo-<jeton> » : photo importée de la galerie (migration 034).
function avatarPhotoUrl(cardId) {
  const photo = /^photo-([0-9a-f]{32})$/.exec(cardId || "");
  return photo ? "/api/avatars/" + photo[1] : null;
}
function profileAvatar(name, cardId, extra = "") {
  const letter = letterAvatarFill(name);
  const photo = avatarPhotoUrl(cardId);
  if (photo)
    return `<span class="account-avatar card-avatar photo-avatar ${extra}" aria-hidden="true"><img src="${esc(photo)}" alt="" data-on-error="fallback">${letter}</span>`;
  const card = cardId ? byCard.get(cardId) : null;
  const src = avatarSource(card, !extra.includes("small"));
  if (src)
    return `<span class="account-avatar card-avatar ${extra}" aria-hidden="true"><img src="${esc(src)}" alt="" referrerpolicy="no-referrer" data-on-error="fallback">${letter}</span>`;
  return `<span class="account-avatar letter-avatar ${extra}" data-tint="${avatarTint(name)}" aria-hidden="true">${esc(initialOf(name))}</span>`;
}
// Rond de secours caché derrière une carte ou une photo : il prend sa place
// (même couleur, même lettre) si l'image ne se charge pas.
function letterAvatarFill(name) {
  return `<span class="letter-avatar letter-avatar-fill" data-tint="${avatarTint(name)}" hidden>${esc(initialOf(name))}</span>`;
}
function initialOf(name) {
  return (name || "?").trim().charAt(0).toUpperCase() || "?";
}
// Couleur du rond à initiale : toujours la même pour un même nom, parmi
// les 8 dégradés --ds-avatar-… de verre.css.
function avatarTint(name) {
  let hash = 2166136261;
  for (const ch of String(name || "")
    .trim()
    .toLowerCase())
    hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
  // Bien mélanger, pour que des noms proches n'aient pas la même couleur.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return ((hash ^ (hash >>> 16)) >>> 0) % 8;
}

// Photo de profil importée de la galerie : carrée, 480 px, en JPEG (le
// serveur efface ensuite les infos cachées, comme pour les publications).
const NEW_AVATAR_PHOTO = "nouvelle-photo";
const AVATAR_CAMERA_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
async function prepareAvatarPhoto(file) {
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
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const size = Math.max(1, Math.min(480, side));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, size, size);
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    for (const quality of [0.85, 0.7, 0.5]) {
      const photo = canvas.toDataURL("image/jpeg", quality);
      if (photo.length <= 560000) return photo;
    }
    throw Error();
  } catch {
    throw Error(
      "Cette photo n’a pas pu être préparée. Essaie une autre photo.",
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

const PROFILE_EDITOR_TABS = [
  ["identity", "Identité"],
  ["about", "Présentation"],
  ["showcase", "Vitrine"],
];

function bindProfileEditorTabs(form) {
  const tabs = [...form.querySelectorAll('[role="tab"]')];
  const panels = [...form.querySelectorAll('[role="tabpanel"]')];
  const content = form.querySelector(".profile-editor-content");
  const select = (index) => {
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute("aria-selected", String(i === index));
      panels[i].hidden = i !== index;
    });
    content.scrollTop = 0;
    tabs[index].focus({ preventScroll: true });
  };
  tabs.forEach((tab, index) => {
    tab.onclick = () => select(index);
    tab.onkeydown = (event) => {
      const positions = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      select(positions[event.key]);
    };
  });
}

// Fenêtre « Modifier mon profil », depuis la carte ou les Réglages.
async function openProfileEditor(focus = null, onBack = null) {
  const social = newNavigation();
  if (social && !Players.mine) {
    modal(
      `<div class="auth-panel profile-editor" id="profile-editor-loading">
      <h2>Modifier mon profil</h2><p class="note" role="status">Chargement du profil…</p>
    </div>`,
      onBack,
    );
    const loading = $("#profile-editor-loading");
    await Players.loadMine();
    if (!loading.isConnected || !$("#modal").open) return;
    if (!Players.mine) {
      loading.querySelector("p").textContent =
        "Le profil est momentanément indisponible.";
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "secondary";
      retry.textContent = "Réessayer";
      retry.onclick = () => openProfileEditor(focus, onBack);
      loading.append(retry);
      return;
    }
  }
  const current = PlayerProfile.data || {};
  const player = social ? Players.mine : null;
  let avatar = current.avatarCardId || null;
  const owned = [
    ...new Set(state.cards.map((r) => r.cardId).filter((id) => byCard.has(id))),
  ]
    .map((id) => byCard.get(id))
    .filter((c) => avatarSource(c))
    .sort((a, b) => (cardTrend(b.id) ?? -1) - (cardTrend(a.id) ?? -1));
  modal(
    `<form class="auth-panel profile-form profile-editor cv-fenetre cv-profil${player ? " profile-editor-tabs" : ""}" id="profile-form" novalidate>
    <span class="cv-poignee" aria-hidden="true"></span>
    <h2>Modifier mon profil</h2>
    ${
      player
        ? `<div class="profile-tablist" role="tablist" aria-label="Modifier mon profil">
      ${PROFILE_EDITOR_TABS.map(([key, label], index) => `<button type="button" role="tab" id="profile-tab-${key}" aria-controls="profile-panel-${key}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${label}</button>`).join("")}
    </div>`
        : ""
    }
    <div class="profile-editor-content">
    <div class="profile-editor-group"${player ? ' id="profile-panel-identity" role="tabpanel" aria-labelledby="profile-tab-identity" tabindex="0"' : ""}>
    <div class="profile-preview" id="profile-preview"></div>
    ${
      owned.length || player
        ? `<div class="pf-tuile"><fieldset class="avatar-picker">
      <legend class="pf-titre">Avatar</legend>
      ${owned.length ? `<label class="cm-search pf-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" id="avatar-search" placeholder="Chercher une de mes cartes" aria-label="Chercher une carte pour l’avatar" autocomplete="off"></label>` : ""}
      <div class="avatar-rail" id="avatar-grid"></div>
      ${player ? '<input type="file" id="avatar-photo-input" accept="image/jpeg,image/png,image/webp" hidden>' : ""}
    </fieldset></div>`
        : ""
    }
    <div class="pf-tuile">
    <label for="profile-display-name">Nom affiché</label>
    <input id="profile-display-name" maxlength="70" autocomplete="nickname" value="${esc(Account.user.displayName)}" required>
    <label for="profile-handle">Pseudo</label>
    <div class="handle-field"><span aria-hidden="true">@</span><input id="profile-handle" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="ton_pseudo" value="${esc(current.handle || "")}"></div>
    </div>
    </div>
    ${player ? playerProfileFields(player) : ""}
    </div>
    <div class="profile-editor-footer">
    <p class="auth-error" id="profile-error" role="alert"></p>
    <div class="profile-actions">
      <button class="secondary cv-verre-bouton" id="profile-cancel" type="button">Annuler</button>
      <button class="primary cv-blanc" id="profile-submit" type="submit">Enregistrer</button>
    </div>
    </div>
  </form>`,
    onBack,
  );
  const form = $("#profile-form");
  // Décor du thème porté en fond, comme Personnaliser et la Boutique.
  if (typeof Boosters !== "undefined") {
    const decor = Boosters.current();
    for (const [name, night] of [
      ["--dv-day", false],
      ["--dv-night", true],
    ])
      form.style.setProperty(
        name,
        `url("${new URL(Boosters.preview(decor, night), document.baseURI).href}")`,
      );
  }
  if (player) bindProfileEditorTabs(form);
  const publicFields = player ? bindPlayerProfileFields(player, owned) : null;
  const name = $("#profile-display-name"),
    handleInput = $("#profile-handle"),
    error = $("#profile-error");
  // Photo choisie dans la galerie, envoyée seulement à l'enregistrement.
  let newPhoto = null;
  const avatarHtml = (extra) =>
    avatar === NEW_AVATAR_PHOTO && newPhoto
      ? `<span class="account-avatar card-avatar photo-avatar ${extra}" aria-hidden="true"><img src="${esc(newPhoto)}" alt=""></span>`
      : profileAvatar(name.value || Account.user.displayName, avatar, extra);
  const preview = () => {
    $("#profile-preview").innerHTML =
      `${avatarHtml("big")}<span><b>${esc(name.value.trim() || "Ton nom")}</b><small>${handleInput.value.trim() ? "@" + esc(handleInput.value.trim().replace(/^@/, "").toLowerCase()) : "Pas encore de pseudo"}</small></span>`;
  };
  const grid = $("#avatar-grid");
  const drawGrid = () => {
    if (!grid) return;
    const query = norm($("#avatar-search")?.value || "");
    // Rangée qui défile sur le côté : importer une photo, l'initiale, la
    // photo importée, puis les cartes (l'avatar choisi en premier).
    const list = owned
      .filter((c) => !query || norm(c.name).includes(query))
      .sort((a, b) => (b.id === avatar) - (a.id === avatar))
      .slice(0, 60);
    const photoId = newPhoto
      ? NEW_AVATAR_PHOTO
      : avatarPhotoUrl(current.avatarCardId)
        ? current.avatarCardId
        : null;
    const photoSrc = newPhoto || avatarPhotoUrl(photoId);
    grid.innerHTML = `${$("#avatar-photo-input") ? `<button type="button" class="avatar-choice upload" id="avatar-photo-button" aria-label="Importer une photo de ma galerie">${AVATAR_CAMERA_ICON}</button>` : ""}<button type="button" class="avatar-choice initial letter-avatar" data-tint="${avatarTint(name.value || Account.user.displayName)}" data-avatar="" aria-pressed="${!avatar}" aria-label="Initiale de mon nom">${esc(initialOf(name.value || Account.user.displayName))}</button>${photoId ? `<button type="button" class="avatar-choice photo" data-avatar="${esc(photoId)}" aria-pressed="${avatar === photoId}" aria-label="Ma photo"><img src="${esc(photoSrc)}" alt=""></button>` : ""}${list
      .map(
        (c) =>
          `<button type="button" class="avatar-choice" data-avatar="${esc(c.id)}" aria-pressed="${avatar === c.id}" aria-label="${esc(c.name)}, ${esc(c.setName)}"><img src="${esc(avatarSource(c))}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove"></button>`,
      )
      .join("")}`;
    grid.querySelectorAll("[data-avatar]").forEach(
      (b) =>
        (b.onclick = () => {
          avatar = b.dataset.avatar || null;
          grid
            .querySelectorAll("[data-avatar]")
            .forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
          preview();
        }),
    );
  };
  name.oninput = () => {
    preview();
    // L'initiale de la rangée suit le nom tapé (lettre et couleur).
    const initial = grid?.querySelector(".avatar-choice.initial");
    if (!initial) return;
    const typed = name.value || Account.user.displayName;
    initial.textContent = initialOf(typed);
    initial.dataset.tint = avatarTint(typed);
  };
  handleInput.oninput = preview;
  if ($("#avatar-search")) $("#avatar-search").oninput = drawGrid;
  const photoInput = $("#avatar-photo-input");
  if (photoInput) {
    grid.addEventListener("click", (event) => {
      if (event.target.closest("#avatar-photo-button")) photoInput.click();
    });
    photoInput.onchange = async () => {
      const file = photoInput.files[0];
      photoInput.value = "";
      if (!file) return;
      error.textContent = "";
      try {
        newPhoto = await prepareAvatarPhoto(file);
        avatar = NEW_AVATAR_PHOTO;
        if ($("#avatar-search")) $("#avatar-search").value = "";
        drawGrid();
        preview();
      } catch (e) {
        error.textContent = e.message;
      }
    };
  }
  preview();
  drawGrid();
  if (focus === "handle") handleInput.focus();
  $("#profile-cancel").onclick = onBack || closeModal;
  form.onsubmit = async (event) => {
    event.preventDefault();
    error.textContent = "";
    const submit = $("#profile-submit");
    const identity = {
      displayName: name.value,
      handle: handleInput.value.trim() || null,
      avatarCardId: avatar,
    };
    submit.disabled = true;
    try {
      if (avatar === NEW_AVATAR_PHOTO) {
        const uploaded = await Players.act("avatar", { photo: newPhoto });
        if (!uploaded) return (submit.disabled = false);
        avatar = identity.avatarCardId = uploaded.avatarCardId;
        newPhoto = null;
      }
      const saved = publicFields
        ? await Players.act("settings", { ...publicFields(), identity })
        : await PlayerProfile.save(identity);
      if (!saved) return (submit.disabled = false);
      if (publicFields) {
        Players.mine = saved.player;
        PlayerProfile.apply(saved.profile);
      }
      if (form.isConnected && $("#modal").open) (onBack || closeModal)();
      if (page === "Compte") Account.profile();
      if (page === "Profil") render();
      toast("Profil mis à jour");
    } catch (e) {
      error.textContent = e.message;
      submit.disabled = false;
    }
  };
}

// Fenêtre « Qui peut voir ma collection ? » : deux pastilles (Moi seul,
// Abonnés) et un interrupteur pour la valeur en euros.
function openPrivacySettings(onBack = null) {
  const current = PlayerProfile.data || {};
  const chosen = current.visibility === "friends" ? "friends" : "private";
  modal(
    `<form class="auth-panel privacy-form cv-fenetre cv-feuille" id="privacy-form">
    <span class="cv-poignee" aria-hidden="true"></span>
    <h2>Qui peut voir ma collection ?</h2>
    <div class="cv-choix" role="radiogroup" aria-label="Qui peut voir ma collection ?">
      ${Object.entries(VISIBILITY_LABELS)
        .map(
          ([key, [label]]) =>
            `<label class="privacy-option"><input type="radio" name="visibility" value="${key}" ${chosen === key ? "checked" : ""}><span>${key === "private" ? "🔒" : "👥"} ${label}</span></label>`,
        )
        .join("")}
    </div>
    <label class="cv-interrupteur privacy-value"><span>Montrer la valeur en €</span><input type="checkbox" role="switch" id="privacy-show-value" ${current.showValue ? "checked" : ""}></label>
    <p class="auth-error" id="privacy-error" role="alert"></p>
    <div class="cv-boutons">
      <button class="primary cv-blanc" id="privacy-submit" type="submit">Enregistrer</button>
      <button class="secondary cv-verre-bouton" id="privacy-cancel" type="button">Annuler</button>
    </div>
  </form>`,
    onBack,
  );
  $("#privacy-cancel").onclick = onBack || closeModal;
  $("#privacy-form").onsubmit = async (event) => {
    event.preventDefault();
    const submit = $("#privacy-submit");
    submit.disabled = true;
    try {
      const saved = await PlayerProfile.save({
        visibility: $("#privacy-form").visibility.value,
        showValue: $("#privacy-show-value").checked,
      });
      if (!saved) return (submit.disabled = false);
      (onBack || closeModal)();
      if (page === "Compte") Account.profile();
      if (page === "Communauté") Community.load().then(() => communityView());
      toast("Confidentialité enregistrée");
    } catch (e) {
      $("#privacy-error").textContent = e.message;
      submit.disabled = false;
    }
  };
}

// Anciens comptes sans @pseudo : une petite fenêtre le propose à l'ouverture
// de l'appli (une fois par ouverture, « Plus tard » possible), avec une
// suggestion tirée du nom actuel.
function suggestedHandle(name) {
  let h = norm(name)
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 20);
  if (h.length < 3)
    h = (h + "_" + Math.floor(100 + Math.random() * 900)).replace(/^_/, "");
  return h;
}
let handleAsked = false;
async function askForHandle() {
  if (handleAsked) return;
  handleAsked = true;
  if (!PlayerProfile.data) await PlayerProfile.load();
  if (!PlayerProfile.data || PlayerProfile.data.handle) return;
  if ($("#modal").open) return;
  modal(`<form class="auth-panel profile-form handle-ask cv-fenetre cv-feuille" id="handle-ask" novalidate>
    <span class="cv-poignee" aria-hidden="true"></span>
    <h2>Choisis ton pseudo</h2>
    <div class="handle-field"><span aria-hidden="true">@</span><input id="handle-ask-input" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" value="${esc(suggestedHandle(Account.user.displayName))}" aria-label="Ton pseudo"></div>
    <p class="auth-error" id="handle-ask-error" role="alert"></p>
    <div class="cv-boutons">
      <button class="primary cv-blanc" id="handle-ask-submit" type="submit">Valider</button>
      <button class="secondary cv-verre-bouton" id="handle-ask-later" type="button">Plus tard</button>
    </div>
  </form>`);
  const input = $("#handle-ask-input");
  input.focus();
  input.select();
  $("#handle-ask-later").onclick = closeModal;
  $("#handle-ask").onsubmit = async (event) => {
    event.preventDefault();
    const submit = $("#handle-ask-submit");
    submit.disabled = true;
    $("#handle-ask-error").textContent = "";
    try {
      const saved = await PlayerProfile.save({ handle: input.value.trim() });
      if (!saved) return (submit.disabled = false);
      closeModal();
      if (page === "Compte") Account.profile();
      toast(`C’est noté : tu es @${saved.handle}.`);
    } catch (e) {
      $("#handle-ask-error").textContent = e.message;
      submit.disabled = false;
      input.focus();
    }
  };
}
