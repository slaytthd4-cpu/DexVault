"""Construit dist/data/scelle.json : les produits scellés (boosters, displays,
coffrets Dresseur d'élite, Pokébox…) de la rubrique « Scellé ».

Source : la liste officielle des produits scellés de Cardmarket
(products_nonsingles_6.json). Le numéro de produit donne la cote, avec le même
fichier de prix que les cartes (server/http/prices.cjs).

- Série : un produit porte la même extension Cardmarket que les cartes de sa
  série (champ « cm » de catalog.json). Les coffrets vendus hors série vont
  dans un des groupes de HORS_SERIE.
- Nom : Cardmarket est en anglais. Chaque nom est reconnu par une des REGLES,
  et les Pokémon sont traduits avec les cartes du catalogue. Un nom qui n'est
  pas reconnu en entier est laissé de côté : jamais de nom à moitié traduit.
- Écartés : pièces, cartons de magasin, versions américaines, produits
  chinois, coréens et indonésiens.

L'identifiant (« sc- » + numéro Cardmarket) est enregistré dans les
collections : il ne change jamais. Un produit déjà publié est gardé même si
Cardmarket le retire de sa liste.

Usage : python3 catalogue/import-scelle.py [--cache dossier] [--ignores]
"""
import argparse
import collections
import json
import pathlib
import re
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
CATALOG = ROOT / "dist/data/catalog.json"
SORTIE = ROOT / "dist/data/scelle.json"
LISTE = "https://downloads.s3.cardmarket.com/productCatalog/productList/"
CARTES, SCELLE = "products_singles_6.json", "products_nonsingles_6.json"

# Extension Cardmarket sans série dans DexVault → groupe affiché.
HORS_SERIE = {
    6231: "x-me",
    5335: "x-sv",
    5798: "x-swsh",
    5415: "x-sm",
    1645: "x-avant",
}
GROUPES = {
    "x-me": "Coffrets Méga-Évolution",
    "x-sv": "Coffrets Écarlate et Violet",
    "x-swsh": "Coffrets Épée et Bouclier",
    "x-sm": "Coffrets Soleil et Lune",
    "x-avant": "Autres coffrets et Pokébox",
}
# Extensions rangées dans la série principale plutôt que dans sa galerie.
SERIE = {"swsh4.5sv": "swsh4.5", "sma": "sm115"}

ECARTES = re.compile(
    r"\bCase$|\bCase \(|Costco|Sam's Club|Dollar Tree|Walmart|Target|GameStop|"
    r"US Version|North American|Sampling|Fun Pack|\bCoins?\b|Chinese|Korean|"
    r"Taiwan|Thai|Indonesia|ID/TH|Full Set|Main Set|Energy Set|\(\d+ Cards?\)|"
    r"Playmat|Jumbo|Ultra Pro|Promo Booster|Promo Pack|Illustrated Booklet|\bEmpty\b|Premier Deck Holder",
    re.I,
)
SUFFIXES = {
    "ex": "-ex",
    "EX": "-EX",
    "GX": "-GX",
    "V": " V",
    "VMAX": " VMAX",
    "VSTAR": " VSTAR",
    "LV.X": " NIV.X",
    "BREAK": " TURBO",
}
REGIONS = {
    "Galarian": "de Galar",
    "Alolan": "d’Alola",
    "Hisuian": "de Hisui",
    "Paldean": "de Paldea",
}
# Noms qui ne sont pas ceux d'une carte.
NOMS = {
    "Rapid Strike": "Mille Poings",
    "Single Strike": "Poing Final",
    "Ice Rider Calyrex": "Sylveroy Cavalier du Froid",
    "Shadow Rider Calyrex": "Sylveroy Cavalier d’Effroi",
    "LUJF": "Phyllali, Noctali, Voltali et Pyroli",
    "FJUL": "Phyllali, Noctali, Voltali et Pyroli",
    "SEGV": "Nymphali, Mentali, Givrali et Aquali",
    "GVSE": "Nymphali, Mentali, Givrali et Aquali",
}
SAISONS = {
    "Spring": "printemps",
    "Fall": "automne",
    "Back to School": "rentrée",
    "Holiday": "fêtes",
}


def lire(nom, cache):
    fichier = pathlib.Path(cache) / nom if cache else None
    if fichier and fichier.exists():
        return json.loads(fichier.read_text())
    with urllib.request.urlopen(LISTE + nom, timeout=120) as reponse:
        texte = reponse.read().decode()
    if fichier:
        fichier.write_text(texte)
    return json.loads(texte)


def sans_attaques(nom):
    """« Drampa δ Delta Species [Dragon Claw] » → « Drampa »."""
    nom = re.sub(r"\s*\[.*$", "", nom)
    nom = re.sub(r"\s+(Lv\.\s?\d+|δ.*|☆|\*)$", "", nom)
    return nom.replace("-EX", " EX").replace("-GX", " GX").strip()


class Traducteur:
    """Noms de Pokémon et de Dresseurs, d'après les cartes françaises."""

    def __init__(self, cartes, produits):
        votes = collections.defaultdict(collections.Counter)
        for carte in cartes:
            produit = produits.get(carte.get("cm"))
            if produit and not carte["id"].startswith("ja-"):
                nom = re.sub(r"\s+δ.*$", "", carte["name"]).strip()
                votes[sans_attaques(produit["name"])][nom] += 1
        self.noms = {anglais: v.most_common(1)[0][0] for anglais, v in votes.items()}

    def nom(self, texte):
        texte = texte.strip().replace("’", "'")
        if texte in NOMS:
            return NOMS[texte]
        # Écritures de Cardmarket : « MGarchomp EX », « Shiny Zacian ».
        texte = re.sub(r"^M(?=[A-Z][a-z]+ EX$)", "M ", texte).replace("-EX", " EX")
        if texte.startswith("Shiny "):
            base = self.nom(texte[6:])
            return base and base + " chromatique"
        if texte in self.noms:
            return propre(self.noms[texte])
        for region, francais in REGIONS.items():
            if texte.startswith(region + " "):
                base, suffixe = separer(texte[len(region) + 1 :])
                nom = self.noms.get(base)
                return nom and f"{nom} {francais}{suffixe}"
        mega = re.match(r"(?:Mega|M) (.+)$", texte)
        base, suffixe = separer(mega[1] if mega else texte)
        lettre = ""
        if mega and base[-2:] in (" X", " Y"):
            base, lettre = base[:-2], base[-2:]
        nom = self.noms.get(base)
        if not nom:
            return None
        return ("Méga-" if mega else "") + nom + lettre + suffixe

    def liste(self, texte):
        """« Hydreigon ex & Dragapult ex » → « Trioxhydre-ex et Lanssorien-ex »."""
        entier = self.nom(texte)
        if entier:
            return entier
        morceaux = re.split(r", | & | and | \+ | vs\.? ", texte)
        if len(morceaux) < 2:
            return None
        noms = [self.nom(m) for m in morceaux]
        if not all(noms):
            return None
        return ", ".join(noms[:-1]) + " et " + noms[-1]


def separer(texte):
    base, _, fin = texte.rpartition(" ")
    if base and fin in SUFFIXES:
        return base, SUFFIXES[fin]
    return texte, ""


def propre(nom):
    """Même écriture partout : « Dracaufeu-ex », « Dracaufeu V »."""
    nom = re.sub(r" (ex|EX|GX)\b", r"-\1", nom)
    return re.sub(r"^M(?:éga)?[ -](?=[A-ZÉ])", "Méga-", nom).replace("'", "’")


# (motif anglais, type, nom français). « {p} » : le Pokémon ou les Pokémon du
# groupe « p », traduits ; « {t} » : le groupe « t » laissé tel quel.
# Le nom de la série, au début, est déjà retiré.
P = r"(?P<p>.+?)"
REGLES = [
    (r"Booster", "booster", "Booster"),
    (r"Sleeved Booster", "booster", "Booster sous étui"),
    (r"(?:JP )?Booster", "booster", "Booster"),
    (r"(?:JP )?(?:Limited )?Booster Box", "display", "Display"),
    (r"Booster Box \((?P<t>\d+) Boosters\)", "display", "Display {t} boosters"),
    (r"(?:JP )?Deluxe Booster Box", "display", "Display Deluxe"),
    (r"Booster Bundle", "bundle", "Bundle 6 boosters"),
    (r"Booster Bundle Display", "display", "Display de bundles"),
    (r"Booster Bundle Pokémon Center Version", "bundle", "Bundle 6 boosters Pokémon Center"),
    (r"Booster Bundle Version \d", "bundle", "Bundle 6 boosters"),
    (r"Enhanced Booster Box", "display", "Display « Enhanced »"),
    (r"Build & Battle Box Display", "display", "Display de kits d’avant-première"),
    (r"Tech Sticker Collection Display", "display", "Display de collections autocollants"),
    (r"(?:Mini Tins: )?8-Tin Display Box", "display", "Display de Mini Tins"),
    (r"Elite Trainer Box", "etb", "Coffret Dresseur d’élite"),
    (r"Pokémon Center Elite Trainer Box(?: Plus)?", "etb", "Coffret Dresseur d’élite Pokémon Center"),
    (rf"Elite Trainer Box [(\[]{P}[)\]]", "etb", "Coffret Dresseur d’élite {{p}}"),
    (rf"Pokémon Center {P} Elite Trainer Box", "etb", "Coffret Dresseur d’élite Pokémon Center {{p}}"),
    (rf"Pokémon Center Elite Trainer Box [(\[]{P}[)\]]", "etb", "Coffret Dresseur d’élite Pokémon Center {{p}}"),
    (rf"{P} Elite Trainer Box", "etb", "Coffret Dresseur d’élite {{p}}"),
    (rf"(?:.+ )?Elite Trainer Box Plus: {P}", "etb", "Coffret Dresseur d’élite Plus {{p}}"),
    (rf"{P} Pokémon Center Elite Trainer Box", "etb", "Coffret Dresseur d’élite Pokémon Center {{p}}"),
    (r"Build & Battle Box", "kit", "Kit d’avant-première"),
    (r"Build & Battle Stadium(?: Box)?", "coffret", "Coffret Build & Battle Stadium"),
    (r"Prerelease (?:Pack|Kit)", "kit", "Kit d’avant-première"),
    (r"Ultra[- ]Premium Collection", "coffret", "Collection ultra-premium"),
    (rf"{P} Ultra[- ]Premium Collection", "coffret", "Collection ultra-premium {{p}}"),
    (rf"Ultra[- ]Premium Collection - {P}", "coffret", "Collection ultra-premium {{p}}"),
    (r"Super[- ]Premium Collection", "coffret", "Collection super-premium"),
    (rf"{P} Super[- ]Premium Collection", "coffret", "Collection super-premium {{p}}"),
    (rf"(?:.+ )?Ultra[- ]Premium Collection: {P}", "coffret", "Collection ultra-premium {{p}}"),
    (rf"Super[- ]Premium Collection: {P}", "coffret", "Collection super-premium {{p}}"),
    (rf"Mythical Pokémon Collection: {P}", "coffret", "Collection Pokémon fabuleux {{p}}"),
    (rf"Red & Blue Collections: {P} Collection", "coffret", "Collection {{p}}"),
    (rf"Tag Team {P} Premium Collection", "coffret", "Collection premium {{p}}"),
    (rf"Ultra Beasts GX Premium Collections: {P} Collection", "coffret", "Collection premium {{p}}"),
    (rf"Pin Collection—{P}", "coffret", "Collection pin’s {{p}}"),
    (rf"Premium Collection—{P}", "coffret", "Collection premium {{p}}"),
    (rf"Collection(?:—|: ){P}", "coffret", "Collection {{p}}"),
    (rf"Premium Figure Collection: {P}", "coffret", "Collection premium figurine {{p}}"),
    (rf"Special Collection: {P}", "coffret", "Collection spéciale {{p}}"),
    (rf"{P} Special Illustration Collection", "coffret", "Collection illustration spéciale {{p}}"),
    (rf"{P} Illustration Collection", "coffret", "Collection illustration {{p}}"),
    (r"Poster Collection", "coffret", "Collection poster"),
    (rf"{P} Premium Poster Collection", "coffret", "Collection poster premium {{p}}"),
    (r"Binder Collection", "coffret", "Collection classeur"),
    (r"Surprise Box", "coffret", "Coffret surprise"),
    (r"Accessory Pouch Special Collection", "coffret", "Collection spéciale pochette"),
    (r"Premium Figure Collection", "coffret", "Collection premium figurine"),
    (rf"{P} Premium Figure Collection", "coffret", "Collection premium figurine {{p}}"),
    (rf"{P} Figure Collection", "coffret", "Collection figurine {{p}}"),
    (rf"{P} (?:Deluxe )?Pin Collection", "coffret", "Collection pin’s {{p}}"),
    (rf"{P} Premium Collection(?: EU Version)?", "coffret", "Collection premium {{p}}"),
    (rf"{P} Special Collection", "coffret", "Collection spéciale {{p}}"),
    (rf"{P} Paradox Power Special Collection", "coffret", "Collection spéciale {{p}}"),
    (rf"{P} (?:Paldea )?Collection", "coffret", "Collection {{p}}"),
    (rf"(?:.+ )?Knock Out Collection: {P}(?: Collection)?", "coffret", "Collection K.O. {{p}}"),
    (rf"(?:.+ )?Collection: {P} Collection", "coffret", "Collection {{p}}"),
    (rf"{P} Challenge Box", "coffret", "Coffret défi {{p}}"),
    (rf"{P} Premium Box", "coffret", "Coffret premium {{p}}"),
    (rf"(?:[^:]+: )?{P} Box", "coffret", "Coffret {{p}}"),
    (rf"{P} Showcase", "coffret", "Coffret vitrine {{p}}"),
    (rf"(?:[^:]+: )?{P} Mini Tin", "minitin", "Mini Tin {{p}}"),
    (rf"Generic {P} Tin", "tin", "Pokébox {{p}}"),
    (rf"[^:]*Mini Tins: {P} Tin", "minitin", "Mini Tin {{p}}"),
    (r"(?:[^:]+: )?(?:.+ )?Mini Tin Display", "display", "Display de Mini Tins"),
    (rf"(?:[^:]+: )?{P} Tin(?: \((?:EU Version|International)\))?", "tin", "Pokébox {{p}}"),
    (rf"(?:\d{{4}} )?(?:[^:]+: )?{P} Big Tin", "tin", "Grande Pokébox {{p}}"),
    (rf"{P} (?:Premium )?Checklane Blister", "blister", "Blister premium {{p}}"),
    (rf"{P} Stage 1 Blister", "blister", "Blister premium {{p}}"),
    (rf"{P} 1-Pack Blister", "blister", "Blister 1 booster {{p}}"),
    (rf"{P} (?:Enhanced )?2-Pack Blister(?: Version (?P<t>\d))?", "blister", "Duopack {{p}}"),
    (rf"(?:Enhanced )?2-Pack Blister(?::)? \(?{P}\)?", "blister", "Duopack {{p}}"),
    (rf"{P} (?:Pin |Pin Collection )?3-Pack Blister", "blister", "Tripack {{p}}"),
    (rf"3-Pack Blister \({P}\)", "blister", "Tripack {{p}}"),
    (rf"{P} Tech Sticker Collection", "blister", "Collection autocollants {{p}}"),
    (rf"Deluxe Battle Deck: {P}", "deck", "Deck Combat Deluxe {{p}}"),
    (rf"Legendary Battle Deck: {P}", "deck", "Deck Combat Légendaire {{p}}"),
    (rf"League Battle Decks: {P}", "deck", "Deck Combat de Ligue {{p}}"),
    (rf"(?:V|ex|EX) Battle Deck(?:: |—){P}", "deck", "Deck Combat {{p}}"),
    (rf"{P} League Battle Deck", "deck", "Deck Combat de Ligue {{p}}"),
    (rf"{P} (?:Mega )?Battle Deck", "deck", "Deck Combat {{p}}"),
    (rf"{P} Theme Deck", "deck", "Deck à thème {{p}}"),
    (r"\"*(?P<t>[^\"]+?)\"* Theme Deck", "deck", "Deck à thème « {t} »"),
    (rf"Trainer Kit: {P}", "deck", "Kit du Dresseur {{p}}"),
    (r"Trainer Kit", "deck", "Kit du Dresseur"),
    (r"Pokémon TCG: Holiday Calendar (?P<t>\d{4})", "coffret", "Calendrier de l’Avent {t}"),
    (r"Trainer's Toolkit (?P<t>\d{4})", "coffret", "Boîte à outils du Dresseur {t}"),
    (r"Pokémon Day (?P<t>\d{4}) Collection", "coffret", "Collection Journée Pokémon {t}"),
    (r"(?P<s>Spring|Fall|Back to School|Holiday) (?P<t>\d{4}) Collector Chest", "coffret", "Coffre du collectionneur {s} {t}"),
]
REGLES = [(re.compile(m), genre, nom.replace("{{", "{").replace("}}", "}")) for m, genre, nom in REGLES]


def traduire(nom, traducteur):
    """(type, nom français) ou None si le nom n'est pas entièrement reconnu."""
    for motif, genre, modele in REGLES:
        trouve = motif.fullmatch(nom)
        if not trouve:
            continue
        valeurs = trouve.groupdict()
        if valeurs.get("p"):
            valeurs["p"] = traducteur.liste(valeurs["p"])
            if not valeurs["p"]:
                continue
        if valeurs.get("s"):
            valeurs["s"] = SAISONS[valeurs["s"]]
        francais = modele.format(**valeurs)
        if valeurs.get("t") and "{t}" not in modele:
            francais += f" (version {valeurs['t']})"
        # Espaces insécables : un guillemet ne part jamais seul à la ligne.
        francais = francais.replace("« ", "«\u00a0").replace(" »", "\u00a0»")
        return genre, francais
    return None


def nombre_boosters(serie, genre, nom):
    """Boosters dans la boîte, seulement quand c'est certain."""
    principale = re.fullmatch(r"(sv|swsh|sm|me)(\d\d?)", serie)
    ere = principale[1] if principale else serie[:2]
    centre = "Pokémon Center" in nom
    if genre == "display":
        trouve = re.match(r"Display (\d+) boosters", nom)
        return int(trouve[1]) if trouve else None
    if genre == "booster":
        return 1
    if nom.startswith("Bundle 6"):
        return 6
    if genre == "blister":
        for debut, nombre in (("Blister 1", 1), ("Duopack", 2), ("Tripack", 3)):
            if nom.startswith(debut):
                return nombre
    if genre == "etb" and ere in ("sv", "me"):
        return 11 if centre else 9
    if genre == "etb" and principale and ere in ("swsh", "sm"):
        return 10 if centre else 8
    return None


def prefixe_serie(produits):
    """Nom anglais de la série : le début commun « X Booster » de ses produits."""
    for fin in (" Booster", " Booster Box", " Elite Trainer Box", " Trainer Kit"):
        noms = [p["name"][: -len(fin)] for p in produits if p["name"].endswith(fin)]
        if noms:
            return min(noms, key=len).strip()
    return ""


def main():
    options = argparse.ArgumentParser()
    options.add_argument("--cache")
    options.add_argument("--ignores", action="store_true", help="liste les produits laissés de côté")
    options = options.parse_args()

    catalogue = json.loads(CATALOG.read_text())
    cartes = {p["idProduct"]: p for p in lire(CARTES, options.cache)["products"]}
    scelle = lire(SCELLE, options.cache)
    traducteur = Traducteur(catalogue["cards"], cartes)

    # Extension Cardmarket → série de DexVault, si elle en contient la moitié.
    series = {s["id"]: s for s in catalogue["sets"]}
    votes = collections.defaultdict(collections.Counter)
    for carte in catalogue["cards"]:
        if carte.get("cm") in cartes:
            votes[cartes[carte["cm"]]["idExpansion"]][carte["setId"]] += 1
    serie_de = {}
    for extension, compte in votes.items():
        serie, nombre = compte.most_common(1)[0]
        if nombre * 2 >= series[serie]["available"]:
            serie_de[extension] = SERIE.get(serie, serie)

    par_extension = collections.defaultdict(list)
    for produit in scelle["products"]:
        par_extension[produit["idExpansion"]].append(produit)

    lignes, ignores = [], []
    for extension, produits in par_extension.items():
        groupe = serie_de.get(extension) or HORS_SERIE.get(extension)
        if not groupe:
            continue
        prefixe = "" if groupe in GROUPES else prefixe_serie(produits)
        for produit in produits:
            nom = produit["name"].strip()
            if produit["categoryName"] in ("Pokémon Coins", "PCG Set", "Pokémon Lot") or ECARTES.search(nom):
                continue
            court = nom
            if prefixe and nom.startswith(prefixe):
                court = nom[len(prefixe) :].lstrip(":").strip()
            court = re.sub(r"^[^:]*Products: ", "", court)
            resultat = traduire(court, traducteur) or traduire(nom, traducteur)
            if not resultat:
                ignores.append((groupe, nom))
                continue
            genre, francais = resultat
            # Le display des séries françaises : toujours 36 boosters.
            if francais == "Display" and not groupe.startswith("ja-"):
                francais = "Display 36 boosters"
            boosters = nombre_boosters(groupe, genre, francais)
            lignes.append(
                {
                    "id": f"sc-{produit['idProduct']}",
                    "cm": produit["idProduct"],
                    "type": genre,
                    "name": francais,
                    "set": groupe,
                    **({"boosters": boosters} if boosters else {}),
                }
            )

    # Un produit publié reste : des collections y font référence.
    if SORTIE.exists():
        publies = {p["id"]: p for p in json.loads(SORTIE.read_text())["products"]}
        # Les photos sont posées ensuite par photos-scelle.py : ne pas les perdre.
        for ligne in lignes:
            if "tcg" in publies.get(ligne["id"], {}):
                ligne["tcg"] = publies[ligne["id"]]["tcg"]
        connus = {ligne["id"] for ligne in lignes}
        gardes = [p for p in publies.values() if p["id"] not in connus]
        lignes += gardes
        if gardes:
            print(f"{len(gardes)} produits gardés, absents de la liste d'aujourd'hui")

    ordre = ["etb", "display", "booster", "bundle", "coffret", "tin", "minitin", "blister", "kit", "deck"]
    # Dans un même type : le display de 36 avant celui de 18, puis par nom.
    lignes.sort(
        key=lambda p: (
            p["set"],
            ordre.index(p["type"]),
            -p.get("boosters", 0) if p["type"] == "display" else 0,
            p["name"],
            p["cm"],
        )
    )
    # Deux produits au même nom dans une série : on garde les deux, numérotés.
    vus = collections.Counter((p["set"], p["name"]) for p in lignes)
    rang = collections.Counter()
    for ligne in lignes:
        cle = (ligne["set"], ligne["name"])
        if vus[cle] > 1:
            rang[cle] += 1
            if rang[cle] > 1:
                ligne["name"] += f" ({rang[cle]})"

    resultat = {
        "updatedAt": scelle["createdAt"][:10],
        "groups": GROUPES,
        "products": lignes,
    }
    texte = json.dumps(resultat, ensure_ascii=False, separators=(",", ":"))
    SORTIE.write_text(texte.replace('{"id"', '\n{"id"') + "\n")
    print(f"{len(lignes)} produits, {len({p['set'] for p in lignes})} séries ou groupes")
    print(collections.Counter(p["type"] for p in lignes))
    print(f"{len(ignores)} noms non reconnus, laissés de côté")
    if options.ignores:
        for groupe, nom in sorted(ignores):
            print("  ", groupe, "|", nom)


if __name__ == "__main__":
    main()
