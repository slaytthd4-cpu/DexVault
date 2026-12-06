"""Veille des nouvelles cartes : compare le catalogue à TCGdex et aux scans
Pokécardex, chaque semaine (.github/workflows/veille-cartes.yml).

- TCGdex : extensions et cartes absentes de catalogue/sets/ (ce que
  catalogue/import-catalog.py ajouterait).
- Pokécardex : scans d'extensions suivies (scans en grand, promos) à un numéro
  absent du catalogue, jusqu'à 30 numéros après le plus grand connu. Les cartes
  écartées volontairement sont dans catalogue/cartes-ignorees.json.

Lecture seule : rien n'est modifié. Écrit un rapport Markdown et sort avec le
code 0 (rien de nouveau), 10 (nouveautés) ou 1 (source injoignable).

    python3 deployment/veille-cartes.py rapport.md
"""
import concurrent.futures
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
TCGDEX = "https://api.tcgdex.net/v2/fr/"
SCANS = "https://pokecardex-scans.b-cdn.net/sets/{code}/FR/{n}.jpg?class=hd"
AGENT = {"User-Agent": "DexVault-veille-cartes/1.0"}
TIMEOUT = 30
MARGE = 30  # numéros essayés après le plus grand connu
# Promos suivies en plus des extensions de dist/js/catalog/images.js.
PROMOS = {"mep": "MEP", "svp": "SVP", "mee": "MEE", "sve": "SVE"}


def get_json(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=TIMEOUT) as r:
                return json.load(r)
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))


def scan_exists(code, n):
    """Vrai si Pokécardex a un scan à ce numéro (requête légère HEAD)."""
    url = SCANS.format(code=code, n=n)
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=AGENT, method="HEAD")
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                return r.headers.get("Content-Type", "").startswith("image/")
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return False
        except Exception:
            pass
        time.sleep(1 + attempt)
    return False


def suivis():
    """Extensions suivies chez Pokécardex : {id du catalogue: code}."""
    src = (ROOT / "dist/js/catalog/images.js").read_text()
    block = src[src.index("{"): src.index("\n};")]
    codes = dict(re.findall(r'"?([\w.]+)"?\s*:\s*"([A-Z0-9]+)"', block))
    return {**codes, **PROMOS}


def tcgdex_nouveautes(fetch=get_json):
    local = {p.stem: json.loads(p.read_text()) for p in (ROOT / "catalogue/sets").glob("*.json")}
    extensions, cartes = [], []
    sets = [s for s in fetch(TCGDEX + "sets")]
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        fresh = list(pool.map(lambda s: fetch(TCGDEX + "sets/" + s["id"]), sets))
    for d in fresh:
        if d.get("serie", {}).get("id") == "tcgp":  # Pokémon Pocket : hors catalogue
            continue
        old = local.get(d["id"])
        if old is None:
            extensions.append(f"{d['name']} (`{d['id']}`, {len(d.get('cards', []))} cartes, sortie {d.get('releaseDate', '?')})")
            continue
        known = {c["id"] for c in old.get("cards", [])}
        for c in d.get("cards", []):
            if c["id"] not in known:
                cartes.append(f"{d['name']} n° {c['localId']} {c['name']} (`{c['id']}`)")
    return extensions, cartes


def pokecardex_nouveautes(exists=scan_exists):
    catalog = json.loads((ROOT / "dist/data/catalog.json").read_text())
    ignorees = set(json.loads((ROOT / "catalogue/cartes-ignorees.json").read_text()))
    names = {s["id"]: s["name"] for s in catalog["sets"]}
    trouvees = []
    for sid, code in sorted(suivis().items()):
        have = {int(c["localId"]) for c in catalog["cards"] if c["setId"] == sid and c["localId"].isdigit()}
        if not have:
            continue
        todo = [n for n in range(1, max(have) + MARGE + 1) if n not in have and f"{sid}-{n:03d}" not in ignorees]
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            found = [n for n, ok in zip(todo, pool.map(lambda n: exists(code, n), todo)) if ok]
        for n in found:
            trouvees.append(f"{names.get(sid, sid)} n° {n} : {SCANS.format(code=code, n=n)}")
    return trouvees


def rapport(extensions, cartes, scans):
    lignes = []
    if extensions:
        lignes += ["### Nouvelles extensions chez TCGdex", "", *[f"- {x}" for x in extensions], ""]
    if cartes:
        lignes += [f"### Nouvelles cartes chez TCGdex ({len(cartes)})", "", *[f"- {x}" for x in cartes[:200]], ""]
    if scans:
        lignes += [f"### Scans Pokécardex de cartes absentes du catalogue ({len(scans)})", "", *[f"- {x}" for x in scans[:200]], ""]
    return "\n".join(lignes) if lignes else "Rien de nouveau : le catalogue est à jour."


def main(out):
    try:
        extensions, cartes = tcgdex_nouveautes()
        scans = pokecardex_nouveautes()
    except Exception as e:
        pathlib.Path(out).write_text(f"Veille impossible : {type(e).__name__}")
        print("Veille impossible :", type(e).__name__)
        return 1
    texte = rapport(extensions, cartes, scans)
    pathlib.Path(out).write_text(texte)
    print(texte)
    return 10 if (extensions or cartes or scans) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "rapport.md"))
