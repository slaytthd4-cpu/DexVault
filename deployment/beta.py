"""Site d'essai beta.dexvault.fr : installation et publication (docs/BETA.md).

Lancé à la main depuis GitHub Actions (.github/workflows/beta.yml). Ne touche
JAMAIS au vrai site dexvault.fr ni à sa base :
- dossier, base et comptes PostgreSQL de l'essai sont écrits en dur ici et
  différents de ceux de la production (vérifié au démarrage) ;
- le site alwaysdata visé doit avoir l'adresse beta.dexvault.fr et seulement
  des adresses « beta. » ;
- le SQL refuse lui-même de tourner ailleurs que dans myvault_beta.

Commandes, dans l'ordre de la première installation :
  site          passe le site alwaysdata de l'essai en Node.js 22
  comptes       crée les comptes PostgreSQL et la base de l'essai, écrit
                myvault.env (mots de passe tirés au hasard, jamais affichés)
  base          installe schéma + catalogue (une seule fois)
  faux-joueurs  ajoute ou remet les comptes fictifs
  compte-demo   remplit un compte existant avec une collection fictive
  mot-de-passe  remet un mot de passe (empreinte seulement) à un compte et
                affiche son adresse e-mail masquée
  droits        rétablit les droits précis du site sur la base (alwaysdata
                les remplace quand il ouvre la connexion)
  publier       envoie le code (dist/, server/, node_modules) et redémarre
  renouveler-secrets  tire de nouveaux mots de passe pour les deux comptes
                PostgreSQL de l'essai, une nouvelle clé AUTH_SECRET et de
                nouvelles clés de notifications (à suivre de « publier »)

Les mots de passe ne quittent pas le serveur : le propriétaire de la base est
gardé dans ~/admin-beta/ (dossier privé, hors de tout site), celui du site
dans myvault.env (droits 640 : lisible par le groupe du compte, qui fait tourner le site).
"""
import base64
import binascii
import hashlib
import hmac
import json
import os
import pathlib
import secrets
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
ADRESSE = "beta.dexvault.fr"
ORIGINE = "https://" + ADRESSE
DOSSIER = "/home/myvault/beta-dexvault"
APP = DOSSIER + "/myvault-app"
ADMIN = "/home/myvault/admin-beta"
PGHOST = "postgresql-myvault.alwaysdata.net"
BASE = "myvault_beta"
PROPRIETAIRE = "myvault_beta"
ROLE_SITE = "myvault_betaapp"
COMMANDE = f"node --env-file={APP}/myvault.env {APP}/server/start.cjs"
# alwaysdata note le dossier de travail par rapport à la racine du compte.
DOSSIER_TRAVAIL = APP.removeprefix("/home/myvault/")

# Ce que la production utilise : interdit ici.
PROD_SITE = 1106271
PROD_DOSSIER = "/home/myvault/MyVault-comptes"
PROD_NOMS = {"myvault_v2", "myvault_authapp"}


def garde_fous():
    """Les cibles de l'essai ne recoupent jamais celles de la production."""
    assert not APP.startswith(PROD_DOSSIER) and not PROD_DOSSIER.startswith(DOSSIER)
    assert not {BASE, PROPRIETAIRE, ROLE_SITE} & PROD_NOMS
    assert ADMIN != DOSSIER and not ADMIN.startswith(DOSSIER + "/")


def lire_reglages_pg(texte):
    """Variables PG* d'un fichier .env (KEY=VALUE, guillemets permis ; le mot
    de passe peut être encodé en base64 dans PGPASSWORD_B64)."""
    reglages = {}
    for ligne in texte.splitlines():
        ligne = ligne.strip()
        if not ligne or ligne.startswith("#") or "=" not in ligne:
            continue
        cle, valeur = ligne.split("=", 1)
        cle, valeur = cle.removeprefix("export ").strip(), valeur.strip()
        if len(valeur) >= 2 and valeur[0] == valeur[-1] and valeur[0] in "'\"":
            valeur = valeur[1:-1]
        if cle in PG_CLES or cle == "PGPASSWORD_B64":
            reglages[cle] = valeur
    encode = reglages.pop("PGPASSWORD_B64", "")
    if encode and not reglages.get("PGPASSWORD"):
        try:
            reglages["PGPASSWORD"] = base64.b64decode(encode, validate=True).decode()
        except (binascii.Error, UnicodeDecodeError):
            raise ValueError("PGPASSWORD_B64 illisible") from None
    manquants = [k for k in PG_CLES if k != "PGPORT" and not reglages.get(k)]
    if manquants:
        raise ValueError("Paramètres manquants : " + ", ".join(manquants))
    return reglages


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


# --- API alwaysdata ----------------------------------------------------------


def api(methode, chemin, donnees=None):
    jeton = os.environ["ALWAYSDATA_API_TOKEN"]
    requete = urllib.request.Request(
        "https://api.alwaysdata.com/v1/" + chemin,
        method=methode,
        data=None if donnees is None else json.dumps(donnees).encode(),
        headers={
            "Authorization": "Basic "
            + base64.b64encode(f"{jeton} account={COMPTE}:".encode()).decode(),
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(requete, timeout=30) as reponse:
            texte = reponse.read().decode()
    except urllib.error.HTTPError as erreur:
        # Le corps d'erreur d'alwaysdata décrit le champ refusé, sans secret.
        raise SystemExit(f"API alwaysdata {methode} {chemin} : {erreur.code} {erreur.read().decode()[:500]}")
    return json.loads(texte) if texte.strip() else None


def adresses(site):
    return {a.rstrip("/").lower() for a in site.get("addresses") or []}


def site_beta(sites):
    """Le seul site dont toutes les adresses sont « beta. » et qui a
    beta.dexvault.fr. Jamais celui de la production."""
    trouves = [s for s in sites if ADRESSE in adresses(s)]
    if len(trouves) != 1:
        raise SystemExit(f"Il faut exactement un site alwaysdata avec l'adresse {ADRESSE} ({len(trouves)} trouvé(s)).")
    site = trouves[0]
    if site["id"] == PROD_SITE or not all(a.startswith("beta.") for a in adresses(site)):
        raise SystemExit("Refusé : ce site porte aussi une adresse du vrai site.")
    return site


def trouver_site():
    return site_beta(api("GET", "site/"))


def commande_site():
    site = trouver_site()
    site = api("GET", f"site/{site['id']}/")
    voulu = {"type": "nodejs", "command": COMMANDE, "working_directory": DOSSIER_TRAVAIL, "nodejs_version": "22"}
    if all(str(site.get(k, "")).lower() == v.lower() for k, v in voulu.items()):
        print(f"Le site d'essai ({site['id']}) est déjà en Node.js.")
        return
    api("PATCH", f"site/{site['id']}/", voulu)
    site = api("GET", f"site/{site['id']}/")
    if str(site.get("type", "")).lower() != "nodejs":
        raise SystemExit("alwaysdata n'a pas pris le changement : passer le site en Node.js à la main (docs/BETA.md).")
    print(f"Site d'essai ({site['id']}) passé en Node.js : {COMMANDE}")


def redemarrer():
    site = trouver_site()
    api("POST", f"site/{site['id']}/restart/")
    print("Site d'essai redémarré.")



def script_diagnostic(site_id=""):
    """Contrôles en lecture seule sur le serveur : versions, fichiers, essai de
    démarrage du site sur un port local, fin du journal. N'affiche jamais le
    contenu de myvault.env."""
    sonde = (
        "const e=process.env;if(e.PGPASSWORD_B64)e.PGPASSWORD=Buffer.from(e.PGPASSWORD_B64,\"base64\").toString();"
        'const {database}=require("./server/database.cjs");const db=database();'
        "db.query(\"SELECT current_user AS role, current_database() AS base\")"
        ".then(r=>console.log(\"Base : \"+JSON.stringify(r.rows[0])))"
        ".catch(e=>console.log(\"Base : ERREUR \"+(e.code||\"\")+\" \"+e.message)).finally(()=>db.close())"
    )
    return f"""set +e
app={shlex.quote(APP)}
cd "$app" || {{ echo "Dossier absent : $app"; exit 0; }}
echo "Node : $(node --version 2>&1)"
echo "Fichiers : $(ls -A | tr '\\n' ' ')"
echo "Droits de myvault.env : $(stat -c '%a %U:%G' myvault.env 2>&1) ; dossier : $(stat -c '%a %U:%G' . 2>&1) ; moi : $(id -un)"
echo "Moi : $(id)"
echo "Clés de myvault.env : $(sed -n 's/^\\([A-Z_0-9]*\\)=.*/\\1/p' myvault.env | tr '\\n' ' ')"
timeout 20 node --env-file=myvault.env -e {shlex.quote(sonde)} 2>&1 | tail -n 5
sortie=$(mktemp)
IP=127.0.0.1 PORT=38123 timeout 15 node --env-file=myvault.env server/start.cjs > "$sortie" 2>&1 &
sleep 8
echo "Essai de démarrage : HTTP $(curl -s -o /dev/null -w '%{{http_code}}' http://127.0.0.1:38123/connexion)"
wait
echo "Sortie du serveur :"; tail -n 10 "$sortie"; rm -f "$sortie"
echo "Journaux récents : $(find "$HOME"/admin/logs -type f -mmin -1440 2>/dev/null | sed "s#$HOME/##" | tr '\\n' ' ')"
journal=$(find "$HOME"/admin/logs/sites -type f 2>/dev/null | xargs -r ls -t 2>/dev/null | head -n 1)
echo "Journal alwaysdata : ${{journal:-introuvable}}"
# Seulement les lignes du site d'essai : rien de dexvault.fr.
[ -n "$journal" ] && grep -a 'site{site_id}\\b\\|\\[{site_id}\\]\\|{site_id}\\|beta-dexvault\\|beta\\.dexvault' "$journal" | grep -av ' GET \\| POST \\| HEAD ' | tail -n 40
exit 0
"""


def diagnostic():
    site = trouver_site()
    detail = api("GET", f"site/{site['id']}/")
    for cle in ("id", "type", "command", "working_directory", "nodejs_version", "path", "addresses"):
        print(f"Site {cle} : {detail.get(cle)}")
    print("Site environment : " + ("défini" if detail.get("environment") else "vide"))
    with ouvrir_serveur() as transport:
        canal = transport.open_session(timeout=20)
        canal.settimeout(120)
        canal.exec_command("bash -c " + shlex.quote(script_diagnostic(site["id"])))
        print(canal.makefile("r").read().decode(errors="replace"))
        print(canal.makefile_stderr("r").read().decode(errors="replace")[-2000:])
    print("Base, vue par son propriétaire :")
    lancer_sql_texte(SQL_DIAGNOSTIC, afficher=True)


SQL_DIAGNOSTIC = f"""\\pset footer off
SELECT pg_get_userbyid(datdba) AS proprietaire_base, datacl::text AS droits_base
  FROM pg_database WHERE datname = current_database();
SELECT current_user AS connecte_en,
  has_database_privilege('{ROLE_SITE}', current_database(), 'CONNECT') AS site_peut_se_connecter,
  (SELECT max(version) FROM myvault.schema_migrations) AS version_schema,
  (SELECT count(*) FROM myvault.catalog_cards) AS cartes,
  (SELECT count(*) FROM myvault.users) AS joueurs;
SELECT rolname, rolsuper, rolcreaterole, rolbypassrls FROM pg_roles
  WHERE rolname IN ('{PROPRIETAIRE}', '{ROLE_SITE}');
-- Les contrôles que fait le site au démarrage (server/start.cjs).
SELECT pg_has_role('{ROLE_SITE}', n.nspowner, 'MEMBER') AS possede_schema_auth,
  has_table_privilege('{ROLE_SITE}', 'myvault.owned_copies', 'SELECT') AS lit_collections,
  has_schema_privilege('{ROLE_SITE}', 'myvault', 'CREATE') AS cree_dans_myvault,
  has_schema_privilege('{ROLE_SITE}', 'public', 'CREATE') AS cree_dans_public
  FROM pg_namespace n WHERE n.nspname = 'myvault_auth';
SELECT b.rolname AS membre_de FROM pg_auth_members m
  JOIN pg_roles a ON a.oid = m.member JOIN pg_roles b ON b.oid = m.roleid
  WHERE a.rolname = '{ROLE_SITE}';
SELECT grantor, table_schema, count(*) AS tables, string_agg(DISTINCT privilege_type, ',') AS droits
  FROM information_schema.role_table_grants WHERE grantee = '{ROLE_SITE}'
  GROUP BY 1, 2 ORDER BY 1, 2;
"""


# --- Serveur (SSH) -----------------------------------------------------------


def lire(sftp, chemin):
    try:
        with sftp.open(chemin, "r") as f:
            return f.read().decode()
    except FileNotFoundError:
        return None


# L'utilisateur SSH de l'essai n'est pas celui qui fait tourner le site :
# ils partagent seulement le groupe du compte alwaysdata. Les réglages du site
# sont donc lisibles par ce groupe (640), jamais par les autres.
DROITS_REGLAGES_SITE = 0o640


def ecrire_prive(sftp, chemin, texte, droits=0o600):
    """Fichier créé directement avec ses droits (600 par défaut), jamais écrasé."""
    with sftp.open(chemin, "wx") as f:
        f.chmod(droits)
        f.write(texte.encode())


def dossier_prive(sftp, chemin):
    try:
        info = sftp.lstat(chemin)
    except FileNotFoundError:
        sftp.mkdir(chemin, 0o700)
        info = sftp.lstat(chemin)
    if not stat.S_ISDIR(info.st_mode):
        raise SystemExit(f"Dossier attendu : {chemin}")
    sftp.chmod(chemin, 0o700)


def dossier(sftp, chemin):
    try:
        if not stat.S_ISDIR(sftp.lstat(chemin).st_mode):
            raise SystemExit(f"Dossier attendu : {chemin}")
    except FileNotFoundError:
        sftp.mkdir(chemin, 0o755)


def fichier_env(app_mdp, secret):
    return "\n".join(
        [
            "# Site d'essai beta.dexvault.fr (deployment/beta.py). Ne pas copier en production.",
            "NODE_ENV=production",
            "PUBLIC_ORIGIN=" + ORIGINE,
            "PGHOST=" + PGHOST,
            "PGPORT=5432",
            "PGDATABASE=" + BASE,
            "PGUSER=" + ROLE_SITE,
            "PGPASSWORD_B64=" + base64.b64encode(app_mdp.encode()).decode(),
            "AUTH_SECRET=" + secret,
            "TRUST_PROXY=1",
            # Sur l'essai, les nouveautés en cours sont ouvertes à tous.
            "ACCES_DEVELOPPEMENT=*",
            "",
        ]
    )


def fichier_proprietaire(mdp):
    return "\n".join(
        [
            "# Propriétaire de la base d'essai (deployment/beta.py).",
            "PGHOST=" + PGHOST,
            "PGPORT=5432",
            "PGDATABASE=" + BASE,
            "PGUSER=" + PROPRIETAIRE,
            "PGPASSWORD_B64=" + base64.b64encode(mdp.encode()).decode(),
            "",
        ]
    )


def existe(liste, nom):
    return any(e.get("name") == nom for e in liste)


def comptes():
    """Comptes PostgreSQL + base + myvault.env. Rejouable : ce qui existe
    déjà, avec son mot de passe sur le serveur, est gardé."""
    utilisateurs = api("GET", "database/user/?type=POSTGRESQL")
    bases = api("GET", "database/?type=POSTGRESQL")
    with ouvrir_serveur() as transport, transport.open_sftp_client() as sftp:
        dossier_prive(sftp, ADMIN)
        dossier(sftp, DOSSIER)
        dossier(sftp, APP)
        a_proprio = lire(sftp, ADMIN + "/proprietaire.env") is not None
        a_env = lire(sftp, APP + "/myvault.env") is not None
        for nom, connu in ((PROPRIETAIRE, a_proprio), (ROLE_SITE, a_env)):
            if existe(utilisateurs, nom) and not connu:
                raise SystemExit(
                    f"L'utilisateur PostgreSQL {nom} existe déjà mais son mot de passe n'est pas sur le "
                    "serveur : le supprimer dans l'administration alwaysdata, puis relancer."
                )
        if not existe(utilisateurs, PROPRIETAIRE):
            mdp = secrets.token_urlsafe(32)
            api("POST", "database/user/", {"name": PROPRIETAIRE, "password": mdp, "type": "POSTGRESQL",
                                           "annotation": "Essai beta.dexvault.fr : propriétaire"})
            ecrire_prive(sftp, ADMIN + "/proprietaire.env", fichier_proprietaire(mdp))
            print(f"Utilisateur {PROPRIETAIRE} créé.")
        if not existe(utilisateurs, ROLE_SITE):
            mdp = secrets.token_urlsafe(32)
            api("POST", "database/user/", {"name": ROLE_SITE, "password": mdp, "type": "POSTGRESQL",
                                           "annotation": "Essai beta.dexvault.fr : site"})
            ecrire_prive(sftp, APP + "/myvault.env", fichier_env(mdp, secrets.token_hex(32)), DROITS_REGLAGES_SITE)
            print(f"Utilisateur {ROLE_SITE} créé, myvault.env écrit (droits 640).")
        if not existe(bases, BASE):
            # Droits précis du site donnés ensuite par le SQL (comme en production).
            api("POST", "database/", {"name": BASE, "type": "POSTGRESQL",
                                      "permissions": {PROPRIETAIRE: "FULL"},
                                      "annotation": "Essai beta.dexvault.fr (faux joueurs)"})
            print(f"Base {BASE} créée.")
    ouvrir_base_au_site()
    print("Comptes et base de l'essai prêts.")


def ouvrir_base_au_site():
    # La base appartient au compte alwaysdata : seul son panneau (ou l'API)
    # peut donner au site le droit de s'y connecter. « READONLY » n'ouvre que
    # la connexion ; les droits précis du site viennent du SQL, et le site
    # refuse de démarrer s'il pouvait lire les collections directement.
    base = next(b for b in api("GET", "database/?type=POSTGRESQL") if b.get("name") == BASE)
    droits = {PROPRIETAIRE: "FULL", ROLE_SITE: "READONLY"}
    if (base.get("permissions") or {}) != droits:
        api("PATCH", f"database/{base['id']}/", {"permissions": droits})
        print(f"Droits de la base : {PROPRIETAIRE} complet, {ROLE_SITE} connexion seulement.")


# --- Renouvellement des secrets (après l'intrusion chez alwaysdata, 15-16/12/2026)

# Lignes de myvault.env retirées puis recréées : les clés des notifications
# sont refaites par Node.js sur le serveur à la publication qui suit.
CLES_NOTIFICATIONS = ("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT")
COMMENTAIRE_NOTIFICATIONS = "# Notifications sur le téléphone (deployment/beta.py)"


def remplacer_lignes(texte, valeurs, retirer=(), retirer_lignes=()):
    """Remplace les lignes CLE=… de `valeurs` (ajoutées à la fin si absentes),
    retire les clés de `retirer` et les lignes exactes de `retirer_lignes`.
    Les autres lignes restent telles quelles, dans le même ordre."""
    reste = dict(valeurs)
    sortie = []
    for ligne in texte.splitlines():
        cle = ligne.split("=", 1)[0].strip().removeprefix("export ").strip() if "=" in ligne else None
        if ligne.strip() in retirer_lignes or (cle and cle in retirer and cle not in valeurs):
            continue
        if cle in reste:
            sortie.append(f"{cle}={reste.pop(cle)}")
        elif cle in valeurs:
            continue  # doublon d'une clé déjà remplacée
        else:
            sortie.append(ligne)
    sortie += [f"{cle}={valeur}" for cle, valeur in reste.items()]
    return "\n".join(sortie) + "\n"


def remplacer_fichier(sftp, chemin, texte, droits):
    """Écrit un fichier de réglages d'un coup : copie à côté (droits posés
    avant d'y écrire), puis échange atomique avec l'ancien."""
    neuf = chemin + ".neuf"
    with sftp.open(neuf, "w") as f:
        f.chmod(droits)
        f.write(texte.encode())
    sftp.posix_rename(neuf, chemin)
    sftp.chmod(chemin, droits)


def env_renouvele(env, mdp_site, secret):
    return remplacer_lignes(
        env,
        {"PGPASSWORD_B64": base64.b64encode(mdp_site.encode()).decode(), "AUTH_SECRET": secret},
        retirer=("PGPASSWORD",) + CLES_NOTIFICATIONS,
        retirer_lignes=(COMMENTAIRE_NOTIFICATIONS,),
    )


def proprietaire_renouvele(texte, mdp):
    return remplacer_lignes(
        texte, {"PGPASSWORD_B64": base64.b64encode(mdp.encode()).decode()}, retirer=("PGPASSWORD",)
    )


def renouveler_secrets():
    """Nouveaux mots de passe pour les comptes PostgreSQL de l'essai (via
    l'API alwaysdata), nouvelle clé AUTH_SECRET, clés des notifications
    retirées (recréées par « publier », qui redémarre le site juste après).
    Rien n'est affiché ; une copie des anciens fichiers reste dans ~/admin-beta."""
    utilisateurs = api("GET", "database/user/?type=POSTGRESQL")
    ids = {}
    for nom in (PROPRIETAIRE, ROLE_SITE):
        if nom in PROD_NOMS:
            raise SystemExit("Refusé : compte de la production.")
        trouves = [u for u in utilisateurs if u.get("name") == nom]
        if len(trouves) != 1:
            raise SystemExit(f"Utilisateur PostgreSQL {nom} introuvable (lancer « installer »).")
        ids[nom] = trouves[0]["id"]
    with ouvrir_serveur() as transport, transport.open_sftp_client() as sftp:
        dossier_prive(sftp, ADMIN)
        env = lire(sftp, APP + "/myvault.env")
        proprio = lire(sftp, ADMIN + "/proprietaire.env")
        if env is None or proprio is None:
            raise SystemExit("Réglages de l'essai absents : lancer d'abord « installer ».")
        remplacer_fichier(sftp, ADMIN + "/myvault.env.avant-renouvellement", env, 0o600)
        remplacer_fichier(sftp, ADMIN + "/proprietaire.env.avant-renouvellement", proprio, 0o600)

        mdp = secrets.token_urlsafe(32)
        api("PATCH", f"database/user/{ids[PROPRIETAIRE]}/", {"password": mdp})
        remplacer_fichier(sftp, ADMIN + "/proprietaire.env", proprietaire_renouvele(proprio, mdp), 0o600)
        print(f"Nouveau mot de passe pour {PROPRIETAIRE} (propriétaire de la base d'essai).", flush=True)

        mdp = secrets.token_urlsafe(32)
        api("PATCH", f"database/user/{ids[ROLE_SITE]}/", {"password": mdp})
        remplacer_fichier(sftp, APP + "/myvault.env", env_renouvele(env, mdp, secrets.token_hex(32)),
                          DROITS_REGLAGES_SITE)
        print(f"Nouveau mot de passe pour {ROLE_SITE} (site), nouvelle clé AUTH_SECRET.", flush=True)
        print("Anciennes clés des notifications retirées : la publication en crée de nouvelles.")
    ouvrir_base_au_site()
    # Contrôle : le nouveau mot de passe du propriétaire fonctionne, et on note
    # si alwaysdata a rendu au site la lecture de tout en changeant son mot de
    # passe (bon à savoir avant de faire pareil sur dexvault.fr). L'étape
    # « droits » qui suit remet de toute façon les droits précis.
    lancer_sql_texte(
        f"SELECT has_table_privilege('{ROLE_SITE}', 'myvault.owned_copies', 'SELECT') AS site_lit_les_collections;",
        afficher=True,
    )


def lancer_sql(fichier_sql, verifier_installee=False):
    lancer_sql_texte(pathlib.Path(fichier_sql).read_bytes(), verifier_installee)


def lancer_sql_texte(sql, verifier_installee=False, afficher=False):
    """Envoie le SQL à psql sur le serveur, avec le compte propriétaire de
    la base d'essai lu dans ~/admin-beta (mot de passe sur l'entrée standard,
    jamais dans la commande ni les journaux). Les avertissements de
    PostgreSQL (droit non accordé…) sont toujours affichés."""
    if isinstance(sql, str):
        sql = sql.encode()
    deja = ""
    if verifier_installee:
        deja = (
            'if [ "$(psql -X -tA -c "SELECT count(*) FROM pg_namespace WHERE nspname = \'myvault\'" < /dev/null)" = 1 ]; '
            "then echo DEJA; exit 0; fi\n"
        )
    script = f"""set -euo pipefail
IFS= read -r PGPASSWORD
export PGPASSWORD PGHOST={shlex.quote(PGHOST)} PGPORT=5432 PGDATABASE={BASE} PGUSER={PROPRIETAIRE}
{deja}psql -X {"" if afficher else "-q "}-v ON_ERROR_STOP=1
echo OK
"""
    with ouvrir_serveur() as transport:
        with transport.open_sftp_client() as sftp:
            texte = lire(sftp, ADMIN + "/proprietaire.env")
        if texte is None:
            raise SystemExit("Lancer d'abord la commande « comptes ».")
        reglages = lire_reglages_pg(texte)
        if reglages["PGDATABASE"] != BASE or reglages["PGUSER"] != PROPRIETAIRE:
            raise SystemExit("proprietaire.env ne vise pas la base d'essai : arrêt.")
        canal = transport.open_session(timeout=20)
        canal.settimeout(900)
        canal.exec_command("bash -c " + shlex.quote(script))
        try:
            canal.sendall(reglages["PGPASSWORD"].encode() + b"\n" + sql)
            canal.shutdown_write()
        except OSError:
            # Base déjà installée : le serveur a répondu « DEJA » et fermé
            # l'entrée sans lire le SQL. On lit quand même sa réponse.
            pass
        sortie = canal.makefile("r").read().decode(errors="replace")
        erreurs = canal.makefile_stderr("r").read().decode(errors="replace")
        code = canal.recv_exit_status()
    if "DEJA" in sortie.split():
        print("La base d'essai est déjà installée : rien à faire.")
        return
    if afficher:
        print(sortie.replace("\nOK\n", "\n").rstrip())
    avertissements = [l for l in erreurs.splitlines() if "WARNING" in l or "ATTENTION" in l]
    for ligne in avertissements[:20]:
        print("Avertissement PostgreSQL : " + ligne)
    if code != 0 or "OK" not in sortie.split():
        print(erreurs.strip()[-2000:])
        raise SystemExit("Le SQL a échoué ; la transaction est annulée, rien n'a été gardé.")
    print("SQL appliqué à la base d'essai.")


# --- Publication du code -----------------------------------------------------


def script_installation(commit):
    """Remplace dist/, server/ et node_modules/ d'un coup, sans toucher à
    myvault.env. L'ancienne version reste à côté jusqu'à la fin."""
    assert len(commit) == 40 and all(c in "0123456789abcdef" for c in commit)
    return f"""set -euo pipefail
app={shlex.quote(APP)}
archive="$app/.publication.tar.gz"
neuf="$app/.nouveau"
rm -rf "$neuf"
mkdir -p "$neuf"
tar -xzf "$archive" -C "$neuf"
test -f "$neuf/server/start.cjs" && test -f "$neuf/dist/index.html"
test -f "$app/myvault.env"
for d in dist server node_modules; do
  rm -rf "$app/$d.ancien"
  if [ -e "$app/$d" ]; then mv "$app/$d" "$app/$d.ancien"; fi
  mv "$neuf/$d" "$app/$d"
done
cp "$neuf/package.json" "$app/package.json"
rm -rf "$neuf" "$archive" "$app/dist.ancien" "$app/server.ancien" "$app/node_modules.ancien"
echo {commit} > "$app/.myvault-version"
echo OK
"""


# Clés des notifications sur le téléphone (VAPID, server/push.cjs) : créées
# une seule fois, sur le serveur, par Node.js, et ajoutées à la fin de
# myvault.env (sans changer ses droits 640). La clé privée ne quitte jamais
# le serveur : ni GitHub ni les journaux ne la voient. Le site les lit à son
# redémarrage, juste après.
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
const pub = ecdh.getPublicKey();
const raw = ecdh.getPrivateKey();
const priv = Buffer.concat([Buffer.alloc(32 - raw.length), raw]);
const lines = [
  "# Notifications sur le téléphone (deployment/beta.py)",
  "VAPID_PUBLIC_KEY=" + pub.toString("base64url"),
  "VAPID_PRIVATE_KEY=" + priv.toString("base64url"),
  "VAPID_SUBJECT=https://beta.dexvault.fr",
  "",
];
fs.appendFileSync(file, (text.endsWith("\n") ? "" : "\n") + lines.join("\n"));
console.log("CREE " + pub.toString("base64url"));
"""


def commande_cles_notifications():
    return "node -e " + shlex.quote(SCRIPT_CLES_NOTIFICATIONS) + " " + shlex.quote(APP + "/myvault.env")


def cles_notifications(transport):
    canal = transport.open_session(timeout=20)
    canal.settimeout(60)
    canal.exec_command("bash -lc " + shlex.quote(commande_cles_notifications()))
    sortie = canal.makefile("r").read().decode(errors="replace").strip()
    erreurs = canal.makefile_stderr("r").read().decode(errors="replace").strip()
    code = canal.recv_exit_status()
    if code != 0 or not (sortie.startswith("CREE ") or sortie == "DEJA"):
        # Rien n'a été écrit : le message de Node ne contient aucune clé.
        print(erreurs[-1500:])
        raise SystemExit("Les clés des notifications n'ont pas pu être créées.")
    if sortie.startswith("CREE "):
        print(f"Clés des notifications créées sur le serveur (clé publique : {sortie[5:17]}…).")


def publier(archive):
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"]).decode().strip()
    with ouvrir_serveur() as transport:
        with transport.open_sftp_client() as sftp:
            if lire(sftp, APP + "/myvault.env") is None:
                raise SystemExit("Pas de myvault.env : lancer d'abord la commande « comptes ».")
            sftp.chmod(APP + "/myvault.env", DROITS_REGLAGES_SITE)
            sftp.put(archive, APP + "/.publication.tar.gz")
        canal = transport.open_session(timeout=20)
        canal.settimeout(600)
        canal.exec_command("bash -c " + shlex.quote(script_installation(commit)))
        sortie = canal.makefile("r").read().decode(errors="replace")
        erreurs = canal.makefile_stderr("r").read().decode(errors="replace")
        code = canal.recv_exit_status()
        if code == 0 and "OK" in sortie.split():
            cles_notifications(transport)
    if code != 0 or "OK" not in sortie.split():
        print(erreurs.strip()[-2000:])
        raise SystemExit("La publication sur l'essai a échoué.")
    print(f"Version {commit[:7]} installée sur l'essai.")
    redemarrer()


if __name__ == "__main__":
    garde_fous()
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "site":
        commande_site()
    elif action == "comptes":
        comptes()
    elif action == "base":
        lancer_sql(sys.argv[2], verifier_installee=True)
    elif action in ("faux-joueurs", "droits", "migrations", "compte-demo"):
        lancer_sql(sys.argv[2])
    elif action == "supprimer-faux-joueurs":
        lancer_sql_texte(pathlib.Path(sys.argv[2]).read_bytes(), afficher=True)
    elif action in ("mot-de-passe", "pieces", "decors-legendaires", "voir-themes", "retirer-themes"):
        lancer_sql_texte(pathlib.Path(sys.argv[2]).read_bytes(), afficher=True)
    elif action == "publier":
        publier(sys.argv[2])
    elif action == "diagnostic":
        diagnostic()
    elif action == "renouveler-secrets":
        renouveler_secrets()
    else:
        raise SystemExit("Usage : beta.py site|comptes|base FICHIER|migrations FICHIER|faux-joueurs FICHIER|supprimer-faux-joueurs FICHIER|compte-demo FICHIER|mot-de-passe FICHIER|pieces FICHIER|decors-legendaires FICHIER|voir-themes FICHIER|retirer-themes FICHIER|droits FICHIER|publier ARCHIVE|diagnostic|renouveler-secrets")
