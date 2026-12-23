"""Tests de deployment/production.py, sans serveur ni API.

Vérifie que l'outil ne peut viser que le vrai site et sa base (jamais
l'essai), qu'il n'affiche aucun secret, et que la mise en place du code, le
retour arrière, la sauvegarde et les réglages fonctionnent vraiment, dans un
dossier temporaire (psql et pg_dump remplacés par des imitations).
"""
import importlib.util
import os
import pathlib
import subprocess
import tarfile
import tempfile

here = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("production", here / "production.py")
prod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prod)

prod.garde_fous()
assert prod.SITE == 1106271 and prod.BASE == "myvault_v2"
assert prod.APP == "/home/myvault/MyVault-comptes/myvault-app"
assert not prod.APP.startswith(prod.BETA_DOSSIER)


def refuse(fonction, *args):
    try:
        fonction(*args)
    except (SystemExit, AssertionError):
        return
    raise AssertionError("aurait dû refuser")


# Le bon site seulement.
bon = {"id": 1106271, "type": "nodejs", "addresses": ["dexvault.fr/", "www.dexvault.fr"]}
assert prod.site_valide(bon)
assert not prod.site_valide({**bon, "id": 42})
assert not prod.site_valide({**bon, "type": "static"})
assert not prod.site_valide({**bon, "addresses": ["beta.dexvault.fr"]})
assert not prod.site_valide({**bon, "addresses": ["dexvault.fr", "beta.dexvault.fr"]})

# Variables réglées dans alwaysdata : noms lus, valeurs jamais affichées.
site_env = prod.env_du_site({"environment": "SMTP_HOST=smtp-x.alwaysdata.net SMTP_PORT=587\nSMTP_PASSWORD='a b'\r\nMAIL_FROM=DexVault <n@d.fr>"})
assert sorted(site_env) == ["MAIL_FROM", "SMTP_HOST", "SMTP_PASSWORD", "SMTP_PORT"], site_env
assert prod.env_du_site({}) == {} and prod.env_du_site({"environment": None}) == {}
commande = prod.resume_commande({"command": "SMTP_PASSWORD=secret node --env-file=/home/x/myvault.env server/start.cjs"})
assert "secret" not in commande and "--env-file=/home/x/myvault.env" in commande, commande

# Réglages : la base de production, le compte propriétaire des secrets.
env = prod.lire_env(
    "# commentaire\nPUBLIC_ORIGIN=https://dexvault.fr\nPGHOST=pg.exemple\nPGDATABASE=myvault_v2\n"
    "PGUSER=myvault_authapp\nPGPASSWORD_B64=c2VjcmV0\nAUTH_SECRET='abc'\nexport SMTP_HOST=\"smtp\"\n"
)
assert env["AUTH_SECRET"] == "abc" and env["SMTP_HOST"] == "smtp"
secrets = {"PROD_PGUSER": "myvault", "PROD_PGPASSWORD": "mdp"}
pg = prod.reglages_pg(env, secrets)
assert pg == {"PGHOST": "pg.exemple", "PGPORT": "5432", "PGDATABASE": "myvault_v2",
              "PGUSER": "myvault", "PGPASSWORD": "mdp"}
refuse(prod.reglages_pg, {**env, "PGDATABASE": "myvault_beta"}, secrets)
refuse(prod.reglages_pg, env, {})
refuse(prod.reglages_pg, env, {"PROD_PGUSER": "myvault_beta", "PROD_PGPASSWORD": "x"})
assert "mdp" not in prod.exports_pg(pg), "mot de passe jamais dans la commande"

# Résumé : aucune valeur secrète.
resume = "\n".join(prod.resume_reglages({**env, "SIGNALEMENTS_EMAIL": "moi@exemple.fr"}))
assert "abc" not in resume and "moi@exemple.fr" not in resume and "smtp\n" not in resume
assert "AUTH_SECRET : présent" in resume and "VAPID_PRIVATE_KEY : ABSENT" in resume
assert "réservé à slaytthd" in resume

# Réglages ajoutés : seulement ce qui manque, jamais rien de retiré.
assert prod.ajouts_env(env) == ["ACCES_DEVELOPPEMENT=*"]
assert prod.ajouts_env({**env, "ACCES_DEVELOPPEMENT": "slaytthd"}) == []
assert prod.ajouts_env(env, "alerte@exemple.fr") == ["ACCES_DEVELOPPEMENT=*", "SIGNALEMENTS_EMAIL=alerte@exemple.fr"]
assert prod.ajouts_env({**env, "SIGNALEMENTS_EMAIL": "a@b.fr"}, "c@d.fr") == ["ACCES_DEVELOPPEMENT=*"]
refuse(prod.ajouts_env, env, "pas une adresse")
refuse(prod.ajouts_env, env, "a@b.fr\nAUTH_SECRET=x")

# Migrations à faire : les manquantes, numéros absents permis.
locales = prod.versions_locales()
assert 25 not in locales and 20 in locales and max(locales) >= 39
assert prod.migrations_a_faire(list(range(1, 20)), locales) == [v for v in locales if v >= 20]
assert prod.migrations_a_faire(locales, locales) == []

# Commit vérifié avant d'entrer dans une commande.
refuse(prod.script_basculer, "HEAD; rm -rf /")
refuse(prod.script_preparer, "abc")
refuse(prod.script_sauvegarde, pg, "aujourd'hui")
refuse(prod.script_ajouts_env, ["X=1\nrm -rf /"])

# Le SQL des migrations : base de production, une transaction.
sql = subprocess.check_output(["node", str(here.parent / "scripts/production-database.cjs"), "migrations"]).decode()
assert sql.count("BEGIN;") == 1 and sql.count("COMMIT;") == 1
assert "current_database() <> 'myvault_v2'" in sql and "myvault_beta" not in sql
assert "Migration 020_" in sql and "025_" not in sql and "\\if :deja" in sql

# Répétition : SQL de la copie seulement, la vraie base jamais modifiée.
sql_rep = subprocess.check_output(
    ["node", str(here.parent / "scripts/production-database.cjs"), "migrations", "myvault_repetition"]).decode()
assert "current_database() <> 'myvault_repetition'" in sql_rep and "'myvault_v2'" not in sql_rep
assert subprocess.run(["node", str(here.parent / "scripts/production-database.cjs"), "migrations", "myvault_beta"],
                      capture_output=True).returncode != 0, "la base d'essai est refusée"
script_rep = prod.script_repetition(pg)
assert "mdp" not in script_rep, "mot de passe jamais dans la commande"
assert "unset PGDATABASE" in script_rep
assert "pg_dump -d myvault_v2 -n myvault -n myvault_auth" in script_rep
assert "--single-transaction" in script_rep
# La vraie base n'est ouverte qu'en lecture : pg_dump et SELECT current_database().
assert [l for l in script_rep.splitlines() if "-d myvault_v2" in l and "pg_dump" not in l
        and "SELECT current_database()" not in l] == []
assert prod.REPETITION == "myvault_repetition" and prod.REPETITION != prod.BASE
with tempfile.TemporaryDirectory() as tmp:
    fichier = pathlib.Path(tmp) / "prod.sql"
    fichier.write_bytes(sql.encode())
    refuse(prod.repeter, str(fichier))  # SQL de la vraie base : refusé avant tout appel
sortie_rep = """COPIE 12
AVANT VERSION 19
AVANT LIGNES myvault.users 120
AVANT LIGNES myvault.owned_copies 9000
AVANT LIGNES myvault.adventures 4
AVANT INVISIBLES
Migration 020_retrait_aventure_combats.sql
Migration 040_anciens_jaime.sql
MIGRATIONS 3
APRES VERSION %d
APRES LIGNES myvault.users 120
APRES LIGNES myvault.owned_copies 9000
APRES LIGNES myvault.follows 30
APRES INVISIBLES
FAIT comptes 120
FAIT sans_date 118
FAIT sans_pseudo 7
FAIT demandes_en_attente 5
FAIT abonnements 30
FINI
""" % max(locales)
r = prod.lire_repetition(sortie_rep)
assert r["avant"]["version"] == 19 and r["apres"]["myvault.follows"] == 30 and r["faits"]["sans_date"] == 118
assert r["migrations"] == ["020_retrait_aventure_combats.sql", "040_anciens_jaime.sql"]
lignes, problemes = prod.rapport_repetition(r, locales)
assert problemes == [], problemes
texte = "\n".join(lignes)
assert "myvault.adventures : retirée (4 ligne(s))" in texte and "myvault.follows : nouvelle table, 30" in texte
assert "sans date de naissance (date demandée à l'entrée de l'Espace Commu) : 118" in texte
# Pertes, version en retard, tables illisibles, arrêt en route : signalés.
_, problemes = prod.rapport_repetition(prod.lire_repetition(
    sortie_rep.replace("APRES LIGNES myvault.owned_copies 9000", "APRES LIGNES myvault.owned_copies 8999")), locales)
assert any("owned_copies a perdu" in p for p in problemes)
_, problemes = prod.rapport_repetition(prod.lire_repetition(sortie_rep.replace(
    "AVANT LIGNES myvault.users 120", "AVANT LIGNES myvault.users 120\nAVANT LIGNES myvault.collection_snapshots 9")), locales)
assert any("collection_snapshots a perdu" in p for p in problemes), "les collections sont surveillées"
_, problemes = prod.rapport_repetition(prod.lire_repetition(
    sortie_rep.replace("APRES INVISIBLES", "APRES INVISIBLES myvault.binders").replace("FINI", "")), locales)
assert any("myvault.binders" in p for p in problemes) and any("pas terminée" in p for p in problemes)
_, problemes = prod.rapport_repetition(prod.lire_repetition(sortie_rep.replace(f"APRES VERSION {max(locales)}", "APRES VERSION 30")), locales)
assert any("version" in p for p in problemes)

commit = "0123456789abcdef0123456789abcdef01234567"
with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    app = tmp / "MyVault-comptes" / "myvault-app"
    sauvegardes = tmp / "sauvegardes-myvault"
    prod.APP, prod.SAUVEGARDES = str(app), str(sauvegardes)

    def lancer(script, entree=b"", chemin=None):
        r = subprocess.run(["bash", "-c", script], input=entree, capture_output=True,
                           env={**os.environ, "PATH": f"{chemin}:{os.environ['PATH']}" if chemin else os.environ["PATH"]})
        return r.returncode, r.stdout.decode(), r.stderr.decode()

    # Ancienne version en ligne.
    for f, texte in {"dist/index.html": "ancien", "server/start.cjs": "ancien", "node_modules/x/i.js": "ancien",
                     "myvault.env": "PGDATABASE=myvault_v2\nSECRET=garde\n", "package.json": "{}",
                     ".myvault-version": "ancien-commit\n"}.items():
        (app / f).parent.mkdir(parents=True, exist_ok=True)
        (app / f).write_text(texte)

    # Nouvelle version : archive déballée à côté, puis mise en place.
    paquet = tmp / "paquet"
    for f in ("dist/index.html", "dist/data/catalog.json", "server/start.cjs", "server/app.cjs",
              "server/collection.html", "node_modules/y/i.js", "package.json"):
        (paquet / f).parent.mkdir(parents=True, exist_ok=True)
        (paquet / f).write_text("nouveau")
    with tarfile.open(app / ".publication.tar.gz", "w:gz") as tar:
        for d in ("dist", "server", "node_modules", "package.json"):
            tar.add(paquet / d, arcname=d)
    code, sortie, err = lancer(prod.script_preparer(commit))
    assert code == 0 and "PRET" in sortie, err
    assert (app / "dist/index.html").read_text() == "ancien", "rien remplacé à la préparation"
    code, sortie, err = lancer(prod.script_basculer(commit))
    assert code == 0 and "OK" in sortie, err
    assert (app / "dist/index.html").read_text() == "nouveau"
    assert (app / "dist.precedent/index.html").read_text() == "ancien"
    assert (app / "node_modules.precedent/x/i.js").exists()
    assert (app / "myvault.env").read_text() == "PGDATABASE=myvault_v2\nSECRET=garde\n", "réglages intacts"
    assert (app / ".dexvault-version").read_text().strip() == commit
    assert (app / ".myvault-version").read_text().strip() == "dexvault-" + commit, "ancien outil bloqué"
    assert not (app / ".nouveau").exists()

    # Réglages complétés et clés des notifications, une seule fois.
    (app / "myvault.env").chmod(0o600)
    droits = "0o600"
    code, sortie, err = lancer(prod.script_ajouts_env(["ACCES_DEVELOPPEMENT=*"]))
    assert code == 0 and sortie.strip().endswith("CREE"), err
    texte = (app / "myvault.env").read_text()
    assert texte.startswith("PGDATABASE=myvault_v2\nSECRET=garde\n")
    assert "\nACCES_DEVELOPPEMENT=*\n" in texte and "VAPID_PRIVATE_KEY=" in texte
    assert "VAPID_SUBJECT=https://dexvault.fr" in texte
    code, sortie, err = lancer(prod.script_ajouts_env([]))
    assert code == 0 and sortie.strip().endswith("DEJA") and (app / "myvault.env").read_text() == texte

    # Imitations de psql, pg_dump et gzip -t sur la vraie commande.
    faux = tmp / "faux"
    faux.mkdir()
    journal = tmp / "psql.log"
    (faux / "pg_dump").write_text("#!/bin/sh\necho 'CREATE TABLE t();'\necho '-- PostgreSQL database dump complete'\n")
    (faux / "psql").write_text(
        f"#!/bin/sh\ncase \"$*\" in *current_database*) echo myvault_v2;; *max*) echo 19;; "
        f"*) cat >> {journal};; esac\n"
    )
    for f in faux.iterdir():
        f.chmod(0o755)
    for i in range(5):
        code, sortie, err = lancer(prod.script_sauvegarde(pg, f"2026121{i}-120000"), b"mdp\n", faux)
        assert code == 0 and sortie.startswith("OK avant-publication-"), err
    gardees = sorted(p.name for p in sauvegardes.iterdir())
    assert len(gardees) == 3 and gardees[-1] == "avant-publication-20261214-120000.sql.gz", gardees
    assert oct(sauvegardes.stat().st_mode & 0o777) == "0o700"
    assert all(oct(p.stat().st_mode & 0o777) == "0o600" for p in sauvegardes.iterdir())
    (sauvegardes / "myvault-2026-12-14-0241.sql.gz").write_bytes(b"nuit")  # sauvegarde de nuit : jamais touchée
    code, sortie, err = lancer(prod.script_sauvegarde(pg, "20261215-120000"), b"mdp\n", faux)
    assert (sauvegardes / "myvault-2026-12-14-0241.sql.gz").exists()

    # Retour arrière : base remise depuis la dernière sauvegarde, puis code.
    code, sortie, err = lancer(prod.script_revenir_base(pg), b"mdp\n", faux)
    assert code == 0 and "SAUVEGARDE avant-publication-20261215-120000.sql.gz" in sortie and "OK 19" in sortie, err
    envoye = journal.read_text()
    assert envoye.startswith("BEGIN;\nDROP SCHEMA IF EXISTS myvault CASCADE;") and envoye.rstrip().endswith("COMMIT;")
    assert "CREATE TABLE t();" in envoye
    code, sortie, err = lancer(prod.script_revenir_code())
    assert code == 0 and "OK" in sortie, err
    assert (app / "dist/index.html").read_text() == "ancien"
    assert (app / "server/start.cjs").read_text() == "ancien"
    assert (app / ".myvault-version").read_text() == "ancien-commit\n", "ancien repère remis"
    assert not (app / ".dexvault-version").exists()
    assert not (app / "dist.precedent").exists() and not (app / "dist.annule").exists()
    # L'ancien code ne doit pas s'ouvrir à tous (Combats, Aventure en travaux) :
    # seul le ACCES_DEVELOPPEMENT ajouté par la publication est retiré.
    assert (app / "myvault.env").read_text() == texte.replace(
        "# Ajouté pour la nouvelle version (deployment/production.py)\nACCES_DEVELOPPEMENT=*\n", "")
    assert oct((app / "myvault.env").stat().st_mode & 0o777) == droits
    # Un réglage écrit à la main, ou un retour entre deux versions de DexVault :
    # myvault.env ne change pas.
    for reglages, repere in (("ACCES_DEVELOPPEMENT=*\n", None), (texte, "b" * 40)):
        for d in ("dist", "server", "node_modules"):
            (app / f"{d}.precedent").mkdir()
            (app / f"{d}.precedent/index.html").write_text("ancien")
        if repere:
            (app / ".dexvault-version.precedent").write_text(repere)
        (app / "myvault.env").write_text(reglages)
        code, _, err = lancer(prod.script_revenir_code())
        assert code == 0 and (app / "myvault.env").read_text() == reglages, err
    # Pas d'ancienne version : refus, rien ne bouge.
    code, _, _ = lancer(prod.script_revenir_code())
    assert code != 0 and (app / "dist/index.html").read_text() == "ancien"

print("PASS: outil de production — cibles verrouillées, aucun secret affiché, publication, sauvegarde, réglages et retour arrière.")
