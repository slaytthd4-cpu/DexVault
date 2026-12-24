const imageMap = {
  me01: "MEG",
  me02: "PFL",
  "me02.5": "ASC",
  me03: "POR",
  me04: "CRI",
  me05: "PBL",
  me06: "DLR",
  "sv03.5": "MEW",
  sv04: "PAR",
  "sv04.5": "PAF",
  sv05: "TEF",
  sv06: "TWM",
  "sv06.5": "SFA",
  sv07: "SCR",
  sv08: "SSP",
  "sv08.5": "PRE",
  sv09: "JTG",
  sv10: "DRI",
  "sv10.5w": "WHT",
  "sv10.5b": "BLK",
};
// Image sans secours d'une carte : TCGdex, TCGplayer pour les cartes japonaises
// qui ont un numéro « tcg », sinon son scan Pokécardex. Vide si elle n'a rien.
function cardImage(c, high = false) {
  if (!c || c.imageUnavailable) return "";
  if (c.image) return c.image + (high ? "/high.webp" : "/low.webp");
  if (c.tcg)
    return `https://tcgplayer-cdn.tcgplayer.com/product/${c.tcg}_in_${high ? "1000x1000" : "400x400"}.jpg`;
  return c.scanUrl || "";
}
function imageSources(c, high = false) {
  const list = [];
  if (c.imageUnavailable) return list;
  if (c.scanUrl) list.push(c.scanUrl);
  const code = imageMap[c.setId];
  if (!c.scanUrl && code && /^\d+$/.test(c.localId))
    list.push(
      `https://pokecardex-scans.b-cdn.net/sets/${code}/FR/${Number(c.localId)}.jpg?class=hd`,
    );
  const image = cardImage(c, high);
  if (image && !list.includes(image)) list.push(image);
  return list;
}
// Petites vignettes (grilles, classeurs, listes) : toujours la petite image
// de TCGdex (245 px, ~20 Ko), pour toutes les cartes. Le scan haute
// définition, bien plus lourd, reste pour les vues en grand (high = true)
// et sert de secours si la petite image manque.
function art(c, high = false) {
  if (!high && c.image && !c.imageUnavailable) {
    const low = c.image + "/low.webp";
    // Secours : le scan Pokécardex, sinon la grande image TCGdex (la petite
    // manque pour quelques cartes, par exemple Phanpy sv08-102).
    const fallback =
      imageSources(c).find((u) => !u.startsWith(c.image)) ||
      c.image + "/high.webp";
    return `<div class="cardart"><img src="${esc(low)}" data-fallback="${esc(fallback)}" loading="lazy" decoding="async" alt="${esc(c.name)} — ${esc(c.localId)}" referrerpolicy="no-referrer"><span class="missing-art" hidden>◈<small>Visuel indisponible</small></span></div>`;
  }
  const sources = imageSources(c, high);
  return `<div class="cardart">${sources.length ? `<img src="${esc(sources[0])}" data-fallback="${esc(sources[1] || "")}" loading="${high ? "eager" : "lazy"}" decoding="async" alt="${esc(c.name)} — ${esc(c.localId)}" referrerpolicy="no-referrer">` : ""}<span class="missing-art" ${sources.length ? "hidden" : ""}>◈<small>Visuel indisponible</small></span></div>`;
}

// Images qui ne se chargent pas (sans code « onerror » dans la page, interdit
// par la règle de sécurité du site) : « remove » les retire, « fallback »
// les cache et montre l'élément suivant (le code de l'extension, par exemple).
document.addEventListener(
  "error",
  (event) => {
    const action = event.target?.dataset?.onError;
    if (action === "remove") event.target.remove();
    else if (action === "fallback") {
      event.target.hidden = true;
      if (event.target.nextElementSibling)
        event.target.nextElementSibling.hidden = false;
    }
  },
  true,
);

document.addEventListener(
  "error",
  (event) => {
    const img = event.target;
    if (
      !(img instanceof HTMLImageElement) ||
      !img.matches(".cardart img[data-fallback]")
    )
      return;
    if (img.dataset.fallback) {
      const fallback = img.dataset.fallback;
      img.dataset.fallback = "";
      img.removeAttribute("srcset");
      img.src = fallback;
    } else {
      img.hidden = true;
      const placeholder = img.nextElementSibling;
      if (placeholder) placeholder.hidden = false;
    }
  },
  true,
);
