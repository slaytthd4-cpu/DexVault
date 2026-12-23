# Mode Communauté

Fiche de cadrage demandée par le propriétaire le 4 décembre 2026. Inspiration : les fonctions sociales des applis de collection (fil d'activité, profils, défis, messagerie, annonces), refaites à la façon DexVault, avec son identité visuelle.

**Règle du chantier :** tout est d'abord construit et essayé **hors ligne**, sur l'aperçu local (`npm run dev`, faux comptes éphémères, aucune donnée réelle). Rien n'est publié et aucune migration n'est appliquée sur la base d'alwaysdata sans l'accord du propriétaire. On avance **une brique à la fois**, dans l'ordre ci-dessous.

## Écrans de l'Espace Commu (maquette, 8 décembre 2026)

Tous les écrans de l'Espace Commu suivent la Maquette DexVault : décor Jardin
(jour/nuit), décor choisi par le joueur sur son profil, tuiles et volets en
verre (`dist/css/commu.css`, outils communs dans `dist/js/core/commu.js`).

- Barre du bas : Fil · Marché · ＋ Publier · Messages · Profil. Barre du haut :
  logo + titre ; « ‹ » + titre sur les pages intérieures (Explorer, profil d'un
  autre joueur, Demandes, Abonnés, Modération) ; loupe sur le Fil (Explorer) ;
  ☰ Paramètres sur son propre profil.
- **Recherche de cartes** (depuis le 11/12/2026) : une seule, la même partout
  dans l'Espace Commu (`dist/js/core/card-finder.js`,
  `dist/css/recherche-cartes.css`) : ＋ Publier → Cartes et → Échange,
  Proposer un échange, Nouvelle annonce du Marché (« Chercher la carte »),
  🃏 Joindre une carte d'une conversation, Gérer ma vitrine et l'onglet
  Vitrine de Modifier mon profil (ses cartes seulement). Elle prend toute la
  fenêtre : en-tête en verre avec ‹ pour revenir, champ en verre collé en
  haut (✕ pour effacer), cartes juste dessous, 4 par rangée, pour rester
  au-dessus du clavier de l'iPhone. Champ vide : ses propres cartes (les
  plus cotées d'abord) ou ses souhaits pour « Je cherche ». Les cartes au nom
  exact passent avant (« lucario » : Lucario avant Méga-Lucario) ; faute de
  frappe corrigée avec « Résultats pour « … » ». Faire glisser les cartes ou
  « Rechercher » du clavier ferme le clavier. Toucher une carte la choisit et
  revient à l'écran d'avant. `openCardFinder(fenêtre, options)` l'ouvre dans
  une fenêtre existante, `openCardFinderWindow(options)` dans sa propre
  fenêtre.
- Fil : pastilles « Pour toi / Authentification de cartes / Échanges » (plus de
  sous-onglets Abonnements/Amis ni de Quêtes). Authentification et Échanges
  sont décrits plus bas.
- Marché : voir la section « Marché » plus bas.
- Publications façon Instagram : ♡ 💬 ➤, « N j'aime », « Voir les N
  commentaires » ; ⋯ ouvre un volet (Retirer / Suivre, Signaler, Bloquer).
- Commentaires : une tuile en verre avec la publication entière (♡, sondage et
  ➤ y marchent) et ses commentaires, l'un sous l'autre sur téléphone et
  tablette, côte à côte dès 900 px de large. La saisie reste toujours en bas.
- Photos d'une publication : entières, jamais recadrées, dans le Fil comme avec
  les commentaires. Un appui les ouvre en plein écran par-dessus
  (`openPostPhotos`) ; fermer ramène là où on était.
- Messages (comme l'écran de la maquette, 9 décembre 2026) : recherche,
  rangée « En ligne » (ronds avec point vert), pastilles Tous / Non lus /
  Échanges (conversations où une carte a été envoyée), tuile « Demandes de
  message — Des joueurs que tu ne suis pas » avec leur nombre (seulement s'il y
  en a ; sinon par ☰ Paramètres), conversations en tuiles de verre (rond de
  couleur et point vert, heure « 14:02 / Hier / Lun. », aperçu en gras et point
  rouge si non lu). Crayon « Nouveau message » dans la barre du haut
  (téléphone) ou à côté de la recherche (ordinateur). Conversation avec barre
  ‹ nom ⋯, « En ligne » ou « Vu(e) il y a 2 h » sous le nom, et bulles ; tous
  les choix (signaler, bloquer, supprimer, « Qui peut m'écrire ? ») en volets.
- « Montrer quand je suis en ligne » (☰ Paramètres de l'Espace Commu et de Mon
  compte, migration 041, demande d'Evan du 10 décembre 2026 après l'audit) :
  allumé par défaut. Éteint, le joueur n'apparaît plus dans la rangée « En
  ligne » ni en « Vu(e) il y a… », et ne voit plus celui des autres non plus
  (`myvault.seen_at()` vérifie `profiles.show_online` des deux côtés). Route :
  `POST /api/messages/settings { showOnline }`, avec ou sans `messagesFrom`.
- Intérieur d'une conversation (maquette, 9 décembre 2026) : bulles en verre
  clair légèrement bleuté à droite pour soi (`--ds-glass-mine`, plus de blanc
  plein, demande d'Evan du 9 décembre), en verre bleu nuit à gauche pour
  l'autre, texte blanc en 14 px ; cartes jointes, publications et carte
  « Proposition d'échange » dans le même verre, pastilles « Hier /
  Aujourd'hui », « Vu » sous son dernier message lu ; un toucher affiche
  l'heure. **Appui long** (ou clic droit) sur une bulle : ❤️ 😂 😮 😢 🔥 👍 (et
  ⚑ pour signaler un message de l'autre) ; la réaction s'affiche en petite
  pastille, retoucher la même l'enlève. Barre d'écriture collée en bas
  (au-dessus du clavier sur iPhone) : ＋ carte, « Écris un message… », 😊
  rangée d'émojis, flèche rouge d'envoi.
- « Envoyer à… » (maquette, 9 décembre 2026, migration 031) : l'avion en
  papier ➤ d'une publication ouvre un volet avec « Chercher un joueur », les
  ronds de ses contacts (conversations ouvertes et abonnés réciproques) à
  cocher (dès 2 lettres, la recherche ajoute les joueurs trouvés dans tout
  l'Espace Commu, comme Explorer), un message facultatif et « Envoyer » / « Envoyer séparément (n) ».
  La publication arrive dans la conversation privée de chacun (au plus 15 à
  la fois, mêmes règles qu'un message : blocage, « Qui peut m'écrire ? »,
  demandes), puis pop-up « Envoyé à … » en haut. Dans la conversation, une
  bulle montre l'auteur, la photo ou la carte et le début du texte ; un
  toucher ouvre la publication. Elle n'est jamais copiée : le site la relit
  avec les droits de celui qui lit (`post_detail`), sinon « Publication plus
  disponible ». « Partager le lien » passe dans le ⋯ de la publication.
- Profil : le même haut que Mon compte (`profileTopHtml`, 9 décembre 2026) :
  avatar à liseré, Publications · Abonnés · Abonnements (migration 033,
  `myvault.post_count`, `GET /api/community/posts/count`), nom, bio, ligne
  dorée de la collection, pastille ★ des avis ; onglets (icône au-dessus du
  nom) Posts · Vitrine (présentoir, 6 cartes) · Souhaits · Classeurs · Avis
  (onglet Échanges retiré le 9 décembre 2026, comme la maquette). Classeurs : la liste des classeurs avec leur couverture
  (couleur, logo, effet) ; toucher un classeur l'ouvre dans l'onglet, page par
  page, en lecture seule (`drawShelf`, `core/player-profile.js`). Souhaits :
  les listes de souhaits avec l'éventail de leurs cartes, ouvrables de la même
  façon. Même affichage pour son profil et celui d'un abonné réciproque
  (`GET /api/friends/:id/collection`).
  ☰ Paramètres : visibilité, mode nuit, messages, partage des doubles,
  abonnés, comptes bloqués, modération, premier lancement, retour à
  l'accueil, déconnexion.
- « Amis » n'existe plus : deux joueurs qui se suivent l'un l'autre sont des
  abonnés réciproques (« ⇄ Vous vous suivez »). Voir « Abonnés et vitrine ».

## Abonnés et vitrine (migration 024, 9 décembre 2026)

Décision du propriétaire : « Amis » devient « abonnés réciproques », et le mot
« amis » ne doit plus apparaître ; la vitrine du profil passe à 6 cartes, comme
sur la maquette.

### Ce que l'on voit

- Les chiffres Abonnés / Abonnements d'un profil (le sien ou celui d'un autre
  joueur) ouvrent la page « @pseudo » de la maquette : deux pastilles « N
  abonnés » / « N abonnements », recherche « Chercher », puis une tuile de
  verre par joueur (avatar, nom, @pseudo, « ⇄ Vous vous suivez » en jaune).
  Bouton blanc « Suivre » ou « Suivre en retour » (dans ses propres abonnés),
  bouton en verre « Abonné ✓ » pour ne plus suivre. Dans ses abonnés, « ⋯ »
  propose « Retirer X de tes abonnés ? » (il n'est pas prévenu). Un appui sur
  un joueur ouvre son profil ; « ‹ » revient à la liste.
- Dans ses propres listes, un @pseudo exact tapé dans la recherche qui n'est
  pas dans la liste affiche « Suivre @pseudo » : c'est ainsi qu'on suit un
  joueur dont le profil est réservé à ses abonnés (il te voit dans ses abonnés
  et peut te suivre en retour, comme une demande). Le lien d'invitation
  `/?ami=pseudo` ouvre cette recherche. Erreur (pseudo inconnu…) en rouge dans
  la page, confirmations en pop-up en haut.
- Plus de demandes à accepter ni de pastille sur l'onglet Profil : le nouvel
  abonné apparaît dans la cloche des notifications, et sur le téléphone
  (« veut te suivre », ou « vous vous suivez » quand il suivait déjà).
- Vitrine : « Gérer ma vitrine » montre 6 cases (3 × 2) et « Ma vitrine
  (n/6) » ; le présentoir fait défiler jusqu'à 6 cartes.

### Ce que les abonnés réciproques peuvent faire

Tout ce que permettait une amitié acceptée : voir un profil « Abonnés »,
ouvrir la collection (si elle est ouverte) et les onglets Souhaits / Classeurs,
écrire quand le réglage est « Mes abonnés », voir les nouveautés et se faire
coucou. Suivre seul ne suffit pas.

### Ce qui est enregistré

- `profiles.showcase_cards` : 6 cartes au plus (720 caractères).
- `myvault.are_friends(a, b)` garde son nom mais vérifie que chacun suit
  l'autre ; toutes les fonctions qui l'appelaient suivent donc la nouvelle
  règle.
- Suivre (politique `follow_add`, fonction `can_follow`) : tout joueur qui a
  un pseudo, sans blocage entre vous, ni suspendu ni masqué. Il faut avoir un
  pseudo et 2 000 abonnements au plus.
- `follow_list(profil, 'followers' | 'following')` : listes d'un profil
  visible, sans les comptes bloqués ou suspendus ; dans la liste d'un autre
  joueur, seulement les profils que l'on peut voir.
- `friend_collection`, `push_targets` et la lecture des profils liés
  s'appuient sur les abonnements au lieu des amitiés.
- Les amitiés acceptées deviennent deux abonnements, une demande en attente
  un abonnement de celui qui l'avait envoyée. La table `friendships` n'est plus
  utilisée (gardée telle quelle, à supprimer plus tard).
- Bloquer (profil, conversation, signalement, liste) retire les abonnements
  dans les deux sens.

### Adresses

- `GET /api/players/:pseudo|me/abonnes` et `/abonnements` : la liste.
- `POST /api/players/follow` avec `{ id }` ou `{ handle }` ; réponse
  `{ following, mutual, id }`. `POST /api/players/unfollow` (`remove: true`
  pour retirer un abonné).
- `GET /api/friends` : ses abonnés réciproques et ses comptes bloqués ;
  `POST /api/friends/block|unblock` ; `GET /api/friends/:id/collection`. Les
  anciennes adresses de demande d'ami sont retirées.
- Test : `scripts/test-abonnes.cjs` (anciennes amitiés converties, suivre par
  pseudo, listes, retrait, blocage, collection, base).

## Marché (décembre 2026)

Construit d'après la maquette et les choix du propriétaire (6 décembre 2026).
Fichiers : `dist/js/core/market.js`, `dist/css/marche.css`,
`server/market.cjs`, `server/http/market-routes.cjs`, migration
`026_marche.sql`, tests `scripts/test-market.cjs`.

- **Pas de paiement sur DexVault** : chaque annonce a un bouton
  **Contacter**, qui ouvre la conversation avec le vendeur (carte jointe et
  premier message déjà écrit, modifiables).
- **Deux sortes d'annonces** (fenêtre « Nouvelle annonce », bouton rond
  étiquette + ＋ en bas à droite du Marché) :
  - **🔗 Partager un lien** : adresse d'une annonce **eBay, Vinted ou
    Cardmarket** (https, sites vérifiés aussi par la base), plus le nom de
    l'annonce, la carte du catalogue, le prix et l'état, obligatoires. Pas de
    photo : la fiche dit « Les photos sont sur l'annonce … » et propose
    « Voir sur … ↗ ».
  - **📷 Annonce DexVault** : la carte, une photo du **recto** et une du
    **verso** (obligatoires, nettoyées comme les photos des publications),
    le prix, l'état, la remise (Envoi, Main propre, Les deux) et « Échange
    possible aussi ».
  - États en anglais : Mint, Near Mint (par défaut), Good, Played, Poor.
    Description facultative (500 caractères). Pas de lien, d'e-mail ni de
    numéro de téléphone dans le nom ni la description.
  - Champ manquant : message rouge dans la fenêtre ; annonce publiée :
    pop-up « Ton annonce est en ligne dans le Marché ! ».
- **Page Marché** : recherche « Chercher une carte à acheter… » (nom de
  l'annonce ou de la carte, sans tenir compte des accents), pastilles Tout ·
  DexVault · eBay · Vinted · Cardmarket · Mes annonces, tuiles de verre
  (photo du recto ou image de la carte, site, prix, carte, état, vendeur,
  « ♡ Tes souhaits » si la carte est dans mes souhaits). Toucher une annonce
  ouvre sa **fiche** (photos, détails, description, vendeur, Contacter, Voir
  sur … ↗, ⋯ Signaler).
- **Mes annonces** : « N en vente · N vendues », ⚙︎ Gérer → Marquer comme
  vendue / Remettre en vente, Modifier le prix, Retirer l'annonce. Une
  annonce vendue ne se voit plus que de son vendeur.
- **Règles** : 60 annonces en vente au plus par joueur, 20 nouvelles par
  heure ; prix de 0,01 € à 100 000 €. Visibilité, blocages, suspensions et
  liste des comptes d'essai comme les publications. Signalement (motifs de la
  messagerie, « Bloquer aussi ») vers la page Modération, avec les photos ;
  un modérateur peut masquer l'annonce. Tout part avec le compte.
- Site d'essai : l'action « faux-joueurs » ajoute six annonces fictives
  (leurs liens mènent à une recherche sur le site, pas à une vraie annonce).

## Authentification de cartes (migration 029, 9 décembre 2026)

Construite d'après la maquette (pastille « Authentification de cartes » du
Fil). Fichiers : `dist/js/core/legit.js`, `dist/css/legit.css`,
`server/legit.cjs`, `server/http/legit-routes.cjs`
(`/api/community/legit`), migrations `029_authentification.sql` et
`032_authentification_photos.sql`, tests `scripts/test-legit.cjs`.

**Photo de profil importée** (migration `034_photo_profil.sql`, tests
`scripts/test-players.cjs`) : une photo par compte (table `avatar_photos`),
carrée, JPEG redessiné par le navigateur puis nettoyé de ses infos cachées
(EXIF, position…) comme les photos des publications. L'avatar du profil vaut
« photo-<jeton> » ; un déclencheur refuse le jeton d'un autre compte et efface
la photo dès qu'un autre avatar est choisi. Lecture par `avatar_photo_bytes` :
comptes connectés, ou tout le monde si le profil est « Tout le monde » (page
/@pseudo). Signalement : « Signaler le profil » ; masquer le profil ou
suspendre le compte retire aussi la photo (`avatar_photo_remove`, réservée aux
modérateurs).

- **Le principe** : un joueur montre une carte dont il doute, la communauté
  vote **✅ Authentique** ou **❌ Contrefaçon** et donne son avis par écrit.
  Avis de joueurs, pas une expertise (phrase rappelée sur la page d'une
  demande).
- **Liste** : pastilles **Toutes** (les demandes des autres joueurs) et **Mes
  demandes**. Chaque demande est une tuile de verre : joueur, « Vote en
  cours » ou le verdict (vert / rouge), les photos Recto / Verso / Gros plan, le message, les deux boutons de vote, le nombre
  de votes, le temps restant (« encore 23 h », « encore 2 j ») et « 💬 N avis
  › ».
- **Résultats** : cachés tant qu'on n'a pas voté, pour ne pas influencer le
  vote (seul le nombre de votes se voit). Ils apparaissent en barres avec les
  pourcentages après son vote (« · ton vote » sur son choix), pour l'auteur, et
  pour tout le monde une fois le vote terminé. Un vote ne se change pas ;
  l'auteur ne vote pas sur sa propre carte.
- **Page d'une demande** (« ‹ Authentification ») : bandeau du verdict final
  quand le vote est terminé (« Contrefaçon à 80 % · Verdict final · 5
  votes »), la demande, les avis avec le vote de chacun (pastille ✅ / ❌ /
  « Pas voté », « Auteur » pour celui qui a lancé la demande) et la barre
  « Donne ton avis… ». Toucher une photo l'ouvre en grand (Recto / Verso /
  Gros plan). La barre « Donne ton avis… » est tout en bas de la page, sous
  les avis : elle ne suit pas le défilement (choix d'Evan, 9 décembre).
- **Authentifier** (bouton rond bouclier + ＋ en bas à droite) : 1. Ton
  message (facultatif), 2. Photos de ta carte —
  **recto et verso obligatoires**, gros plan conseillé, 3. Sondage Authentique
  / Contrefaçon ajouté d'office et la durée du vote (24 h, 3 jours ou 7
  jours). Le bouton « Lancer l'authentification » reste gris tant que la
  recto et le verso manquent ; sinon message rouge dans la fenêtre. Pas de
  carte à choisir dans le catalogue : seulement de vraies photos (choix
  d'Evan, 9 décembre, migration 032 : `card_id` / `card_name` facultatifs ;
  les demandes qui en ont une affichent encore son nom et son extension).
  Pop-up « Ta carte est en vérification ! Le vote est lancé. ».
- **Règles** : 10 demandes par jour au plus, 60 avis par heure, avis de 500
  caractères sans lien, e-mail ni numéro de téléphone. Photos JPEG nettoyées
  comme celles des publications (3 au plus). Visibilité, blocages,
  suspensions et liste des comptes d'essai comme les publications. ⋯ sur une
  demande ou un avis : Retirer (le sien), sinon Signaler (motifs de la
  messagerie, « Bloquer aussi ») et Bloquer. Les signalements arrivent sur la
  page Modération (types « Authentification » et « Avis sur une
  authentification », photos comprises) et par e-mail ; un modérateur peut
  masquer la demande ou l'avis. Tout part avec le compte.
- Notifications (migration 036) : un avis sur ma demande arrive dans la
  cloche et sur le téléphone ; la fin du vote et son verdict arrivent dans la
  cloche.
- Site d'essai : l'action « faux-joueurs » ajoute quatre demandes fictives
  (Léa, Tom, Jade, Noah), deux votes terminés, avec votes et avis des autres
  faux joueurs. Elles n'ont pas de photo : elles gardent une carte du
  catalogue, dont la page montre l'image et un dos dessiné.

## Échanges et avis (migration 030, 9 décembre 2026)

Construit d'après la maquette (Fil → Échanges, bulle dans la conversation,
volet « Ton échange avec … », onglet Avis du profil). Fichiers :
`dist/js/core/echanges.js`, `dist/css/echanges.css`, `server/trades.cjs`,
`server/http/trades-routes.cjs` (`/api/community/trades`), migration
`030_echanges.sql`, tests `scripts/test-trades.cjs`.

- **Pas d'envoi ni de paiement sur DexVault** : les joueurs s'arrangent dans
  leur conversation.
- **Proposition publique** (＋ Publier → outil « Échange ») : texte facultatif,
  de 1 à 3 cartes « Je propose » et de 1 à 3 « Je cherche », choisies dans
  tout le catalogue (mes cartes ou mes souhaits proposés en premier). Elle
  arrive dans Fil → Échanges. 20 en ligne au plus, 10 nouvelles par heure.
- **Fil → Échanges** : pastilles Pour toi (propositions qui contiennent une
  carte de mes souhaits), Tous, Mes échanges (mes propositions avec
  « Retirer », et les échanges en cours ou terminés). « ★ Dans tes souhaits »
  sur une carte que je cherche. Bouton rond en bas à droite (⇄ avec un ＋
  rouge, comme le Marché) : ouvre Publier avec la proposition d'échange déjà
  ouverte.
- **Proposer un échange** (bouton d'une proposition, bouton rouge
  « ⇄ Échange » d'un profil, ou ＋ de la conversation) : fenêtre « Je propose
  / Je cherche ». Le ＋ d'un côté ouvre la recherche **à la place de la
  fenêtre** (‹ pour revenir) : champ collé en haut et cartes juste dessous,
  4 par rangée, pour rester au-dessus du clavier de l'iPhone ; toucher une
  carte l'ajoute et ramène à la fenêtre. Même recherche dans ＋ Publier →
  Échange (voir « Recherche de cartes » plus haut). L'envoi écrit un message dans la conversation (ou une
  demande de message si on ne se suit pas), affiché comme une carte
  « Proposition d'échange ». 30 échanges sans réponse au plus, 20 par heure.
- **Réponses** : le destinataire **Accepte** ou **Refuse** ; l'auteur peut
  **Annuler** tant qu'il n'y a pas de réponse ; une fois accepté, l'un ou
  l'autre **Clôture** l'échange. Chaque réponse ajoute un petit message dans
  la conversation (qui sert d'alerte, sans entrée dans la cloche).
- **Avis** : après la clôture, chacun peut laisser 1 à 5 étoiles et un avis
  facultatif (300 caractères), modifiable. Le profil montre la pastille
  « ★ 4,5 · 2 avis » sous la bio et l'onglet **Avis** (note moyenne, barres
  5 → 1, liste), visible même si le reste du profil est privé, mais jamais en
  cas de blocage. (L'onglet **Échanges** du profil a été retiré le 9 décembre
  2026, comme la maquette : les propositions restent dans Fil → Échanges.)
- Visibilité, blocages, suspensions et comptes d'essai comme les
  publications. Tout part avec le compte.
- Signaler (migration 037, audit du 9 décembre 2026) : ⋯ sur la proposition
  d'un autre joueur (Fil → Échanges) ou sur un avis reçu (onglet Avis du
  profil) → Signaler (motifs de la messagerie, « Bloquer aussi ») ou Bloquer.
  Les signalements arrivent dans Modération (« Proposition d'échange », « Avis
  après un échange ») ; masquer retire le contenu du fil, du profil, de la
  note moyenne et de la cloche.
- Site d'essai : « faux-joueurs » ajoute quatre propositions ; « compte-demo »
  ajoute des échanges (en attente, accepté, terminé) et des avis.

## Ce qui existe déjà (à conserver)

Profil (@pseudo, avatar), amis (demandes, invitation par lien, blocage), notifications sur le téléphone, collection d'un ami en lecture seule (seulement s'il l'a ouverte), badges. L'onglet Échanges a été retiré à la demande du propriétaire en novembre 2026 ; il revient dans la Communauté (décision du 4 décembre, plus bas).

## Principes communs

- **Confidentialité d'abord.** Le réglage « Qui peut voir ma collection ? » reste la référence : un joueur à la collection privée n'apparaît dans aucun fil, classement ni profil public. La valeur n'est montrée que s'il a coché « Montrer la valeur de ma collection ». Jamais d'e-mail, de prix d'achat, de notes ni de provenance.
- **Blocage = disparition.** Un joueur bloqué ne voit plus rien de toi et ne peut plus te contacter.
- **Sécurité par ligne** (comme les amis) : chaque table nouvelle est protégée dans PostgreSQL, pas seulement dans le code du site. Les lectures croisées passent par des fonctions dédiées qui vérifient l'amitié et la visibilité.
- **Tout est supprimé avec le compte.**
- **Identité DexVault** : thème clair blanc, bleu et rouge et thème sombre bleu nuit, variables `--ds-…`, vérifié sur téléphone.

## Les briques

Ce tableau reprend le premier découpage du chantier. L’ordre retenu pour le réseau social figure dans les décisions du 4 décembre après-midi et les sections détaillées donnent l’état de chaque brique.

| #   | Brique                                    | Ce qui change pour l'utilisateur                                                                                                                                                                                                                                                    | Base de données                                                                        | État                                   |
| --- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------- |
| 1   | **Fil d'actu, réactions et « Coucou ! »** | Page « Communauté » (onglet de la barre du bas, et Mon compte en attendant) : nouveautés de ses amis (cartes ajoutées, belles prises, badges, extensions complétées), réactions 👏 🔥 😍, bouton 👋 « Coucou ! » avec notification. Ses propres nouveautés aussi, avec qui a réagi. | Migration 014 : `activities`, `activity_reactions`, `pokes`                            | **En ligne**, réservée au propriétaire |
| 2   | **Profils publics**                       | Nouveau choix « Tout le monde (lien public) » : page `dexvault.fr/@pseudo` visible sans compte (avatar, vitrine, chiffres clés, plus belles cartes, extensions), bouton « Rejoins-moi sur DexVault », aperçu soigné quand on partage le lien.                                       | Migration à venir : fonction de lecture publique                                       | À faire                                |
| 3   | **Défis, XP et classement**               | Défis de la semaine (« Ajoute 10 cartes », « Range 20 cartes »…), points d'expérience et niveau de Dresseur, classement de la semaine entre amis (remis à zéro le lundi).                                                                                                           | Migration à venir : `xp_events`, défis de la semaine                                   | À faire                                |
| 4   | **Messagerie**                            | Conversations privées avec **tout joueur** (réglage « Qui peut m'écrire ? »), demandes de message pour les inconnus, texte et cartes du catalogue, pastille de nouveaux messages, notification, signalement d'un message, blocage depuis la conversation. Détail plus bas.          | Migration 015 : `conversations`, `conversation_members`, `messages`, `message_reports` | **En ligne**, réservée au propriétaire |
| 5   | **Place de marché**                       | Annonces « à vendre / à échanger » créées depuis ses doubles, recherche par carte, contact du vendeur par la messagerie. DexVault ne gère ni paiement ni envoi.                                                                                                                     | Migration à venir : `listings`                                                         | À faire — décisions à prendre          |

## Décisions du 4 décembre 2026 (après les captures de PokéItem)

Le propriétaire a montré des captures de PokéItem comme modèle **dans les grandes lignes**, en gardant l'identité DexVault. Démo cliquable (faux joueurs, rien d'enregistré) : nouvelle barre du bas, Communauté à onglets, Quêtes, Marché.

| Sujet            | Décision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | État                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| **Fil**          | **Ouvert à tous** : onglets « Pour toi » (tous les joueurs), « Abonnements » (amis et joueurs suivis), « Amis » (les nouveautés automatiques de la brique 1). Posts libres avec texte et photos de cartes, réponses, « j'aime », partage, bouton « Suivre ».                                                                                                                                                                                                                                               | Décidé               |
| **Modération**   | **Validée.** Obligatoire avant d'ouvrir le fil public : ⋯ « Signaler » sur chaque post, échange, annonce et conversation, « Bloquer » en un appui, liste des joueurs bloqués dans Mon compte. Chaque signalement envoie un **e-mail au propriétaire**, et une **page d'administration** réservée au propriétaire permet de masquer un contenu ou de suspendre un compte en un appui.                                                                                                                       | Décidé               |
| **Échanges**     | **On les remet**, dans la Communauté : « Je cherche / Je propose » avec des cartes du catalogue, repère « Pour moi » (il a mes souhaits ou cherche mes doubles), « Proposer un échange » ouvre une conversation. DexVault ne gère ni envoi ni paiement.                                                                                                                                                                                                                                                    | Décidé               |
| **Vrai ou faux** | Un joueur montre une carte (recto, verso), la communauté vote Authentique / Contrefaçon pendant 48 h, résultats en pourcentages. Avis de joueurs, pas une expertise.                                                                                                                                                                                                                                                                                                                                       | Proposé dans la démo |
| **Quêtes et XP** | Quêtes quotidiennes, de collection, sociales et « une seule fois », XP, niveau de Dresseur, saisons avec une récompense cosmétique, classement des amis de la semaine. Rien ne s'achète. Remplace la brique 3.                                                                                                                                                                                                                                                                                             | Proposé dans la démo |
| **Marché**       | **Option A + B validée.** A : les joueurs publient leurs annonces (photo, prix, état) et peuvent coller leur lien Vinted, eBay ou Leboncoin ; sans lien, on écrit au vendeur. B : en plus, des annonces eBay automatiques par le programme officiel d'eBay (eBay Partner Network, commission possible). **Le propriétaire doit créer le compte partenaire eBay** (les clés ne vont jamais dans GitHub). Vinted n'a pas d'accès officiel : pas d'import automatique. DexVault ne gère ni paiement ni envoi. | Décidé               |
| **Barre du bas** | **Validée** : Accueil · Classeurs · Scanner · Communauté · Marché, avec un bouton rouge ➕ (ajouter une carte, publier, échanger, vrai ou faux, vendre) — **retiré pour l'instant** (décembre 2026), à remettre plus tard. Mon compte passe sur l'avatar en haut à droite, avec 🔔 notifications et 💬 messages ; Souhaits se range dans Mon compte. **L'Accueil reste inchangé** (pas d'encart Communauté, Quêtes ni Marché).                                                                             | Décidé               |

## Décisions du 4 décembre 2026 (après-midi) : la Communauté façon réseau social

Le propriétaire veut faire de la Communauté un vrai lieu de découverte et d'échange entre collectionneurs. La démo cliquable (faux joueurs) a été complétée et validée (« ça me semble pas trop mal maintenant »).

| Sujet                              | Décision                                                                                                                                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Match automatique des échanges** | **Refusé.** Pas de repère « Pour moi » ni de message pré-rempli avec ses doubles. Le filtre devient « Tout · Mes amis · Mes échanges ». Le joueur choisit lui-même avec qui échanger.                               |
| **Nouveautés automatiques**        | Cartes ajoutées, badges et extensions complétées restent **dans l'onglet Amis seulement**, jamais dans le fil public « Pour toi ».                                                                                  |
| **Accueil**                        | Pas de bloc « Au Marché » sur l'Accueil.                                                                                                                                                                            |
| **Profils de collectionneur**      | Bio, **carte Graal** (« Je l'ai ! Lui écrire »), Pokémon préféré, vitrine, cartes, extensions, abonnés, abonnements, clubs, note d'échangeur et posts. Jamais la valeur, les prix d'achat ni une collection privée. |
| **Posts**                          | Carte taguée du catalogue (« + Souhaits »), posts d'ouverture de booster (meilleure prise mise en avant), sondages, hashtags cliquables.                                                                            |
| **Explorer**                       | Hashtags du moment, cartes tendance avec « Qui l'a en double ? » (seulement les joueurs qui montrent leurs doubles), belles prises du jour, « Collectionneurs comme toi » (d'après les profils publics), recherche. |
| **Clubs**                          | Clubs régionaux (sans adresse), par Pokémon, par époque, entraide ; défi de la semaine avec hashtag ; sondage de la semaine.                                                                                        |
| **Avis de confiance**              | Après un échange : étoiles et qualités (Fiable, Rapide, Bien emballé, Sympa), visibles sur le profil.                                                                                                               |

**Ordre de construction décidé** (une brique à la fois, réservée aux comptes de test jusqu'à l'ouverture) : 1. Modération ; 2. Profils publics ; 3. Posts et « Suivre » ; 4. Explorer, puis Clubs, puis avis de confiance.

## Questions encore ouvertes

- **Âge** : DexVault ne demande pas l'âge, alors que le fil public et la messagerie touchent des mineurs. Proposition : pas de lien cliquable ni de coordonnées dans les posts, photos de cartes seulement, signalement et blocage en un appui.
- **Textes légaux** : mettre à jour `dist/confidentialite.html` (et des règles de publication) avant de publier le fil public, les profils publics, les messages et les annonces.
- **Ordre de construction** : décidé le 4 décembre après-midi (voir plus haut). Restent à placer : échanges, vrai ou faux, quêtes, marché.

## Brique 1 — Fil d'actu, réactions et « Coucou ! »

### Ce que l'on voit

- **Accueil** : **inchangé** (décision du propriétaire). La Communauté aura son onglet dans la nouvelle barre du bas.
- **Barre du bas** : l'onglet **Communauté** ouvre la page, sur son onglet « Fil ».
- **Page Communauté** :
  - en haut, la rangée de ses amis (avatars) : un appui sur 👋 leur fait coucou ;
  - un rappel si sa collection est privée (« Tes amis ne voient pas tes nouveautés » → réglage) et, sans amis, un bouton pour en ajouter ;
  - le fil, du plus récent au plus ancien, 30 nouveautés à la fois (« Voir plus ») :
    - **cartes ajoutées** : « Léo a ajouté 12 cartes », regroupées par jour, avec jusqu'à 6 vignettes (les cartes spéciales d'abord, avec une étincelle) ; un appui sur une vignette ouvre la fiche de la carte ;
    - **badge** : médaille et nom (« Badge or · Collectionneur », « Badge secret découvert : Vintage »), et **extension complétée** avec son logo ;
    - **coucou reçu** : « 👋 Léo te fait coucou ! » avec « Répondre 👋 » ;
  - sous chaque nouveauté, les réactions 👏 🔥 😍 (une par personne, un nouvel appui la retire) ; sur ses propres nouveautés, les prénoms de ceux qui ont réagi, et « Retirer de mon fil ».

### Ce qui est enregistré

- Une nouveauté est envoyée par l'appli **après** l'enregistrement réussi d'une modification de la collection : cartes ajoutées, nouveau niveau de badge, badge secret, extension complétée (100 %).
- Le serveur vérifie la forme de chaque nouveauté, que les cartes citées sont bien dans la collection enregistrée, et ignore les doublons (un même badge n'apparaît qu'une fois). Rien n'est enregistré si la collection est privée. Badges jamais partagés : Sociable ; Trésorier et Pépite seulement pour les amis qui voient la valeur.
- Coucou : au plus un par ami toutes les 12 heures, seulement entre amis acceptés.
- Le fil ne montre que ses amis acceptés dont la collection est ouverte, et ses propres nouveautés. Les nouveautés de plus de 90 jours ne sont plus montrées.

### Impacts

- Nouvelle migration 014 (trois tables, une fonction de lecture du fil). Aucune donnée existante modifiée.
- Nouvelles adresses `/api/community/…`. Aucune adresse existante modifiée.
- Nouveaux fichiers `dist/js/core/community.js` et `dist/css/communaute.css`. Petits ajouts dans Mon compte, la navigation et la synchronisation de la collection.
- Tests : `scripts/test-community.cjs` (sécurité, confidentialité, réactions, coucou), ajouté à `npm test`.

### Publication réservée au propriétaire

**En ligne depuis le 4 décembre 2026** (pull request #180, migration 014 appliquée, publication du commit `8c49960`, qui contenait aussi « Sécuriser les sauvegardes de collection » #179, avec l'accord du propriétaire).

Le propriétaire a demandé (4 décembre 2026) de **mettre en ligne en ne la montrant qu'à lui**. La nouvelle navigation, la Communauté et le Marché sont donc réservés aux comptes de test de `server/dev-access.cjs`, comme les combats : seul le pseudo SlayTthd (ou la liste `ACCES_DEVELOPPEMENT`) les voit ; le serveur refuse `/api/community` aux autres, qui gardent l'ancienne barre du bas et n'envoient aucune nouveauté. Ses nouveautés n'apparaissent que pour ses amis eux-mêmes autorisés : pour essayer le fil à deux, ajouter un second compte de test à `ACCES_DEVELOPPEMENT`.

### Pour publier (plus tard, avec l'accord du propriétaire)

1. Appliquer la migration 014 avec le propriétaire de `myvault_v2` (comme les migrations 008 à 013).
2. Publier le site.
3. Vérifier sur deux téléphones : un ajout de carte chez l'un apparaît chez l'autre, réaction, coucou et notification.

## Brique Messagerie

Demandée par le propriétaire le 4 décembre 2026. Ses trois choix :

1. **Tout le monde peut écrire à tout le monde**, pas seulement entre amis.
2. **Chaque joueur choisit « Qui peut m'écrire ? »** dans ses réglages : **Tout le monde** (par défaut ; le premier message d'un inconnu arrive dans « Demandes »), **Mes abonnés**, ou **Personne**.
3. On envoie **du texte (avec emojis) et des cartes du catalogue** (vignette cliquable). **Pas de photo, pas de lien.**

### Ce que l'on voit

- Un bouton **💬** en haut à droite, à côté de l'avatar Mon compte (sur ordinateur : « Messages » dans le menu), avec une pastille rouge du nombre de conversations non lues.
- **Page Messages** : deux onglets, **Messages** (ses conversations, la plus récente en haut : avatar, nom, début du dernier message, heure, point bleu si non lu) et **Demandes** (premiers messages d'inconnus). **« Nouveau message »** : sur téléphone, un crayon bleu en bas à droite, uniquement sur cette page (demande du propriétaire) ; choisir un ami, ou écrire le @pseudo exact d'un joueur. Liste vide : « Aucune discussion commencée ».
- **Conversation** : bulles (les siennes à droite en bleu, celles de l'autre à gauche), heure, cartes en vignette (un appui ouvre la fiche). En bas : zone de texte, bouton **🃏** pour joindre une carte, bouton Envoyer. Menu **⋯** : **Signaler**, **Bloquer**, **Supprimer la conversation** (pour soi seulement).
- **Demande reçue** : « Léo veut t'écrire » avec le premier message, et **Accepter**, **Refuser** ou **Bloquer**. Tant qu'elle n'est pas acceptée, l'autre ne peut pas envoyer d'autre message (un seul message en attente).
- Depuis la liste de ses amis : un bouton **💬 Écrire**.
- **Réglages** (Mon compte → ⚙) : **« Qui peut m'écrire ? »**.
- Notification sur le téléphone : « 💬 Léo : Salut ! T'as la Dracaufeu ? », ou « Léo veut t'écrire » pour une demande. Elle ouvre la conversation.

### Règles

- Il faut avoir choisi son **pseudo** pour écrire ou recevoir des messages.
- Entre **amis**, la conversation est ouverte tout de suite (sauf si l'autre a choisi « Personne »). Avec un **inconnu**, le premier message est une **demande** (sauf s'il a choisi « Mes amis seulement » ou « Personne » : on ne peut pas lui écrire). La conversation s'ouvre quand il accepte ou répond.
- **Blocage** (dans un sens ou dans l'autre) : plus aucun message possible, et le joueur bloqué ne peut plus trouver celui qui l'a bloqué. La conversation disparaît chez celui qui bloque. On débloque dans Mon compte → Amis → joueurs bloqués (liste existante).
- Message : **1 000 caractères au plus**, et/ou **une carte du catalogue**. Les **liens** (adresses de sites) sont refusés, avec une explication. Le texte est toujours affiché tel quel (jamais transformé en lien).
- Limites contre le spam : 30 nouvelles conversations par heure, 300 messages par heure, 20 demandes en attente au plus.
- **Signaler un message** : le joueur choisit un motif (insulte ou harcèlement, arnaque, contenu choquant, spam, autre). Le signalement garde une copie du message signalé et, si le réglage `SIGNALEMENTS_EMAIL` est rempli dans `myvault.env`, il **envoie un e-mail au propriétaire** (motif, pseudos, message). Il propose aussi de bloquer. La page d'administration (masquer un message, suspendre un compte) viendra avec la brique « Modération ».
- **Supprimer une conversation** la retire de sa liste et efface son historique pour soi seulement ; l'autre garde le sien. Un nouveau message la fait réapparaître, vide.
- Tout est supprimé avec le compte. Le propriétaire peut tout lire pour la sauvegarde.

### « En ligne » (migration 027, 9 décembre 2026)

- Quand l'Espace Commu est à l'écran, le site note l'heure de la visite (au plus
  une fois par minute, table `presence`). « En ligne » = venu il y a moins de
  3 minutes ; sinon « Vu(e) il y a … » dans la conversation.
- Cette heure ne se voit **qu'entre abonnés réciproques** ou dans une
  conversation **acceptée des deux côtés**, jamais en cas de blocage ni pour un
  compte suspendu (fonctions `seen_at`, `online_contacts`). Le site ne peut pas
  lire la présence d'un autre joueur directement.
- `my_conversations()` donne en plus la dernière visite de l'autre et « une
  carte a été envoyée » (pastille Échanges).

### Réactions et « Vu » (migration 028, 9 décembre 2026)

- `message_reactions` : une réaction par joueur et par message (❤️ 😂 😮 😢 🔥
  👍 seulement). Lisible par les deux joueurs de la conversation ; on ne peut
  réagir que si on peut encore écrire (pas de blocage, demande acceptée) et
  jamais sur un message masqué par la modération (`can_react`).
- `conversation_seen` donne l'heure de lecture de l'autre (« Vu »), jamais en
  cas de blocage. Route `POST /api/messages/react`
  `{ id, emoji }` (`emoji: null` retire la réaction).

### Ce qui est enregistré (migration 015)

- `profiles.messages_from` : « Qui peut m'écrire ? » (`everyone`, `friends`, `nobody`).
- `conversations` : les deux joueurs, qui l'a commencée, sa date. Jamais modifiée.
- `conversation_members` : pour chaque joueur, ce qui ne regarde que lui (demande acceptée, dernier message lu, historique effacé jusqu'à). Chacun ne modifie que sa ligne.
- `messages` : expéditeur, texte, carte, date. Lisible seulement par les deux joueurs de la conversation ; l'envoi est vérifié dans PostgreSQL (blocage, réglage de l'autre, demande en attente).
- `message_reports` : signalements (motif, copie du message). Le joueur ne voit que les siens.

### Impacts

- Nouvelle migration 015 (quatre tables, une colonne de profil, des fonctions de lecture). Aucune donnée existante modifiée.
- Nouvelles adresses `/api/messages/…`, réservées comme la Communauté aux comptes de test (`server/dev-access.cjs`). Aucune adresse existante modifiée.
- Nouveaux fichiers `server/messages.cjs`, `server/http/messages-routes.cjs`, `dist/js/core/messages.js`, `dist/css/messages.css`, `scripts/test-messages.cjs` (92 vérifications). Petits ajouts : bouton 💬 de l'en-tête, Réglages, liste des amis, notifications, e-mail de signalement.
- **Avant d'ouvrir la messagerie à tout le monde** : mettre à jour `dist/confidentialite.html` (messages conservés, signalements), et remplir `SIGNALEMENTS_EMAIL`.
- **Pour l'essayer en ligne à deux**, les deux comptes doivent être autorisés (`ACCES_DEVELOPPEMENT`), puisque les autres joueurs n'ont pas encore accès aux messages.

**En ligne depuis le 4 décembre 2026**, réservée aux comptes de test : pull request #181, migration 015 appliquée, publication du commit `b00da0e`, avec l'accord du propriétaire.

### Pour publier (avec l'accord du propriétaire)

1. Fusionner la pull request, puis appliquer la migration 015 (comme la 014).
2. Facultatif : ajouter `SIGNALEMENTS_EMAIL=…` dans `myvault.env` pour recevoir les signalements par e-mail.
3. Publier le site, puis essayer à deux comptes autorisés (`ACCES_DEVELOPPEMENT`) : message, carte, demande, signalement, notification.

## Brique Modération

Demandée par le propriétaire le 4 décembre 2026 : obligatoire avant d'ouvrir le fil public, les profils publics, les posts et les annonces.

### Ce que l'on voit

- **Fil (onglet Amis)** : sur la nouveauté d'un autre joueur, un bouton **⋯** → **Signaler** (motif : insulte ou harcèlement, arnaque, contenu choquant, spam, autre ; case « Bloquer aussi » cochée) ou **Bloquer**. Le joueur signalé n'est pas prévenu.
- **Messages** : inchangé (le signalement existait déjà).
- **Joueurs bloqués** : liste existante dans Mon compte → Mes amis → « Joueurs bloqués », avec « Débloquer ».
- **Page Modération** (réservée aux modérateurs, c'est-à-dire le propriétaire) : Mon compte → 🛡️ **Modération**. Deux onglets :
  - **À traiter** : chaque signalement (message ou nouveauté), avec le motif, la copie du contenu, qui a signalé, l'auteur et combien de fois il a déjà été signalé. Trois boutons : **Masquer** (le contenu disparaît pour tout le monde), **Suspendre** (masque le contenu et suspend le compte, avec un motif), **Classer** (rien à faire).
  - **Comptes suspendus** : nom, motif, date, et **Lever la suspension**.
- **Compte suspendu** : le joueur peut toujours se connecter et voir sa collection, mais ne peut plus écrire de message, commencer une conversation, réagir, faire coucou, partager ses nouveautés ni demander quelqu'un en ami. Il voit « Ton compte est suspendu… ». Ses nouveautés disparaissent du fil des autres.
- **E-mail au propriétaire** à chaque signalement (comme pour les messages), si `SIGNALEMENTS_EMAIL` est rempli.

### Règles

- On ne signale que ce qu'on a le droit de voir, et jamais soi-même. Un seul signalement par joueur et par contenu.
- Seuls les modérateurs lisent les signalements des autres et décident. Un modérateur ne peut pas se suspendre lui-même.
- Tout est vérifié dans PostgreSQL (sécurité par ligne) : un compte suspendu est refusé par la base elle-même, pas seulement par le site.
- Masquer ne supprime rien : le contenu reste lisible par le propriétaire pour la sauvegarde. Tout est supprimé avec le compte.

### Ce qui est enregistré (migration 016)

- `moderators` : les comptes modérateurs. La migration y met le compte au pseudo **slaytthd** (le propriétaire), s'il existe.
- `content_reports` : signalements des nouveautés du fil (et plus tard des posts, profils et annonces), avec une copie du contenu et leur suite (à traiter, masqué, suspendu, classé).
- `message_reports` : trois colonnes en plus pour la suite donnée (`status`, `handled_by`, `handled_at`). Aucune ligne existante modifiée : les signalements déjà reçus sont « à traiter ».
- `hidden_content` : contenus masqués (message ou nouveauté).
- `suspensions` : comptes suspendus, avec le motif et le modérateur.
- Des règles « compte actif » (politiques restrictives) refusent à un compte suspendu d'écrire dans les messages, conversations, nouveautés, réactions, coucous et demandes d'ami.
- `community_feed()`, `activity_visible()` et `my_conversations()` sont remplacées à l'identique, avec en plus : sans contenu masqué ni nouveautés d'un compte suspendu.
- Nouvelles fonctions : `is_moderator()`, `is_suspended()`, `activity_for_report()`, `moderation_queue()`, `moderation_suspended()`.

### Impacts

- Nouvelle migration 016. Aucune donnée existante modifiée ou supprimée.
- Nouvelles adresses : `POST /api/community/report` (réservée aux comptes de test comme la Communauté), `/api/moderation/…` (réservées aux modérateurs, vérifié dans la base). `/api/auth/session` dit en plus si le compte est modérateur.
- Nouveaux fichiers `server/moderation.cjs`, `server/http/moderation-routes.cjs`, `dist/js/core/moderation.js`, `dist/css/moderation.css`, `scripts/test-moderation.cjs`. Petits ajouts : fil (⋯), Mon compte (entrée Modération), e-mail de signalement, message d'erreur « compte suspendu », messages masqués.

**En ligne depuis le 4 décembre 2026**, réservée aux comptes de test : pull request #184, migration 016 appliquée, publication du commit `aa6b4ae`, avec l'accord du propriétaire.

### Pour publier (avec l'accord du propriétaire)

1. Fusionner la pull request, puis appliquer la migration 016 avec le propriétaire de `myvault_v2` (comme les migrations 014 et 015). Vérifier : `SELECT count(*) FROM myvault.moderators;` doit valoir 1.
2. Publier le site.
3. Essayer avec deux comptes de test : signaler une nouveauté, la masquer depuis Modération, suspendre puis lever la suspension.

## Brique Profils publics

**En ligne depuis le 4 décembre 2026**, réservée aux comptes de test. La pull request #186 a introduit les profils et les abonnements (migration 017). La pull request #187 a intégré la carte de profil à Mon compte.

Demandée par le propriétaire le 4 décembre 2026, avec une capture de PokéItem comme modèle **dans les grandes lignes** (bannière, avatar, nom, abonnés, Suivre / Message / ⋯, tuiles de chiffres), refaite avec l'identité DexVault. Ses choix :

1. **Valeur** : affichée seulement si le joueur a coché « Montrer la valeur de ma collection ».
2. **Pas de liens** vers d'autres réseaux (Discord, Instagram…) : le bouton Message suffit, plus sûr pour les mineurs. Les adresses de sites sont refusées dans la bio.
3. **Lien public** `dexvault.fr/@pseudo` (visible sans compte) **seulement si le joueur l'active**.
4. **Suivre, abonnés et abonnements** construits maintenant, avec le profil.

### Ce que l'on voit

- **Page profil** : bannière (un des décors DexVault, jour et nuit), avatar, nom, @pseudo, « Membre depuis 2026 », abonnés et abonnements, boutons **Suivre** (ou « Abonné ✓ »), **Message** et **⋯** (Signaler, Bloquer). Sur son propre profil : **Modifier mon profil** et **Partager**.
- **Bio** (160 caractères, sans lien), **Pokémon préféré**, **carte Graal** (« Je l'ai ! Lui écrire »), **vitrine** de 4 cartes et vitrine de badges existante.
- **Tuiles** : Valeur (si le joueur l'accepte), Cartes, Extensions, Doublons, Souhaits. « Scellés » de la capture n'existe pas : DexVault ne compte pas les produits scellés. Si la collection est privée, les tuiles sont remplacées par « Collection privée ».
- **Voir sa collection** : si vous êtes amis et que sa collection est ouverte (page existante « Collection d'un ami »).
- **Accès** : depuis le fil (avatar ou nom). **Un seul profil** (demande du propriétaire, 4 décembre 2026) : pour les comptes de test, la carte de profil remplace la carte de Dresseur en haut de **Mon compte**. L’avatar, « Modifier » et « Modifier mon profil » dans les Réglages ouvrent le même formulaire. Il comporte « Identité » (avatar : une carte de sa collection ou une photo importée de sa galerie ; nom, pseudo), « Présentation » (bio, décor, qui peut voir le profil et les publications) et « Vitrine » (les 6 cartes de la vitrine). Les changements sont conservés d’un onglet à l’autre et un seul bouton « Enregistrer », visible en bas, les applique ensemble. La puce de confidentialité ouvre le réglage de la collection. Mes souhaits, Mes badges, la Modération et Mes amis figurent sous la carte. Les chiffres viennent de l'appareil et la valeur estimée est toujours affichée (« visible par toi seul » si elle est cachée aux autres).
- **Réglage « Qui peut voir mon profil ? »** : **Abonnés** (abonnés réciproques ; ancienne valeur par défaut, gardée par les comptes existants), **Tous les joueurs DexVault** (par défaut pour les nouveaux comptes depuis la migration 045 : avant, les publications d'un nouveau compte n'apparaissaient dans le Fil de personne), **Tout le monde (lien public)**. Un profil « Abonnés » ne montre ses publications dans le Fil qu'à ses abonnés réciproques.
- **Mon compte** : le salon sert de décor unique. La bannière choisie dans « Modifier » apparaît sur le profil vu par les autres. Sur téléphone, l’avatar est à côté du nom et les boutons sont alignés. La liste Publications reste ouverte quand Mon compte s’actualise.
- **Page publique** `dexvault.fr/@pseudo` (si « Tout le monde ») : la même chose sans les boutons, avec « Rejoins-moi sur DexVault » et un aperçu soigné quand on partage le lien.

### Règles

- On ne voit jamais un profil si l'un des deux a bloqué l'autre, ni celui d'un compte suspendu.
- On ne peut suivre qu'un joueur dont on voit le profil, et il faut avoir un pseudo. 2 000 abonnements au plus. Un joueur peut retirer un abonné. (Depuis la migration 024, on peut aussi suivre un profil réservé à ses abonnés par son @pseudo exact : voir « Abonnés et vitrine ».)
- Jamais l'e-mail, les prix d'achat, les notes ni la provenance ; les chiffres sont calculés par la base à partir de la collection enregistrée.
- Tout est supprimé avec le compte.

### Ce qui est enregistré (migration 017)

- `profiles` : `profile_visibility` (`friends` par défaut jusqu'à la migration 045, `players` par défaut depuis, `public`), `bio`, `favorite_pokemon`, `grail_card_id`, `showcase_cards` (4 au plus, 6 depuis la migration 024), `banner`.
- `follows` : qui suit qui. Chacun ne voit que les lignes qui le concernent ; un compte suspendu ne peut plus suivre.
- Fonctions : `profile_visible()`, `player_profile()`, `player_by_handle()`, `public_profile()` (seulement les profils « Tout le monde »), qui rendent les chiffres (cartes, doublons, extensions, souhaits, valeur si acceptée) sans jamais rendre la collection elle-même.

### Impacts

- Nouvelle migration 017. Aucune donnée existante modifiée : tous les profils restent « Mes amis ».
- Nouvelles adresses `/api/players/…`, réservées aux comptes de test pendant le développement, et page `/@pseudo` (seulement pour les profils publics des comptes de test pendant le développement).
- Nouveaux fichiers `server/players.cjs`, `server/http/players-routes.cjs`, `dist/js/core/player-profile.js`, `dist/css/profil.css`, `scripts/test-players.cjs`. Petits ajouts : fil (avatar cliquable), Mon compte.
- **Avant d'ouvrir à tous** : mettre à jour `dist/confidentialite.html` (profils publics, abonnements).

## Brique 3 — Posts et Suivre

**Plan validé le 4 décembre 2026.** L’essai utilise des comptes fictifs en local, puis la brique reste réservée aux comptes de test de `server/dev-access.cjs`.

### Ce que l’on verra

- Dans le **Fil** de la Communauté, **Pour toi** montre les publications des joueurs auxquelles tu as accès. **Abonnements** rassemble les publications de tes amis et des joueurs que tu suis, une seule fois si une personne est dans les deux groupes. **Amis** garde le fil actuel, avec ses cartes ajoutées, badges, extensions complétées, réactions et « Coucou ! ». Les nouveautés automatiques restent dans **Amis**, y compris quand elles concernent un joueur suivi. Les notifications « Coucou ! » y conduisent directement.
- **Publier**, dans la Communauté, ouvre une fenêtre en verre (`openPostComposer`, styles dans `dist/css/publier.css`) : en haut « Publier » et un bouton rond (✕, ou ‹ pour revenir à la carte quand on vient de sa fiche) ; une tuile avec l’auteur, le texte et trois boutons **Photos** (2 au plus, sélecteur de fichiers caché), **Cartes** (4 cartes du catalogue au plus, choisies avec la recherche commune plein cadre de `core/card-finder.js`, vignettes avec une croix rouge) et **Sondage** (question = le texte, 2 à 4 choix) ; chaque pièce jointe a sa tuile avec une croix pour la retirer ; le bouton rouge **Publier** reste visible en bas. La fenêtre envoie `poll` quand le sondage est ouvert, sinon `text` : « Ma prise » et « Ouverture de booster » ne se créent plus (les anciens posts de ce type s’affichent toujours). Un appui sur une carte ouvre sa fiche. **+ Souhaits** utilise le parcours habituel d’ajout à tes listes.
- Sous une publication, **J’aime** s’active ou se retire, **Répondre** ouvre les réponses au même endroit et **Partager** copie ou partage un lien DexVault vers la publication. Le lien garde les mêmes droits d’accès que le fil et son aperçu ne dévoile aucun contenu à un visiteur. Un **#hashtag** ouvre un filtre qui affiche les publications visibles portant ce mot-clé.
- Le nom et l’avatar mènent au profil existant lorsque son réglage le permet. Le bouton **Suivre** réutilise les abonnements déjà enregistrés. La liste **Publications** du profil, dans l’appli connectée, applique les mêmes droits que le fil. L’auteur peut retirer sa propre publication ou sa propre réponse.
- Le menu **⋯** donne accès à **Signaler** et **Bloquer** sur chaque publication et réponse. Dans ce menu, un appui ouvre le choix du motif ou bloque le joueur. Le volet Signaler est le même partout (`commuReport`, `core/commu.js` : motifs en pastilles, « Bloquer aussi »), comme celui d'un message. Le menu du profil permet déjà de bloquer. Il proposera aussi de signaler le profil. Les signalements arrivent dans **Mon compte → Modération**, avec le motif et une copie du contenu. L’e-mail de signalement reprend le fonctionnement actuel. Les nouveautés du fil Amis et les messages gardent leurs actions de modération.

### Règles et confidentialité

- Tout accès à une publication ou une réponse, y compris via un lien, un hashtag ou un profil, exige une connexion et les droits correspondants. Une réponse suit le réglage de profil de son auteur et reste accessible seulement aux joueurs qui peuvent aussi lire la publication. Un blocage dans un sens ou dans l’autre coupe l’accès au contenu concerné et les interactions. Un contenu masqué disparaît des listes, des liens et des compteurs visibles. Un compte suspendu ne peut ni publier, ni répondre, ni aimer, ni voter, ni suivre, et ses publications et réponses disparaissent des vues des autres.
- Le joueur peut joindre des cartes du catalogue et ses propres photos de cartes. Les publications ne rendent visibles ni la collection privée, ni sa valeur, ni les prix d’achat, ni les notes ou la provenance. La valeur dans les vues de profil reste soumise au choix « Montrer la valeur de ma collection ».
- Les adresses de sites et de réseaux sociaux, les adresses e-mail et les numéros de téléphone sont refusés dans les textes des publications, réponses, questions et choix de sondage. Les profils et messages conservent leurs contrôles de liens. Les textes des joueurs sont affichés comme du texte. Les liens DexVault de partage sont produits par l’appli. Le formulaire demande de cadrer uniquement les cartes et de vérifier qu’aucune coordonnée n’est visible dans la photo. Une coordonnée visible dans une image relève du signalement.
- L’Accueil ne reçoit aucun bloc Marché. La suite du chantier reste **Explorer**, puis **Clubs**, puis **Avis de confiance**. Les échanges restent choisis par les joueurs.

### Impacts et vérifications

- **Base** : nouvelle migration **018** pour les publications, cartes associées, photos, hashtags, réponses, mentions J’aime, choix et votes. Sécurité par ligne sur chaque nouvelle table et fonctions `SECURITY DEFINER` avec vérification des droits. Prévoir un seul J’aime et un seul vote par personne et par publication, des limites d’envoi et la suppression des données liées lors de la fermeture d’un compte. Réutiliser les données de `follows` de la migration 017.
- **Modération** : la migration 018 étend `content_reports` et `hidden_content` aux publications, réponses et profils. La base vérifie que le contenu signalé est visible, que le joueur ne se signale pas lui-même et qu’un signalement n’est enregistré qu’une fois par joueur et par contenu. Réutiliser les suspensions, la file de traitement et les actions **Masquer**, **Suspendre** et **Classer**. Vérifier le masquage d’un profil dans l’appli et sur `/@pseudo`, ainsi que l’effacement des copies des nouveaux contenus signalés à la suppression du compte. Conserver les données existantes et les fichiers des migrations 014 à 017.
- **Serveur et écrans** : routes de publication sous `/api/community/`, avec les contrôles de session, d’accès aux tests et de protection des envois déjà utilisés. Les réponses réservées à une session ne sont pas conservées hors ligne. Ajouter 018 à l’aperçu local `npm run dev`. Fil paginé, écran pensé pour le téléphone, styles `--ds-…` de `dist/css/theme.css`, vérifications en clair et sombre, et `?v=` augmenté dans `server/collection.html` pour les fichiers JS/CSS modifiés.
- **Tests** : ajouter `scripts/test-posts.cjs` à `npm test` sur le modèle de `scripts/test-players.cjs`. Vérifier les trois onglets, les cartes et hashtags, les droits et blocages dans les deux sens, la suspension, le masquage, les signalements, les limites, les votes, les liens partagés et la suppression de compte. Exécuter `npm test`, `npm run format:check` et vérifier la CI GitHub sur la pull request de `feature/posts-et-suivre` vers `main`.
- **Mise en ligne de test** : sur le site d'essai, avec l'accord du propriétaire (voir [BETA.md](BETA.md)).

### Choix validés

1. **Visibilité** : les publications suivent le réglage du profil. « Mes amis » réserve les publications aux amis. « Tous les joueurs » et « Tout le monde » les ouvrent aux joueurs connectés.
2. **Collection privée** : le joueur peut publier volontairement et garde sa collection privée.
3. **Images** : cartes du catalogue et photos de cartes prises par les joueurs. Deux photos par publication, redimensionnées et débarrassées de leurs métadonnées. Elles sont visibles avec les mêmes droits que la publication et disparaissent du fil si elle est retirée. En cas de signalement, la copie jointe au signalement reste accessible aux modérateurs jusqu’à la fermeture du compte. Prévenir les joueurs de cette conservation dans la politique de confidentialité avant l’ouverture à tous.
4. **Coordonnées** : refuser les adresses e-mail et les numéros de téléphone en plus des liens externes dans les publications et les réponses.
5. **Ordre** : les publications les plus récentes d’abord dans « Pour toi » et « Abonnements ».
6. **Sondages** : de 2 à 4 choix, un vote par joueur, fermeture après 7 jours. Résultats après le vote ou à la fermeture.

## Brique 4 — Explorer

### Plan et impacts

- Ajouter **Explorer** à la Communauté réservée aux comptes de test. L’accueil d’Explorer affiche les **hashtags du moment**, les **cartes tendance**, les **belles prises du jour** et des **collectionneurs comme toi**. Une recherche permet de retrouver des cartes du catalogue, des hashtags et des joueurs.
- Pour cette première version, les tendances comptent les publications visibles des sept derniers jours. Les belles prises et ouvertures visibles des dernières 24 heures sont classées par mentions J’aime visibles, puis par date. Un appui ouvre le hashtag, la fiche de la carte, le profil ou la publication concernée.
- Les suggestions rapprochent les goûts renseignés sur les profils (Pokémon préféré, carte Graal et cartes en vitrine). Elles écartent les joueurs que tu suis déjà et ne consultent ni les souhaits ni la collection privée.
- **Qui l’a en double ?** répond pour la carte demandée. Chaque joueur peut activer ou couper depuis Explorer ce partage, désactivé par défaut. Quand il l’active, les joueurs connectés qui peuvent voir son profil peuvent le retrouver pour une carte précise, même si sa collection est privée. La même carte dans deux versions différentes ne constitue pas un double. Aucun match automatique d’échange.
- Les résultats et les tendances suivent les droits existants sur les profils et les publications, y compris les blocages, suspensions, masquages et l’accès aux comptes de test. Le menu « ⋯ » reprend Signaler et Bloquer sur les prises et les profils. Les doubles n’indiquent ni quantité, ni valeur, ni contenu du reste de la collection.
- Migration **019** pour le choix de partager les doubles et les fonctions de lecture en PostgreSQL. Réutiliser les contrôles de visibilité de la migration 018 et les protections du serveur. L’aperçu local utilise des comptes fictifs. Ajouter `scripts/test-explorer.cjs` à `npm test`, passer Prettier et vérifier les deux thèmes sur téléphone.
- Demander l’accord avant la fusion, l’application de 019 et la publication, dans cet ordre. Avant l’ouverture à tous, ajouter les détails d’Explorer et du partage des doubles à la politique de confidentialité.

## Notifications (cloche)

Depuis le 8 décembre 2026 (demande d'Evan) : une cloche à côté du bouton des messages, en haut de l'écran sur téléphone, et « Notifications » dans le menu sur ordinateur, dans les deux espaces (`core/notifications.js`). La page liste les 60 dernières notifications des 30 derniers jours, groupées en « Nouveau », « Cette semaine » et « Plus ancien » : quelqu'un a aimé ou commenté une de mes publications, s'est abonné à moi, ou m'a mentionné (`@pseudo`). Toucher une notification ouvre la publication, ou le profil pour un abonné. Une pastille rouge compte les nouveautés depuis la dernière ouverture de la page ; l'ouvrir les marque comme vues.

Rien n'est stocké à part : `myvault.my_notifications` (migration 023) relit les j'aime (qui ont désormais une date, `post_likes.created_at`), les réponses, les abonnements et les publications, avec les mêmes règles que le reste (blocages, suspensions, contenus masqués, comptes d'essai). La date de dernière visite est `profiles.notifications_seen_at`, modifiable seulement par le joueur lui-même (RLS). Routes : `GET /api/community/notifications` et `POST /api/community/notifications/vues`. Migration 040 : les anciens j'aime, datés par 023 du jour de son passage, prennent la date de leur publication quand 023 et 040 passent ensemble (passage sur dexvault.fr) ; sans elle, la cloche les montrerait tous d'un coup comme « Nouveau ». Test : `scripts/test-notifications.cjs`.

Depuis le 9 décembre 2026 (« On va pouvoir faire les notifications », migration **036**), la cloche montre aussi :

- **Échanges** : une proposition reçue (sauf si elle a été annulée), ma proposition acceptée ou refusée, un échange clôturé par l'autre joueur, un avis reçu (étoiles et texte). Toucher ouvre la conversation de l'échange, ou l'onglet Avis de mon profil pour un avis. `trades.answered_at` et `trades.closed_by` (remplis par `trade_answer`) retiennent qui a répondu et clôturé.
- **Authentification** : un avis sur ma demande, et la fin du vote avec le verdict (« Authentique ✅ » dès la moitié des votes, « Contrefaçon ❌ », ou aucun vote), avec la photo recto de la demande. Toucher ouvre la demande.

Fiabilité sur le téléphone (22 décembre 2026) : les messages et propositions d'échange partent en priorité haute (`Urgency: high`), pour réveiller un Android en veille. À l'ouverture de l'appli, `Push.renew` redéclare l'appareil au serveur (au plus toutes les 12 heures) et refait un abonnement disparu. Si un autre compte avait activé les notifications sur cet appareil (session expirée), elles sont coupées : le nouveau compte les active lui-même. Le compte qui les a activées est retenu sur l'appareil (`DisplayPreferences`, préférence `push`).

Notifications du téléphone refaites (22 décembre 2026, maquette choisie par Evan, migration **049**) :

- **Aspect** (`dist/sw.js`, `received`) : l'avatar du joueur dans un rond, ou la carte offerte pour une proposition d'échange, dessinés sur le téléphone (`drawIcon`). L'iPhone montre toujours le logo de DexVault et n'affiche pas les boutons : c'est imposé par Apple.
- **Regroupement** : « Léa · 3 messages » avec les dernières lignes, « Jade et 2 autres joueurs ». Ce qui n'a pas été vu est gardé dans le cache du compte (`/__notifications`, effacé à la déconnexion) ; ouvrir la conversation ou la page Notifications (`Push.seen`) le retire du téléphone.
- **Boutons** : « Ouvrir » et « Marquer comme lu » (sans ouvrir l'appli) pour un message, « Voir l'échange » pour un échange.
- **Pastille sur l'icône** : messages et notifications non vus (`setAppBadge`, là où le téléphone le permet).
- **Appli déjà à l'écran** : rien ne sonne, les pastilles se mettent à jour (sauf sur iPhone, où Apple oblige à montrer chaque notification).
- **Choix par type** (Paramètres → Notifications) : Messages, Échanges et avis, Abonnés, Réponses et mentions, Authentification. Les types coupés sont dans `profiles.push_off`, pour tous les appareils du compte ; `push_wanted` les retire avant l'envoi. La cloche garde tout.
- **Invitation** (`Push.invite`) : « Être prévenu même appli fermée ? » sur la page Messages, après une proposition d'échange ou une publication ; deux fois au plus, à deux semaines d'écart.
- Tests : `scripts/test-push.cjs`, `scripts/test-push-telephone.cjs`, `scripts/test-notifications.cjs`.

Les messages privés restent sur la pastille 💬 et le Marché passe par les messages : ils ne sont pas répétés dans la cloche.
