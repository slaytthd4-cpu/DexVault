"""Contrôle les liens carte → produit Cardmarket (lecture seule, rien n'est modifié).

Le nom et les attaques en anglais de chaque carte (TCGdex) sont comparés à la
liste officielle des produits Cardmarket, qui écrit les attaques dans le nom :
« Umbreon [Dark Moon | Shadow Bind] ». Deux listes sont affichées :
- les liens dont aucune attaque ne correspond alors qu'un autre produit de la
  même extension correspond (lien faux presque à coup sûr) ;
- les cartes sans lien pour lesquelles un produit libre correspond.
Les corrections se font à la main dans cardmarket-ids.json, puis dans le champ
« cm » de dist/data/catalog.json (import-cardmarket-ids.py le recopie).
Usage : python3 catalogue/verifier-cardmarket.py
"""
import collections
import concurrent.futures
import json
import pathlib
import re
import unicodedata
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
PRODUCTS_URL = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json"
GRAPHQL_URL = "https://api.tcgdex.net/v2/graphql"


def simple(text):
    text = text.replace("&female;", "f").replace("&male;", "m").replace("♀", "f").replace("♂", "m")
    text = text.replace("Gold Star", "Star").replace("☆", "Star")
    text = re.sub(r"δ|Delta Species|\bLv\.\s*\d+|\bLV\.?X\b", "", text)
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", text)


def product_key(name):
    match = re.search(r"\[([^\[\]]{4,})\]\s*$", name)
    if not match:
        return simple(name), frozenset()
    return simple(name[: match.start()]), frozenset(simple(a) for a in match[1].split("|"))


def english(set_id):
    query = (
        '{cards(filters:{id:"%s-"},pagination:{page:1,itemsPerPage:500})'
        "{id name attacks{name} abilities{name}}}" % set_id
    )
    request = urllib.request.Request(
        GRAPHQL_URL, json.dumps({"query": query}).encode(), {"content-type": "application/json"}
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)["data"]["cards"] or []
        except Exception as error:
            failure = error
    raise SystemExit(f"TCGdex ne répond pas pour {set_id} : {failure}")


def main():
    cards = json.loads((ROOT / "dist/data/catalog.json").read_text())["cards"]
    # Les cartes japonaises ont leurs propres produits (import-japonais.py).
    cards = [c for c in cards if c.get("lang") != "ja"]
    with urllib.request.urlopen(PRODUCTS_URL, timeout=120) as response:
        products = {p["idProduct"]: p for p in json.load(response)["products"]}
    keys = {i: product_key(p["name"]) for i, p in products.items()}
    names = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for found in pool.map(english, sorted({c["setId"] for c in cards})):
            for c in found:
                moves = (c.get("attacks") or []) + (c.get("abilities") or [])
                names[c["id"]] = simple(c["name"]), frozenset(
                    simple(m["name"]) for m in moves if m and m.get("name")
                )
    used = {c["cm"] for c in cards if c.get("cm")}
    expansions = collections.defaultdict(collections.Counter)
    for c in cards:
        if c.get("cm") in products:
            expansions[c["setId"]][products[c["cm"]]["idExpansion"]] += 1
    by_key = collections.defaultdict(list)
    for i, key in keys.items():
        by_key[products[i]["idExpansion"], key].append(i)
    wrong, missing = [], []
    for c in cards:
        key = names.get(c["id"])
        if not key or not key[1] or not expansions[c["setId"]]:
            continue
        expansion = expansions[c["setId"]].most_common(1)[0][0]
        matches = by_key[expansion, key]
        if not matches:
            continue
        line = f"{c['id']} {c['name']} → " + ", ".join(f"{i} {products[i]['name']}" for i in matches)
        if not c.get("cm"):
            if any(i not in used for i in matches):
                missing.append(line)
        elif c["cm"] in keys and not key[1] & keys[c["cm"]][1]:
            wrong.append(f"{line} (lié à {c['cm']} {products[c['cm']]['name']})")
    print(f"{len(used)} cartes liées sur {len(cards)}.")
    print(f"\nLiens à corriger : {len(wrong)}", *wrong, sep="\n")
    print(f"\nCartes sans lien, avec un produit possible : {len(missing)}", *missing, sep="\n")


if __name__ == "__main__":
    main()
