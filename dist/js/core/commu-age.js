/**
 * Âge à l'entrée de l'Espace Commu (audit du 9 décembre 2026, choix d'Evan).
 * Un compte créé avant l'âge à l'inscription donne sa date de naissance la
 * première fois qu'il entre dans l'Espace Commu, avec les règles de
 * l'inscription : moins de 13 ans, l'Espace Commu reste fermé ; 13 ou 14 ans,
 * il s'ouvre après l'accord d'un parent. La collection reste ouverte à tous.
 * Serveur : POST /api/auth/age et /api/auth/resend-parent-commu ; l'Espace
 * Commu répond 403 tant que Account.user.commuAge n'est pas « ok »
 * (server/http/session.cjs, migrations 038 et 039).
 */
const CommuAge = {
  PAGES: [
    "Communauté",
    "Marché",
    "Messages",
    "Notifications",
    "Conversation",
    "Profil",
  ],
  info: {},

  state() {
    return Account.user?.commuAge || "ok";
  },
  open() {
    return this.state() === "ok";
  },
  blocks(p) {
    return !this.open() && this.PAGES.includes(p);
  },
  // Raccourci vers l'Espace Commu (Partager une carte…) : l'écran d'âge.
  enter() {
    Espace.set("commu");
    visitSection("Communauté");
  },

  view() {
    const state = this.state();
    if (state === "too_young") return this.tooYoung();
    if (state === "parent" && Account.user.parentAsked)
      return this.waitForParent();
    this.form(state === "parent");
  },

  screen(inner) {
    $("#main").innerHTML = `<section class="ca-page">${inner}</section>`;
    const back = $("#main").querySelector("[data-ca-back]");
    if (back)
      back.onclick = () => {
        Espace.set("collection");
        sectionTrail.length = 0;
        go("Accueil");
      };
  },
  message(emoji, title, text, buttons) {
    this.screen(`<div class="ca-message">
        <span class="ca-emoji" aria-hidden="true">${emoji}</span>
        <b>${title}</b>
        <span>${text}</span>
      </div>
      <p class="ca-error" role="alert"></p>
      ${buttons}
      <button type="button" class="ca-btn link" data-ca-back>Retour à ma collection</button>`);
  },

  // Date de naissance (et e-mail d'un parent entre 13 et 14 ans). Seulement
  // l'e-mail quand la date est déjà connue (un joueur qui a eu 13 ans).
  form(parentOnly = false) {
    const info = this.info;
    const digits = (name, label, size, holder) =>
      `<input name="${name}" aria-label="${label}" inputmode="numeric" autocomplete="bday-${name}" maxlength="${size}" pattern="[0-9]*" placeholder="${holder}" value="${info[name] ? String(info[name]).padStart(size === 2 ? 2 : 4, "0") : ""}">`;
    const askParent = parentOnly || (info.age >= 13 && info.age < 15);
    this.screen(`<form class="ca-form" novalidate>
        <div class="ca-message">
          <span class="ca-emoji" aria-hidden="true">${askParent ? "👨‍👩‍👧" : "🎂"}</span>
          <b>${askParent ? "Accord d’un parent" : "Bienvenue dans l’Espace Commu !"}</b>
          <span>${askParent ? "Tu as moins de 15 ans : un parent doit accepter que tu rejoignes l’Espace Commu." : "Avant d’entrer, indique ta date de naissance."}</span>
        </div>
        <div class="ca-card">
          ${
            parentOnly
              ? ""
              : `<b>Ta date de naissance</b>
          <div class="ca-birth">${digits("day", "Jour", 2, "JJ")}${digits("month", "Mois", 2, "MM")}${digits("year", "Année", 4, "AAAA")}</div>`
          }
          ${
            askParent
              ? `<b>E-mail d’un parent</b>
          <input name="parentEmail" type="email" aria-label="E-mail d’un parent" placeholder="parent@exemple.fr" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="254" value="${esc(info.parentEmail || "")}">`
              : ""
          }
        </div>
        <p class="ca-error" role="alert"></p>
        <button type="submit" class="ca-btn white">${askParent ? "Envoyer à mon parent" : "Continuer"}</button>
      </form>
      <button type="button" class="ca-btn link" data-ca-back>Retour à ma collection</button>`);
    const form = $("#main").querySelector(".ca-form");
    const birth = [...form.querySelectorAll(".ca-birth input")];
    birth.forEach((input, i) => {
      input.oninput = () => {
        input.value = input.value.replace(/\D/g, "");
        if (input.value.length === input.maxLength) birth[i + 1]?.focus();
      };
    });
    form.onsubmit = (event) => {
      event.preventDefault();
      this.submit(form, parentOnly);
    };
    form.querySelector("input")?.focus({ preventScroll: true });
  },

  async submit(form, parentOnly) {
    const info = this.info;
    const error = form.querySelector(".ca-error");
    const button = form.querySelector("[type=submit]");
    error.textContent = "";
    if (!parentOnly) {
      const [day, month, year] = ["day", "month", "year"].map((n) =>
        Number(form.elements[n].value.trim()),
      );
      const age = this.ageOf(day, month, year);
      if (age === null || String(year).length !== 4) {
        error.textContent = "Indique une date de naissance valide.";
        return;
      }
      const askedBefore = info.age >= 13 && info.age < 15;
      Object.assign(info, { day, month, year, age });
      // 13 ou 14 ans : l'e-mail du parent est demandé sur le même écran.
      if (age >= 13 && age < 15 && !askedBefore) return this.form(false);
    }
    const parentEmail = form.elements.parentEmail?.value.trim() || "";
    if (form.elements.parentEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) {
        error.textContent = "Indique l’adresse e-mail d’un parent.";
        return;
      }
      info.parentEmail = parentEmail;
    }
    const pad = (n) => String(n).padStart(2, "0");
    button.disabled = true;
    try {
      const result = await authRequest(
        "age",
        {
          ...(parentOnly
            ? {}
            : {
                birthDate: `${info.year}-${pad(info.month)}-${pad(info.day)}`,
              }),
          ...(parentEmail ? { parentEmail } : {}),
        },
        Account.csrf,
      );
      Account.user.commuAge = result.commuAge;
      Account.user.parentAsked = result.commuAge === "parent";
      this.info = {};
      if (result.commuAge === "ok") {
        toast("Bienvenue dans l’Espace Commu !");
        this.start();
      } else this.view();
    } catch (e) {
      error.textContent = e.message || "La demande n’a pas abouti.";
      button.disabled = false;
    }
  },

  tooYoung() {
    this.message(
      "🎂",
      "Encore un peu de patience !",
      "L’Espace Commu est ouvert à partir de 13 ans. Ta collection, elle, t’attend !",
      "",
    );
  },

  waitForParent() {
    this.message(
      "👨‍👩‍👧",
      "Plus qu’une étape !",
      "On a envoyé un e-mail à ton parent. L’Espace Commu s’ouvre dès qu’il accepte.",
      `<button type="button" class="ca-btn glass" data-ca-resend>Renvoyer l’e-mail</button>
      <button type="button" class="ca-btn white" data-ca-check>Mon parent a accepté ✓</button>`,
    );
    const main = $("#main");
    const error = main.querySelector(".ca-error");
    main.querySelector("[data-ca-check]").onclick = async () => {
      error.textContent = "";
      try {
        const fresh = await authRequest("session");
        if (fresh.user?.commuAge === "ok") {
          Account.user.commuAge = "ok";
          toast("Bienvenue dans l’Espace Commu !");
          this.start();
        } else
          error.textContent = "Ton parent n’a pas encore donné son accord.";
      } catch (e) {
        error.textContent = e.message || "La demande n’a pas abouti.";
      }
    };
    main.querySelector("[data-ca-resend]").onclick = async (event) => {
      const button = event.currentTarget;
      error.textContent = "";
      button.disabled = true;
      try {
        const result = await authRequest(
          "resend-parent-commu",
          {},
          Account.csrf,
        );
        toast(result.message);
      } catch (e) {
        error.textContent = e.message || "La demande n’a pas abouti.";
      }
      button.disabled = false;
    };
  },

  // Espace Commu ouvert : messagerie et cloche se mettent à jour, puis la
  // page demandée s'affiche.
  start() {
    if (newNavigation()) {
      Messages.watch();
      Notifications.watch();
    }
    render();
  },

  ageOf(day, month, year) {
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
  },
};
