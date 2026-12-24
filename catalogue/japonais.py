"""Cartes japonaises du catalogue : ce que partagent les deux imports.

- japonais.json : 34 extensions avec les images de TCGdex (import-japonais.py) ;
- japonais-tcgplayer.json : les autres, avec les images de TCGplayer
  (import-japonais-tcgplayer.py).

Les deux sont ajoutés à la fin de dist/data/catalog.json, après les cartes françaises.
"""
import datetime
import json
import pathlib
import re
import time
import urllib.request

DOSSIER = pathlib.Path(__file__).resolve().parent
SOURCE = DOSSIER / "japonais.json"
SOURCE_TCGPLAYER = DOSSIER / "japonais-tcgplayer.json"
PRODUCTS_URL = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json"

TYPES = {
    "Grass": "Plante",
    "Fire": "Feu",
    "Water": "Eau",
    "Lightning": "Électrique",
    "Psychic": "Psy",
    "Fighting": "Combat",
    "Darkness": "Obscurité",
    "Metal": "Métal",
    "Dragon": "Dragon",
    "Colorless": "Incolore",
    "Fairy": "Fée",
}
# Énergies de base : plusieurs écritures dans le catalogue français, une seule ici.
ENERGIES = {
    "基本草エネルギー": "Énergie Plante de base",
    "基本炎エネルギー": "Énergie Feu de base",
    "基本水エネルギー": "Énergie Eau de base",
    "基本雷エネルギー": "Énergie Électrique de base",
    "基本超エネルギー": "Énergie Psy de base",
    "基本闘エネルギー": "Énergie Combat de base",
    "基本悪エネルギー": "Énergie Obscurité de base",
    "基本鋼エネルギー": "Énergie Métal de base",
}


def fetch(url):
    failure = None
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.load(response)
        except Exception as error:
            failure = error
            time.sleep(1 + attempt)
    raise SystemExit(f"{url} ne répond pas : {failure}")


def days(date):
    return datetime.date.fromisoformat(date or "1999-01-01").toordinal()


def simple(text):
    return re.sub(r"[\W_]+", "", (text or "").casefold())


def ecrire(path, data):
    """Une carte par ligne : les différences se lisent dans GitHub."""
    lines = lambda items: ",\n".join(json.dumps(x, ensure_ascii=False) for x in items)
    parts = [f'"{key}": [\n{lines(items)}\n]' for key, items in data.items()]
    path.write_text("{" + ",\n".join(parts) + "}\n")


def ajouter(catalog):
    """Remplace les cartes japonaises de `catalog` par celles des deux fichiers."""
    catalog["sets"] = [s for s in catalog["sets"] if s.get("lang") != "ja"]
    catalog["cards"] = [c for c in catalog["cards"] if c.get("lang") != "ja"]
    known = {c["id"] for c in catalog["cards"]}
    sets, cards, extras = [], [], {}
    for source in (SOURCE, SOURCE_TCGPLAYER):
        if not source.exists():
            continue
        data = json.loads(source.read_text())
        sets += data["sets"]
        cards += data["cards"]
        # Image ou cote trouvée depuis pour une carte de japonais.json.
        extras |= {x["id"]: x for x in data.get("complements", [])}
    for card in cards:
        card |= extras.get(card["id"], {})
        if card.get("tcg"):
            card.pop("imageUnavailable", None)
        if card.get("fr") not in known:
            card.pop("fr", None)
    catalog["sets"] += sorted(sets, key=lambda s: s["releaseDate"], reverse=True)
    catalog["cards"] += cards
