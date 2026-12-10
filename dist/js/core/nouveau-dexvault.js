/**
 * « Le nouveau DexVault » : une petite fenêtre, une seule fois, pour les
 * comptes créés avant la nouvelle version (ils n'ont pas de date de
 * naissance : Account.user.commuAge vaut « missing »). Elle s'ouvre avant
 * l'écran à deux portes. La marque (liste des comptes qui l'ont vue sur cet
 * appareil) est gardée dans les préférences de l'appareil.
 */
const NOUVEAU_DEXVAULT_CLE = "nouveauDexVault";

const NouveauDexVault = {
  vus() {
    const list = DisplayPreferences.read()[NOUVEAU_DEXVAULT_CLE];
    return Array.isArray(list) ? list : [];
  },

  wanted() {
    if (!Account.user || !newNavigation() || Tutorial.pending) return false;
    if (Account.user.commuAge !== "missing") return false;
    return !this.vus().includes(Account.user.id);
  },

  open(after) {
    const id = Account.user.id;
    DisplayPreferences.set(
      NOUVEAU_DEXVAULT_CLE,
      [...this.vus().filter((v) => v !== id), id].slice(-20),
    );
    const ligne = (ico, texte) =>
      `<div class="pop-row pop-info"><span class="pop-ico" aria-hidden="true">${ico}</span><span class="pop-label">${texte}</span></div>`;
    modal(`<div class="pop nouveau-dexvault">
      <h2>Le nouveau DexVault ✨</h2>
      <div class="pop-list">
        ${ligne("🃏", "Ta collection, tes classeurs et tes souhaits sont toujours là.")}
        ${ligne("💬", "Nouveau : l’Espace Commu, pour suivre et échanger avec d’autres collectionneurs.")}
        ${ligne("👋", "Les Combats et l’Aventure ont été retirés.")}
      </div>
      <div class="pop-actions seul"><button type="button" class="pop-btn primary" id="nouveau-dexvault-ok">C’est parti !</button></div>
    </div>`);
    const dialog = $("#modal");
    let fini = false;
    const suite = () => {
      if (fini) return;
      fini = true;
      dialog.removeEventListener("close", suite);
      if (after) after();
    };
    dialog.addEventListener("close", suite);
    $("#nouveau-dexvault-ok").onclick = () => closeModal();
  },
};
