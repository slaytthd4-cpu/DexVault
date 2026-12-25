# Catalogue MyVault

Ce dossier contient tout ce qui sert à **fabriquer** `dist/data/catalog.json`, le seul fichier du catalogue lu par l'application. Rien ici n'est publié sur le site.

| Chemin                        | Rôle                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------- |
| `sets/`                       | Copies brutes de chaque extension téléchargées depuis l'API TCGdex (français)           |
| `card-corrections.json`       | Corrections de noms, numéros et libellés appliquées à chaque import                     |
| `scan-overrides.json`         | Scan Pokécardex vérifié pour les cartes sans image TCGdex                               |
| `japonais.json`               | Extensions et cartes japonaises, produit par `import-japonais.py`                       |
| `japonais-tcgplayer.json`     | Les autres extensions japonaises, produit par `import-japonais-tcgplayer.py`            |
| `japonais-pokecardex.json`    | Scan Pokécardex des 223 cartes japonaises absentes de TCGdex et de TCGplayer            |
| `cartes-ajoutees.json`        | Cartes pas encore chez TCGdex, ajoutées avec leur scan Pokécardex et leur type (`type`) |
| `cartes-ignorees.json`        | Cartes écartées volontairement : la veille hebdomadaire ne les signale plus             |
| `scans/`                      | Fichiers de travail de la recherche des scans (correspondances, vérifications, rapport) |
| `catalog-cleanup-report.json` | Rapport du dernier nettoyage                                                            |
| `HISTORIQUE.md`               | Journal des décisions prises sur le catalogue (Passerouge/Ponchiot, Taupiqueur, scans…) |

## Reconstruire le catalogue

1. `python3 catalogue/import-catalog.py` : réutilise les copies de `sets/` (supprimer une copie pour rafraîchir une extension), applique les corrections et les scans, puis lance `clean-catalog.py`. Nécessite un accès à `api.tcgdex.net`.
2. `npm test` : vérifie les identifiants, les comptes par extension et les corrections.
3. `npm run db:seed` : régénère l'import SQL `database/seeds/002_catalog.sql`.

Les identifiants de cartes ne doivent jamais changer : les collections des comptes y font référence. Une carte fusionnée passe par `aliases` dans `clean-catalog.py`.

## Prix Cardmarket

Les cotes viennent uniquement du fichier officiel quotidien de Cardmarket (`price_guide_6.json`), téléchargé par le serveur (`server/http/prices.cjs`). Ce fichier identifie les cartes par leur numéro de produit Cardmarket : `python3 catalogue/import-cardmarket-ids.py` établit une fois la correspondance carte → produit (via TCGdex) dans `cardmarket-ids.json` et ajoute le champ `cm` aux cartes de `catalog.json`. `clean-catalog.py` réapplique ces numéros à chaque import ; relancer le script après l'ajout de nouvelles extensions (seules les cartes manquantes sont demandées).

TCGdex donne parfois à toutes les versions d'une carte (normale, illustration alternative, rare secrète…) le produit de la version normale. Le script corrige avec la liste officielle des produits Cardmarket : chaque version reçoit son propre produit, dans l'ordre des numéros. En cas de doute, la version n'a pas de prix plutôt qu'un prix faux, et un produit ne sert jamais à deux cartes (vérifié par `scripts/test-prices.cjs`). Enfin, le nom anglais de chaque carte (TCGdex) est comparé au nom du produit lié (`check_names`) : s'ils ne correspondent pas, le lien est retiré (146 liens faux retirés en novembre 2026, par exemple un Mewtwo lié à un « Mew » à 5 550 €, ou l'extension Team Magma contre Team Aqua décalée). Les cartes marquées `null` dans `cardmarket-ids.json` ne sont plus redemandées.

`python3 catalogue/verifier-cardmarket.py` contrôle ensuite tous les liens (lecture seule) : nom et attaques en anglais contre la liste officielle. À lancer après chaque ajout d'extension. 20 203 cartes sur 20 244 sont liées depuis le contrôle du 23 décembre 2026 (voir `HISTORIQUE.md`).

## Illustrateurs

`python3 catalogue/import-illustrators.py` régénère `dist/data/illustrators.json` depuis TCGdex : la liste des illustrateurs, puis les cartes de chacun. Les variantes d'un même nom sont regroupées (majuscules, espaces, ponctuation, voir `CORRECTIONS_SOURCE`) et seules les cartes du catalogue sont gardées. À relancer après une mise à jour du catalogue, puis `npm test`.

## Rechercher de nouveaux scans

`match-scans.py`, puis `verify-scans.py`, puis `apply-scans.py`. Attention : `verify-scans.py` lit aussi un ancien fichier de travail à un chemin propre à l'ancien environnement (`/workspace/scratch/...`) ; il l'ignore s'il n'existe pas.

## Empreintes du scanner

`node catalogue/build-card-hashes.cjs` (derrière un proxy : `NODE_USE_ENV_PROXY=1`) calcule l'empreinte visuelle de chaque carte et l'écrit dans `dist/data/card-hashes.json` : depuis la petite image TCGdex (la grande si la petite manque), sinon depuis le scan Pokécardex (`scanUrl` ; ces cartes sont listées dans `fromScan`). Une carte dont l'image TCGdex a été écartée (`image: null` dans `card-corrections.json`) voit son empreinte refaite depuis son scan. Il faut aussi un accès à `pokecardex-scans.b-cdn.net` et, derrière le proxy, `NODE_EXTRA_CA_CERTS`. Le calcul se fait dans Chromium (Playwright) avec `dist/js/scanner/card-hash.js`, exactement comme sur le téléphone. Les empreintes déjà calculées sont gardées : relancer après l'ajout d'extensions. Les codes d'extension (« WHT », champ `abbr` des extensions) viennent de `abbreviation.official` dans les copies TCGdex de `sets/`.

## Cartes japonaises

`python3 catalogue/import-japonais.py` lit les extensions japonaises de TCGdex et la liste officielle des produits Cardmarket, puis écrit `japonais.json` : nom français, nom japonais, rareté, type, cote (`cm`) et carte française correspondante (`fr`, même carte et même illustrateur). `clean-catalog.py` ajoute ensuite ces cartes à la fin de `dist/data/catalog.json` (`japonais.py`), sans toucher aux françaises.

Pour ajouter une extension japonaise :

1. ajouter son code et son nom dans `NOMS` (`import-japonais.py`) ; ne prendre que des extensions dont on a le droit d'utiliser les images ;
2. lancer `import-japonais.py`, puis `clean-catalog.py` ;
3. calculer les empreintes du scanner (`build-card-hashes.cjs`) ;
4. lancer `npm test` (`scripts/test-japonais.cjs` contrôle les identifiants, les noms, les cotes et les liens).

`PRODUITS_ECHANGES` corrige trois paires de cartes dont TCGdex inverse les produits.

### Extensions avec les images de TCGplayer

TCGdex n'a les images que de 34 extensions. TCGplayer a autorisé par écrit, gratuitement et sans condition, l'usage de ses images de cartes japonaises à l'unité (réponse reçue et vérifiée par le propriétaire le 24 décembre 2026). `python3 catalogue/import-japonais-tcgplayer.py` écrit `japonais-tcgplayer.json` et met à jour `dist/data/catalog.json` : 160 extensions de 1996 à aujourd'hui, 14 778 cartes, et les images ou cotes qui manquaient aux 34 premières (`complements`). `--cache dossier` garde les réponses pour relancer vite.

- **Image** : champ `tcg` (numéro de produit TCGplayer), affiché depuis `tcgplayer-cdn.tcgplayer.com` par `cardImage()` (`dist/js/catalog/images.js`). Les 223 cartes qu'aucun des deux n'a (surtout les Collections HeartGold et SoulSilver) prennent leur scan chez Pokécardex : `japonais-pokecardex.json` donne le code de l'extension et le numéro chez eux (champ `scanUrl`, adresse `sets_jp/`). Il ne reste aucune carte japonaise sans image.
- **Cote** : chaque carte est reliée au produit Cardmarket de même nom et mêmes attaques dans la bonne extension. Contrôlé sur 5 900 cartes que TCGdex relie aussi (99,8 % identiques) et en comparant les prix des deux sites. 7 cartes restent sans cote.
- **Nom japonais et illustrateur** : TCGdex quand sa fiche est fiable, sinon un nom déjà connu ailleurs. 1 146 cartes (surtout des Dresseurs anciens) n'ont pas de nom japonais. Les anciennes extensions sans illustrateur chez TCGdex y ont des noms traduits par une machine : ils sont ignorés.
- **Nom français** : celui des cartes françaises ; pour les cartes jamais sorties en français, composé (« Herbizarre obscur ») ou traduit dans `NOMS`.
- **Version française** : même carte et même illustrateur ; si l'illustrateur est inconnu, même illustration d'après les empreintes du scanner. Il faut donc lancer l'import, `build-card-hashes.cjs`, puis l'import une deuxième fois.
- **Numéros** : les extensions sans numéro imprimé (Diamant et Perle, neo, premières éditions) suivent l'ordre de Cardmarket ou de TCGdex. Un identifiant publié ne change plus : vérifier le résultat avec `git diff` avant de publier un nouvel import.

Pas encore importés : decks, promos et petits produits.

## Produits scellés

`python3 catalogue/import-scelle.py` fabrique `dist/data/scelle.json` (rubrique « Scellé ») à partir de la liste officielle Cardmarket `products_nonsingles_6.json`. La série vient du numéro d'extension Cardmarket des cartes ; les coffrets vendus hors série vont dans un groupe à part. Les noms sont en anglais chez Cardmarket : chaque nom est traduit par une des `REGLES` du script, et les Pokémon avec les cartes du catalogue. Un nom que le script ne reconnaît pas en entier est écarté (497 le 24 décembre 2026 ; `--ignores` les affiche). Quelques anciens decks gardent leur nom anglais, faute de nom français sûr.

À relancer quand une série sort, après l'import des cartes et de leurs numéros Cardmarket. L'identifiant d'un produit (`sc-` + numéro Cardmarket) est enregistré dans les collections : il ne change jamais et un produit déjà publié n'est pas retiré. Contrôle : `node scripts/test-scelle.cjs`.

**Photos** : TCGplayer a autorisé par écrit, gratuitement et sans condition, l'usage de ses photos de produits scellés, anglais et japonais (réponse reçue par le propriétaire le 25 décembre 2026). `python3 catalogue/photos-scelle.py` (juste après `import-scelle.py`, avec le même `--cache`) écrit dans chaque produit son numéro TCGplayer (`tcg`). Un produit n'est relié que si la série, le type exact et les Pokémon nommés concordent, et si la photo est bien en ligne ; sinon il garde son dessin. Les cas que les noms ne départagent pas ont été vérifiés à l'œil et sont dans `MAIN`. `--details` affiche tous les liens : regarder ceux des nouveaux produits.

## Veille des nouvelles cartes

Chaque lundi, `.github/workflows/veille-cartes.yml` lance `deployment/veille-cartes.py` (lecture seule) : extensions et cartes présentes chez TCGdex mais pas dans `sets/`, et scans Pokécardex à un numéro absent du catalogue (extensions de `dist/js/catalog/images.js` et promos MEP, SVP, MEE, SVE, jusqu'à 30 numéros après le dernier connu). En cas de nouveauté, une alerte « 🆕 Nouvelles cartes à ajouter » est ouverte dans les Issues (e-mail de GitHub), mise à jour si la liste change, fermée quand le catalogue est à jour. Rien n'est ajouté automatiquement : chaque carte est vérifiée puis ajoutée (rafraîchir l'extension dans `sets/` et relancer `import-catalog.py`, ou `cartes-ajoutees.json` si TCGdex ne l'a pas). Une carte écartée volontairement va dans `cartes-ignorees.json`. Test : `python3 deployment/test-veille-cartes.py` (aussi dans la CI). Lancement à la main : Actions → « Veille des nouvelles cartes » → Run workflow.
