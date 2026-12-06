(async () => {
  // Arrivée sur la page de connexion : la copie hors ligne d'un compte
  // précédent est effacée.
  try {
    await caches.delete("myvault-account");
  } catch {}
  const params = new URLSearchParams(window.location.hash.slice(1));
  const token = params.get("token");
  const linkAction = params.get("account");
  const fromEmail = token && ["verify", "reset"].includes(linkAction);
  const query = new URLSearchParams(window.location.search);
  const requestedMode = query.get("mode");
  // Lien d'invitation d'un ami (« ?ami=pseudo ») : gardé pendant la connexion
  // ou l'inscription, puis rendu à l'appli qui ouvre Compte avec ce pseudo.
  const invite = (query.get("ami") || "").replace(/^@/, "").toLowerCase();
  const friendInvite = /^[a-z0-9_]{3,20}$/.test(invite) ? invite : "";
  const post = query.get("post") || "";
  const sharedPost = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(post)
    ? post
    : "";
  const withDestination = (path) => {
    if (friendInvite) return `${path}?ami=${friendInvite}`;
    if (!sharedPost) return path;
    return `${path}?${path === "/" ? "vue=communaute&" : ""}post=${sharedPost}`;
  };
  const home = withDestination("/");
  const mode = fromEmail
    ? linkAction
    : window.location.pathname.replace(/\/$/, "") === "/inscription"
      ? "register"
      : requestedMode === "forgot"
        ? "forgot"
        : "login";
  if (fromEmail)
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );

  const labels = {
    login: [
      "Connexion",
      "Connecte-toi pour accéder à ta collection Pokémon.",
      "Se connecter",
    ],
    register: [
      "Créer un compte",
      "Crée ton espace pour gérer ta collection Pokémon.",
      "Créer mon compte",
    ],
    forgot: [
      "Mot de passe oublié",
      "Reçois un lien pour choisir un nouveau mot de passe.",
      "Recevoir le lien",
    ],
    reset: ["Nouveau mot de passe", "", "Enregistrer le mot de passe"],
    verify: ["Confirmer mon adresse", "", "Confirmer mon adresse"],
  };
  const [title, description, submit] = labels[mode];
  const titleElement = document.querySelector("#auth-title");
  const descriptionElement = document.querySelector("#auth-description");
  const content = document.querySelector("#auth-content");
  titleElement.textContent = title;
  descriptionElement.textContent = description;
  descriptionElement.hidden = !description;
  if (mode === "login" && query.get("compte") === "supprime") {
    descriptionElement.textContent =
      "Ton compte et toutes ses données ont bien été supprimés.";
    descriptionElement.hidden = false;
    window.history.replaceState(null, "", window.location.pathname);
  }
  document.title = title + " · DexVault";

  const emailField = ["login", "register", "forgot"].includes(mode);
  const passwordField = ["login", "register", "reset"].includes(mode);
  const newPassword = ["register", "reset"].includes(mode);
  const canRemember = mode === "login" || mode === "register";
  function passwordInput(id, label, isConfirmation = false) {
    const toggleLabel = isConfirmation
      ? "la confirmation du mot de passe"
      : "le mot de passe";
    return `<div class="password-field">
      <label for="${id}">${label}</label>
      <div class="password-entry">
        <input id="${id}" name="${id}" type="password" autocomplete="${newPassword ? "new-password" : "current-password"}" required maxlength="128" ${newPassword ? 'minlength="6" aria-describedby="password-help"' : ""}>
        <button class="password-toggle" type="button" aria-controls="${id}" aria-label="Afficher ${toggleLabel}" data-password-label="${toggleLabel}">
          <span class="password-eye" aria-hidden="true"></span>
        </button>
      </div>
    </div>`;
  }
  const invitation = friendInvite
    ? `👥 Connecte-toi ou crée ton compte pour ajouter <b>@${friendInvite}</b> en ami.`
    : sharedPost
      ? "Connecte-toi pour ouvrir cette publication."
      : "";
  content.innerHTML = `${invitation && (mode === "login" || mode === "register") ? `<p class="auth-invite">${invitation}</p>` : ""}<form id="auth-form" method="post">
    ${mode === "register" ? '<label>Pseudo<input name="displayName" autocomplete="nickname" autocapitalize="none" spellcheck="false" required minlength="3" maxlength="21" pattern="@?[A-Za-z0-9_]{3,20}" title="3 à 20 caractères : lettres sans accent, chiffres ou _"></label><p class="auth-help" id="pseudo-help">3 à 20 caractères : lettres sans accent, chiffres ou _. Unique : c’est avec lui que tes amis te trouveront.</p>' : ""}
    ${emailField ? '<label>Adresse e-mail<input name="email" type="email" autocomplete="username" required maxlength="254"></label>' : ""}
    ${passwordField ? passwordInput("password", "Mot de passe") : ""}
    ${mode === "login" ? '<a class="auth-forgot" id="auth-forgot" href="/connexion?mode=forgot" style="display:none">Mot de passe oublié ?</a>' : ""}
    ${newPassword ? `<p class="auth-help" id="password-help">6 caractères minimum.</p>${passwordInput("confirmPassword", "Confirmer le mot de passe", true)}` : ""}
    ${canRemember ? '<label class="remember-session"><input name="rememberMe" type="checkbox">Rester connecté sur cet appareil</label>' : ""}
    <p id="auth-error" class="auth-error" role="alert"></p>
    <button class="primary" type="submit" disabled>${submit}</button>
  </form>
  <div class="auth-links">
    ${mode === "login" ? `<a class="auth-link" href="${withDestination("/inscription")}">Créer un compte</a>` : `<a class="auth-link" href="${withDestination("/connexion")}">Retour à la connexion</a>`}
  </div>`;
  const form = content.querySelector("form");
  for (const toggle of form.querySelectorAll(".password-toggle")) {
    const input = document.getElementById(toggle.getAttribute("aria-controls"));
    toggle.onclick = () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.classList.toggle("is-visible", show);
      toggle.setAttribute(
        "aria-label",
        (show ? "Masquer " : "Afficher ") + toggle.dataset.passwordLabel,
      );
    };
  }
  // Pseudo : aperçu de l'@pseudo que verront les amis, ou de ce qui ne va pas.
  const pseudo = form.elements.displayName;
  if (pseudo) {
    const help = content.querySelector("#pseudo-help");
    pseudo.oninput = () => {
      const value = pseudo.value.trim().replace(/^@/, "");
      const valid = /^[A-Za-z0-9_]{3,20}$/.test(value);
      help.classList.toggle("bad", !!value && !valid);
      help.textContent = !value
        ? "3 à 20 caractères : lettres sans accent, chiffres ou _. Unique : c’est avec lui que tes amis te trouveront."
        : valid
          ? `Tes amis te trouveront avec @${value.toLowerCase()}.`
          : /\s/.test(value)
            ? "Pas d’espace : utilise _ (par exemple Sacha_42)."
            : /[^A-Za-z0-9_]/.test(value)
              ? "Seulement des lettres sans accent, des chiffres et _."
              : value.length < 3
                ? "Au moins 3 caractères."
                : "20 caractères au maximum.";
    };
  }
  const button = form.querySelector('button[type="submit"]');
  const error = content.querySelector("#auth-error");
  const pending = "Impossible de joindre DexVault. Réessaie dans un instant.";
  let session;
  try {
    session = await authRequest("session");
  } catch {
    error.textContent = pending;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "secondary";
    retry.textContent = "Réessayer";
    retry.onclick = () => window.location.reload();
    button.replaceWith(retry);
    return;
  }
  if (session.user && !fromEmail) {
    window.location.replace(home);
    return;
  }
  const forgot = content.querySelector("#auth-forgot");
  if (forgot && session.emailAvailable) forgot.style.removeProperty("display");
  if (mode === "forgot" && !session.emailAvailable) {
    error.textContent =
      "La récupération par e-mail est actuellement indisponible.";
    return;
  }

  button.disabled = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    if (canRemember) body.rememberMe = form.elements.rememberMe.checked;
    if (fromEmail) body.token = token;
    if (newPassword && body.password !== body.confirmPassword) {
      error.textContent = "Les mots de passe ne correspondent pas.";
      return;
    }
    button.disabled = true;
    error.textContent = "";
    try {
      const result = await authRequest(mode, body, session.csrf);
      if (mode === "login" || mode === "register" || mode === "reset") {
        if (typeof BroadcastChannel !== "undefined") {
          const channel = new BroadcastChannel("myvault-account");
          channel.postMessage("changed");
          channel.close();
        }
      }
      if (mode === "login" || mode === "register") {
        // Nouveau compte : l'appli lance la visite guidée (js/core/tutorial.js).
        if (mode === "register")
          window.location.replace(
            home + (home.includes("?") ? "&" : "?") + "bienvenue=1",
          );
        else window.location.replace(home);
        return;
      }
      descriptionElement.textContent = result.message;
      descriptionElement.hidden = false;
      form.remove();
      if (mode === "verify" && session.user) {
        const link = content.querySelector("a");
        link.href = "/";
        link.textContent = "Retour à ma collection";
      }
    } catch (e) {
      error.textContent = e.message || pending;
      button.disabled = false;
    }
  };
})();
