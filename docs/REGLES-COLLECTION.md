# MyVault — règles de référence de la collection

Version 1 — 17 novembre 2026.

Statut : règles retenues pour le développement des comptes et de la base de données. Ce document décrit le fonctionnement cible ; il ne signifie pas que toutes ces règles sont déjà appliquées par le prototype local. Les écarts connus sont indiqués à la fin.

## 1. Catalogue et cartes

- Le catalogue est commun à tous les comptes et indépendant des collections personnelles.
- Le catalogue contient les cartes physiques françaises et, depuis le 24 décembre 2026, des cartes japonaises (décision du propriétaire). Une carte japonaise est une autre référence que la carte française : son propre identifiant (`ja-…`), sa propre extension et sa propre cote. Pokémon Pocket et les autres langues restent hors périmètre.
- Une référence de carte a un identifiant stable. Son extension et son numéro servent à la présenter, mais ne suffisent pas à identifier toutes les éditions.
- Un changement de nom, de logo ou de scan ne change pas la carte possédée. Une fusion de doublons nécessite une correspondance explicite entre anciens et nouveaux identifiants.
- Une image absente n'empêche pas de posséder une carte. On ne remplace jamais son scan par celui d'une autre édition.
- Les extensions suivent les blocs et l'ordre déjà retenus ; les cartes d'une extension sont triées par numéro croissant. Le rangement des classeurs reste personnel.

## 2. Exemplaires et quantités

**Une carte du catalogue est une référence ; un exemplaire est une carte physique possédée.**

- Chaque exemplaire a son propre identifiant, son propriétaire, sa référence de carte, sa variante et son état.
- Trois exemplaires identiques représentent trois objets distincts. L'interface peut les regrouper et afficher « ×3 », mais leur quantité est calculée à partir des exemplaires, jamais enregistrée une seconde fois comme un total indépendant.
- Ajouter une quantité N crée N exemplaires. N doit être un entier strictement positif. L'interface présente le nombre avant validation.
- Un exemplaire appartient à un seul compte. Il est soit non rangé, soit placé dans un seul emplacement d'un seul classeur de ce compte.
- Une carte possédée reste dans « Mes cartes » même lorsqu'elle n'est dans aucun classeur.
- La langue vient de la carte choisie (française ou japonaise) ; il n'y a pas de choix de langue à faire lors de l'ajout. Les deux se mélangent dans la collection, les classeurs, les souhaits et la valeur.

Exemple : deux Bulbizarre normaux et un reverse donnent trois exemplaires, une référence de carte possédée et deux variantes renseignées.

**Produits scellés** (depuis le 24 décembre 2026, décision du propriétaire) : boosters, displays et coffrets sont suivis à part, avec une quantité, un état (scellé, boîte abîmée, ouvert), une langue et un prix payé facultatif. Ils ne se rangent pas dans un classeur et ne comptent pas comme des cartes. Leur valeur est comptée et affichée à part de celle des cartes ; un produit ouvert ne vaut plus rien dans ce total.

## 3. Variantes et état

- La variante décrit l'édition réellement possédée : normale, holographique, reverse ou une variante spéciale identifiée pour cette référence.
- « Non précisée » est la valeur par défaut si l'utilisateur ne choisit pas ou si les données sont insuffisantes. Elle n'est jamais assimilée à « Normale ».
- L'interface ne propose comme confirmées que les variantes documentées pour cette carte. L'absence de métadonnées n'est pas une preuve qu'une variante existe ou n'existe pas.
- Une édition spéciale et une finition peuvent se combiner : par exemple première édition + holographique. Elles doivent être décrites par une combinaison identifiée, pas par deux options mutuellement exclusives ou un nom déduit du scan.
- Si l'édition n'est pas documentée, l'exemplaire peut rester « Non précisée », accompagné d'une note facultative. Il ne compte pas comme variante confirmée.
- Modifier la variante ou l'état d'un exemplaire ne modifie ni sa quantité ni sa place. L'identité de sa carte du catalogue ne change pas au moyen de ce formulaire.
- Les états proposés sont : « Non renseigné », « Comme neuve », « Très bon état », « Bon état », « Jouée », « Abîmée ». Ils décrivent l'appréciation du propriétaire et ne constituent pas une note de gradation certifiée.
- Deux exemplaires de la même carte peuvent avoir une variante et un état différents.

## 4. Classeurs, pages et emplacements

- Un classeur possède un nom, un format de 9 ou 12 emplacements par page et au moins une page.
- Un emplacement est exactement dans l'un de ces états : vide, occupé par un exemplaire, réservé pour une carte manquante.
- **Un emplacement occupé contient un exemplaire, jamais une pile ou une quantité supérieure à un.**
- On ne peut pas ranger le même exemplaire dans deux emplacements. Pour montrer deux fois la même carte comme possédée, il faut deux exemplaires distincts.
- Déplacer un exemplaire libère son ancien emplacement. Intervertir deux cases échange leur contenu sans créer ni supprimer d'exemplaire. Cela fonctionne entre pages et, lorsqu'il sera proposé, entre classeurs du même compte.
- Une case réservée peut aussi être déplacée ou échangée. Une insertion simple ne remplace jamais silencieusement une case occupée ou réservée.
- Retirer du classeur libère l'emplacement et conserve l'exemplaire dans « Mes cartes », non rangé.
- Passer de 9 à 12 cases ou inversement conserve la séquence des emplacements, y compris les trous et les réservations. Les numéros de page peuvent changer ; les pages nécessaires sont conservées ou ajoutées.
- Le tri automatique d'un classeur n'est jamais déclenché par un changement du catalogue ou de format. Une future commande de tri devra être une action explicite.

## 5. Réservations et souhaits

- Une réservation bloque une place pour une référence de carte, éventuellement avec une variante souhaitée. Elle ne signifie pas que la carte est possédée.
- Une réservation et un souhait ne comptent jamais dans le total des exemplaires ou la progression des cartes possédées.
- On peut réserver plusieurs emplacements pour la même carte. Cela représente plusieurs places à remplir et ne crée pas automatiquement plusieurs souhaits.
- Remplir une réservation propose deux actions distinctes : « Ajouter un nouvel exemplaire » ou « Ranger un exemplaire déjà possédé ». Le premier crée un exemplaire ; le second déplace l'exemplaire choisi. Dans les deux cas, la réservation est remplacée, pas superposée.
- Pour remplir une réservation, la référence de la carte et la variante demandée, si elle est précisée, doivent correspondre. Sinon, l'utilisateur modifie d'abord la réservation ou renseigne la variante de l'exemplaire.
- Les souhaits sont indépendants des classeurs. Dans une même liste, une même référence et une même variante souhaitée ne sont enregistrées qu'une fois. La même carte peut apparaître dans plusieurs listes.
- « Sans préférence de variante » dans un souhait accepte n'importe quelle variante. Ce choix exprime une préférence et ne transforme pas la variante d'un exemplaire.
- L'acquisition d'une carte ne supprime pas automatiquement son souhait : l'utilisateur peut chercher un second exemplaire ou un meilleur état.
- Un souhait peut afficher « Possédée » si un exemplaire correspond. Si une variante précise est demandée, un exemplaire de variante inconnue ne suffit pas à confirmer cette correspondance. L'état n'est pas un critère de correspondance automatisé dans cette version.

## 6. Actions d'ajout et sélection multiple

| Action affichée                   | Effet sur la collection                                | Effet sur le rangement                                        |
| --------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| Ajouter un nouvel exemplaire      | +1 exemplaire, ou +N si quantité explicitement choisie | Non rangé ou placé dans la destination choisie                |
| Ranger un exemplaire déjà possédé | Quantité inchangée                                     | Déplacement de cet exemplaire ; son ancienne case est libérée |
| Réserver une place                | Aucun exemplaire créé                                  | Case réservée pour une carte manquante                        |
| Retirer du classeur               | Quantité inchangée                                     | Case vidée ; exemplaire non rangé                             |
| Retirer de ma collection          | −1 pour l'exemplaire précisément choisi                | Sa case est vidée s'il était rangé                            |

- L'ajout depuis une fiche ou une case distingue explicitement acquisition, rangement et réservation. Aucun « + » ne doit changer de sens sans libellé ou contexte visible.
- La sélection multiple conserve les cartes sélectionnées entre recherches et extensions. Une référence n'y apparaît qu'une fois.
- Pour une acquisition groupée, le défaut est un nouvel exemplaire par carte sélectionnée. Un lot d'exemplaires existants requiert une sélection distincte de leurs identifiants, sans duplication implicite.
- Le lot suit l'ordre de sélection, à partir de l'emplacement choisi ou du début de la page courante. Il saute les cases occupées et réservées, puis ajoute des pages si nécessaire. Il ne revient pas remplir les trous situés avant le point de départ.
- Avant validation, le récapitulatif indique le nombre d'exemplaires créés ou de réservations, la destination et les pages supplémentaires.
- Une variante commune ne peut être appliquée que si elle est confirmée pour toutes les cartes du lot. Sinon, l'utilisateur choisit « Non précisée » pour le lot ou ajuste les cartes concernées ; aucune variante n'est substituée silencieusement.
- Un lot est enregistré en totalité ou pas du tout. Une erreur ne doit pas laisser une demi-sélection enregistrée.

## 7. Suppression et comptage

- « Retirer de ma collection » cible un exemplaire précis. Pour un groupe, l'utilisateur choisit les exemplaires ou la quantité et confirme le résultat ; le système ne choisit pas arbitrairement une autre variante ou un autre état.
- Sur la fiche d'une carte, le bouton « Retirer » sous « ✓ n possédée(s) » retire directement un exemplaire quand tous ses exemplaires sont identiques (même ligne de la collection). S'il y en a de plusieurs sortes (version, classeur, détails), il ouvre la liste « Mes exemplaires » pour choisir lequel retirer avec le bouton −.
- Supprimer un exemplaire rangé vide sa case. Cela ne crée automatiquement ni réservation ni souhait.
- Supprimer une réservation laisse la case vide et ne touche à aucun exemplaire.
- Supprimer un classeur, après confirmation, retire ses pages et réservations mais conserve tous ses exemplaires comme non rangés.
- Une page ne peut être supprimée que lorsqu'elle est vide. Il faut déplacer ou retirer explicitement son contenu auparavant.
- Supprimer une liste de souhaits ne touche ni à la collection ni aux réservations.
- Le total « Exemplaires » compte les cartes physiques possédées, rangées ou non.
- Le total « Cartes différentes » compte les références distinctes possédées, sans multiplier les variantes.
- La progression d'une extension compte les références possédées divisées par les références du catalogue de cette extension. Les doublons, souhaits et réservations ne la gonflent pas. Une couverture incomplète du catalogue ne constitue pas un masterset certifié.
- La progression d'un classeur compare les cases avec exemplaire au nombre total de cases ; les réservations sont indiquées séparément. Elle n'est pas confondue avec la complétion d'une extension.

## 8. Comptes et enregistrement — exigences pour la suite

- Le catalogue reste commun. Chaque compte possède sa collection, ses classeurs, ses emplacements et ses listes de souhaits privés.
- Le serveur vérifie le propriétaire à chaque lecture et écriture. Connaître l'identifiant d'un autre classeur ou exemplaire ne donne aucun accès.
- Avec les comptes, la base serveur sera la référence. L'interface ne confirme l'enregistrement qu'après succès ; une sauvegarde locale ou un affichage optimiste ne vaut pas confirmation serveur.
- Les doubles clics et répétitions d'une même requête ne créent pas de doublons. Deux acquisitions distinctes restent possibles et créent chacune leurs exemplaires.
- En cas de modification simultanée sur deux appareils, une version obsolète ne peut pas écraser silencieusement l'autre : l'action est refusée, les données sont rechargées et l'utilisateur peut recommencer.
- Les opérations liées sont atomiques : par exemple un déplacement libère l'ancienne case et remplit la nouvelle ensemble. Une panne conserve la situation précédente.
- Aucune fusion automatique entre la collection locale d'un navigateur et un compte connecté. Un éventuel import est explicite, prévisualisé et ne doit pas se répéter silencieusement à chaque connexion.
- La V2 peut démarrer avec des comptes vides, conformément au choix d'Evan de refaire sa collection. Cela n'autorise pas un effacement silencieux des données déjà présentes dans son navigateur.

## 9. Cas de validation à implémenter

| Situation                                                   | Résultat attendu                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| Ajouter 3 exemplaires de la même référence                  | 3 exemplaires distincts ; 1 référence possédée                            |
| Ranger 1 des 3 exemplaires                                  | Total toujours 3 ; 1 rangé, 2 non rangés                                  |
| Tenter de placer le même exemplaire dans une deuxième case  | Déplacement explicite ou refus ; jamais deux placements                   |
| Échanger 2 cartes entre pages                               | Emplacements échangés ; identifiants, variantes, états et total conservés |
| Réserver 2 cases                                            | 2 réservations ; aucun exemplaire supplémentaire                          |
| Remplir une réservation avec un exemplaire existant         | Total inchangé ; ancienne case libérée ; réservation remplacée            |
| Retirer un exemplaire rangé de la collection                | Total −1 ; case vide ; aucun souhait ou réservation ajouté                |
| Supprimer un classeur                                       | Exemplaires conservés et non rangés ; réservations du classeur retirées   |
| Changer le format 12 → 9                                    | Séquence, cases vides et réservations conservées, pages recalculées       |
| Ajouter un lot qui dépasse une page avec des cases occupées | Cases occupées préservées ; ordre du lot respecté ; pages ajoutées        |
| Échec d'écriture au milieu d'un lot                         | Aucun changement durable du lot                                           |
| Rejouer la même requête d'acquisition                       | Un seul résultat, sans second exemplaire involontaire                     |
| Modifier simultanément depuis deux appareils                | Aucun écrasement silencieux ni double placement                           |
| Accéder aux données d'un autre compte                       | Accès refusé, sans divulgation des données                                |

## 10. Écarts connus du prototype et ordre d'application

Le prototype conserve encore des entrées avec un champ `qty`, parfois associées à un emplacement. Il n'a ni état par exemplaire, ni comptes, ni base serveur. Certaines variantes sont proposées génériquement ; leur existence n'est pas entièrement validée. Certains chemins d'ajout ne garantissent pas encore une restauration après échec. Le modèle actuel peut convertir une référence d'exemplaire absente en réservation lors d'une réparation de classeur : cette réparation ne doit pas devenir la règle normale de suppression de la V2.

1. Construire le schéma et les contraintes serveur autour des identifiants d'exemplaires, de propriétaires et d'emplacements uniques, avec réservations distinctes.
2. Implémenter les opérations et leurs validations, puis les cas ci-dessus.
3. Relier les comptes et l'interface à ces opérations ; vérifier sur PC et téléphone.
4. Définir séparément un éventuel import du format local actuel. Les groupes `qty > 1` devront être convertis en exemplaires distincts avec un placement non ambigu ; cette conversion n'est pas réalisée par le présent document.

Le site de référence pour les essais est désormais `https://dexvault.fr/` (anciennement `https://myvault.alwaysdata.net/`). Cette étape documentaire ne nécessite aucun nouveau transfert FileZilla.
