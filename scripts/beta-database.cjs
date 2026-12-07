// Base du site d'essai beta.dexvault.fr (docs/BETA.md).
//
// Fabrique, à partir des fichiers de database/, le SQL qui installe une base
// d'essai neuve et le SQL des faux joueurs. Rien n'est envoyé d'ici :
// deployment/installer-beta.py transmet ce SQL au serveur.
//
//   node scripts/beta-database.cjs installation   (schéma + catalogue + droits)
//   node scripts/beta-database.cjs faux-joueurs   (comptes fictifs)
//
// - La base d'essai s'appelle myvault_beta et son site se connecte avec
//   myvault_betaapp : les noms de la production (myvault_v2,
//   myvault_authapp) sont remplacés partout.
// - Tout s'exécute en UNE transaction : en cas d'erreur, rien n'est gardé.
// - Le SQL refuse de tourner ailleurs que dans myvault_beta, et sur une base
//   déjà installée : la vraie base ne peut jamais être touchée par erreur.
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const BASE = "myvault_beta";
const ROLE_SITE = "myvault_betaapp";

function read(file) {
  return fs.readFileSync(path.join(root, "database", file), "utf8");
}

// Retire le BEGIN;/COMMIT; propre à chaque fichier (une seule transaction
// pour tout) et remplace les noms de la production.
function adapt(sql, file) {
  const lines = sql.split("\n");
  const begin = lines.filter((l) => l.trim() === "BEGIN;").length;
  const commit = lines.filter((l) => l.trim() === "COMMIT;").length;
  if (begin !== 1 || commit !== 1)
    throw Error(file + " : un BEGIN; et un COMMIT; attendus.");
  return lines
    .filter((l) => l.trim() !== "BEGIN;" && l.trim() !== "COMMIT;")
    .join("\n")
    .replaceAll("myvault_authapp", ROLE_SITE)
    .replaceAll("myvault_v2", BASE);
}

function migrations() {
  return fs
    .readdirSync(path.join(root, "database/migrations"))
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
}

const GARDE = `DO $garde$
BEGIN
  IF current_database() <> '${BASE}' THEN
    RAISE EXCEPTION 'Refusé : cette installation est réservée à la base ${BASE}.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'myvault') THEN
    RAISE EXCEPTION 'Refusé : la base ${BASE} est déjà installée.';
  END IF;
END
$garde$;`;

function installation() {
  const parts = [];
  for (const file of migrations()) {
    parts.push(`-- ${file}`, adapt(read("migrations/" + file), file));
    if (file.startsWith("001_"))
      parts.push(
        "-- seeds/002_catalog.sql",
        adapt(read("seeds/002_catalog.sql"), "002_catalog.sql"),
      );
    if (file.startsWith("002_"))
      parts.push(
        "-- auth-grants.sql",
        adapt(read("auth-grants.sql"), "auth-grants.sql"),
      );
  }
  return [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    GARDE,
    ...parts,
    "COMMIT;",
    "",
  ].join("\n");
}

// Nouvelles migrations sur une base d'essai déjà installée : chaque fichier
// dont la version manque dans myvault.schema_migrations est appliqué (psql
// \if), le tout en une transaction. Sans effet si tout est déjà là.
function nouvellesMigrations() {
  const parts = [];
  for (const file of migrations()) {
    const version = Number(file.slice(0, 3));
    parts.push(
      `-- ${file}`,
      `SELECT EXISTS (SELECT 1 FROM myvault.schema_migrations WHERE version = ${version}) AS deja \\gset`,
      "\\if :deja",
      "\\else",
      `\\echo 'Migration ${file}'`,
      adapt(read("migrations/" + file), file),
      "\\endif",
    );
  }
  return [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    `DO $garde$
BEGIN
  IF current_database() <> '${BASE}' THEN
    RAISE EXCEPTION 'Refusé : réservé à la base ${BASE}.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'myvault') THEN
    RAISE EXCEPTION 'Refusé : la base ${BASE} n''est pas encore installée.';
  END IF;
END
$garde$;`,
    ...parts,
    "COMMIT;",
    "",
  ].join("\n");
}

// Droits précis du site, rétablis. Quand le panneau ou l'API d'alwaysdata
// donne au site le droit de se connecter (« READONLY »), alwaysdata remplace
// ses droits par une lecture de toutes les tables. On retire tout au rôle du
// site, puis on rejoue chaque GRANT des fichiers de database/ (dans l'ordre),
// sauf ceux des tables supprimées depuis.
function grantsDuSite() {
  const fichiers = [
    ...migrations().map((f) => "migrations/" + f),
    "auth-grants.sql",
  ];
  const supprimees = new Set();
  const grants = [];
  for (const fichier of fichiers) {
    const sql = adapt(read(fichier), fichier).replace(/--[^\n]*/g, "");
    for (const [, table] of sql.matchAll(/DROP TABLE (myvault\.[a-z_]+)/g))
      supprimees.add(table);
    for (const [grant] of sql.matchAll(
      /GRANT\b[^;]*?\bTO\s+myvault_betaapp\s*;/g,
    ))
      if (!/ON DATABASE/.test(grant)) grants.push(grant.trim());
  }
  return grants.filter(
    (g) =>
      ![...supprimees].some((t) =>
        new RegExp(t.replace(".", "\\.") + "\\b").test(g),
      ),
  );
}

function droits() {
  return [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    `DO $garde$
BEGIN
  IF current_database() <> '${BASE}' THEN
    RAISE EXCEPTION 'Refusé : réservé à la base ${BASE}.';
  END IF;
END
$garde$;`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA myvault, myvault_auth FROM ${ROLE_SITE};`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA myvault, myvault_auth FROM ${ROLE_SITE};`,
    `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA myvault, myvault_auth FROM ${ROLE_SITE};`,
    `REVOKE ALL ON SCHEMA myvault, myvault_auth FROM ${ROLE_SITE};`,
    `ALTER DEFAULT PRIVILEGES REVOKE ALL ON TABLES FROM ${ROLE_SITE};`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA myvault, myvault_auth, public REVOKE ALL ON TABLES FROM ${ROLE_SITE};`,
    ...grantsDuSite(),
    "COMMIT;",
    "",
  ].join("\n");
}

// Faux joueurs : mêmes pseudos que la maquette. Aucune adresse réelle
// (domaine .invalid, qui n'existe jamais) et aucun mot de passe : personne ne
// peut se connecter avec ces comptes.
const JOUEURS = [
  [
    "lea_dresseuse",
    "Léa",
    "Fan de Pikachu depuis 1999 ⚡",
    "Pikachu",
    "jardin",
  ],
  ["noah_collec", "Noah", "Je complète Écarlate et Violet.", "Évoli", "salon"],
  ["jade_holo", "Jade", "Les holos, sinon rien ✨", "Mewtwo", "hall"],
  [
    "tom_echanges",
    "Tom",
    "Échanges ouverts, envoie-moi un message !",
    "Dracaufeu",
    "jardin",
  ],
  ["sam_vintage", "Sam", "Cartes vintage et Set de base.", "Ronflex", "salon"],
  ["max_pokedex", "Max", "Objectif : le Pokédex complet.", "Mew", "hall"],
  [
    "kev_cartes_pascheres",
    "Kev",
    "Des bonnes affaires pour tout le monde.",
    "Magicarpe",
    "jardin",
  ],
];

const POSTS = [
  [
    "lea_dresseuse",
    "Enfin le Pikachu illustration rare de ma liste ! #pikachu #collection",
    ["pikachu", "collection"],
  ],
  [
    "tom_echanges",
    "Je cherche des cartes Évoli, j'ai des doubles à échanger. #echange",
    ["echange"],
  ],
  ["jade_holo", "Mon classeur holo est presque complet 😍 #holo", ["holo"]],
  [
    "max_pokedex",
    "Plus que 12 cartes pour finir la série ! #pokedex",
    ["pokedex"],
  ],
  [
    "sam_vintage",
    "Retour aux sources avec le Set de base. #vintage",
    ["vintage"],
  ],
];

const q = (text) => "'" + String(text).replaceAll("'", "''") + "'";

function fauxJoueurs() {
  const lines = [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    `DO $garde$
BEGIN
  IF current_database() <> '${BASE}' THEN
    RAISE EXCEPTION 'Refusé : les faux joueurs sont réservés à la base ${BASE}.';
  END IF;
END
$garde$;`,
    "CREATE TEMP TABLE faux(handle text PRIMARY KEY, id uuid) ON COMMIT DROP;",
  ];
  for (const [handle, name] of JOUEURS) {
    lines.push(
      `WITH u AS (INSERT INTO myvault.users(email, display_name, password_hash)
  VALUES (${q(handle + "@faux-joueur.invalid")}, ${q(name)}, 'compte-fictif-sans-mot-de-passe')
  ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name
  RETURNING id)
INSERT INTO faux SELECT ${q(handle)}, id FROM u;`,
    );
  }
  // La sécurité par ligne s'applique aussi au propriétaire de la base : on se
  // présente comme chaque faux joueur avant d'écrire ses données.
  const as = (handle) =>
    `SELECT set_config('myvault.user_id', (SELECT id::text FROM faux WHERE handle = ${q(handle)}), true);`;
  for (const [handle, , bio, pokemon, decor] of JOUEURS) {
    lines.push(
      as(handle),
      `INSERT INTO myvault.profiles(user_id, handle, bio, favorite_pokemon, banner, profile_visibility, collection_visibility)
  SELECT id, ${q(handle)}, ${q(bio)}, ${q(pokemon)}, ${q(decor)}, 'public', 'link' FROM faux WHERE handle = ${q(handle)}
  ON CONFLICT (user_id) DO UPDATE SET handle = EXCLUDED.handle, bio = EXCLUDED.bio,
    favorite_pokemon = EXCLUDED.favorite_pokemon, banner = EXCLUDED.banner,
    profile_visibility = EXCLUDED.profile_visibility;`,
    );
  }
  // Chacun suit les deux joueurs suivants de la liste.
  JOUEURS.forEach(([handle], i) => {
    lines.push(as(handle));
    for (const step of [1, 2]) {
      const other = JOUEURS[(i + step) % JOUEURS.length][0];
      lines.push(
        `INSERT INTO myvault.follows(follower_id, followed_id)
  SELECT a.id, b.id FROM faux a, faux b WHERE a.handle = ${q(handle)} AND b.handle = ${q(other)}
  ON CONFLICT DO NOTHING;`,
      );
    }
  });
  POSTS.forEach(([handle, body, tags], i) => {
    lines.push(
      as(handle),
      `INSERT INTO myvault.posts(author_id, kind, body, cards, hashtags, options, created_at)
  SELECT id, 'text', ${q(body)}, '{}', ARRAY[${tags.map(q).join(", ")}]::text[], '{}', now() - interval '${(i + 1) * 3} hours'
  FROM faux WHERE handle = ${q(handle)}
    AND NOT EXISTS (SELECT 1 FROM myvault.posts p WHERE p.author_id = faux.id AND p.body = ${q(body)});`,
    );
  });
  lines.push("SELECT set_config('myvault.user_id', '', true);", "COMMIT;", "");
  return lines.join("\n");
}

module.exports = {
  installation,
  nouvellesMigrations,
  fauxJoueurs,
  droits,
  JOUEURS,
  BASE,
  ROLE_SITE,
};

if (require.main === module) {
  const what = process.argv[2];
  if (what === "installation") process.stdout.write(installation());
  else if (what === "faux-joueurs") process.stdout.write(fauxJoueurs());
  else if (what === "droits") process.stdout.write(droits());
  else if (what === "migrations") process.stdout.write(nouvellesMigrations());
  else {
    console.error(
      "Usage : node scripts/beta-database.cjs installation|migrations|faux-joueurs|droits",
    );
    process.exit(2);
  }
}
