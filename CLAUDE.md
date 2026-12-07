# Consignes du projet DexVault

Lis d'abord `README.md` et `docs/ROADMAP.md`, puis la doc du sujet traité.

## Avec le propriétaire

- Evan n'est pas développeur : explique en français simple, tutoie-le, sans jargon, et dis ce qui change concrètement sur le site.
- Demande avant toute publication, toute opération sur une base en ligne, ou la suppression d'une fonctionnalité visible.
- Ne touche jamais à dexvault.fr ni à sa base depuis ce dépôt : le travail se montre sur beta.dexvault.fr.

## Nouvelle version

- Les écrans suivent la maquette validée (deux portes « Ma collection » / « Espace Commu », décors réalistes, tuiles en verre, mode nuit). Dans les textes visibles : « DexVault » et « Espace Commu », jamais « MyVault » ni « Réseau ».
- Le style (décor plein écran, verre, jour/nuit) est dans `dist/css/verre.css` : utilise ses variables `--ds-glass-…` pour tout nouvel écran.
- Pas de petits textes d'explication sur les écrans. Les confirmations s'affichent dans une petite fenêtre en haut qui disparaît seule ; les erreurs restent en rouge dans la page.
- Côté collection, n'ajoute rien qui n'existe pas déjà dans DexVault.

## Méthode

- Une étape à la fois, sur une branche `feature/<sujet>`, avec une pull request vers `main`.
- `dist/` est servi tel quel (pas de compilation). Après un changement de JS ou de CSS, augmente son `?v=` dans `server/collection.html` ou `dist/index.html`.
- `dist/css/clair-auto.css` et `sombre-auto.css` sont générés : relance `node scripts/themes.cjs`.
- Lance `npm test` (et `python3 deployment/test-beta.py` si tu touches au site d'essai). Dis ce qui n'a pas pu être testé.
- Mets la documentation à jour quand un fonctionnement change.

## Sécurité

- Aucun secret, identifiant, jeton, cookie, `.env` ou export d'utilisateurs dans le dépôt.
- Pas de données personnelles réelles dans les tests ni sur le site d'essai (faux joueurs seulement).
- Ne désactive jamais les contrôles de session, CSRF ou de validation pour simplifier un test.
