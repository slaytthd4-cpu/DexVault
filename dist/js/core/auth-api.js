async function authRequest(action, body, csrf) {
  const response = await fetch("/api/auth/" + action, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    headers: body
      ? { "Content-Type": "application/json", "X-CSRF-Token": csrf }
      : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const type = response.headers.get("content-type") || "";
  if (!type.includes("application/json"))
    throw Error("Le service de comptes est momentanément indisponible.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
  return result;
}
