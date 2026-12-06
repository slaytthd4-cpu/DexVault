"""Construit dist/data/illustrators.json : chaque illustrateur et ses cartes du catalogue.

Source : API TCGdex (français), /illustrators puis /illustrators/<nom>.
Les variantes d'écriture d'un même nom (majuscules, espaces, guillemets en trop) sont
regroupées. Seules les cartes présentes dans dist/data/catalog.json sont gardées.
Usage : python3 catalogue/import-illustrators.py (accès à api.tcgdex.net requis).
"""
import concurrent.futures
import datetime
import json
import pathlib
import re
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
API = "https://api.tcgdex.net/v2/fr/"


# Noms mal saisis à la source → nom correct.
CORRECTIONS_SOURCE = {
    '"Big Mama" Tagawa"Big Mama" Tagawa': '"Big Mama" Tagawa',
}


def fetch(path):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(API + path, timeout=40) as response:
                return json.load(response)
        except Exception:
            if attempt == 3:
                raise
            time.sleep(1 + attempt * 2)


def key(name):
    """Compare sans casse, espaces ni ponctuation (« akyCG Works » = « aky CG Works »)."""
    return re.sub(r"[\W_]+", "", name.casefold())


CORRECTIONS = {key(wrong): right for wrong, right in CORRECTIONS_SOURCE.items()}


def display(names):
    """Préfère l'écriture la plus courante, puis celle qui n'est pas tout en majuscules."""
    return sorted(names, key=lambda n: (-names[n], n.isupper(), n))[0]


def main():
    catalog = json.loads((ROOT / "dist/data/catalog.json").read_text())
    known = {card["id"] for card in catalog["cards"]}
    aliases = catalog.get("aliases", {})
    raw = fetch("illustrators")
    groups = {}
    for name in raw:
        if not name.strip():
            continue
        fixed = CORRECTIONS.get(key(name), name)
        groups.setdefault(key(fixed), {"names": {}, "sources": []})
        groups[key(fixed)]["sources"].append(name)

    def cards_of(name):
        data = fetch("illustrators/" + urllib.parse.quote(name, safe=""))
        return name, data.get("cards", []) if isinstance(data, dict) else []

    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for name, cards in pool.map(cards_of, [n for g in groups.values() for n in g["sources"]]):
            results[name] = cards

    illustrators = []
    for group in groups.values():
        ids = set()
        for name in group["sources"]:
            cards = results[name]
            group["names"][CORRECTIONS.get(key(name), name)] = len(cards)
            for card in cards:
                card_id = aliases.get(card["id"], card["id"])
                if card_id in known:
                    ids.add(card_id)
        if ids:
            illustrators.append({"name": display(group["names"]), "cards": sorted(ids)})
    illustrators.sort(key=lambda i: (-len(i["cards"]), i["name"].casefold()))
    out = {
        "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "source": "TCGdex",
        "illustrators": illustrators,
    }
    (ROOT / "dist/data/illustrators.json").write_text(
        json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n"
    )
    covered = len({c for i in illustrators for c in i["cards"]})
    print(f"{len(illustrators)} illustrateurs, {covered} cartes sur {len(known)} attribuées.")


if __name__ == "__main__":
    main()
