"""Construit catalogue/japonais.json, puis ajoute ces cartes à dist/data/catalog.json.

Sources :
- TCGdex (japonais) : extensions, numéros, noms japonais, images, illustrateurs,
  types, raretés et numéro de produit Cardmarket ;
- liste officielle des produits Cardmarket : une carte japonaise et sa version
  occidentale y portent le même « idMetacard ». C'est ce qui donne le nom français
  et la carte française équivalente (champ « fr », même illustrateur exigé).

Seules les extensions de NOMS sont importées : celles dont TCGdex a les images.
Pour en ajouter une, l'écrire dans NOMS et relancer.

Identifiants : « ja- » + identifiant TCGdex (« ja-SV2a-006 »). TCGdex emploie le
même identifiant pour le japonais, le coréen et le chinois : le préfixe évite de
les confondre. Un identifiant publié ne change plus jamais (les collections s'en
servent).

Usage : python3 catalogue/import-japonais.py (accès à api.tcgdex.net et
downloads.s3.cardmarket.com requis), puis node catalogue/build-card-hashes.cjs.
"""
import collections
import concurrent.futures
import datetime
import json
import pathlib
import re
import time
import urllib.parse
import urllib.request

import japonais

ROOT = pathlib.Path(__file__).resolve().parents[1]
CATALOG = ROOT / "dist/data/catalog.json"
API = "https://api.tcgdex.net/v2/ja/"
PRODUCTS_URL = "https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json"

SERIES = {"SV": "Écarlate et Violet", "S": "Épée et Bouclier"}
NOMS = {
    "SV10": "The Glory of Team Rocket",
    "SV9a": "Heat Wave Arena",
    "SV9": "Battle Partners",
    "SV8a": "Terastal Festival ex",
    "SV8": "Super Electric Breaker",
    "SV7a": "Paradise Dragona",
    "SVLS": "Starter Set Ceruledge ex",
    "SVLN": "Starter Set Sylveon ex",
    "SV7": "Stellar Miracle",
    "SVK": "Deck Build Box Stellar Miracle",
    "SV6a": "Night Wanderer",
    "SV6": "Mask of Change",
    "SV5a": "Crimson Haze",
    "SV5K": "Wild Force",
    "SV4a": "Shiny Treasure ex",
    "SV4K": "Ancient Roar",
    "SV4M": "Future Flash",
    "SV3a": "Raging Surf",
    "SV3": "Ruler of the Black Flame",
    "SV2a": "Pokémon Card 151",
    "SV2P": "Snow Hazard",
    "SV2D": "Clay Burst",
    "SV1a": "Triplet Beat",
    "SV1S": "Scarlet ex",
    "SV1V": "Violet ex",
    "S12a": "VSTAR Universe",
    "S12": "Paradigm Trigger",
    "S11a": "Incandescent Arcana",
    "S11": "Lost Abyss",
    "S10a": "Dark Phantasma",
    "S10D": "Time Gazer",
    "S10P": "Space Juggler",
    "S9a": "Battle Region",
    "S9": "Star Birth",
}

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
# Cartes sans équivalent trouvé par Cardmarket, vérifiées à la main.
NOMS_CARTES = {
    "ホウオウ": "Ho-Oh",
    "ゼルネアス": "Xerneas",
    "スクランブルスイッチ": "Échange Combiné",
    "パーフェクトミキサー": "Mixeur Brillant",
    "ポケギア3.0": "Pokématos 3.0",
    "プレシャスキャリー": "Chariot Précieux",
}
# Produits Cardmarket que TCGdex a échangés entre deux cartes voisines (vérifiés
# avec le nom, le numéro de Pokédex ou l'illustrateur).
PRODUITS_ECHANGES = [("S11-047", "S11-048"), ("SV8a-190", "SV8a-191"), ("SV1a-027", "SV1a-028")]
# Raretés que TCGdex ne donne pas, lues sur les mêmes cartes de l'édition française.
RARETES_PLAGES = {
    "SV8a": [
        (188, 199, "Ultra Rare"),
        (200, 232, "Illustration spéciale rare"),
        (233, 237, "Hyper rare"),
    ]
}
# Raretés de TCGdex → raretés du site (dist/js/catalog/filters.js). TCGdex appelle
# « Holo Rare », « Secret Rare » et « Mega Hyper Rare » les HR et UR japonaises.
RARETES = {
    "Common": "Commune",
    "Uncommon": "Peu Commune",
    "Rare": "Rare",
    "Double rare": "Double rare",
    "Triple Rare": "Double rare",
    "Radiant Rare": "Radieux Rare",
    "ACE SPEC Rare": "HIGH-TECH rare",
    "Illustration rare": "Illustration rare",
    "Ultra Rare": "Ultra Rare",
    "Special illustration rare": "Illustration spéciale rare",
    "Hyper rare": "Hyper rare",
    "Mega Hyper Rare": "Hyper rare",
    "Secret Rare": "Hyper rare",
    "Holo Rare": "Hyper rare",
    "Shiny rare": "Shiny rare",
    "Shiny Ultra Rare": "Chromatique ultra rare",
    "Character Rare": "Character Rare",
    "Character Super Rare": "Character Super Rare",
}
ORDRE_SECRETES = [
    "Character Rare",
    "Illustration rare",
    "Ultra Rare",
    "Character Super Rare",
    "Illustration spéciale rare",
    "Hyper rare",
    "Magnifique rare",
]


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


def product_of(card):
    for version in card.get("variants_detailed") or []:
        product = (version.get("thirdParty") or {}).get("cardmarket")
        if product:
            return product
    return None


def known_rarity(card, serie):
    """Rareté donnée par TCGdex, dans les mots du site."""
    rarity = RARETES.get(card.get("rarity"))
    name = card["name"]
    if serie == "S" and rarity == "Double rare":
        if name.endswith("VMAX"):
            return "Holo Rare VMAX"
        if name.endswith("VSTAR"):
            return "Holo Rare VSTAR"
        return "Holo Rare V"
    # Épée et Bouclier : arc-en-ciel et or s'appellent « rare secrète » en France.
    if serie == "S" and rarity == "Hyper rare":
        return "Magnifique rare"
    return rarity


def guessed_rarities(cards, official, serie, ace_specs):
    """Raretés que TCGdex ne donne pas, déduites du nom et de la place dans la série.

    Les cartes secrètes japonaises sont toujours rangées par rareté : le résultat
    n'est gardé que si l'ordre des numéros le confirme.
    """
    out, seen, trainers = {}, collections.Counter(), False
    for card in cards:
        name, trainer = card["name"], card.get("trainerType") == "Supporter"
        if int(card["localId"]) <= official:
            if name in ace_specs:
                out[card["id"]] = "HIGH-TECH rare"
            elif name.startswith("かがやく"):
                out[card["id"]] = "Radieux Rare"
            elif serie == "S" and name.endswith(("VMAX", "VSTAR")):
                out[card["id"]] = "Holo Rare " + ("VMAX" if name.endswith("VMAX") else "VSTAR")
            continue
        seen[name] += 1
        if card["category"] != "Pokemon" and not trainer:
            rarity = "Hyper rare"
        elif serie == "S":
            if trainer:
                rarity = "Ultra Rare" if seen[name] == 1 else "Hyper rare"
                trainers = True
            elif name.endswith(("VMAX", "VSTAR")):
                rarity = "Hyper rare"
            elif name.endswith("V"):
                rarity = "Character Super Rare" if trainers else "Ultra Rare"
            else:
                rarity = "Character Rare"
        elif card["category"] == "Pokemon" and not name.endswith("ex"):
            rarity = "Illustration rare"
        else:
            rarity = ["Ultra Rare", "Illustration spéciale rare", "Hyper rare"][min(seen[name], 3) - 1]
        out[card["id"]] = "Magnifique rare" if serie == "S" and rarity == "Hyper rare" else rarity
    return out


def rarities(cards, official, serie, ace_specs):
    guessed = guessed_rarities(cards, official, serie, ace_specs)
    out, places, wrong = {}, [], 0
    for card in cards:
        known = known_rarity(card, serie)
        guess = guessed.get(card["id"])
        if known and guess and known != guess:
            wrong += 1
        out[card["id"]] = known or guess
        if int(card["localId"]) > official and out[card["id"]] in ORDRE_SECRETES:
            places.append(ORDRE_SECRETES.index(out[card["id"]]))
    ordered = places == sorted(places)
    if not ordered:  # secrètes : déduction douteuse, on ne garde que ce que dit TCGdex
        for card in cards:
            if int(card["localId"]) > official:
                out[card["id"]] = known_rarity(card, serie)
    return out, ordered, wrong


def main():
    catalog = json.loads(CATALOG.read_text())
    french = [c for c in catalog["cards"] if c.get("lang") != "ja"]
    products = {p["idProduct"]: p for p in fetch(PRODUCTS_URL)["products"]}
    artists = {
        card_id: simple(entry["name"])
        for entry in json.loads((ROOT / "dist/data/illustrators.json").read_text())["illustrators"]
        for card_id in entry["cards"]
    }
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        sets = list(pool.map(lambda s: fetch(API + "sets/" + s), NOMS))
        ids = [c["id"] for s in sets for c in s["cards"]]
        details = dict(
            zip(ids, pool.map(lambda i: fetch(API + "cards/" + urllib.parse.quote(i)), ids))
        )

    product_ids = {card_id: product_of(card) for card_id, card in details.items()}
    for a, b in PRODUITS_ECHANGES:
        product_ids[a], product_ids[b] = product_ids[b], product_ids[a]

    # Cartes françaises de chaque « metacard » Cardmarket, et noms français connus.
    twins = collections.defaultdict(list)
    for card in french:
        product = products.get(card.get("cm"))
        if product:
            twins[product["idMetacard"]].append(card)
    names = collections.defaultdict(collections.Counter)
    for card in details.values():
        product = products.get(product_ids[card["id"]])
        for twin in twins.get(product["idMetacard"], []) if product else []:
            names[card["name"]][twin["name"]] += 1

    ace_specs = {c["name"] for c in details.values() if c.get("rarity") == "ACE SPEC Rare"}
    released = {s["id"]: s.get("releaseDate") for s in catalog["sets"]}
    out_sets, out_cards, unnamed, used = [], [], [], set()
    for data in sets:
        set_id, serie = data["id"], re.match(r"[A-Z]+", data["id"])[0]
        serie = "SV" if serie.startswith("SV") else "S"
        official = data["cardCount"]["official"]
        cards = sorted((details[c["id"]] for c in data["cards"]), key=lambda c: int(c["localId"]))
        rarity, ordered, wrong = rarities(cards, official, serie, ace_specs)
        for first, last, value in RARETES_PLAGES.get(set_id, []):
            for card in cards:
                if first <= int(card["localId"]) <= last:
                    rarity[card["id"]] = value
        print(f"{set_id} : {len(cards)} cartes, raretés {'ordonnées' if ordered else 'NON ORDONNÉES'}, {wrong} écarts")
        for card in cards:
            product = product_ids[card["id"]]
            if product in used or product not in products:
                product = None
            used.add(product)
            artist = simple(card.get("illustrator"))
            pool_ = twins.get(products[product]["idMetacard"], []) if product else []
            same_art = [t for t in pool_ if artist and artists.get(t["id"]) == artist]
            # La version la plus proche : même place (principale ou secrète),
            # puis une vraie extension plutôt qu'une promo, puis la sortie la
            # plus proche de la japonaise.
            secret = int(card["localId"]) > official

            def closeness(twin):
                number = int(twin["localId"]) if twin["localId"].isdigit() else 0
                twin_secret = twin["official"] > 0 and number > twin["official"]
                promo = "Promo" in twin["setName"] or "McDonald" in twin["setName"]
                gap = abs(days(released[twin["setId"]]) - days(data["releaseDate"]))
                return (twin_secret != secret, promo, gap)

            # Un seul nom français par nom japonais : le plus courant.
            name = ENERGIES.get(card["name"]) or NOMS_CARTES.get(card["name"])
            if not name and names.get(card["name"]):
                name = names[card["name"]].most_common(1)[0][0]
            # Pas de lien plutôt qu'un lien vers une carte d'un autre nom.
            same_art = [t for t in same_art if name and simple(t["name"]) == simple(name)]
            twin = min(same_art, key=closeness) if same_art else None
            if twin and closeness(twin)[0]:
                twin = None
            for other in pool_:
                if name and simple(other["name"])[:4] != simple(name)[:4]:
                    print("  à vérifier :", card["id"], name, "/", other["id"], other["name"])
            if not name:
                unnamed.append(card["id"])
                name = card["name"]
            types = [TYPES[t] for t in card.get("types") or []]
            if not types:
                types = [{"Trainer": "Dresseur", "Energy": "Énergie"}.get(card["category"])]
            local = {
                "illustrator": card.get("illustrator"),
                "rarity": rarity[card["id"]],
                "types": [t for t in types if t],
                # « reverse: false » : pas de cote Reverse affichée.
                "variants": {"reverse": False}
                | {k: True for k, v in card["variants"].items() if v},
            }
            entry = {
                "id": "ja-" + card["id"],
                "lang": "ja",
                "name": name,
                "jp": card["name"],
                "localId": card["localId"],
                "official": official,
                "setId": "ja-" + set_id,
                "setName": NOMS[set_id],
                "image": card.get("image"),
                "imageUnavailable": None if card.get("image") else True,
                "cm": product,
                "fr": twin and twin["id"],
                "localDetails": {k: v for k, v in local.items() if v},
            }
            out_cards.append({k: v for k, v in entry.items() if v is not None})
        out_sets.append(
            {
                "id": "ja-" + set_id,
                "lang": "ja",
                "name": NOMS[set_id],
                "jp": data["name"],
                "abbr": set_id,
                "releaseDate": data["releaseDate"],
                "serie": {"id": "ja-" + serie, "name": SERIES[serie]},
                "cardCount": {"official": official, "total": len(cards)},
                "available": len(cards),
            }
        )
    # Une carte par ligne : les différences se lisent dans GitHub.
    lines = lambda items: ",\n".join(json.dumps(x, ensure_ascii=False) for x in items)
    japonais.SOURCE.write_text(
        '{"sets": [\n' + lines(out_sets) + '\n],\n"cards": [\n' + lines(out_cards) + "\n]}\n"
    )
    japonais.ajouter(catalog)
    CATALOG.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")))
    count = lambda key: sum(1 for c in out_cards if c.get(key))
    print(
        f"{len(out_sets)} extensions, {len(out_cards)} cartes : {count('image')} images, "
        f"{count('cm')} cotes, {count('fr')} versions françaises, "
        f"{sum(1 for c in out_cards if c['localDetails'].get('rarity'))} raretés."
    )
    if unnamed:
        print("Sans nom français :", ", ".join(unnamed))


if __name__ == "__main__":
    main()
