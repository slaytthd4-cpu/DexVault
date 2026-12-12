// Écrans de connexion, d'inscription et de mot de passe oublié, au style de la
// maquette DexVault : ‹ rond + titre en haut, champs dans une tuile de verre,
// gros boutons dessous, erreurs dans un bloc rouge, confirmations dans la
// petite fenêtre en haut (#toast) qui disparaît seule.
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
  // Lien d'invitation (« ?ami=pseudo ») : gardé pendant la connexion ou
  // l'inscription, puis rendu à l'appli qui ouvre le profil de ce joueur.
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
  const welcomeHome = home + (home.includes("?") ? "&" : "?") + "bienvenue=1";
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

  const titleElement = document.querySelector("#auth-title");
  const backElement = document.querySelector("#auth-back");
  const content = document.querySelector("#auth-content");
  const pending = "Impossible de joindre DexVault. Réessaie dans un instant.";
  const escape = (text) =>
    String(text).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const invitation = friendInvite
    ? `👥 Connecte-toi ou crée ton compte pour suivre <b>@${friendInvite}</b>.`
    : sharedPost
      ? "Connecte-toi pour ouvrir cette publication."
      : "";
  const inviteBlock = () =>
    invitation && ["login", "register"].includes(mode)
      ? `<p class="auth-invite">${invitation}</p>`
      : "";

  // ---------- Briques communes ----------
  // Haut de l'écran : titre et bouton ‹ (lien, action ou rien).
  function header(title, back) {
    titleElement.textContent = title;
    document.title = title + " · DexVault";
    backElement.hidden = !back;
    backElement.onclick = null;
    if (typeof back === "function") {
      backElement.href = "#";
      backElement.onclick = (event) => {
        event.preventDefault();
        back();
      };
    } else if (back) backElement.href = back;
  }
  const field = (label, input) =>
    `<label class="auth-field"><span>${label}</span>${input}</label>`;
  const check = (name, label, checked = false) =>
    `<label class="auth-check"><input name="${name}" type="checkbox" ${checked ? "checked" : ""}><span class="auth-box" aria-hidden="true"></span><span>${label}</span></label>`;
  function passwordInput(id, label, isNew, value = "") {
    const toggleLabel =
      id === "confirmPassword"
        ? "la confirmation du mot de passe"
        : "le mot de passe";
    return `<div class="auth-field">
      <label for="${id}">${label}</label>
      <div class="password-entry">
        <input id="${id}" name="${id}" type="password" placeholder="••••••••" autocomplete="${isNew ? "new-password" : "current-password"}" maxlength="128" value="${escape(value)}">
        <button class="password-toggle" type="button" aria-controls="${id}" aria-label="Afficher ${toggleLabel}" data-password-label="${toggleLabel}">
          <span class="password-eye" aria-hidden="true"></span>
        </button>
      </div>
    </div>`;
  }
  const errorBlock = '<p id="auth-error" class="auth-error" role="alert"></p>';
  // Écran de message (lien envoyé, trop jeune, accord du parent…).
  function message(emoji, title, text, buttons = "") {
    content.innerHTML = `<div class="auth-message-screen">
      <div class="auth-message">
        <span class="auth-emoji" aria-hidden="true">${emoji}</span>
        <b>${title}</b>
        ${text ? `<span>${text}</span>` : ""}
      </div>
      ${buttons}
    </div>`;
  }
  // Confirmation dans la petite fenêtre en haut, qui disparaît seule.
  let toastTimer;
  function toast(text) {
    const el = document.querySelector("#toast");
    if (!el) return;
    el.innerHTML =
      '<span class="toast-icon" aria-hidden="true">✓</span><span class="toast-text"></span>';
    el.querySelector(".toast-text").textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3000);
  }
  function announceAccountChange() {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("myvault-account");
    channel.postMessage("changed");
    channel.close();
  }
  // Formulaire : bouton occupé pendant l'envoi, erreur en rouge dans la page.
  function bindForm(form, run) {
    const error = form.querySelector("#auth-error");
    const button = form.querySelector('button[type="submit"]');
    bindPasswordToggles(form);
    form.onsubmit = async (event) => {
      event.preventDefault();
      error.textContent = "";
      button.disabled = true;
      try {
        const problem = await run(form);
        if (problem) error.textContent = problem;
      } catch (e) {
        error.textContent = e.message || pending;
      }
      button.disabled = false;
    };
    return error;
  }
  // Connexion ou inscription : si la réponse se perd en route (réseau qui
  // saute), on regarde si le compte est déjà ouvert, sinon on renvoie une
  // fois avec un jeton tout neuf avant d'afficher l'erreur.
  async function sendAccount(action, payload) {
    try {
      return await authRequest(action, payload, session.csrf);
    } catch (e) {
      if (!e.network) throw e;
      await new Promise((done) => setTimeout(done, 1200));
      const fresh = await authRequest("session").catch(() => null);
      if (fresh?.user) return { user: fresh.user };
      if (fresh) session = fresh;
      return authRequest(action, payload, session.csrf);
    }
  }
  const validEmail = (value) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;

  header(
    {
      login: "Se connecter",
      register: "Créer un compte",
      forgot: "Mot de passe oublié",
      reset: "Nouveau mot de passe",
      verify: "Confirmer mon adresse",
      parent: "Accord d’un parent",
      attente: "Plus qu’une étape !",
    }[mode],
    null,
  );

  let session;
  try {
    session = await authRequest("session");
  } catch {
    content.innerHTML = `<p class="auth-error" role="alert">${pending}</p>
      <button class="auth-btn white" type="button" id="auth-retry">Réessayer</button>`;
    content.querySelector("#auth-retry").onclick = () =>
      window.location.reload();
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
  if (mode === "login" && query.get("compte") === "supprime") {
    window.history.replaceState(null, "", window.location.pathname);
    setTimeout(() => toast("Ton compte a bien été supprimé."), 300);
  }
  ({
    login: showLogin,
    forgot: showForgot,
    register: () => registerSteps(session),
    reset: showReset,
    verify: () => showEmailLink("verify"),
    parent: () => showEmailLink("parent"),
  })[mode]();

  // ---------- Se connecter : e-mail ou pseudo ----------
  function showLogin() {
    header("Se connecter", "/");
    content.innerHTML = `${inviteBlock()}<form id="auth-form" method="post" novalidate>
      <div class="auth-card">
        ${field("E-mail ou pseudo", '<input name="email" type="text" placeholder="sacha@exemple.fr" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254">')}
        ${passwordInput("password", "Mot de passe", false)}
        <a class="auth-forgot" href="/connexion?mode=forgot">Mot de passe oublié ?</a>
        ${check("rememberMe", "Rester connecté sur cet appareil")}
      </div>
      ${errorBlock}
      <button class="auth-btn white" type="submit">Se connecter</button>
    </form>
    <a class="auth-switch" href="${withDestination("/inscription")}">Pas encore de compte ? <b>Créer un compte</b></a>`;
    const form = content.querySelector("form");
    bindForm(form, async () => {
      const login = form.elements.email.value.trim();
      const password = form.elements.password.value;
      if (!login) return "Indique ton e-mail ou ton pseudo.";
      if (!login.includes("@") && !/^@?[A-Za-z0-9_]{3,20}$/.test(login))
        return "Vérifie ton pseudo, ou utilise ton e-mail.";
      if (login.includes("@") && !/^@[A-Za-z0-9_]{3,20}$/.test(login)) {
        if (!validEmail(login)) return "Vérifie ton adresse e-mail.";
      }
      if (!password) return "Indique ton mot de passe.";
      await sendAccount("login", {
        email: login,
        password,
        rememberMe: form.elements.rememberMe.checked,
      });
      announceAccountChange();
      window.location.replace(home);
    });
    form.elements.email.focus();
  }

  // ---------- Mot de passe oublié → « Lien envoyé ! » ----------
  function showForgot() {
    header("Mot de passe oublié", withDestination("/connexion"));
    content.innerHTML = `<form id="auth-form" method="post" novalidate>
      <div class="auth-card">
        ${field("Ton e-mail", '<input name="email" type="email" placeholder="sacha@exemple.fr" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254">')}
      </div>
      ${errorBlock}
      <button class="auth-btn white" type="submit">Recevoir un lien</button>
    </form>`;
    const form = content.querySelector("form");
    const error = bindForm(form, async () => {
      const email = form.elements.email.value.trim();
      if (!validEmail(email)) return "Indique ton adresse e-mail.";
      if (!session.emailAvailable)
        return "L’envoi d’e-mails ne marche pas pour le moment. Réessaie plus tard.";
      await authRequest("forgot", { email }, session.csrf);
      message(
        "✉️",
        "Lien envoyé !",
        `Regarde ta boîte mail <b>${escape(email)}</b> pour choisir un nouveau mot de passe.`,
        `<a class="auth-btn white" href="${withDestination("/connexion")}">Retour à la connexion</a>`,
      );
    });
    if (!session.emailAvailable)
      error.textContent =
        "L’envoi d’e-mails ne marche pas pour le moment. Réessaie plus tard.";
    form.elements.email.focus();
  }

  // ---------- Lien d'un e-mail : nouveau mot de passe ----------
  function showReset() {
    header("Nouveau mot de passe", null);
    content.innerHTML = `<form id="auth-form" method="post" novalidate>
      <div class="auth-card">
        ${passwordInput("password", "Mot de passe (8 caractères minimum)", true)}
        ${passwordInput("confirmPassword", "Confirme le mot de passe", true)}
      </div>
      ${errorBlock}
      <button class="auth-btn white" type="submit">Enregistrer</button>
    </form>`;
    const form = content.querySelector("form");
    bindForm(form, async () => {
      const password = form.elements.password.value;
      if ([...password].length < 8)
        return "Choisis un mot de passe d’au moins 8 caractères.";
      if (password !== form.elements.confirmPassword.value)
        return "Les mots de passe ne correspondent pas.";
      await authRequest(
        "reset",
        { token, password, confirmPassword: password },
        session.csrf,
      );
      announceAccountChange();
      message(
        "🔑",
        "Mot de passe changé !",
        "Tu peux te connecter avec ton nouveau mot de passe.",
        '<a class="auth-btn white" href="/connexion">Se connecter</a>',
      );
    });
    form.elements.password.focus();
  }

  // ---------- Liens d'un e-mail : confirmer l'adresse, accord du parent ----------
  function showEmailLink(action) {
    const parent = action === "parent";
    message(
      parent ? "👨‍👩‍👧" : "📬",
      parent ? "Accord d’un parent" : "Confirmer mon adresse",
      "",
      `<form id="auth-form" method="post" novalidate>${errorBlock}
        <button class="auth-btn white" type="submit">${parent ? "Je donne mon accord" : "Confirmer mon adresse"}</button>
      </form>`,
    );
    const form = content.querySelector("form");
    bindForm(form, async () => {
      await authRequest(action, { token }, session.csrf);
      if (parent) {
        header("Merci !", null);
        message("🎉", "Merci !", "Votre accord est bien enregistré.");
        return;
      }
      message(
        "✅",
        "Adresse confirmée !",
        "",
        session.user
          ? '<a class="auth-btn white" href="/">Retour à ma collection</a>'
          : '<a class="auth-btn white" href="/connexion">Se connecter</a>',
      );
    });
  }

  // ---------- Inscription en étapes (maquette validée) ----------
  // 1. date de naissance (13 ans minimum) ; 2. e-mail, mot de passe, e-mail
  // d'un parent avant 15 ans et confidentialité ; 3. pseudo.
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
    const steps = ["naissance", "compte", "pseudo"];
    const progress = (step) => {
      const at = steps.indexOf(step);
      return `<div class="signup-progress" role="progressbar" aria-label="Étape ${at + 1} sur ${steps.length}" aria-valuemin="1" aria-valuemax="${steps.length}" aria-valuenow="${at + 1}">${steps
        .map((_, i) => `<span class="${i <= at ? "on" : ""}"></span>`)
        .join("")}</div>`;
    };
    const digits = (name, label, size, holder) =>
      `<input name="${name}" aria-label="${label}" inputmode="numeric" autocomplete="bday-${name}" maxlength="${size}" pattern="[0-9]*" placeholder="${holder}" value="${info[name] || ""}">`;
    const screens = {
      naissance: {
        fields: () => `<b class="auth-card-title">Ta date de naissance</b>
          <div class="birth-fields">${digits("day", "Jour", 2, "JJ")}${digits("month", "Mois", 2, "MM")}${digits("year", "Année", 4, "AAAA")}</div>`,
        submit:
          '<button class="auth-btn white" type="submit">Continuer</button>',
        after: `<a class="auth-switch" href="${withDestination("/connexion")}">Déjà un compte ? <b>Se connecter</b></a>`,
        next(form) {
          const [day, month, year] = ["day", "month", "year"].map((n) =>
            Number(form.elements[n].value.trim()),
          );
          const age = ageOf(day, month, year);
          if (age === null || String(year).length !== 4)
            return "Indique une date de naissance valide.";
          Object.assign(info, { day, month, year, age });
          if (age < 13) return tooYoung();
          show("compte");
        },
      },
      compte: {
        fields:
          () => `${field("Ton e-mail", `<input name="email" type="email" placeholder="sacha@exemple.fr" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" value="${escape(info.email || "")}">`)}
          ${passwordInput("password", "Mot de passe (8 caractères minimum)", true, info.password)}
          ${passwordInput("confirmPassword", "Confirme le mot de passe", true, info.password)}
          ${
            info.age < 15
              ? `<span class="auth-line" aria-hidden="true"></span>
            <b class="auth-card-title">Accord d’un parent</b>
            <span class="auth-card-text">Tu as moins de 15 ans : un parent doit accepter ton inscription.</span>
            <input name="parentEmail" type="email" aria-label="E-mail d’un parent" placeholder="parent@exemple.fr" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="254" value="${escape(info.parentEmail || "")}">`
              : ""
          }
          ${check("rememberMe", "Rester connecté sur cet appareil", info.rememberMe)}
          ${check("acceptTerms", 'J’accepte la <a href="/confidentialite" target="_blank" rel="noopener">politique de confidentialité</a>', info.acceptTerms)}`,
        submit:
          '<button class="auth-btn white" type="submit">Continuer</button>',
        next(form) {
          const email = form.elements.email.value.trim();
          const password = form.elements.password.value;
          const parentEmail = form.elements.parentEmail?.value.trim() || "";
          if (!validEmail(email)) return "Indique ton adresse e-mail.";
          if ([...password].length < 8)
            return "Choisis un mot de passe d’au moins 8 caractères.";
          if (password !== form.elements.confirmPassword.value)
            return "Les mots de passe ne correspondent pas.";
          if (info.age < 15) {
            if (!validEmail(parentEmail))
              return "Indique l’adresse e-mail d’un parent.";
            if (parentEmail.toLowerCase() === email.toLowerCase())
              return "L’adresse du parent doit être différente de la tienne.";
          }
          if (!form.elements.acceptTerms.checked)
            return "Accepte la politique de confidentialité pour continuer.";
          Object.assign(info, {
            email,
            password,
            parentEmail: info.age < 15 ? parentEmail : "",
            rememberMe: form.elements.rememberMe.checked,
            acceptTerms: true,
          });
          show("pseudo");
        },
      },
      pseudo: {
        fields: () => `<b class="auth-card-title">Choisis ton pseudo</b>
          <div class="handle-field"><span aria-hidden="true">@</span><input name="displayName" aria-label="Ton pseudo" placeholder="sacha_42" autocomplete="nickname" autocapitalize="none" spellcheck="false" maxlength="21" value="${escape(info.displayName || "")}"></div>
          <p class="auth-help" id="pseudo-help">3 à 20 caractères : lettres sans accent, chiffres ou _.</p>`,
        submit:
          '<button class="auth-btn red" type="submit">Créer mon compte</button>',
        async next(form) {
          const value = form.elements.displayName.value
            .trim()
            .replace(/^@/, "");
          if (!/^[A-Za-z0-9_]{3,20}$/.test(value))
            return "3 à 20 caractères : lettres sans accent, chiffres ou _.";
          info.displayName = value;
          const pad = (n) => String(n).padStart(2, "0");
          const result = await sendAccount("register", {
            displayName: value,
            email: info.email,
            password: info.password,
            confirmPassword: info.password,
            rememberMe: info.rememberMe,
            acceptTerms: true,
            birthDate: `${info.year}-${pad(info.month)}-${pad(info.day)}`,
            ...(info.parentEmail ? { parentEmail: info.parentEmail } : {}),
          });
          announceAccountChange();
          if (result.user?.parentPending) {
            const fresh = await authRequest("session");
            waitForParent(fresh, info.parentEmail);
            return;
          }
          // Nouveau compte : l'appli enchaîne sur le premier lancement.
          window.location.replace(welcomeHome);
        },
      },
    };
    function show(step) {
      const at = steps.indexOf(step);
      const screen = screens[step];
      header(
        "Créer un compte",
        at > 0 ? () => show(steps[at - 1]) : withDestination("/"),
      );
      content.innerHTML = `${inviteBlock()}${progress(step)}
        <form id="auth-form" method="post" novalidate data-step="${step}">
          <div class="auth-card">${screen.fields()}</div>
          ${errorBlock}
          ${screen.submit}
        </form>
        ${screen.after || ""}`;
      const form = content.querySelector("form");
      bindForm(form, (f) => screen.next(f));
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
      form.querySelector("input")?.focus();
    }
    function tooYoung() {
      header("Créer un compte", null);
      message(
        "🎂",
        "Encore un peu de patience !",
        "DexVault est ouvert à partir de 13 ans. On t’attend avec plaisir le jour de ton anniversaire !",
        `<a class="auth-btn white" href="${withDestination("/")}">Retour</a>`,
      );
    }
    show("naissance");
  }

  // ---------- Moins de 15 ans : en attente de l'accord du parent ----------
  function waitForParent(current, parentEmail = "") {
    header("Plus qu’une étape !", null);
    titleElement.closest(".auth-top").hidden = true;
    message(
      "👨‍👩‍👧",
      "Plus qu’une étape !",
      `On a envoyé un e-mail à ${parentEmail ? `<b>${escape(parentEmail)}</b>` : "ton parent"}. Ton compte s’active dès que ton parent accepte.`,
      `${errorBlock}
      <button class="auth-btn glass" type="button" id="parent-resend">Renvoyer l’e-mail</button>
      <button class="auth-btn white" type="button" id="parent-check">Mon parent a accepté ✓</button>
      <button type="button" class="auth-switch" id="parent-logout">Se déconnecter</button>`,
    );
    if (parentEmail) setTimeout(() => toast("Compte créé !"), 300);
    const error = content.querySelector("#auth-error");
    content.querySelector("#parent-check").onclick = async () => {
      error.textContent = "";
      try {
        const fresh = await authRequest("session");
        if (fresh.user && !fresh.user.parentPending)
          window.location.replace(welcomeHome);
        else error.textContent = "Ton parent n’a pas encore donné son accord.";
      } catch (e) {
        error.textContent = e.message || pending;
      }
    };
    content.querySelector("#parent-resend").onclick = async (event) => {
      const button = event.currentTarget;
      error.textContent = "";
      button.disabled = true;
      try {
        const result = await authRequest("resend-parent", {}, current.csrf);
        toast(result.message);
      } catch (e) {
        error.textContent = e.message || pending;
      }
      button.disabled = false;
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
