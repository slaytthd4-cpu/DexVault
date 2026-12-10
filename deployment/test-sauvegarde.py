"""Tests de deployment/sauvegarder-base.py, sans serveur.

Vérifie la lecture de myvault.env, que le mot de passe n'apparaît jamais dans
la commande envoyée au serveur, et que le script tourne vraiment avec un faux
pg_dump : une seule sauvegarde reste, une sauvegarde ratée ne remplace rien.
"""
import importlib.util
import os
import pathlib
import subprocess
import tempfile

here = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("sauvegarde", here / "sauvegarder-base.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

env = """# commentaire
NODE_ENV=production
PGHOST=postgresql-myvault.alwaysdata.net
PGPORT=5432
export PGDATABASE="myvault_base"
PGUSER='myvault'
PGPASSWORD=s3cr3t'avec $(echo piège) espaces
AUTH_SECRET=ne-pas-lire
"""
s = mod.read_pg_settings(env)
assert s["PGDATABASE"] == "myvault_base" and s["PGUSER"] == "myvault"
assert "AUTH_SECRET" not in s
script = mod.remote_script(s)
assert "s3cr3t" not in script, "le mot de passe ne doit pas être dans la commande"
b64 = mod.read_pg_settings(
    "PGHOST=h\nPGDATABASE=d\nPGUSER=u\nPGPASSWORD_B64=" + __import__("base64").b64encode("mot de passe é".encode()).decode() + "\n"
)
assert b64["PGPASSWORD"] == "mot de passe é" and "PGPASSWORD_B64" not in b64
dedicated = mod.with_backup_account(b64, {"BACKUP_PGUSER": "admin", "BACKUP_PGPASSWORD": "x"})
assert dedicated["PGUSER"] == "admin" and dedicated["PGPASSWORD"] == "x"
assert mod.with_backup_account(b64, {"BACKUP_PGUSER": "", "BACKUP_PGPASSWORD": ""}) == b64
try:
    mod.read_pg_settings("PGHOST=x\n")
    raise AssertionError("paramètres manquants non détectés")
except ValueError:
    pass

# Exécution réelle du script avec un faux pg_dump, dans un dossier temporaire.
with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    bindir = tmp / "bin"
    bindir.mkdir()
    fake = bindir / "pg_dump"
    fake.write_text(
        '#!/bin/bash\n[ "$PGPASSWORD" = "$EXPECTED" ] || { echo mauvais mot de passe >&2; exit 3; }\n'
        '[ -n "$FAIL" ] && exit 2\necho "-- contenu"\necho "-- PostgreSQL database dump complete"\n'
    )
    fake.chmod(0o755)
    backups = tmp / "sauvegardes"
    mod.BACKUP_DIR = str(backups)
    run_env = {**os.environ, "PATH": f"{bindir}:{os.environ['PATH']}", "EXPECTED": s["PGPASSWORD"]}
    run = lambda extra={}: subprocess.run(
        ["bash", "-c", mod.remote_script(s)],
        input=s["PGPASSWORD"] + "\n",
        text=True,
        capture_output=True,
        env={**run_env, **extra},
    )
    backups.mkdir()
    old = backups / "myvault-2000-01-01-0000.sql.gz"
    old.write_bytes(b"ancienne")
    r = run()
    assert r.returncode == 0, r.stderr
    files = sorted(p.name for p in backups.iterdir())
    assert len(files) == 1 and files[0] != old.name, files
    assert oct(backups.stat().st_mode & 0o777) == "0o700"
    kept = backups / files[0]
    assert oct(kept.stat().st_mode & 0o777) == "0o600"
    # Une sauvegarde ratée ne supprime pas la précédente et ne laisse rien traîner.
    r = run({"FAIL": "1"})
    assert r.returncode != 0
    assert sorted(p.name for p in backups.iterdir()) == files

print("PASS: sauvegarde — lecture de myvault.env, mot de passe jamais dans la commande, une seule sauvegarde gardée, échec sans perte.")

