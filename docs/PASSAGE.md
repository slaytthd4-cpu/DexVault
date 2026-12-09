# Passage de DexVault sur dexvault.fr

Décision d'Evan (9 décembre 2026) : la nouvelle version remplace l'ancienne sur **dexvault.fr**, en gardant tous les comptes. Ce document dit comment, avec quels outils, et comment revenir en arrière. Il fait suite à l'audit du 9 décembre 2026 (bloquants B1, B2, B3 et B6).

**Rien ne se fait sur dexvault.fr sans l'accord explicite d'Evan, à chaque fois.**

## Les outils (B1)

Tout est dans ce dépôt, lancé à la main depuis GitHub → Actions, sur la branche `main` :

| Outil                                                                            | Ce qu'il fait                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « Vrai site dexvault.fr » → `verifier`                                           | Lecture seule : bon site alwaysdata, bon dossier, réglages de `myvault.env` (noms seulement, jamais les valeurs secrètes), version en ligne, version de la base, migrations qui manquent, nombre de comptes.                                                                          |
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

Déjà faite en local le 9 décembre 2026 : une base de l'ancienne version (19) remplie par l'ancien code, puis toutes les migrations jusqu'à la dernière, sans erreur. Reste conseillé : la même chose sur une **copie privée de la vraie base**, sur le serveur, jamais sur le site d'essai, avec l'accord d'Evan.

## Réglages du vrai site (B6)

`verifier` les affiche. `publier` ajoute ce qui manque, sans rien modifier ni retirer :

- `ACCES_DEVELOPPEMENT=*` : l'Espace Commu, la messagerie et les profils ouverts à tous les comptes (sans lui, seulement à slaytthd) ;
- `SIGNALEMENTS_EMAIL` : l'adresse qui reçoit les signalements (champ « signalements » du workflow) ;
- les clés des notifications sur le téléphone (`VAPID_…`), si elles manquent.

L'envoi d'e-mails (`SMTP_…`) doit déjà être réglé sur le vrai site : sans lui, ni mot de passe oublié, ni accord des parents.
