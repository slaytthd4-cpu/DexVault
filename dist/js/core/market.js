/**
 * Marché (docs/COMMUNAUTE.md, brique 5) : onglet de la barre du bas. Pour
 * l'instant une page d'attente ; viendront les annonces des joueurs (photo,
 * prix, état, lien Vinted, eBay ou Leboncoin) et les annonces eBay
 * automatiques. DexVault ne gère ni paiement ni envoi.
 */
function marketView() {
  $("#main").innerHTML =
    `<section class="community-page" aria-labelledby="market-heading">
    <div class="community-soon">
      <span class="community-soon-tag">Bientôt</span>
      <h2 id="market-heading">Le Marché arrive</h2>
      <p>Les joueurs pourront publier les cartes qu’ils vendent (photo, prix, état) avec leur lien Vinted, eBay ou Leboncoin, et des annonces eBay arriveront toutes seules.</p>
      <p>DexVault ne touche ni à l’argent ni aux envois : tu achètes directement chez le vendeur.</p>
    </div>
  </section>`;
}
