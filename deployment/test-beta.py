"""Tests de deployment/beta.py, sans serveur ni API.

Vérifie que l'essai ne peut viser ni le site ni la base de production, que
myvault.env de l'essai est correct, et que l'installation du code fonctionne
vraiment (dans un dossier temporaire) sans toucher à myvault.env.
"""
import importlib.util
import os
import pathlib
import subprocess
import tarfile
import tempfile

here = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("beta", here / "beta.py")
beta = importlib.util.module_from_spec(spec)
spec.loader.exec_module(beta)

beta.garde_fous()
assert beta.DOSSIER_TRAVAIL == "beta-dexvault/myvault-app", "dossier relatif au compte"
assert beta.BASE != "myvault_v2" and beta.ROLE_SITE != "myvault_authapp"
assert not beta.APP.startswith("/home/myvault/MyVault-comptes")


def refuse(fonction, *args):
    try:
        fonction(*args)
    except SystemExit:
        return
    raise AssertionError("aurait dû refuser")


prod = {"id": 1106271, "addresses": ["dexvault.fr", "www.dexvault.fr"]}
essai = {"id": 42, "addresses": ["beta.dexvault.fr/"]}
assert beta.site_beta([prod, essai])["id"] == 42
refuse(beta.site_beta, [prod])  # pas de site d'essai
refuse(beta.site_beta, [prod, essai, {"id": 43, "addresses": ["beta.dexvault.fr"]}])  # ambigu
refuse(beta.site_beta, [{"id": 44, "addresses": ["beta.dexvault.fr", "dexvault.fr"]}])  # mélangé
refuse(beta.site_beta, [{"id": 1106271, "addresses": ["beta.dexvault.fr"]}])  # numéro de la production

env = beta.fichier_env("mot de passe é", "a" * 64)
assert "PUBLIC_ORIGIN=https://beta.dexvault.fr\n" in env
assert "ACCES_DEVELOPPEMENT=*\n" in env
assert "PGDATABASE=myvault_beta\n" in env and "PGUSER=myvault_betaapp\n" in env
assert "mot de passe" not in env, "mot de passe encodé, comme en production"
lu = beta.lire_reglages_pg(env)
assert lu["PGPASSWORD"] == "mot de passe é" and lu["PGDATABASE"] == "myvault_beta"
proprio = beta.lire_reglages_pg(beta.fichier_proprietaire("x" * 40))
assert proprio["PGUSER"] == "myvault_beta" and proprio["PGPASSWORD"] == "x" * 40
# Renouvellement des secrets : seules les lignes visées changent.
ancien = env + "# Notifications sur le téléphone (deployment/beta.py)\nVAPID_PUBLIC_KEY=pub\nVAPID_PRIVATE_KEY=priv\nVAPID_SUBJECT=https://beta.dexvault.fr\n"
neuf = beta.env_renouvele(ancien, "nouveau é", "b" * 64)
assert "VAPID" not in neuf and "Notifications sur le téléphone" not in neuf, "clés des notifications retirées"
assert "AUTH_SECRET=" + "b" * 64 + "\n" in neuf and "a" * 64 not in neuf
assert beta.lire_reglages_pg(neuf)["PGPASSWORD"] == "nouveau é"
assert neuf.count("PGPASSWORD_B64=") == 1 and "\nPGPASSWORD=" not in neuf
for ligne in ("PUBLIC_ORIGIN=https://beta.dexvault.fr", "ACCES_DEVELOPPEMENT=*", "PGUSER=myvault_betaapp", "TRUST_PROXY=1"):
    assert ligne + "\n" in neuf, ligne
assert neuf.splitlines()[0] == env.splitlines()[0], "ordre gardé"
# Ancien format (PGPASSWORD en clair) : remplacé par la version encodée.
vieux = beta.env_renouvele("PGHOST=h\nPGDATABASE=b\nPGUSER=x\nPGPASSWORD=vieux\nAUTH_SECRET=c\n", "m", "d" * 64)
assert "vieux" not in vieux and beta.lire_reglages_pg(vieux)["PGPASSWORD"] == "m"
p2 = beta.proprietaire_renouvele(beta.fichier_proprietaire("x" * 40), "y" * 40)
assert beta.lire_reglages_pg(p2)["PGPASSWORD"] == "y" * 40 and "PGUSER=myvault_beta\n" in p2
assert "/admin-beta" in beta.ADMIN and not beta.ADMIN.startswith(beta.DOSSIER + "/"), "hors du site"

try:
    beta.script_installation("HEAD; rm -rf /")
    raise AssertionError("commit non vérifié")
except AssertionError as e:
    if "non vérifié" in str(e):
        raise

# Installation réelle du code dans un dossier temporaire.
with tempfile.TemporaryDirectory() as tmp:
    app = pathlib.Path(tmp) / "myvault-app"
    (app / "dist").mkdir(parents=True)
    (app / "dist" / "ancien.js").write_text("ancien")
    (app / "myvault.env").write_text("SECRET=garde\n")
    source = pathlib.Path(tmp) / "source"
    for f in ("dist/index.html", "server/start.cjs", "node_modules/pg/index.js", "package.json"):
        (source / f).parent.mkdir(parents=True, exist_ok=True)
        (source / f).write_text(f)
    with tarfile.open(app / ".publication.tar.gz", "w:gz") as t:
        for d in ("dist", "server", "node_modules", "package.json"):
            t.add(source / d, arcname=d)
    commit = "0" * 40
    script = beta.script_installation(commit).replace(beta.APP, str(app))
    r = subprocess.run(["bash", "-c", script], capture_output=True, text=True)
    assert r.returncode == 0 and "OK" in r.stdout, r.stderr
    assert (app / "myvault.env").read_text() == "SECRET=garde\n", "myvault.env intact"
    assert not (app / "dist" / "ancien.js").exists(), "ancienne version retirée"
    assert (app / "server" / "start.cjs").exists() and (app / "node_modules" / "pg" / "index.js").exists()
    assert (app / ".myvault-version").read_text().strip() == commit
    assert sorted(p.name for p in app.iterdir()) == [
        ".myvault-version", "dist", "myvault.env", "node_modules", "package.json", "server"
    ]
    # Sans myvault.env, rien n'est remplacé.
    (app / "myvault.env").unlink()
    with tarfile.open(app / ".publication.tar.gz", "w:gz") as t:
        for d in ("dist", "server", "node_modules", "package.json"):
            t.add(source / d, arcname=d)
    r = subprocess.run(["bash", "-c", script], capture_output=True, text=True)
    assert r.returncode != 0 and (app / "server" / "start.cjs").exists()

# Clés des notifications : créées une seule fois dans myvault.env, droits
# 640 gardés, clé privée jamais affichée, lisibles par server/push.cjs.
racine = here.parent
with tempfile.TemporaryDirectory() as tmp:
    fichier = pathlib.Path(tmp) / "myvault.env"
    fichier.write_text(beta.fichier_env("mdp", "b" * 64))
    os.chmod(fichier, 0o640)
    commande = ["node", "-e", beta.SCRIPT_CLES_NOTIFICATIONS, str(fichier)]
    r = subprocess.run(commande, capture_output=True, text=True, check=True)
    assert r.stdout.startswith("CREE "), r.stdout
    texte = fichier.read_text()
    privee = next(l for l in texte.splitlines() if l.startswith("VAPID_PRIVATE_KEY="))
    assert privee.split("=", 1)[1] not in r.stdout, "clé privée jamais affichée"
    assert "VAPID_SUBJECT=https://beta.dexvault.fr\n" in texte
    assert "ACCES_DEVELOPPEMENT=*\n" in texte, "le reste du fichier est gardé"
    assert (fichier.stat().st_mode & 0o777) == 0o640, "droits 640 gardés"
    r = subprocess.run(commande, capture_output=True, text=True, check=True)
    assert r.stdout.strip() == "DEJA" and fichier.read_text() == texte, "une seule fois"
    verifier = (
        "const fs=require('fs');const env=Object.fromEntries(fs.readFileSync(process.argv[1],'utf8')"
        ".split('\\n').filter(l=>l.includes('=')&&!l.startsWith('#')).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]));"
        "const k=require(process.argv[2]).vapidKeys(env);console.log(k&&k.subject)"
    )
    r = subprocess.run(["node", "-e", verifier, str(fichier), str(racine / "server" / "push.cjs")],
                       capture_output=True, text=True, check=True)
    assert r.stdout.strip() == "https://beta.dexvault.fr", r.stdout + r.stderr
    assert "bash" not in beta.commande_cles_notifications() and str(fichier) not in beta.commande_cles_notifications()

print("PASS: essai beta — garde-fous, myvault.env, installation du code et clés des notifications.")
