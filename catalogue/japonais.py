"""Cartes japonaises du catalogue.

Elles sont gardées dans catalogue/japonais.json (écrit par import-japonais.py) et
ajoutées à la fin de dist/data/catalog.json, après les cartes françaises.
"""
import json
import pathlib

SOURCE = pathlib.Path(__file__).resolve().parent / "japonais.json"


def ajouter(catalog):
    """Remplace les cartes japonaises de `catalog` par celles de japonais.json."""
    catalog["sets"] = [s for s in catalog["sets"] if s.get("lang") != "ja"]
    catalog["cards"] = [c for c in catalog["cards"] if c.get("lang") != "ja"]
    if not SOURCE.exists():
        return
    known = {c["id"] for c in catalog["cards"]}
    extra = json.loads(SOURCE.read_text())
    for card in extra["cards"]:
        if card.get("fr") not in known:
            card.pop("fr", None)
    catalog["sets"] += extra["sets"]
    catalog["cards"] += extra["cards"]
