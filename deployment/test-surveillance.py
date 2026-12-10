"""Test de deployment/surveiller.py avec un faux site local (aucun accès
réseau extérieur) : site en bonne santé, base en panne, page cassée, site
éteint, et retentatives avant de conclure à une panne."""

import importlib.util
import json
import pathlib
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

here = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("surveiller", here / "surveiller.py")
surveiller = importlib.util.module_from_spec(spec)
spec.loader.exec_module(surveiller)
surveiller.TIMEOUT = 3

mode = {"value": "ok", "calls": 0}


class FakeSite(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        mode["calls"] += 1
        state = mode["value"]
        if self.path == "/connexion":
            body = b"<title>Connexion - DexVault</title>" if state != "page" else b"Erreur"
            self.send_response(200)
        elif self.path == "/api/auth/session":
            if state == "db" or (state == "flaky" and mode["calls"] < 4):
                self.send_response(503)
                body = b'{"error":"indisponible"}'
            else:
                self.send_response(200)
                body = json.dumps({"user": None, "csrf": "x"}).encode()
        else:
            self.send_response(404)
            body = b""
        self.end_headers()
        self.wfile.write(body)


server = ThreadingHTTPServer(("127.0.0.1", 0), FakeSite)
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_address[1]}"
checks = 0


def expect(state, healthy, contains, attempts=1):
    global checks
    mode.update(value=state, calls=0)
    ok, lines = surveiller.run(base, attempts=attempts, pause=0)
    text = "\n".join(lines)
    assert ok is healthy, f"{state} : {text}"
    assert contains in text, f"{state} : « {contains} » absent de\n{text}"
    checks += 1


expect("ok", True, "serveur et base de données : OK")
expect("db", False, "base de données indisponible")
expect("page", False, "contenu inattendu")
expect("flaky", True, "après 3 essais", attempts=3)
server.shutdown()
expect("ok", False, "pas de réponse")
print(f"PASS: surveillance — {checks} contrôles (site sain, base en panne, page cassée, panne passagère retentée, site éteint).")
