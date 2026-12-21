# Appli Android DexVault — plan (à valider)

> Statut : **plan proposé le 27 novembre 2026, rien n'est encore codé.** Le compte développeur Google Play est en cours de validation d'identité.

## L'idée en une phrase

L'appli Android sera une **fenêtre plein écran sur https://dexvault.fr**, sans barre d'adresse : c'est le même site, emballé pour le Play Store. Google appelle ça une « Trusted Web Activity » (TWA) et fournit l'outil officiel pour la fabriquer (Bubblewrap).

DexVault est déjà prêt pour ça : il a son fichier d'installation (`dist/manifest.webmanifest`), son mode hors ligne (`dist/sw.js`), ses notifications et sa caméra. **Aucune réécriture.**

### Ce que ça donne

- Toutes les fonctionnalités du site marchent dans l'appli : comptes, classeurs, scanner (caméra), notifications, collection hors ligne.
- **Une mise à jour du site arrive aussitôt dans l'appli.** On ne repasse par le Play Store que pour changer l'icône, le nom ou la partie Android elle-même.
- Le site et l'iPhone ne changent pas (à part les nouvelles pages ci-dessous).
- Si l'appli est refusée ou retirée du Play Store, le site continue de tourner normalement.

### Pourquoi pas une « vraie » appli réécrite

Ce serait des mois de travail, deux versions à maintenir et un risque de différences avec le site. La TWA réutilise 100 % du code existant.

## Ce que Google exige avant d'accepter l'appli

Points vérifiés dans le projet :

1. **Suppression de compte — déjà en place dans l'appli.** Page « Compte » → « Supprimer mon compte » (mot de passe + case à cocher, `POST /api/auth/delete-account`, voir `docs/AUTHENTIFICATION.md`). Google demande en plus une **adresse web publique** qui explique comment supprimer son compte, lisible sans avoir l'appli : elle sera ajoutée avec la politique de confidentialité (étape 1).
2. **Politique de confidentialité — bloquant.** Une page publique est obligatoire (adresse donnée au Play Store). Elle n'existe pas encore.
3. **Propriété intellectuelle (Pokémon).** Google refuse les applis qui utilisent des marques ou des images sans autorisation. Une appli de suivi de collection reste tolérée en général, à condition de ne pas se présenter comme officielle. La mention « projet de fan, non affilié » existe déjà sur `dist/presentation.html`. Les **Combats** et l'**Aventure** (sprites et cris de Pokémon, règles du jeu vidéo) sont les plus exposés à un refus ou à un retrait plus tard.

## Étapes proposées (une à la fois, chacune dans sa propre pull request)

### Étape 1 — Politique de confidentialité et page « Supprimer son compte » (prête, texte à valider)

- `dist/confidentialite.html`, servie sur `/confidentialite` : données gardées (compte, profil, collection, abonnés, notifications, parties en test, compteurs de sécurité), cookies strictement nécessaires, services utilisés (alwaysdata, TCGdex, Pokécardex, Cardmarket, services de notifications), durées, droits, âge (13 ans et plus).
- `dist/supprimer-compte.html`, servie sur `/supprimer-compte` : le bouton existant pas à pas, ce qui est effacé, et une demande par e-mail si on ne peut plus se connecter (traitée sous 30 jours, à la main).
- Liens : pied de la présentation, sous la page de connexion, et Réglages → Confidentialité.
- Contact : `support@dexvault.fr` (redirection créée chez alwaysdata).
- Tests : `scripts/test-auth.cjs` (pages publiques sans compte) et `scripts/check-project.cjs` (fichiers des pages).
- **À valider par le propriétaire** : relecture du texte, et confirmation que les e-mails du site partent bien par alwaysdata (la page l'affirme).

### Étape 2 — Lien de confiance site ↔ appli (prête)

- `server/android.cjs` : nom de l'appli (`fr.dexvault.app`) et empreintes SHA-256 des certificats de signature (`ANDROID_FINGERPRINTS`). Rien de secret.
- `server/app.cjs` sert `/.well-known/assetlinks.json` (route dédiée : `express.static` refuse les dossiers cachés). **Tant que la liste des empreintes est vide, l'adresse répond 404** : sans effet sur le site.
- Empreinte de la clé d'envoi ajoutée le 27 novembre 2026 : l'APK fabriqué par GitHub s'ouvre sans barre d'adresse.
- `ANDROID_FINGERPRINTS` contient l'empreinte de la clé d'envoi **et** celle de la clé Google Play (ajoutée le 30 novembre 2026, Play Console → Test et publication → Intégrité de l'appli → Signature de l'appli). Le 1er décembre 2026, les autres empreintes de cette page (bouton « Copier toutes les empreintes de certificat » : clé en cours et clé précédente) ont été ajoutées, car l'appli installée depuis le Play Store affichait encore la barre d'adresse. En cas de doute, ajouter toutes les empreintes SHA-256 de cette page. Sans la seconde, l'appli installée depuis le Play Store afficherait une barre d'adresse en haut.
- Écran d'ouverture (21/12/2026) : `background_color` et `theme_color` de `dist/manifest.webmanifest` (et `backgroundColor`, `themeColor`, `navigationColor` de `android/twa-manifest.json`) sont le bleu nuit `#050a17` de l'introduction animée (`dist/css/intro.css`). Avec l'ancien blanc, l'appli installée affichait un écran blanc entre le lancement d'Android et l'intro sombre. Chrome ne relit ces couleurs que de temps en temps (mise à jour de l'appli installée, en général sous un ou deux jours) ; réinstaller l'appli les applique tout de suite. L'appli du Play Store, elle, ne les prendra qu'à sa prochaine fabrication.
- Icône adaptative : `dist/assets/dexvault-maskable-512.png` (même icône que l'appli, réduite au centre sur son fond flouté), déclarée `maskable` dans `dist/manifest.webmanifest`. Le « D » et son Éclat restent entiers dans les ronds, gouttes et carrés d'Android.
- Test : `scripts/test-android.cjs` (format, empreintes invalides refusées, 404 sans appli, réponse directe sans redirection, icône 512 × 512).
- **Nouveau logo** (27 novembre 2026, choisi par le propriétaire) : trois cartes en éventail, à la place de la Poké Ball (dessin de Nintendo, risque de refus sur Google Play). Changé partout : icône de l'appli, onglet, écran d'accueil, page de connexion.
- **Reste à surveiller** : les illustrations d'en-tête de l'appli (`dist/img/entetes/`) contiennent des décors en forme de Poké Ball. Elles sont moins exposées que l'icône, mais Google pourrait les signaler.

### Étape 3 — Fabriquer l'appli (prête, pas encore lancée)

**Ce qui est en place**

- `android/twa-manifest.json` : la configuration de l'appli pour Bubblewrap.
  - Nom `fr.dexvault.app`, couleurs, notifications activées.
  - Android 7 au minimum (`minSdkVersion` 24), exigé par la bibliothèque Android de Google.
  - Ouverture sur `/?source=android` : connecté, l'appli s'ouvre directement ; sans compte, sur la page de connexion (et non sur la présentation).
  - Icônes lues sur dexvault.fr : `dexvault-512.png`, `dexvault-maskable-512.png`, et `dexvault-monochrome-512.png` (nouveau logo du 21/12/2026 : ces adresses n'existeront sur dexvault.fr qu'après le passage de la nouvelle version). Cette dernière est une silhouette blanche, car Android n'affiche que la forme des icônes de notification.
- `android/package.json` et `package-lock.json` : Bubblewrap figé en version 1.27.0, installé seulement pendant la fabrication. `npm audit` signale des failles dans des dépendances qui servent à télécharger Java et le SDK Android ; la fabrication ne s'en sert pas (Java 17 et le SDK de GitHub sont fournis).
- La clé d'envoi et la fabrication de l'appli (outil `cle-android.py` et workflows « Créer la clé » / « Fabriquer l'appli ») sont encore dans l'ancien dépôt MyVault, avec la publication du vrai site. Elles reviendront ici au passage de la nouvelle version sur dexvault.fr.
- `.gitignore` : `android/projet/`, `android/cle/`, `*.jks` et `*.keystore` ne vont jamais dans Git.

**Pas encore essayé** : la fabrication complète ne peut tourner que sur GitHub (les serveurs Android de Google ne sont pas joignables depuis l'environnement de développement). La génération du projet Android par Bubblewrap a été vérifiée en local.

**Ordre des opérations**

1. Publier le site, pour que les nouvelles icônes soient en ligne.
2. Lancer « Créer la clé de l'appli Android ». Noter l'empreinte affichée.
3. Lancer « Fabriquer l'appli Android » avec `1.0.0`.
4. Dans la Play Console, créer l'appli, accepter la signature par Google Play et déposer le `.aab` en test fermé.
5. Recopier dans `server/android.cjs` l'empreinte de la clé d'envoi (étape 2) et celle de Google Play. Publier le site.

**Sauvegarde de la clé** : alwaysdata la sauvegarde avec le reste du compte. Par prudence, en garder une copie (dossier `~/android-dexvault/`, par FileZilla) sur une clé USB. Si elle est perdue, Google Play permet de la remplacer en contactant son support ; l'appli publiée n'est pas perdue.

### Améliorations de l'appli

- **Bouton et geste « retour » d'Android** (`dist/js/core/navigation.js`, objet `AndroidBack`). DexVault change de page sans changer d'adresse : sans aide, « retour » quittait l'appli depuis Statistiques, Doubles, un classeur… Désormais, tant qu'un retour est possible (même règle que le glissement depuis le bord gauche, fonction `backAction`), une entrée d'historique « de garde » est ajoutée ; « retour » la consomme et DexVault revient à la page ou à la rubrique précédente. Sur l'accueil, « retour » quitte l'appli comme avant. Les fenêtres (`dialog`) sont refermées par Chrome lui-même.
  - Actif seulement sur Android installé : adresse de démarrage `/?source=android` ou `document.referrer` en `android-app://fr.dexvault.app` (mémorisé pour la session, car la connexion fait perdre l'adresse de départ), ou Android en mode `standalone` (site installé depuis Chrome). Rien ne change dans un navigateur ni sur iPhone.
  - Côté site uniquement : pas besoin de refabriquer l'APK.

### Étape 4 — Fiche Play Store et test fermé

- Nom « DexVault », description courte et longue (sans « Pokémon » dans le nom ni l'icône, avec la mention « non affilié »), captures d'écran, image de présentation 1024 × 500.
- Questionnaires de la Play Console : classification du contenu, sécurité des données, public cible. Déclarer un public de 13 ans et plus (viser les enfants impose des règles bien plus strictes).
- **Test fermé : au moins 12 testeurs pendant 14 jours** (obligatoire pour un compte personnel), puis demande d'accès à la publication pour tous.

## Décisions du propriétaire (27 novembre 2026)

1. **Nom technique de l'appli : `fr.dexvault.app`.** Il ne pourra plus jamais changer. Il n'apparaît que dans l'adresse de la fiche Play Store et dans les réglages avancés d'Android.
2. **Combats et Aventure** : retirés de DexVault (décision du 6 décembre 2026).
3. **Adresse de contact** : une adresse sur dexvault.fr créée chez alwaysdata : `support@dexvault.fr`.

## Ce qui peut avancer pendant la validation du compte Google

Les étapes 1 à 3 ne dépendent pas du compte Google. Seule l'empreinte de la clé de Google (étape 2) s'ajoute une fois l'appli créée dans la Play Console.
