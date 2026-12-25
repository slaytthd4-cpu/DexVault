"""Relie chaque produit scellé à sa photo TCGplayer (champ « tcg » de dist/data/scelle.json).

TCGplayer a donné son accord écrit et sans condition pour ses images de produits
scellés, anglais et japonais (25/12/2026) ; elles sont affichées depuis son serveur.

Sources :
- la liste officielle des produits scellés Cardmarket (nom anglais du produit) ;
- tcgcsv.com, copie publique du catalogue TCGplayer (numéro du produit et de la photo).

Un produit n'est relié que si tout concorde : la série, le type exact (un tripack
n'est pas un duopack) et les Pokémon nommés sur la boîte. En cas de doute, pas de
photo : le site garde alors la boîte dessinée. Les cas vérifiés à l'œil, que les noms
seuls ne départagent pas, sont dans MAIN.

Usage : python3 catalogue/photos-scelle.py [--cache dossier] [--details]
À relancer après catalogue/import-scelle.py, avec le même cache.
"""

import argparse
import ast
import collections
import concurrent.futures
import importlib.util
import json
import pathlib
import re
import time
import unicodedata
import urllib.error
import urllib.request

ICI = pathlib.Path(__file__).resolve().parent
SORTIE = ICI.parent / "dist/data/scelle.json"
TCGPLAYER = "https://tcgcsv.com/tcgplayer/"
ANGLAIS, JAPONAIS = 3, 85

_spec = importlib.util.spec_from_file_location("import_scelle", ICI / "import-scelle.py")
scelle = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(scelle)

# Séries dont le nom diffère entre Cardmarket et TCGplayer (numéro de groupe).
GROUPES = {
    "2021swsh": 2782,
    "2022swsh": 3150,
    "2023sv": 23306,
    "2024sv": 24163,
    "base1": 604,
    "ecard1": 1375,
    "hgss1": 1402,
    "sm1": 1863,
    "tk-bw-e": 1538,
    "tk-dp-m": 1541,
    "tk-ex-latio": 1543,
    "tk-hs-r": 1540,
    "tk-xy-sy": 1532,
}
# Vérifiés à l'œil : produit Cardmarket → produit TCGplayer (None : aucune photo sûre).
MAIN = {
    895577: 704190,  # 30th : Espeon ex UPC
    895578: 704191,  # 30th : Umbreon ex UPC
    895572: 704177,  # 30th : Mini Tin Pikachu et Vivillon
    895570: 704184,  # 30th : Mini Tin Pikachu et Toxtricity
    579844: 242812,  # Celebrations : display de Mini Tins
    570905: 244726,  # Celebrations : Pikachu V-UNION
    371930: 502477,  # Detective Pikachu : Charizard GX Tin
    371929: 502478,  # Detective Pikachu : Mewtwo GX Tin
    286512: 488309,  # EX Ruby & Sapphire : Ruby Theme Deck
    286513: 488310,  # EX Ruby & Sapphire : Sapphire Theme Deck
    834807: 649397,  # Mega Heroes : Mega Latios Mini Tin
    860563: 709097,  # Ascended Heroes : Larry's Komala
    864105: 666906,  # Ascended Heroes : Erika's Tangela
    877286: 696150,  # Chaos Rising : Reshiram
    877287: 696144,  # Chaos Rising : Zacian
    903952: 712109,  # Delta Reign : Keldeo & Delibird
    903953: 712110,  # Delta Reign : Xerneas & Deoxys
    286566: 234510,  # Neo Discovery : Brain Wave
    653287: 230425,  # Decidueye GX Challenge Box
    653288: 209655,  # Incineroar GX Challenge Box
    653289: 656924,  # Primarina GX Challenge Box
    381204: 193439,  # Hidden Fates : Mew
    381207: 193440,  # Hidden Fates : Mewtwo
    399644: 199306,  # Cosmic Eclipse : Towering Heights (Groudon)
    399649: 199305,  # Cosmic Eclipse : Unseen Depths (Kyogre)
    314372: 155596,  # Shining Legends : Marshadow
    311203: 154717,  # Shining Legends : Zoroark
    577548: 148412,  # Shining Legends : Super Premium Collection
    361535: 179038,  # Dragon Majesty : Ultra Necrozma GX
    362921: 180522,  # Dragon Majesty : Salamence GX
    362922: 180526,  # Dragon Majesty : White Kyurem GX
    585925: 177907,  # Lost Thunder : Rowlet
    806210: 618829,  # Paldea Evolved : Armarouge
    806209: 617015,  # Paldea Evolved : Dondozo
    715776: 557084,  # Obsidian Flames : Annihilape
    715775: 557085,  # Obsidian Flames : Kingambit
    750410: 532848,  # Temporal Forces : Iron Leaves ETB
    764115: 544182,  # Twilight Masquerade : Kingdra
    764116: 544180,  # Twilight Masquerade : Porygon-Z
    829736: 630614,  # Black Bolt : Reuniclus
    829737: 630700,  # White Flare : Gothitelle
    672604: 285780,  # Silver Tempest : Hisuian Basculin
    683022: 475619,  # Crown Zenith : Rillaboom
    683024: 475618,  # Crown Zenith : Inteleon
    683023: 475617,  # Crown Zenith : Cinderace
    488279: 218800,  # Champion's Path : Spikemuth
    585820: 230088,  # Vivid Voltage : Galarian Weezing
    606923: 240192,  # Shining Fates : Eldegoss V
    606922: 240191,  # Shining Fates : Boltund V
    606924: 240190,  # Shining Fates : Cramorant V
    526070: 230392,  # Shining Fates : Dragapult VMAX
    526075: 230391,  # Shining Fates : Crobat VMAX
    568795: 242443,  # Evolving Skies ETB : Sylveon, Espeon, Glaceon, Vaporeon
    568794: 242434,  # Evolving Skies ETB : Leafeon, Umbreon, Jolteon, Flareon
    568797: 245352,  # Evolving Skies ETB Pokémon Center : Glaceon…
    568796: 245376,  # Evolving Skies ETB Pokémon Center : Flareon…
    927431: 98947,  # Dragon Vault : Druddigon
    286799: 98949,  # DP Trainer Kit
    286800: 98950,  # EX Trainer Kit
    286802: 98731,  # HS Trainer Kit
    286803: 97728,  # XY Trainer Kit
    286986: 91612,  # Charizard EX Box (2014)
    286987: 97713,  # Chespin Box
    286989: 97714,  # Fennekin Box
    286990: 97715,  # Froakie Box
    298770: 137872,  # Shiny Tapu Koko Box
    358591: 169543,  # Shiny Zygarde GX Box
    368288: 181710,  # Vaporeon GX Collection
    368287: 181709,  # Jolteon GX Collection
    368286: 181708,  # Flareon GX Collection
    299109: 186994,  # SM Knock Out : Lucario
    299110: 186984,  # SM Knock Out : Tyranitar
    311201: 152602,  # Marshadow Collection
    311202: 152601,  # Silvally Collection
    296837: 131734,  # Tapu Koko Collection
    293330: 125737,  # MSalamence EX Collection
    288906: 117277,  # MAerodactyl EX Collection
    399604: 199772,  # Pikachu GX & Eevee GX Collection
    393987: 194597,  # Reshiram & Charizard GX Collection
    301676: 149375,  # Ultra Beasts : Pheromosa GX
    301677: 149376,  # Ultra Beasts : Buzzwole GX
    574024: 253396,  # Tag Team Pikachu & Zekrom GX
    574304: 248208,  # Tag Team Reshiram & Charizard GX
    370617: 198519,  # Great Ball Tin
    370618: 198520,  # Luxury Ball Tin
    393997: 198522,  # Premier Ball Tin
    465984: 210169,  # Ultra Ball Tin
    465989: 210170,  # Dive Ball Tin
    465994: 214268,  # Dusk Ball Tin
    362932: 181268,  # Quick Ball Tin
    560996: 231292,  # Level Ball Tin
    609456: 271585,  # Love Ball Tin
    721850: 516987,  # Lure Ball Tin
    845431: 668648,  # Repeat Ball Tin
    286833: 91605,  # Kalos Power : Chesnaught
    574324: 218437,  # Dragonite Tin
    574325: 218438,  # Salamence Tin
    286840: 97757,  # Legends of Hoenn : Groudon
    286839: 97756,  # Legends of Hoenn : Kyogre
    286848: 206403,  # Sneak-Peek : Tepig
    286849: 206405,  # Sneak-Peek : Oshawott
    286847: 206404,  # Sneak-Peek : Snivy
    286846: 106213,  # Powers Beyond : Hoopa
    286844: 106211,  # Powers Beyond : Latios
    286845: 106212,  # Powers Beyond : Rayquaza
    316116: 162046,  # Dawn Wings Necrozma GX Tin
    316115: 162045,  # Dusk Mane Necrozma GX Tin
    293298: 121394,  # Shiny Kalos : Xerneas
    293299: 121395,  # Shiny Kalos : Yveltal
    293300: 121396,  # Shiny Kalos : Zygarde
    586329: 266637,  # Articuno Pin
    586330: 266641,  # Zapdos Pin
    586331: 266642,  # Moltres Pin
    586009: 265943,  # Raikou Pin
    586010: 265945,  # Entei Pin
    586011: 265946,  # Suicune Pin
    586423: 645312,  # Fennekin Pin
    586424: 645311,  # Froakie Pin
    586422: 97712,  # Chespin Pin
    586359: 117275,  # Mega Blaziken Pin
    586358: 117276,  # Mega Swampert Pin
    586394: 97795,  # Mega Gengar Pin
    586395: 97796,  # Mega Kangaskhan Pin
    523145: 230394,  # V Battle Deck : Venusaur, Blastoise
    584315: 263542,  # V Battle Deck : Lycanroc, Corviknight
    573189: 245728,  # V Battle Deck : Rayquaza, Noivern
    546816: 233354,  # V Battle Deck : Victini, Gardevoir
    669621: 280864,  # V Battle Deck : Zeraora, Deoxys
    867793: 670782,  # ME Knock Out : Kyogre
    867794: 670783,  # ME Knock Out : Suicune
    802082: 628493,  # SV Knock Out : Alakazam
    802083: 628494,  # SV Knock Out : Chien-Pao
    750080: 603323,  # SV Knock Out : Iron Jugulis
    862173: 671250,  # Mega Charizard X ex Tin
    862174: 671249,  # Mega Charizard Y ex Tin
    876862: 683264,  # Enhanced 2-Pack : Vileplume
    867795: None,  # Raikou 2-Pack, version 1 : laquelle des deux ?
    867796: None,  # Raikou 2-Pack, version 2
    899353: None,  # Zarude 2-Pack, version 1 : laquelle des deux ?
    899366: None,  # Zarude 2-Pack, version 2
    290089: None,  # Offensive Vapeur : ETB, TCGplayer n'a que le logo de la série
    319730: None,  # Offensive Vapeur : kit d'avant-première, idem
    824097: 630446,  # Unova Mini Tin Display
    681217: 451119,  # Paldea : Fuecoco
    681218: 451120,  # Paldea : Quaxly
    681216: 451118,  # Paldea : Sprigatito
    786044: 596517,  # Tsareena ex Premium Collection
    782235: 596518,  # Tyranitar ex Premium Collection
    895556: 704148,  # 30th : Eevee 2-Pack
    286614: 97716,  # Kalos Starter : Chespin
    286615: 97717,  # Kalos Starter : Fennekin
    286616: 97718,  # Kalos Starter : Froakie
    586379: 99149,  # Roaring Skies : Mega Rayquaza Pin
    586380: 99150,  # Roaring Skies : Mega Latios Pin
    749085: 653625,  # Pawmot Enhanced 2-Pack
    750079: 598499,  # Pawmot 2-Pack
    807117: 654113,  # Archaludon Enhanced 2-Pack
    926218: 504697,  # Fates Collide Sleeved Booster
    293929: 123447,  # Evolutions ETB : Charizard
    293331: 123448,  # Evolutions ETB : Blastoise
    286942: 107106,  # BREAKthrough ETB : Mewtwo X
    286946: 107107,  # BREAKthrough ETB : Mewtwo Y
    586401: 97773,  # Furious Fists : Electivire, Dusknoir, Scizor
    586371: 104380,  # Ancient Origins : Mega Rayquaza Pin
    586352: 117268,  # BREAKpoint : Mega Gyarados Pin
    550931: 232748,  # McDonald's 2021
    670465: 282530,  # McDonald's 2022
    725417: 516527,  # McDonald's 2023
    802822: 615609,  # McDonald's 2024
    282561: 141227,  # POP 1
    282562: 141228,  # POP 2
    282563: 190532,  # POP 3
    282564: 190533,  # POP 4
    282567: 190535,  # POP 7
    282569: 190537,  # POP 9
}

# Ce que TCGplayer vend en plus et qui n'est pas la boîte seule.
LOTS = re.compile(
    r"\bCase\b|Set of \d|Costco|Sam's Club|Code Card|Live Code|Bundle of|\d-Pack: |\bBulk\b|"
    r"\d-Pack Mini|Tins? \d-Pack|Tins? 5-Pack|Art Bundle|Set of two|\+|Fun Pack|Hanger|Jumbo|CD-ROM",
    re.I,
)
# Le premier motif reconnu donne le type exact ; ses mots sont retirés du nom.
TYPES = [
    ("mini-display", r"mini tins? (?:collection )?display(?: box)?|8 tin display box"),
    ("bundle-display", r"booster bundle display"),
    ("kit-display", r"build (?:and )?battle (?:box )?display"),
    ("deck-display", r"decks? display"),
    ("autocollants-display", r"tech sticker collection display"),
    ("autre-display", r"tin display|collection (?:box )?display"),
    ("stade", r"build (?:and )?battle stadium(?: box)?"),
    ("kit", r"build (?:and )?battle(?: box| kit)?|prerelease (?:kit|pack)"),
    ("etb-plus", r"elite trainer box plus"),
    ("etb", r"elite trainer box"),
    ("bundle", r"booster bundle"),
    ("demi-display", r"half booster box(?:es)?|booster box 18 boosters"),
    ("display-ameliore", r"enhanced booster (?:display )?box"),
    ("display-deluxe", r"deluxe booster box"),
    ("display", r"(?:master |high class )?booster box"),
    ("booster-deluxe", r"deluxe booster pack"),
    ("etui", r"sleeved booster(?: pack)?"),
    ("tripack", r"(?:3|three) packs? (?:pin |booster )?blisters?|(?:pin )?(?:3|three) pack blisters?"),
    ("duopack", r"(?:enhanced )?(?:2|two) (?:mini )?packs? (?:pin )?blisters?(?: pack)?"),
    ("unipack", r"(?:1|single|one) pack blisters?|single blisters?(?: pack)?"),
    ("guichet", r"(?:premium )?checklane blisters?|stage 1 blisters?"),
    ("autocollants", r"tech sticker collections?"),
    ("upc", r"ultra premium collection"),
    ("spc", r"super premium collection"),
    ("pins", r"(?:deluxe )?pin collection"),
    ("figurine", r"(?:premium )?figure collection"),
    ("poster", r"(?:premium )?poster collection"),
    ("classeur", r"binder collection"),
    ("ko", r"knock out collection"),
    ("illustration", r"(?:special )?illustration collection"),
    ("tournoi", r"premium tournament collection"),
    ("defi", r"challenge box"),
    ("vitrine", r"showcase"),
    ("special", r"special collections?"),
    ("premium", r"premium (?:collections?|box)"),
    ("coffre", r"collectors? chest(?: tin)?"),
    ("outils", r"trainers? toolkit"),
    ("calendrier", r"holiday calendar"),
    ("journee", r"pokemon day(?= \d{4} collection)"),
    ("minitin", r"mini tins?"),
    ("tin", r"(?:big )?tins?"),
    ("deck-deluxe", r"deluxe battle decks?"),
    ("deck-ligue", r"league battle decks?"),
    ("deck-theme", r"theme decks?"),
    ("deck-legende", r"legendary battle decks?"),
    ("deck", r"(?:mega )?battle decks?"),
    ("kit-dresseur", r"trainer kit"),
    ("pochette", r"accessory pouch"),
    ("surprise", r"surprise box"),
    ("collection", r"collections?"),
    ("coffret", r"box(?:es)?"),
    ("booster", r"booster(?: pack)?"),
]
TYPES = [(nom, re.compile(rf"\b(?:{motif})\b")) for nom, motif in TYPES]
# Mots sans valeur pour distinguer deux produits.
VIDES = set(
    "the of and with pokemon tcg cards card pack packs exclusive edition version international eu lgs retail "
    "products generic s box boxes collection collections tin tins blister blisters premium vs jp line".split()
)

MEMES = {"autumn": "fall"}
EDITIONS = {"1st", "unlimited", "revised", "international", "edition"}
# Un Pokémon et sa forme sont deux boîtes différentes.
FORMES = {"mega", "alolan", "galarian", "hisuian", "paldean", "shiny", "ex", "gx", "v", "vmax", "vstar", "display"}


def simple(texte):
    texte = unicodedata.normalize("NFKD", texte.replace("’", "'").replace("δ", "delta"))
    texte = "".join(c for c in texte if not unicodedata.combining(c)).lower()
    texte = texte.replace("'s", "s").replace("s'", "s").replace("&", " and ")
    texte = re.sub(r"[^a-z0-9.]+", " ", texte).replace(".", "")
    return re.sub(r"\s+", " ", texte).strip()


def nom_serie(texte):
    """« SV08: Surging Sparks », « SM - Team Up », « EX Dragon » → le nom seul."""
    texte = re.sub(r"^(?:SV|SWSH|ME|SM|XY)\d*(?:\.\d)?\s*(?::|-)\s*", "", texte)
    return re.sub(r" base set$", "", simple(texte)) or simple(texte)


def analyser(nom, series=()):
    """(type exact, Pokémon Center ou non, mots qui restent)."""
    nom = re.sub(r"\bM ?(?=[A-Z][a-z]+ EX\b)", "Mega ", nom)
    # « (1-tab) », « (3-tab) » : le nombre de trous du blister, pas une version.
    texte = simple(re.sub(r"\(\d-tab\)", "", nom, flags=re.I))
    centre = "pokemon center" in texte
    texte = texte.replace("pokemon center", " ").strip()
    for serie in ("mega evolution", *series):
        court = re.sub(rf"^(?:pokemon |the )?(?:xy |sm |ex )?{re.escape(serie)}(?: base set)?\b", "", texte)
        # « Mega Evolution » devant une autre série seulement : c'est aussi un nom de série.
        if serie and (serie in series or len(court.split()) > 3):
            texte = court.strip()
    texte = re.sub(r"\s+", " ", texte)
    genre = None
    for candidat, motif in TYPES:
        if motif.search(texte):
            genre = candidat
            texte = motif.sub(" ", texte)
            break
    mots = (MEMES.get(m, m) for m in texte.split() if m not in VIDES)
    # « Strong Bond » et « Strong Bonds » : le pluriel final ne compte pas.
    return genre, centre, frozenset(m[:-1] if len(m) > 3 and m.endswith("s") else m for m in mots)


def choisir(genre, mots, anglais, candidats):
    """La seule offre qui concorde, ou None. Candidats : (offre, même série, mots)."""
    # Mêmes mots des deux côtés, d'abord dans la même série.
    exacts = [c for c in candidats if c[2] - EDITIONS == mots - EDITIONS]
    exacts = [c for c in exacts if c[1]] or exacts
    if not exacts and mots:
        # TCGplayer nomme aussi le Pokémon du deck ou le deuxième du blister.
        voisins = [
            c
            for c in candidats
            if (c[1] or genre == "minitin") and mots < c[2] and (genre == "deck-theme" or not (c[2] - mots) & FORMES)
        ]
        if genre == "minitin":
            voisins += [c for c in candidats if c[2] and c[2] < mots and (c[1] or len(mots - c[2]) == 1)]
        exacts = voisins
    if len(exacts) > 1:
        # Même boîte en plusieurs versions : l'européenne, puis l'édition illimitée.
        def rang(candidat):
            nom = candidat[0]["nom"].lower()
            return ("international" not in nom and "eu exclusive" not in nom, "1st edition" in nom, "retail" in nom)

        exacts.sort(key=rang)
        if rang(exacts[0]) == rang(exacts[1]):
            return None, exacts
    return (exacts[0][0] if exacts else None), exacts


def telecharger(adresse):
    demande = urllib.request.Request(adresse, headers={"User-Agent": "catalogue-import/1.0"})
    with urllib.request.urlopen(demande, timeout=60) as reponse:
        return json.loads(reponse.read())["results"]


def produits_tcgplayer(cache):
    """Tous les produits TCGplayer qui ne sont pas des cartes et qui ont une photo."""
    fichier = pathlib.Path(cache) / "tcgplayer-scelle.json" if cache else None
    if fichier and fichier.exists():
        return json.loads(fichier.read_text())
    produits = []
    for langue in (ANGLAIS, JAPONAIS):
        groupes = telecharger(f"{TCGPLAYER}{langue}/groups")
        adresses = [f"{TCGPLAYER}{langue}/{g['groupId']}/products" for g in groupes]
        with concurrent.futures.ThreadPoolExecutor(6) as travail:
            for groupe, liste in zip(groupes, travail.map(telecharger, adresses)):
                for p in liste:
                    if p.get("imageCount") and not any(e["name"] == "Number" for e in p["extendedData"]):
                        produits.append(
                            {
                                "id": p["productId"],
                                "nom": p["name"],
                                "langue": langue,
                                "groupe": groupe["groupId"],
                                "serie": groupe["name"],
                            }
                        )
    if fichier:
        fichier.write_text(json.dumps(produits))
    return produits


def photo_existe(numero):
    """TCGplayer liste quelques produits dont la photo n'est pas en ligne."""
    adresse = f"https://tcgplayer-cdn.tcgplayer.com/product/{numero}_in_1000x1000.jpg"
    for essai in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(adresse, method="HEAD"), timeout=30):
                return True
        except urllib.error.HTTPError as erreur:
            if erreur.code in (403, 404):
                return False
        except OSError:
            pass
        time.sleep(1 + essai)
    raise SystemExit(f"Photo {numero} : TCGplayer ne répond pas, rien n'est changé.")


def groupes_japonais():
    """Série « ja-… » → groupe TCGplayer, d'après l'import des cartes japonaises."""
    source = (ICI / "import-japonais-tcgplayer.py").read_text()
    lignes = ast.literal_eval(re.search(r"^SETS = (\[.*?\n\])", source, re.S | re.M)[1])
    return {f"ja-{ligne[0]}": ligne[1] for ligne in lignes}


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--cache")
    options.add_argument("--details", action="store_true", help="écrit les liens et les produits sans photo")
    options = options.parse_args()

    donnees = json.loads(SORTIE.read_text())
    cardmarket = {p["idProduct"]: p["name"].strip() for p in scelle.lire(scelle.SCELLE, options.cache)["products"]}
    offres = [p for p in produits_tcgplayer(options.cache) if not LOTS.search(p["nom"])]
    par_numero = {o["id"]: o for o in offres}
    japonais = groupes_japonais()

    par_serie = collections.defaultdict(list)
    for produit in donnees["products"]:
        produit.pop("tcg", None)
        if produit["cm"] in cardmarket:
            par_serie[produit["set"]].append(produit)

    groupes = {}
    for offre in offres:
        if offre["langue"] == ANGLAIS:
            groupes.setdefault(nom_serie(offre["serie"]), offre["groupe"])
            groupes.setdefault(re.sub(r"^ex ", "", nom_serie(offre["serie"])), offre["groupe"])
    codes = {o["serie"].split(":")[0].lower(): o["groupe"] for o in offres if o["langue"] == JAPONAIS}

    journal = []
    for serie, produits in par_serie.items():
        hors_serie = serie in scelle.GROUPES
        prefixe = "" if hors_serie else scelle.prefixe_serie([{"name": cardmarket[p["cm"]]} for p in produits])
        if serie.startswith("ja-"):
            groupe = japonais.get(serie) or codes.get(serie[3:].lower())
            candidats = [o for o in offres if o["groupe"] == groupe]
        else:
            groupe = GROUPES.get(serie) or groupes.get(re.sub(r"^ex ", "", simple(prefixe)))
            candidats = [o for o in offres if o["langue"] == ANGLAIS]
        nom = re.sub(r"^ex ", "", simple(prefixe))
        analyses = []
        for offre in candidats:
            sa_serie = re.sub(r"^(?:ex|scarlet and violet) (?=.)", "", nom_serie(offre["serie"]))
            if serie.startswith("ja-"):
                analyses.append((offre, True, analyser(re.sub(r"^.*?(?=Deluxe Booster|Booster)", "", offre["nom"]))))
            elif offre["groupe"] == groupe:
                analyses.append((offre, True, analyser(offre["nom"], (nom, sa_serie))))
            elif hors_serie or (nom and simple(offre["nom"]).startswith(nom + " ")):
                analyses.append((offre, False, analyser(offre["nom"], (nom,))))
        for produit in produits:
            anglais = cardmarket[produit["cm"]]
            genre, centre, mots = analyser(anglais, (nom,) if nom else ())
            if serie.startswith("ja-"):
                genre, centre, mots = analyser(re.sub(r"^.*?(?=(?:Deluxe )?Booster)", "", anglais))
            memes = [(o, m, r[2]) for o, m, r in analyses if r[:2] == (genre, centre)]
            memes = [c for c in memes if c[1] or hors_serie or mots or c[0]["langue"] == ANGLAIS]
            offre, trouves = choisir(genre, mots, anglais, memes)
            if produit["cm"] in MAIN:
                offre, trouves = par_numero.get(MAIN[produit["cm"]]), []
            elif not offre and "Stage 1 Blister" in anglais:
                memes = [(o, m, r[2]) for o, m, r in analyses if r[0] == "unipack" and m]
                offre, trouves = choisir(genre, mots, anglais, memes)
            journal.append((produit, anglais, offre, trouves))
            if offre:
                produit["tcg"] = offre["id"]

    numeros = {p["tcg"] for p in donnees["products"] if "tcg" in p}
    with concurrent.futures.ThreadPoolExecutor(16) as taches:
        absentes = {n for n, la in zip(numeros, taches.map(photo_existe, numeros)) if not la}
    for produit in donnees["products"]:
        if produit.get("tcg") in absentes:
            del produit["tcg"]

    if options.details:
        for produit, anglais, offre, trouves in journal:
            resultat = offre["nom"] if offre else "— " + " / ".join(c[0]["nom"] for c in trouves)
            print(f"{produit['set']} | {anglais} | {resultat}")
    avec = sum("tcg" in p for p in donnees["products"])
    print(f"{avec} produits avec photo sur {len(donnees['products'])}")
    texte = json.dumps(donnees, ensure_ascii=False, separators=(",", ":"))
    SORTIE.write_text(texte.replace('{"id"', '\n{"id"') + "\n")


if __name__ == "__main__":
    main()
