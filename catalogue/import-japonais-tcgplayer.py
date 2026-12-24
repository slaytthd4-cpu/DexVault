"""Construit catalogue/japonais-tcgplayer.json, puis l'ajoute à dist/data/catalog.json.

Ce sont les extensions japonaises dont TCGdex n'a pas les images (1996 à aujourd'hui).
TCGplayer a donné son accord écrit et sans condition pour ses images de cartes
japonaises (24/12/2026) ; elles sont affichées depuis son serveur d'images.

Sources :
- tcgcsv.com (copie publique du catalogue TCGplayer) : numéros, noms anglais,
  raretés, types, et le numéro de produit qui donne l'image (champ « tcg ») ;
- liste officielle des produits Cardmarket : champ « cm » (cote), et « idMetacard »,
  commun à une carte japonaise et à sa version occidentale : nom français et carte
  française équivalente (champ « fr ») ;
- TCGdex (japonais) : nom japonais et illustrateur. Ses fiches sans illustrateur
  sont des traductions automatiques : elles ne servent pas.

Une carte est reliée à Cardmarket dans l'extension correspondante, par son nom anglais
et ses attaques. Pas de lien plutôt qu'un lien douteux.

Une extension s'ajoute dans SETS : (identifiant, groupe TCGplayer, extension
Cardmarket, nom affiché, nom japonais si TCGdex ne l'a pas). Un identifiant publié ne
change plus jamais (les collections s'en servent).

Usage : python3 catalogue/import-japonais-tcgplayer.py [--cache dossier]
puis node catalogue/build-card-hashes.cjs, puis encore cette commande : l'empreinte des
images sert à reconnaître la version française quand l'illustrateur est inconnu.
"""
import base64
import collections
import concurrent.futures
import hashlib
import json
import pathlib
import re
import sys
import unicodedata
import urllib.parse

import japonais
from japonais import PRODUCTS_URL, TYPES, days, simple

ROOT = pathlib.Path(__file__).resolve().parents[1]
CATALOG = ROOT / "dist/data/catalog.json"
TCGDEX = "https://api.tcgdex.net/v2/ja/"
TCGPLAYER = "https://tcgcsv.com/tcgplayer/85/"

SETS = [
    ("M6a", 24721, 6603, "30th Celebration"),
    ("MF", 24856, 6628, "Premium Deck Set Espeon & Umbreon"),
    ("M6", 24791, 6636, "Storm Emeralda"),
    ("M5", 24711, 6556, "Abyss Eye"),
    ("M4", 24653, 6494, "Ninja Spinner"),
    ("M3", 24600, 6427, "Nihil Zero"),
    ("MC", 24567, 6381, "Start Deck 100 Battle Collection"),
    ("M2a", 24499, 6380, "Mega Dream ex"),
    ("M2", 24459, 6291, "Inferno X"),
    ("MBG", 24444, 6259, "Starter Set Mega Gengar ex"),
    ("MBD", 24445, 6260, "Starter Set Mega Diancie ex", "スターターセットMEGA メガディアンシーex"),
    ("M1L", 24399, 6189, "Mega Brave"),
    ("M1S", 24400, 6190, "Mega Symphonia"),
    ("SV11B", 24349, 6130, "Black Bolt"),
    ("SV11W", 24350, 6131, "White Flare"),
    ("SV5M", 23613, 5574, "Cyber Judge"),
    ("S10b", 23641, 4786, "Pokémon GO"),
    ("S8b", 23644, 4390, "VMAX Climax"),
    ("S8a", 23638, 4345, "25th Anniversary Collection"),
    ("S8", 23627, 4360, "Fusion Arts"),
    ("S7D", 23625, 4329, "Skyscraping Perfection"),
    ("S7R", 23626, 4330, "Blue Sky Stream"),
    ("S6a", 23637, 4239, "Eevee Heroes"),
    ("S6H", 23623, 4171, "Silver Lance"),
    ("S6K", 23624, 4172, "Jet-Black Spirit"),
    ("S5a", 23636, 3751, "Peerless Fighters"),
    ("S5I", 23621, 3712, "Single Strike Master"),
    ("S5R", 23622, 3697, "Rapid Strike Master"),
    ("S4a", 23643, 3580, "Shiny Star V"),
    ("S4", 23620, 3479, "Amazing Volt Tackle"),
    ("S3a", 23635, 3384, "Legendary Heartbeat"),
    ("S3", 23619, 3274, "Infinity Zone"),
    ("S2a", 23634, 3219, "Explosive Walker"),
    ("S2", 23618, 3279, "Rebellion Crash"),
    ("S1a", 23633, 3284, "VMAX Rising"),
    ("S1H", 23617, 3294, "Shield"),
    ("S1W", 23616, 3289, "Sword"),
    ("SM12a", 23709, 3776, "Tag All Stars"),
    ("SM12", 23691, 3801, "Alter Genesis"),
    ("SM11b", 23706, 3806, "Dream League"),
    ("SM11a", 23705, 3811, "Remix Bout"),
    ("SM11", 23690, 3816, "Miracle Twin"),
    ("SM10b", 23704, 3821, "Sky Legend"),
    ("SM10a", 23703, 3831, "GG End"),
    ("SM10", 23689, 3836, "Double Blaze"),
    ("SM9b", 23702, 3841, "Full Metal Wall"),
    ("SM9a", 23701, 3846, "Night Unison"),
    ("SM9", 23688, 3851, "Tag Bolt"),
    ("SM8b", 23708, 3856, "Ultra Shiny GX"),
    ("SM8a", 23700, 3861, "Dark Order"),
    ("SM8", 23687, 3866, "Super-Burst Impact"),
    ("SM7b", 23699, 3871, "Fairy Rise"),
    ("SM7a", 23698, 3876, "Thunderclap Spark"),
    ("SM7", 23686, 3881, "Sky-Splitting Charisma"),
    ("SM6b", 23697, 3886, "Champion Road"),
    ("SM6a", 23696, 3891, "Dragon Storm"),
    ("SM6", 23685, 3896, "Forbidden Light"),
    ("SM5p", 23695, 3901, "Ultra Force"),
    ("SM5M", 23684, 3906, "Ultra Moon"),
    ("SM5S", 23683, 3911, "Ultra Sun"),
    ("SM4p", 23707, 3916, "GX Battle Boost"),
    ("SM4A", 23682, 3921, "Ultradimensional Beasts"),
    ("SM4S", 23681, 3926, "Awakened Heroes"),
    ("SM3p", 23694, 3931, "Shining Legends"),
    ("SM3H", 23679, 3941, "To Have Seen the Battle Rainbow"),
    ("SM3N", 23680, 3936, "Darkness that Consumes Light"),
    ("SM2p", 23693, 3946, "Facing a New Trial"),
    ("SM2K", 23677, 3956, "Islands Await You"),
    ("SM2L", 23678, 3951, "Alolan Moonlight"),
    ("SM1p", 23880, 3961, "Sun & Moon"),
    ("SM1M", 23676, 3966, "Collection Moon"),
    ("SM1S", 23675, 3971, "Collection Sun"),
    ("SMP2", 23869, 3826, "Great Detective Pikachu"),
    ("CP6", 23982, 3989, "20th Anniversary"),
    ("CP5", 23981, 4069, "Mythical & Legendary Dream Shine Collection", "幻・伝説ドリームキラコレクション"),
    ("XY11a", 23916, 3999, "Fever-Burst Fighter"),
    ("XY11b", 23917, 3994, "Cruel Traitor"),
    ("CP4", 23972, 4074, "Premium Champion Pack"),
    ("XY10", 23913, 4004, "Awakening Psychic King"),
    ("CP3", 23970, 4094, "PokéKyun Collection"),
    ("XY9", 23927, 4009, "Rage of the Broken Heavens"),
    ("XY8a", 23925, 4014, "Blue Shock"),
    ("XY8b", 23926, 4019, "Red Flash"),
    ("CP2", 23966, 4114, "Legendary Shine Collection"),
    ("XY7", 23924, 4024, "Bandit Ring"),
    ("XY6", 23923, 4029, "Emerald Break"),
    ("CP1", 23964, 4124, "Double Crisis"),
    ("XY5a", 23921, 4039, "Gaia Volcano"),
    ("XY5b", 23922, 4034, "Tidal Storm"),
    ("XY4", 23920, 4044, "Phantom Gate"),
    ("XY3", 23919, 4049, "Rising Fist"),
    ("XY2", 23918, 4054, "Wild Blaze"),
    ("XY1a", 23914, 4064, "Collection X"),
    ("XY1b", 23915, 4059, "Collection Y"),
    ("EBB", 23912, 4180, "EX Battle Boost"),
    ("BW9", 23906, 4182, "Megalo Cannon"),
    ("SC", 23911, 4184, "Shiny Collection"),
    ("BW8a", 23904, 4186, "Spiral Force"),
    ("BW8b", 23905, 4185, "Thunder Knuckle"),
    ("BW7", 23903, 4193, "Plasma Gale"),
    ("BW6a", 23901, 4195, "Freeze Bolt"),
    ("BW6b", 23902, 4194, "Cold Flare"),
    ("BW5a", 23899, 4201, "Dragon Blast"),
    ("BW5b", 23900, 4200, "Dragon Blade"),
    ("DS", 23910, 4203, "Dragon Selection"),
    ("BW4", 23898, 4204, "Dark Rush"),
    ("BW3a", 23896, 4209, "Psycho Drive"),
    ("BW3b", 23897, 4208, "Hail Blizzard"),
    ("BW2", 23895, 4210, "Red Collection"),
    ("BW1a", 23893, 4214, "Black Collection"),
    ("BW1b", 23894, 4213, "White Collection"),
    ("L3", 24024, 4261, "Clash at the Summit"),
    ("LL", 24022, 4262, "Lost Link"),
    ("L2", 24021, 4265, "Revival Legends"),
    ("L1a", 24025, 4273, "HeartGold Collection"),
    ("L1b", 24026, 4272, "SoulSilver Collection"),
    ("Pt4", 24001, 4280, "Advent of Arceus", "アルセウス光臨"),
    ("Pt3", 24000, 4286, "Beat of the Frontier", "フロンティアの鼓動"),
    ("Pt2", 23999, 4289, "Bonds to the End of Time", "時の果ての絆"),
    ("Pt1", 23998, 4297, "Galactic's Conquest", "ギンガの覇道"),
    ("DP5a", 23979, 4305, "Cry from the Mysterious", "秘境の叫び"),
    ("DP5b", 23978, 4304, "Temple of Anger", "怒りの神殿"),
    ("DPs", 24027, 4302, "Intense Fight in the Destroyed Sky", "破空の激闘"),
    ("DP4a", 23977, 4309, "Moonlit Pursuit", "月光の追跡"),
    ("DP4b", 23976, 4308, "Dawn Dash", "夜明けの疾走"),
    ("DP3", 23975, 4313, "Shining Darkness", "ひかる闇"),
    ("DP2", 23974, 4317, "Secret of the Lakes", "湖の秘密"),
    ("DP1", 23973, 4318, "Space-Time Creation", "時空の創造"),
    ("PCG10", 24053, 4314, "World Champions Pack"),
    ("PCG9", 24090, 5693, "Offense and Defense of the Furthest Ends"),
    ("PCG8", 24099, 5700, "Miracle Crystal"),
    ("PCG7", 24084, 5703, "Holon Phantom"),
    ("PCG6", 24085, 5709, "Holon Research Tower"),
    ("PCG5", 24101, 5710, "Mirage Forest"),
    ("PCG4", 24103, 5711, "Golden Sky, Silvery Ocean"),
    ("PCG3", 24135, 5712, "Rocket Gang Strikes Back"),
    ("PCG2", 24114, 5713, "Clash of the Blue Sky"),
    ("PCG1", 24117, 5714, "Flight of Legends"),
    ("ADV5", 24119, 5864, "Undone Seal"),
    ("ADV4", 24124, 5869, "Magma vs Aqua: Two Ambitions"),
    ("ADV3", 24128, 5872, "Rulers of the Heavens"),
    ("ADV2", 24139, 5873, "Miracle of the Desert"),
    ("ADV1", 24129, 5877, "Expansion Pack"),
    ("E5", 23734, 5025, "Mysterious Mountains"),
    ("E4", 23733, 5024, "Split Earth"),
    ("E3", 23732, 5023, "Wind from the Sea"),
    ("E2", 23731, 5022, "The Town on No Map"),
    ("E1", 23730, 5021, "Base Expansion Pack"),
    ("VS1", 24180, 4168, "Pokémon VS"),
    ("web1", 24141, 4355, "Pokémon Web"),
    ("neo4", 23729, 4509, "Darkness, and to Light..."),
    ("neo3", 23720, 4508, "Awakening Legends"),
    ("neo2", 23728, 4507, "Crossing the Ruins..."),
    ("neo1", 23727, 4506, "Gold, Silver, to a New World..."),
    ("PMCG6", 23726, 4467, "Challenge from the Darkness"),
    ("PMCG5", 23725, 4466, "Leaders' Stadium"),
    ("PMCG4", 23724, 4465, "Rocket Gang"),
    ("PMCG3", 23723, 4464, "Mystery of the Fossils"),
    ("PMCG2", 23722, 4463, "Pokémon Jungle"),
    ("PMCG1", 23721, 4169, "Expansion Pack"),
]
# Première partie de l'identifiant → bloc de la page Accueil.
SERIES = {
    "M": "Méga-Évolution",
    "SV": "Écarlate et Violet",
    "S": "Épée et Bouclier",
    "SM": "Soleil et Lune",
    "XY": "XY",
    "BW": "Noir et Blanc",
    "L": "HeartGold SoulSilver",
    "Pt": "Platine",
    "DP": "Diamant et Perle",
    "EX": "EX",
    "W": "Wizards",
}
SERIE_DE = {
    "MF": "M", "MC": "M", "MBG": "M", "MBD": "M", "SMP": "SM", "CP": "XY", "EBB": "BW",
    "SC": "BW", "DS": "BW", "LL": "L", "DPs": "DP", "PCG": "EX", "ADV": "EX", "E": "W",
    "VS": "W", "web": "W", "neo": "W", "PMCG": "W",
}  # fmt: skip
# Énergies de base sans numéro : le code de TCGdex, dans le nom et l'identifiant.
CODES = {
    "Grass": "GRA", "Fire": "FIR", "Water": "WAT", "Lightning": "LIG", "Psychic": "PSY",
    "Fighting": "FIG", "Darkness": "DAR", "Metal": "MET", "Fairy": "FAI", "Rainbow": "RAI",
}  # fmt: skip
# Produits Cardmarket rangés à l'envers de l'ordre des numéros : la carte normale et sa
# version secrète s'échangent (vu avec les prix des deux sites, 10 à 50 fois plus élevés).
PRODUITS_ECHANGES = {
    "S2": [(37, 107), (71, 109), (76, 110)],
    "S1a": [(9, 79)],
    "S1H": [(46, 70), (59, 72)],
    "S1W": [(15, 69), (35, 70)],
}
# Produits qu'aucune règle ne départage, choisis à la main.
PRODUITS = {("BW1a", 13): 570003, ("BW1a", 55): 570045, ("web1", 2): 571451}
# Extensions Cardmarket qui contiennent aussi des decks, rangés après les vraies cartes.
PREMIERS_PRODUITS = {"E1": 128}
# Numéros absents ou mal saisis chez TCGplayer : {produit: numéro}.
NUMEROS = {
    573687: "90",  # SM10, Dust Island
    576779: "7", 576841: "16", 576840: "20", 576839: "54", 576843: "95", 576844: "96",  # PMCG5
    575301: "56",  # PMCG6
    576629: "27",  # PMCG2
    575628: "66",  # PMCG1
}  # fmt: skip
# Image annoncée par TCGplayer mais refusée par son serveur (vu par build-card-hashes.cjs).
SANS_IMAGE = {631765}
# Produits qui ne sont pas des cartes de l'extension où ils sont rangés, ou en double.
EXCLUS = {610735}
# Cartes de japonais.json à compléter : groupe TCGplayer, extension Cardmarket.
A_COMPLETER = {
    "SV8": (23777, None),
    "SV10": (24310, None),
    "S12a": (23645, None),
    "SVK": (23794, 5835),
    "SVLS": (23793, 5842),
    "SVLN": (23798, 5841),
}

CACHE = None


def fetch(url):
    """Les réponses sont gardées avec --cache : on relance sans tout redemander."""
    if not CACHE:
        return japonais.fetch(url)
    path = CACHE / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    if not path.exists():
        path.write_text(json.dumps(japonais.fetch(url)))
    return json.loads(path.read_text())


def optional(url):
    try:
        return fetch(url)
    except SystemExit:
        return None


# --- Lire et comparer les noms ---------------------------------------------------


def plain(text):
    text = unicodedata.normalize("NFKD", text.casefold().replace("δ", ""))
    return re.sub(r"[^a-z0-9]", "", text.encode("ascii", "ignore").decode())


def name_key(name):
    """Nom anglais sans ce qui change d'un site à l'autre (niveau, numéro, attaques)."""
    s = name.replace("&female;", "F").replace("&male;", "M").replace("PokStop", "PokeStop")
    s = re.sub(r" - ([A-Z]{3}|[RGB]/RGB)$", "", s)
    s = s.replace("Poké", "Poke").replace("Pok?", "Poke")
    s = re.sub(r"\s*◇| Prism Star| \(Prism Star\)", " prismstar", s)
    s = re.sub(r"^(Boss's Orders|Professor's Research)\b.*", r"\1", s)
    s = re.sub(r"\bM(?=[A-Z][a-z]+ EX\b)", "Mega ", s)
    s = re.sub(r"^Basic (?=\w+ Energy)", "", s)
    s = re.sub(r"Unit Energy [\[(]?([A-Z]{3})[\])]?", r"Unit Energy \1", s)
    s = re.sub(r"^Unown[ -]*[\[(](.)[\])]", r"Unown \1", s)
    if re.search(r" 0\d", s):
        s = s.replace("Technical Machine", "TM")
    s = re.sub(r"(TM|Technical Machine|Miracle Sphere|Mystery Plate) \[(\w+)\]", r"\1 \2", s)
    s = re.sub(r"\(.*?\)", "", s)
    s = re.sub(r"\s*-\s+[\w-]*\d+(/.*)?$", "", s.strip())
    s = re.split(r"\[(?![A-Z0-9]{1,2}\])", s)[0]
    s = s.replace("♀", " f").replace("♂", " m").replace("★", " star")
    s = re.sub(r"\bLv\.?\s*\d+", "", s)
    s = re.sub(r"\bdelta species\b", "", s, flags=re.I)
    s = re.sub(r"\bgold star\b", "star", s, flags=re.I)
    s = re.sub(r"\bM (.+?)[- ]EX\b", r"Mega \1 EX", s)
    s = re.sub(r"\bLV\.?\s*X", "lvx", s, flags=re.I)
    return plain(s)


def info(product):
    return {e["name"]: e["value"] for e in product["extendedData"]}


def tcgplayer_attacks(product):
    pattern = r"\s*(?:(?:\[[^\]]*\])+\s*)?(.*?)\s*(?:\(\d+[^)]*\)|<|$)"
    names = [plain(re.match(pattern, v)[1]) for k, v in info(product).items() if k.startswith("Attack ")]
    return frozenset(n for n in names if n)


def cardmarket_attacks(product):
    found = re.search(r"\[([^\[\]]*(?:\[[^\]]*\][^\[\]]*)*)\]\s*$", product["name"])
    names = [plain(re.sub(r"\[.*?\]", "", x)) for x in found[1].split("|")] if found else []
    return frozenset(n for n in names if n and n != "prism")


def cards_of(products):
    """Cartes d'un groupe TCGplayer : {numéro: produit} et produits sans numéro.

    Un même numéro a plusieurs produits (motifs Poké Ball, miroir…) : on garde la carte
    normale, sans parenthèses.
    """
    numbered, others = {}, []
    for product in products:
        data = info(product)
        number = NUMEROS.get(product["productId"]) or data.get("Number", "")
        number = re.match(r"(\d+)(?:/|$)", number.strip())
        if number:
            n = int(number[1])
            if n not in numbered or ("(" in numbered[n]["name"] and "(" not in product["name"]):
                numbered[n] = product
        elif {"Rarity", "HP"} & set(data) and product["productId"] not in EXCLUS:
            others.append(product)
    return numbered, others


def link(cards, products):
    """Relie des cartes TCGplayer [(clé, produit)] à des produits Cardmarket triés.

    Quand un nom revient (carte normale, dorée, arc-en-ciel…), il faut autant de cartes
    des deux côtés : elles vont alors dans l'ordre des numéros. Contrôlé sur les 5 900
    cartes dont TCGdex donne aussi le produit : 99,8 % identiques.
    """
    out = {}
    left = [(key, name_key(p["name"]), tcgplayer_attacks(p)) for key, p in cards]
    right = [(p["idProduct"], name_key(p["name"]), cardmarket_attacks(p)) for p in products]
    complete = len(left) == len(right)

    def keep(pairs):
        nonlocal left, right
        out.update((x[0], y[0]) for x, y in pairs)
        done = {y[0] for _, y in pairs}
        left = [x for x in left if x[0] not in out]
        right = [y for y in right if y[0] not in done]

    def same(key):
        a, b = collections.defaultdict(list), collections.defaultdict(list)
        for x in left:
            a[key(x)].append(x)
        for y in right:
            b[key(y)].append(y)
        keep([p for k in a if len(a[k]) == len(b[k]) for p in zip(a[k], b[k])])

    def close(x, y):
        return x[1] == y[1] and (not x[2] or not y[2] or bool(x[2] & y[2]))

    same(lambda x: x[1:])
    changed = True
    while changed:
        changed = False
        for x in list(left):
            found = [y for y in right if close(x, y)]
            if len(found) == 1 and sum(close(z, found[0]) for z in left) == 1:
                keep([(x, found[0])])
                changed = True
    same(lambda x: x[1])
    same(lambda x: x[1].replace("prismstar", ""))
    # Extension complète des deux côtés : il ne reste que des noms traduits autrement.
    if complete and all(bool(x[2]) == bool(y[2]) for x, y in zip(left, right)):
        keep(list(zip(left, right)))
    return out, left, right


def dictionary_key(product):
    """« Dracaufeu EX » (XY) et « Dracaufeu-ex » (Écarlate et Violet) sont deux noms."""
    return name_key(product["name"]) + (" EX" if re.search(r"[ -]EX\b", product["name"]) else "")


# --- Noms français et japonais ---------------------------------------------------

ENERGIES = {
    word.lower() + "energy": (f"Énergie {TYPES[word]} de base", jp)
    for word, jp in zip(
        ["Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal"],
        japonais.ENERGIES,
    )
} | {"fairyenergy": ("Énergie Fée de base", "基本フェアリーエネルギー")}
DRESSEURS = {
    "Falkner": "Albert", "Bugsy": "Hector", "Whitney": "Blanche", "Morty": "Mortimer",
    "Jasmine": "Jasmine", "Chuck": "Chuck", "Pryce": "Frédo", "Clair": "Sandra",
    "Lt. Surge": "Major Bob", "Sabrina": "Morgane", "Misty": "Ondine", "Erika": "Erika",
    "Janine": "Jeannine", "Brock": "Pierre", "Blaine": "Auguste", "Will": "Clément",
    "Koga": "Koga", "Bruno": "Aldo", "Karen": "Marion", "Lance": "Peter",
    "Giovanni": "Giovanni", "Rocket": "la Team Rocket", "Imakuni?": "Imakuni?",
}  # fmt: skip
# Cartes jamais sorties en français : leur nom traduit simplement.
NOMS = {
    "Korrina's Motivation": "Motivation de Cornélia", "Hero's Bath": "Bains du Héros",
    "Lt. Yoshida": "Lieutenant Yoshida", "Cedric Juniper": "Cédric Keteleeria",
    "Pokémon Enterprise": "Entreprise Pokémon", "Elesa": "Inezia",
    "Expert Belt": "Ceinture Pro", "Bench Shield": "Bouclier du Banc",
    "Department Store Girl": "Vendeuse du Centre Commercial",
    "Pow! Hand Extension": "Pan ! Extension de Main",
    "Swoop! Teleporter": "Zou ! Téléporteur",
    "Surprise! Time Machine": "Surprise ! Machine à Voyager dans le Temps",
    "Venture Bomb": "Bombe Hasardeuse", "Pokémon Retriever": "Récupérateur de Pokémon",
    "Rocket's Mission": "Mission de la Team Rocket",
    "Rocket's Tricky Gym": "Arène Piégée de la Team Rocket", "R Energy": "Énergie R",
    "Fast Ball": "Speed Ball", "Relic Hunter": "Chasseur de Reliques",
    "Miracle Sphere alpha": "Sphère Miracle alpha", "Miracle Sphere beta": "Sphère Miracle bêta",
    "Miracle Sphere gamma": "Sphère Miracle gamma", "Ancient Ruins": "Ruines Anciennes",
    "Mystery Zone": "Zone Mystère", "Bounce Energy": "Énergie Rebond",
    "Retro Energy": "Énergie Rétro", "Buried Fossil": "Fossile Enfoui",
    "Desert Shaman": "Chamane du Désert", "Oracle": "Oracle", "Star Piece": "Morceau Étoile",
    "Mystery Plate alpha": "Plaque Mystère alpha", "Mystery Plate beta": "Plaque Mystère bêta",
    "Mystery Plate gamma": "Plaque Mystère gamma", "Mystery Plate delta": "Plaque Mystère delta",
    "Underground Lake": "Lac Souterrain", "Mirage Stadium": "Stade Mirage",
    "Pokémon Reverse": "Inversion de Pokémon", "Energy Flow": "Flux d'Énergie",
    "Pokémon Retransfer": "Retransfert de Pokémon", "_____'s Chansey": "Leveinard de _____",
    "Blaine's Gamble": "Pari d'Auguste", "Trash Exchange": "Échange de Déchets",
    "Sabrina's Gaze": "Regard de Morgane", "Transparent Walls": "Murs Transparents",
    "Blaine's Last Resort": "Dernier Recours d'Auguste", "Blaine's Quiz #3": "Quiz d'Auguste n° 3",
    "Koga's Ninja Trick": "Tour de Ninja de Koga", "Tickling Machine": "Machine à Chatouilles",
    "Cinnabar City Gym": "Arène de Cramois'Île", "Fuchsia City Gym": "Arène de Parmanie",
    "Sabrina's ESP": "Perception Extrasensorielle de Morgane",
    "Sabrina's Psychic Control": "Contrôle Psychique de Morgane",
    "Minion of Team Rocket": "Sbire de la Team Rocket", "Saffron City Gym": "Arène de Safrania",
    "Rocket's Secret Experiment": "Expérience Secrète de la Team Rocket",
    "Rocket's Minefield Gym": "Arène Minée de la Team Rocket", "Blaine": "Auguste",
    "Koga": "Koga", "Giovanni": "Giovanni", "Sabrina": "Morgane", "Brock": "Pierre",
    "Lt. Surge": "Major Bob", "Giovanni's Last Resort": "Dernier Recours de Giovanni",
    "Viridian City Gym": "Arène de Jadielle", "Misty's Duel": "Duel d'Ondine",
    "Misty's Tears": "Larmes d'Ondine", "Narrow Gym": "Arène Étroite", "Recall": "Rappel",
    "Erika's Maids": "Servantes d'Erika", "Erika's Perfume": "Parfum d'Erika",
    "Charity": "Charité", "Misty's Wrath": "Colère d'Ondine",
    "Vermilion City Gym": "Arène de Carmin sur Mer",
    "Brock's Training Method": "Méthode d'Entraînement de Pierre",
    "Celadon City Gym": "Arène de Céladopole", "Pewter City Gym": "Arène d'Argenta",
    "Cerulean City Gym": "Arène d'Azuria", "Lt. Surge's Treaty": "Traité de Major Bob",
    "Good Manners": "Bonnes Manières", "Erika's Kindness": "Gentillesse d'Erika",
    "Misty's Wish": "Vœu d'Ondine", "Chaos Gym": "Arène du Chaos",
    "Secret Mission": "Mission Secrète", "Brock's Protection": "Protection de Pierre",
    "Resistance Gym": "Arène de la Résistance",
    "Lt. Surge's Secret Plan": "Plan Secret de Major Bob",
    "No Removal Gym": "Arène Anti-Suppression",
    "The Rocket's Training Gym": "Arène d'Entraînement de la Team Rocket",
    "The Rocket's Trap": "Piège de la Team Rocket", "PokeStop": "PokéStop",
}  # fmt: skip


def of(owner):
    return ("d'" if owner[0] in "AEIOUÉ" else "de ") + owner


class Names:
    """Noms français et japonais d'après le nom anglais de Cardmarket.

    Le français vient des cartes françaises du catalogue, le japonais des fiches TCGdex
    (le plus courant l'emporte) ; sinon le nom est composé à partir du Pokémon seul.
    """

    def __init__(self):
        self.fr = collections.defaultdict(collections.Counter)
        self.jp = collections.defaultdict(collections.Counter)
        self.own = {name_key(k): v for k, v in NOMS.items()}

    @staticmethod
    def best(counter):
        return counter.most_common(1)[0][0] if counter else None

    def french(self, product):
        key = dictionary_key(product)
        if key in ENERGIES and "Special" not in info(product).get("CardType", ""):
            return ENERGIES[key][0]
        name = self.best(self.fr[key]) or self.own.get(key)
        return name or self.compose(product["name"])

    def base(self, english):
        """Nom français d'un Pokémon seul."""
        return self.best(self.fr[name_key(english)])

    def compose(self, english):
        s = re.sub(r"\s*\[(?![A-Z0-9]{1,2}\]).*", "", english).strip()
        s = re.sub(r"\s+Lv\.\d+", "", s)
        s = re.sub(r"\[([A-Z0-9]+)\]", r"\1", s)
        tm = re.fullmatch(r"(.+)'s TM (\d+)", s)
        if tm:
            return f"Capsule Technique {tm[2]} {of(DRESSEURS[tm[1]])}"
        for pattern, french in (
            (r"Dark (.+)", "{} obscur"),
            (r"(.+) Gold Star", "{} ☆"),
            (r"(.+) LV\.X", "{} NIV.X"),
            (r"(.+) EX", "{}-EX"),
            (r"(.+) G", "{} G"),
            (r"(.+) ex", "{} ex"),
        ):
            found = re.fullmatch(pattern, s)
            name = found and (self.base(found[1]) or self.compose(found[1]))
            if name:
                return french.format(name)
        owned = re.fullmatch(r"(.+?)'s (.+)", s)
        if owned and owned[1] in DRESSEURS:
            name = self.base(owned[2])
            return name and f"{name} {of(DRESSEURS[owned[1]])}"
        return self.base(s)

    def japanese(self, product, row_name=None):
        key = dictionary_key(product)
        found = self.jp[key]
        name = self.best(found)
        # Le numéro de TCGdex est parfois faux : un nom vu une seule fois, contre un autre
        # bien plus courant, n'est pas gardé.
        if row_name and (not name or found[row_name] * 3 > found[name]):
            return row_name
        if key in ENERGIES and "Special" not in info(product).get("CardType", ""):
            return ENERGIES[key][1]
        return name or self.compose_japanese(product["name"])

    def compose_japanese(self, english):
        s = re.sub(r"\s*\[(?![A-Z0-9]{1,2}\]).*", "", english).strip()
        for pattern, japanese in (
            (r"(?:Mega |M ?)(?=[A-Z])(.+?)[- ]EX", "M{}EX"),
            (r"Primal (.+?)[- ]EX", "ゲンシ{}EX"),
            (r"(.+?)[- ]EX", "{}EX"),
            (r"(.+) (VMAX|VSTAR|V|GX|BREAK|ex)", "{}{}"),
            (r"(.+) Lv\.X|(.+) LV\.X", "{}LV.X"),
            (r"Radiant (.+)", "かがやく{}"),
            (r"Alolan (.+)", "アローラ{}"),
            (r"Galarian (.+)", "ガラル{}"),
            (r"(.+) Spirit Link", "{}ソウルリンク"),
        ):
            found = re.fullmatch(pattern, s)
            if found:
                parts = [x for x in found.groups() if x]
                name = self.best(self.jp[name_key(parts[0])]) or self.compose_japanese(parts[0])
                return name and japanese.format(name, *parts[1:])
        return None


# --- Raretés ---------------------------------------------------------------------

# Raretés de TCGplayer → raretés du site (dist/js/catalog/filters.js).
RARETES = {
    "Common": "Commune",
    "Uncommon": "Peu Commune",
    "Rare": "Rare",
    "Holo Rare": "Holo Rare",
    "Common Holo": "Holo Rare",
    "Super Rare": "Ultra Rare",
    "Hyper Rare": "Magnifique rare",
    "Ultra Rare": "Magnifique rare",
    "Double Rare": "Ultra Rare",
    "Super Rare Holo": "Magnifique rare",
    "Ultra-Rare Common": "Magnifique rare",
    "Ultra-Rare Uncommon": "Magnifique rare",
    "Rare Holo LV.X": "Rare Holo LV.X",
    "Rare Holo LEGEND": "LÉGENDE",
    "Shiny Rare": "Shiny rare",
    "Shiny Secret Rare": "Chromatique ultra rare",
    "Shining": "Ultra Rare",
    "Prism Rare": "Holo Rare",
    "Trainer Rare": "Holo Rare",
    "Amazing Rare": "Magnifique",
    "Kagayaku": "Radieux Rare",
    "Character Rare": "Character Rare",
    "Character Super Rare": "Character Super Rare",
    "ACE Rare": "HIGH-TECH rare",
    "Art Rare": "Illustration rare",
    "Special Art Rare": "Illustration spéciale rare",
    "Black White Rare": "Rare Noir Blanc",
    "Mega Attack Rare": "Mega Attack Rare",
    "Mega Ultra Rare": "Méga Hyper Rare",
    "Pikachu Rare": "Pikachu Rare",
    "Futuristic Rare": "Futuristic Rare",
    "RGB Rare": "RGB Rare",
    "Classic Collection": "Collection Classique",
    "Promo": "Ultra Rare",
}
# Ce qui change d'une époque à l'autre.
RARETES_SERIE = {
    "M": {"Double Rare": "Double rare", "Ultra Rare": "Hyper rare"},
    "SV": {"Double Rare": "Double rare", "Ultra Rare": "Hyper rare"},
    "S": {"Double Rare": "Holo Rare V"},
    "L": {"Super Rare Holo": "Rare Prime"},
    "EX": {"Shiny Rare": "Ultra Rare", "Ultra Rare": "Ultra Rare"},
    "W": {"Super Rare": "Rare", "Ultra-Rare Uncommon": "Rare"},
    "Pt": {"Super Rare": "Magnifique rare"},
}
HOLO_DES_RARE = {"M", "SV", "S", "SM", "XY", "BW"}  # « R » y est toujours brillante


def rarity_of(raw, serie, name, details):
    if raw in (None, "None") and details and details.get("rarity") == "Classic Collection":
        raw = "Classic Collection"
    kind = next((k for k in ("VMAX", "VSTAR") if re.search(rf"\b{k}\b", name)), None)
    if raw == "Triple Rare":
        return f"Holo Rare {kind or 'V'}" if serie == "S" else "Double rare"
    if serie == "S" and raw == "Shiny Secret Rare":
        return "Shiny rare VMAX" if kind == "VMAX" else "Shiny rare V"
    if raw == "Holo Rare" and re.search(r"\bLV\.X\b", name, re.I):
        return "Rare Holo LV.X"
    return RARETES_SERIE.get(serie, {}).get(raw) or RARETES.get(raw)


# --- Import ----------------------------------------------------------------------


def serie_of(set_id):
    prefix = re.match(r"[A-Za-z]+", set_id)[0]
    return SERIE_DE.get(prefix) or max((s for s in SERIES if prefix.startswith(s)), key=len)


def read_sources():
    ids = [s[0] for s in SETS]
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        groups = [s[1] for s in SETS] + [group for group, _ in A_COMPLETER.values()]
        answers = pool.map(lambda g: fetch(f"{TCGPLAYER}{g}/products")["results"], groups)
        tcgplayer = dict(zip(groups, answers))
        published = {g["groupId"]: g["publishedOn"][:10] for g in fetch(TCGPLAYER + "groups")["results"]}
        tcgdex_sets = dict(zip(ids, pool.map(lambda i: optional(TCGDEX + "sets/" + i), ids)))
        wanted = [c["id"] for s in tcgdex_sets.values() if s for c in s["cards"]]
        address = lambda i: TCGDEX + "cards/" + urllib.parse.quote(i)
        cards = list(pool.map(lambda i: optional(address(i)), wanted))
    details = collections.defaultdict(list)
    for card in cards:
        if card:
            details[card["set"]["id"]].append(card)
    # Extension sans aucun illustrateur : noms traduits par une machine, inutilisables.
    trusted = {
        set_id: found
        for set_id, found in details.items()
        if sum(bool(c.get("illustrator")) for c in found) > len(found) / 2
    }
    return tcgplayer, published, tcgdex_sets, trusted, fetch(PRODUCTS_URL)["products"]


def third_party(card, site):
    for version in card.get("variants_detailed") or []:
        product = (version.get("thirdParty") or {}).get(site)
        if product:
            return product
    return None


def fix_links(set_id, rows, spare):
    """Corrige les produits avec TCGdex, puis avec les listes faites à la main."""
    by_key = {row["key"]: row for row in rows}
    free = {y[0] for y in spare}
    known = {row["key"]: third_party(row["jp"], "cardmarket") for row in rows if row["jp"]}
    names = {}
    for row in rows:
        names.setdefault((name_key(row["tp"]["name"]), tcgplayer_attacks(row["tp"])), []).append(row)
    for twins in names.values():
        # Même nom, mêmes attaques : l'ordre de TCGdex est le bon.
        given = [known.get(row["key"]) for row in twins]
        if len(twins) > 1 and None not in given and set(given) == {row["cm"] for row in twins}:
            for row, product in zip(twins, given):
                row["cm"] = product
    for row in rows:
        if not row["cm"] and known.get(row["key"]) in free:
            row["cm"] = known[row["key"]]
        row["cm"] = PRODUITS.get((set_id, row["key"]), row["cm"])
    for a, b in PRODUITS_ECHANGES.get(set_id, []):
        by_key[a]["cm"], by_key[b]["cm"] = by_key[b]["cm"], by_key[a]["cm"]


def build_rows(set_id, products, details, right):
    """Cartes d'une extension : [{localId, tcg, jp, cm}], dans l'ordre.

    Le numéro fait le lien entre TCGplayer et TCGdex ; pour les premières extensions,
    sans numéro, c'est le produit TCGplayer noté par TCGdex, ou l'ordre de Cardmarket.
    """
    numbered, others = cards_of(products)
    if set_id == "M1L":
        numbered.pop(151, None)  # carte d'une autre extension, mal rangée
    if set_id == "VS1":
        others += [numbered.pop(n) for n in list(numbered) if n > 142]
    # Extension sans numéros : l'unique numéro présent est une erreur de saisie.
    if len(numbered) < len(others) / 2:
        others += numbered.values()
        numbered = {}
    by_number = {int(c["localId"]): c for c in details if c["localId"].isdigit()}
    cards = [(n, p) for n, p in sorted(numbered.items())]
    if numbered:
        for product in others:
            words = name_key(product["name"])
            code = next((c for word, c in CODES.items() if words.startswith(word.lower() + "energy")), None)
            rgb = re.search(r"- ([RGB])/RGB", product["name"])
            cards.append((code or (rgb and rgb[1]) or f"?{product['productId']}", product))
        jp = by_number | {c["localId"]: c for c in details if not c["localId"].isdigit()}
    else:
        known = {third_party(c, "tcgplayer"): int(c["localId"]) for c in details}
        known |= {product: int(number) for product, number in NUMEROS.items()}
        cards = [(known.get(p["productId"], p["productId"]), p) for p in others]
        jp = by_number
    right = right[: PREMIERS_PRODUITS.get(set_id)]
    links, left, spare = link(cards, right)
    if not numbered and not details:
        rank = {p["idProduct"]: i for i, p in enumerate(right)}
        cards.sort(key=lambda c: rank.get(links.get(c[0]), len(rank)))
        links = {i: links.get(key) for i, (key, _) in enumerate(cards, 1)}
        cards = [(i, product) for i, (_, product) in enumerate(cards, 1)]
    cards.sort(key=lambda c: (isinstance(c[0], str), c[0]))
    rows = []
    for key, product in cards:
        rows.append({"key": key, "tp": product, "jp": jp.get(key), "cm": links.get(key)})
    # Carte connue de TCGdex mais pas de TCGplayer : elle existe, sans image.
    done = {row["key"] for row in rows}
    lost = [k for k in jp if k not in done]
    fix_links(set_id, rows, spare)
    for key in lost:
        product = third_party(jp[key], "cardmarket")
        if set_id != "VS1":  # sans illustrateur ni bon numéro
            rows.append({"key": key, "tp": None, "jp": jp[key], "cm": product})
    rows.sort(key=lambda r: (isinstance(r["key"], str), r["key"]))
    return rows


# --- Version française -----------------------------------------------------------


class Pictures:
    """Empreintes du scanner : reconnaître la même illustration d'une langue à l'autre."""

    # Bits différents, sur 512. Même illustrateur : 86 au milieu. Illustrateur différent :
    # au-dessus de 128 dans 99 % des cas (mesuré sur 14 700 paires).
    LIMIT = 120

    def __init__(self):
        data = json.loads((ROOT / "dist/data/card-hashes.json").read_text())
        raw = base64.b64decode(data["hashes"])
        self.hashes = {
            card_id: int.from_bytes(raw[i * 64 : i * 64 + 64], "big")
            for i, card_id in enumerate(data["ids"])
        }

    def distance(self, a, b):
        if a not in self.hashes or b not in self.hashes:
            return None
        return (self.hashes[a] ^ self.hashes[b]).bit_count()


def main():
    global CACHE
    if "--cache" in sys.argv:
        CACHE = pathlib.Path(sys.argv[sys.argv.index("--cache") + 1])
        CACHE.mkdir(parents=True, exist_ok=True)
    catalog = json.loads(CATALOG.read_text())
    french = [c for c in catalog["cards"] if c.get("lang") != "ja"]
    first = json.loads(japonais.SOURCE.read_text())
    signatures = {
        card_id: entry["name"]
        for entry in json.loads((ROOT / "dist/data/illustrators.json").read_text())["illustrators"]
        for card_id in entry["cards"]
    }
    artists = {card_id: simple(name) for card_id, name in signatures.items()}
    released = {s["id"]: s.get("releaseDate") for s in catalog["sets"]}
    pictures = Pictures()
    tcgplayer, dates, tcgdex_sets, details, products = read_sources()
    by_id = {p["idProduct"]: p | {"extendedData": []} for p in products}
    expansions = collections.defaultdict(list)
    for product in sorted(by_id.values(), key=lambda p: p["idProduct"]):
        expansions[product["idExpansion"]].append(product)

    names, twins = Names(), collections.defaultdict(list)
    for card in french:
        if card.get("cm") in by_id:
            names.fr[dictionary_key(by_id[card["cm"]])][card["name"]] += 1
            twins[by_id[card["cm"]]["idMetacard"]].append(card)
    for card in first["cards"]:
        if card.get("cm") in by_id:
            names.jp[dictionary_key(by_id[card["cm"]])][card["jp"]] += 1
    rows = {}
    for set_id, group, expansion, *_ in SETS:
        found = build_rows(set_id, tcgplayer[group], details.get(set_id, []), expansions[expansion])
        rows[set_id] = found
        for row in found:
            row["product"] = by_id.get(row["cm"]) or row["tp"]
            if row["jp"]:
                row["jp"]["name"] = re.sub(r"^(アローラ|ガラル) ", r"\1", row["jp"]["name"])
                names.jp[dictionary_key(row["product"])][row["jp"]["name"]] += 1

    out_sets, out_cards, unnamed = [], [], []
    for set_id, group, _, title, *own_jp in SETS:
        data, serie = tcgdex_sets.get(set_id) or {}, serie_of(set_id)
        date = data.get("releaseDate") or dates[group]
        found = rows[set_id]
        numbers = [int(m[1]) for r in found if r["tp"] for m in [re.search(r"/0*(\d+)", info(r["tp"]).get("Number", ""))] if m]
        official = collections.Counter(numbers).most_common(1)[0][0] if numbers else len(found)
        for row in found:
            tp, product, card = row["tp"], row["product"], row["jp"]
            local_id = f"{row['key']:03}" if isinstance(row["key"], int) else row["key"]
            card_id = f"ja-{set_id}-{local_id}"
            name = names.french(product)
            jp = names.japanese(product, card and card["name"])
            if not name:
                unnamed.append((card_id, product["name"]))
                name = re.sub(r"\s*\[.*", "", product["name"])
            # Fiche TCGdex d'une autre carte (numéro décalé) : son illustrateur aussi.
            artist = card.get("illustrator") if card and jp == card["name"] else None
            twin = french_version(card_id, name, artist, artists, twins, product, pictures,
                                  released, date, isinstance(row["key"], int) and row["key"] > official)
            if not artist and twin:  # même illustration, donc même illustrateur
                artist = signatures.get(twin["id"])
            data_tp = info(tp) if tp else {}
            rarity = rarity_of(data_tp.get("Rarity"), serie, product["name"], card)
            kinds = data_tp.get("CardType", "")
            types = [TYPES[t] for t in dict.fromkeys(kinds.split(";")) if t in TYPES]
            if not types:
                types = ["Énergie" if "Energy" in kinds or "energy" in name_key(product["name"]) and "HP" not in data_tp and "Trainer" not in kinds else "Dresseur"]
            shiny = rarity not in (None, "Commune", "Peu Commune", "Rare") or (
                rarity == "Rare" and serie in HOLO_DES_RARE
            )
            shiny = shiny or bool(tp and "Mirror Holo" in tp["name"])
            local = {
                "illustrator": artist,
                "rarity": rarity,
                "types": types,
                # « reverse: false » : pas de cote Reverse affichée.
                "variants": {"reverse": False, "holo" if shiny else "normal": True},
            }
            pictured = tp and tp.get("imageCount") and tp["productId"] not in SANS_IMAGE
            entry = {
                "id": card_id,
                "lang": "ja",
                "name": name,
                "jp": jp,
                "localId": local_id,
                "official": official,
                "setId": "ja-" + set_id,
                "setName": title,
                "tcg": tp["productId"] if pictured else None,
                "imageUnavailable": None if pictured else True,
                "cm": row["cm"],
                "fr": twin and twin["id"],
                "localDetails": {k: v for k, v in local.items() if v},
            }
            out_cards.append({k: v for k, v in entry.items() if v is not None})
        out_sets.append(
            {
                "id": "ja-" + set_id,
                "lang": "ja",
                "name": title,
                "jp": (own_jp or [data.get("name")])[0],
                "abbr": re.sub(r"^(SM\d)p$", r"\1+", set_id),  # « SM1+ » sur la carte
                "releaseDate": date,
                "serie": {"id": "ja-" + serie, "name": SERIES[serie]},
                "cardCount": {"official": official, "total": len(found)},
                "available": len(found),
            }
        )
    result = {"sets": out_sets, "cards": out_cards, "complements": complements(first, tcgplayer, expansions)}
    japonais.ecrire(japonais.SOURCE_TCGPLAYER, result)
    japonais.ajouter(catalog)
    CATALOG.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")))
    count = lambda key: sum(1 for c in out_cards if c.get(key))
    print(
        f"{len(out_sets)} extensions, {len(out_cards)} cartes : {count('tcg')} images, "
        f"{count('cm')} cotes, {count('jp')} noms japonais, {count('fr')} versions françaises, "
        f"{sum(1 for c in out_cards if c['localDetails'].get('rarity'))} raretés ; "
        f"{len(result['complements'])} cartes de japonais.json complétées."
    )
    if unnamed:
        print("Sans nom français :", unnamed)


def french_version(card_id, name, artist, artists, twins, product, pictures, released, date, secret):
    """La carte française de même illustration, ou rien."""

    def closeness(twin):
        number = int(twin["localId"]) if twin["localId"].isdigit() else 0
        promo = "Promo" in twin["setName"] or "McDonald" in twin["setName"]
        gap = abs(days(released[twin["setId"]]) - days(date))
        return ((twin["official"] > 0 and number > twin["official"]) != secret, promo, gap)

    def same_art(twin):
        if artist and artists.get(twin["id"]):
            return artists[twin["id"]] == simple(artist)
        distance = pictures.distance(card_id, twin["id"])
        return distance is not None and distance <= pictures.LIMIT

    pool = twins.get(product.get("idMetacard"), []) if product.get("idMetacard") else []
    pool = [t for t in pool if simple(t["name"]) == simple(name) and same_art(t)]
    twin = min(pool, key=closeness) if pool else None
    return None if twin is None or closeness(twin)[0] else twin


def complements(first, tcgplayer, expansions):
    """Image ou cote des cartes de japonais.json qui n'en ont pas."""
    out = []
    for set_id, (group, expansion) in A_COMPLETER.items():
        numbered, _ = cards_of(tcgplayer[group])
        links = link(sorted(numbered.items()), expansions[expansion])[0] if expansion else {}
        for card in first["cards"]:
            if card["setId"] != "ja-" + set_id:
                continue
            number, extra = int(card["localId"]), {}
            product = numbered.get(number)
            if card.get("imageUnavailable") and product and product.get("imageCount"):
                extra["tcg"] = product["productId"]
            if not card.get("cm") and number in links:
                extra["cm"] = links[number]
            if extra:
                out.append({"id": card["id"]} | extra)
    return out


if __name__ == "__main__":
    main()
