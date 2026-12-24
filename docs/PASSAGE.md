# Passage de DexVault sur dexvault.fr

Décision d'Evan (9 décembre 2026) : la nouvelle version remplace l'ancienne sur **dexvault.fr**, en gardant tous les comptes. Ce document dit comment, avec quels outils, et comment revenir en arrière. Il fait suite à l'audit du 9 décembre 2026 (bloquants B1, B2, B3 et B6).

**Rien ne se fait sur dexvault.fr sans l'accord explicite d'Evan, à chaque fois.**

## Les outils (B1)

Tout est dans ce dépôt, lancé à la main depuis GitHub → Actions, sur la branche `main` :

| Outil                                                                            | Ce qu'il fait                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Vrai site dexvault.fr » → `verifier`                                           | Lecture seule : bon site alwaysdata, bon dossier, réglages de `myvault.env` (noms seulement, jamais les valeurs secrètes), version en ligne, version de la base, migrations qui manquent, nombre de comptes.                                                                          |
| « Vrai site dexvault.fr » → `repeter`                                            | Répétition sur une copie privée de la vraie base, effacée ensuite : migrations, lignes avant/après, sans toucher au site (voir B3).                                                                                                                                                   |
| « Vrai site dexvault.fr » → `publier` + `PUBLIER_DEXVAULT`                       | Tests, puis : sauvegarde complète de la base, migrations manquantes **en une seule transaction**, nouveau code (l'ancien reste à côté), réglages manquants (`ACCES_DEVELOPPEMENT=*`, clés des notifications, adresse des signalements si donnée), redémarrage, vérification en HTTPS. |
| « Vrai site dexvault.fr » → `revenir` + `REVENIR_ET_PERDRE_LES_DONNEES_RECENTES` | Remet la base sauvegardée juste avant la dernière publication, puis l'ancien code, et redémarre.                                                                                                                                                                                      |
| « Sauvegarder la base » (chaque nuit)                                            | Copie de la base dans `~/sauvegardes-myvault/` sur le serveur ; la nuit seulement quand la variable du dépôt `DEXVAULT_EN_PRODUCTION` vaut `oui`.                                                                                                                                     |
| « Surveillance du site » (chaque heure)                                          | Ouvre une alerte « 🚨 DexVault ne répond plus » dans les Issues si le site ou sa base ne répondent pas ; chaque heure seulement avec `DEXVAULT_EN_PRODUCTION = oui`.                                                                                                                  |

Code : `deployment/production.py` (tests : `deployment/test-production.py`), `scripts/production-database.cjs` (SQL des migrations), `deployment/sauvegarder-base.py`, `deployment/surveiller.py`.

Garde-fous écrits dans le code : site alwaysdata 1106271 en Node.js avec l'adresse `dexvault.fr` et aucune adresse `beta.` ; dossier `/home/myvault/MyVault-comptes/myvault-app` dont `myvault.env` a `PUBLIC_ORIGIN=https://dexvault.fr` et `PGDATABASE=myvault_v2` ; le SQL refuse de tourner ailleurs que dans `myvault_v2` et sur une base en dessous de la version 19 ; jamais le dossier, la base ni les comptes du site d'essai.

Après une publication, le repère `.myvault-version` du serveur contient `dexvault-<commit>` : l'ancien outil « Publier MyVault » s'arrête tout seul s'il est lancé par erreur (il ne connaît pas ce commit).

L'appli Android reste fabriquée par l'ancien dépôt : elle ouvre dexvault.fr et n'a pas besoin d'être refaite pour le passage (le fichier `assetlinks.json` est servi par le site, d'après `myvault.env`).

### Secrets à créer (une fois, par Evan)

GitHub → dépôt DexVault → Settings → Environments → **New environment** « production », puis ces secrets (les mêmes valeurs que dans l'ancien dépôt) :

- `SSH_USER`, `SSH_PASSWORD` : accès SSH du compte alwaysdata `myvault` (ancien `MYVAULT_FTP_USER` / `MYVAULT_FTP_PASSWORD`) ;
- `PROD_PGUSER`, `PROD_PGPASSWORD` : propriétaire de la base `myvault_v2` (ancien `MYVAULT_BACKUP_PGUSER` / `MYVAULT_BACKUP_PGPASSWORD`) ;
- `ALWAYSDATA_API_TOKEN` : le même jeton que pour l'essai convient.

Conseillé : dans l'environnement « production », cocher « Required reviewers » avec son propre compte, pour qu'aucune publication ne parte sans un clic d'Evan.

## Le jour du passage

1. **Prévenir les joueurs** quelques jours avant (Combats et Aventure disparaissent, l'Espace Commu arrive).
2. Lancer `verifier` : tout doit être vert, les migrations à faire doivent aller de 020 à la dernière.
   Puis `repeter` (la veille) : la répétition sur la copie privée doit être verte.
3. Ancien dépôt : laisser tourner la sauvegarde de nuit jusqu'au passage.
4. Lancer `publier` avec `PUBLIER_DEXVAULT` (et l'adresse des signalements). Compter 5 à 10 minutes ; le site est coupé une minute environ.
5. Vérifier soi-même : connexion avec son compte, sa collection, l'Espace Commu.
6. Dans ce dépôt : Settings → Secrets and variables → Actions → **Variables** → `DEXVAULT_EN_PRODUCTION` = `oui` (sauvegarde de nuit et surveillance passent ici).
7. Dans l'ancien dépôt : désactiver « Publier MyVault », « Appliquer une migration », « Sauvegarder la base » et « Surveillance » (Actions → le workflow → ⋯ → Disable workflow).

## Revenir en arrière (B2)

- **Avant les migrations** (si la sauvegarde ou les migrations échouent) : rien n'a changé, le site tourne toujours sur l'ancienne version.
- **Juste après** (le site ne démarre pas, ou un gros problème dans l'heure) : lancer `revenir` avec `REVENIR_ET_PERDRE_LES_DONNEES_RECENTES`. La base revient **exactement** à la sauvegarde faite juste avant la publication, et l'ancien code revient. Tout ce que les joueurs ont fait entre-temps (cartes ajoutées, publications, messages, inscriptions) est **perdu** : à n'utiliser que dans les premières heures.
- **Plus tard** : on ne revient plus en arrière, on corrige et on publie une nouvelle version.
- Les 3 dernières sauvegardes « avant publication » restent dans `~/sauvegardes-myvault/` (dossier privé, hors du site), à côté de la sauvegarde de nuit.

## Répétition (B3)

Déjà faite en local le 9 décembre 2026 : une base de l'ancienne version (19) remplie par l'ancien code, puis toutes les migrations jusqu'à la dernière, sans erreur. Le 10 décembre, même essai avec un vrai PostgreSQL et un propriétaire ni superutilisateur ni BYPASSRLS (comme chez alwaysdata) : copie par `pg_dump` puis rechargement sans perte, migrations 020 à 040 en une transaction. Le 17 décembre, même essai local de la version 19 à la version 47, sans erreur.

**Répétition générale en local, 23 décembre 2026** (ancienne version `0085bd6` → version 49, rien touché sur alwaysdata) : même version de PostgreSQL (17.12), mêmes chemins, vrai SSH, les vraies commandes `verifier`, `repeter`, `publier` et `revenir`, 11 faux comptes créés par l'ancien site (dont une collection de 12 000 cartes, un compte suspendu, des amis, des messages, des publications).

- Passage : 7 secondes, dont 2 secondes de coupure ; collections, historiques et profils identiques, joueurs toujours connectés, anciens mots de passe acceptés, page restée ouverte pendant le passage toujours utilisable, ancienne appli installée mise à jour toute seule.
- Retour arrière : 3 secondes, base et code identiques à avant. Une erreur volontaire au milieu des migrations ne change rien au site.
- Corrigé à cette occasion : `revenir` retire le `ACCES_DEVELOPPEMENT=*` ajouté par `publier` (sinon l'ancien site s'ouvrait à tous) ; la fenêtre « Le nouveau DexVault » attend la fin de l'intro.
- Pas essayé : le vrai serveur alwaysdata, ses vrais e-mails, les cotes Cardmarket, un vrai iPhone et l'appli Android.

Sur la **vraie base**, avec l'accord d'Evan (10 décembre 2026) : « Vrai site dexvault.fr » → **`repeter`** (pas de mot de confirmation : le site et sa base ne changent pas). L'outil :

1. contrôle le site et le dossier comme `verifier` ;
2. crée par l'API alwaysdata une base vide `myvault_repetition` (note « Répétition du passage DexVault… »), que le site ne voit pas ;
3. sur le serveur, copie les deux schémas de `myvault_v2` dedans avec `pg_dump` (lecture seule de la vraie base ; les données passent par un tuyau, sans fichier, et ne quittent pas le serveur), en une transaction ;
4. compte les lignes de chaque table, applique les migrations manquantes (le même SQL que `publier`, réservé à `myvault_repetition`), compte de nouveau ;
5. efface la base de répétition, **même en cas d'erreur** ;
6. affiche seulement des nombres : durées, version avant → après, lignes par table, comptes sans date de naissance ou sans pseudo, demandes d'ami en attente devenues abonnements.

La répétition sur la vraie base du 10 décembre s'arrêtait à la version 40 : à relancer avant le passage pour essayer les migrations 041 à 051 (et les suivantes).

Elle échoue (en rouge) si une migration casse, si la copie n'arrive pas à la dernière version, si une table de comptes, collections, classeurs ou souhaits perd des lignes, ou si le propriétaire ne peut pas lire une table protégée en entier (la sauvegarde d'avant publication la perdrait). Comme elle recharge une copie faite par `pg_dump`, elle essaie aussi le chemin de `revenir`. À relancer la veille du passage : elle donne aussi la durée à prévoir.

## Réglages du vrai site (B6)

`verifier` les affiche. `publier` ajoute ce qui manque, sans rien modifier ni retirer :

- `ACCES_DEVELOPPEMENT=*` : l'Espace Commu, la messagerie et les profils ouverts à tous les comptes (sans lui, seulement à slaytthd) ; `revenir` le retire en remettant l'ancienne version ;
- `SIGNALEMENTS_EMAIL` : l'adresse qui reçoit les signalements (champ « signalements » du workflow) ;
- les clés des notifications sur le téléphone (`VAPID_…`), si elles manquent.

L'envoi d'e-mails (`SMTP_…`) doit déjà être réglé sur le vrai site : sans lui, ni mot de passe oublié, ni accord des parents.
