# Base de données DexVault

## En bref

Base PostgreSQL de DexVault. Le schéma vit dans `migrations/` (une migration par changement, jamais réécrite une fois appliquée) et le catalogue français dans `seeds/002_catalog.sql`. Les tables personnelles ont une sécurité par ligne activée et forcée. Les contrôles locaux utilisent PGlite, qui exécute PostgreSQL en WebAssembly. Le site d'essai s'installe avec `scripts/beta-database.cjs` (voir [BETA.md](../docs/BETA.md)).

## Modèle

Les [règles de collection](../docs/REGLES-COLLECTION.md) restent la référence métier.

| Table du schéma `myvault`        | Contenu et règle principale                                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `users`                          | Identité, adresse normalisée unique et empreinte du mot de passe. Aucun mot de passe en clair.                       |
| `catalog_sets` / `catalog_cards` | Catalogue commun, identifiants actuels conservés, cartes françaises. Les métadonnées et scans restent dans `source`. |
| `catalog_aliases`                | Ancien identifiant de carte vers la référence conservée après correction.                                            |
| `catalog_variants`               | Variantes documentées, rattachées à leur carte avec une source justificative.                                        |
| `owned_copies`                   | Une ligne par exemplaire physique. Pas de quantité groupée. Variante inconnue = `NULL`.                              |
| `binders`                        | Classeur personnel, pages de 9 ou 12 cases, capacité et numéro de révision.                                          |
| `binder_slots`                   | Rang absolu, exemplaire placé ou réservation. Une case vide ne possède aucune ligne.                                 |
| `wishlists` / `wishlist_entries` | Souhaits indépendants des acquisitions, uniques par liste, carte et variante demandée.                               |
| `mutation_requests`              | Identifiants des opérations, empreinte du contenu et résultat pour gérer les nouvelles tentatives.                   |
| `schema_migrations`              | Historique des changements de structure appliqués.                                                                   |

Le catalogue initial contient **20 226 cartes, 187 extensions et 1 alias de carte**. L'import ne crée aucun compte, aucun exemplaire ni aucune variante : les indicateurs génériques du catalogue actuel ne prouvent pas qu'une finition existe pour une carte donnée. Les variantes seront enrichies à partir de sources vérifiées.

L'état d'un exemplaire accepte : `unspecified` (non précisé), `like_new` (comme neuf), `very_good` (très bon), `good` (bon), `played` (joué), `damaged` (abîmé).

## Ce que la base impose

- Une variante appartient à la carte référencée, y compris dans les réservations et souhaits.
- Un exemplaire et son classeur ont le même propriétaire ; un exemplaire occupe au maximum une case, tous classeurs confondus.
- Une case contient un exemplaire ou une réservation, jamais les deux. Son rang doit entrer dans la capacité du classeur.
- Supprimer un exemplaire vide sa case. Supprimer un classeur efface ses emplacements et réservations, tout en conservant les exemplaires.
- Les souhaits sans préférence de variante sont également protégés contre les doublons.
- La sécurité par ligne (RLS) limite les six tables de données personnelles au compte fixé par le serveur. Sans identité, aucune ligne personnelle n'est accessible au rôle applicatif.
- La suppression d'un compte possédant encore des données est bloquée. Une procédure explicite de suppression de compte reste à développer.

## Ce que le futur serveur doit encore appliquer

- Vérifier la session et les droits à chaque requête ; ne jamais prendre l'identité d'un champ envoyé par le navigateur.
- Valider et normaliser l'adresse mail ; calculer une empreinte de mot de passe avec une bibliothèque d'authentification adaptée. La contrainte de longueur de `password_hash` n'effectue aucun hachage.
- Exécuter chaque mutation en transaction : verrouiller les classeurs concernés dans un ordre stable, puis relire les données utiles. Vérifier la révision attendue et l'incrémenter pour chaque ressource modifiée. Une révision obsolète doit provoquer un conflit explicite, sans écraser la modification précédente.
- Pour un échange, différer les contraintes uniques dans la transaction (`SET CONSTRAINTS ALL DEFERRED`) ; le résultat doit être valide au commit.
- Pour un redimensionnement, garder les rangs absolus et calculer assez de pages pour tous les emplacements. Aucun tassement automatique des trous.
- Pour un ajout multiple, suivre l'ordre sélectionné, partir de la case choisie, sauter les réservations et les cases occupées et agrandir le classeur si nécessaire. Un échec annule tout le lot.
- Avant de remplacer une réservation par un exemplaire, contrôler la carte et la variante demandées. Cette correspondance métier n'est pas vérifiée automatiquement par un changement de contenu de case.
- Pour l'idempotence, enregistrer la mutation et son résultat dans la même transaction. À la reprise d'un identifiant, comparer l'opération et l'empreinte du contenu : même contenu = résultat mémorisé ; contenu différent = conflit. La contrainte unique seule ne réalise pas ce protocole.
- Laisser les souhaits indépendants des acquisitions et proposer une migration explicite du stockage local, sans fusion ou remise à zéro silencieuse.

## Installation sur alwaysdata

Cible : **PostgreSQL 16 ou plus récent**. Créer une base dédiée vide dans l'administration alwaysdata ; relever son nom exact, l'hôte et l'utilisateur propriétaire. Le mot de passe reste hors du projet et des fichiers servis.

La base `myvault_v2` est déjà installée : ne pas y relancer la migration initiale. Les instructions ci-dessous servent à une nouvelle installation ou à reproduire l'environnement.

Les fichiers SQL se lancent dans PostgreSQL, avec un client SQL ou `psql`. **Les transférer dans `www/` avec FileZilla ne les installe pas.** Le dossier `database/` doit rester hors des fichiers publics du site.

Appliquer dans cet ordre, en utilisant les valeurs réelles fournies par alwaysdata :

```bash
psql -X -v ON_ERROR_STOP=1 -h HOTE_POSTGRESQL -U UTILISATEUR_PROPRIETAIRE -W -d NOM_BASE -f database/migrations/001_initial.sql
psql -X -v ON_ERROR_STOP=1 -h HOTE_POSTGRESQL -U UTILISATEUR_PROPRIETAIRE -W -d NOM_BASE -f database/seeds/002_catalog.sql
```

Chaque fichier utilise une transaction. La migration `001` s'exécute une seule fois ; en cas d'échec, lire l'erreur et corriger la cause avant de la relancer. Les changements futurs passeront par une nouvelle migration, sans réécrire une migration déjà installée. L'import du catalogue peut être rejoué : il met à jour les références présentes sans créer de doublons ni supprimer les références absentes du fichier.

Après l'import, vérifier avec l'utilisateur propriétaire :

```sql
SELECT version FROM myvault.schema_migrations; -- 1
SELECT count(*) FROM myvault.catalog_sets;    -- 187
SELECT count(*) FROM myvault.catalog_cards;   -- 20226
SELECT count(*) FROM myvault.catalog_aliases; -- 1
SELECT count(*) FROM myvault.users;           -- 0, avant toute création de compte
```

Ces comptes correspondent au catalogue de cette livraison. Ils évolueront lors des mises à jour du catalogue.

### Rôle du serveur de collection

Prévoir un utilisateur PostgreSQL applicatif distinct du propriétaire du schéma, **sans privilège superutilisateur, `BYPASSRLS`, ni appartenance au rôle propriétaire**. Ne pas connecter le site avec le compte de migration. Un rôle superutilisateur ou `BYPASSRLS` contourne la sécurité par ligne, même avec `FORCE ROW LEVEL SECURITY`.

Une fois cet utilisateur créé dans l'administration, le propriétaire attribue ces droits. Remplacer `ROLE_APPLICATION` par son nom réel dans l'exemple ; ce nom n'est pas un utilisateur déjà créé :

```sql
BEGIN;
GRANT USAGE ON SCHEMA myvault TO "ROLE_APPLICATION";
GRANT EXECUTE ON FUNCTION myvault.current_user_id() TO "ROLE_APPLICATION";
GRANT SELECT ON myvault.catalog_sets, myvault.catalog_cards,
  myvault.catalog_aliases, myvault.catalog_variants TO "ROLE_APPLICATION";
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.owned_copies,
  myvault.binders, myvault.binder_slots, myvault.wishlists,
  myvault.wishlist_entries, myvault.mutation_requests TO "ROLE_APPLICATION";
COMMIT;
```

Ce rôle n'a aucun accès à `users` ni aux empreintes de mots de passe. Les droits nécessaires au service d'authentification et à ses futures tables de sessions seront définis avec ce service, séparément des opérations de collection.

Pour chaque requête authentifiée, le serveur ouvre une transaction et définit `myvault.user_id` avec l'UUID vérifié, via une requête paramétrée :

```sql
BEGIN;
SELECT set_config('myvault.user_id', $1, true);
-- Requêtes de collection, toutes dans cette transaction et sur la même connexion.
COMMIT;
```

`$1` est un paramètre du pilote serveur, pas une commande à copier telle quelle dans un terminal. L'option locale `true` efface ce contexte à la fin de la transaction, ce qui évite de réutiliser l'identité sur une connexion partagée. La RLS complète les vérifications du serveur : une personne disposant des identifiants PostgreSQL applicatifs peut elle-même changer ce contexte. Ces identifiants ne doivent donc jamais atteindre le navigateur.

## Vérification locale

```bash
npm ci
npm run db:seed  # Régénérer le SQL à partir de dist/data/catalog.json
npm run test:db  # Base PostgreSQL éphémère, aucune connexion à alwaysdata
npm test        # Vérifications du site et de la base
```

Les tests couvrent l'import rejouable, les variantes, les propriétaires, les emplacements uniques, la capacité, les échanges, les réservations, les suppressions, l'annulation d'un lot et le contrôle de révision. Ils vérifient aussi la RLS avec un rôle non privilégié, les opérations autorisées et les accès refusés. La concurrence entre plusieurs connexions et le parcours complet d'authentification devront être testés avec le serveur réel lors du développement de l'API.

PGlite est un outil de test installé uniquement en développement ; il n'est pas envoyé au navigateur et n'est pas le service de base de données de production.

Références : [PostgreSQL chez alwaysdata](https://help.alwaysdata.com/fr/docs/hebergement-web/bases-de-donnees/postgresql/), [sécurité par ligne PostgreSQL](https://www.postgresql.org/docs/16/ddl-rowsecurity.html).

## Sauvegarde

La migration `004_backup_read.sql` permet au propriétaire de la base de lire toutes les lignes personnelles (lecture seule), pour la sauvegarde de nuit.
