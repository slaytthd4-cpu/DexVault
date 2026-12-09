# Feuille de route DexVault

## Ce qui existe

- **Collection** : catalogue français (187 extensions, plus de 20 000 cartes, illustrateurs), exemplaires, classeurs de 9 ou 12 cases avec réservations et couvertures, souhaits, statistiques et valeur (cote Cardmarket), scanner photo, badges.
- **Comptes** : inscription, connexion, récupération du mot de passe, sauvegarde en ligne de la collection, notifications sur le téléphone.
- **Social** (réservé aux comptes de test, `server/dev-access.cjs`) : profils publics et abonnements, fil d'actualité et publications, messagerie, Explorer, modération. Voir [COMMUNAUTE.md](COMMUNAUTE.md).

## Nouvelle version (décembre 2026)

Une seule appli avec deux portes à l'ouverture : **Ma collection** et **Espace Commu**. Le style (décors réalistes, tuiles en verre) et tous les écrans sont fixés par la maquette validée. Les décisions de fond :

- âge minimum 13 ans, accord d'un parent avant 15 ans ;
- les « amis » deviennent des abonnés qui se suivent mutuellement (fait, migration 024) ;
- pas de paiement sur le site : vente et échange s'arrangent par message ;
- Combats et Aventure retirés ;
- pas de petits textes d'explication sur les écrans ;
- côté collection, rien de plus que ce qui existe déjà.

Le chantier se fait sur le site d'essai https://beta.dexvault.fr ([BETA.md](BETA.md)), en neuf étapes, une pull request par étape :

1. Site d'essai : base séparée, faux joueurs, publication.
2. Nouveau style (décors, verre, mode nuit).
3. Connexion, inscription avec l'âge, premier lancement, écran à deux portes.
4. Ma collection au nouveau style, catalogue, couvertures de classeurs.
5. Profil unique, décors de profil, abonnés et abonnements.
6. Fil, publications et commentaires.
7. Messagerie.
8. Échanges et avis, authentification de cartes, Marché.
9. Modération, version ordinateur, puis passage sur dexvault.fr.

## À garder en tête

- Le vrai site https://dexvault.fr tourne encore sur l'ancien dépôt MyVault. Les outils pour le remplacer (publier, revenir en arrière, sauvegarde de nuit, surveillance) sont maintenant ici, lancés seulement à la main par Evan : voir [PASSAGE.md](PASSAGE.md). La fabrication de l'appli Android reste dans l'ancien dépôt.
- Clubs : idée en attente.
