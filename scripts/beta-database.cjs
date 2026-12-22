// Base du site d'essai beta.dexvault.fr (docs/BETA.md).
//
// Fabrique, à partir des fichiers de database/, le SQL qui installe une base
// d'essai neuve et le SQL des faux joueurs. Rien n'est envoyé d'ici :
// deployment/installer-beta.py transmet ce SQL au serveur.
//
//   node scripts/beta-database.cjs installation   (schéma + catalogue + droits)
//   node scripts/beta-database.cjs faux-joueurs   (comptes fictifs)
//   node scripts/beta-database.cjs supprimer-faux-joueurs (les retire)
//   node scripts/beta-database.cjs compte-demo NOM (remplit un compte existant)
//   node scripts/beta-database.cjs mot-de-passe NOM EMPREINTE (nouveau mot de passe)
//   node scripts/beta-database.cjs pieces NOM NOMBRE (pièces pour la Boutique)
//   node scripts/beta-database.cjs decors-legendaires NOM (les offre à un compte)
//   node scripts/beta-database.cjs voir-themes NOM (ce que retirer-themes ferait, sans rien changer)
//   node scripts/beta-database.cjs retirer-themes NOM (thèmes achetés, retirés)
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

// Annonces du Marché (migration 026). Les annonces DexVault des faux joueurs
// n'ont pas de photo : la fiche montre l'image de la carte du catalogue.
// Les liens mènent à une recherche sur le site, pas à une vraie annonce.
const ANNONCES = [
  {
    handle: "lea_dresseuse",
    card: ["sv03.5-199", "Dracaufeu-ex"],
    title: "Dracaufeu-ex 199/165 illustration spéciale",
    price: 8900,
    condition: "near_mint",
    delivery: "deux",
    trade: true,
    description: "Sortie du booster et mise direct en sleeve + toploader.",
  },
  {
    handle: "tom_echanges",
    card: ["sv08.5-051", "Lucario-ex"],
    url: "https://www.ebay.fr/sch/i.html?_nkw=lucario+ex+051",
    title: "Lucario-ex 051/131 – enchère",
    price: 1250,
    condition: "near_mint",
    description: "Enchère qui se termine dans 2 jours. Envoi suivi.",
  },
  {
    handle: "jade_holo",
    card: ["sv03.5-205", "Mew-ex"],
    url: "https://www.vinted.fr/catalog?search_text=mew%20ex%20205",
    title: "Mew-ex 205/165 Gold",
    price: 4500,
    condition: "near_mint",
  },
  {
    handle: "noah_collec",
    card: ["sv08.5-156", "Nymphali-ex"],
    url: "https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=Nymphali-ex",
    title: "Nymphali-ex 156/131 – FR",
    price: 12000,
    condition: "mint",
    description: "Carte française, jamais jouée.",
  },
  {
    handle: "noah_collec",
    card: ["sv03.5-025", "Pikachu"],
    title: "Pikachu 025/165",
    price: 600,
    condition: "good",
    delivery: "main",
    trade: false,
    description: "Petite marque blanche au dos.",
  },
  {
    handle: "kev_cartes_pascheres",
    card: ["sv04.5-029", "Gardevoir-ex"],
    url: "https://www.vinted.fr/catalog?search_text=gardevoir%20ex",
    title: "Gardevoir-ex 029/91",
    price: 300,
    condition: "played",
  },
];

// Propositions d'échange des faux joueurs (migration 030, Fil → Échanges).
// Les deux premières proposent une carte des souhaits du compte de
// démonstration (« Pour toi »).
const OFFRES_ECHANGE = [
  {
    handle: "lea_dresseuse",
    give: ["sv03.5-006"],
    want: ["sv08.5-167"],
    body: "Mon Dracaufeu-ex contre un Évoli-ex ? 🔥",
  },
  {
    handle: "jade_holo",
    give: ["sv03.5-200", "sv04.5-018"],
    want: ["sv08.5-033"],
    body: "",
  },
  {
    handle: "noah_collec",
    give: ["sv03.5-149", "sv03.5-146"],
    want: ["sv04.5-029"],
    body: "Je cherche un Gardevoir-ex, je propose ces deux cartes. Écrivez-moi !",
  },
  {
    handle: "tom_echanges",
    give: ["sv08.5-051"],
    want: ["sv03.5-205"],
    body: "Lucario-ex tout juste sorti du booster.",
  },
];

// Authentifications de cartes (migration 029), comme la maquette : deux
// votes en cours et deux votes terminés, avec des votes et des avis des
// autres faux joueurs. Sans photo : la page montre l'image de la carte du
// catalogue et un dos dessiné. heures : il y a combien de temps la demande a
// été lancée ; duree : durée du vote, en heures.
const AUTHENTIFICATIONS = [
  {
    handle: "lea_dresseuse",
    card: ["sv03-223", "Dracaufeu-ex"],
    caption:
      "Achetée sur une brocante 30 €… le holo me paraît un peu terne, vous en pensez quoi ?",
    heures: 0.5,
    duree: 24,
    votes: {
      noah_collec: "ok",
      jade_holo: "fake",
      tom_echanges: "ok",
      sam_vintage: "ok",
      max_pokedex: "ok",
    },
    avis: [
      ["tom_echanges", "J’ai la même, le dos est identique."],
      ["jade_holo", "La police des PV me paraît un peu trop épaisse 🤔"],
      [
        "noah_collec",
        "Le holo un peu terne, c’est normal sur cette série. Regarde la texture sous une lampe.",
      ],
    ],
  },
  {
    handle: "tom_echanges",
    card: ["swsh12-186", "Lugia V"],
    caption:
      "Reçue dans un échange. La police du nom me semble bizarre, comparez avec la vôtre !",
    heures: 26,
    duree: 72,
    votes: {
      lea_dresseuse: "fake",
      sam_vintage: "ok",
      jade_holo: "fake",
      noah_collec: "ok",
      kev_cartes_pascheres: "fake",
    },
    avis: [
      ["jade_holo", "Fais le test de la lumière, on verra mieux."],
      [
        "sam_vintage",
        "Les vraies de cette série ont ce petit décalage, rien d’anormal.",
      ],
      ["lea_dresseuse", "Le « V » n’a pas le bon dégradé, méfiance."],
    ],
  },
  {
    handle: "jade_holo",
    card: ["sv03.5-205", "Mew-ex"],
    caption: "Lot acheté en ligne, le dos est un peu trop bleu à mon goût.",
    heures: 40,
    duree: 24,
    votes: {
      lea_dresseuse: "fake",
      noah_collec: "fake",
      max_pokedex: "fake",
      tom_echanges: "fake",
      sam_vintage: "ok",
    },
    avis: [
      ["lea_dresseuse", "Le bleu du dos est bien trop clair."],
      ["noah_collec", "Pas de texture sur l’illustration, c’est une fausse."],
      ["kev_cartes_pascheres", "Désolé Jade… 😢"],
    ],
  },
  {
    handle: "noah_collec",
    card: ["swsh8-271", "Ectoplasma VMAX"],
    caption:
      "Ma plus grosse carte, je voulais être sûr avant de la mettre en vitrine 😅",
    heures: 72,
    duree: 24,
    votes: {
      lea_dresseuse: "ok",
      jade_holo: "ok",
      tom_echanges: "ok",
      max_pokedex: "ok",
      kev_cartes_pascheres: "ok",
      sam_vintage: "ok",
    },
    avis: [
      ["lea_dresseuse", "Elle est magnifique, rien à redire !"],
      ["jade_holo", "Texture parfaite, bravo 👏"],
    ],
  },
];

const q = (text) => "'" + String(text).replaceAll("'", "''") + "'";
const sqlArray = (ids) => `ARRAY[${ids.map(q).join(", ")}]::text[]`;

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
      `WITH u AS (INSERT INTO myvault.users(email, display_name, password_hash, birth_date)
  VALUES (${q(handle + "@faux-joueur.invalid")}, ${q(name)}, 'compte-fictif-sans-mot-de-passe', '2000-01-01')
  ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name,
    birth_date = coalesce(myvault.users.birth_date, EXCLUDED.birth_date)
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
  ANNONCES.forEach((a, i) => {
    const source = a.url
      ? ["ebay", "vinted", "cardmarket"].find((site) => a.url.includes(site))
      : "dexvault";
    lines.push(
      as(a.handle),
      `INSERT INTO myvault.listings(seller_id, source, url, title, card_id, card_name, price_cents, condition, delivery, trade, description, created_at)
  SELECT id, ${q(source)}, ${a.url ? q(a.url) : "NULL"}, ${q(a.title)}, ${q(a.card[0])}, ${q(a.card[1])}, ${a.price}, ${q(a.condition)}, ${a.delivery ? q(a.delivery) : "NULL"}, ${a.trade ? "true" : "false"}, ${q(a.description || "")}, now() - interval '${(i + 1) * 5} hours'
  FROM faux WHERE handle = ${q(a.handle)}
    AND NOT EXISTS (SELECT 1 FROM myvault.listings l WHERE l.seller_id = faux.id AND l.title = ${q(a.title)});`,
    );
  });
  OFFRES_ECHANGE.forEach((o, i) => {
    lines.push(
      as(o.handle),
      `INSERT INTO myvault.trade_offers(author_id, body, give_ids, want_ids, created_at)
  SELECT id, ${q(o.body)}, ${sqlArray(o.give)}, ${sqlArray(o.want)}, now() - interval '${(i + 1) * 70} minutes'
  FROM faux WHERE handle = ${q(o.handle)}
    AND NOT EXISTS (SELECT 1 FROM myvault.trade_offers x WHERE x.author_id = faux.id AND x.give_ids = ${sqlArray(o.give)});`,
    );
  });
  AUTHENTIFICATIONS.forEach((a) => {
    const check = `(SELECT l.id FROM myvault.legit_checks l JOIN faux f ON f.id = l.author_id
    WHERE f.handle = ${q(a.handle)} AND l.card_id = ${q(a.card[0])} ORDER BY l.created_at LIMIT 1)`;
    lines.push(
      as(a.handle),
      `INSERT INTO myvault.legit_checks(author_id, card_id, card_name, caption, created_at, ends_at)
  SELECT id, ${q(a.card[0])}, ${q(a.card[1])}, ${q(a.caption)}, now() - interval '${a.heures * 60} minutes',
    now() - interval '${a.heures * 60} minutes' + interval '${a.duree} hours'
  FROM faux WHERE handle = ${q(a.handle)}
    AND NOT EXISTS (SELECT 1 FROM myvault.legit_checks l WHERE l.author_id = faux.id AND l.card_id = ${q(a.card[0])});`,
    );
    for (const [handle, verdict] of Object.entries(a.votes))
      lines.push(
        as(handle),
        `INSERT INTO myvault.legit_votes(check_id, user_id, verdict, created_at)
  SELECT ${check}, id, ${q(verdict)}, now() - interval '${a.heures * 60 - 5} minutes'
  FROM faux WHERE handle = ${q(handle)} AND ${check} IS NOT NULL
  ON CONFLICT DO NOTHING;`,
      );
    a.avis.forEach(([handle, body], i) =>
      lines.push(
        as(handle),
        `INSERT INTO myvault.legit_reviews(check_id, author_id, body, created_at)
  SELECT ${check}, id, ${q(body)}, now() - interval '${Math.max(1, a.heures * 60 - 10 - 4 * i)} minutes'
  FROM faux WHERE handle = ${q(handle)} AND ${check} IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM myvault.legit_reviews r WHERE r.author_id = faux.id AND r.body = ${q(body)});`,
      ),
    );
  });
  lines.push("SELECT set_config('myvault.user_id', '', true);", "COMMIT;", "");
  return lines.join("\n");
}

// Échanges du compte de démonstration (migration 030) : une proposition de
// Noah qui attend sa réponse (dans leur conversation), un échange accepté
// avec Léa à clôturer, et deux échanges terminés (Jade et Tom) avec leurs
// avis. Relancé, rien n'est ajouté en double.
const DEMO_ECHANGES = [
  {
    from: "noah_collec",
    give: ["sv04.5-029"],
    want: ["sv08.5-033"],
    status: "pending",
    minutes: 30,
    message: true,
  },
  {
    from: "lea_dresseuse",
    give: ["sv08.5-051"],
    want: ["sv03.5-026"],
    status: "accepted",
    minutes: 300,
    message: true,
  },
  {
    from: "moi",
    with: "jade_holo",
    give: ["sv03.5-025"],
    want: ["sv08.5-074"],
    status: "closed",
    minutes: 4 * 1440,
    avis: [
      [
        "jade_holo",
        5,
        "Super échange, carte parfaitement protégée. Je recommande !",
      ],
    ],
  },
  {
    from: "tom_echanges",
    give: ["sv03.5-065"],
    want: ["base1-3"],
    status: "closed",
    minutes: 12 * 1440,
    avis: [
      ["tom_echanges", 4, "Carte nickel, envoi un peu long."],
      ["moi", 5, "Très sympa, je recommande Tom !"],
    ],
  },
];

function echangesDemo(as, testId, fauxId) {
  const lines = [];
  const names = new Map(
    JSON.parse(
      fs.readFileSync(path.join(root, "dist/data/catalog.json"), "utf8"),
    ).cards.map((c) => [c.id, c.name]),
  );
  const cardNames = (ids) => ids.map((id) => names.get(id) || id).join(", ");
  for (const e of DEMO_ECHANGES) {
    const other = fauxId(e.from === "moi" ? e.with : e.from);
    const [proposer, receiver] =
      e.from === "moi" ? [testId, other] : [other, testId];
    const at = `now() - interval '${e.minutes} minutes'`;
    const missing = `${other} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM myvault.trades t
    WHERE t.proposer_id = ${proposer} AND t.receiver_id = ${receiver} AND t.give_ids = ${sqlArray(e.give)})`;
    const closed = e.status === "closed" ? at + " + interval '2 days'" : "NULL";
    if (e.message) {
      const conv = `(SELECT x.id FROM myvault.conversations x
    WHERE x.user_a = least(${other}, ${testId}) AND x.user_b = greatest(${other}, ${testId}))`;
      lines.push(
        as(proposer),
        `WITH m AS (INSERT INTO myvault.messages(conversation_id, sender_id, body, card_id, created_at)
  SELECT ${conv}, ${proposer}, ${q(`⇄ Proposition d’échange : ${cardNames(e.give)} contre ${cardNames(e.want)}`)}, ${q(e.give[0])}, ${at}
  WHERE ${conv} IS NOT NULL AND ${missing}
  RETURNING id, created_at)
INSERT INTO myvault.trades(proposer_id, receiver_id, message_id, give_ids, want_ids, status, created_at, updated_at)
  SELECT ${proposer}, ${receiver}, m.id, ${sqlArray(e.give)}, ${sqlArray(e.want)}, ${q(e.status)}, m.created_at, m.created_at FROM m;`,
      );
    } else
      lines.push(`INSERT INTO myvault.trades(proposer_id, receiver_id, give_ids, want_ids, status, created_at, updated_at, closed_at)
  SELECT ${proposer}, ${receiver}, ${sqlArray(e.give)}, ${sqlArray(e.want)}, ${q(e.status)}, ${at}, coalesce(${closed}, ${at}), ${closed}
  WHERE ${missing};`);
    for (const [who, stars, body] of e.avis || []) {
      const [author, target] =
        who === "moi" ? [testId, other] : [other, testId];
      lines.push(`INSERT INTO myvault.trade_reviews(trade_id, author_id, target_id, stars, body, created_at)
  SELECT t.id, ${author}, ${target}, ${stars}, ${q(body)}, t.closed_at + interval '3 hours'
  FROM myvault.trades t
  WHERE t.proposer_id = ${proposer} AND t.receiver_id = ${receiver} AND t.give_ids = ${sqlArray(e.give)}
    AND t.status = 'closed'
  ON CONFLICT (trade_id, author_id) DO NOTHING;`);
    }
  }
  return lines;
}

// Compte de démonstration : remplit UN compte existant de l'essai (choisi par
// son nom affiché ou son pseudo) avec une collection fictive pour voir les
// écrans « en vrai » : classeurs avec couvertures et cases réservées, cartes à
// ranger avec doublons, souhaits, courbe de valeur sur 30 jours, publications,
// abonnés parmi les faux joueurs, J'aime, réponses et votes. On AJOUTE à ce
// qui existe (rien n'est effacé) ; relancé, rien n'est ajouté en double. Le
// SQL refuse si aucun ou plusieurs comptes portent ce nom.
const DEMO_CLASSEURS = [
  {
    nom: "Pokémon 151",
    icon: "charmander",
    cover: { color: "ember", pattern: "flames" },
    pageSize: 9,
    pageCount: 3,
    // « ? » devant un numéro : case réservée (carte pas encore trouvée).
    cartes: [
      "001",
      "002",
      "?003",
      "004",
      "005",
      "?006",
      "007",
      "008",
      "?009",
      "010",
      "011",
      "012",
      "013",
      "014",
      "015",
      "016",
      "017",
      "018",
      "019",
      "020",
      "021",
      "022",
      "023",
      "?024",
      "025",
      "026",
      "?027",
    ].map((n) => n.replace(/\d+/, (x) => "sv03.5-" + x)),
  },
  {
    nom: "Évolitions",
    icon: "eevee",
    cover: { color: "violet", pattern: "shiny" },
    pageSize: 9,
    pageCount: 2,
    cartes: [
      "005",
      "013",
      "022",
      "025",
      "029",
      "033",
      "040",
      "?161",
      "167",
      "144",
      "146",
      "149",
    ].map((n) => n.replace(/\d+/, (x) => "sv08.5-" + x)),
  },
  {
    nom: "Set de base",
    icon: "mewtwo",
    cover: { color: "honey", pattern: "pokeballs" },
    pageSize: 9,
    pageCount: 2,
    cartes: [
      "1",
      "2",
      "3",
      "?4",
      "5",
      "7",
      "8",
      "10",
      "13",
      "14",
      "15",
      "16",
    ].map((n) => n.replace(/\d+/, (x) => "base1-" + x)),
  },
  {
    nom: "Mes pépites",
    icon: "master-ball",
    cover: { color: "indigo", pattern: "holo" },
    pageSize: 12,
    pageCount: 1,
    cartes: [
      "sv03.5-199",
      "sv03.5-205",
      "sv03.5-183",
      "sv03.5-186",
      "sv03.5-187",
      "sv03.5-193",
      "sv08.5-179",
      "sv08.5-180",
      "sv08.5-156",
    ],
  },
];
// Cartes à ranger : [carte, quantité].
const DEMO_A_RANGER = [
  ["me01-003", 1],
  ["me01-010", 1],
  ["me01-012", 1],
  ["me01-020", 2],
  ["me01-022", 1],
  ["me01-025", 1],
  ["sv10-003", 1],
  ["sv10-008", 1],
  ["sv10-010", 1],
  ["sv03.5-025", 3],
  ["sv03.5-004", 2],
  ["sv08.5-028", 1],
  ["sv08.5-163", 1],
  ["base1-10", 1],
];
const DEMO_SOUHAITS = [
  "sv03.5-006",
  "sv03.5-198",
  "sv03.5-200",
  "sv03.5-202",
  "base1-4",
  "sv08.5-162",
  "sv08.5-166",
  "sv08.5-169",
];
const DEMO_POSTS = [
  {
    kind: "catch",
    body: "Enfin le Dracaufeu-ex de 151 dans mes pépites 🔥 #pokemon151 #collection",
    cards: ["sv03.5-199"],
    tags: ["pokemon151", "collection"],
    heures: 2,
  },
  {
    kind: "poll",
    body: "Quelle évolution d'Évoli est la plus belle ?",
    options: ["Noctali", "Mentali", "Nymphali", "Givrali"],
    tags: [],
    heures: 20,
  },
  {
    kind: "text",
    body: "Quelqu'un a un Dracaufeu du Set de base à échanger ? 👀 #vintage #echange",
    tags: ["vintage", "echange"],
    heures: 50,
  },
];
const DEMO_REPONSES = [
  ["lea_dresseuse", 0, "Trop beau ! Il rend comment en vrai ?"],
  ["jade_holo", 0, "Félicitations, il brille de ouf ✨"],
  ["tom_echanges", 2, "J'en ai un un peu joué, on en parle en message ?"],
];

// Identifiant stable tiré d'un libellé (même résultat à chaque lancement).
function demoId(label) {
  const h = require("node:crypto")
    .createHash("sha1")
    .update("demo:" + label)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function collectionDemo() {
  const catalogue = require(path.join(root, "dist/data/catalog.json"));
  const parId = new Map(catalogue.cards.map((c) => [c.id, c]));
  const carte = (id) => {
    const c = parId.get(id);
    if (!c) throw Error("Carte absente du catalogue : " + id);
    return c;
  };
  const cards = [];
  const binders = DEMO_CLASSEURS.map((b) => {
    const binderId = demoId("classeur:" + b.nom);
    const slots = Array(b.pageSize * b.pageCount).fill(null);
    b.cartes.forEach((ref, i) => {
      const reservee = ref.startsWith("?");
      const c = carte(reservee ? ref.slice(1) : ref);
      if (reservee) {
        slots[i] = {
          cardId: c.id,
          name: c.name,
          variant: "non précisée",
          reserved: true,
        };
        return;
      }
      const record = {
        id: demoId(`copie:${b.nom}:${i}`),
        cardId: c.id,
        name: c.name,
        set: c.setId,
        variant: "non précisée",
        binder: binderId,
        qty: 1,
      };
      cards.push(record);
      slots[i] = {
        recordId: record.id,
        cardId: c.id,
        name: c.name,
        variant: "non précisée",
        reserved: false,
      };
    });
    return {
      id: binderId,
      name: b.nom,
      icon: b.icon,
      cover: b.cover,
      pageSize: b.pageSize,
      pageCount: b.pageCount,
      slots,
    };
  });
  for (const [id, qty] of DEMO_A_RANGER) {
    const c = carte(id);
    cards.push({
      id: demoId("a-ranger:" + id),
      cardId: c.id,
      name: c.name,
      set: c.setId,
      variant: "non précisée",
      binder: "",
      qty,
    });
  }
  const wishes = [
    {
      id: demoId("souhaits"),
      name: "Cartes de rêve",
      entries: DEMO_SOUHAITS.map((id) => ({
        cardId: id,
        name: carte(id).name,
      })),
    },
  ];
  return { cards, binders, wishes };
}

// Messages du compte de démonstration (comme la maquette) : conversations
// avec Léa, Noah (proposition d'échange avec une carte) et Jade, deux
// demandes de message (Sam, Kev). Une conversation n'est écrite que si elle
// n'existe pas encore. Léa, Jade et Tom paraissent « En ligne » (faux
// joueurs seulement), Noah est venu il y a 2 heures.
const DEMO_CONVERSATIONS = [
  {
    handle: "lea_dresseuse",
    messages: [
      [1500, "lea", "Salut ! Tu as vu les nouvelles cartes de la série ?"],
      [1490, "moi", "Oui, j’ai ouvert trois boosters ce matin 😄"],
      [12, "lea", "Ton Lucario ex est magnifique, tu l’as eu où ?"],
    ],
    luJusqua: 1490,
  },
  {
    handle: "noah_collec",
    messages: [
      [1600, "noah", "Salut ! J’ai vu ta liste de souhaits."],
      [1580, "moi", "Salut Noah ! Tu as quoi à échanger ?"],
      [
        1500,
        "noah",
        "Je peux t’échanger un Gardevoir contre ton Ronflex, ça te dit ?",
        "sv04.5-029",
      ],
    ],
    luJusqua: 1580,
  },
  {
    handle: "jade_holo",
    messages: [
      [4400, "moi", "Ton classeur holo est superbe !"],
      [4380, "jade", "Merci pour l’abonnement !"],
    ],
    luJusqua: 4380,
  },
  {
    handle: "sam_vintage",
    messages: [[90, "sam", "Coucou ! Tu échanges aussi des cartes vintage ?"]],
    demande: true,
  },
  {
    handle: "kev_cartes_pascheres",
    messages: [
      [
        300,
        "kev",
        "Salut, j’ai plein de doubles à petit prix si ça t’intéresse.",
      ],
    ],
    demande: true,
  },
];
const DEMO_EN_LIGNE = [
  ["lea_dresseuse", "'infinity'::timestamptz"],
  ["jade_holo", "'infinity'::timestamptz"],
  ["tom_echanges", "'infinity'::timestamptz"],
  ["noah_collec", "now() - interval '2 hours'"],
];

function conversationsDemo(as, testId, fauxId) {
  const lines = [
    "CREATE TEMP TABLE conv(handle text PRIMARY KEY, id uuid) ON COMMIT DROP;",
  ];
  const at = (minutes) => `now() - interval '${minutes} minutes'`;
  for (const c of DEMO_CONVERSATIONS) {
    const other = fauxId(c.handle);
    const pair = `least(${other}, ${testId}), greatest(${other}, ${testId})`;
    const convId = `(SELECT id FROM conv WHERE handle = ${q(c.handle)})`;
    // Le faux joueur commence la conversation, si elle n'existe pas encore.
    lines.push(
      as(other),
      `WITH n AS (INSERT INTO myvault.conversations(user_a, user_b, started_by)
  SELECT ${pair}, ${other}
  WHERE ${other} IS NOT NULL AND myvault.message_access(${testId}) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM myvault.conversations x
    WHERE x.user_a = least(${other}, ${testId}) AND x.user_b = greatest(${other}, ${testId}))
  RETURNING id)
INSERT INTO conv SELECT ${q(c.handle)}, id FROM n;`,
    );
    let accepte = false;
    for (const [minutes, qui, texte, carte] of c.messages) {
      const moi = qui === "moi";
      if (moi && !accepte) {
        // Le compte accepte la demande avant de répondre.
        accepte = true;
        lines.push(
          as(testId),
          `INSERT INTO myvault.conversation_members(conversation_id, user_id, accepted, read_at)
  SELECT ${convId}, ${testId}, true, ${at(minutes)} WHERE ${convId} IS NOT NULL
  ON CONFLICT (conversation_id, user_id) DO UPDATE SET accepted = true;`,
        );
      }
      const sender = moi ? testId : other;
      lines.push(
        as(sender),
        `INSERT INTO myvault.messages(conversation_id, sender_id, body, card_id, created_at)
  SELECT ${convId}, ${sender}, ${q(texte)}, ${carte ? q(carte) : "NULL"}, ${at(minutes)}
  WHERE ${convId} IS NOT NULL;`,
        `INSERT INTO myvault.conversation_members(conversation_id, user_id, accepted, read_at)
  SELECT ${convId}, ${sender}, true, ${at(minutes)} WHERE ${convId} IS NOT NULL
  ON CONFLICT (conversation_id, user_id) DO UPDATE SET accepted = true,
    read_at = greatest(myvault.conversation_members.read_at, EXCLUDED.read_at);`,
      );
    }
    if (!c.demande && c.luJusqua)
      lines.push(
        as(testId),
        `UPDATE myvault.conversation_members SET read_at = ${at(c.luJusqua)}
  WHERE conversation_id = ${convId} AND user_id = ${testId};`,
      );
  }
  // Léa a mis ❤️ au premier message du compte (aussi quand la conversation existait
  // déjà, avant les réactions).
  const lea = fauxId("lea_dresseuse");
  lines.push(
    as(lea),
    `INSERT INTO myvault.message_reactions(message_id, user_id, emoji)
  SELECT m.id, ${lea}, '❤️' FROM myvault.messages m
  WHERE m.conversation_id = (SELECT x.id FROM myvault.conversations x
    WHERE x.user_a = least(${lea}, ${testId}) AND x.user_b = greatest(${lea}, ${testId}))
    AND m.sender_id = ${testId}
  ORDER BY m.created_at LIMIT 1
  ON CONFLICT DO NOTHING;`,
  );
  for (const [handle, quand] of DEMO_EN_LIGNE)
    lines.push(
      as(fauxId(handle)),
      `INSERT INTO myvault.presence(user_id, seen_at)
  SELECT ${fauxId(handle)}, ${quand} WHERE ${fauxId(handle)} IS NOT NULL
  ON CONFLICT (user_id) DO UPDATE SET seen_at = EXCLUDED.seen_at;`,
    );
  return lines;
}

function compteDemo(nom) {
  if (typeof nom !== "string" || !/^[\p{L}\p{N} _.-]{1,70}$/u.test(nom.trim()))
    throw Error("Nom de compte non valide.");
  nom = nom.trim();
  const demo = collectionDemo();
  const copies = demo.cards.reduce((n, c) => n + c.qty, 0);
  const json = (v) => q(JSON.stringify(v)) + "::jsonb";
  const as = (sql) =>
    `SELECT set_config('myvault.user_id', (${sql})::text, true);`;
  const testId = "(SELECT id FROM demo)";
  const fauxId = (handle) =>
    `(SELECT id FROM myvault.users WHERE email = ${q(handle + "@faux-joueur.invalid")})`;
  const postId = (i) =>
    `(SELECT p.id FROM myvault.posts p WHERE p.author_id = ${testId} AND p.body = ${q(DEMO_POSTS[i].body)} ORDER BY p.created_at LIMIT 1)`;
  const lines = [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    `DO $garde$
BEGIN
  IF current_database() <> '${BASE}' THEN
    RAISE EXCEPTION 'Refusé : le compte de démonstration est réservé à la base ${BASE}.';
  END IF;
END
$garde$;`,
    "CREATE TEMP TABLE demo(id uuid) ON COMMIT DROP;",
    `INSERT INTO demo SELECT u.id FROM myvault.users u
  LEFT JOIN myvault.profiles p ON p.user_id = u.id
  WHERE (lower(btrim(u.display_name)) = lower(${q(nom)}) OR p.handle = lower(${q(nom)}))
    AND u.email NOT LIKE '%@faux-joueur.invalid';`,
    `DO $compte$
DECLARE n integer := (SELECT count(*) FROM demo);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Refusé : % compte(s) trouvé(s) à ce nom, il en faut exactement un.', n;
  END IF;
END
$compte$;`,
    as(testId),
    // Collection : ajoutée à la suite de l'existante, une seule fois.
    `INSERT INTO myvault.collection_snapshots(owner_id, revision, content)
  SELECT id, 1, '{"cards":[],"binders":[],"wishes":[],"lists":[]}'::jsonb FROM demo
  ON CONFLICT (owner_id) DO NOTHING;`,
    `UPDATE myvault.collection_snapshots s SET revision = s.revision + 1,
  content = s.content
    || jsonb_build_object('cards', coalesce(s.content->'cards', '[]'::jsonb) || ${json(demo.cards)})
    || jsonb_build_object('binders', coalesce(s.content->'binders', '[]'::jsonb) || ${json(demo.binders)})
    || jsonb_build_object('wishes', coalesce(s.content->'wishes', '[]'::jsonb) || ${json(demo.wishes)})
    || jsonb_build_object('lists', coalesce(s.content->'lists', '[]'::jsonb))
  FROM demo
  WHERE s.owner_id = demo.id
    AND NOT coalesce(s.content->'binders', '[]'::jsonb) @> ${json([{ id: demo.binders[0].id }])};`,
    // Courbe de valeur des 30 derniers jours (aujourd'hui reste calculé par le site).
    `INSERT INTO myvault.value_history(owner_id, day, value_cents, copies, valued, unvalued)
  SELECT demo.id, current_date - d, 26000 - d * 420 + (d % 4) * 300,
    greatest(${copies} - d, 1), greatest(${copies} - d, 1), 0
  FROM demo, generate_series(1, 30) d
  ON CONFLICT (owner_id, day) DO NOTHING;`,
  ];
  DEMO_POSTS.forEach((p) => {
    lines.push(`INSERT INTO myvault.posts(author_id, kind, body, cards, hashtags, options, created_at)
  SELECT id, ${q(p.kind)}, ${q(p.body)}, ARRAY[${(p.cards || []).map(q).join(", ")}]::text[],
    ARRAY[${p.tags.map(q).join(", ")}]::text[], ARRAY[${(p.options || []).map(q).join(", ")}]::text[],
    now() - interval '${p.heures} hours'
  FROM demo WHERE NOT EXISTS (SELECT 1 FROM myvault.posts x WHERE x.author_id = demo.id AND x.body = ${q(p.body)});`);
  });
  // Abonnements : le compte suit 4 faux joueurs.
  for (const handle of [
    "lea_dresseuse",
    "jade_holo",
    "max_pokedex",
    "tom_echanges",
  ])
    lines.push(`INSERT INTO myvault.follows(follower_id, followed_id)
  SELECT demo.id, u.id FROM demo, myvault.users u
  WHERE u.email = ${q(handle + "@faux-joueur.invalid")} AND myvault.profile_visible(u.id)
  ON CONFLICT DO NOTHING;`);
  // Chaque faux joueur suit le compte, aime ses publications et vote.
  JOUEURS.forEach(([handle], i) => {
    lines.push(
      as(fauxId(handle)),
      `INSERT INTO myvault.follows(follower_id, followed_id)
  SELECT u.id, demo.id FROM demo, myvault.users u
  WHERE u.email = ${q(handle + "@faux-joueur.invalid")} AND myvault.profile_visible(demo.id)
  ON CONFLICT DO NOTHING;`,
    );
    DEMO_POSTS.forEach((p, j) => {
      if ((i + j) % 3 === 2) return; // pas tout le monde aime tout
      lines.push(`INSERT INTO myvault.post_likes(post_id, user_id)
  SELECT ${postId(j)}, ${fauxId(handle)} WHERE ${postId(j)} IS NOT NULL AND ${fauxId(handle)} IS NOT NULL
  ON CONFLICT DO NOTHING;`);
      if (p.kind === "poll")
        lines.push(`INSERT INTO myvault.post_votes(post_id, user_id, choice)
  SELECT ${postId(j)}, ${fauxId(handle)}, ${(i % p.options.length) + 1} WHERE ${postId(j)} IS NOT NULL AND ${fauxId(handle)} IS NOT NULL
  ON CONFLICT DO NOTHING;`);
    });
  });
  DEMO_REPONSES.forEach(([handle, j, body], i) => {
    lines.push(`INSERT INTO myvault.post_replies(post_id, author_id, body, created_at)
  SELECT ${postId(j)}, ${fauxId(handle)}, ${q(body)}, now() - interval '${DEMO_POSTS[j].heures - 1} hours' + interval '${i} minutes'
  WHERE ${postId(j)} IS NOT NULL AND ${fauxId(handle)} IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM myvault.post_replies r WHERE r.post_id = ${postId(j)} AND r.body = ${q(body)});`);
  });
  lines.push(...conversationsDemo(as, testId, fauxId));
  lines.push(...echangesDemo(as, testId, fauxId));
  lines.push("SELECT set_config('myvault.user_id', '', true);", "COMMIT;", "");
  return lines.join("\n");
}

// Remet un mot de passe à un compte de l'essai qui a perdu le sien (pas
// d'e-mail sur l'essai). Reçoit seulement l'empreinte scrypt, calculée hors
// du serveur : le mot de passe lui-même n'apparaît nulle part. Ferme les
// sessions du compte, efface les compteurs de tentatives de connexion, puis
// affiche l'adresse e-mail du compte.
function motDePasse(nom, empreinte) {
  if (typeof nom !== "string" || !/^[\p{L}\p{N} _.-]{1,70}$/u.test(nom.trim()))
    throw Error("Nom de compte non valide.");
  if (
    typeof empreinte !== "string" ||
    !/^scrypt\$32768\$8\$3\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(empreinte)
  )
    throw Error("Empreinte de mot de passe non valide.");
  nom = nom.trim();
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
    "CREATE TEMP TABLE cible(id uuid) ON COMMIT DROP;",
    `INSERT INTO cible SELECT u.id FROM myvault.users u
  LEFT JOIN myvault.profiles p ON p.user_id = u.id
  WHERE (lower(btrim(u.display_name)) = lower(${q(nom)}) OR p.handle = lower(${q(nom)}))
    AND u.email NOT LIKE '%@faux-joueur.invalid';`,
    `DO $compte$
DECLARE n integer := (SELECT count(*) FROM cible);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Refusé : % compte(s) trouvé(s) à ce nom, il en faut exactement un.', n;
  END IF;
END
$compte$;`,
    `UPDATE myvault.users SET password_hash = ${q(empreinte)} WHERE id = (SELECT id FROM cible);`,
    "DELETE FROM myvault_auth.sessions WHERE user_id = (SELECT id FROM cible);",
    "DELETE FROM myvault_auth.rate_limits WHERE bucket LIKE 'login-%';",
    `SELECT left(u.email, 1) || '***@' || split_part(u.email, '@', 2) AS adresse, u.display_name AS nom, p.handle AS pseudo
  FROM myvault.users u LEFT JOIN myvault.profiles p ON p.user_id = u.id
  WHERE u.id = (SELECT id FROM cible);`,
    "COMMIT;",
    "",
  ].join("\n");
}

// Ajoute des pièces (Boutique, migration 048) à un vrai compte de l'essai,
// pour essayer les achats. Base d'essai seulement ; 100 000 au plus d'un
// coup. Affiche le nouveau solde.
function pieces(nom, quantite) {
  if (typeof nom !== "string" || !/^[\p{L}\p{N} _.-]{1,70}$/u.test(nom.trim()))
    throw Error("Nom de compte non valide.");
  const n = Number(quantite);
  if (!Number.isInteger(n) || n < 1 || n > 100000)
    throw Error("Nombre de pièces non valide (1 à 100 000).");
  nom = nom.trim();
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
    "CREATE TEMP TABLE cible(id uuid) ON COMMIT DROP;",
    `INSERT INTO cible SELECT u.id FROM myvault.users u
  LEFT JOIN myvault.profiles p ON p.user_id = u.id
  WHERE (lower(btrim(u.display_name)) = lower(${q(nom)}) OR p.handle = lower(${q(nom)}))
    AND u.email NOT LIKE '%@faux-joueur.invalid';`,
    `DO $pieces$
DECLARE
  n integer := (SELECT count(*) FROM cible);
  joueur uuid := (SELECT id FROM cible LIMIT 1);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Refusé : % compte(s) trouvé(s) à ce nom, il en faut exactement un.', n;
  END IF;
  PERFORM set_config('myvault.user_id', joueur::text, true);
  INSERT INTO myvault.player_xp(user_id) VALUES (joueur) ON CONFLICT DO NOTHING;
  UPDATE myvault.player_xp SET coins = coins + ${n}, updated_at = now() WHERE user_id = joueur;
END
$pieces$;`,
    `SELECT set_config('myvault.user_id', (SELECT id FROM cible)::text, true) IS NOT NULL AS ok;`,
    `SELECT u.display_name AS nom, p.handle AS pseudo, x.coins AS pieces
  FROM myvault.users u LEFT JOIN myvault.profiles p ON p.user_id = u.id
  JOIN myvault.player_xp x ON x.user_id = u.id
  WHERE u.id = (SELECT id FROM cible);`,
    "COMMIT;",
    "",
  ].join("\n");
}

// Retire à un vrai compte de l'essai les thèmes gagnés avec des boosters
// ACHETÉS dans la Boutique (raison « achat-… », server/boutique.cjs), pour
// refaire les ouvertures. Ne touche ni aux thèmes offerts (bienvenue,
// niveaux), ni aux boosters encore fermés, ni au solde, ni à l'historique des
// achats. Si le thème porté est retiré, le compte revient au thème DexVault.
// Affiche les thèmes retirés (de quoi les remettre) puis ce qui reste.
// `essai` : montre la même chose puis annule tout (« voir-themes »).
function retirerThemes(nom, { essai = false } = {}) {
  if (typeof nom !== "string" || !/^[\p{L}\p{N} _.-]{1,70}$/u.test(nom.trim()))
    throw Error("Nom de compte non valide.");
  nom = nom.trim();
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
    "CREATE TEMP TABLE cible(id uuid) ON COMMIT DROP;",
    `INSERT INTO cible SELECT u.id FROM myvault.users u
  LEFT JOIN myvault.profiles p ON p.user_id = u.id
  WHERE (lower(btrim(u.display_name)) = lower(${q(nom)}) OR p.handle = lower(${q(nom)}))
    AND u.email NOT LIKE '%@faux-joueur.invalid';`,
    `DO $themes$
DECLARE n integer := (SELECT count(*) FROM cible);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Refusé : % compte(s) trouvé(s) à ce nom, il en faut exactement un.', n;
  END IF;
  PERFORM set_config('myvault.user_id', (SELECT id FROM cible)::text, true);
END
$themes$;`,
    "CREATE TEMP TABLE retires(reason text, theme text, opened_at timestamptz) ON COMMIT DROP;",
    `WITH d AS (DELETE FROM myvault.boosters
    WHERE user_id = (SELECT id FROM cible) AND reason LIKE 'achat-%' AND theme IS NOT NULL
    RETURNING reason, theme, opened_at)
INSERT INTO retires SELECT * FROM d;`,
    `UPDATE myvault.profiles SET banner = 'dexvault', updated_at = now()
  WHERE user_id = (SELECT id FROM cible) AND banner IN (SELECT theme FROM retires);`,
    "SELECT theme AS theme_retire, reason, opened_at FROM retires ORDER BY opened_at;",
    `SELECT reason AS booster_garde, theme FROM myvault.boosters
  WHERE user_id = (SELECT id FROM cible) ORDER BY created_at;`,
    `SELECT u.display_name AS nom, p.handle AS pseudo, p.banner AS theme_porte, x.coins AS pieces
  FROM myvault.users u LEFT JOIN myvault.profiles p ON p.user_id = u.id
  LEFT JOIN myvault.player_xp x ON x.user_id = u.id
  WHERE u.id = (SELECT id FROM cible);`,
    essai ? "ROLLBACK;" : "COMMIT;",
    "",
  ].join("\n");
}

// Offre les décors légendaires (server/rewards.cjs, gagnés aux niveaux 20 à
// 100) à un vrai compte de l'essai, pour les voir dans Personnaliser. Base
// d'essai seulement ; le niveau, l'XP et les éclats ne changent pas.
// Rejouable. Affiche les décors légendaires du compte.
function decorsLegendaires(nom) {
  if (typeof nom !== "string" || !/^[\p{L}\p{N} _.-]{1,70}$/u.test(nom.trim()))
    throw Error("Nom de compte non valide.");
  nom = nom.trim();
  const { LEGEND_DECORS } = require("../server/rewards.cjs");
  const decors = Object.keys(LEGEND_DECORS).map((id) => q("decor:" + id));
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
    "CREATE TEMP TABLE cible(id uuid) ON COMMIT DROP;",
    `INSERT INTO cible SELECT u.id FROM myvault.users u
  LEFT JOIN myvault.profiles p ON p.user_id = u.id
  WHERE (lower(btrim(u.display_name)) = lower(${q(nom)}) OR p.handle = lower(${q(nom)}))
    AND u.email NOT LIKE '%@faux-joueur.invalid';`,
    `DO $decors$
DECLARE
  n integer := (SELECT count(*) FROM cible);
  joueur uuid := (SELECT id FROM cible LIMIT 1);
BEGIN
  IF n <> 1 THEN
    RAISE EXCEPTION 'Refusé : % compte(s) trouvé(s) à ce nom, il en faut exactement un.', n;
  END IF;
  PERFORM set_config('myvault.user_id', joueur::text, true);
  INSERT INTO myvault.rewards(user_id, reward)
    SELECT joueur, reward FROM unnest(ARRAY[${decors.join(", ")}]) AS offert(reward)
    ON CONFLICT DO NOTHING;
END
$decors$;`,
    `SELECT u.display_name AS nom, p.handle AS pseudo, r.reward AS decor
  FROM myvault.users u LEFT JOIN myvault.profiles p ON p.user_id = u.id
  JOIN myvault.rewards r ON r.user_id = u.id AND r.reward LIKE 'decor:%'
  WHERE u.id = (SELECT id FROM cible) ORDER BY r.reward;`,
    "COMMIT;",
    "",
  ].join("\n");
}

// Retire les faux joueurs (comptes @faux-joueur.invalid sans mot de passe)
// et tout ce qui leur appartient : publications, annonces, échanges,
// messages, abonnements… comme « Supprimer mon compte », compte par compte.
// Les vrais comptes gardent leur collection et leurs propres publications.
// Rejouable : sans faux joueur, ne fait rien. « faux-joueurs » les remet.
function supprimerFauxJoueurs() {
  return [
    "\\set ON_ERROR_STOP on",
    "BEGIN;",
    `DO $garde$
BEGIN
  IF current_database() <> '${BASE}' THEN
    RAISE EXCEPTION 'Refusé : la suppression des faux joueurs est réservée à la base ${BASE}.';
  END IF;
END
$garde$;`,
    `DO $suppression$
DECLARE
  f record;
  total integer := 0;
BEGIN
  FOR f IN SELECT id FROM myvault.users
    WHERE email LIKE '%@faux-joueur.invalid'
      AND password_hash = 'compte-fictif-sans-mot-de-passe'
  LOOP
    PERFORM set_config('myvault.user_id', f.id::text, true);
    DELETE FROM myvault.collection_snapshots WHERE owner_id = f.id;
    DELETE FROM myvault.value_history WHERE owner_id = f.id;
    DELETE FROM myvault.profiles WHERE user_id = f.id;
    DELETE FROM myvault.users WHERE id = f.id;
    total := total + 1;
  END LOOP;
  RAISE NOTICE '% faux joueur(s) supprimé(s).', total;
END
$suppression$;`,
    `SELECT count(*) AS faux_joueurs_restants FROM myvault.users
  WHERE email LIKE '%@faux-joueur.invalid';`,
    "COMMIT;",
    "",
  ].join("\n");
}

module.exports = {
  installation,
  supprimerFauxJoueurs,
  compteDemo,
  motDePasse,
  pieces,
  decorsLegendaires,
  retirerThemes,
  collectionDemo,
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
  else if (what === "supprimer-faux-joueurs")
    process.stdout.write(supprimerFauxJoueurs());
  else if (what === "droits") process.stdout.write(droits());
  else if (what === "migrations") process.stdout.write(nouvellesMigrations());
  else if (what === "compte-demo")
    process.stdout.write(compteDemo(process.argv[3]));
  else if (what === "mot-de-passe")
    process.stdout.write(motDePasse(process.argv[3], process.argv[4]));
  else if (what === "pieces")
    process.stdout.write(pieces(process.argv[3], process.argv[4]));
  else if (what === "decors-legendaires")
    process.stdout.write(decorsLegendaires(process.argv[3]));
  else if (what === "retirer-themes")
    process.stdout.write(retirerThemes(process.argv[3]));
  else if (what === "voir-themes")
    process.stdout.write(retirerThemes(process.argv[3], { essai: true }));
  else {
    console.error(
      "Usage : node scripts/beta-database.cjs installation|migrations|faux-joueurs|supprimer-faux-joueurs|droits|compte-demo NOM|mot-de-passe NOM EMPREINTE|pieces NOM NOMBRE|decors-legendaires NOM|voir-themes NOM|retirer-themes NOM",
    );
    process.exit(2);
  }
}
