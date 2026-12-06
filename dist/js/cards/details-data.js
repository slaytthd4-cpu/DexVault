const detailCache = new Map();
const variantLabels = new Map([
  ["normal", "Normale"],
  ["holo", "Holographique"],
  ["reverse", "Reverse"],
  ["firstEdition", "Première édition"],
  ["wPromo", "Promo W"],
]);

async function fetchCardDetails(card, timeout) {
  const cached = card.localDetails || detailCache.get(card.id);
  if (cached) return cached;
  const response = await fetch(
    "https://api.tcgdex.net/v2/fr/cards/" + encodeURIComponent(card.id),
    { signal: AbortSignal.timeout(timeout) },
  );
  if (!response.ok) throw Error("Détails de la carte indisponibles.");
  const details = await response.json();
  detailCache.set(card.id, details);
  return details;
}

function cardVariantLabels(details) {
  return Object.entries(details.variants || {})
    .filter(([key, available]) => available && variantLabels.has(key))
    .map(([key]) => variantLabels.get(key));
}

async function variantOptions(select, c, selected = "non précisée") {
  const generic = ["non précisée", "Normale", "Holographique", "Reverse"];
  const options = [...new Set([selected, ...generic])];
  select.innerHTML = options
    .map(
      (v) =>
        `<option ${v === selected ? "selected" : ""} value="${esc(v)}">${esc(v === "non précisée" ? "Non précisée" : v)}</option>`,
    )
    .join("");
  try {
    const details = await fetchCardDetails(c, 10000);
    if (!select.isConnected) return;
    const existing = new Set([...select.options].map((option) => option.value));
    for (const label of cardVariantLabels(details)) {
      if (!existing.has(label)) select.add(new Option(label, label));
    }
  } catch {}
}
