/**
 * Bouton rond au-dessus de la barre du bas (téléphone).
 * - Menu « Créer » (➕ rouge) : retiré pour l'instant à la demande du
 *   propriétaire (4 décembre 2026), on le remettra plus tard
 *   (CREATE_MENU_ENABLED).
 * - Sur la page Messages : crayon bleu « Nouveau message ».
 * Seulement avec la nouvelle navigation (newNavigation, core/navigation.js).
 * Caché sur le Scanner, dans un classeur, dans une conversation, pendant une sélection de cartes et
 * quand le clavier recouvre la barre. Les actions encore en construction
 * (docs/COMMUNAUTE.md) sont montrées grisées avec « Bientôt ».
 */
// ➕ « Créer » caché partout tant que ce réglage vaut false.
const CREATE_MENU_ENABLED = false;
// Sur la page Messages, le bouton devient « Nouveau message » (crayon).
const CREATE_ICONS = {
  create: [
    "Créer : ajouter une carte, faire coucou…",
    '<path d="M12 5v14M5 12h14" />',
  ],
  write: [
    "Nouveau message",
    '<path d="M4 20h4L19 9l-4-4L4 16Z" /><path d="m13.5 6.5 4 4" />',
  ],
};
const CreateMenu = {
  sync() {
    const button = $("#create");
    if (!button) return;
    const mode = page === "Messages" ? "write" : "create";
    if (button.dataset.createMode !== mode) {
      button.dataset.createMode = mode;
      const [label, icon] = CREATE_ICONS[mode];
      button.setAttribute("aria-label", label);
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
    }
    button.hidden =
      !Account.user ||
      !newNavigation() ||
      bottomNav.hidden ||
      ["Scan", "Classeur", "Conversation"].includes(page) ||
      isBulkSelection() ||
      (mode === "create" && !CREATE_MENU_ENABLED) ||
      // Pas de pseudo : la page Messages propose d'abord d'en choisir un.
      (mode === "write" && Messages.data?.handle === false);
  },
  open() {
    const soon = [
      ["✍️", "Publier un post"],
      ["🔄", "Proposer un échange"],
      ["🔍", "Demander « Vrai ou faux ? »"],
      ["🏷️", "Vendre une carte"],
    ];
    modal(`<h2>Créer</h2>
      <div class="create-menu">
        <button type="button" data-create="scan"><span aria-hidden="true">📷</span>Scanner une carte</button>
        <button type="button" data-create="search"><span aria-hidden="true">🃏</span>Chercher une carte à ajouter</button>
        <button type="button" data-create="wave"><span aria-hidden="true">👋</span>Faire coucou à un ami</button>
        ${soon.map(([icon, label]) => `<button type="button" disabled><span aria-hidden="true">${icon}</span>${label}<small>Bientôt</small></button>`).join("")}
      </div>`);
    const actions = {
      scan: () => visitSection("Scan"),
      search: () => openCatalog("", null, "Cartes"),
      wave: () => openCommunity("fil"),
    };
    $("#modalbody")
      .querySelectorAll("[data-create]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            closeModal();
            actions[b.dataset.create]();
          }),
      );
  },
};
$("#create").onclick = () =>
  $("#create").dataset.createMode === "write"
    ? newMessage()
    : CreateMenu.open();
