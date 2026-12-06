"""Test de deployment/veille-cartes.py sur un faux catalogue (aucun accès
réseau) : rien de nouveau, nouvelle extension et nouvelles cartes TCGdex,
scans Pokécardex absents du catalogue, cartes ignorées, Pokémon Pocket exclu,
codes de sortie."""

import importlib.util
import json
import pathlib
import tempfile

here = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("veille", here / "veille-cartes.py")
veille = importlib.util.module_from_spec(spec)
spec.loader.exec_module(veille)

checks = 0


def check(actual, expected, label):
    global checks
    assert actual == expected, f"{label} : {actual!r} au lieu de {expected!r}"
    checks += 1


root = pathlib.Path(tempfile.mkdtemp())
(root / "catalogue/sets").mkdir(parents=True)
(root / "dist/data").mkdir(parents=True)
(root / "dist/js/catalog").mkdir(parents=True)
veille.ROOT = root
veille.PROMOS = {"mep": "MEP"}

sets_local = {
    "me06": {"id": "me06", "name": "Règne Delta", "cards": [{"id": "me06-001", "localId": "001", "name": "Scarhino"}]},
    "mep": {"id": "mep", "name": "MEP Black Star Promos", "cards": [{"id": "mep-001", "localId": "001", "name": "Pikachu"}]},
}
for sid, data in sets_local.items():
    (root / f"catalogue/sets/{sid}.json").write_text(json.dumps(data))
(root / "dist/js/catalog/images.js").write_text('const imageMap = {\n  me06: "DLR",\n};\n')
(root / "dist/data/catalog.json").write_text(json.dumps({
    "sets": [{"id": "me06", "name": "Règne Delta"}, {"id": "mep", "name": "MEP Black Star Promos"}],
    "cards": [
        {"id": "me06-001", "setId": "me06", "localId": "001"},
        {"id": "me06-002", "setId": "me06", "localId": "002"},
        {"id": "mep-001", "setId": "mep", "localId": "001"},
        {"id": "mep-002", "setId": "mep", "localId": "002"},
    ],
}))
(root / "catalogue/cartes-ignorees.json").write_text("[]")


def fake_tcgdex(extra_set=False, extra_card=False):
    remote = {sid: json.loads(json.dumps(d)) for sid, d in sets_local.items()}
    if extra_card:
        remote["me06"]["cards"].append({"id": "me06-142", "localId": "142", "name": "Kyogre"})
    sets = [{"id": sid} for sid in remote]
    if extra_set:
        remote["me07"] = {"id": "me07", "name": "Nouvelle Extension", "releaseDate": "2027-01-23", "cards": [{"id": "me07-001"}]}
        sets.append({"id": "me07"})
    remote["tcgp-a1"] = {"id": "tcgp-a1", "name": "Pocket", "serie": {"id": "tcgp"}, "cards": []}
    sets.append({"id": "tcgp-a1"})

    def fetch(url):
        if url.endswith("/sets"):
            return sets
        return remote[url.rsplit("/", 1)[1]]

    return fetch


# 1. Rien de nouveau.
check(veille.tcgdex_nouveautes(fake_tcgdex()), ([], []), "TCGdex à jour")
check(veille.pokecardex_nouveautes(lambda code, n: False), [], "Pokécardex à jour")
check(veille.rapport([], [], []), "Rien de nouveau : le catalogue est à jour.", "Rapport vide")

# 2. Nouvelle extension et nouvelle carte chez TCGdex (Pokémon Pocket ignoré).
ext, cartes = veille.tcgdex_nouveautes(fake_tcgdex(extra_set=True, extra_card=True))
check(len(ext), 1, "Une nouvelle extension")
check("Nouvelle Extension" in ext[0] and "me07" in ext[0], True, "Nom et identifiant de l'extension")
check(cartes, ["Règne Delta n° 142 Kyogre (`me06-142`)"], "Nouvelle carte TCGdex")

# 3. Scans Pokécardex : numéro manquant et numéro après le dernier connu.
seen = []


def scans(code, n):
    seen.append((code, n))
    return (code, n) in {("MEP", 5), ("DLR", 30), ("DLR", 32), ("DLR", 33)}


trouvees = veille.pokecardex_nouveautes(scans)
check(len(trouvees), 3, "Trois scans trouvés")
check(any("MEP Black Star Promos n° 5" in t for t in trouvees), True, "Promo manquante")
check(any("/DLR/FR/32.jpg" in t for t in trouvees), True, "Adresse du scan")
check(any("/DLR/FR/33.jpg" in t for t in trouvees), False, "Rien au-delà de la marge")
check(("MEP", 1) in seen or ("MEP", 2) in seen, False, "Cartes connues non redemandées")
check(max(n for c, n in seen if c == "MEP"), 2 + veille.MARGE, "Marge après le dernier numéro")

# 4. Carte écartée volontairement : plus signalée.
(root / "catalogue/cartes-ignorees.json").write_text('["mep-005"]')
check(len(veille.pokecardex_nouveautes(scans)), 2, "Carte ignorée non signalée")

# 5. Codes de sortie du programme.
out = root / "rapport.md"
veille.tcgdex_nouveautes = lambda: ([], [])
veille.pokecardex_nouveautes = lambda: []
check(veille.main(out), 0, "Rien de nouveau : code 0")
veille.pokecardex_nouveautes = lambda: ["MEP n° 5"]
check(veille.main(out), 10, "Nouveautés : code 10")
check("MEP n° 5" in out.read_text(), True, "Rapport écrit")


def panne():
    raise OSError("réseau")


veille.tcgdex_nouveautes = panne
check(veille.main(out), 1, "Source injoignable : code 1")

print(f"PASS: veille des cartes — {checks} contrôles (à jour, nouvelle extension, nouvelle carte, scans manquants, marge, cartes ignorées, Pokémon Pocket exclu, codes de sortie).")
