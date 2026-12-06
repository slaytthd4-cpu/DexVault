VaultInstall.init();
Offline.init();
Tutorial.readWelcome();
Account.init()
  .then((user) => {
    if (user) return loadCatalog();
  })
  .then(() => {
    try {
      if (Account.user) {
        CollectionSync.refresh();
        Friends.readInvite();
        Community.readLink();
        // Messagerie (comptes de test) : pastille 💬 et lien de notification.
        if (newNavigation()) {
          Messages.watch();
          Messages.readLink();
        }
        Friends.watch();
        // Nouveau compte : visite guidée des rubriques (le pseudo est déjà choisi).
        if (Tutorial.pending) Tutorial.startAfterIntro();
        // Laisse l'animation d'ouverture se terminer avant de proposer.
        else window.setTimeout(() => askForHandle().catch(() => {}), 2500);
      }
    } catch {
      /* Lien d'invitation illisible : on reste sur l'accueil. */
    }
  })
  .catch(() => {
    $("#main").innerHTML =
      '<p role="alert">Impossible de charger votre collection en ligne.</p><button class="primary" id="account-retry">Réessayer</button>';
    $("#account-retry").onclick = () => window.location.reload();
  });
