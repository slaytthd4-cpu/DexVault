// Page publique d'un profil « Tout le monde » : dexvault.fr/@pseudo, visible
// sans compte (docs/COMMUNAUTE.md, « Brique Profils publics »). Pas de script,
// pas de lien vers d'autres sites ; un aperçu soigné quand on partage le lien.
const { catalogCard } = require("./players.cjs");

const ENTITIES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);
const number = (n) => Number(n || 0).toLocaleString("fr-FR");

function cardImage(id, label) {
  const card = catalogCard(id);
  const name = card ? card.name : id;
  return card?.image
    ? `<span class="player-cardimg" role="img" aria-label="${esc(label || name)}"><img src="${esc(card.image)}/low.webp" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`
    : `<span class="player-cardimg"><span>${esc(name)}</span></span>`;
}

function avatar(p) {
  const initial = esc((p.displayName || "?").trim().charAt(0).toUpperCase());
  // Photo importée de la galerie (migration 034).
  const photo = /^photo-([0-9a-f]{32})$/.exec(p.avatarCardId || "");
  if (photo)
    return `<span class="account-avatar card-avatar photo-avatar big" aria-hidden="true"><img src="/api/avatars/${photo[1]}" alt=""></span>`;
  const card = p.avatarCardId ? catalogCard(p.avatarCardId) : null;
  return card?.image
    ? `<span class="account-avatar card-avatar big" aria-hidden="true"><img src="${esc(card.image)}/high.webp" alt="" referrerpolicy="no-referrer"></span>`
    : `<span class="account-avatar big" aria-hidden="true">${initial}</span>`;
}

function publicProfilePage(p, origin) {
  const base = String(origin || "").replace(/\/$/, "");
  const url = `${base}/@${p.handle}`;
  const c = p.collection;
  const since = new Date(p.memberSince).getFullYear();
  const summary = c
    ? `${number(c.copies)} cartes, ${number(c.sets)} extensions sur DexVault.`
    : "Collectionneur de cartes Pokémon sur DexVault.";
  const description = (p.bio ? p.bio + " · " : "") + summary;
  const grail = p.grailCardId ? catalogCard(p.grailCardId) : null;
  const ogImage =
    (p.grailCardId && grail?.image && `${grail.image}/high.webp`) ||
    `${base}/assets/myvault-512.png`;
  const stats = c
    ? `<div class="player-stats">
        ${c.value != null ? `<div class="player-stat value"><small>Valeur</small><b>${esc(c.value.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }))}</b></div>` : ""}
        <div class="player-stat"><small>Cartes</small><b>${number(c.copies)}</b></div>
        <div class="player-stat"><small>Extensions</small><b>${number(c.sets)}</b></div>
        <div class="player-stat"><small>Doublons</small><b>${number(c.doubles)}</b></div>
        <div class="player-stat"><small>Souhaits</small><b>${number(c.wishes)}</b></div>
      </div>`
    : `<p class="player-private">Collection privée</p>`;
  return `<!doctype html>
<html lang="fr" data-theme="sombre" data-moment="jour">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#ffffff">
<title>${esc(p.displayName)} (@${esc(p.handle)}) · DexVault</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="profile">
<meta property="og:site_name" content="DexVault">
<meta property="og:title" content="${esc(p.displayName)} sur DexVault">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(ogImage)}">
<meta name="twitter:card" content="summary">
<link rel="icon" type="image/svg+xml" href="/assets/myvault.svg">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@500;600;700;800;900&display=swap">
<link rel="stylesheet" href="/css/theme.css">
<link rel="stylesheet" href="/css/profil.css">
<link rel="stylesheet" href="/css/verre.css?v=1">
</head>
<body>
<main class="player-public">
  <a class="player-public-top" href="/"><img src="/assets/myvault.svg" alt="">DexVault</a>
  <section class="player-page">
    <div class="player-card">
      <div class="player-banner"><img class="day" src="/img/entetes/${esc(p.banner)}.webp" alt=""><img class="night" src="/img/entetes/${esc(p.banner)}-nuit.webp" alt=""></div>
      <div class="player-body">
        <div class="player-avatar">${avatar(p)}</div>
        <div><h1 class="player-name">${esc(p.displayName)}</h1>
        <p class="player-handle">@${esc(p.handle)} · Membre depuis ${since}</p></div>
        <p class="player-counts"><span><b>${number(p.followers)}</b> abonnés</span><span><b>${number(p.following)}</b> abonnements</span></p>
        ${p.bio ? `<p class="player-bio">${esc(p.bio)}</p>` : ""}
        ${p.favoritePokemon ? `<div class="player-tags"><span class="player-tag">❤️ Pokémon préféré : ${esc(p.favoritePokemon)}</span></div>` : ""}
        ${stats}
      </div>
    </div>
    ${grail ? `<section class="player-section"><h2 class="player-name">Carte Graal</h2><div class="player-grail">${cardImage(p.grailCardId)}<p><b>${esc(grail.name)}</b><small>${esc(grail.setName || "")}</small><small>La carte dont ${esc(p.displayName)} rêve.</small></p></div></section>` : ""}
    ${p.showcaseCards.length ? `<section class="player-section"><h2 class="player-name">Vitrine</h2><div class="player-cards">${p.showcaseCards.map((id) => cardImage(id)).join("")}</div></section>` : ""}
    <a class="player-join" href="/?ami=${encodeURIComponent(p.handle)}">Rejoins ${esc(p.displayName)} sur DexVault</a>
  </section>
</main>
</body>
</html>`;
}

module.exports = { publicProfilePage };
