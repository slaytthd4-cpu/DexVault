// Ces motifs couvrent les coordonnées et adresses écrites sous leur forme
// habituelle. Les noms, descriptions et posts restent affichés comme du texte.
const LINK =
  /(?:[a-z][a-z0-9+.-]*:\/\/|\b(?:https?|ftp):\s*\/|www\.|\b[a-z0-9-]+\.(?:[a-z]{2}|com|net|org|biz|xyz|shop|link|online|store|app|dev|info|social|pro|live|chat)\b)/i;
const EMAIL = /[\p{L}\p{N}_.+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u;
const PHONE =
  /(?:^|[^\p{L}\p{N}])(?:(?:\+|00)\d(?:[\s().-]*\d){7,14}|(?:\(\d{1,4}\)|\d)[\d\s().-]*(?:\d))(?!\d)/gu;

function containsLink(value) {
  return LINK.test(value.normalize("NFKC"));
}

function containsContact(value) {
  const normalized = value.normalize("NFKC");
  if (LINK.test(normalized) || EMAIL.test(normalized)) return true;
  return Array.from(normalized.matchAll(PHONE)).some(([match]) => {
    const digits = match.replace(/\D/g, "");
    const international = match.includes("+") || digits.startsWith("00");
    return digits.length >= (international ? 8 : 10);
  });
}

function communityName(name, handle) {
  return name && !containsContact(name) ? name : handle || "Collectionneur";
}

module.exports = { containsLink, containsContact, communityName };
