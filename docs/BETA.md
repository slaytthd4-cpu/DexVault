# Site d'essai beta.dexvault.fr

Le site d'essai sert à construire et montrer la nouvelle version de DexVault (deux portes « Ma collection » et « Espace Commu ») **sans toucher au vrai site**. Il est temporaire : on le supprimera quand la nouvelle version passera sur dexvault.fr. Le vrai site, lui, est encore publié et sauvegardé depuis l'ancien dépôt MyVault.

## Ce qui le sépare du vrai site

|                      | Vrai site                                   | Site d'essai                                                                                                                                   |
| -------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Adresse              | https://dexvault.fr                         | https://beta.dexvault.fr                                                                                                                       |
| Dossier alwaysdata   | `/home/myvault/MyVault-comptes/myvault-app` | `/home/myvault/beta-dexvault/myvault-app`                                                                                                      |
| Base PostgreSQL      | `myvault_v2`                                | `myvault_beta`                                                                                                                                 |
| Compte du site       | `myvault_authapp`                           | `myvault_betaapp`                                                                                                                              |
| Joueurs              | les vrais comptes                           | ceux qui s'y inscrivent (les 7 faux joueurs `@…faux-joueur.invalid` ont été retirés le 14/12/2026 ; action « faux-joueurs » pour les remettre) |
| Moteurs de recherche | référencé                                   | caché (`X-Robots-Tag: noindex`, `robots.txt` qui interdit tout)                                                                                |

Aucune donnée du vrai site n'est copiée dans l'essai. `deployment/beta.py` vérifie au démarrage que ses cibles ne recoupent pas celles de la production, ne vise que le site alwaysdata dont **toutes** les adresses commencent par `beta.`, et le SQL refuse lui-même de tourner ailleurs que dans `myvault_beta`.

## Lancer

Dans GitHub : **Actions → « Site d'essai beta.dexvault.fr (manuel) » → Run workflow**, en laissant « Use workflow from » sur `main`, puis choisir :

- **installer** : première mise en route. Passe le site alwaysdata de l'essai en Node.js 22, crée les comptes PostgreSQL `myvault_beta` (propriétaire) et `myvault_betaapp` (site) et la base `myvault_beta`, donne au site le droit de s'y connecter, écrit `myvault.env`, installe le schéma et le catalogue, rétablit les droits précis du site (alwaysdata les remplace par une lecture de tout quand il ouvre la connexion), ajoute les faux joueurs, envoie le code puis vérifie que https://beta.dexvault.fr répond. Rejouable : ce qui existe déjà est gardé, la base n'est installée qu'une fois.
- **publier** : envoie le code de la branche choisie et redémarre l'essai. C'est l'action de tous les jours pendant le chantier. Si `myvault.env` n'a pas encore les clés des notifications sur le téléphone, elles y sont créées sur le serveur (une seule fois, la clé privée n'est jamais affichée).
- **faux-joueurs** : remet les comptes fictifs, leurs publications, six annonces du Marché et quatre demandes d'authentification avec leurs votes et avis (sans doublon).
- **supprimer-faux-joueurs** : retire les comptes fictifs (`@…faux-joueur.invalid` sans mot de passe) et tout ce qui leur appartient (publications, réponses, J'aime, annonces, échanges, demandes d'authentification, messages et conversations avec eux, abonnements), compte par compte comme « Supprimer mon compte ». Les vrais comptes gardent leur collection et leurs propres publications. Rejouable ; « faux-joueurs » les remet. Fait le 14/12/2026 à la demande d'Evan.
- **compte-demo** : remplit le compte de l'essai indiqué dans « compte » (nom affiché ou pseudo, `Test` par défaut) pour voir les écrans avec du contenu : 4 classeurs avec couvertures et cases réservées, cartes à ranger avec doublons, une liste de souhaits, une courbe de valeur sur 30 jours, 3 publications (dont un sondage), les faux joueurs en abonnés avec J'aime, réponses et votes, des messages (conversations avec Léa, Noah et Jade, deux demandes de Sam et Kev ; Léa, Jade et Tom toujours « En ligne », Noah vu il y a 2 h ; Léa a mis ❤️ sur un message). Ajoute sans rien effacer, une seule fois ; refuse si aucun ou plusieurs comptes portent ce nom.
- **mot-de-passe** : remet un mot de passe au compte indiqué dans « compte » (nom affiché ou pseudo) quand son propriétaire l'a perdu, puisque l'essai n'envoie pas d'e-mails. On donne dans « empreinte » seulement l'empreinte du nouveau mot de passe, calculée sur son ordinateur avec `node -e 'require("./server/security.cjs").hashPassword(process.argv[1]).then(console.log)' 'LeMotDePasse'` : le mot de passe lui-même ne passe jamais par GitHub. Le compte est déconnecté partout, les compteurs de tentatives de connexion sont remis à zéro, et le journal affiche son adresse e-mail masquée (première lettre et domaine, par exemple « t***@gmail.com »). Refuse si aucun ou plusieurs comptes portent ce nom, et les faux joueurs.
- **pieces** : ajoute au compte indiqué dans « compte » (nom affiché ou pseudo) le nombre d’éclats (la monnaie) donné dans « pieces » (1 à 100 000, 10 000 par défaut), pour essayer la Boutique. Le journal affiche le nouveau solde. Refuse si aucun ou plusieurs comptes portent ce nom, et les faux joueurs.
- **decors-legendaires** : offre au compte indiqué dans « compte » (nom affiché ou pseudo) les décors légendaires, normalement gagnés aux niveaux 20 à 100, pour les voir dans Personnaliser. Le niveau, l’XP et les éclats ne changent pas. Refuse si aucun ou plusieurs comptes portent ce nom, et les faux joueurs.
- **voir-themes** : montre dans le journal ce que « retirer-themes » enlèverait au compte, sans rien changer.
- **retirer-themes** : retire au compte indiqué dans « compte » les thèmes gagnés avec des boosters achetés dans la Boutique, pour refaire les ouvertures. Garde les thèmes offerts (bienvenue, niveaux), les boosters fermés, le solde d’éclats et l’historique des achats ; si le thème porté est retiré, le compte revient au thème DexVault. Le journal affiche ce qui a été retiré et ce qui reste.
- **diagnostic** : si l'essai ne répond pas, affiche sans rien modifier la configuration du site alwaysdata, la version de Node, les fichiers présents, un essai de démarrage sur un port local et la fin du journal du site. Le contenu de `myvault.env` n'est jamais affiché, seulement le nom de ses réglages.

Le champ « branche » choisit le code envoyé (`main` par défaut, ou une branche `feature/…` en cours). Pour aller vite, la publication ne relance pas les tests : ils tournent déjà dans « Tests DexVault » sur chaque pull request et sur `main` (une branche `feature/…` sans pull request part donc sans tests). Sur l'essai, les nouveautés en cours (Espace Commu, messagerie, profils) sont ouvertes à tous les comptes (`ACCES_DEVELOPPEMENT=*`).

## Secrets et mots de passe

Le workflow lit trois secrets dans l'environnement GitHub **beta** (Settings → Environments → beta) :

| Secret                 | Valeur                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| `SSH_USER`             | Identifiant SSH alwaysdata (Accès distant → SSH)                                               |
| `SSH_PASSWORD`         | Son mot de passe                                                                               |
| `ALWAYSDATA_API_TOKEN` | Jeton API alwaysdata (Profil → Jetons d'API) : crée les comptes, la base, et redémarre l'essai |

Avant d'envoyer le mot de passe SSH, l'outil vérifie l'empreinte ED25519 du serveur relevée dans alwaysdata.

Les mots de passe de l'essai sont tirés au hasard pendant l'installation et ne sont jamais affichés :

- celui du site est dans `beta-dexvault/myvault-app/myvault.env` (droits 640 : l'utilisateur SSH de l'essai n'est pas celui qui fait tourner le site, ils partagent le groupe du compte), encodé comme en production (`PGPASSWORD_B64`), avec un `AUTH_SECRET` propre à l'essai ;
- celui du propriétaire de la base est dans `~/admin-beta/proprietaire.env` (dossier 700, hors de tout site). Il sert aux mises à jour de la base de l'essai.

## Renouveler les secrets de l'essai

Action **renouveler-secrets** (créée après l'intrusion chez alwaysdata des 15 et 16 décembre 2026) :

- tire de nouveaux mots de passe pour `myvault_beta` et `myvault_betaapp` et les donne à alwaysdata par l'API ;
- réécrit `myvault.env` (nouveau `PGPASSWORD_B64`, nouvelle `AUTH_SECRET`) et `~/admin-beta/proprietaire.env`, sans toucher aux autres lignes ; une copie des anciens fichiers reste dans `~/admin-beta/*.avant-renouvellement` (droits 600) ;
- retire les clés des notifications, puis publie comme « publier » : la publication en crée de nouvelles et redémarre le site.

Rien n'est affiché. Effets : une page ouverte avant le changement dit une fois « La page a expiré » (il suffit de la recharger) ; les téléphones abonnés aux notifications se réabonnent seuls avec les nouvelles clés à la prochaine ouverture de DexVault (`Push.renew`, `dist/js/core/push.js`).

Les mots de passe SSH et le jeton API restent à changer par le propriétaire dans l'administration alwaysdata, puis à recoller dans les secrets GitHub ci-dessus.

## Si alwaysdata refuse une étape

- **Passage en Node.js refusé** : dans l'administration alwaysdata, **Web → Sites → beta.dexvault.fr → Modifier**, type **Node.js**, version 22, commande `node --env-file=/home/myvault/beta-dexvault/myvault-app/myvault.env /home/myvault/beta-dexvault/myvault-app/server/start.cjs`, répertoire de travail `/home/myvault/beta-dexvault/myvault-app`. Puis relancer « installer ».
- **« L'utilisateur PostgreSQL … existe déjà mais son mot de passe n'est pas sur le serveur »** : supprimer cet utilisateur dans **Bases de données → PostgreSQL → Utilisateurs**, puis relancer.
- **Repartir de zéro** : supprimer la base `myvault_beta` dans l'administration, puis relancer « installer » (les comptes sont gardés).

## Tests

- `node scripts/test-beta.cjs` (dans `npm test`) : installation complète dans une base vide avec un propriétaire sans super-pouvoirs, refus hors de `myvault_beta` ou sur une base déjà installée, faux joueurs écrits malgré la sécurité par ligne, sans doublon ; compte de démonstration rempli une seule fois, sans effacer l'existant, et refusé pour un nom inconnu.
- `python3 deployment/test-beta.py` : garde-fous contre la production, contenu de `myvault.env`, installation du code dans un dossier temporaire sans toucher à `myvault.env`.
- `scripts/test-referencement.cjs` : l'essai est caché des moteurs, le vrai site non.
