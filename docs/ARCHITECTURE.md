# Architecture — interface actuelle et base cible

## Découpage conservateur

Les fichiers sont séparés par responsabilité. L'écran de connexion charge ses scripts depuis `dist/index.html` et l'application les charge depuis `server/collection.html`. Ces scripts classiques partagent un état et se chargent dans un ordre explicite, sans étape de compilation.

`core/state.js` contient l'état de la collection et de la navigation. Les vues lisent cet état et appellent les fonctions des autres domaines. `app.js` lance le chargement du catalogue seulement après la déclaration de toutes les fonctions, y compris celles des classeurs. Les tests vérifient cet ordre réel.

Côté serveur, `server/app.cjs` assemble les routes et sert les pages. `server/http/session.cjs` gère les cookies et la protection des requêtes. Les routes délèguent au service des comptes ou au stockage de la collection. `server/collection-validation.cjs` contrôle la forme et la cohérence des données avant l'écriture. Il distingue les identifiants internes (exemplaire, classeur, liste : lettres, chiffres, `_` et `-`) des références du catalogue (`cardId` des exemplaires, cases, réservations et souhaits), qui acceptent aussi `.`, `!` et la seule séquence `%3F` pour les extensions comme `sv03.5` et les Zarbi `exu-!` / `exu-%3F`. Ce format reste fermé (pas d'espace, de `..`, de barre oblique, de guillemet ni de chevron) ; l'appartenance au catalogue n'est pas vérifiée, pour conserver les anciennes références et les fiches manuelles.

## Ajout multiple

« Ajout multiple » (`binders/selection.js`) passe tout de suite en sélection, sans fenêtre au départ : toucher une carte la coche (contour blanc), la toucher encore la retire. Une barre en verre remplace le menu du bas sur téléphone (en bas au centre sur ordinateur) : nombre de cartes choisies, « Tout retirer », la destination (Inventaire par défaut, puis la dernière choisie le temps de la visite) et le bouton rouge « Ajouter (n) ». Toucher la destination ouvre « Ajouter dans… » (Inventaire, chaque classeur avec son logo, chaque liste de souhaits) ; changer de destination garde la sélection. On peut aussi cocher plusieurs cartes d'un seul geste, comme dans Photos sur iPhone : un glissé qui part sur le côté depuis une carte coche (ou décoche, si elle l'était) toutes les cartes entre elle et le doigt, dans l'ordre de la grille ; revenir en arrière rend aux autres leur état d'avant, et la page défile seule près du haut ou de la barre. Un glissé vers le haut ou le bas reste un défilement (`touch-action: pan-y` sur les cartes). Au doigt (événements tactiles, pour l'iPhone), appuyer un instant sur une carte lance aussi le geste, dans tous les sens ; la page ne défile alors plus que toute seule près des bords. Lancé depuis un classeur ou une liste de souhaits, la destination est fixe. Vers un classeur, « Ajouter (n) » ajoute directement les cartes à la collection (+1 exemplaire, version non précisée, modifiable ensuite) et les range dans les places libres à partir de la page ouverte, sans autre fenêtre ; les retirer du classeur les renvoie dans « Cartes à ranger ».

## Filtres et tri

Toutes les listes de cartes (catalogue, extension, mes cartes, illustrateur, liste de souhaits, doubles) utilisent le même composant, `cardFilterPanel` et `bindCardFilters` (`catalog/filters.js`) : une recherche en pilule et un bouton rond « Filtres » (avec le nombre de filtres actifs). Il ouvre un seul volet en verre (en bas sur téléphone, au centre sur ordinateur) : Trier par (avec l'interrupteur ↑ ↓), Ma collection, Rareté (symbole et nombre), Type (symboles d'énergie, Dresseur, Énergie), Partie de la série (Toute, Principale, Secrètes, sous-collection) et Série. La liste derrière se met à jour en direct ; le bouton rouge dit combien de cartes s'afficheront, × annule les changements. Sous la barre, les filtres actifs et le tri choisi s'affichent en pastilles qu'on retire d'un toucher, avec « Tout effacer » dès qu'il y en a deux. Styles : bloc « Filtres » de `verre.css`. La page Illustrateurs reprend la même barre et le même volet, et « Cartes à ranger » de la page Classeurs le même bouton Filtres (sans recherche).

## Page Classeurs

`collection/lists-view.js` (`binderTile`) affiche chaque classeur en tuile aux couleurs de sa couverture (couleur, logo, effet, dos plus sombre à gauche), avec sa valeur, « x / y cartes · n pages » et une barre de remplissage ; tous sur une seule rangée qu'on fait glisser (`.binder-shelf`, règles dans `css/classeur-creation.css` : un peu plus de deux tuiles visibles sur téléphone, la rangée allant jusqu'aux bords de l'écran, tuiles de 230 px sur ordinateur ; une seule tuile pleine largeur s'il n'y a qu'un classeur). Le nombre de classeurs s'affiche à côté du titre de la barre du haut (`#title[data-count]`, retiré à chaque changement de page dans `navigation.js`) ; le bouton rouge « ＋ Créer un classeur » reste seul à droite.

## Cartes à ranger

`binders/unfiled.js` affiche sous les classeurs les exemplaires possédés sans classeur, regroupés par carte, sur une seule rangée qu'on fait défiler sur le côté (`.unfiled-rail`, triée par extension puis numéro), comme dans un classeur ouvert. À droite du titre, le bouton « Filtres » commun (`cardFilterPanel`, préférence `filters:a-ranger`) remplace le nombre d'exemplaires ; les filtres actifs s'affichent en pastilles sous le titre. Toucher une de ces cartes ouvre sa fiche. On range une carte uniquement en la glissant depuis le bandeau « Cartes à ranger » d'un classeur ouvert (titre avec le nombre d'exemplaires et bouton « + Ajouter »). Toucher une case vide affiche seulement un rappel dans la petite fenêtre du haut ; les anciens choix de case et de carte ont été retirés.

## Classeurs, couvertures et cartes

`binders/cover.js` et `binders/cover-options.js` gèrent les couvertures de classeur ; la liste des couleurs et motifs est partagée avec la validation du serveur. Les effets proposés (`coverPatternChoices`) sont sur le thème Pokémon et légèrement animés (CSS, coupés si l'appareil limite les animations) : Poké Balls, Éclairs, Flammes, Vagues, Feuilles, Brume spectrale, Ondes psy, Écailles de dragon, Shiny, Holo de carte, et depuis le 08/12/2026 Neige, Cristaux de glace, Bulles, Pétales, Cœurs, Lucioles, Arc-en-ciel, Tempête de sable, Galaxie (20 effets). 32 couleurs de bannière (12 ajoutées le 08/12/2026 : Ébène, Nuage, Ciel, Turquoise, Menthe, Pomme, Soleil, Chocolat, Cerise, Bordeaux, Fuchsia, Lavande). Après un ajout de couleur ou d'effet, le serveur doit être redémarré (il lit `cover-options.js` au démarrage pour valider les collections). Les anciens effets (`stars`, `aurora`, `prism`, `gold`, `orbits`) restent acceptés pour les classeurs qui les utilisent mais ne sont plus proposés. Les 42 logos Pokémon sont des sprites animés de Pokémon Noir et Blanc (`dist/assets/binder-anim-<id>.gif`, projet PokeAPI). Fenêtres « Nouveau classeur » et « Modifier le classeur » (`editBinder`, même contenu prérempli : nom, format, logo, bannière, effet ; « Personnaliser la couverture » a été retiré) (`css/classeur-creation.css`, chargée après `verre.css`) : en haut, l'aperçu en direct est la même tuile que sur la page Classeurs (`binderCoverPreview` + `binderTileContent`), avec la pastille « ↺ Classique » quand la couverture n'est plus classique ; puis le nom, le format des pages en deux boutons avec la grille dessinée (`binderPageFormat`, champ `pageSize`), les onglets Logo / Bannière / Effet en verre (actif en blanc), et des choix compacts (logos et couleurs en ronds, effets en vignettes aux couleurs de la bannière) dans une zone de hauteur fixe qui défile seule ; le bouton Créer (ou Annuler / Enregistrer) reste visible en bas. L'effet choisi se voit aussi sur les tuiles de la page Classeurs. Test : `scripts/test-covers.cjs`. `cards/copy-form.js` décrit un exemplaire : quantité (boutons − et +), version et classeur visibles, puis « Plus de détails » repliable (état, gradation, prix d'achat, valeur estimée, date, provenance, notes), ouvert ou fermé comme la dernière fois sur l'appareil (préférence `detailsAjout`) et rouvert tout seul si un champ replié est mal rempli ; `cards/gallery.js` la galerie des cartes (avec effet holo 3D : la carte s'incline sous le doigt avec le reflet de sa rareté, coupé si l'appareil limite les animations ; un appui sur la carte l'ouvre en grand avec `openCardZoom`, utilisable depuis n'importe quel écran, sur un décor fait de sa propre illustration floutée et assombrie (`.zoom-decor`, ajouté une fois l'image chargée ; sans image, fond bleu nuit) ; la carte y a des coins arrondis et des bords rognés de 1,5 % pour masquer les scans un peu penchés ou mal découpés) et `catalog/filters.js` les filtres du catalogue (raretés, types). `core/install.js` gère l'installation sur l'écran d'accueil du téléphone (`manifest.webmanifest`). `server/http/catalogue.cjs` envoie `catalog.json` compressé.

## Fiche d'une carte

Sous l'image (`cards/detail.js`), des tuiles de verre séparées, de haut en bas (styles dans `css/fiche-carte.css`, chargé après `verre.css` pour ne pas se mélanger aux anciennes règles de `card-gallery.css`) :

1. en haut, sur la ligne de la série et du numéro : rareté et illustrateur en petites pastilles (`#cardmeta`, TCGdex pour ces informations seulement) ; l’illustrateur ouvre sa page ;
1. bis. un encadré propre à l'endroit d'où l'on vient (paramètre `place` de `cardDetail`) : dans un classeur, la page et la case avec Déplacer / échanger, la version, Libérer l'emplacement ou, pour une réservation, « Je possède cette carte » (`slotActions`, `binders/view.js`) ; pour une carte à ranger, une ligne discrète « À ranger · glisse-la dans un classeur » (`openUnfiledCard`, `binders/inventory.js`) ;
1. deux boutons seulement (`drawDetailCollection`) : la pilule verte en verre « ＋ Ajouter » (`#own`, fenêtre d’ajout `openCopyForm`, nombre possédé en pastille blanche ; reflet qui passe, ＋ qui tourne au toucher, rebond après un ajout) et le rond ❤️ (`#wish`) qui, comme sur les tuiles, ajoute la carte à la liste ouverte ou à « À trouver », puis la retire de toutes les listes au deuxième appui (rouge en verre quand elle est souhaitée ; en s’allumant il gonfle avec une onde et huit petits cœurs, en s’éteignant il se dégonfle). Plus de ♡ dans l'en-tête ;
1. la cote Cardmarket (`priceBlock`) : valeur, variation sur 7 jours, courbe des moyennes (`priceCurve` : il y a 30 jours, 7 jours, hier et aujourd'hui, avec la variation depuis le premier point ; Cardmarket ne donne pas d'historique jour par jour, et il faut au moins deux points), moyennes 7 et 30 jours, prix le plus bas, Reverse, date ; puis « Acheter ou vendre » (`marketLinks`, nouvel onglet) : Cardmarket ouvre directement la page de la version (`/fr/Pokemon/Products?idProduct=…`, recherche par nom si la carte n'a pas de produit ; Cardmarket exige d'être connecté à son compte, aucun lien public ne fonctionne) ; Vinted et eBay cherchent le nom (tirets spéciaux remplacés par des espaces), le numéro et « pokemon ». Pilules aux couleurs de chaque site ;
1. le bouton rouge « Partager dans l'Espace Commu » (`#share-commu`, caché en sélection multiple) : ouvre Publier (`openPostComposer(done, { body, cards })`) avec la carte jointe et un texte déjà écrit (« Nouvelle carte dans ma collection : … » si elle est possédée, sinon « Je cherche cette carte : … »).
1. tout en bas, « Mes exemplaires » (`#fc-owned`, caché sans exemplaire) : un par ligne avec version, classeur ou « Cartes à ranger », détails (`copyFacts`), ×N et « − » (`removeCopyFromDetail`).

En-tête sans bande sombre (le décor continue, léger voile en haut) : série et numéro sur la première ligne, rareté et illustrateur sur la deuxième (une seule ligne sur ordinateur), toutes en pastilles de verre identiques. La croix, les flèches ‹ › et le compteur « 2 / 12 » sont en verre ; « Partager dans l'Espace Commu » est en rouge transparent comme le ❤️. La courbe n'écrit la valeur qu'au premier et au dernier point.

Les anciens onglets Collection / Souhaits, les tuiles « Ma collection » / « Mes souhaits » et le bouton « Retirer » à côté du nombre ont disparu (demande du propriétaire : moins de choses sous la carte).

## Valeur de la collection

L'écran Statistiques (`stats` dans `collection/collection.js`, valeur dans `collection/value.js`, styles `css/valeur.css`) est organisé de haut en bas : valeur estimée totale (et total dépensé / plus-value si des prix d'achat sont saisis) ; courbe « Évolution de la valeur » avec la variation de la période (la valeur n'est pas répétée) ; quatre chiffres clés (exemplaires, cartes différentes, extensions, classeurs) ; raccourci « Mes doubles » ; « Mes cartes les plus chères » (5, puis « Voir le top 10 ») ; « Mes extensions » (`drawStatsSets`), une seule liste avec logo, progression « possédées / disponibles », barre (dorée si complète) et valeur, les plus précieuses d'abord (6, puis « Voir les N extensions ») ; enfin l'astuce du prix d'achat et la note sur les cotes.

- **Valeur d'un exemplaire** : la valeur estimée saisie à la main si elle existe, sinon la cote Cardmarket du jour (tendance ; cote « holo » de Cardmarket pour une Reverse). Les prix saisis sont unitaires, multipliés par la quantité.
- **Valeur des classeurs** : sous chaque classeur dans la liste et dans son menu ⋮ (`binderValue`).
- **Tri par prix** : « Prix Cardmarket » dans le menu Trier (plus chères d'abord, cartes sans cote à la fin) ; `GET /api/prices/all` renvoie d'un coup la tendance de toutes les cartes cotées, chargée une seule fois.
- **Cotes** : uniquement le fichier officiel quotidien de Cardmarket (`price_guide_6.json`), téléchargé par le serveur (`server/http/prices.cjs`), gardé en mémoire et vérifié chaque heure (Cardmarket le publie une fois par jour, vers 2 h 45) (les cotes précédentes restent servies en cas de panne). Chaque carte porte son numéro de produit Cardmarket (`cm` dans `catalog.json`, voir `catalogue/LISEZ-MOI.md`). `GET /api/prices?ids=…` (compte requis, 100 cartes au plus) sert la valeur de la collection, les vignettes (demandes regroupées pour les cartes visibles) et la fiche. Les prix « holo » de Cardmarket sont ceux des Reverse. TCGdex ne sert plus pour aucun prix.
- Test : `scripts/test-prices.cjs`.

## Mon compte

`Account.profile()` (`core/account.js`) : la carte de dresseur regroupe le profil et les chiffres de la collection.

Le salon est le seul décor de Mon compte. La bannière personnalisée s’affiche sur le profil consulté par d’autres personnes. Sur téléphone, la carte des comptes de test place l’avatar à côté du nom et aligne les boutons sur une ligne (`css/profil.css`). La rubrique Publications conserve son contenu et son état ouvert lorsque Mon compte se met à jour.

- **En-tête** : avatar (illustration d'une carte de sa collection, sinon l'initiale ; un appui ouvre « Modifier mon profil »), nom affiché, `@pseudo` ou « Choisir mon pseudo », pastille de confidentialité (« 🔒 Collection privée » ou « 👥 Visible par tes amis », un appui ouvre le réglage) et **engrenage ⚙** en haut à droite (point jaune si l'adresse e-mail est à confirmer).
- La carte affiche le nombre d’exemplaires et la valeur estimée.
- Sous la carte, « Mes badges » affiche les niveaux obtenus sur le total et ouvre la page détaillée.

L'engrenage ouvre la fenêtre **Réglages** (`Account.openSettings`) : Modifier mon profil, Notifications sur ce téléphone (`core/push.js` : activer, essai, désactiver ; explication sur iPhone sans installation ou si bloquées), Qui peut voir ma collection ? (`openPrivacySettings` : Personne par défaut ou Mes amis ; « Montrer la valeur de ma collection »), adresse e-mail (« jamais visible des autres ») et confirmation, Paramètres et export, installation, Se déconnecter, Réinitialiser / Supprimer.

L’avatar, « Modifier » sur la carte de profil et « Modifier mon profil » dans les Réglages ouvrent le même formulaire (`openProfileEditor`, `core/profile.js`). Les comptes de test disposent des onglets « Identité », « Vitrine » et « Visibilité ». Seul leur contenu défile. Les champs gardent les changements en cours et les boutons restent accessibles en bas de la fenêtre. Un seul enregistrement via `POST /api/players/settings` applique les changements en une transaction. Les comptes ordinaires et les réglages de la collection utilisent `POST /api/profile`.

Le profil vient de `GET /api/profile` (chargé à la première ouverture de la page, gardé hors ligne par le service worker) et s'enregistre avec `POST /api/profile` (voir AUTHENTIFICATION.md). Sans réponse du serveur, les rubriques Profil et Confidentialité s'affichent « Momentanément indisponible » et le reste de la page fonctionne.

## Amis

Partie « amis » de la page Compte (`drawFriends`, `core/friends.js`, dans `#friends-host`), dans cet ordre : demandes reçues, mes amis, ajouter un ami, demandes envoyées, joueurs bloqués. L'ancienne page « Amis » renvoie vers Compte.

- **Pastille** rose sur l'icône Compte (menu du bas et ordinateur) avec le nombre de demandes reçues (`Friends.showBadge`), vérifiée au démarrage, au retour sur l'appli et toutes les 2 minutes (`Friends.watch`).
- **Ajouter un ami** : le champ « @Pseudo de votre ami » accepte le pseudo avec ou sans « @ ». Le bouton « Ajouter » envoie la demande. L’icône de partage à côté du titre « Mes amis » partage « Ajoute-moi en ami sur DexVault : @pseudo » et un lien `/?ami=pseudo` (partage du téléphone, sinon copie). Ouvrir ce lien amène sur Compte avec le pseudo déjà rempli (`Friends.readInvite`) ; sans être connecté, le pseudo suit la personne jusqu'à la connexion ou l'inscription (`/connexion?ami=…`, bandeau « Connecte-toi ou crée ton compte pour ajouter @… en ami »), et reste en attente le temps qu'elle choisisse son propre pseudo. Sans pseudo à soi, la page propose d'abord d'en choisir un.
- **Demandes reçues** (Accepter, ou ⋯ : Refuser / Bloquer), **Mes amis** (⋯ : date de l'amitié, Retirer / Bloquer, avec confirmation), **Demandes envoyées** (Annuler), **Joueurs bloqués** repliés (Débloquer).
- Pour chaque ami : bouton « Collection » s'il a ouvert sa collection, sinon « Privée ».

Page « Ami » (`friendCollectionView`, `core/friend-collection.js`, retour vers Compte), en lecture seule : en-tête (avatar, nom, pseudo), cartes, extensions, valeur (seulement s'il l'a choisi, sinon « 🔒 valeur privée » ; même calcul que la mienne, `valueTotals`, versions Reverse comprises ; ses valeurs saisies à la main restent privées), puis trois onglets (lecture seule, sans échanges) :

- **Extensions** : progression de chacune ; un appui déplie ses cartes (« ✓ Possédée » sur celles que tu possèdes).
- **Classeurs** : même présentation que les miens (icône, décor, cartes / places, pages) ; un appui ouvre le classeur **page par page** (grille de 9 ou 12 cases, cases vides en pointillés, places réservées en grisé « Réservée », ✓ sur les cartes possédées), flèches ‹ › ou glisser le doigt pour tourner la page.
- **Souhaits** : ses listes, avec « ✓ Possédée » sur les cartes que tu possèdes.

Collection privée (réponse 403) : la page montre quand même l'ami (avatar, nom, pseudo), un cadenas, les trois étapes pour ouvrir sa collection et un bouton « Lui demander d'ouvrir sa collection » (message prêt à envoyer, partage du téléphone ou copie) ; la liste des amis est rafraîchie (« Privée »). Plus amis (404) : « Collection indisponible ».

Un appui sur une carte ouvre sa fiche habituelle (où tu peux l'ajouter à tes souhaits).

## Communauté

Fiche de cadrage et suite du chantier : [COMMUNAUTE.md](COMMUNAUTE.md). La brique 1 (fil d'actu, réactions, « Coucou ! ») est en ligne avec la migration 014 et la nouvelle navigation, réservées aux comptes de test.

- **Nouvelle navigation** (validée par le propriétaire, décembre 2026) — **réservée pour l'instant aux comptes de test** de `server/dev-access.cjs` (pseudo SlayTthd, réglage `ACCES_DEVELOPPEMENT`), comme les combats : `newNavigation()` (core/navigation.js) lit `Account.devAccess`, `applyNavigationLayout()` montre les boutons `[data-new-nav]` et cache Souhaits et Compte de la barre (classe `new-nav` sur le corps de page). Les autres joueurs gardent l'ancienne barre, l'ancienne visite guidée et n'envoient aucune nouveauté ; le serveur leur refuse `/api/community` (403). Pour l'ouvrir à tous : `ACCES_DEVELOPPEMENT=*` ou retirer ce verrou. Contenu : barre du bas Accueil · Classeurs · Scanner · Communauté · Marché (`#bottomnav`). Mon compte passe sur l'avatar rond en haut à droite (`#account.header-account`, dessiné par `Account.drawHeaderAvatar`, pastille des demandes d'amis), Souhaits s'ouvre depuis Mon compte (« Mes souhaits », bouton « ← Mon compte » sur téléphone). Bouton rond au-dessus de la barre (`#create`, `core/create-menu.js`) : le menu rouge ➕ « Créer » (scanner, chercher une carte, coucou, actions à venir grisées « Bientôt ») est **retiré pour l'instant** à la demande du propriétaire (4 décembre 2026, `CREATE_MENU_ENABLED = false`, on le remettra plus tard) ; le bouton ne s'affiche donc que sur la page Messages, en crayon bleu « Nouveau message ». Il reste caché sur le Scanner, dans un classeur, pendant une sélection et quand le clavier est ouvert. Sur ordinateur, la colonne garde toutes les rubriques (Communauté et Marché ajoutées), sans avatar ni bouton rond. Le balayage passe d'un onglet de la barre à l'autre ; `navSection` (core/navigation.js) retient la rubrique allumée. Styles dans `css/communaute.css` (hors de `scripts/themes.cjs`). L'Accueil n'a pas changé.
- **Marché** (`marketView`, `core/market.js`) : page d'attente « Bientôt » en attendant la brique 5.

- **Page « Communauté »** (`communityView`, `core/community.js`, styles `css/communaute.css` en variables `--ds-…`) : onglet de la barre du bas (`openCommunity` depuis un lien ou une notification). Le Fil contient **Pour toi**, **Abonnements** et **Amis**. Les onglets Échanges, Vrai ou faux et Quêtes présentent ce qui arrive. Dans Amis, `Community.unseen()` compte les nouveautés depuis la dernière visite (retenue sur l'appareil dans les préférences d'affichage). Rangée des amis avec 👋, rappel si la collection est privée, cartes ajoutées du jour avec 6 vignettes, badges, extensions complétées, coucous reçus, réactions 👏 🔥 😍 et « Voir plus » par pages de 30.
- **Envoi des nouveautés** : après chaque enregistrement réussi (`CollectionSync.change` → `Community.shareNews`, `communityNews` compare l'avant et l'après), sauf collection privée. Le serveur (`server/community.cjs`, `/api/community/news`) ne garde que les cartes présentes dans la collection enregistrée, regroupe les cartes par jour, ignore Sociable et les doublons de badges.
- **Confidentialité** : fil limité à ses amis acceptés à collection ouverte (`myvault.community_feed`, migration 014) ; Trésorier et Pépite seulement si l'ami montre sa valeur ; les noms de ceux qui ont réagi ne sont montrés qu'à l'auteur.
- **Coucou** : un par ami toutes les 12 heures, notification « Coucou ! 👋 » qui ouvre la page (`/?vue=communaute`).

Test : `scripts/test-community.cjs`.

### Messagerie

Conversations privées entre deux joueurs (docs/COMMUNAUTE.md, « Brique Messagerie »), réservées comme la Communauté aux comptes de test : le serveur refuse `/api/messages` aux autres, et refuse d'écrire à un joueur qui n'y a pas accès.

- **Serveur** : `server/messages.cjs` (forme des messages, demandes, blocage, signalement), routes `server/http/messages-routes.cjs`. Migration 015 : `profiles.messages_from` (« Qui peut m'écrire ? »), `conversations` (jamais modifiée), `conversation_members` (ce qui ne regarde qu'un joueur : demande acceptée, lu jusqu'à, historique effacé jusqu'à), `messages`, `message_reports`. PostgreSQL vérifie chaque envoi (`myvault.can_send` : blocage dans un sens ou l'autre, réglage du destinataire, un seul message tant qu'une demande n'est pas acceptée) ; les noms et avatars de l'autre joueur passent par `myvault.my_conversations` et `myvault.message_target`.
- **Écrans** : `dist/js/core/messages.js`, styles `css/messages.css` (variables `--ds-…`). Bouton 💬 `#messages-button` à gauche de l'avatar (téléphone) et « Messages » dans la colonne (ordinateur), pastille = conversations non lues + demandes (vérifiée chaque minute). Page `Messages` (onglets Messages et Demandes de même taille, « Aucune discussion commencée » quand c'est vide ; « Nouveau message » : ami ou @pseudo exact, ouvert sur téléphone par le crayon bleu en bas à droite, seule page où ce bouton rond s'affiche — `CreateMenu.sync`, attribut `data-create-mode="write"` —, et par un bouton dans la page sur ordinateur) et page `Conversation` (bulles, cartes en vignette, 🃏 pour joindre une carte du catalogue, ⋯ signaler / supprimer / bloquer ; nouveaux messages relus toutes les 8 secondes). Sur téléphone, la zone de saisie remplace la barre du bas (classe `chat-view`). « 💬 » dans la liste des amis, « Qui peut m'écrire ? » dans ⚙ Réglages → Confidentialité.
- **Notifications** : « 💬 Nom : message » ou « Nouvelle demande de message », qui ouvrent la conversation (`/?vue=messages&conversation=…`).
- **Signalement** : enregistré avec une copie du message ; e-mail texte au propriétaire si `SIGNALEMENTS_EMAIL` est rempli dans `myvault.env` (`server/emails.cjs`, motif `report`).

Test : `scripts/test-messages.cjs`.

### Modération

Signalements, contenus masqués et comptes suspendus (docs/COMMUNAUTE.md, « Brique Modération »).

- **Serveur** : `server/moderation.cjs`, routes `server/http/moderation-routes.cjs` (`/api/moderation`, réservées aux modérateurs) et `POST /api/community/report` (signaler une nouveauté du fil). `/api/auth/session` rend `moderator`.
- **Base** (migration 016) : `moderators`, `content_reports`, colonnes de suite dans `message_reports`, `hidden_content`, `suspensions`. `myvault.is_moderator()` est vérifiée par la base elle-même ; des politiques restrictives `account_active` refusent toute écriture d'un compte suspendu (messages, conversations, nouveautés, réactions, coucous, demandes d'ami). Le gestionnaire d'erreurs de `server/app.cjs` transforme ce refus en « Ton compte est suspendu… ».
- **Écrans** : `dist/js/core/moderation.js` (Mon compte → 🛡️ Modération, si modérateur), menu ⋯ « Signaler / Bloquer » des nouveautés dans `dist/js/core/community.js`, styles `css/moderation.css`.
- **Nommer un modérateur** (propriétaire de la base, en SQL) : `INSERT INTO myvault.moderators(user_id) SELECT user_id FROM myvault.profiles WHERE handle='pseudo';`

Test : `scripts/test-moderation.cjs`.

### Posts et Suivre

Le [plan de la brique 3](COMMUNAUTE.md#brique-3--posts-et-suivre) documente les choix validés. La migration 018 protège les publications et leurs interactions dans PostgreSQL, réutilise `follows` (017) pour le fil Abonnements et étend `content_reports` et `hidden_content` (016). Les routes de `server/http/posts-routes.cjs` sont montées sous `/api/community/posts` avec le contrôle d’accès réservé aux comptes de test. Le fil d’activité de la migration 014 alimente l’onglet Amis. Les fils de publications, hashtags, profils, photos et liens partagés appliquent les mêmes droits de lecture des publications.

- **Écrans** : `dist/js/core/posts.js` et `dist/css/posts.css` pour les fils, les formulaires et les publications des profils. Le lien `/?vue=communaute&post=…` mène à la publication après connexion si elle est toujours visible.
- **Photos** : le navigateur redessine au format JPEG et limite les dimensions à 1 200 pixels par côté. Le serveur vérifie le format et retire les segments de métadonnées et les commentaires dans `server/post-photos.cjs`. Deux photos de 450 Ko au plus par publication. Elles sont stockées dans PostgreSQL et servies sans cache sous les mêmes droits que le post. Une copie envoyée avec un signalement peut être consultée dans Modération même après le retrait du post. Les copies liées aux nouveaux signalements sont supprimées à la fermeture du compte.
- **Test** : `scripts/test-posts.cjs`, sur la base de test et les routes de l’appli.

### Explorer

Le [plan Explorer](COMMUNAUTE.md#brique-4--explorer) décrit l’onglet de la Communauté réservé aux comptes de test. La recherche de cartes reprend le catalogue chargé par l’appli. Les tendances, les prises, les joueurs et les doubles passent par les routes `/api/community/explore` sans cache et par les fonctions PostgreSQL de la migration 019. Les fonctions appliquent à chaque résultat les droits de la migration 018, dont la visibilité du profil et les blocages, suspensions et masquages.

- **Tendances** : comptage des hashtags et des cartes sur les publications visibles des sept derniers jours. Les prises et ouvertures des dernières 24 heures sont triées par J’aime visibles, puis par date.
- **Suggestions** : goûts partagés d’après le Pokémon préféré, le Graal et les cartes en vitrine. Les champs privés de la collection ne participent pas aux suggestions.
- **Doubles** : réglage individuel désactivé par défaut. La base vérifie, pour la seule carte demandée, la présence de plusieurs exemplaires dans une même version. Le résultat ne transmet que l’identité de joueurs consentants dont le profil est visible. La recherche ne transmet ni quantité ni valeur.
- **Test** : `scripts/test-explorer.cjs`, avec des comptes fictifs.

## Badges

`dist/js/collection/badges.js` (styles `css/badges.css`), **calculés à partir de la collection** (rien n'est enregistré, sauf la vitrine) : ajouter ou retirer des cartes fait suivre les badges. Trois sortes :

1. **Familles à niveaux** (bronze, argent, or, diamant) :

   | Famille             | Mesure                              | Bronze / Argent / Or / Diamant |
   | ------------------- | ----------------------------------- | ------------------------------ |
   | Collectionneur      | exemplaires                         | 50 / 250 / 1 000 / 5 000       |
   | Encyclopédiste      | cartes différentes                  | 25 / 150 / 600 / 2 500         |
   | Explorateur         | extensions commencées               | 3 / 10 / 25 / 60               |
   | Complétiste         | extensions complètes                | 1 / 3 / 10 / 25                |
   | Chasseur de raretés | illustrations, dorées, chromatiques | 1 / 15 / 60 / 200              |
   | Archiviste          | cartes rangées dans un classeur     | 25 / 200 / 1 000 / 4 000       |
   | Trésorier           | valeur estimée (€)                  | 100 / 500 / 2 500 / 10 000     |
   | Sociable            | amis                                | 1 / 5 / 15 / 30                |

2. **Un badge par extension commencée**, avec son logo : 25 %, 50 %, 75 %, 100 % des cartes (arrondi au-dessus).
3. **Badges secrets** (« ??? » tant qu'ils ne sont pas découverts) : Classeur parfait (un classeur sans case vide), Obsessionnel (10 exemplaires d'une carte), Jumelles (une carte en normale et en Reverse), Vintage (une carte d'avant 2003), Pépite (une carte à 100 € ou plus).

- **Médailles dessinées** (`medalFrame`, SVG) : disque bronze ; argent avec ruban ; or avec ruban et lauriers ; diamant en pierre taillée avec étincelles ; secret violet avec étoile ; grise en pointillés si non obtenue. Un reflet passe sur les médailles obtenues.
- **Compte** : encart « 🏅 Mes badges » → page « Mes badges » (sections Niveaux, Extensions, Secrets, progression vers le niveau suivant).
- **Vitrine** : ☆ sur un badge obtenu pour l'épingler (3 au plus), affichée sous le pseudo sur Compte et dans la collection vue par les amis. Enregistrée dans le profil (`showcase`, migration 011) ; un badge qui n'est plus obtenu disparaît de la vitrine.
- **Ami** : vitrine sous son pseudo et onglet « Badges » (seulement s'il a ouvert sa collection ; Trésorier et Pépite seulement s'il montre sa valeur ; jamais Sociable).
- **Accueil** : rappel « Plus que N … ! » quand un niveau est tout proche (déjà commencé, 90 % du chemin ou 2 au plus) ; un appui ouvre « Mes badges ».
- **Déblocage** (`CollectionSync.change` → `Badges.celebrateNew`), après la bulle d'ajout de carte : bulle dorée pour bronze et argent ; **plein écran** (rayons, confettis, médaille qui arrive en tournant, « Voir mes badges ») pour l'or, le diamant et les secrets.

Test : `scripts/test-badges.cjs`.

## Recherche de cartes

`dist/js/catalog/fuzzy-search.js` (`cardSearch`), utilisée par `drawCards` (catalogue, extension, mes cartes, illustrateur, et donc ajout depuis un classeur, les souhaits ou le scanner) :

1. **Recherche normale** : chaque mot tapé doit se trouver dans la carte (nom, numéro, identifiant, extension), dans n'importe quel ordre ; accents, majuscules, tirets et apostrophes ignorés (« ex dracaufeu » trouve « Dracaufeu-ex »).
2. **Recherche approchante**, seulement si la recherche normale ne trouve rien : un mot de 4 à 6 lettres peut avoir une faute, deux à partir de 7 lettres (lettre en trop, en moins, remplacée ou deux lettres inversées), comparé aux mots des noms de cartes et d'extensions (vocabulaire calculé une fois). Les numéros et les mots de moins de 4 lettres restent exacts. Un bandeau l'indique : « Aucune carte ne contient exactement « dracofeu ». Résultats pour **Dracaufeu** et les noms proches. »

Test : `scripts/test-search.cjs` (vrai catalogue, environ 20 ms).

## Notifications

`toast(message, kind)` (`core/dom.js`) affiche une petite fenêtre en verre en haut de l'écran qui glisse puis s'efface (style dans `verre.css`) : ✓ sur rond vert pour une action réussie (2,6 s), ! orangé pour un refus ou un problème (4 s). Sans `kind`, le type est deviné d'après le début du message (« Impossible… », « Cette carte est déjà… »). Les échecs de sauvegarde de `CollectionSync` sont toujours des avertissements.

## Présentation des cartes

Les listes de cartes (catalogue, extension, « Mes cartes », illustrateur) proposent deux présentations :

- **Galerie** (`art-tiles`) : grandes cartes, 2 colonnes sur téléphone. Sur l'image : ♡ en haut à gauche (ajoute aux souhaits ; une fois rouge ♥, un nouvel appui retire la carte de toutes les listes de souhaits, `removeWishFromTile`), − (si la carte est possédée, retire un exemplaire, de préférence pas rangé) et ＋ en haut à droite, le numéro avec un point vert si possédée et « ×N » en bas à gauche, une Poké Ball en bas à droite si un exemplaire est rangé dans un classeur. Dessous : le nom centré puis le drapeau 🇫🇷 et la cote Cardmarket.
- **Mosaïque** (`compact-tiles`) : 4 colonnes sur téléphone, chaque carte dans une petite tuile de verre : l'image seule, rien posé dessus (possédée en couleur, manquante grisée), et la cote Cardmarket dessous. Pas de boutons ♡ − ＋, ni numéro, ni « ×N », ni Poké Ball (ils restent dans la Galerie et la fiche). Les règles sont préfixées par `:is(#cardgrid, .cardgrid).compact-tiles`, sinon celles de la Galerie (même préfixe avec un `#`) passent devant. Toucher une carte ouvre sa fiche ; en ajout multiple, la toucher la sélectionne.

Dans les deux cas, les cartes non possédées sont en grisé. Le choix est retenu sur l'appareil par `core/preferences.js`, le seul script autorisé à utiliser `localStorage`, et seulement pour l'affichage. Les listes de souhaits gardent leur grille de scans (`scanTile`).

### Cadrage des images de cartes

Une seule règle pour tout le site, dans `css/cartes.css` (chargé en dernier) : toute image de carte (`…/low.webp`, `…/high.webp` de TCGdex ou scan Pokécardex) prend le format d'une vraie carte (`--carte-format: 63 / 88`), remplit son cadre (`object-fit: cover`) et a les coins d'une vraie carte (`--carte-arrondi`). Les images TCGdex (245 × 337, coins transparents) et les scans (444 × 620, coins blancs) n'ont pas tout à fait le même format : sans cette règle, on voyait des bandes sombres en haut et en bas et des coins mal ajustés. Le cadre `.cardart` n'a plus de fond quand l'image est là. Dans les rangées qui défilent sur le côté, l'ombre des cartes est courte pour ne pas faire de rectangle sombre. Les classeurs utilisent aussi ce format (plus de `--scan-ratio` calculé en JS). Exceptions : avatars ronds, photo du premier lancement et décor flou de la loupe. Un nouvel écran n'a rien à faire : il suffit d'afficher la carte avec `art()` ou une balise `img`.

## Illustrateurs

La tuile « Illustrateurs » de l'accueil ouvre `catalog/illustrators.js`. En haut, la même barre que les listes de cartes : bouton retour rond, recherche et bouton « Filtres », qui ouvre le même volet (Trier par : les plus complétés par défaut, le plus de cartes à moi, le plus de cartes, A à Z ; Afficher : Tous, Commencés, Complétés, À découvrir, avec leur nombre). Filtre et tri sont gardés le temps de la visite et s'affichent en pastilles sous la barre. Chaque illustrateur est une tuile en verre : trois de ses cartes en éventail, un anneau avec son taux de complétion (jamais 100 % tant qu'il manque une carte, « <1 % » sous 1 %), son nom, « x / y cartes » et une barre ; tout passe en doré quand il est complet. Toucher un nom ouvre la page « Illustrateur » : un bloc de progression (anneau, cartes possédées, nombre d'extensions, `illustratorOverview`) puis la vue catalogue habituelle (filtres, présentations, ajout multiple), limitée à ses cartes et triée par extension. Dans la fiche d'une carte, le nom de l'illustrateur (fourni par TCGdex) renvoie vers cette page.

Les données viennent de `dist/data/illustrators.json`, chargé seulement à l'ouverture et envoyé compressé par le serveur comme `catalog.json`. Ce fichier est fabriqué par `catalogue/import-illustrators.py`. Test : `scripts/test-illustrators.cjs`.

## Supprimer un classeur ou une page

Le menu ⋮ d'un classeur propose « Supprimer le classeur » dans une zone séparée, après une confirmation où « Annuler » est l'action principale (`binders/view.js`). `BinderModel.removeBinder` vide seulement le champ `binder` des cartes du classeur : elles restent dans la collection et retournent dans « Cartes à ranger », sans suppression, fusion ni duplication. Les pages et réservations disparaissent ; les souhaits ne changent pas.

« Supprimer la page N » (page affichée, proposée dès que le classeur a au moins deux pages) suit la même règle avec `BinderModel.removePage` : les cartes de la page retournent dans « Cartes à ranger », ses réservations sont retirées et les pages suivantes avancent d'une page, dans le même ordre. Un classeur garde toujours au moins une page. Test : `scripts/test-binder-removal.cjs`.

Déplacer une carte se fait depuis la carte (« Déplacer / échanger ») ou par glisser-déposer ; le déplacement se termine dès que la carte est posée ou que la sélection est annulée. L'ancien mode « Intervertir les cartes / Terminer le déplacement » du menu a été retiré.

## Listes de souhaits

La page Souhaits (`renderWishLists`, `collection/lists-view.js`) présente chaque liste en carte : trois de ses cartes en éventail, nombre de cartes, cartes déjà trouvées (possédées), valeur Cardmarket totale et progression. Écran vide explicatif avec « Créer ma première liste ».

Une liste (`openList`, `wishes/wishes.js`) propose « Ajouter plusieurs cartes », « Renommer la liste » et, dans une zone séparée, « Supprimer la liste » après confirmation. `WishModel` (renommer, supprimer une liste, retirer une carte) ne touche jamais aux cartes possédées ni aux classeurs. Une carte ouverte depuis une liste affiche dans sa fiche l'encadré « Dans « nom de la liste » » avec « Retirer de cette liste » (`wishPlace`). Test : `scripts/test-wishes.cjs`.

## Stockage

`core/collection-sync.js` charge et enregistre la collection du compte via `/api/collection`. Chaque écriture compare la révision attendue à celle de PostgreSQL pour empêcher un appareil d'écraser une mise à jour plus récente.

La collection n'est jamais enregistrée dans le navigateur (`localStorage`) : l'ancien import des sauvegardes locales a été retiré une fois tous les comptes passés en ligne. `npm test` vérifie qu'aucun script n'y accède.

## Modèle actuel

- Le catalogue décrit une référence de carte avec un identifiant stable.
- Une entrée de collection possède son propre identifiant, une référence de carte, une variante, une quantité et éventuellement un classeur.
- Un emplacement référence un exemplaire enregistré ou réserve une carte manquante.
- Un souhait référence une carte sans augmenter la quantité possédée.

Le fonctionnement cible est défini dans [REGLES-COLLECTION.md](REGLES-COLLECTION.md). Le schéma PostgreSQL correspondant est disponible dans `database/`, avec son [guide et ses limites](../database/README.md). Il distingue chaque exemplaire physique, ses emplacements, les réservations et les souhaits. Des contraintes et une sécurité par ligne protègent les relations entre comptes.

Le schéma et le catalogue sont installés sur alwaysdata dans `myvault_v2`. La migration 2 ajoute les sessions, jetons et limites de comptes. La migration 3 stocke une collection par compte avec une révision et une protection par ligne. Cette sauvegarde conserve le format de l'interface actuelle. Les tests PGlite s'exécutent dans une base éphémère. Voir [AUTHENTIFICATION.md](AUTHENTIFICATION.md).

## Catalogue et fichiers

Les chemins `data/` et `assets/` restent relatifs au document HTML. `dist/data/` contient les données lues par l'application : `catalog.json` (catalogue), `illustrators.json` (page Illustrateurs) et `card-hashes.json` (empreintes du scanner) ; les sources qui servent à le fabriquer sont dans `catalogue/`. `catalog/set-logos.js` associe chaque extension à un code Pokécardex dont le logo est `assets/set-logos/<CODE>.png`. `cards/details-data.js` centralise le chargement et le cache des données utilisées par les fiches et les classeurs. Les pages chargent leurs feuilles de style directement, dans l'ordre de leurs balises `<link>` (`server/collection.html`, `dist/index.html`) ; `dist/css/style.css` n'est plus chargé par aucune page, mais il est gardé car la publication (`deploy-alwaysdata.yml`) le relit pour vérifier la mise en ligne. `connexion.css` complète ces styles sur les écrans de connexion et d'inscription.

## Discipline de modification

1. Définir un seul objectif et le comportement attendu.
2. Modifier le domaine concerné, sans ajouter de fonctions hors périmètre.
3. Lancer `npm test` et les vérifications visuelles adaptées.
4. Mettre à jour la feuille de route et documenter les limites.
5. Publier une version identifiable, avec possibilité de retour via Git.

## Accueil et chargements

`catalog/home.js` affiche en haut de l'accueil la collection en bref (`drawHomeHero`) : valeur estimée (cotes Cardmarket), nombre de cartes et d'extensions commencées, dernières cartes ajoutées (ouvrent la fiche) et extension la plus avancée. Sans carte, un message de bienvenue renvoie vers les séries. Pendant les chargements, `skeleton()` (`catalog/view.js`) affiche des blocs gris animés à la place du texte « Chargement… ». Boutons `.primary` / `.secondary` et barres de progression ont un style commun (`palette.css`, `base.css`).

À l'ouverture de l'appli, une introduction animée (`#intro` dans `server/collection.html`, `css/intro.css`, `js/core/intro.js`) écrit le nom « DexVault ». Elle dure au moins 2,8 secondes, reste tant que le catalogue charge (petite barre), puis s'efface ; un appui la passe, elle ne dépasse jamais 7 secondes et devient quasi immédiate si l'appareil limite les animations.

## Visite guidée

Après l'inscription, la page de connexion renvoie vers `/?bienvenue=1` (`core/auth-page.js`). L'appli retire ce paramètre de l'adresse (`Tutorial.readWelcome`) puis, une fois l'introduction animée terminée, lance la visite (`js/core/tutorial.js`, styles `css/tutoriel.css`) à la place de la demande de pseudo. Sept bulles : bienvenue, Accueil, Classeurs, Scanner (écran affiché sans allumer la caméra), Communauté, Mon compte (avatar en haut à droite sur téléphone, bulle placée dessous ; le texte cite les souhaits), puis « À toi de jouer » (« Ajouter mes cartes » ouvre le catalogue si la collection est vide). Le bouton de la rubrique est éclairé dans la barre du bas (téléphone) ou la colonne (ordinateur), le reste est assombri et l'écran correspondant s'ouvre derrière. « Passer », Échap et les flèches du clavier fonctionnent. Arrivé par un lien d'invitation, on retrouve la rubrique Amis à la fin. Rien n'est enregistré : la visite se revoit depuis ⚙ Réglages → Aide → « Revoir la visite guidée ».

## Raretés

`catalog/rarities.js` (généré) donne la rareté de chaque carte avec les noms de la source. `catalog/filters.js` les traduit avec une seule table, `rarityTable` : nom français affiché (`rarityLabel`), symbole (`raritySymbol`, selon que l'extension est récente ou ancienne), couleur du badge (`rarityTone`) et effet holo de la fiche (`rarityHolo` : aucun, `rainbow`, `shiny`, `art` ou `gold`). Les doublons de la source sont fusionnés par `canonicalRarity` (« Rare Holo » → « Holo Rare »). La fiche affiche la rareté en toutes lettres avec son symbole. Une nouvelle rareté dans le catalogue doit être ajoutée à `rarityTable` et à `rarityLevels` (ordre) : `scripts/test-rarities.cjs` le vérifie. Le panneau de filtres et de tri (`cardFilterPanel`) est le même partout : catalogue, extension, mes cartes, illustrateur, doubles, souhaits, et aussi le catalogue ouvert depuis un classeur ou son inventaire (dans ce cas, les choix ne sont pas retenus sur l'appareil : `filterPreferenceKey` renvoie `null`).

La cote affichée est celle du fichier officiel de Cardmarket, toutes langues confondues : Cardmarket ne publie pas de cote par langue, et son API (filtre `idLanguage`) est réservée aux vendeurs professionnels et interdite pour relever les prix chaque jour avec un compte personnel ; Cardmarket a refusé un accès spécial (novembre 2026). Le bouton Cardmarket de la fiche ouvre la carte sans filtre de langue.

## Historique de la valeur

Un point par compte et par jour (jour de Paris) dans `myvault.value_history` (migration `006_value_history.sql`, sécurité par ligne forcée, supprimé avec le compte) : valeur, exemplaires, exemplaires évalués ou non, date du fichier de cotes.

- **Calcul** : `dist/js/collection/valuation-core.js`, partagé par l'appli (`value.js`) et le serveur, donc la même valeur partout (valeur saisie prioritaire, prix Reverse, tendance puis moyennes 30 et 7 jours ; sans cote, l'exemplaire n'est pas compté).
- **Enregistrement** (`server/value-history.cjs`) : chaque heure, le serveur enregistre le point du jour de chaque compte dès qu'un nouveau jour commence ou qu'un nouveau fichier Cardmarket arrive (`recordAll`) ; à chaque enregistrement de collection, le point du jour est mis à jour (`record`) ; à la première consultation du jour, il est créé s'il manque. **Sans cotes en mémoire, rien n'est enregistré** (pas de fausse chute à zéro).
- **Affichage** (`dist/js/collection/value-history.js`, `GET /api/collection/history`) : dans Statistiques, courbe SVG avec périodes (7 j, 1 mois, 3 mois, 1 an, tout), variation en € et %, curseur au doigt ou aux flèches du clavier, détail jour par jour ; sur l'accueil, petite courbe des 30 derniers jours. L'historique commence le jour de la mise en ligne : Cardmarket ne fournit pas les anciennes cotes carte par carte.
- Tests : `scripts/test-value-history.cjs`.

## Mes doubles

`dist/js/collection/doubles.js` (page « Doubles », styles du bloc « Mes doubles » de `css/verre.css`). Un double est la **même carte dans la même version** (une Reverse et une normale ne sont pas des doubles ; « non précisée » sans tenir compte des majuscules). Les exemplaires en trop sont ceux qui partiraient en premier : d'abord les non rangés, puis ceux des classeurs (`removalOrder`), donc l'exemplaire rangé est gardé en priorité. Valeur des exemplaires en trop avec le calcul commun (`valuation-core.js`).

- Résumé en verre : trois chiffres (cartes en trop, cartes différentes, valeur) et « Copier ma liste ». Puis la recherche et le volet Filtres communs. Une tuile en verre par carte : visuel avec le nombre d'exemplaires (×N), nom, extension · numéro, rareté, pastilles « N en trop » et « N en classeur », valeur à droite, puis une ligne d'actions : Cardmarket / Vinted / eBay dans une seule pilule (`marketUrls`, partagé avec la fiche) et « Vendue / échangée ». Deux colonnes sur ordinateur.
- « Vendue / échangée » retire un exemplaire (`removeOneCopy`, partagé avec la fiche) après un second appui ; si tous les exemplaires restants sont rangés, une fenêtre nomme le classeur et la page avant de retirer.
- « Copier ma liste » : texte prêt à coller (nom, extension, numéro, rareté, version, nombre en trop) ; fenêtre de copie manuelle si le presse-papiers est refusé.
- Raccourcis : tuile « Mes doubles » de l'accueil et lien de Statistiques, seulement s'il y a des doubles. Le filtre « En double ou plus » des listes de cartes reste disponible.
- Test : `scripts/test-doubles.cjs`.

## Scanner

Page « Scan » : la caméra s'ouvre en plein écran (`dist/js/scanner/scanner.js`, styles `css/scanner.css`), avec un cadre en forme de carte. La reconnaissance tourne **sur l'appareil**, sans photo et sans rien envoyer sur internet :

0. **Repérage de la carte** (`detectCard`, `searchArea`, `cardFramings`) : à force égale, le contour le plus grand (bord extérieur, pas le cadre de l'illustration) ; autour de la carte repérée, cadrages un peu plus grands (+8 %, +16 %), un peu plus petits (−8 %, −15 % : carte dans un toploader ou une pochette, dont le plastique donne le contour) et légèrement penchés (±2,5°) ; sans contour net, 15 cadrages autour du cadre (`framingBoxes`). Puis **affinage** (`refineFramings`) : six petits cadrages (±2,5 %) autour du meilleur, pour que l'image seule suffise plus souvent. **Faible lumière** : le niveau de détail est rapporté à la luminosité de l'image (une carte sombre reste détaillée, une surface sombre non) ; « mode nuit » (`createFrameAverager`) : moyenne des 4 dernières images tant que la carte ne bouge pas ; exposition automatique continue si l'appareil le permet ; dans la pénombre, le scanner propose la lampe (bouton ⚡ qui pulse). Mesures : 117 cartes sur 120 en faible lumière (47 avant), 0 erreur sur 120 surfaces sombres. — Détail : : dans une zone 1,5 fois plus large que le cadre, l'appli cherche les bords verticaux et horizontaux les plus marqués dont l'écartement a la forme d'une carte, et la découpe exactement ; un contour lumineux suit la carte à l'écran. Il n'est donc pas nécessaire de viser juste. Le cadre lui-même reste essayé en secours (`bestFraming` garde le cadrage le plus ressemblant). Mesure sur 156 cartes mal cadrées (décalées jusqu'à 18 %, 20 % plus petites ou plus grandes, penchées) : 144 reconnues, aucune erreur, contre 6 avec le cadre seul.
1. **Empreinte de l'image** (`dist/js/scanner/card-hash.js`) : la zone du cadre est réduite à 32 × 44 niveaux de gris, puis comparée case par case à ses voisines (512 bits). `dist/data/card-hashes.json` contient l'empreinte des 20 244 cartes du catalogue : image TCGdex, ou à défaut scan Pokécardex pour 2 980 cartes (liste `fromScan` ; écart médian de 30 bits entre les deux empreintes d'une même carte, mesuré sur 377 cartes). 1,9 Mo, chargé à l'ouverture du scanner. Fabriqué par `node catalogue/build-card-hashes.cjs` (Playwright, même calcul que le téléphone ; à relancer après une mise à jour du catalogue, les empreintes existantes sont gardées).
2. **Lecture du numéro** (« 165/086 ») et du code d'extension (« WHT », champ `abbr` des extensions dans `catalog.json`) avec Tesseract.js (`dist/vendor/tesseract/`, voir `LISEZ-MOI.txt`), préparé en arrière-plan 1,5 s après l'ouverture du scanner (7 Mo, gardés ensuite par le navigateur) et utilisé si l'image hésite plus de 0,7 s. Sert aussi pour les cartes sans empreinte (anciennes).
3. **Décision** (`dist/js/scanner/matcher.js`, `identifyCard`) : d'abord, une image sans détail (surface unie, très floue : niveau de détail < 6 sur 255, contre ≥ 11 pour une vraie carte) n'est jamais identifiée. Mesuré sur 300 images pièges (surfaces unies, pages de classeur floues) : aucune fausse carte. Puis : « sûr » si l'empreinte est à moins de 150 bits sur 512 et nettement devant la 2e carte (22 bits) ; affiché dès la première image si elle est à 110 bits ou moins et à 30 bits d'avance (`instant`), ou si le numéro lu désigne la carte ; « laquelle ? » pour les réimpressions à même illustration ; sinon rien. Sinon, un résultat sûr doit se répéter sur deux observations consécutives (trois pour un choix). Les empreintes anormales du catalogue (image vide ou abîmée : moins de 160 ou plus de 352 bits à 1 ; 3 cartes, dont « Festival des Champions » XY176 qui ressemblait au fond noir des pages de classeur) sont ignorées par l'image et restent trouvables par leur numéro. Mesure de novembre 2026 sur 2 photos de pages de classeur (18 cartes en toploader) et 800 cadrages pièges à cheval entre les cartes : 5 cartes sûres au lieu de 3, aucune fausse, aucun piège reconnu (4 avant, tous dus à XY176). Avec une caméra simulée : Stalgamin reconnu en 0,15 s au lieu de 2,3 s. Si le numéro et une image convaincante se contredisent, le scanner demande une confirmation. Un code d'extension incompatible interdit de confirmer par le numéro seul. Mesure sur 160 photos simulées (décalage, inclinaison, lumière, flou, reflet, compression) : bonne carte 1re sur 17 270 dans 154 cas, aucune réponse « sûre » fausse.

La fiche s'affiche par-dessus la caméra : image (penche au doigt avec son holo, un appui l'ouvre en grand), code et nom de l'extension, numéro, rareté, cote Cardmarket avec sa tendance sur 7 jours (cote Reverse si cette version est choisie), « déjà N dans ta collection », version non précisée par défaut et choix des variantes documentées (Normale, Reverse, Holographique, éditions spéciales selon les données disponibles), quantité, « Ajouter », « Souhait », « Carte suivante », « Ce n'est pas la bonne carte ? ». Glisser la fiche vers le bas passe à la carte suivante. La caméra reprend ensuite (mode rafale, compteur) ; une carte ajoutée ou fermée n'est reproposée qu'après être sortie du cadre (ou au bout de 15 s). Retour : le premier ferme la fiche, le second ferme le scanner et ramène à la page précédente ; la caméra ne s'ouvre qu'en arrivant sur Scanner (`Scanner.wanted`), jamais lors d'un rafraîchissement. Lampe si l'appareil le permet ; « Rechercher à la main » à tout moment. Tests : `scripts/test-scanner.cjs`.

## Animation d'ajout

`dist/js/collection/celebrate.js` (styles `css/celebrate.css`). Après chaque ajout réussi, quel que soit l'endroit (fenêtre d'ajout de la fiche via `addOwned`, sélection de plusieurs cartes vers l'inventaire, classeur — une carte ou plusieurs, avec la ligne « Rangée dans « … » » —, scanner, et souhaits en version cœur « ♡ Ajoutée aux souhaits »), une bulle en verre apparaît en haut de l'écran, par-dessus la barre du titre, comme les autres confirmations (en bas dans le scanner) : la carte (ou une petite pile) arrive avec un reflet de sa rareté, « Nouvelle carte ! » ou « +N exemplaires », le nom de l'extension, son compteur qui monte (« 11 → 12 / 173 ») et sa barre qui se remplit, quelques étincelles. Quand l'ajout termine une extension : « Extension complète ! », couleurs dorées et confettis. Vibration courte (Android). La bulle s'efface seule (2,6 s, 4,2 s pour une extension complète) ou d'un appui, ne bloque rien, et remplace le message « Carte ajoutée ». Elle s’affiche un instant après l’ajout, dans le dernier `dialog` encore ouvert (le scanner, la fiche…) : la fenêtre d’ajout qui vient de servir est déjà fermée et n’emporte pas l’animation avec elle. `celebrationSnapshot` mémorise la progression avant l'ajout. Animations réduites si l'appareil le demande.

## Fenêtres (pop-up)

Quand une fenêtre (`dialog`) est ouverte, la page derrière est bloquée (`PageLock` dans `core/dom.js` : `showModal` est enveloppé, la page est figée en `position: fixed` puis remise au même endroit à la fermeture). Le défilement reste donc dans la fenêtre, y compris sur iPhone. Les fenêtres ne défilent jamais de côté (`overflow-x: hidden`) ; la croix reste en haut à droite pendant le défilement ; le focus va sur la fenêtre elle-même pour éviter le cercle bleu autour de la croix.

## Logo et introduction

Le logo (`dist/assets/myvault.svg`, et ses versions PNG 180, 192 et 512 pour l'écran d'accueil du téléphone) représente trois cartes en éventail sur le bleu du thème, avec une étincelle (depuis le 27 novembre 2026 ; l'ancienne Poké Ball, dessin de Nintendo, risquait un refus sur Google Play). `myvault-maskable.svg` et `myvault-maskable-512.png` sont la version « adaptative » pour Android : même dessin réduit à 80 %, pour rester entier dans les icônes rondes. Pour modifier le logo, éditer `myvault.svg`, recopier le dessin dans `myvault-maskable.svg`, puis régénérer les quatre PNG à partir des SVG.

L'introduction (`#intro` dans `server/collection.html`, `css/intro.css`, `core/intro.js`) est typographique, sans logo, et suit le thème clair ou sombre : fond uni avec une lueur douce, lettres de « DexVault » qui montent une à une depuis une ligne masquée (« Vault » en dégradé), reflet holographique (rose, doré, cyan) qui traverse le mot (`::after` avec `data-text`, `font-kerning: none` pour rester aligné), fine ligne qui se dessine puis la devise « Chaque carte a sa place. ». Elle dure au moins 2,8 secondes (0,5 s avec les mouvements réduits), reste affichée tant que le catalogue charge, et un appui la passe.

## Ouverture rapide et hors ligne

- **Compression** (`server/http/compression.cjs`) : les fichiers texte de `dist/` (code, styles, pages, SVG, manifeste…) de plus de 1 Ko sont envoyés compressés, en Brotli si le navigateur l'accepte (en HTTPS), sinon en gzip. Chaque fichier est compressé une fois puis gardé en mémoire tant qu'il ne change pas. Les images, sons et demandes partielles (`Range`) passent comme avant. Le catalogue (`server/http/catalogue.cjs`) part en gzip tout de suite, puis en Brotli dès que sa compression (plus longue, environ 8 s par démarrage) est prête en arrière-plan. Calcul sur les fichiers actuels : code, styles et catalogue de l'appli passent de 1 167 Ko à 408 Ko. Aucune dépendance ajoutée (outils de Node.js). Test : `scripts/test-compression.cjs`.
- **Mise en mémoire** (`server/app.cjs`) : un fichier demandé avec son numéro de version (`?v=12`) est servi avec `Cache-Control: public, max-age=31536000, immutable` ; les autres avec `no-cache` (revérifiés, réponse « inchangé » légère). D'où l'importance d'augmenter le `?v=` à chaque modification.
- **Images des cartes** (`art`, `catalog/images.js`) : dans les grilles, classeurs et listes, toujours la petite image de TCGdex (245 px, ≈ 20 Ko), pour toutes les cartes (un essai avec une image choisie selon l'écran prenait la moyenne de 60 Ko sur iPhone : trois fois plus lourd, abandonné) ; le scan haute définition (Pokécardex) reste pour les vues en grand (fiche, zoom, scanner) et sert de secours si l'image TCGdex manque ; sans scan, c'est la grande image TCGdex qui prend le relais (la petite manque pour quelques cartes, par exemple Ptéra base3-1). Connexion préparée à l'avance vers les deux sites d'images (`preconnect`).
- **Service worker** (`dist/sw.js`, enregistré par `dist/js/core/offline.js`) : fichiers versionnés servis depuis la mémoire (les anciennes versions d'un fichier sont supprimées) ; page de l'appli, catalogue, empreintes et autres fichiers : réseau d'abord, copie gardée ; session, collection, historique et cotes (`GET /api/…`) : réseau d'abord, sinon dernière copie marquée `X-MyVault-Offline` ; images de cartes déjà vues gardées (800 au plus, rangement en arrière-plan) ; un site d'images qui refuse la lecture CORS est retenu pour ne plus télécharger ses images deux fois. Les modifications passent toujours par le réseau. Changer la stratégie : augmenter `VERSION` dans `sw.js`.
- **Sans réseau** : l'appli s'ouvre avec la dernière copie de la collection et affiche « Hors ligne · consultation seulement » ; `CollectionSync.change` refuse les modifications avec un message (`Offline.canWrite`). Pas encore de modifications hors ligne synchronisées plus tard (risque de conflit entre appareils).
- **Confidentialité** : la copie du compte (`myvault-account`) est effacée à la déconnexion, à la suppression du compte, à une session expirée et à l'arrivée sur la page de connexion.

## Suggestions (Souhaits)

`dist/js/wishes/suggestions.js` (styles à la fin de `css/doubles.css`), affichées sous les listes de la page Souhaits, calculées sur l'appareil à partir de la collection :

- « Pour compléter … » : les 2 extensions commencées les plus avancées, cartes manquantes de la moins chère à la plus chère ;
- « Les plus belles qu'il te manque » : illustrations rares et spéciales, dorées et chromatiques des extensions commencées, de la plus chère à la moins chère ;
- « Autour de tes souhaits » : autres cartes des mêmes Pokémon que les souhaits (sans « -ex », « V »…).

Jamais une carte déjà possédée ou déjà souhaitée ; 18 cartes au plus par rangée ; une carte sans cote passe en dernier. Un appui sur la carte ouvre sa fiche ; le cœur ♡ l'ajoute aux souhaits (animation cœur) et la retire des suggestions.

## Sauvegarde des modifications

Une modification de la collection est conservée dans IndexedDB, par compte, avant son envoi au serveur. Une seule requête peut attendre à la fois, y compris entre onglets. La requête exacte est renvoyée sans recréer les identifiants des cartes ; la révision serveur protège les autres appareils. Les tentatives reprennent au retour du réseau et lors des actualisations périodiques, avec un délai progressif. Les modifications confirmées sont retirées du stockage local.

Les sauvegardes normales restent silencieuses. Un échec persistant propose de réessayer, et un conflit nécessite une décision explicite : aucune version obsolète n'écrase les données en ligne. Avant une déconnexion ou une suppression du compte, l'utilisateur doit explicitement accepter de ne pas renvoyer une modification encore en attente ; elle est alors retirée de l'appareil. La copie locale n'est pas une confirmation de sauvegarde serveur.

## Nouveau style : décors et verre (décembre 2026)

`dist/css/verre.css`, chargé en dernier, pose le style de la maquette validée : un décor réaliste fixe en plein écran (`body::before`, choisi d'après `body[data-art]` : hall pour l'accueil et le catalogue, salle des classeurs, salle des souhaits, salon pour le compte et l'Espace Commu, jardin par défaut) et des tuiles en verre dépoli teinté bleu nuit (`--ds-glass-…`), texte blanc. Le réglage ⚙ Réglages › Apparence propose **Automatique** (nuit de 20 h à 7 h), **Toujours jour** et **Toujours nuit** ; `Theme` (`core/preferences.js`) pose `<html data-theme="sombre" data-moment="jour|nuit">` et change le décor pour sa version de nuit. Les anciens choix enregistrés « clair » et « sombre » deviennent « jour » et « nuit ». La section ci-dessous décrit les couleurs de base, toujours générées, sur lesquelles le verre s'appuie.

## Deux portes et deux espaces

À l'ouverture, un compte qui a l'Espace Commu (`newNavigation()`, comptes de test pour l'instant) voit l'écran à deux portes (`core/portes.js`, `css/portes.css`) : « Ma collection » et « Espace Commu », en carrousel sur téléphone, côte à côte sur ordinateur. La porte choisie fixe `Espace.current` ; `applyNavigationLayout()` pose `body[data-espace]` et n'affiche que les boutons dont `data-espace` contient cet espace (collection : Accueil, Classeurs, Scanner, Souhaits, Compte ; Espace Commu : Fil, Marché, Messages, Profil). Le logo DexVault en haut des pages ramène aux portes. Un lien de notification (publication, message) ouvre directement l'Espace Commu. Sur téléphone, la barre du haut est une pilule en verre qui reste en haut : logo DexVault (retour aux portes), titre de la page et bouton 💬 ; Mon compte est dans la barre du bas, donc plus d'avatar en haut. Au-dessus de cette pilule, un voile flouté (`.app::before`, `css/navigation.css`) cache ce qui défile sous l'heure et la batterie. La barre du bas en verre fait 68 px et flotte 10 px au-dessus de la zone du geste d'accueil de l'iPhone (`--dock-bottom`), sans garder cette zone vide à l'intérieur.

### Premier lancement

Juste après la création du compte (`?bienvenue=1`) et avant les deux portes, un compte qui a l'Espace Commu passe par le premier lancement (`core/premier-lancement.js`, `css/premier-lancement.css`) : une étape par écran, avec barre de progression. Photo de profil (illustration d'une carte du catalogue), bio (150 caractères), Pokémon préféré, décor du profil (le fond change en direct), dresseurs à suivre (facultatif, bouton « Passer »), puis les règles de DexVault à accepter. Tout est enregistré à la fin (`/api/players/settings`, puis `/api/players/follow`), et l'écran « Bienvenue sur DexVault, @pseudo ! » mène aux portes. Tant qu'il n'est pas fini, il revient à la prochaine ouverture (marque `premierLancement` dans les préférences d’affichage de l’appareil). Les dresseurs proposés viennent de `GET /api/community/explore/dresseurs` (migration 022) : les profils visibles les plus suivis, car un compte neuf n'a pas encore de goûts pour les suggestions d'Explorer.

## Thèmes clair et sombre

Le site est blanc, bleu et rouge par défaut (thème clair), avec un thème sombre bleu nuit, d'après les maquettes du propriétaire (style Pokémon Center). Le choix **Clair / Sombre / Automatique** est dans ⚙ Réglages › Apparence ; il est gardé sur l'appareil (`Theme` dans `core/preferences.js`, chargé dans `<head>` pour éviter un flash) et pose `<html data-theme="clair|sombre">`. « Automatique » suit le réglage du téléphone.

- En thème clair, `scripts/themes.cjs` transforme aussi l'ancien turquoise (teintes 163° à 196°) en bleu DexVault ; les verts qui ont un sens (possédée, hausse) restent verts.
- `dist/css/clair-auto.css` et `dist/css/sombre-auto.css` sont **générés** par `node scripts/themes.cjs` à partir des autres feuilles (clair : fonds éclaircis, textes en bleu nuit ; sombre : fonds turquoise d'origine passés en bleu nuit). Ne pas les modifier à la main ; `npm test` vérifie qu'ils sont à jour. **Après toute modification de couleur dans une feuille de style, relancer le script.** La caméra du scanner, la visionneuse plein écran et les célébrations restent sombres.
- `dist/css/theme.css`, chargée en dernier, contient la mise en page commune aux deux thèmes (police Nunito, en-têtes illustrés, titre avec Poké Ball, barre du bas, « tickets » bleus à encoches, raccourcis de l'accueil, fiche de carte) ; les couleurs propres à chaque thème sont des variables en tête de fichier.
- En tête de `theme.css`, les variables `--ds-…` (couleurs, tailles de texte, espacements, arrondis, ombres) forment le design system commun aux deux thèmes ; les anciens noms (`--bg`, `--ink`, `--card`…) pointent vers elles. Tout nouveau style doit utiliser ces variables plutôt que des valeurs écrites à la main. Les couleurs de texte du thème clair atteignent au moins 4,5:1 de contraste (WCAG AA) sur le blanc, `--panel` et `--icon-bg` (rouge `#d51821`, vert `#157c53`) : vérifier ce seuil avant d'en changer une.
- En-têtes de Classeurs et Souhaits (fin de `theme.css`) : le bouton de création (`#new`) remonte sur la ligne du titre et le nombre de classeurs ou de listes passe en petit sous le titre (grille sur `.sectionhead` / `.wish-head`, tirée vers le haut). En dessous de 375 px de large, « Créer un classeur » ne tient pas à côté du titre et reste sur la ligne du nombre. En sombre, ce bouton prend le dégradé cyan → vert de DexVault. Dans les tickets de classeur, un trait sépare l'icône du texte ; en sombre, la valeur est en vert.
- « Cartes à ranger » sur la page Classeurs (fin de `theme.css`) : titre plus grand avec le nombre d'exemplaires à droite, souligné d'un trait ; noms d'extension plus grands (vert vif en sombre). En sombre, plus de cadre : les cartes sont directement sur le fond. En clair, le cadre reste, pour que les petits textes ne passent pas sur le carrelage coloré.
- Suggestions de la page Souhaits (fin de `theme.css`) : titres plus grands, icône de cartes devant chaque rangée (masque SVG `--icon-cards`), trait entre les rangées, prix en vert. En sombre, plus de cadre ; en clair, le cadre reste.
- `dist/css/zones-tactiles.css`, chargée juste après `theme.css`, agrandit à 44 × 44 px minimum la zone où le doigt peut appuyer sur les petits boutons (zone invisible `::after`), sans changer leur taille visible. Un nouveau petit bouton s'y ajoute en vérifiant d'abord qu'il n'utilise pas déjà `::after`.
- Les illustrations d’en-tête dans `dist/img/entetes/` suivent le thème effectif (`html[data-theme]`). `render()` (`core/navigation.js`) choisit la salle avec `body[data-art]`. Le hall d’accueil, le jardin des fiches, les statistiques, les doubles et les illustrateurs ont chacun une version jour et une version nuit. Les pages avec un en-tête court utilisent un reflet de sol en thème clair et un fondu vers le bleu nuit en thème sombre.
- Les listes Classeurs et Souhaits et la page Mon compte utilisent respectivement `classeurs-salle`, `souhaits-salle` et `compte-salon`. Chaque salle a deux WebP de 1024 × 1536 px avec le même cadrage. Le fichier sans suffixe montre le ciel et les arbres en plein jour. Le fichier `-nuit` éclaire la pièce par ses enseignes et ses spots. Sur mobile, les 600 premiers pixels gardent leurs proportions et le sol complète la hauteur disponible. Amis utilise le décor `compte`, Badges la salle des trophées et Catalogue, Extension et Mes cartes la bibliothèque de cartes.
- **Intérieur d'un classeur** : salon vitré en jour ou en nuit (`classeur-vitrine.webp` et `classeur-vitrine-nuit.webp` sur ordinateur, `classeur-vitrine-portrait-jour.webp` et `classeur-vitrine-portrait.webp` sur mobile), boutons ronds « ‹ Classeurs » et « ··· Options », puis une bannière aux couleurs et à l'effet de la couverture (logo, nom, cartes rangées / places, bouton « 🎨 Couverture » qui ouvre « Modifier le classeur »), puis le classeur dessiné (verre fumé teinté par la couleur choisie, liseré doré, pagination sous la grille). « Cartes à ranger » reste en bas de l'écran (`#bindertray`). En haut, une seule ligne : « ‹ », la bannière du classeur (logo, nom, cartes rangées / places, bouton 🎨 de la couverture) et « ··· » (sur téléphone, les boutons n'ont que leur icône). Sur téléphone, `fitBinder` (`binders/view.js`) calcule la largeur de la vitrine (`--binder-width`) depuis la hauteur qui reste au-dessus de la barre du bas, pour que la page, la pagination et « Cartes à ranger » tiennent sans défiler ; recalcul quand « Cartes à ranger » change de taille ou que l'écran tourne. Si les cartes devenaient trop petites, la vitrine garde sa taille normale et la page défile. Options et le menu d'une carte du classeur sont des listes de lignes (`.menu-list`, `.menu-row` dans `theme.css`) groupées par sections (Affichage, Classeur, Suppression), avec l'interrupteur « Afficher les étiquettes » et l'aide en pastille « ? » ; la recherche dans le classeur a été retirée. Les couleurs de couverture (`[data-color]`) ne sont pas converties par `scripts/themes.cjs`.

## Préférences des filtres

Catalogue, extensions, Mes cartes, illustrateurs, listes de souhaits et doubles utilisent le panneau commun de filtres et de tri. Les choix validés sont conservés sur l'appareil dans DisplayPreferences, séparément par type de liste. Fermer sans valider annule les modifications ; les puces de retrait sont enregistrées immédiatement. Les raretés sélectionnées restent visibles même sans résultat. Les pages de classeur et leur sélecteur dédié restent inchangés. Les doubles conservent leur tri spécifique par valeur totale en plus du tri commun par cote unitaire Cardmarket.

« Ordre de la liste » conserve la présentation d’origine. « Numéro de carte » trie explicitement les numéros, y compris dans une liste ajoutée dans le désordre. Réinitialiser le tri des doubles rétablit leur valeur totale décroissante.

## Optimisations internes

Les clés de tri du catalogue (rang de série, sous-collection) sont calculées une fois par carte avant le tri, avec le même ordre. La recherche approchante réutilise trois lignes de calcul et invalide son vocabulaire au remplacement du catalogue. Les cotes Cardmarket utilisent une file commune : une seule demande en cours par référence, lots de 100 au plus, trois requêtes simultanées au maximum et reprise possible après un échec. Les actualisations de collection concurrentes sont regroupées, sans modifier les écritures, les révisions ou les contrôles de session. L'apparence, l'introduction, les images, les classeurs et les parcours ne changent pas. Les gains réels sont à mesurer sur appareils et réseau réels.

Dans l’application de collection, les doubles appuis et les pincements ne doivent pas agrandir la page pendant l’ajout de cartes. Le défilement et la visionneuse de carte gardent leurs gestes dédiés.

Sur mobile, la barre de navigation se masque quand le clavier réduit la zone visible pendant la saisie. Faire défiler les résultats conserve cet état. La fermeture du clavier réaffiche la barre, même si le champ conserve le focus.

## Page de présentation et référencement (Google)

Un visiteur sans compte qui ouvre `/` (ou `/index.html`) voit la **présentation publique** (`dist/presentation.html`, styles `css/presentation.css`) : accroche « Chaque carte a sa place. » avec deux téléphones (accueil et fiche d'une carte), puis « Tout pour ta collection » : quatre lignes avec chacune une vraie capture de l'appli, côtés alternés sur ordinateur, texte puis capture sur téléphone (classeurs, valeur, souhaits, badges), et deux encadrés avec les icônes de l'appli (scanner, amis). Pas les combats, en développement. Enfin les boutons « Créer mon compte gratuit » (`/inscription`) et « Se connecter » (`/connexion`). Le thème clair ou sombre suit le réglage de l'appareil (`core/preferences.js`). Sur ordinateur, le haut de page remplit le premier écran. Contraste de 4,5:1 au moins pour les boutons et liens (bleu `#1463e6`, celui de `--ds-color-accent`), 7:1 pour les textes ; plus d'emojis ni de capture montrée deux fois.

- **Captures** : `dist/img/presentation/<écran>-clair|sombre.webp` (accueil, classeur, fiche, valeur, souhaits, badges), prises sur l'aperçu local (`npm run dev`) avec une collection de démonstration de 81 cartes de l'extension 151, dans une fenêtre de 390 × 664 px. Chaque capture existe en 540 px de large et en version légère `-320.webp` : le navigateur choisit selon l'écran (`srcset`). Toutes les images sont en `loading="lazy"`, si bien que celles du thème non affiché ne sont jamais téléchargées. Pour en refaire une, reprendre la même démarche et produire les deux tailles.
- **Sans changement pour les comptes** : connecté, `/` ouvre toujours l'appli. Un lien d'ami (`/?ami=pseudo`) ou vers un écran de l'appli (`/?vue=…`) mène toujours à la connexion. L'appli installée sur l'écran d'accueil passe directement à la connexion (`js/presentation.js`).
- **Hors ligne** : la réponse porte l'en-tête `X-DexVault-Public` ; le service worker (`VERSION` 6) ne la garde jamais à la place de la page de l'appli.
- **Google** : la présentation et la connexion ont une description (`meta name="description"`), une adresse de référence (`canonical`) et un aperçu pour les liens partagés (`og:…`, logo `myvault-512.png`). `dist/robots.txt` autorise tout sauf `/api/` et indique `dist/sitemap.xml`, qui liste `https://dexvault.fr/` et `https://dexvault.fr/connexion`. Le domaine est validé dans Google Search Console par un enregistrement DNS `TXT` (`google-site-verification=…`) : ne pas le supprimer. Si l'adresse du site change, mettre à jour ces fichiers. `www.dexvault.fr` renvoie définitivement (301, ou 308 pour un envoi) vers l'adresse de `PUBLIC_ORIGIN`, pour qu'il n'existe qu'une adresse aux yeux des moteurs (`server/app.cjs`). **IndexNow** (Bing, donc DuckDuckGo, Ecosia, Qwant…) : la clé est le fichier `dist/<32 caractères>.txt`, public par principe ; après chaque publication réussie, le workflow envoie les adresses de `sitemap.xml` à `api.indexnow.org` (un échec n'annule pas la publication). Testé par `scripts/test-referencement.cjs`.
- **Confidentialité et suppression du compte** : `dist/confidentialite.html` et `dist/supprimer-compte.html`, servies sans compte sur `/confidentialite` et `/supprimer-compte` (exigées par Google Play, voir [APPLI-ANDROID.md](APPLI-ANDROID.md)), mêmes styles que la présentation. Liens dans le pied de la présentation, sous la connexion et dans Réglages → Confidentialité. Contact : `contact@dexvault.fr`.
- Tests : `scripts/test-auth.cjs` (présentation sans donnée de l'appli, jamais mise en cache ; pages de confidentialité publiques) et `scripts/check-project.cjs` (fichiers des pages).
