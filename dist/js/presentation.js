// Page de présentation : l'appli installée sur l'écran d'accueil va
// directement à la connexion (la présentation sert aux visiteurs du site).
if (
  window.matchMedia?.("(display-mode: standalone)").matches ||
  navigator.standalone
)
  window.location.replace("/connexion");
