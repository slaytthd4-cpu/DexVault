> Journal d'origine (en anglais), conservé tel quel. Les chemins cités sont anciens : voir [LISEZ-MOI.md](LISEZ-MOI.md) pour l'organisation actuelle.

# MyVault

Static mobile-first Pokémon collection application.

## Catalogue

`python scripts/import-catalog.py` imports all set lists from the TCGdex French REST API into `dist/data/sets/` and builds `dist/data/catalog.json`. Existing set snapshots are reused; remove a snapshot to refresh that set. Pokémon Pocket is excluded from the displayed physical-card catalogue. Card names, local numbers, official totals and series membership are supplied by TCGdex. The current import contains 188 sets and 20,226 distinct card IDs. Catalogue coverage is not a guarantee that every printed promo or variant exists in the provider database.

## Images

`imageMap` in `dist/app.js` explicitly maps 20 recent extensions to Pokécardex codes from user-provided screenshots and verified public series pages, including MEG, ASC and MEW. Numeric local IDs are normalized to the Pokécardex scan path. Images are loaded on demand, with the corresponding TCGdex image as fallback and an explicit unavailable state if neither loads. No wrong-card substitution. The user supplied an email granting MyVault use of Pokécardex scans; underlying artwork rights remain with their owners. Sample MEG/1, MEW/199 and ASC/1 URLs returned images; this is not an exhaustive image audit. A supplemental audit on 2026-11-17 matched and verified 2,936 of the 2,941 cards without TCGdex image URLs across 74 sets. Explicit per-card overrides in `dist/data/scan-overrides.json` take priority, including promo/gallery numbering and the Raichu trainer-kit offset. Each added URL returned HTTP 200 with an image content type; sampled cards were visually checked. Images load from the Pokécardex CDN rather than being copied to this server. The final five records were resolved against user screenshots and Pokécardex references: Darkrai & Cresselia 99/102 and 100/102, Ouisticram 12/25, Taupiqueur d’Alola 33/40 and Passerouge 39/40. All 2,941 originally missing image references now have verified overrides. `card-corrections.json` persists corrected display names/numbers across import. Stable IDs are retained, including duplicate source records for Taupiqueur and Passerouge, to preserve holdings; their shared scan does not establish variant identity. See `scripts/scan-report.json`. Run `match-scans.py`, `verify-scans.py`, then `apply-scans.py` to rebuild the supplemental mappings. Catalogue reimports preserve overrides. Existing TCGdex URLs have not all been rechecked.

Card rarity, artist and available generic variants load on demand from TCGdex. Extra stamped, event and other detailed variants are not exhaustively modeled yet. Quick add uses `non précisée`; a detailed card sheet permits the provider's supported generic variants.

## Collection

Local storage key `myvault-v1` is preserved. Existing binders and wishes are preserved, as are earlier manual entries, which remain separate to avoid ambiguous automatic matches. New holdings use stable catalogue card IDs plus variant and binder. Export is available in the information dialog. No cloud account sync or prices yet. The scan button explains that photo recognition is not yet implemented. The Lists navigation item remains removed.

## Validation

`node --check dist/app.js`; catalogue unique IDs, referential integrity and zero import failures; browser QA of 151 search, card sheet, Pokécardex image, metadata, add to binder, wish and persistence after reload.

## Catalogue cleanup, 2026-11-17

Curated corrections normalize 499 labels from the previously matched Pokécardex references, including Niv.X and Zarbi forms. clean-catalog.py runs after imports and scan updates. Duplicate Passerouge 2018sm-fr-38 is aliased to 2018sm-fr-39; Ponchiot 38/40 is restored with a new stable ID so old Passerouge holdings never turn into Ponchiot. Two distinct Taupiqueur cards remain: Holographic / Spéléologue and Normal / Tête de Fer, confirmed by TCGdex detail records and Pokécardex's 2019 series forum (viewtopic.php?t=40572). The shared normal scan is suppressed on the holo entry pending a correct scan. Earlier zero-missing-image counts did not establish this edition distinction; one image remains unresolved.

Migration makes a localStorage backup before saving and preserves copy IDs, quantities, variants, binders and wishes; storage errors abort migration. Raw import snapshots remain intact. Checks: node scripts/test-catalog-cleanup.cjs; node --check dist/app.js. Existing image URLs and all variant metadata have not been exhaustively audited.

## Paged binders

Binders now support 9 or 12 pockets per page, added pages, rename/resize, tap-to-move and occupied-pocket swaps across pages. A slot can reference an existing holding or reserve a missing card without incrementing owned quantities. Existing unassigned holdings can be split one copy at a time into a slot; removing a slot unassigns its holding without deleting it. Existing binders migrate lazily with a local backup. Older multi-quantity records stay grouped and show their quantity. Generic variants are user-selected; metadata can add specific labels but does not exhaustively validate every finish. New actions roll back in-memory mutations if persistence fails.

Tests: node scripts/test-binders.cjs and node scripts/test-catalog-cleanup.cjs. Browser QA covered creating a 12-card binder, reserving a card, moving it, persistence after reload, converting to owned, switching to 9 pockets and moving across pages. No cloud account synchronization is introduced.

## Audit des images, 29 novembre 2026

Les 20 226 images affichées en grand ont été téléchargées et analysées (proportions, résolution, image vide, bas uni, bandes sombres sur les bords, puis vérification à l'œil sur des planches). Aucune image aux mauvaises proportions, trop petite ou vide. Sauvegarde privée des images dans le dépôt GitHub privé `slaytthd4-cpu/dexvault-images` (index.tsv, jamais public : les images restent à Pokécardex, TCGdex et The Pokémon Company).

21 cartes reçoivent un scan Pokécardex à la place de leur image TCGdex, dans `card-corrections.json` (`scanUrl` et `image: null`, pour que vignettes et vue en grand utilisent le scan) :

- image TCGdex coupée, bas noir : xyp-XY176 Festival des Champions, ecard2-132 Cube psy 01 (Pokécardex AQ 136), ecard2-H21 Cizayox (AQ 175), pl2-RT5 Motisma Lavage (RR 119), xyp-XY15 Cupcanaille, pl1-25 Papinox, pl3-17 Papilusion FB, ex11-38 Métamorph ;
- image TCGdex introuvable (404) : sv03-098 Polthégeist, swsh11-215 Stade en Ruines, bw7-109 Ronflex, ex13-93 Fossile racine, ex4-25 Carvanha de Team Aqua ;
- image TCGdex introuvable, 30ᵉ Anniversaire : Mew B/RGB (30C 191), Mew G/RGB (30C 190), Mew R/RGB (30C 189), retrouvés en comparant à des captures d'une autre appli fournies par le propriétaire ;
- vieille carte photographiée de travers sur fond sombre : ex4-12 Chartor de Team Magma, ecard2-8 Électrode, ex2-65 Caninos, ex2-19 Amonistar, ex2-8 Séléroc.

Codes Pokécardex trouvés pour ces extensions : PRXY (Promo XY), AQ (Aquapolis), RR (Rivaux Émergeants), PT (Platine), SV (Vainqueurs Suprêmes), DS (Espèces Delta), OBF, LOR, BCR, HP (Fantômes Holon), TMTA (Team Magma vs Team Aqua), SS (Tempête de sable). Les numéros spéciaux (H21, RT5, carte 132 d'Aquapolis) ne suivent pas la numérotation TCGdex : retrouvés en comparant le haut de l'image TCGdex à tous les scans de l'extension, puis vérifiés à l'œil. Chaque scan retenu a été contrôlé (bonne carte, proportions, pas de bas noir ni de bande sombre).

Non corrigée : Taupiqueur d'Alola Spéléologue (2019sm-fr-33), dont le seul scan Pokécardex est celui de la version Tête de Fer (voir plus haut). Les empreintes du scanner de ces cartes viennent encore des images TCGdex abîmées ; celle de Festival des Champions est ignorée (empreinte anormale).

## Cartes ajoutées hors TCGdex, 30 novembre 2026

TCGdex n'avait pas encore les promos Méga-Évolution les plus récentes (MEP s'y arrête à 110). Huit promos françaises scannées par Pokécardex sont ajoutées par `clean-catalog.py` depuis `cartes-ajoutees.json` : MEP 093 Pikachu (Championnats du Monde), 111 Maskadra, 112 Maganon, 113 Amovénus, 114 Ékaïser, 116 Otaria, 117 Kyogre, 118 Méga-Rayquaza-ex. Identifiants au format TCGdex (`mep-117`) : quand TCGdex ajoutera la carte, sa version remplace celle-ci sans changer d'identifiant, donc sans toucher aux collections. Rareté « Promo », version holographique ; illustrateur seulement quand il est lisible sur le scan. Pas de prix (pas de numéro Cardmarket) ni d'empreinte pour le scanner tant que TCGdex ne les a pas.

Ajoutées aussi à la demande du propriétaire, avec leur nom anglais et la mention « Version anglaise uniquement » (`editionLabel`) : dix promos que Pokécardex range dans MEP et SVP mais qui ne sont sorties qu'en anglais (MEP 028 et 120 Celebratory Fanfare, 115 Spritzee, 126 Wimpod, 131 Pokémon RUN Pikachu ; SVP 085 Pikachu with Grey Felt Hat, 102 Oddish, 213 Feraligatr, 214 Pikachu, 215 Toxtricity ex). Les 20 extensions récentes suivies par Pokécardex (MEG à DLR, MEW à BLK) n'ont aucune carte scannée absente du catalogue.

## Prix des promos ajoutées, 30 novembre 2026

15 des 18 promos ajoutées hors TCGdex sont reliées à leur produit Cardmarket dans `cardmarket-ids.json`, en comparant nom anglais et attaques dans la liste officielle (`products_singles_6.json`, extensions 6232 pour MEP et 5241 pour SVP). Pour MEP 111 à 114 et 117, Cardmarket a deux produits par carte (environ 10 € et 25 €) : le premier est retenu, ce que confirme Kyogre MEP 117 (prix moyen 11,80 €, identique à une autre appli consultée par le propriétaire). Sans prix, faute de produit certain : MEP 093 Pikachu (trois produits « Scrappy Spark » possibles, de 11 € à 136 €), MEP 120 Celebratory Fanfare (deux produits sans prix) et MEP 126 Wimpod (absent de Cardmarket).

## Contrôle de tous les liens Cardmarket, 23 décembre 2026

Chaque carte a été comparée à la liste officielle des produits (`products_singles_6.json`) par son nom et ses attaques en anglais, puis par sa place dans l'extension quand plusieurs versions se ressemblent (les produits d'une extension suivent l'ordre des cartes). 1 521 cartes sans lien en ont reçu un et 305 liens faux ont été corrigés. Il y a maintenant 20 203 cartes liées, contre 18 683.

- Aquapolis (`ecard2`) et L'appel des Légendes (`col1`) : les prix des versions holo ou brillantes (H1 à H32, SL1 à SL11) étaient échangés avec ceux des versions normales. Noctali 41 affichait plus de 1 000 €, le prix de la H29.
- Éclipse Cosmique : 12 cartes simples avaient le prix de leur illustration spéciale (237 à 248), et inversement.
- Promos XY : une trentaine de cartes étaient liées à des promos japonaises (extension Cardmarket 4159).
- Collection Zarbi (`exu`) : les lettres étaient décalées.
- Ailleurs : produits de decks, de cartes géantes, ou d'une autre carte du même nom (Dracaufeu-GX de Destinées Occultes 9 avait le prix du SV49, 409 € au lieu de 12 €).

Contre-vérification avec les prix américains (TCGplayer, par TCGdex) : sur 139 corrections de plus de 2 € comparables, 116 se rapprochent du prix américain. Les 23 autres ont été relues une par une, et celles qui n'étaient pas sûres n'ont pas été gardées.

Restent sans lien 41 cartes : surtout les versions « a » (impressions alternatives), quelques promos en plusieurs exemplaires impossibles à distinguer (Vent Tropical, Coupe Victoire, Évoli-GX SM233 et SM242) et des cartes absentes de Cardmarket. Pas de prix plutôt qu'un prix faux.

## 24 décembre 2026 : cartes japonaises

- 34 extensions et 4 080 cartes japonaises ajoutées (4 010 images, 3 991 cotes, 3 729 liens vers la carte française). Aucun identifiant français ne change.
- Le même jour, 160 extensions de plus avec les images de TCGplayer (accord écrit) : 14 778 cartes de 1996 à aujourd'hui. Total japonais : 194 extensions, 18 858 cartes. Les 70 images et 87 cotes qui manquaient aux 34 premières sont complétées ; aucun identifiant déjà publié ne change.
- Les 223 dernières cartes sans image prennent leur scan chez Pokécardex, chacune contrôlée à l'œil : plus aucune carte japonaise sans image.
- Produits Cardmarket rangés dans l'ordre inverse des numéros, corrigés d'après les prix : S2, S1a, S1H et S1W (`PRODUITS_ECHANGES` de `import-japonais-tcgplayer.py`).
- Trois paires de produits Cardmarket inversées chez TCGdex, corrigées : S11 047/048, SV8a 190/191, SV1a 027/028.
- Filtre « Type » réparé : depuis l'ajout des 18 promos le 30 novembre, `types.js` était décalé et presque toutes les cartes avaient le type d'une autre (Dracaufeu en Incolore). Les cartes ajoutées à la main portent maintenant leur type.
