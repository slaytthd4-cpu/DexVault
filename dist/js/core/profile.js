/**
 * Profil du joueur (page Compte) : nom affiché, pseudo unique (@pseudo),
 * avatar (une carte de sa collection, recadrée sur l'illustration) et
 * confidentialité (« Qui peut voir ma collection ? », valeur visible ou non).
 * Serveur : /api/profile (server/profile.cjs). « Mes amis » ouvre la
 * collection aux amis (core/friend-collection.js).
 */
const VISIBILITY_LABELS = {
  private: ["Personne", "Ta collection reste visible par toi seul."],
  friends: ["Mes amis", "Seuls tes amis peuvent la consulter."],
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
function profileAvatar(name, cardId, extra = "") {
  const card = cardId ? byCard.get(cardId) : null;
  const src = avatarSource(card, !extra.includes("small"));
  if (src)
    return `<span class="account-avatar card-avatar ${extra}" aria-hidden="true"><img src="${esc(src)}" alt="" referrerpolicy="no-referrer" data-on-error="fallback"><span hidden>${esc(initialOf(name))}</span></span>`;
  return `<span class="account-avatar ${extra}" aria-hidden="true">${esc(initialOf(name))}</span>`;
}
function initialOf(name) {
  return (name || "?").trim().charAt(0).toUpperCase() || "?";
}

const PROFILE_EDITOR_TABS = [
  ["identity", "Identité"],
  ["showcase", "Vitrine"],
  ["visibility", "Visibilité"],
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
    `<form class="auth-panel profile-form profile-editor${player ? " profile-editor-tabs" : ""}" id="profile-form" novalidate>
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
    <label for="profile-display-name">Nom affiché</label>
    <input id="profile-display-name" maxlength="70" autocomplete="nickname" value="${esc(Account.user.displayName)}" required>
    <label for="profile-handle">Pseudo</label>
    <div class="handle-field"><span aria-hidden="true">@</span><input id="profile-handle" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="ton_pseudo" value="${esc(current.handle || "")}"></div>
    <p class="note">Unique, pour que tes amis te trouvent. 3 à 20 caractères : lettres sans accent, chiffres ou _. Ton adresse e-mail n’est jamais montrée.</p>
    <fieldset class="avatar-picker">
      <legend>Avatar</legend>
      ${
        owned.length
          ? `<input type="search" id="avatar-search" placeholder="Chercher une de mes cartes" aria-label="Chercher une carte pour l’avatar">
      <div class="avatar-grid" id="avatar-grid"></div>`
          : '<p class="note">Ajoute des cartes à ta collection pour en choisir une comme avatar.</p>'
      }
    </fieldset>
    </div>
    ${player ? playerProfileFields(player) : ""}
    </div>
    <div class="profile-editor-footer">
    <p class="auth-error" id="profile-error" role="alert"></p>
    <div class="profile-actions">
      <button class="secondary" id="profile-cancel" type="button">Annuler</button>
      <button class="primary" id="profile-submit" type="submit">Enregistrer</button>
    </div>
    </div>
  </form>`,
    onBack,
  );
  const form = $("#profile-form");
  if (player) bindProfileEditorTabs(form);
  const publicFields = player ? bindPlayerProfileFields(player, owned) : null;
  const name = $("#profile-display-name"),
    handleInput = $("#profile-handle"),
    error = $("#profile-error");
  const preview = () => {
    $("#profile-preview").innerHTML =
      `${profileAvatar(name.value || Account.user.displayName, avatar, "big")}<span><b>${esc(name.value.trim() || "Ton nom")}</b><small>${handleInput.value.trim() ? "@" + esc(handleInput.value.trim().replace(/^@/, "").toLowerCase()) : "Pas encore de pseudo"}</small></span>`;
  };
  const grid = $("#avatar-grid");
  const drawGrid = () => {
    if (!grid) return;
    const query = norm($("#avatar-search").value);
    const list = owned
      .filter((c) => !query || norm(c.name).includes(query))
      .slice(0, 60);
    grid.innerHTML = `<button type="button" class="avatar-choice initial" data-avatar="" aria-pressed="${!avatar}" aria-label="Initiale de mon nom">${esc(initialOf(name.value || Account.user.displayName))}</button>${list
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
  name.oninput = handleInput.oninput = preview;
  if (grid) $("#avatar-search").oninput = drawGrid;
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
      toast("Profil enregistré.");
    } catch (e) {
      error.textContent = e.message;
      submit.disabled = false;
    }
  };
}

// Fenêtre « Qui peut voir ma collection ? ».
function openPrivacySettings() {
  const current = PlayerProfile.data || {};
  modal(`<form class="auth-panel privacy-form" id="privacy-form">
    <h2>Qui peut voir ma collection ?</h2>
    <p class="privacy-soon">Tes amis voient tes cartes, tes classeurs et tes souhaits, en lecture seule. <b>Jamais tes prix d’achat, tes notes ni ton adresse e-mail.</b></p>
    <div class="privacy-options" role="radiogroup">
      ${Object.entries(VISIBILITY_LABELS)
        .map(
          ([key, [label, help]]) =>
            `<label class="privacy-option"><input type="radio" name="visibility" value="${key}" ${(current.visibility || "private") === key ? "checked" : ""}><span><b>${label}</b><small>${help}</small></span></label>`,
        )
        .join("")}
    </div>
    <label class="privacy-value"><input type="checkbox" id="privacy-show-value" ${current.showValue ? "checked" : ""}><span><b>Montrer la valeur de ma collection</b><small>Sinon, les autres voient tes cartes mais jamais leur valeur en €.</small></span></label>
    <p class="auth-error" id="privacy-error" role="alert"></p>
    <div class="profile-actions">
      <button class="secondary" id="privacy-cancel" type="button">Annuler</button>
      <button class="primary" id="privacy-submit" type="submit">Enregistrer</button>
    </div>
  </form>`);
  $("#privacy-cancel").onclick = closeModal;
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
      closeModal();
      if (page === "Compte") Account.profile();
      if (page === "Communauté") Community.load().then(() => communityView());
      toast("Confidentialité enregistrée.");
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
  modal(`<form class="auth-panel profile-form handle-ask" id="handle-ask" novalidate>
    <h2>Choisis ton pseudo</h2>
    <p>Nouveau : chaque joueur a un <b>@pseudo</b> unique. C’est grâce à lui que tes amis te trouvent et t’ajoutent.</p>
    <div class="handle-field"><span aria-hidden="true">@</span><input id="handle-ask-input" maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" value="${esc(suggestedHandle(Account.user.displayName))}" aria-label="Ton pseudo"></div>
    <p class="note">3 à 20 caractères : lettres sans accent, chiffres ou _. Tu pourras le changer dans ⚙ → Modifier mon profil.</p>
    <p class="auth-error" id="handle-ask-error" role="alert"></p>
    <div class="profile-actions">
      <button class="secondary" id="handle-ask-later" type="button">Plus tard</button>
      <button class="primary" id="handle-ask-submit" type="submit">Valider</button>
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
