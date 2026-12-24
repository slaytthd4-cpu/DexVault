"""Associe chaque carte du catalogue à son produit Cardmarket (idProduct).

Les prix viennent ensuite uniquement du fichier officiel de Cardmarket
(price_guide_6.json), qui identifie les cartes par ce numéro. TCGdex ne sert
qu'ici, une fois, pour trouver la correspondance carte → idProduct.

Résultat : catalogue/cardmarket-ids.json ({ "sv03.5-006": 733601, ... }), puis
le champ « cm » est ajouté aux cartes de dist/data/catalog.json.
Les correspondances déjà connues sont gardées : relancer ne refait que les manquantes.

Versions : TCGdex donne parfois le produit de la version normale à toutes les
versions d'une carte (normale, illustration alternative, rare secrète…). Avec la
liste officielle des produits Cardmarket (products_singles_6.json), chaque version
reçoit son propre produit, dans l'ordre des numéros. Si le nombre de versions ne
correspond pas, seule la plus petite garde son produit : mieux vaut aucun prix
qu'un prix faux.
Usage : python3 catalogue/import-cardmarket-ids.py (accès à api.tcgdex.net requis).
"""
import concurrent.futures
import json
import re
import unicodedata
import pathlib
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
MAPPING = ROOT / "catalogue/cardmarket-ids.json"
PRODUCTS_URL = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json"
CATALOG = ROOT / "dist/data/catalog.json"


def fetch(card_id):
    url = "https://api.tcgdex.net/v2/fr/cards/" + urllib.parse.quote(card_id, safe="")
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                data = json.load(response)
            product = ((data.get("pricing") or {}).get("cardmarket") or {}).get("idProduct")
            return card_id, product if isinstance(product, int) and product > 0 else None
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return card_id, None
        except Exception:
            pass
        time.sleep(1 + attempt * 2)
    return card_id, "erreur"


def number(card):
    digits = "".join(ch for ch in card["localId"] if ch.isdigit())
    return (int(digits or 0), card["localId"])


def fix_versions(cards, mapping):
    """Donne à chaque version d'une carte son propre produit Cardmarket."""
    with urllib.request.urlopen(PRODUCTS_URL, timeout=120) as response:
        products = json.load(response)["products"]
    by_id = {p["idProduct"]: p for p in products}
    versions = {}
    for p in products:
        versions.setdefault((p["idExpansion"], p["idMetacard"]), []).append(p["idProduct"])
    groups = {}
    for card in cards:
        if mapping.get(card["id"]):
            groups.setdefault(mapping[card["id"]], []).append(card)
    fixed = dropped = 0
    for product, group in groups.items():
        if len(group) < 2:
            continue
        group.sort(key=number)
        p = by_id.get(product)
        candidates = sorted(versions.get((p["idExpansion"], p["idMetacard"]), [])) if p else []
        if len(candidates) == len(group):
            for card, candidate in zip(group, candidates):
                mapping[card["id"]] = candidate
            fixed += len(group)
        else:
            for card in group[1:]:
                mapping[card["id"]] = None
            dropped += len(group) - 1
    # Dernière sécurité : un produit ne doit jamais servir à deux cartes.
    owners = {}
    for card in sorted(cards, key=lambda c: (c["setId"], number(c))):
        product = mapping.get(card["id"])
        if not product:
            continue
        if product in owners:
            mapping[card["id"]] = None
            dropped += 1
        else:
            owners[product] = card["id"]
    print(f"Versions : {fixed} cartes corrigées, {dropped} sans prix (version incertaine).")


# Mots trop courants pour distinguer deux cartes.
COMMON = {"ex", "gx", "v", "vmax", "vstar", "the", "of", "s", "lv", "x", "radiant", "shining",
          "dark", "light", "team", "rocket", "mega", "m", "star", "break", "prime", "legend",
          "tag", "and", "galarian", "alolan", "hisuian", "paldean", "ball"}
# Fausses alertes vérifiées à la main (orthographe différente du même nom).
NAME_OK = {"bw7-107", "me06-101"}


def name_words(text):
    text = unicodedata.normalize("NFKD", text.replace("’", "'")).encode("ascii", "ignore").decode().lower()
    text = re.sub(r"\[.*?\]", " ", text)  # « [Version | Extension] » de Cardmarket
    return {w for w in re.findall(r"[a-z0-9]+", text.replace("'s ", " ")) if w not in COMMON}


def check_names(cards, mapping):
    """Le nom anglais de la carte (TCGdex) doit correspondre au produit lié.
    Sinon le lien est retiré : pas de prix plutôt qu'un prix faux."""
    with urllib.request.urlopen(PRODUCTS_URL, timeout=120) as response:
        names = {p["idProduct"]: p["name"] for p in json.load(response)["products"]}
    english = {}
    for set_id in sorted({c["setId"] for c in cards if mapping.get(c["id"])}):
        try:
            url = "https://api.tcgdex.net/v2/en/sets/" + urllib.parse.quote(set_id, safe="")
            with urllib.request.urlopen(url, timeout=30) as response:
                for c in json.load(response).get("cards", []):
                    english[f"{set_id}-{c['localId']}"] = c["name"]
        except Exception:
            pass  # extension sans version anglaise : pas de contrôle possible
    removed = []
    for card in cards:
        product = mapping.get(card["id"])
        name = english.get(card["id"])
        if not product or not name or product not in names or card["id"] in NAME_OK:
            continue
        a, b = name_words(name), name_words(names[product])
        close = any(x == y or (len(x) >= 4 and len(y) >= 4 and (x.endswith(y) or y.endswith(x)))
                    for x in a for y in b)
        if a and b and not close:
            mapping[card["id"]] = None
            removed.append(card["id"])
    print(f"Noms : {len(removed)} liens retirés (produit d'une autre carte).")
    return removed


def main():
    catalog = json.loads(CATALOG.read_text())
    mapping = json.loads(MAPPING.read_text()) if MAPPING.exists() else {}
    # Les cartes japonaises gardent le produit donné par import-japonais.py.
    cards = [c for c in catalog["cards"] if c.get("lang") != "ja"]
    todo = [c["id"] for c in cards if c["id"] not in mapping]
    errors = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        for i, (card_id, product) in enumerate(pool.map(fetch, todo), 1):
            if product == "erreur":
                errors += 1
            else:
                mapping[card_id] = product
            if i % 1000 == 0:
                print(i, "/", len(todo), flush=True)
    fix_versions(cards, mapping)
    check_names(cards, mapping)
    MAPPING.write_text(json.dumps(dict(sorted(mapping.items())), indent=0) + "\n")
    found = 0
    for card in cards:
        product = mapping.get(card["id"])
        if product:
            card["cm"] = product
            found += 1
        else:
            card.pop("cm", None)
    CATALOG.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")))
    print(f"{found} cartes sur {len(cards)} liées à Cardmarket ; {errors} erreurs (à relancer).")


if __name__ == "__main__":
    main()
