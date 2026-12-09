const { HttpError } = require("./security.cjs");

const MAX_PHOTOS = 2;
const MAX_BYTES = 450_000;
const MAX_DIMENSION = 1_200;
const PREFIX = "data:image/jpeg;base64,";
const FRAMES = new Set([0xc0, 0xc1]); // séquentiel de base ou étendu
const SCAN = 0xda;
const RESTART_INTERVAL = 0xdd;
const EOI = 0xd9;
const TABLES = new Set([0xc4, 0xdb]); // Huffman, quantification
const SOI = Buffer.from([0xff, 0xd8]);

function invalid() {
  return new HttpError(400, "Photo non valide ou trop grande.");
}

// Le navigateur a déjà redessiné la photo dans un canvas. N'accepter que les
// JPEG séquentiels, de dimensions bornées, à un seul balayage. Jeter les
// segments APP (EXIF, XMP, vignettes, profils de couleur) et les commentaires.
// Safari (iPhone) découpe l'image en blocs : intervalle de reprise (DRI) et
// marqueurs de reprise RST0 à RST7 dans les données, à garder.
function stripJpegMetadata(bytes) {
  if (!bytes.subarray(0, 2).equals(SOI)) throw invalid();
  const chunks = [SOI];
  const tables = new Set();
  let componentCount = 0;
  let componentIds;
  let i = 2;
  while (i + 4 <= bytes.length && bytes[i] === 0xff) {
    // Octets de remplissage 0xFF permis avant un marqueur.
    if (bytes[i + 1] === 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    const length = bytes.readUInt16BE(i + 2);
    const end = i + 2 + length;
    if (length < 2 || end > bytes.length) throw invalid();
    if (FRAMES.has(marker)) {
      if (componentCount || length < 8 || bytes[i + 4] !== 8) throw invalid();
      const height = bytes.readUInt16BE(i + 5);
      const width = bytes.readUInt16BE(i + 7);
      componentCount = bytes[i + 9];
      if (
        !width ||
        width > MAX_DIMENSION ||
        !height ||
        height > MAX_DIMENSION ||
        ![1, 3].includes(componentCount) ||
        length !== 8 + 3 * componentCount
      )
        throw invalid();
      componentIds = Array.from(
        { length: componentCount },
        (_, pos) => bytes[i + 10 + 3 * pos],
      );
      if (new Set(componentIds).size !== componentCount) throw invalid();
      chunks.push(bytes.subarray(i, end));
    } else if (marker === RESTART_INTERVAL) {
      if (length !== 4) throw invalid();
      chunks.push(bytes.subarray(i, end));
    } else if (TABLES.has(marker)) {
      if (length < 3) throw invalid();
      tables.add(marker);
      chunks.push(bytes.subarray(i, end));
    } else if (marker === SCAN) {
      if (
        !componentCount ||
        tables.size !== TABLES.size ||
        length !== 6 + 2 * componentCount ||
        bytes[i + 4] !== componentCount ||
        bytes[end - 3] !== 0 ||
        bytes[end - 2] !== 63 ||
        bytes[end - 1] !== 0
      )
        throw invalid();
      const scanIds = Array.from(
        { length: componentCount },
        (_, pos) => bytes[i + 5 + 2 * pos],
      );
      if (
        new Set(scanIds).size !== componentCount ||
        !scanIds.every((id) => componentIds.includes(id))
      )
        throw invalid();
      // FF est échappé par 00 dans les données. Le seul marqueur autorisé
      // après le début du balayage est la fin du JPEG, sans données en plus.
      let pos = end;
      while (pos < bytes.length - 1) {
        if (bytes[pos++] !== 0xff) continue;
        if (bytes[pos] === 0 || (bytes[pos] >= 0xd0 && bytes[pos] <= 0xd7)) {
          pos++;
          continue;
        }
        if (bytes[pos] !== EOI || pos !== bytes.length - 1 || pos <= end + 1)
          throw invalid();
        chunks.push(bytes.subarray(i));
        return Buffer.concat(chunks);
      }
      throw invalid();
    } else if (!((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) {
      throw invalid();
    }
    i = end;
  }
  throw invalid();
}

// max : deux photos pour une publication ou une annonce, trois pour une
// authentification (recto, verso, gros plan).
function readPhotos(values, max = MAX_PHOTOS) {
  if (!Array.isArray(values) || values.length > max)
    throw new HttpError(
      400,
      `Tu peux joindre ${max === 3 ? "trois" : "deux"} photos au plus.`,
    );
  return values.map((value) => {
    if (
      typeof value !== "string" ||
      !value.startsWith(PREFIX) ||
      value.length > PREFIX.length + 4 * Math.ceil(MAX_BYTES / 3)
    )
      throw invalid();
    const data = value.slice(PREFIX.length);
    const bytes = Buffer.from(data, "base64");
    if (bytes.length > MAX_BYTES || bytes.toString("base64") !== data)
      throw invalid();
    return stripJpegMetadata(bytes);
  });
}

function photoPosition(value, max = MAX_PHOTOS) {
  if (!/^[1-9]$/.test(value) || Number(value) > max) throw invalid();
  return Number(value);
}

function sendPhoto(res, bytes) {
  if (!bytes) throw new HttpError(404, "Cette photo n’est plus disponible.");
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  res.type("image/jpeg").set({
    "Cache-Control": "private, no-store",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Length": String(data.length),
  });
  res.end(data);
}

module.exports = { readPhotos, photoPosition, sendPhoto };
