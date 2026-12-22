// Appels au service de comptes. Une coupure réseau (« Failed to fetch » du
// navigateur, réseau qui saute, bloqueur…) ou une attente trop longue donnent
// un message en français : jamais le texte brut du navigateur.
const AUTH_OFFLINE =
  "Connexion à DexVault impossible. Vérifie ton réseau, puis réessaie.";
const AUTH_SLOW = "DexVault met trop de temps à répondre. Réessaie.";

// Partout dans l'appli (Fil, Boutique, Marché, messages…) : une demande qui
// ne part pas donne ces mêmes phrases, et plus « Failed to fetch ». Le nom de
// l'erreur d'origine est gardé (TimeoutError, AbortError) pour ceux qui le
// lisent ; `network` dit que c'est le réseau.
if (typeof window !== "undefined" && window.fetch && !window.fetch.french) {
  const send = window.fetch.bind(window);
  window.fetch = async (...request) => {
    try {
      return await send(...request);
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      const error = Error(
        e?.name === "TimeoutError" ? AUTH_SLOW : AUTH_OFFLINE,
        { cause: e },
      );
      error.name = e?.name || "TypeError";
      error.network = true;
      throw error;
    }
  };
  window.fetch.french = true;
}

async function authRequest(action, body, csrf) {
  let response;
  try {
    response = await fetch("/api/auth/" + action, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      headers: body
        ? { "Content-Type": "application/json", "X-CSRF-Token": csrf }
        : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    if (e?.network) throw e;
    const error = Error(e?.name === "TimeoutError" ? AUTH_SLOW : AUTH_OFFLINE);
    error.network = true;
    throw error;
  }
  const type = response.headers.get("content-type") || "";
  if (!type.includes("application/json"))
    throw Error("Le service de comptes est momentanément indisponible.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
  return result;
}
