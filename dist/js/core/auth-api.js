// Appels au service de comptes. Une coupure réseau (« Failed to fetch » du
// navigateur, réseau qui saute, bloqueur…) ou une attente trop longue donnent
// un message en français : jamais le texte brut du navigateur.
const AUTH_OFFLINE =
  "Connexion à DexVault impossible. Vérifie ton réseau, puis réessaie.";
const AUTH_SLOW = "DexVault met trop de temps à répondre. Réessaie.";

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
