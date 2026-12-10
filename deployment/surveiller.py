"""Surveillance de DexVault : le site répond-il, et sa base aussi ?

Lancé chaque heure par .github/workflows/surveillance.yml (et à la main).
Vérifie, sans compte ni mot de passe :
- la page de connexion (le serveur Node.js répond) ;
- /api/auth/session (le serveur interroge la base PostgreSQL pour chaque
  visite : une réponse correcte prouve que la base répond aussi).
Chaque vérification est retentée 3 fois (20 s d'écart) avant de conclure à
une panne, pour éviter les fausses alertes.

Usage : python3 surveiller.py https://dexvault.fr [rapport.md]
Code de sortie 0 si tout va bien, 1 en cas de panne (le rapport explique).
"""

import json
import sys
import time
import urllib.error
import urllib.request

ATTEMPTS = 3
PAUSE = 20
TIMEOUT = 20
SLOW = 8  # secondes : au-delà, le site est signalé comme lent


def fetch(url):
    request = urllib.request.Request(
        url, headers={"User-Agent": "DexVault-surveillance/1.0", "Accept": "*/*"}
    )
    started = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            body = response.read(200_000)
            return response.status, body, time.monotonic() - started
    except urllib.error.HTTPError as error:
        return error.code, error.read(2000), time.monotonic() - started
    except Exception as error:  # réseau, délai dépassé, certificat…
        return None, str(error).encode()[:300], time.monotonic() - started


def check_page(base):
    status, body, seconds = fetch(base + "/connexion")
    if status != 200:
        return False, f"page de connexion : réponse {status or 'aucune'}", seconds
    if b"DexVault" not in body:
        return False, "page de connexion : contenu inattendu", seconds
    return True, "page de connexion : OK", seconds


def check_api(base):
    status, body, seconds = fetch(base + "/api/auth/session")
    if status != 200:
        detail = {
            None: "pas de réponse",
            500: "erreur du serveur",
            503: "base de données indisponible",
        }.get(status, f"réponse {status}")
        return False, f"serveur et base : {detail}", seconds
    try:
        data = json.loads(body)
    except ValueError:
        return False, "serveur et base : réponse illisible", seconds
    if "csrf" not in data:
        return False, "serveur et base : réponse incomplète", seconds
    return True, "serveur et base de données : OK", seconds


def run(base, attempts=ATTEMPTS, pause=PAUSE):
    base = base.rstrip("/")
    lines, healthy = [], True
    for check in (check_page, check_api):
        for attempt in range(1, attempts + 1):
            ok, message, seconds = check(base)
            if ok or attempt == attempts:
                break
            time.sleep(pause)
        slow = ok and seconds > SLOW
        lines.append(
            ("✅ " if ok and not slow else "🐢 " if ok else "❌ ")
            + message
            + f" ({seconds:.1f} s"
            + (", lent" if slow else "")
            + (f", après {attempt} essais" if attempt > 1 else "")
            + ")"
        )
        healthy = healthy and ok
    return healthy, lines


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    healthy, lines = run(sys.argv[1])
    report = "\n".join(f"- {line}" for line in lines)
    print(("DexVault répond." if healthy else "DexVault NE RÉPOND PAS.") + "\n" + report)
    if len(sys.argv) > 2:
        with open(sys.argv[2], "w", encoding="utf-8") as out:
            out.write(report + "\n")
    return 0 if healthy else 1


if __name__ == "__main__":
    sys.exit(main())
