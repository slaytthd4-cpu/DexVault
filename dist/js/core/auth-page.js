(async () => {
  // Arrivée sur la page de connexion : la copie hors ligne d'un compte
  // précédent est effacée.
  try {
    await caches.delete("myvault-account");
  } catch {}
  const params = new URLSearchParams(window.location.hash.slice(1));
  const token = params.get("token");
  const linkAction = params.get("account");
  const fromEmail = token && ["verify", "reset", "parent"].includes(linkAction);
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
        : requestedMode === "attente"
          ? "attente"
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
    parent: ["Accord d’un parent", "", "Je donne mon accord"],
    attente: ["Plus qu’une étape !", "", ""],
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
        <input id="${id}" name="${id}" type="password" autocomplete="${newPassword ? "new-password" : "current-password"}" required maxlength="128" ${newPassword ? 'minlength="8" aria-describedby="password-help"' : ""}>
        <button class="password-toggle" type="button" aria-controls="${id}" aria-label="Afficher ${toggleLabel}" data-password-label="${toggleLabel}">
          <span class="password-eye" aria-hidden="true"></span>
        </button>
      </div>
    </div>`;
  }
  const invitation = friendInvite
    ? `👥 Connecte-toi ou crée ton compte pour suivre <b>@${friendInvite}</b>.`
    : sharedPost
      ? "Connecte-toi pour ouvrir cette publication."
      : "";
  content.innerHTML = `${invitation && (mode === "login" || mode === "register") ? `<p class="auth-invite">${invitation}</p>` : ""}<form id="auth-form" method="post">
    ${mode === "register" ? '<label>Pseudo<input name="displayName" autocomplete="nickname" autocapitalize="none" spellcheck="false" required minlength="3" maxlength="21" pattern="@?[A-Za-z0-9_]{3,20}" title="3 à 20 caractères : lettres sans accent, chiffres ou _"></label><p class="auth-help" id="pseudo-help">3 à 20 caractères : lettres sans accent, chiffres ou _. Unique : c’est avec lui que les autres joueurs te trouveront.</p>' : ""}
    ${emailField ? '<label>Adresse e-mail<input name="email" type="email" autocomplete="username" required maxlength="254"></label>' : ""}
    ${passwordField ? passwordInput("password", "Mot de passe") : ""}
    ${mode === "login" ? '<a class="auth-forgot" id="auth-forgot" href="/connexion?mode=forgot" style="display:none">Mot de passe oublié ?</a>' : ""}
    ${newPassword ? `<p class="auth-help" id="password-help">8 caractères minimum.</p>${passwordInput("confirmPassword", "Confirmer le mot de passe", true)}` : ""}
    ${canRemember ? '<label class="remember-session"><input name="rememberMe" type="checkbox">Rester connecté sur cet appareil</label>' : ""}
    <p id="auth-error" class="auth-error" role="alert"></p>
    <button class="primary" type="submit" disabled>${submit}</button>
  </form>
  <div class="auth-links">
    ${mode === "login" ? `<a class="auth-link" href="${withDestination("/inscription")}">Créer un compte</a>` : `<a class="auth-link" href="${withDestination("/connexion")}">Retour à la connexion</a>`}
  </div>`;
  const form = content.querySelector("form");
  bindPasswordToggles(form);
  if (form.elements.displayName)
    bindPseudoHelp(
      form.elements.displayName,
      content.querySelector("#pseudo-help"),
    );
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
  if (session.user?.parentPending && !fromEmail) {
    waitForParent(session);
    return;
  }
  if (session.user && !fromEmail) {
    window.location.replace(home);
    return;
  }
  if (mode === "attente") {
    window.location.replace("/connexion");
    return;
  }
  if (mode === "register") {
    registerSteps(session);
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
      if (mode === "parent") {
        titleElement.textContent = "Merci !";
        content.querySelector(".auth-links")?.remove();
      }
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

  // ---------- Inscription en étapes (maquette validée) ----------
  // 1. date de naissance (13 ans minimum) ; 2. e-mail d'un parent avant
  // 15 ans ; 3. e-mail, mot de passe et confidentialité ; 4. pseudo.
  function ageOf(day, month, year) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      !year ||
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    )
      return null;
    const now = new Date();
    if (date > now) return null;
    let age = now.getUTCFullYear() - year;
    const m = now.getUTCMonth() + 1;
    if (m < month || (m === month && now.getUTCDate() < day)) age--;
    return age > 120 ? null : age;
  }
  function registerSteps(session) {
    const info = { rememberMe: false };
    const steps = () =>
      info.age !== undefined && info.age < 15
        ? ["naissance", "parent", "compte", "pseudo"]
        : ["naissance", "compte", "pseudo"];
    const progress = (step) => {
      const list = steps();
      const at = list.indexOf(step);
      return `<div class="signup-progress" role="progressbar" aria-label="Étape ${at + 1} sur ${list.length}" aria-valuemin="1" aria-valuemax="${list.length}" aria-valuenow="${at + 1}">${list
        .map((_, i) => `<span class="${i <= at ? "on" : ""}"></span>`)
        .join("")}</div>`;
    };
    const back = (step) => {
      const list = steps();
      const at = list.indexOf(step);
      return at > 0
        ? `<button type="button" class="auth-link signup-back" data-back="${list[at - 1]}">← Retour</button>`
        : `<a class="auth-link" href="${withDestination("/connexion")}">J’ai déjà un compte</a>`;
    };
    const screens = {
      naissance: {
        title: "Créer un compte",
        description: "Ta date de naissance",
        fields: `<div class="birth-fields">
          <label>Jour<input name="day" inputmode="numeric" autocomplete="bday-day" maxlength="2" pattern="[0-9]*" placeholder="JJ" required value="${info.day || ""}"></label>
          <label>Mois<input name="month" inputmode="numeric" autocomplete="bday-month" maxlength="2" pattern="[0-9]*" placeholder="MM" required value="${info.month || ""}"></label>
          <label>Année<input name="year" inputmode="numeric" autocomplete="bday-year" maxlength="4" pattern="[0-9]*" placeholder="AAAA" required value="${info.year || ""}"></label>
        </div>`,
        submit: "Continuer",
        next(form) {
          const [day, month, year] = ["day", "month", "year"].map((n) =>
            Number(form.elements[n].value.trim()),
          );
          const age = ageOf(day, month, year);
          if (age === null || String(year).length !== 4)
            return "Indique une date de naissance valide.";
          Object.assign(info, { day, month, year, age });
          if (age < 13) return show("trop-jeune");
          show(age < 15 ? "parent" : "compte");
        },
      },
      parent: {
        title: "L’accord d’un parent",
        description:
          "Tu as moins de 15 ans : un parent doit accepter ton inscription. Il recevra un e-mail.",
        fields: `<label>E-mail d’un parent<input name="parentEmail" type="email" autocomplete="off" required maxlength="254" value="${info.parentEmail || ""}"></label>`,
        submit: "Continuer",
        next(form) {
          const value = form.elements.parentEmail.value.trim();
          if (!form.elements.parentEmail.checkValidity() || !value)
            return "Indique l’adresse e-mail d’un parent.";
          info.parentEmail = value;
          show("compte");
        },
      },
      compte: {
        title: "Créer un compte",
        description: "",
        fields: `<label>Adresse e-mail<input name="email" type="email" autocomplete="username" required maxlength="254" value="${info.email || ""}"></label>
          ${passwordInput("password", "Mot de passe")}
          <p class="auth-help" id="password-help">8 caractères minimum.</p>
          ${passwordInput("confirmPassword", "Confirmer le mot de passe", true)}
          <label class="remember-session"><input name="rememberMe" type="checkbox" ${info.rememberMe ? "checked" : ""}>Rester connecté sur cet appareil</label>
          <label class="remember-session signup-terms"><input name="acceptTerms" type="checkbox" ${info.acceptTerms ? "checked" : ""}>J’accepte la <a href="/confidentialite" target="_blank" rel="noopener">politique de confidentialité</a></label>`,
        submit: "Continuer",
        next(form) {
          const email = form.elements.email.value.trim();
          const password = form.elements.password.value;
          if (!email || !form.elements.email.checkValidity())
            return "Indique ton adresse e-mail.";
          if (
            info.parentEmail &&
            email.toLowerCase() === info.parentEmail.toLowerCase()
          )
            return "L’adresse du parent doit être différente de la tienne.";
          if ([...password].length < 8)
            return "Choisis un mot de passe d’au moins 8 caractères.";
          if (password !== form.elements.confirmPassword.value)
            return "Les mots de passe ne correspondent pas.";
          if (!form.elements.acceptTerms.checked)
            return "Accepte la politique de confidentialité pour continuer.";
          Object.assign(info, {
            email,
            password,
            rememberMe: form.elements.rememberMe.checked,
            acceptTerms: true,
          });
          show("pseudo");
        },
      },
      pseudo: {
        title: "Choisis ton pseudo",
        description: "",
        fields: `<div class="handle-field"><span aria-hidden="true">@</span><input name="displayName" aria-label="Ton pseudo" autocomplete="nickname" autocapitalize="none" spellcheck="false" required minlength="3" maxlength="21" value="${info.displayName || ""}"></div>
          <p class="auth-help" id="pseudo-help">3 à 20 caractères : lettres sans accent, chiffres ou _.</p>`,
        submit: "Créer mon compte",
        async next(form, button) {
          const value = form.elements.displayName.value
            .trim()
            .replace(/^@/, "");
          if (!/^[A-Za-z0-9_]{3,20}$/.test(value))
            return "3 à 20 caractères : lettres sans accent, chiffres ou _.";
          info.displayName = value;
          const pad = (n) => String(n).padStart(2, "0");
          const body = {
            displayName: value,
            email: info.email,
            password: info.password,
            confirmPassword: info.password,
            rememberMe: info.rememberMe,
            acceptTerms: true,
            birthDate: `${info.year}-${pad(info.month)}-${pad(info.day)}`,
            ...(info.parentEmail ? { parentEmail: info.parentEmail } : {}),
          };
          button.disabled = true;
          const result = await authRequest("register", body, session.csrf);
          if (typeof BroadcastChannel !== "undefined") {
            const channel = new BroadcastChannel("myvault-account");
            channel.postMessage("changed");
            channel.close();
          }
          if (result.user?.parentPending) {
            const fresh = await authRequest("session");
            waitForParent(fresh, true);
            return;
          }
          // Nouveau compte : l'appli enchaîne sur le premier lancement.
          window.location.replace(
            home + (home.includes("?") ? "&" : "?") + "bienvenue=1",
          );
        },
      },
    };
    function show(step) {
      if (step === "trop-jeune") {
        titleElement.textContent = "Encore un peu de patience !";
        descriptionElement.textContent =
          "Il faut avoir au moins 13 ans pour créer un compte DexVault. On t’attend avec plaisir !";
        descriptionElement.hidden = false;
        content.innerHTML = `<div class="auth-links"><a class="auth-link" href="${withDestination("/connexion")}">Retour à la connexion</a></div>`;
        return;
      }
      const screen = screens[step];
      titleElement.textContent = screen.title;
      descriptionElement.textContent = screen.description;
      descriptionElement.hidden = !screen.description;
      content.innerHTML = `${invitation ? `<p class="auth-invite">${invitation}</p>` : ""}${progress(step)}
        <form id="auth-form" method="post" novalidate data-step="${step}">
          ${screen.fields}
          <p id="auth-error" class="auth-error" role="alert"></p>
          <button class="primary" type="submit">${screen.submit}</button>
        </form>
        <div class="auth-links">${back(step)}</div>`;
      const form = content.querySelector("form");
      const error = content.querySelector("#auth-error");
      const button = form.querySelector('button[type="submit"]');
      bindPasswordToggles(form);
      const pseudoInput = form.elements.displayName;
      if (pseudoInput)
        bindPseudoHelp(pseudoInput, content.querySelector("#pseudo-help"));
      // Date : passe tout seul au champ suivant.
      const birth = [...form.querySelectorAll(".birth-fields input")];
      birth.forEach((input, i) => {
        input.oninput = () => {
          input.value = input.value.replace(/\D/g, "");
          if (input.value.length === input.maxLength) birth[i + 1]?.focus();
        };
      });
      content
        .querySelector("[data-back]")
        ?.addEventListener("click", (e) => show(e.currentTarget.dataset.back));
      form.onsubmit = async (event) => {
        event.preventDefault();
        error.textContent = "";
        try {
          const problem = await screen.next(form, button);
          if (problem) error.textContent = problem;
        } catch (e) {
          error.textContent = e.message || pending;
          button.disabled = false;
        }
      };
      form.querySelector("input")?.focus();
    }
    show("naissance");
  }

  // ---------- Moins de 15 ans : en attente de l'accord du parent ----------
  function waitForParent(current, justSent = false) {
    titleElement.textContent = "Plus qu’une étape !";
    descriptionElement.textContent =
      "Ton parent a reçu un e-mail. Dès qu’il aura donné son accord, ton compte sera prêt.";
    descriptionElement.hidden = false;
    document.title = "Plus qu’une étape ! · DexVault";
    content.innerHTML = `<div class="parent-wait">
      <p class="auth-success" role="status" ${justSent ? "" : "hidden"}>Compte créé ✓</p>
      <button class="primary" type="button" id="parent-check">C’est fait, continuer</button>
      <button class="secondary" type="button" id="parent-resend">Renvoyer l’e-mail</button>
      <p id="auth-error" class="auth-error" role="alert"></p>
      <div class="auth-links"><button type="button" class="auth-link" id="parent-logout">Se déconnecter</button></div>
    </div>`;
    const error = content.querySelector("#auth-error");
    content.querySelector("#parent-check").onclick = async () => {
      error.textContent = "";
      try {
        const fresh = await authRequest("session");
        if (fresh.user && !fresh.user.parentPending)
          window.location.replace(
            home + (home.includes("?") ? "&" : "?") + "bienvenue=1",
          );
        else error.textContent = "Ton parent n’a pas encore donné son accord.";
      } catch (e) {
        error.textContent = e.message || pending;
      }
    };
    content.querySelector("#parent-resend").onclick = async (event) => {
      error.textContent = "";
      event.currentTarget.disabled = true;
      try {
        const result = await authRequest("resend-parent", {}, current.csrf);
        error.textContent = "";
        content.querySelector(".auth-success").textContent = result.message;
        content.querySelector(".auth-success").hidden = false;
      } catch (e) {
        error.textContent = e.message || pending;
      }
      event.currentTarget.disabled = false;
    };
    content.querySelector("#parent-logout").onclick = async () => {
      try {
        await authRequest("logout", {}, current.csrf);
      } catch {}
      window.location.replace("/connexion");
    };
  }

  function bindPasswordToggles(form) {
    for (const toggle of form.querySelectorAll(".password-toggle")) {
      const input = document.getElementById(
        toggle.getAttribute("aria-controls"),
      );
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
  }
  // Pseudo : aperçu de l'@pseudo, ou de ce qui ne va pas.
  function bindPseudoHelp(pseudo, help) {
    const rule = "3 à 20 caractères : lettres sans accent, chiffres ou _.";
    pseudo.oninput = () => {
      const value = pseudo.value.trim().replace(/^@/, "");
      const valid = /^[A-Za-z0-9_]{3,20}$/.test(value);
      help.classList.toggle("bad", !!value && !valid);
      help.textContent = !value
        ? rule
        : valid
          ? `@${value.toLowerCase()}`
          : /\s/.test(value)
            ? "Pas d’espace : utilise _ (par exemple Sacha_42)."
            : /[^A-Za-z0-9_]/.test(value)
              ? "Seulement des lettres sans accent, des chiffres et _."
              : value.length < 3
                ? "Au moins 3 caractères."
                : "20 caractères au maximum.";
    };
  }
})();
