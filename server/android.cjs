// Lien de confiance entre l'appli Android et dexvault.fr (docs/APPLI-ANDROID.md).
//
// Android ouvre l'appli en plein écran, sans barre d'adresse, seulement si
// https://dexvault.fr/.well-known/assetlinks.json nomme l'appli et l'empreinte
// de son certificat de signature. Ces informations sont publiques : rien de
// secret ici.
const ANDROID_PACKAGE = "fr.dexvault.app";

// Empreintes SHA-256 des certificats qui signent l'appli : la clé d'envoi, puis
// la clé de Google Play (Play Console → Test et publication → Intégrité de
// l'appli → Signature de l'appli). Format « AB:CD:… » (32 paires).
// Liste vide : l'adresse répond 404.
const ANDROID_FINGERPRINTS = [
  // Clé d'envoi, créée le 27 novembre 2026.
  "1A:E9:5F:68:78:CF:B1:8D:31:EA:8C:B5:8A:B0:64:28:30:02:1D:06:0B:91:1B:FE:C5:20:BF:23:FF:F5:6B:A5",
  // Clé de signature Google Play (Play App Signing), relevée le 30 novembre 2026
  // dans Play Console → Intégrité de l'appli.
  "5E:ED:0B:A2:4F:30:DE:FF:EE:AB:77:63:50:D9:5E:B9:74:1C:6D:63:2A:6A:F9:F0:38:9B:48:EB:0F:C1:57:90",
  // Autres certificats de la clé Google Play (« Copier toutes les empreintes de
  // certificat », 1er décembre 2026) : clé en cours et clé précédente.
  "F3:36:9B:5C:C4:F6:9B:B7:23:F1:D1:B3:7E:77:DE:57:E6:5E:F4:3E:BC:42:3A:DA:C9:E0:F8:68:CD:69:93:BC",
  "A7:6A:E7:96:05:79:98:45:AF:AF:84:F1:B9:D4:D6:B8:16:08:8D:0D:1B:F1:06:F0:B8:AA:6A:96:18:B5:E4:86",
];

const FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

function assetLinks({
  packageName = ANDROID_PACKAGE,
  fingerprints = ANDROID_FINGERPRINTS,
} = {}) {
  if (!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/.test(packageName))
    throw Error("Nom d'appli Android invalide.");
  const list = fingerprints.map((f) => String(f).trim().toUpperCase());
  const wrong = list.find((f) => !FINGERPRINT.test(f));
  if (wrong !== undefined) throw Error("Empreinte Android invalide : " + wrong);
  if (!list.length) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: packageName,
        sha256_cert_fingerprints: [...new Set(list)],
      },
    },
  ];
}

module.exports = { assetLinks, ANDROID_PACKAGE };
