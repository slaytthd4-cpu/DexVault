# DexVault

Application de collection de cartes Pokémon, avec son espace social, l'**Espace Commu**. Elle marche sur téléphone et sur ordinateur.

- Site : https://dexvault.fr (encore publié depuis l'ancien dépôt MyVault)
- Site d'essai de la nouvelle version : https://beta.dexvault.fr ([docs/BETA.md](docs/BETA.md))

## Développer

```sh
npm ci           # outils (Node.js 22)
npm test         # tous les contrôles
npm run dev      # aperçu local avec une base éphémère, sans e-mail ni accès à alwaysdata
npm run format   # mise en forme du code
```

Le site n'a pas d'étape de compilation : `dist/` contient les fichiers servis tels quels. Prettier et PGlite (PostgreSQL en WebAssembly, pour les tests) sont les seuls outils de développement.

## Organisation

| Chemin        | Contenu                                                                   |
| ------------- | ------------------------------------------------------------------------- |
| `dist/`       | Pages, styles, scripts, images et catalogue servis au navigateur          |
| `server/`     | Serveur Node.js (Express) : comptes, collection, Espace Commu, messagerie |
| `database/`   | Schéma PostgreSQL (migrations), import du catalogue                       |
| `catalogue/`  | Sources et outils de fabrication du catalogue (non publiés)               |
| `scripts/`    | Tests, aperçu local, fabrication de l'import SQL et de la base d'essai    |
| `deployment/` | Installation et publication du site d'essai, veille des nouvelles cartes  |
| `android/`    | Configuration de l'appli Android                                          |
| `docs/`       | Documentation                                                             |

## Documentation

- [Feuille de route](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Règles de la collection](docs/REGLES-COLLECTION.md)
- [Comptes et sécurité](docs/AUTHENTIFICATION.md)
- [Espace Commu](docs/COMMUNAUTE.md)
- [Site d'essai](docs/BETA.md)
- [Appli Android](docs/APPLI-ANDROID.md)
- [Base de données](database/README.md)
- [Catalogue](catalogue/LISEZ-MOI.md)

## Noms techniques

Le site s'appelle **DexVault**. Certains noms techniques gardent `myvault` : le schéma PostgreSQL, le compte alwaysdata, `myvault.env` et les clés du navigateur. Les renommer casserait le vrai site ou effacerait les réglages des joueurs.

## Sécurité

Aucun secret dans le dépôt : mots de passe, jetons et `myvault.env` restent sur le serveur ou dans les secrets GitHub. `server/.env.example` ne contient que des exemples.
