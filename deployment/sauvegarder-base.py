"""Sauvegarde quotidienne de la base de dexvault.fr, sur le serveur alwaysdata.

Lancé chaque nuit par GitHub Actions (.github/workflows/sauvegarde-base.yml).

- Se connecte en SSH avec les mêmes identifiants et la même vérification
  d'identité du serveur que la publication.
- Lit les paramètres PostgreSQL dans `myvault.env` (jamais affichés).
- Sur le serveur, `pg_dump` écrit la base compressée dans
  `~/sauvegardes-myvault/`, dossier privé (droits 700, fichiers 600), hors du
  site. La copie est contrôlée (gzip valide, fin de sauvegarde présente) avant
  de remplacer la précédente : il reste toujours exactement une sauvegarde,
  celle des dernières 24 heures.
- Rien ne quitte le serveur : aucune donnée d'utilisateur ne passe par GitHub.

Restauration (à faire seulement à la demande du propriétaire) :
    gzip -dc ~/sauvegardes-myvault/myvault-AAAA-MM-JJ-HHMM.sql.gz | psql
avec les mêmes variables PG* que le site.
"""
import base64
import binascii
import hashlib
import hmac
import os
import shlex
import socket
import sys
from contextlib import contextmanager

HOST = "ssh-myvault.alwaysdata.net"
FINGERPRINT = "5i/vJYokzNsnXAeHkwzEm+3kxPQWwsRzwXFPQ7oOvNI"
ROOT = "/home/myvault/MyVault-comptes/myvault-app"
ENV_FILE = ROOT + "/myvault.env"
BACKUP_DIR = "/home/myvault/sauvegardes-myvault"
PG_KEYS = ("PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD")


def read_pg_settings(text):
    """Extrait les variables PG* d'un fichier .env (KEY=VALUE, guillemets permis)."""
    settings = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.removeprefix("export ").strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        if key in PG_KEYS or key == "PGPASSWORD_B64":
            settings[key] = value
    # Le site range le mot de passe encodé en base64 (voir server/start.cjs).
    encoded = settings.pop("PGPASSWORD_B64", "")
    if encoded and not settings.get("PGPASSWORD"):
        try:
            settings["PGPASSWORD"] = base64.b64decode(encoded, validate=True).decode()
        except (binascii.Error, UnicodeDecodeError):
            raise ValueError("PGPASSWORD_B64 illisible dans myvault.env") from None
    missing = [k for k in PG_KEYS if k != "PGPORT" and not settings.get(k)]
    if missing:
        raise ValueError("Paramètres manquants dans myvault.env : " + ", ".join(missing))
    return settings


def with_backup_account(settings, environ):
    """Compte PostgreSQL dédié à la sauvegarde (secrets GitHub facultatifs
    MYVAULT_BACKUP_PGUSER / MYVAULT_BACKUP_PGPASSWORD). Le compte du site a des
    droits volontairement limités et ne peut pas tout lire."""
    user, password = environ.get("BACKUP_PGUSER", ""), environ.get("BACKUP_PGPASSWORD", "")
    if user and password:
        return {**settings, "PGUSER": user, "PGPASSWORD": password}
    return settings


def remote_script(settings):
    """Commande lancée sur le serveur. Le mot de passe n'y figure pas : il est
    lu sur l'entrée standard, il n'apparaît donc ni dans les journaux ni dans
    la liste des processus."""
    exports = " ".join(
        f"{k}={shlex.quote(settings[k])}" for k in PG_KEYS if k != "PGPASSWORD" and settings.get(k)
    )
    return f"""set -euo pipefail
umask 077
IFS= read -r PGPASSWORD
export PGPASSWORD {exports}
dir={shlex.quote(BACKUP_DIR)}
mkdir -p "$dir"
chmod 700 "$dir"
name="myvault-$(date -u +%Y-%m-%d-%H%M).sql.gz"
tmp="$dir/.$name.part"
trap 'rm -f "$tmp"' EXIT
pg_dump --no-owner --no-privileges --enable-row-security | gzip -9 > "$tmp"
gzip -t "$tmp"
gzip -dc "$tmp" | tail -n 5 | grep -q 'PostgreSQL database dump complete'
mv "$tmp" "$dir/$name"
trap - EXIT
find "$dir" -maxdepth 1 -name 'myvault-*.sql.gz' ! -name "$name" -delete
echo "OK $name $(stat -c %s "$dir/$name")"
"""


@contextmanager
def open_server():
    """Connexion SSH avec vérification de l'identité du serveur."""
    import paramiko

    with socket.create_connection((HOST, 22), timeout=20) as sock:
        with paramiko.Transport(sock) as transport:
            transport.get_security_options().key_types = ("ssh-ed25519",)
            transport.start_client(timeout=20)
            key = transport.get_remote_server_key()
            fingerprint = base64.b64encode(hashlib.sha256(key.asbytes()).digest()).decode().rstrip("=")
            if key.get_name() != "ssh-ed25519" or not hmac.compare_digest(fingerprint, FINGERPRINT):
                raise RuntimeError("Empreinte ED25519 différente de celle publiée par alwaysdata.")
            print("Identité ED25519 du serveur vérifiée.", flush=True)
            transport.auth_password(os.environ["SFTP_USER"], os.environ["SFTP_PASSWORD"], fallback=False)
            yield transport


def server_settings(transport):
    """Paramètres PG* du site, avec le compte dédié s'il est configuré."""
    with transport.open_sftp_client() as sftp:
        with sftp.open(ENV_FILE, "r") as handle:
            settings = read_pg_settings(handle.read().decode())
    print(
        "Compte PostgreSQL : "
        + ("dédié à la sauvegarde" if os.environ.get("BACKUP_PGUSER") else "celui du site"),
        flush=True,
    )
    return with_backup_account(settings, os.environ)


def main():
    with open_server() as transport:
        settings = server_settings(transport)
        channel = transport.open_session(timeout=20)
        channel.settimeout(900)
        channel.exec_command("bash -c " + shlex.quote(remote_script(settings)))
        channel.sendall((settings["PGPASSWORD"] + "\n").encode())
        channel.shutdown_write()
        out = channel.makefile("r").read().decode(errors="replace")
        err = channel.makefile_stderr("r").read().decode(errors="replace")
        status = channel.recv_exit_status()
    result = next((l for l in out.splitlines() if l.startswith("OK ")), "")
    if status != 0 or not result:
        print("::error::La sauvegarde a échoué (code %s)." % status)
        # Les messages d'erreur de pg_dump ne contiennent pas le mot de passe.
        print(err.strip()[-2000:])
        if "permission denied" in err:
            print(
                "::error::Le compte PostgreSQL n'a pas le droit de tout lire. Ajouter les secrets "
                "MYVAULT_BACKUP_PGUSER et MYVAULT_BACKUP_PGPASSWORD (compte principal de la base)."
            )
        sys.exit(1)
    _, name, size = result.split()
    print(f"Sauvegarde {name} enregistrée ({int(size) / 1024:.0f} Ko) ; la précédente a été supprimée.")


if __name__ == "__main__":
    main()
