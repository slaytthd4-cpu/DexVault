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
        // Lien d'une notification (publication, message, cloche) : droit
        // dans l'Espace Commu.
        const commuLink = /[?&]vue=(communaute|messages|notifications)\b/.test(
          window.location.search,
        );
        if (commuLink) Espace.set("commu");
        CollectionSync.refresh();
        // Récompenses gagnées pendant l'absence (titres, cadres…) : Dressing.
        Dressing.start();
        Friends.readInvite();
        Community.readLink();
        // Messagerie (comptes de test) : pastille 💬 et lien de notification.
        // Espace Commu fermé selon l'âge : rien à surveiller avant que la
        // date soit donnée (core/commu-age.js les lance ensuite).
        if (newNavigation()) {
          if (CommuAge.open()) Messages.watch();
          Messages.readLink();
          Notifications.readLink();
          if (CommuAge.open()) Notifications.watch();
        }
        Friends.watch();
        const welcome = () => {
          // Nouveau compte : tuto de bienvenue de l'espace ouvert (le pseudo
          // est déjà choisi). Les autres le voient aussi à leur premier passage.
          if (Tutorial.pending) Tutorial.startAfterIntro();
          // Laisse l'animation d'ouverture se terminer avant de proposer.
          else {
            window.setTimeout(() => askForHandle().catch(() => {}), 2500);
            // Booster encore fermé : la fête « Nouveau booster ! » (une fois
            // par jour), quand rien d'autre n'est ouvert.
            window.setTimeout(() => Boosters.announce().catch(() => {}), 4000);
          }
        };
        // Espace Commu ouvert à ce compte : nouveau compte → premier lancement
        // (photo, bio, décor, règles…), puis on choisit sa porte.
        if (PremierLancement.wanted())
          PremierLancement.open(() => Portes.open(welcome));
        // Ancien compte (créé avant la nouvelle version) : la fenêtre « Le
        // nouveau DexVault » une seule fois, puis les deux portes.
        else if (newNavigation() && !commuLink && NouveauDexVault.wanted())
          NouveauDexVault.open(() => Portes.open(welcome));
        else if (newNavigation() && !commuLink) Portes.open(welcome);
        else welcome();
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
