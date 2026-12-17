# Comptes MyVault — première livraison

## État

Inscription, connexion, déconnexion, consultation de la session, confirmation d'adresse et récupération du mot de passe sont implémentées. Les tests HTTP locaux utilisent deux comptes fictifs dans PostgreSQL via PGlite, avec un rôle limité et un service d'e-mail simulé. Aucun e-mail réel n'a été envoyé pendant les tests.

Le serveur de comptes est actif depuis le 17 novembre 2026, d'abord sur https://myvault.alwaysdata.net/, puis sur https://dexvault.fr/. Le site alwaysdata `1106271` utilise Node.js 22 et HTTPS. L'inscription du premier compte et le chargement de sa collection ont été confirmés en production.

La migration `002_auth.sql` est appliquée (COMMIT confirmé). L'utilisateur `myvault_authapp` et les droits de `database/auth-grants.sql` sont vérifiés : gestion des comptes/sessions autorisée, lecture des collections et création de tables interdites. Après le nouveau transfert d'Evan, l'application se trouve dans `/home/myvault/MyVault-comptes/myvault-app`, avec `myvault.env` à sa racine, en permissions `600`.

Le premier essai avait échoué avec `28P01` (authentification PostgreSQL refusée). La configuration privée a été corrigée par Evan. Le formulaire local doit recopier exactement le mot de passe PostgreSQL défini chez alwaysdata. Les commandes temporaires de diagnostic ont été retirées.

L'accueil vérifie la session avant de servir l'application. Sans session valide, il redirige vers `/connexion`. L'inscription est disponible à `/inscription` et la déconnexion ramène à la page de connexion.

La migration `003_collection_sync.sql` est installée sur alwaysdata. Chaque compte charge sa collection en ligne. Les états complets (cartes et quantités, classeurs et réservations, souhaits) sont sauvegardés en une transaction, avec vérification de la révision. Ce format conserve celui de l'interface actuelle. Le modèle par exemplaire reste prévu pour une évolution ultérieure.

Les anciennes collections restent disponibles dans « Informations » sur le navigateur où elles ont été saisies. Elles peuvent être exportées, ou prévisualisées puis importées explicitement dans un compte qui n'a encore aucune sauvegarde en ligne. Les données invité et les données d'un autre compte ne sont pas importées.

## Serveur

- Node.js 22 ou 24 ; Express pour HTTP, `pg` pour PostgreSQL, Nodemailer pour SMTP.
- Mot de passe de 6 à 128 caractères, haché avec scrypt (N=32768, r=8, p=3), sel aléatoire par mot de passe. Deux calculs simultanés maximum pour borner la mémoire.
- Session aléatoire de 256 bits, seule son empreinte SHA-256 est conservée. L'option « Rester connecté sur cet appareil » renouvelle le cookie et la session à chaque vérification, avec une échéance glissante de 400 jours. Sinon le cookie est limité à la session du navigateur et le serveur expire la session après 24 heures sans activité ou sept jours au total. Dix sessions maximum par compte.
- Cookies `__Host-`, Secure, HttpOnly, SameSite=Lax, sans Domain. Aucun jeton d'authentification dans le stockage JavaScript.
- Jeton anti-CSRF signé, vérification de l'origine exacte et corps JSON obligatoire pour chaque mutation. Réponses privées non mises en cache.
- Limites de tentatives persistantes en PostgreSQL, par adresse et par IP selon l'action. Les clés stockées sont des HMAC ; les adresses et IP ne sont pas enregistrées en clair dans ces compteurs.
- Connexion PostgreSQL en TLS avec certificat vérifié. Le serveur refuse un rôle propriétaire, superutilisateur, BYPASSRLS, autorisé à créer des objets dans le schéma métier ou à lire la table métier `owned_copies`.
- E-mails : liens à usage unique, stockés par empreinte et limités à 30 minutes pour un reset, 24 heures pour la confirmation. Le token est transmis dans le fragment du lien, puis retiré de l'URL par l'interface. Un changement de mot de passe révoque toutes les sessions du compte.
- Nettoyage des sessions, tokens et compteurs expirés au démarrage, puis chaque heure dans le processus applicatif.

Le rôle PostgreSQL lit et écrit les champs nécessaires aux comptes et les tables d'authentification. La migration 3 lui accorde la lecture, l'insertion et la mise à jour des sauvegardes, avec isolation par compte imposée par PostgreSQL.

## Routes

| Méthode | Route                           | Usage                                                            |
| ------- | ------------------------------- | ---------------------------------------------------------------- |
| GET     | `/api/auth/session`             | Identité actuelle, token anti-CSRF et disponibilité des e-mails  |
| POST    | `/api/auth/register`            | Inscription et ouverture d'une nouvelle session                  |
| POST    | `/api/auth/login`               | Connexion (e-mail ou pseudo) et renouvellement de session        |
| POST    | `/api/auth/logout`              | Révocation de la session courante                                |
| POST    | `/api/auth/forgot`              | Demande d'un lien de récupération, réponse générique             |
| POST    | `/api/auth/reset`               | Changement du mot de passe avec un lien valide                   |
| POST    | `/api/auth/resend`              | Renvoi de la confirmation pour le compte connecté                |
| POST    | `/api/auth/verify`              | Confirmation de l'adresse                                        |
| POST    | `/api/auth/parent`              | Accord du parent (lien de son e-mail)                            |
| POST    | `/api/auth/resend-parent`       | Renvoi de l'e-mail au parent (compte en attente)                 |
| POST    | `/api/auth/age`                 | Date de naissance d'un ancien compte (entrée de l'Espace Commu)  |
| POST    | `/api/auth/resend-parent-commu` | Renvoi de l'e-mail au parent (Espace Commu, 13-14 ans)           |
| GET     | `/api/collection`               | Lecture de la collection du compte connecté                      |
| POST    | `/api/collection`               | Sauvegarde de la collection si la révision correspond            |
| GET     | `/api/profile`                  | Profil du compte connecté (nom, pseudo, avatar, confidentialité) |
| POST    | `/api/profile`                  | Modification du profil (session, CSRF, 30 par heure)             |
| GET     | `/api/friends`                  | Amis, demandes reçues et envoyées, joueurs bloqués               |
| POST    | `/api/friends/…`                | `request`, `respond`, `remove`, `block`, `unblock` (voir Amis)   |
| GET     | `/api/friends/:id/collection`   | Collection d'un ami, en lecture seule (voir Amis)                |
| GET     | `/api/push/key`                 | Clé publique des notifications (ou `null` si non configurées)    |
| POST    | `/api/push/…`                   | `subscribe`, `unsubscribe`, `test` (voir Notifications)          |

## Installation alwaysdata

1. Les migrations 1 à 3 sont déjà installées sur alwaysdata. Sur un nouvel environnement, appliquer les migrations 1 et 2 avec le propriétaire, créer le rôle et lui donner les droits de l'étape 2, puis appliquer la migration 3.
2. Créer l'utilisateur PostgreSQL `myvault_authapp`, avec un mot de passe propre à cet accès. Choisir **aucun droit** sur `myvault_v2` dans le panneau ; les droits précis seront appliqués ensuite par le propriétaire avec `database/auth-grants.sql`.
3. Ne pas revalider les permissions dans le panneau après ces GRANT : alwaysdata réinitialise les droits personnalisés lors de cette validation. En cas de changement nécessaire, réappliquer les droits précis et revérifier.
4. Décompresser le paquet de livraison. Ouvrir `CONFIGURER.html` sur le PC, renseigner le mot de passe du rôle dédié et télécharger `myvault.env`. Cette page n'effectue aucune requête réseau et génère le secret aléatoire localement. Le mot de passe encodé en base64 reste un secret : ce n'est pas un chiffrement.
5. Placer `myvault.env` à la racine de `myvault-app`, à côté de `server/` et `dist/`. Le transfert actuel contient le dossier extérieur `MyVault-comptes` : mettre à jour `/home/myvault/MyVault-comptes/myvault-app` avec FileZilla. Le paquet contient déjà les dépendances de production. Mettre le fichier privé en permissions `600`.
6. Configuration active du site alwaysdata : type **Node.js**, version **22**, répertoire de travail `MyVault-comptes/myvault-app`, commande `sh -c 'chmod 600 /home/myvault/MyVault-comptes/myvault-app/myvault.env && exec node --env-file=/home/myvault/MyVault-comptes/myvault-app/myvault.env /home/myvault/MyVault-comptes/myvault-app/server/start.cjs'`. Les variables IP/PORT sont fournies par alwaysdata. HTTPS obligatoire. Si le dossier est déplacé, adapter ensemble le répertoire et les deux chemins de la commande.
7. Après une publication, vérifier l'inscription, la connexion, la déconnexion et le chargement de la collection sur le site réel.

La configuration du panneau et les fichiers privés restent hors Git et hors `dist/`. Aucun mot de passe de l'hébergement n'est inclus dans le paquet.

## E-mails et limites de cette version

Les e-mails (`server/emails.cjs`) ont une version HTML aux couleurs de DexVault, avec un gros bouton, aucune image externe et une mise en page compatible Gmail, Outlook et Apple Mail, plus une version texte de secours. Test : `scripts/test-emails.cjs`. Sur la page de connexion, « Mot de passe oublié ? » (en jaune) est placé sous le champ du mot de passe. Sans envoi d'e-mails (site d'essai, aperçu local), l'écran « Mot de passe oublié » l'annonce dans un bloc rouge au lieu d'envoyer.

Sur le site en ligne, l'envoi d'e-mails est configuré et la récupération par e-mail est opérationnelle (confirmé par le propriétaire le 21 novembre 2026). Sans SMTP configuré (par exemple en aperçu local), l'inscription/connexion fonctionnent mais les comptes restent non vérifiés. Le profil le signale et la récupération par e-mail n'est pas proposée. Pour l'activer, compléter les variables SMTP du modèle `server/.env.example` avec une boîte autorisée et un expéditeur valide, puis tester la réception réelle avant l'ouverture à d'autres personnes.

Un échec de remise d'un e-mail ne révèle pas l'existence d'un compte dans le parcours de récupération ; un nouvel envoi reste possible. Cette version n'intègre pas encore de file d'attente d'e-mails, de MFA, de modification d'adresse ou de session d'administration. Un doublon à l'inscription retourne un conflit générique ; la réponse reste distinguable d'une inscription réussie, malgré les limites de fréquence.

Les collections du navigateur ne sont pas chiffrées sur le poste : la séparation par compte évite les mélanges dans l'interface, mais ne protège pas contre une personne ayant accès aux outils du navigateur ou au profil système.

## Écrans de connexion (maquette DexVault)

`dist/index.html` + `dist/js/core/auth-page.js` + `dist/css/connexion.css`, sur le décor du hall (`hall.webp`, `hall-nuit.webp` la nuit) : en haut un bouton rond ‹ et le titre, puis les champs dans une tuile de verre (champs clairs, texte bleu foncé), un bloc rouge pour les erreurs (les formulaires sont en `novalidate` : plus de bulles du navigateur), puis les gros boutons (blanc, rouge DexVault pour « Créer mon compte », verre pour « Renvoyer l'e-mail »). Les confirmations passent par la petite fenêtre en haut (`#toast`) : compte supprimé, compte créé, e-mail renvoyé au parent. Pas de petit texte d'explication.

- **Se connecter** : « E-mail ou pseudo » (avec ou sans @, sans casse ; migration 035 `myvault.login_user_by_handle`, qui rend seulement l'identifiant du compte, sans rien lire du profil). Mêmes limites de tentatives qu'avec l'adresse, comptées à part : les pseudos étant publics, 10 essais ratés bloquent 15 minutes la connexion par ce pseudo seulement, avec le message « Trop d'essais avec ce pseudo. Connecte-toi avec ton e-mail… » ; erreur unique « E-mail, pseudo ou mot de passe incorrect. ». « Pas encore de compte ? Créer un compte » dessous.
- **Mot de passe oublié** : « Ton e-mail » → écran ✉️ « Lien envoyé ! » avec l'adresse tapée et « Retour à la connexion ».
- **Moins de 13 ans** : écran 🎂 « Encore un peu de patience ! ». **13–14 ans** : écran 👨‍👩‍👧 « Plus qu'une étape ! » (adresse du parent quand on vient de la taper), « Renvoyer l'e-mail », « Mon parent a accepté ✓ », « Se déconnecter ».
- **Liens des e-mails** (nouveau mot de passe, confirmer l'adresse, accord du parent) : mêmes tuiles, puis un écran de message (🔑, ✅, 🎉).

## Âge à l'inscription (migration 021)

L'inscription se fait en trois étapes (`dist/js/core/auth-page.js`) : date de naissance ; e-mail + mot de passe (8 caractères minimum), e-mail d'un parent avant 15 ans (dans la même tuile, sous « Accord d'un parent »), « Rester connecté » et accord de la politique de confidentialité ; puis pseudo. Le serveur vérifie tout de nouveau :

- moins de 13 ans : refus (403), aucun compte créé ;
- 13 et 14 ans : l'adresse d'un parent est obligatoire (différente de celle du compte). Le compte est créé mais reste **en attente** (`parentPending`) : toutes les routes `/api/…` sauf `/api/auth/…` répondent 403 (`requireParentConsent` dans `server/http/session.cjs`) et l'appli affiche l'écran « Plus qu'une étape ! » (renvoyer l'e-mail, se déconnecter). Le parent reçoit un lien valable 7 jours (`purpose = 'parent'`) qui active le compte ;
- 15 ans et plus : compte actif tout de suite.

`myvault.users` garde `birth_date`, `parent_email` et `parent_consent_at`. Sans SMTP (site d'essai), l'e-mail au parent ne part pas : le compte reste en attente.

## Âge à l'entrée de l'Espace Commu (migrations 038 et 039)

Les comptes créés avant la migration 021 (ceux de dexvault.fr) n'ont pas de date de naissance. Choix d'Evan (audit du 9 décembre 2026) : on la leur demande **la première fois qu'ils entrent dans l'Espace Commu**, avec les règles de l'inscription. La collection reste ouverte à tous.

- La session donne `commuAge` : `ok`, `missing` (date jamais donnée), `too_young` (moins de 13 ans) ou `parent` (13-14 ans sans accord ; `parentAsked` dit si l'adresse du parent est déjà donnée).
- Tant que ce n'est pas `ok`, `/api/community`, `/api/messages`, les profils des autres et les abonnements (`/api/players`, sauf son propre profil, ses réglages, sa photo, bloquer et se désabonner) et la collection d'un abonné répondent 403 avec `commuAge` (`requireCommuAge` dans `server/http/session.cjs`).
- L'appli (`dist/js/core/commu-age.js`) remplace alors les pages de l'Espace Commu par un écran en verre : date de naissance (JJ/MM/AAAA), e-mail d'un parent entre 13 et 14 ans (`POST /api/auth/age`). Moins de 13 ans : 🎂 « Encore un peu de patience ! » ; 13-14 ans : 👨‍👩‍👧 « Plus qu'une étape ! » (Renvoyer l'e-mail, Mon parent a accepté ✓). « Retour à ma collection » partout.
- Le parent reçoit un e-mail propre à l'Espace Commu (`parentCommu` dans `server/emails.cjs`) ; son lien est le même que celui de l'inscription.
- `users.age_asked_at` marque une date donnée ainsi : pour ces comptes, l'attente du parent ne ferme que l'Espace Commu (`parentPending` reste faux). Un nouveau compte de 13-14 ans reste entièrement en attente, comme avant.
- Une date de naissance donnée ne change plus (déclencheur `users_birth_date_locked`) ; seule l'adresse d'un parent peut s'ajouter, pour un joueur de moins de 13 ans qui a eu 13 ans depuis.
- Migration 039 : `myvault.commu_closed(compte)` ; `profile_visible`, `public_profile`, `post_actor_visible` et `can_follow` cachent aux autres le profil et les publications d'un compte à qui l'Espace Commu est fermé. Rien n'est effacé : tout réapparaît quand l'âge est donné (et l'accord reçu).
- Sur le site d'essai, les faux joueurs ont une date de naissance (`scripts/beta-database.cjs`).

## Validation

- `npm test` : contrôles de structure et d'authentification, dont les redirections sans session, le renouvellement d'une session mémorisée et sa révocation à la déconnexion.
- Récupération/confirmation testées avec transport simulé, aucun message envoyé.
- Connexion PostgreSQL réelle, démarrage du serveur et chargement de la collection en ligne vérifiés en production.
- SMTP configuré en production (confirmé par le propriétaire) ; les tests automatiques n'envoient aucun e-mail réel.
- Formulaires inspectés dans le navigateur sur ordinateur et dans un viewport de 390 px ; pas de débordement horizontal observé. L'ouverture/fermeture est vérifiée ; les soumissions sont testées via HTTP, sans saisir de vrais identifiants dans la prévisualisation.
- `npm audit --omit=dev --audit-level=high` : aucune vulnérabilité signalée lors de la livraison.

Références : [Node.js chez alwaysdata](https://help.alwaysdata.com/fr/docs/hebergement-web/langages/nodejs/configuration/), [permissions PostgreSQL alwaysdata](https://help.alwaysdata.com/fr/docs/hebergement-web/bases-de-donnees/postgresql/), [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## Suppression du compte

Page « Compte » → « Supprimer mon compte » : la personne saisit son mot de passe et coche « Je comprends que la suppression est définitive ». Le serveur (`POST /api/auth/delete-account`, session, CSRF et 5 essais par heure) vérifie le mot de passe, puis efface dans une transaction la collection (`collection_snapshots`, sécurité par ligne fixée sur le compte) et le compte (`users`) ; sessions et liens e-mail partent avec lui (`ON DELETE CASCADE`). La page de connexion confirme ensuite la suppression et l'adresse peut resservir. La sauvegarde de nuit garde encore le compte jusqu'à son remplacement, moins de 24 heures plus tard.

Droits nécessaires : migration `005_account_deletion.sql` (`DELETE` sur `users` et `collection_snapshots` pour `myvault_authapp`), à appliquer **avant** de publier ce code.

## Règle de sécurité du navigateur

Chaque réponse du serveur porte un en-tête `Content-Security-Policy` (`CONTENT_SECURITY_POLICY` dans `server/app.cjs`) : le navigateur n'exécute que les scripts de DexVault (`script-src 'self'`, plus `'wasm-unsafe-eval'` et `worker-src blob:` pour la lecture du numéro par le scanner), n'affiche d'images que du site, de TCGdex et de Pokécardex, ne contacte que le site et `api.tcgdex.net`, et refuse d'être affiché dans un autre site (`frame-ancestors 'none'`). Conséquence : **aucun code « en ligne »** dans les pages (`onclick=…`, `onerror=…`, `<script>` sans fichier) ; les images en erreur utilisent `data-on-error="remove|fallback"` (géré dans `catalog/images.js`). Ajouter une nouvelle source d'images ou un nouveau service implique de l'ajouter à la règle. Test : `scripts/test-securite.cjs`.

## Profil (préparation des amis)

Migration `007_profiles.sql`, à appliquer **avant** de publier le code qui l'utilise (la suppression de compte efface aussi le profil) :

- table `myvault.profiles` : `handle` (pseudo unique, minuscules, `^[a-z0-9_]{3,20}$`), `avatar_card_id` (identifiant du catalogue), `collection_visibility` (`private` par défaut, `friends`, `link`), `show_value` (non par défaut). Supprimée avec le compte (`ON DELETE CASCADE`, et effacement explicite dans `deleteAccount`) ;
- sécurité par ligne forcée : **chaque compte ne lit et ne modifie que son propre profil** ; aucun autre joueur ne voit rien pour l'instant. La sauvegarde (propriétaire) peut lire les profils ;
- `myvault_authapp` reçoit aussi `UPDATE (display_name)` sur `users`, pour changer le nom affiché.

**Pseudo à l'inscription** : le champ « Pseudo » de l'inscription est le @pseudo unique (mêmes règles : 3 à 20 caractères, lettres sans accent, chiffres ou _, pseudos réservés refusés). Le nom affiché garde les majuscules tapées (« SlayTthd »), le pseudo est enregistré en minuscules (`slaytthd`) ; le profil est créé dans la même transaction que le compte, et un pseudo déjà pris renvoie 409 « Ce pseudo est déjà pris » sans créer de compte. Les comptes créés avant n'ont pas de pseudo : l'appli leur propose « Choisis ton pseudo » à l'ouverture (`askForHandle`, suggestion tirée du nom, « Plus tard » possible). Le premier lancement (`dist/js/core/premier-lancement.js`) ajoute alors une étape « Ton pseudo » en tête, sinon son enregistrement serait refusé.

Vitrine de badges (migration `011_badge_showcase.sql`) : colonne `showcase` (3 clés au plus, `f:…`, `s:…`, `x:…`, sans doublon), gardée si elle n'est pas envoyée. Plus affichée depuis la refonte des badges (7 décembre 2026).

Serveur (`server/profile.cjs`, `server/http/profile-routes.cjs`) : visibilité `private` ou `friends` ; nom de 2 à 70 caractères ; pseudo saisi avec ou sans « @ », mis en minuscules ; pseudos réservés refusés (admin, support, modérateur, officiel, pokemon, tout ce qui commence par « myvault »…) ; un pseudo choisi peut être changé mais pas retiré ; pseudo déjà pris → 409 « Ce pseudo est déjà pris » (sans révéler à qui) ; avatar validé comme un identifiant du catalogue ; réponse jamais mise en cache par le navigateur. L'adresse e-mail n'est jamais dans le profil.

Combats et Aventure (migrations `012` et `013`) : retirés le 6 décembre 2026, tables supprimées par la migration `020_retrait_combats.sql`.

Pas de messagerie entre joueurs.

Tests : `scripts/test-auth.cjs` (profil par défaut privé, CSRF, pseudo invalide ou réservé, doublon entre deux comptes, isolation, effacement avec le compte).

## Amis

Migration `008_friends.sql`, à appliquer **avant** de publier le code qui l'utilise :

- `myvault.friendships` (demandeur, destinataire, `pending` ou `accepted`) : une seule demande par paire de comptes, quel que soit le sens ; `myvault.blocks` (qui bloque qui). Supprimées avec le compte (`ON DELETE CASCADE`).
- Sécurité par ligne forcée : chacun ne voit que les demandes qui le concernent ; seul le destinataire peut accepter ; une demande ne peut être créée qu'à son nom et « en attente » ; chacun ne voit que ses propres blocages.
- Les profils (nom, pseudo, avatar) deviennent visibles entre comptes liés par une demande ou une amitié, et des joueurs qu'on a bloqués. Les réglages de confidentialité et l'adresse e-mail ne sont jamais renvoyés.
- `myvault.find_player(pseudo)` : recherche par **pseudo exact** seulement (pas de liste), exécutée avec les droits de lecture du propriétaire ; ne trouve ni soi-même, ni un joueur qu'on a bloqué, ni un joueur qui nous a bloqués.

Serveur (`server/friends.cjs`, `server/http/friends-routes.cjs`), session et CSRF obligatoires, limites par heure et par compte (30 demandes, 120 réponses ou retraits, 60 blocages) :

- `request {handle}` : il faut avoir choisi son pseudo ; pseudo inconnu → 404 « Aucun joueur n'a ce pseudo » ; déjà amis ou demande déjà envoyée → 409 ; si l'autre avait déjà demandé, l'amitié est acceptée d'office. 300 liens et 50 demandes en attente au plus.
- `respond {id, accept}` : accepter ou refuser une demande reçue (le refus la supprime, l'autre n'est pas prévenu).
- `remove {id}` : retirer un ami ou annuler une demande envoyée.
- `block {id}` / `unblock {id}` : bloquer un joueur avec qui on a un lien (le lien est supprimé) ; il ne peut plus nous trouver ni nous demander en ami.

Tests : `scripts/test-friends.cjs` (44 contrôles, avec un propriétaire de base ni superutilisateur ni BYPASSRLS, comme chez alwaysdata).

### Collection d'un ami (migration 009)

`myvault.friend_collection(ami)` est la **seule** lecture de la collection d'un autre compte : elle ne rend la collection que si les deux comptes sont amis (demande acceptée) **et** que l'ami a choisi « Mes amis » ou « Mes amis et mon lien ». Elle s'exécute avec les droits de lecture du propriétaire (règle `backup_read` de la migration 004) ; la lecture directe des collections reste interdite au site.

`GET /api/friends/:id/collection` (session, 300 par heure) : 404 si vous n'êtes pas amis, 403 si sa collection est privée. Le serveur (`publicCollection`) ne renvoie que : cartes du catalogue regroupées par version avec leur quantité, classeurs (nom, icône, décor, cartes rangées, sans les places réservées), listes de souhaits (nom, cartes), et `showValue`. **Jamais** : prix d'achat, valeurs saisies, état, notes, provenance, dates, cartes manuelles, adresse e-mail ni réglages. La liste des amis indique seulement `shared` (collection ouverte ou non).

Le choix « Mes amis et mon lien » (`link`) a été retiré : le serveur n'accepte plus que `private` et `friends`, et un ancien `link` est lu comme `friends` (même effet). Les classeurs sont envoyés page par page (`pageSize`, `pageCount`, `slots` : case vide, `{cardId}` ou `{cardId, reserved: true}`), sans les identifiants internes des exemplaires.

Tests : `scripts/test-friends.cjs` (59 contrôles ; migrations 4 à 9 appliquées par un propriétaire ni superutilisateur ni BYPASSRLS, comme chez alwaysdata).

## Notifications sur le téléphone

Notification même appli fermée pour : un message ou une demande de message (et donc une proposition ou une réponse d'échange, qui passent par la conversation), un nouvel abonné, une réponse à ma publication, une @mention, un avis après un échange, un avis sur ma demande d'authentification. Les j'aime et la fin d'un vote restent dans la cloche seulement. Activées par le joueur, appareil par appareil (Paramètres → Notifications). Sur iPhone/iPad, Apple ne les permet que si DexVault est installé sur l'écran d'accueil (iOS 16.4 ou plus récent).

- **Sans bibliothèque externe** (`server/push.cjs`) : chiffrement du message pour un seul appareil (RFC 8291, `aes128gcm`) et signature VAPID (RFC 8292, ES256) avec le module `crypto` de Node.js. Le service de notification du navigateur (Google, Mozilla, Apple, Microsoft) ne voit qu'un message chiffré.
- **Adresses autorisées** : le serveur n'envoie qu'aux services de notification connus (`fcm.googleapis.com`, `push.services.mozilla.com`, `push.apple.com`, `notify.windows.com`, en HTTPS), jamais à une adresse quelconque.
- **Migration `010_push_subscriptions.sql`** : table `myvault.push_subscriptions` (adresse du service, clés publiques de l'appareil ; aucune donnée de collection), sécurité par ligne (chacun ne voit que ses appareils), 10 appareils au plus par compte, supprimée avec le compte. `push_targets(joueur)` ne rend les appareils d'un joueur qu'à un compte lié à lui par une demande ou une amitié. `forget_push_subscription` retire un appareil expiré (réponse 404/410) ou repris par un autre compte.
- **Routes** (session, CSRF, limites par heure) : `subscribe` (30), `unsubscribe` (60), `test` (10, message d'essai vers ses propres appareils). Sans clés sur le serveur : `key` renvoie `null` et `subscribe`/`test` répondent 503 « pas encore activées » ; le site fonctionne normalement.
- **Messages** : « ＋ Nouvel abonné — X s’est abonné à toi. » (ou « … en retour : vous vous suivez. »), « 💬 Nouvelle réponse », « @ Tu es mentionné », « ⭐ Nouvel avis », « 🔍 Avis sur ta demande » (`pushEvent`, `server/notifications.cjs`). Un appui ouvre la publication, la conversation, la demande d'authentification ou la page Notifications (`/?vue=notifications`). Les notifications d'une même publication ou d'une même demande se remplacent sur le téléphone (même `tag`).
- **Migration 036** : `event_push_targets(type, événement)` déduit le destinataire de l'événement que le compte connecté vient d'écrire (sa réponse, sa publication et ses @mentions, 5 au plus et seulement si le joueur mentionné peut la lire, son avis) : le site ne peut pas viser un joueur au hasard. Jamais soi-même, un joueur bloqué, suspendu ou hors des comptes d'essai. Depuis la migration 042 (audit M2, accord d'Evan du 10 décembre 2026), une @mention ne fait sonner le téléphone que d'un joueur qui suit l'auteur ; les autres la voient seulement dans la cloche.
- **Déconnexion** : l'appareil est désabonné avant de se déconnecter, pour que le compte suivant sur ce téléphone ne reçoive pas les notifications du précédent.
- **Clés** (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` dans `myvault.env`) : créées une seule fois **sur le serveur**. Sur le site d'essai, l'action « publier » de `deployment/beta.py` les ajoute elle-même si elles manquent (droits 640 gardés). Pour dexvault.fr, l'outil `configurer-notifications.py` est encore dans l'ancien dépôt MyVault. La clé privée ne quitte jamais le serveur ; relancer l'outil ne change rien. Les clés sont lues au redémarrage du site (publication suivante). Des clés illisibles désactivent les notifications sans empêcher le site de démarrer.

Ordre de mise en ligne : fusionner, appliquer la migration 10, créer les clés, publier.

Tests : `scripts/test-push.cjs` (44 contrôles : message déchiffré par un faux appareil, signature vérifiée, adresses refusées, demande/acceptation, non-amis exclus, abonnement expiré, appareil repris, suppression du compte, serveur sans clés) et `deployment/test-configurer-notifications.py` (ajout unique des clés, fichier en 600, clé privée jamais affichée).
