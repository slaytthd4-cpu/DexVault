// Compression des fichiers texte du site (code, styles, pages, images SVG…)
// avant l'envoi, avec les outils intégrés à Node.js (aucune dépendance) :
// Brotli si le navigateur l'accepte, sinon gzip. Chaque fichier est compressé
// une seule fois puis gardé en mémoire tant qu'il ne change pas sur le disque.
//
// Seuls les fichiers que express.static servirait sont concernés : chemin
// resté dans dist/, aucun dossier ou fichier caché (« . »). Tout autre cas
// (fichier absent, demande partielle « Range », petit fichier, image déjà
// compressée…) passe simplement à express.static, comme avant.
const path = require("node:path");
const { stat, readFile } = require("node:fs/promises");
const zlib = require("node:zlib");
const { promisify } = require("node:util");
const gzip = promisify(zlib.gzip);
const brotli = promisify(zlib.brotliCompress);

const TYPES = new Set([
  ".js",
  ".css",
  ".html",
  ".svg",
  ".json",
  ".webmanifest",
  ".txt",
  ".xml",
]);
const MIN_SIZE = 1024; // en dessous, la compression ne vaut pas la peine
const MAX_ENTRIES = 400;

function staticCompression(root) {
  const base = path.resolve(root);
  const cache = new Map();

  async function compressed(file, info) {
    const key = `${info.size}-${Math.trunc(info.mtimeMs)}`;
    const known = cache.get(file);
    if (known?.key === key) return known;
    const entry = { key, versions: null };
    entry.versions = readFile(file).then(async (data) => {
      // Brotli au plus fort pour les fichiers courants ; plus léger pour les
      // gros (catalogue, bibliothèque du scanner) : la première
      // compression reste sous quelques dixièmes de seconde.
      const quality = data.length > 500000 ? 5 : data.length > 100000 ? 9 : 11;
      const [br, gz] = await Promise.all([
        brotli(data, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: quality,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length,
          },
        }),
        gzip(data, { level: 9 }),
      ]);
      return { br, gzip: gz, size: data.length };
    });
    entry.versions.catch(() => {
      if (cache.get(file) === entry) cache.delete(file);
    });
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(file, entry);
    return entry;
  }

  return async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (req.headers.range || !req.headers["accept-encoding"]) return next();
    const ext = path.extname(req.path).toLowerCase();
    if (!TYPES.has(ext)) return next();
    const encoding = req.acceptsEncodings("br", "gzip", "identity");
    if (encoding !== "br" && encoding !== "gzip") return next();
    let relative;
    try {
      relative = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    if (
      relative.includes("\0") ||
      relative.split(/[\\/]/).some((part) => part.startsWith("."))
    )
      return next();
    const file = path.join(base, relative);
    if (!file.startsWith(base + path.sep)) return next();
    let info;
    try {
      info = await stat(file);
    } catch {
      return next();
    }
    if (!info.isFile() || info.size < MIN_SIZE) return next();
    const entry = await compressed(file, info);
    let versions;
    try {
      versions = await entry.versions;
    } catch {
      return next();
    }
    res.vary("Accept-Encoding");
    res.set("ETag", `W/"${entry.key}-${encoding}"`);
    res.set("Last-Modified", info.mtime.toUTCString());
    if (req.fresh) return res.status(304).end();
    res.type(ext).set("Content-Encoding", encoding).send(versions[encoding]);
  };
}

module.exports = { staticCompression };
