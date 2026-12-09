/**
 * Marché (docs/COMMUNAUTE.md, brique 5) : onglet de la barre du bas de
 * l'Espace Commu. Pas encore construit : une tuile « Bientôt » (maquette :
 * annonces des joueurs avec lien Vinted, eBay ou Cardmarket, sans paiement
 * sur DexVault).
 */
function marketView() {
  $("#main").innerHTML =
    `<section class="cm-page" aria-label="Marché">${commuSoon("🏷️", "Le Marché")}</section>`;
}
