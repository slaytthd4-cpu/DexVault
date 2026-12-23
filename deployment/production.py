"""Le vrai site dexvault.fr : contrôle, publication et retour arrière
(docs/PASSAGE.md).

Lancé à la main seulement, depuis GitHub Actions
(.github/workflows/production.yml), avec un mot de confirmation, depuis main.
Les cibles sont écrites en dur ici et vérifiées au démarrage :
- le site alwaysdata 1106271, en Node.js, avec l'adresse dexvault.fr et
  aucune adresse « beta. » ;
- le dossier /home/myvault/MyVault-comptes/myvault-app, dont myvault.env
  pointe vers la base myvault_v2 ;
- jamais le dossier, la base ni les comptes du site d'essai.

Commandes :
  verifier            lecture seule : site, dossier, réglages (noms seulement),
                      version en ligne, version de la base, migrations à faire,
                      nombre de comptes (aucune donnée personnelle)
  publier ARCHIVE SQL sauvegarde complète de la base, migrations manquantes en
                      UNE transaction, puis nouveau code (l'ancien est gardé à
                      côté), réglages manquants, redémarrage
  revenir             remet l'ancien code ET la base sauvegardée juste avant la
                      dernière publication (tout ce qui a été fait depuis est
                      perdu)
  repeter SQL         répétition, sans toucher au site ni à sa base : copie
                      privée de la base (myvault_repetition, créée pour
                      l'occasion), migrations dessus, comptes de lignes avant et
                      après (aucune donnée personnelle), puis copie effacée

Secrets (environnement GitHub « production ») : SSH_USER / SSH_PASSWORD
(accès SSH du compte), PROD_PGUSER / PROD_PGPASSWORD (propriétaire de la base,
pour la sauvegarde et les migrations), ALWAYSDATA_API_TOKEN. Les mots de passe
passent par l'entrée standard des commandes, jamais dans leur texte ni dans
les journaux.
"""
import base64
import binascii
import hashlib
import hmac
import json
import os
import pathlib
import re
import shlex
import socket
import stat
import subprocess
import sys
import urllib.error
import urllib.request
from contextlib import contextmanager

SSH_HOTE = "ssh-myvault.alwaysdata.net"
# Empreinte ED25519 relevée dans alwaysdata → Accès distant → SSH/SFTP.
SSH_EMPREINTE = "5i/vJYokzNsnXAeHkwzEm+3kxPQWwsRzwXFPQ7oOvNI"
PG_CLES = ("PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD")

COMPTE = "myvault"
SITE = 1106271
ADRESSE = "dexvault.fr"
ORIGINE = "https://" + ADRESSE
APP = "/home/myvault/MyVault-comptes/myvault-app"
BASE = "myvault_v2"
# Copie privée de la vraie base pour la répétition : créée puis effacée par
# « repeter », jamais lue par le site. La note sert de garde avant d'effacer.
REPETITION = "myvault_repetition"
NOTE_REPETITION = "Répétition du passage DexVault (temporaire, effacée à la fin)"
SAUVEGARDES = "/home/myvault/sauvegardes-myvault"
# Sauvegarde faite juste avant chaque publication (la sauvegarde de nuit,
# « myvault-*.sql.gz », ne la touche pas). On garde les 3 dernières.
PREFIXE_SAUVEGARDE = "avant-publication-"
GARDEES = 3
DOSSIERS_CODE = ("dist", "server", "node_modules")
# Ce que le site d'essai utilise : interdit ici.
BETA_DOSSIER = "/home/myvault/beta-dexvault"
BETA_NOMS = {"myvault_beta", "myvault_betaapp"}
# Réglages dont on affiche seulement la présence, jamais la valeur.
REGLAGES_SECRETS = ("AUTH_SECRET", "SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM",
                    "SIGNALEMENTS_EMAIL", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY")


def garde_fous():
    """Les cibles de la production ne recoupent jamais celles de l'essai."""
    assert not APP.startswith(BETA_DOSSIER) and not BETA_DOSSIER.startswith(APP)
    assert BASE not in BETA_NOMS
    assert REPETITION not in BETA_NOMS and REPETITION != BASE
    assert not SAUVEGARDES.startswith(APP) and not SAUVEGARDES.startswith(BETA_DOSSIER)


# --- Réglages du site (myvault.env) ------------------------------------------


def lire_env(texte):
    """Clés et valeurs d'un fichier .env (KEY=VALUE, guillemets permis)."""
    valeurs = {}
    for ligne in texte.splitlines():
        ligne = ligne.strip()
        if not ligne or ligne.startswith("#") or "=" not in ligne:
            continue
        cle, valeur = ligne.split("=", 1)
        cle, valeur = cle.removeprefix("export ").strip(), valeur.strip()
        if len(valeur) >= 2 and valeur[0] == valeur[-1] and valeur[0] in "'\"":
            valeur = valeur[1:-1]
        valeurs[cle] = valeur
    return valeurs


def reglages_pg(env, environ):
    """Paramètres de connexion : hôte, port et base du site ; compte et mot de
    passe du propriétaire (secrets PROD_PGUSER / PROD_PGPASSWORD)."""
    if env.get("PGDATABASE") != BASE:
        raise SystemExit(f"Refusé : myvault.env ne pointe pas vers la base {BASE}.")
    utilisateur, mdp = environ.get("PROD_PGUSER", ""), environ.get("PROD_PGPASSWORD", "")
    if not (utilisateur and mdp):
        raise SystemExit("Secrets PROD_PGUSER / PROD_PGPASSWORD manquants (propriétaire de la base).")
    if utilisateur in BETA_NOMS:
        raise SystemExit("Refusé : compte de la base d'essai.")
    if not env.get("PGHOST"):
        raise SystemExit("PGHOST manquant dans myvault.env.")
    return {"PGHOST": env["PGHOST"], "PGPORT": env.get("PGPORT", "5432"),
            "PGDATABASE": BASE, "PGUSER": utilisateur, "PGPASSWORD": mdp}


def resume_reglages(env):
    """Ce qu'on peut afficher des réglages : quelques valeurs publiques et la
    présence des autres (jamais leur valeur)."""
    lignes = [
        "PUBLIC_ORIGIN = " + env.get("PUBLIC_ORIGIN", "(absent)"),
        "ACCES_DEVELOPPEMENT = " + (env["ACCES_DEVELOPPEMENT"] if "ACCES_DEVELOPPEMENT" in env
                                    else "(absent : Espace Commu réservé à slaytthd)"),
    ]
    for cle in REGLAGES_SECRETS:
        lignes.append(f"{cle} : {'présent' if env.get(cle) else 'ABSENT'}")
    return lignes


def ajouts_env(env, signalements=""):
    """Lignes à ajouter à la fin de myvault.env pour la nouvelle version
    (rien n'est jamais modifié ni retiré). Les clés des notifications sont
    créées à part, sur le serveur (cles_notifications)."""
    ajouts = []
    if "ACCES_DEVELOPPEMENT" not in env:
        # Espace Commu, messagerie et profils ouverts à tous les comptes.
        ajouts.append("ACCES_DEVELOPPEMENT=*")
    if signalements and not env.get("SIGNALEMENTS_EMAIL"):
        if not re.fullmatch(r"[^\s@=#\"']+@[^\s@=#\"']+\.[a-z]{2,}", signalements, re.I):
            raise SystemExit("Adresse des signalements non valide.")
        ajouts.append("SIGNALEMENTS_EMAIL=" + signalements)
    return ajouts


# --- API alwaysdata ----------------------------------------------------------


def api(methode, chemin, donnees=None):
    jeton = os.environ["ALWAYSDATA_API_TOKEN"]
    entetes = {"Authorization": "Basic " + base64.b64encode(f"{jeton} account={COMPTE}:".encode()).decode()}
    if donnees is not None:
        entetes["Content-Type"] = "application/json"
    requete = urllib.request.Request(
        "https://api.alwaysdata.com/v1/" + chemin,
        method=methode,
        data=None if donnees is None else json.dumps(donnees).encode(),
        headers=entetes,
    )
    try:
        with urllib.request.urlopen(requete, timeout=30) as reponse:
            texte = reponse.read().decode()
    except urllib.error.HTTPError as erreur:
        raise SystemExit(f"API alwaysdata {methode} {chemin} : {erreur.code} {erreur.read().decode()[:500]}")
    return json.loads(texte) if texte.strip() else None


def site_valide(site):
    adresses = {a.rstrip("/").lower() for a in site.get("addresses") or []}
    return (
        site.get("id") == SITE
        and str(site.get("type", "")).lower() == "nodejs"
        and ADRESSE in adresses
        and not any(a.startswith("beta.") for a in adresses)
    )


def controler_site():
    site = api("GET", f"site/{SITE}/")
    if not site_valide(site):
        raise SystemExit(f"Refusé : le site {SITE} n'est pas le site Node.js de {ADRESSE}.")
    print(f"Site alwaysdata {SITE} ({ADRESSE}, Node.js) vérifié.")
    return site


def env_du_site(site):
    """Variables d'environnement réglées dans l'administration alwaysdata
    (champ « environment » du site, une par ligne ou séparées par des
    espaces). Le site les reçoit en plus de myvault.env."""
    texte = str(site.get("environment") or "")
    lignes = [m for m in re.split(r"[\r\n]+|\s+(?=[A-Za-z_][A-Za-z0-9_]*=)", texte) if m.strip()]
    return lire_env("\n".join(lignes))


def resume_commande(site):
    """La commande de démarrage, sans aucune valeur (KEY=… masqué)."""
    commande = str(site.get("command") or "")
    return re.sub(r"\b([A-Za-z_][A-Za-z0-9_]*)=(?!/)\S+", r"\1=…", commande)


def redemarrer():
    api("POST", f"site/{SITE}/restart/")
    print("Site redémarré.")


# --- Serveur -----------------------------------------------------------------


@contextmanager
def ouvrir_serveur():
    """Connexion SSH, après vérification de l'identité du serveur."""
    import paramiko

    with socket.create_connection((SSH_HOTE, 22), timeout=20) as sock:
        with paramiko.Transport(sock) as transport:
            transport.get_security_options().key_types = ("ssh-ed25519",)
            transport.start_client(timeout=20)
            cle = transport.get_remote_server_key()
            empreinte = base64.b64encode(hashlib.sha256(cle.asbytes()).digest()).decode().rstrip("=")
            if cle.get_name() != "ssh-ed25519" or not hmac.compare_digest(empreinte, SSH_EMPREINTE):
                raise RuntimeError("Empreinte ED25519 différente de celle publiée par alwaysdata.")
            print("Identité ED25519 du serveur vérifiée.", flush=True)
            transport.auth_password(os.environ["SSH_USER"], os.environ["SSH_PASSWORD"], fallback=False)
            yield transport


def commande(transport, script, entree=b"", delai=600):
    """Lance un script bash sur le serveur ; renvoie (code, sortie, erreurs)."""
    canal = transport.open_session(timeout=20)
    canal.settimeout(delai)
    canal.exec_command("bash -c " + shlex.quote(script))
    if entree:
        canal.sendall(entree)
    canal.shutdown_write()
    sortie = canal.makefile("r").read().decode(errors="replace")
    erreurs = canal.makefile_stderr("r").read().decode(errors="replace")
    return canal.recv_exit_status(), sortie, erreurs


def lire_fichier(sftp, chemin):
    try:
        info = sftp.lstat(chemin)
    except FileNotFoundError:
        return None
    if not stat.S_ISREG(info.st_mode):
        raise SystemExit(f"Fichier ordinaire attendu : {chemin}")
    with sftp.open(chemin, "rb") as f:
        return f.read().decode()


def controler_dossier(sftp):
    if sftp.normalize(APP) != APP:
        raise SystemExit("Le dossier du site se résout vers un autre chemin.")
    for nom in ("dist", "server"):
        if not stat.S_ISDIR(sftp.lstat(f"{APP}/{nom}").st_mode):
            raise SystemExit(f"Dossier attendu : {APP}/{nom}")
    for nom in ("myvault.env", "server/start.cjs", "dist/index.html"):
        if not stat.S_ISREG(sftp.lstat(f"{APP}/{nom}").st_mode):
            raise SystemExit(f"Fichier attendu : {APP}/{nom}")
    env = lire_env(lire_fichier(sftp, APP + "/myvault.env"))
    if env.get("PUBLIC_ORIGIN", "").rstrip("/") != ORIGINE:
        raise SystemExit(f"Refusé : myvault.env n'est pas celui de {ORIGINE}.")
    return env


def exports_pg(pg):
    """Variables PG* sans le mot de passe, lu sur l'entrée standard."""
    return " ".join(f"{k}={shlex.quote(pg[k])}" for k in PG_CLES if k != "PGPASSWORD")


ETAT_BASE = """SELECT 'VERSIONS ' || coalesce(string_agg(version::text, ',' ORDER BY version), '') FROM myvault.schema_migrations;
SELECT 'COMPTES ' || count(*) FROM myvault.users;
"""


def script_etat_base(pg):
    return f"""set -euo pipefail
IFS= read -r PGPASSWORD
export PGPASSWORD {exports_pg(pg)}
test "$(psql -X -tA -c 'SELECT current_database()' < /dev/null)" = {shlex.quote(BASE)}
psql -X -tA -v ON_ERROR_STOP=1 -c {shlex.quote(ETAT_BASE)} < /dev/null
"""


def versions_locales():
    dossier = pathlib.Path(__file__).resolve().parent.parent / "database" / "migrations"
    return sorted(int(f.name[:3]) for f in dossier.glob("[0-9][0-9][0-9]_*.sql"))


def migrations_a_faire(en_ligne, locales):
    return [v for v in locales if v not in set(en_ligne)]


def script_sauvegarde(pg, horodatage):
    """pg_dump complet des deux schémas (avec propriétaires et droits, pour
    pouvoir tout remettre), contrôlé, dans le dossier privé des sauvegardes."""
    assert re.fullmatch(r"\d{8}-\d{6}", horodatage)
    nom = f"{PREFIXE_SAUVEGARDE}{horodatage}.sql.gz"
    return f"""set -euo pipefail
umask 077
IFS= read -r PGPASSWORD
export PGPASSWORD {exports_pg(pg)}
test "$(psql -X -tA -c 'SELECT current_database()' < /dev/null)" = {shlex.quote(BASE)}
dir={shlex.quote(SAUVEGARDES)}
mkdir -p "$dir"
chmod 700 "$dir"
tmp="$dir/.{nom}.part"
trap 'rm -f "$tmp"' EXIT
pg_dump -n myvault -n myvault_auth --enable-row-security < /dev/null | gzip -9 > "$tmp"
gzip -t "$tmp"
gzip -dc "$tmp" | tail -n 5 | grep -q 'PostgreSQL database dump complete'
mv "$tmp" "$dir/{nom}"
trap - EXIT
ls -1t "$dir"/{PREFIXE_SAUVEGARDE}*.sql.gz | tail -n +{GARDEES + 1} | xargs -r rm -f
echo "OK {nom} $(stat -c %s "$dir/{nom}")"
"""


def script_migrations(pg):
    """Le SQL (scripts/production-database.cjs) arrive après le mot de passe
    sur l'entrée standard. Une seule transaction : en cas d'erreur, rien."""
    return f"""set -euo pipefail
IFS= read -r PGPASSWORD
export PGPASSWORD {exports_pg(pg)}
psql -X -q -tA -v ON_ERROR_STOP=1
"""


def script_preparer(commit):
    """Déballe la nouvelle version à côté de l'ancienne, sans rien remplacer."""
    assert re.fullmatch(r"[0-9a-f]{40}", commit)
    return f"""set -euo pipefail
app={shlex.quote(APP)}
neuf="$app/.nouveau"
rm -rf "$neuf"
mkdir -p "$neuf"
tar -xzf "$app/.publication.tar.gz" -C "$neuf"
rm -f "$app/.publication.tar.gz"
for f in server/start.cjs server/app.cjs server/collection.html dist/index.html dist/data/catalog.json package.json; do
  test -f "$neuf/$f"
done
test -d "$neuf/node_modules"
echo PRET
"""


def script_basculer(commit):
    """Met la nouvelle version en place. L'ancienne reste à côté (*.precedent)
    pour « revenir ». myvault.env n'est pas touché. Le repère de l'ancien outil
    de publication (.myvault-version) est remplacé par un texte qu'il refuse :
    une publication depuis l'ancien dépôt s'arrête donc toute seule."""
    assert re.fullmatch(r"[0-9a-f]{40}", commit)
    return f"""set -euo pipefail
app={shlex.quote(APP)}
neuf="$app/.nouveau"
test -d "$neuf/dist" && test -d "$neuf/server" && test -d "$neuf/node_modules"
for d in {" ".join(DOSSIERS_CODE)}; do
  rm -rf "$app/$d.precedent"
  if [ -e "$app/$d" ]; then mv "$app/$d" "$app/$d.precedent"; fi
  mv "$neuf/$d" "$app/$d"
done
for f in package.json .myvault-version .dexvault-version; do
  rm -f "$app/$f.precedent"
  if [ -e "$app/$f" ]; then cp -p "$app/$f" "$app/$f.precedent"; fi
done
cp "$neuf/package.json" "$app/package.json"
rm -rf "$neuf"
echo {commit} > "$app/.dexvault-version"
echo "dexvault-{commit}" > "$app/.myvault-version"
echo OK
"""


# Ligne écrite dans myvault.env au-dessus des réglages ajoutés par « publier ».
REPERE_AJOUTS = "# Ajouté pour la nouvelle version (deployment/production.py)"


def script_revenir_code():
    """Remet l'ancien code. Revenu à l'ancienne version (sans repère
    .dexvault-version), on retire aussi le ACCES_DEVELOPPEMENT=* ajouté par
    « publier » : dans l'ancien code, il ouvrirait à tous les joueurs les
    Combats, l'Aventure et la Communauté en travaux. Un réglage écrit à la
    main n'est jamais retiré."""
    repere = REPERE_AJOUTS.replace("/", r"\/").replace("(", "[(]").replace(")", "[)]")
    return f"""set -euo pipefail
app={shlex.quote(APP)}
for d in {" ".join(DOSSIERS_CODE)}; do
  test -d "$app/$d.precedent"
done
for d in {" ".join(DOSSIERS_CODE)}; do
  rm -rf "$app/$d.annule"
  mv "$app/$d" "$app/$d.annule"
  mv "$app/$d.precedent" "$app/$d"
done
for f in package.json .myvault-version .dexvault-version; do
  rm -f "$app/$f"
  if [ -e "$app/$f.precedent" ]; then mv "$app/$f.precedent" "$app/$f"; fi
done
rm -rf "$app/dist.annule" "$app/server.annule" "$app/node_modules.annule"
if [ ! -e "$app/.dexvault-version" ]; then
  sed -i {shlex.quote("/^" + repere + "$/{N;/\\nACCES_DEVELOPPEMENT=[*]$/d}")} "$app/myvault.env"
fi
echo OK
"""


def script_revenir_base(pg):
    """Remet la base sauvegardée juste avant la dernière publication, en une
    transaction : les deux schémas sont effacés puis rechargés."""
    return f"""set -euo pipefail
IFS= read -r PGPASSWORD
export PGPASSWORD {exports_pg(pg)}
test "$(psql -X -tA -c 'SELECT current_database()' < /dev/null)" = {shlex.quote(BASE)}
dir={shlex.quote(SAUVEGARDES)}
dump=$(ls -1t "$dir"/{PREFIXE_SAUVEGARDE}*.sql.gz | head -n 1)
test -n "$dump"
gzip -t "$dump"
echo "SAUVEGARDE $(basename "$dump")"
{{ echo 'BEGIN;'
  echo 'DROP SCHEMA IF EXISTS myvault CASCADE;'
  echo 'DROP SCHEMA IF EXISTS myvault_auth CASCADE;'
  gzip -dc "$dump"
  echo 'COMMIT;'
}} | psql -X -q -v ON_ERROR_STOP=1 > /dev/null
echo "OK $(psql -X -tA -c 'SELECT max(version) FROM myvault.schema_migrations' < /dev/null)"
"""


# Répétition : ce qu'on compte dans la copie, avant et après les migrations.
# Seulement des nombres, jamais une ligne. INVISIBLES : tables protégées que le
# propriétaire ne peut pas lire en entier (la sauvegarde les perdrait).
COMPTES_REPETITION = """SELECT 'VERSION ' || max(version) FROM myvault.schema_migrations;
SELECT 'LIGNES ' || n.nspname || '.' || c.relname || ' ' ||
  (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r' AND n.nspname IN ('myvault', 'myvault_auth') ORDER BY 1;
SELECT 'INVISIBLES ' || coalesce(string_agg(n.nspname || '.' || c.relname, ',' ORDER BY c.relname), '')
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r' AND n.nspname IN ('myvault', 'myvault_auth') AND c.relrowsecurity
  AND (c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> current_user)
  AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = n.nspname AND p.tablename = c.relname
    AND p.permissive = 'PERMISSIVE' AND p.cmd IN ('SELECT', 'ALL') AND p.qual = 'true'
    AND (current_user = ANY (p.roles) OR 'public' = ANY (p.roles)));
"""

# Après les migrations : ce que les anciens comptes vont rencontrer.
FAITS_REPETITION = """SELECT 'FAIT comptes ' || count(*) FROM myvault.users;
SELECT 'FAIT sans_date ' || count(*) FROM myvault.users WHERE birth_date IS NULL;
SELECT 'FAIT sans_pseudo ' || count(*) FROM myvault.users u
  WHERE NOT EXISTS (SELECT 1 FROM myvault.profiles p WHERE p.user_id = u.id AND p.handle IS NOT NULL);
SELECT 'FAIT demandes_en_attente ' || count(*) FROM myvault.friendships WHERE status = 'pending';
SELECT 'FAIT abonnements ' || count(*) FROM myvault.follows;
"""


def script_repetition(pg):
    """Sur le serveur : copie des deux schémas de la vraie base vers la base
    de répétition (vide), en une transaction ; comptes ; migrations (le SQL
    arrive après le mot de passe sur l'entrée standard) ; comptes de nouveau.
    La vraie base n'est que lue (pg_dump). Les données ne quittent pas le
    serveur : rien n'est écrit sur disque, tout passe par un tuyau."""
    exports = " ".join(f"{k}={shlex.quote(pg[k])}" for k in ("PGHOST", "PGPORT", "PGUSER"))
    vraie, copie = shlex.quote(BASE), shlex.quote(REPETITION)
    comptes, faits = shlex.quote(COMPTES_REPETITION), shlex.quote(FAITS_REPETITION)
    return f"""set -euo pipefail
IFS= read -r PGPASSWORD
export PGPASSWORD {exports}
unset PGDATABASE
test "$(psql -X -tA -d {vraie} -c 'SELECT current_database()' < /dev/null)" = {vraie}
# La base vient d'être créée par l'API : elle peut mettre un instant à s'ouvrir.
for essai in $(seq 1 30); do
  if [ "$(psql -X -tA -d {copie} -c 'SELECT current_database()' < /dev/null 2> /dev/null)" = {copie} ]; then break; fi
  sleep 2
done
test "$(psql -X -tA -d {copie} -c 'SELECT current_database()' < /dev/null)" = {copie}
test "$(psql -X -tA -d {copie} -c "SELECT count(*) FROM pg_namespace WHERE nspname IN ('myvault', 'myvault_auth')" < /dev/null)" = 0
debut=$(date +%s)
pg_dump -d {vraie} -n myvault -n myvault_auth --enable-row-security < /dev/null |
  psql -X -q -d {copie} -v ON_ERROR_STOP=1 --single-transaction > /dev/null
echo "COPIE $(( $(date +%s) - debut ))"
psql -X -tA -d {copie} -v ON_ERROR_STOP=1 -c {comptes} < /dev/null | sed 's/^/AVANT /'
debut=$(date +%s)
psql -X -q -tA -d {copie} -v ON_ERROR_STOP=1
echo "MIGRATIONS $(( $(date +%s) - debut ))"
psql -X -tA -d {copie} -v ON_ERROR_STOP=1 -c {comptes} < /dev/null | sed 's/^/APRES /'
psql -X -tA -d {copie} -v ON_ERROR_STOP=1 -c {faits} < /dev/null
echo FINI
"""


def lire_repetition(sortie):
    """Résultat de script_repetition → dictionnaire (uniquement des nombres
    et des noms de tables)."""
    r = {"avant": {}, "apres": {}, "faits": {}, "migrations": [], "invisibles": {"AVANT": [], "APRES": []}}
    for ligne in sortie.splitlines():
        mots = ligne.split()
        if not mots:
            continue
        if mots[0] in ("COPIE", "MIGRATIONS") and len(mots) == 2:
            r["duree_" + mots[0].lower()] = int(mots[1])
        elif mots[0] == "Migration" and len(mots) == 2:
            r["migrations"].append(mots[1])
        elif mots[0] == "FAIT" and len(mots) == 3:
            r["faits"][mots[1]] = int(mots[2])
        elif mots[0] in ("AVANT", "APRES") and len(mots) >= 2:
            cible = r["avant" if mots[0] == "AVANT" else "apres"]
            if mots[1] == "VERSION" and len(mots) == 3:
                cible["version"] = int(mots[2])
            elif mots[1] == "LIGNES" and len(mots) == 4:
                cible[mots[2]] = int(mots[3])
            elif mots[1] == "INVISIBLES":
                r["invisibles"][mots[0]] = [t for t in (mots[2] if len(mots) > 2 else "").split(",") if t]
        elif mots[0] == "FINI":
            r["fini"] = True
    return r


def rapport_repetition(r, versions_locales_):
    """Lignes à afficher et liste des problèmes trouvés."""
    lignes, problemes = [], []
    avant, apres = r["avant"], r["apres"]
    lignes.append(f"Copie de la base : {r.get('duree_copie', '?')} s ; migrations : {r.get('duree_migrations', '?')} s.")
    lignes.append(f"Version : {avant.get('version', '?')} → {apres.get('version', '?')} "
                  f"({len(r['migrations'])} migration(s) appliquée(s)).")
    if apres.get("version") != max(versions_locales_):
        problemes.append(f"la copie n'arrive pas à la version {max(versions_locales_)}")
    for moment, tables in r["invisibles"].items():
        if tables:
            problemes.append(f"tables que le propriétaire ne lit pas en entier ({moment.lower()}) : " + ", ".join(tables))
    tables = sorted((set(avant) | set(apres)) - {"version"})
    for t in tables:
        if t == "version":
            continue
        a, b = avant.get(t), apres.get(t)
        if a is None:
            lignes.append(f"  {t} : nouvelle table, {b} ligne(s)")
        elif b is None:
            lignes.append(f"  {t} : retirée ({a} ligne(s))")
        else:
            lignes.append(f"  {t} : {a} → {b}" + ("" if a == b else "  (changé)"))
    # Ce qui ne doit jamais baisser : comptes, collections (enregistrées dans
    # collection_snapshots), historique de valeur, classeurs, souhaits, amis.
    for t in ("myvault.users", "myvault.collection_snapshots", "myvault.value_history",
              "myvault.owned_copies", "myvault.binders", "myvault.binder_slots",
              "myvault.wishlists", "myvault.wishlist_entries", "myvault.profiles",
              "myvault.friendships", "myvault.moderators", "myvault.push_subscriptions"):
        if t in avant and apres.get(t, -1) < avant[t]:
            problemes.append(f"{t} a perdu des lignes ({avant[t]} → {apres.get(t)})")
    f = r["faits"]
    if f:
        lignes.append(f"Comptes : {f.get('comptes')} ; sans date de naissance (date demandée à l'entrée de "
                      f"l'Espace Commu) : {f.get('sans_date')} ; sans pseudo : {f.get('sans_pseudo')}.")
        lignes.append(f"Demandes d'ami en attente devenues abonnements : {f.get('demandes_en_attente')} ; "
                      f"abonnements en tout : {f.get('abonnements')}.")
    if not r.get("fini"):
        problemes.append("la répétition ne s'est pas terminée")
    return lignes, problemes


# Clés des notifications sur le téléphone (VAPID) : créées une seule fois, sur
# le serveur, si myvault.env n'en a pas. La clé privée ne quitte jamais le
# serveur.
SCRIPT_CLES_NOTIFICATIONS = r"""
const fs = require("fs"), crypto = require("crypto");
const file = process.argv[1];
const text = fs.readFileSync(file, "utf8");
if (/^\s*(export\s+)?VAPID_PRIVATE_KEY=/m.test(text)) {
  console.log("DEJA");
  process.exit(0);
}
const ecdh = crypto.createECDH("prime256v1");
ecdh.generateKeys();
const raw = ecdh.getPrivateKey();
const lines = [
  "# Notifications sur le téléphone (deployment/production.py)",
  "VAPID_PUBLIC_KEY=" + ecdh.getPublicKey().toString("base64url"),
  "VAPID_PRIVATE_KEY=" + Buffer.concat([Buffer.alloc(32 - raw.length), raw]).toString("base64url"),
  "VAPID_SUBJECT=https://dexvault.fr",
  "",
];
fs.appendFileSync(file, (text.endsWith("\n") ? "" : "\n") + lines.join("\n"));
console.log("CREE");
"""


def script_ajouts_env(lignes):
    """Ajoute des lignes à la fin de myvault.env, sans changer ses droits."""
    for ligne in lignes:
        assert re.fullmatch(r"[A-Z_]+=[^\n'\"]*", ligne)
    texte = "".join(f"echo {shlex.quote(l)} >> \"$env\"\n" for l in lignes)
    if texte:
        texte = f"echo {shlex.quote(REPERE_AJOUTS)} >> \"$env\"\n" + texte
    return f"""set -euo pipefail
env={shlex.quote(APP + "/myvault.env")}
test -f "$env"
if [ -n "$(tail -c 1 "$env")" ]; then echo >> "$env"; fi
{texte}node -e {shlex.quote(SCRIPT_CLES_NOTIFICATIONS)} "$env"
"""


# --- Étapes ------------------------------------------------------------------


def etat_base(transport, pg):
    code, sortie, erreurs = commande(transport, script_etat_base(pg), (pg["PGPASSWORD"] + "\n").encode(), 120)
    if code != 0:
        print(erreurs.strip()[-1500:])
        raise SystemExit("Impossible de lire la base de production.")
    etat = {}
    for ligne in sortie.splitlines():
        cle, _, valeur = ligne.partition(" ")
        etat[cle] = valeur
    return {
        "versions": [int(v) for v in etat.get("VERSIONS", "").split(",") if v],
        "comptes": int(etat.get("COMPTES", "0") or 0),
    }


def verifier():
    site = controler_site()
    env_site = env_du_site(site)
    with ouvrir_serveur() as transport:
        with transport.open_sftp_client() as sftp:
            env = controler_dossier(sftp)
            dexvault = (lire_fichier(sftp, APP + "/.dexvault-version") or "").strip()
            ancien = (lire_fichier(sftp, APP + "/.myvault-version") or "").strip()
        pg = reglages_pg(env, os.environ)
        etat = etat_base(transport, pg)
    print("Version en ligne : " + (f"DexVault {dexvault[:7]}" if dexvault else f"ancienne version ({ancien[:7] or '?'})"))
    print("Commande du site : " + (resume_commande(site) or "(vide)"))
    print("Réglages de myvault.env :")
    for ligne in resume_reglages(env):
        print("  " + ligne)
    print("Variables réglées dans alwaysdata (noms seulement) : " + (", ".join(sorted(env_site)) or "aucune"))
    # Le site reçoit les deux : les variables d'alwaysdata et myvault.env.
    env = {**env_site, **env}
    a_faire = migrations_a_faire(etat["versions"], versions_locales())
    print(f"Base {BASE} : version {max(etat['versions'] or [0])}, {etat['comptes']} compte(s).")
    print("Migrations à appliquer : " + (", ".join(f"{v:03d}" for v in a_faire) or "aucune"))
    if "ACCES_DEVELOPPEMENT" not in env:
        print("::warning::ACCES_DEVELOPPEMENT absent : la publication l'ajoutera (Espace Commu ouvert à tous).")
    if not env.get("SIGNALEMENTS_EMAIL"):
        print("::warning::SIGNALEMENTS_EMAIL absent : les signalements ne seront pas envoyés par e-mail.")
    if not env.get("SMTP_HOST"):
        print("::warning::Pas d'envoi d'e-mails (SMTP) : mot de passe oublié et accord des parents impossibles.")


def publier(archive, fichier_sql, horodatage, signalements=""):
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"]).decode().strip()
    sql = pathlib.Path(fichier_sql).read_bytes()
    if b"myvault_beta" in sql or f"'{BASE}'".encode() not in sql:
        raise SystemExit("Le SQL des migrations n'est pas celui de la production.")
    controler_site()
    with ouvrir_serveur() as transport:
        with transport.open_sftp_client() as sftp:
            env = controler_dossier(sftp)
            pg = reglages_pg(env, os.environ)
            sftp.put(archive, APP + "/.publication.tar.gz")
        mdp = (pg["PGPASSWORD"] + "\n").encode()

        # 1. Nouvelle version déballée à côté (rien n'est encore remplacé).
        code, sortie, erreurs = commande(transport, script_preparer(commit))
        if code != 0 or "PRET" not in sortie.split():
            print(erreurs.strip()[-1500:])
            raise SystemExit("La nouvelle version n'a pas pu être déballée ; rien n'a changé.")

        # 2. Sauvegarde complète de la base.
        code, sortie, erreurs = commande(transport, script_sauvegarde(pg, horodatage), mdp, 900)
        ok = next((l for l in sortie.splitlines() if l.startswith("OK ")), "")
        if code != 0 or not ok:
            print(erreurs.strip()[-1500:])
            raise SystemExit("La sauvegarde de la base a échoué ; rien n'a changé.")
        _, nom, taille = ok.split()
        print(f"Base sauvegardée : {SAUVEGARDES}/{nom} ({int(taille) / 1024:.0f} Ko).")

        # 3. Migrations, en une transaction.
        code, sortie, erreurs = commande(transport, script_migrations(pg), mdp + sql, 900)
        for ligne in sortie.splitlines():
            if ligne.startswith("Migration "):
                print("  " + ligne)
        version = next((l for l in sortie.splitlines() if l.startswith("VERSION ")), "")
        if code != 0 or not version:
            print(erreurs.strip()[-2000:])
            raise SystemExit("Les migrations ont échoué : la transaction est annulée, la base et le code n'ont pas changé.")
        print(f"Base à jour : {version.lower()}.")

        # 4. Nouveau code en place, réglages manquants, redémarrage.
        code, sortie, erreurs = commande(transport, script_basculer(commit))
        if code != 0 or "OK" not in sortie.split():
            print(erreurs.strip()[-1500:])
            raise SystemExit("Le nouveau code n'a pas pu être mis en place : lancer « revenir ».")
        code, sortie, erreurs = commande(transport, script_ajouts_env(ajouts_env(env, signalements)), b"", 120)
        if code != 0 or sortie.strip().splitlines()[-1:] not in (["DEJA"], ["CREE"]):
            print(erreurs.strip()[-1500:])
            raise SystemExit("Les réglages n'ont pas pu être complétés : lancer « revenir » ou corriger myvault.env.")
    print(f"Version {commit[:7]} installée.")
    redemarrer()


def revenir():
    controler_site()
    with ouvrir_serveur() as transport:
        with transport.open_sftp_client() as sftp:
            env = controler_dossier(sftp)
            pg = reglages_pg(env, os.environ)
            for d in DOSSIERS_CODE:
                try:
                    sftp.lstat(f"{APP}/{d}.precedent")
                except FileNotFoundError:
                    raise SystemExit("Pas d'ancienne version à remettre : rien n'a changé.")
        code, sortie, erreurs = commande(transport, script_revenir_base(pg), (pg["PGPASSWORD"] + "\n").encode(), 900)
        if code != 0 or not any(l.startswith("OK ") for l in sortie.splitlines()):
            print(erreurs.strip()[-2000:])
            raise SystemExit("La base n'a pas pu être remise (transaction annulée) ; le code n'a pas changé.")
        print("Base remise : " + " ".join(l for l in sortie.splitlines() if l.startswith(("SAUVEGARDE", "OK"))))
        code, sortie, erreurs = commande(transport, script_revenir_code())
        if code != 0 or "OK" not in sortie.split():
            print(erreurs.strip()[-1500:])
            raise SystemExit("La base est remise mais pas le code : voir docs/PASSAGE.md.")
    print("Ancien code remis.")
    redemarrer()


def bases_repetition():
    return [b for b in api("GET", "database/?type=POSTGRESQL") if b.get("name") == REPETITION]


def effacer_repetition():
    """Efface la copie de répétition, et elle seulement (nom et note)."""
    for base in bases_repetition():
        if base.get("annotation") != NOTE_REPETITION or base.get("name") != REPETITION:
            raise SystemExit(f"Refusé : une base {REPETITION} existe sans la note de la répétition ; à regarder à la main.")
        api("DELETE", f"database/{base['id']}/")
        print(f"Copie {REPETITION} effacée.")


def repeter(fichier_sql):
    sql = pathlib.Path(fichier_sql).read_bytes()
    if b"myvault_beta" in sql or f"'{REPETITION}'".encode() not in sql or f"'{BASE}'".encode() in sql:
        raise SystemExit("Le SQL des migrations n'est pas celui de la répétition.")
    controler_site()
    effacer_repetition()  # Reste d'une répétition arrêtée en route.
    with ouvrir_serveur() as transport:
        with transport.open_sftp_client() as sftp:
            env = controler_dossier(sftp)
        pg = reglages_pg(env, os.environ)
        api("POST", "database/", {"name": REPETITION, "type": "POSTGRESQL",
                                  "permissions": {pg["PGUSER"]: "FULL"}, "annotation": NOTE_REPETITION})
        print(f"Copie privée {REPETITION} créée (le site ne la voit pas).")
        try:
            code, sortie, erreurs = commande(transport, script_repetition(pg), (pg["PGPASSWORD"] + "\n").encode() + sql, 1800)
        finally:
            effacer_repetition()
    r = lire_repetition(sortie)
    lignes, problemes = rapport_repetition(r, versions_locales())
    for ligne in lignes:
        print(ligne)
    if code != 0:
        print(erreurs.strip()[-2000:])
        problemes.append("une commande a échoué sur le serveur")
    for p in problemes:
        print("::error::" + p)
    if problemes:
        raise SystemExit("Répétition ratée : voir ci-dessus. Le site et sa base n'ont pas changé.")
    print("Répétition réussie : la vraie base passe toutes les migrations, sans perte. Le site et sa base n'ont pas changé.")


if __name__ == "__main__":
    garde_fous()
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "verifier":
        verifier()
    elif action == "publier":
        publier(sys.argv[2], sys.argv[3], sys.argv[4], os.environ.get("SIGNALEMENTS", "").strip())
    elif action == "revenir":
        revenir()
    elif action == "repeter":
        repeter(sys.argv[2])
    else:
        raise SystemExit("Usage : production.py verifier | publier ARCHIVE SQL HORODATAGE | revenir | repeter SQL")
