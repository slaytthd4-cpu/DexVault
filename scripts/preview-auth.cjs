// Démonstration locale éphémère. Aucun accès à alwaysdata, aucun e-mail envoyé.
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const { createApp } = require("../server/app.cjs");
(async () => {
  const db = new PGlite();
  for (const file of ["001_initial.sql", "002_auth.sql"])
    await db.exec(fs.readFileSync("database/migrations/" + file, "utf8"));
  await db.exec("CREATE ROLE myvault_authapp NOLOGIN NOSUPERUSER NOBYPASSRLS");
  const grants = fs
    .readFileSync("database/auth-grants.sql", "utf8")
    .replace("GRANT CONNECT ON DATABASE myvault_v2 TO myvault_authapp;", "");
  await db.exec(grants);
  await db.exec(
    fs.readFileSync("database/migrations/003_collection_sync.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/005_account_deletion.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/006_value_history.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/007_profiles.sql", "utf8"),
  );
  await db.exec(fs.readFileSync("database/migrations/008_friends.sql", "utf8"));
  await db.exec(
    fs.readFileSync("database/migrations/009_friend_collection.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/010_push_subscriptions.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/011_badge_showcase.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/014_community.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/015_messages.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/016_moderation.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/017_public_profiles.sql", "utf8"),
  );
  await db.exec(fs.readFileSync("database/migrations/018_posts.sql", "utf8"));
  await db.exec(
    fs.readFileSync("database/migrations/019_explorer.sql", "utf8"),
  );
  await db.exec(fs.readFileSync("database/migrations/021_age.sql", "utf8"));
  await db.exec(
    fs.readFileSync("database/migrations/038_age_espace_commu.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/022_dresseurs.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/023_notifications.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/024_abonnes_vitrine.sql", "utf8"),
  );
  await db.exec(fs.readFileSync("database/migrations/026_marche.sql", "utf8"));
  await db.exec(
    fs.readFileSync("database/migrations/027_messages_en_ligne.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/028_reactions_messages.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/029_authentification.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/030_echanges.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/031_envoyer_post.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync(
      "database/migrations/032_authentification_photos.sql",
      "utf8",
    ),
  );
  await db.exec(
    fs.readFileSync("database/migrations/033_publications_profil.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/034_photo_profil.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/035_connexion_pseudo.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync(
      "database/migrations/036_notifications_completes.sql",
      "utf8",
    ),
  );
  await db.exec(
    fs.readFileSync("database/migrations/037_signaler_echanges.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync(
      "database/migrations/039_commu_ferme_visibilite.sql",
      "utf8",
    ),
  );
  await db.exec(
    fs.readFileSync("database/migrations/040_anciens_jaime.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/041_montrer_en_ligne.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/042_mentions_abonnes.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/043_boosters.sql", "utf8"),
  );
  await db.exec(fs.readFileSync("database/migrations/044_niveaux.sql", "utf8"));
  await db.exec(
    fs.readFileSync("database/migrations/046_objectifs_varies.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/047_recompenses.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/048_pieces_boutique.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/049_choix_notifications.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/050_cotes_scelle.sql", "utf8"),
  );
  await db.exec(
    fs.readFileSync("database/migrations/051_valeur_scelle.sql", "utf8"),
  );
  // Aperçu seulement : le compte qui choisit le pseudo « slaytthd » devient
  // modérateur, pour essayer la page Modération.
  await db.exec(`CREATE FUNCTION myvault.preview_moderator() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = myvault, pg_catalog AS $$ BEGIN
      IF NEW.handle = 'slaytthd' THEN
        INSERT INTO myvault.moderators(user_id) VALUES (NEW.user_id) ON CONFLICT DO NOTHING;
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER preview_moderator AFTER INSERT OR UPDATE OF handle ON myvault.profiles
      FOR EACH ROW EXECUTE FUNCTION myvault.preview_moderator();`);
  await db.exec("SET ROLE myvault_authapp");
  const adapter = {
    query: (q, p) => db.query(q, p),
    transaction: (fn) => db.transaction(fn),
  };
  const port = Number(process.env.PORT || 4173);
  const origin = process.env.PREVIEW_ORIGIN || "http://127.0.0.1:" + port;
  // PREVIEW_PUSH=1 : clés de notifications jetables, pour essayer l'écran.
  let push = null;
  if (process.env.PREVIEW_PUSH === "1") {
    const ecdh = require("node:crypto").createECDH("prime256v1");
    ecdh.generateKeys();
    const raw = ecdh.getPrivateKey();
    push = {
      keys: require("../server/push.cjs").vapidKeys({
        VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"),
        VAPID_PRIVATE_KEY: Buffer.concat([
          Buffer.alloc(32 - raw.length),
          raw,
        ]).toString("base64url"),
        VAPID_SUBJECT: "https://myvault.example",
      }),
    };
  }
  // Nouveautés en cours réservées comme en production (server/dev-access.cjs) :
  // pour les essayer, créer un compte avec le pseudo SlayTthd, ou lancer
  // l'aperçu avec ACCES_DEVELOPPEMENT=*.
  const { devTesters } = require("../server/dev-access.cjs");
  const { app } = createApp(adapter, {
    devTesters: devTesters(process.env.ACCES_DEVELOPPEMENT),
    push,
    origin,
    trustProxy: new URL(origin).protocol === "https:" ? 1 : false,
    secret: require("node:crypto").randomBytes(32).toString("hex"),
  });
  // Vue de contrôle de la connexion dans un viewport de 390 px, en développement seulement.
  app.get("/__qa/mobile", (req, res) => {
    const html = fs
      .readFileSync("dist/index.html", "utf8")
      .replace("<head>", `<head><base href="http://127.0.0.1:${port}/">`);
    const escaped = html.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    res
      .type("html")
      .send(
        `<!doctype html><html lang="fr"><head><title>DexVault — contrôle mobile</title></head><body style="margin:0;background:#070b16;color:white;font:14px sans-serif;text-align:center"><p>Prévisualisation mobile · largeur 390 px</p><iframe title="DexVault mobile" style="width:390px;height:844px;border:0" srcdoc="${escaped}"></iframe></body></html>`,
      );
  });
  app.listen(port, "0.0.0.0", () =>
    console.log("Prévisualisation locale : http://127.0.0.1:" + port),
  );
})().catch(() => {
  console.error("Échec de la prévisualisation locale.");
  process.exit(1);
});
