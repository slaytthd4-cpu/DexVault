const { readFile, stat } = require("node:fs/promises");
const zlib = require("node:zlib");
const { promisify } = require("node:util");
const gzip = promisify(zlib.gzip);
const brotli = promisify(zlib.brotliCompress);

// Seul le catalogue public est partagé entre requêtes. Il est envoyé
// compressé : gzip tout de suite, puis Brotli (environ 45 % plus léger pour
// catalog.json) dès que sa compression, plus longue, est prête en arrière-plan.
// Personne n'attend la version Brotli.
function catalogueRoute(file) {
  let cached;
  function prepare(tag) {
    const bytes = readFile(file);
    const entry = { tag, gzip: bytes.then((data) => gzip(data)), br: null };
    entry.gzip.catch(() => {
      if (cached === entry) cached = undefined;
    });
    bytes
      .then((data) =>
        brotli(data, {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length,
          },
        }),
      )
      .then((br) => {
        entry.br = br;
      })
      .catch(() => {});
    return entry;
  }
  return async (req, res, next) => {
    res.vary("Accept-Encoding");
    if (
      req.headers.range ||
      !req.headers["accept-encoding"] ||
      !req.acceptsEncodings("br", "gzip")
    )
      return next();
    const info = await stat(file);
    const tag = `catalog-${info.size}-${info.mtimeMs}`;
    if (cached?.tag !== tag) cached = prepare(tag);
    const entry = cached;
    const encoding =
      entry.br && req.acceptsEncodings("br", "gzip") === "br"
        ? "br"
        : req.acceptsEncodings("gzip")
          ? "gzip"
          : null;
    if (!encoding) return next();
    res
      .set("ETag", `W/"${tag}-${encoding === "br" ? "br" : "gz"}"`)
      .set("Cache-Control", "public, max-age=0, must-revalidate");
    if (req.fresh) return res.status(304).end();
    res
      .type("application/json")
      .set("Content-Encoding", encoding)
      .send(encoding === "br" ? entry.br : await entry.gzip);
  };
}
module.exports = { catalogueRoute };
