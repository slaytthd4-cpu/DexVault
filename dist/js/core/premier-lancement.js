/**
 * Premier lancement (maquette validée) : juste après la création du compte,
 * avant l'écran à deux portes. Une étape par écran, toutes obligatoires sauf
 * « Des dresseurs à suivre » : photo de profil, bio, décor du profil, joueurs
 * à suivre, règles. Le pseudo est déjà choisi à l'inscription ; un ancien
 * compte qui n'en a pas le choisit en premier (sinon l'enregistrement échoue).
 * Le profil est enregistré d'un coup à la fin (/api/players/settings), puis
 * les abonnements (/api/players/follow). Tant qu'il n'est pas fini, il revient
 * à la prochaine ouverture (marque dans les préférences de l'appareil).
 */
const PREMIER_LANCEMENT_CLE = "premierLancement";
const PREMIER_LANCEMENT_POKEMON = [
  "Pikachu",
  "Évoli",
  "Lucario",
  "Dracaufeu",
  "Mew",
  "Rayquaza",
  "Gardevoir",
  "Ronflex",
  "Mentali",
];
// Noms des décors (20/12/2026, demande d'Evan) : des lieux, plus les noms
// des pages de l'appli.
const PREMIER_LANCEMENT_DECORS = {
  jardin: "Jardin fleuri",
  hall: "Grand hall",
  catalogue: "Rayon des boosters",
  badges: "Salle des trophées",
  classeurs: "Coin des classeurs",
  souhaits: "Mur des souhaits",
  statistiques: "Vitrine des starters",
  "compte-salon": "Salon cosy",
  illustrateurs: "Atelier de dessin",
  doubles: "Comptoir d’échange",
};
const PREMIER_LANCEMENT_REGLES = [
  [
    "🤝",
    "Respecte les autres",
    "Pas d’insultes, de moqueries ni de harcèlement.",
  ],
  [
    "🛡️",
    "Échanges honnêtes",
    "Montre de vraies photos de tes cartes et tiens tes promesses.",
  ],
  [
    "🔗",
    "Pas de liens ni de coordonnées",
    "Les liens, numéros et e-mails sont bloqués pour te protéger.",
  ],
  [
    "⚑",
    "Signale ce qui ne va pas",
    "L’équipe DexVault vérifie chaque signalement.",
  ],
];
const PREMIER_LANCEMENT_BIO = 150;

const PremierLancement = {
  root: null,
  after: null,
  step: 0,
  data: null,
  players: null,
  saving: false,

  // Nouveau compte (?bienvenue=1) ou premier lancement pas terminé.
  wanted() {
    if (!Account.user || !newNavigation()) return false;
    if (Tutorial.pending) return true;
    return DisplayPreferences.read()[PREMIER_LANCEMENT_CLE] === Account.user.id;
  },

  steps() {
    const d = this.data;
    return [
      ...(d.askHandle
        ? [
            {
              key: "pseudo",
              kicker: "PROFIL",
              title: "Ton pseudo",
              sub: "C’est ton nom dans l’Espace Commu.",
              ok: /^@?[A-Za-z0-9_]{3,20}$/.test(d.handle.trim()),
              hint: "3 à 20 lettres, chiffres ou _, sans accent ni espace.",
              draw: () => this.drawHandle(),
            },
          ]
        : []),
      {
        key: "photo",
        kicker: "PROFIL",
        title: "Ta photo de profil",
        sub: "Une photo de ta galerie, ou une carte qui te représente.",
        ok: !!d.avatar,
        hint: "Choisis une photo pour continuer.",
        draw: () => this.drawPhoto(),
      },
      {
        key: "bio",
        kicker: "PROFIL",
        title: "Présente-toi",
        sub: "Quelques mots sur toi et ta collection.",
        ok: d.bio.trim().length > 0,
        hint: "Écris ta bio pour continuer.",
        draw: () => this.drawBio(),
      },
      {
        key: "decor",
        kicker: "TON ESPACE",
        title: "Ton thème",
        sub: "Ce thème habille ton appli et ton profil. Tu pourras le modifier dans Personnaliser.",
        ok: !!d.banner,
        hint: "Choisis un thème pour continuer.",
        draw: () => this.drawDecors(),
      },
      {
        key: "joueurs",
        kicker: "TES ABONNEMENTS",
        title: "Des dresseurs à suivre",
        sub: "Suis des joueurs pour remplir ton fil.",
        ok: true,
        hint: "",
        draw: () => this.drawPlayers(),
      },
      {
        key: "regles",
        kicker: "LES RÈGLES",
        title: "Les règles de DexVault",
        sub: "Pour que tout le monde se sente bien ici.",
        ok: d.rules,
        hint: "Accepte les règles pour entrer.",
        draw: () => this.drawRules(),
      },
    ];
  },

  async open(after = null) {
    this.after = after;
    Tutorial.pending = false;
    // Navigation privée : le navigateur peut refuser, il ne reviendra pas.
    DisplayPreferences.set(PREMIER_LANCEMENT_CLE, Account.user.id);
    const mine = Players.mine || (await Players.loadMine().catch(() => null));
    const handle = mine?.handle || PlayerProfile.data?.handle || "";
    this.data = {
      askHandle: !handle,
      handle: handle || suggestedHandle(Account.user.displayName || ""),
      avatar: mine?.avatarCardId || PlayerProfile.data?.avatarCardId || null,
      photo: null,
      bio: mine?.bio || "",
      banner: null,
      follows: new Set(),
      rules: false,
      search: "",
    };
    this.step = 0;
    this.players = null;
    const root = document.createElement("div");
    root.id = "premier-lancement";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", "pl-title");
    root.tabIndex = -1;
    document.body.append(root);
    document.body.classList.add("premier-lancement-ouvert");
    this.root = root;
    this.draw();
  },

  close() {
    this.root?.remove();
    this.root = null;
    document.body.classList.remove("premier-lancement-ouvert");
  },

  draw(focus = true) {
    const root = this.root;
    if (!root) return;
    const steps = this.steps();
    const current = steps[this.step];
    const last = this.step === steps.length - 1;
    const label = last
      ? "Valider mon profil"
      : current.key === "joueurs" && !this.data.follows.size
        ? "Passer"
        : "Suivant";
    const decorShown = steps.findIndex((s) => s.key === "decor");
    root.dataset.decor = this.step >= decorShown ? this.data.banner || "" : "";
    root.innerHTML = `
      <div class="pl-tete">
        <button type="button" class="pl-retour" aria-label="Étape précédente" ${this.step ? "" : "hidden"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
        <div class="pl-barres" aria-hidden="true">${steps.map((_, i) => `<span class="${i <= this.step ? "faite" : ""}"></span>`).join("")}</div>
        <span class="pl-compte">${this.step + 1} / ${steps.length}</span>
      </div>
      <div class="pl-carte">
        <div class="pl-titres">
          <span class="pl-kicker">${current.kicker}</span>
          <h2 id="pl-title" tabindex="-1">${current.title}</h2>
          <span class="pl-sous-titre">${current.sub}</span>
        </div>
        <div class="pl-contenu"></div>
      </div>
      <p class="pl-erreur" role="alert"></p>
      <button type="button" class="pl-suivant" aria-disabled="${!current.ok}">${label}</button>`;
    current.draw();
    root.querySelector(".pl-retour").onclick = () => {
      this.step = Math.max(0, this.step - 1);
      this.draw();
    };
    root.querySelector(".pl-suivant").onclick = () => this.next();
    if (focus) root.querySelector("#pl-title").focus({ preventScroll: true });
  },

  // Remet à jour le bouton du bas sans redessiner l'étape (saisie en cours).
  refresh() {
    const current = this.steps()[this.step];
    const button = this.root.querySelector(".pl-suivant");
    button.setAttribute("aria-disabled", String(!current.ok));
    if (current.key === "joueurs")
      button.textContent = this.data.follows.size ? "Suivant" : "Passer";
    if (current.ok) this.error("");
  },

  error(text) {
    const el = this.root?.querySelector(".pl-erreur");
    if (el) el.textContent = text;
  },

  next() {
    if (this.saving) return;
    const steps = this.steps();
    const current = steps[this.step];
    if (!current.ok) return this.error(current.hint);
    if (this.step === steps.length - 1) return this.save();
    this.step += 1;
    this.draw();
  },

  contenu() {
    return this.root.querySelector(".pl-contenu");
  },

  // Ancien compte sans pseudo : il le choisit avant tout le reste.
  drawHandle() {
    const box = this.contenu();
    box.innerHTML = `<label class="pl-recherche pl-pseudo"><span class="pl-cache">Ton pseudo</span><span class="pl-arobase" aria-hidden="true">@</span><input maxlength="21" autocapitalize="none" autocomplete="off" spellcheck="false" value="${esc(this.data.handle)}"></label>`;
    const input = box.querySelector("input");
    input.oninput = () => {
      this.data.handle = input.value;
      this.refresh();
    };
  },

  // Étape 1 : une photo de la galerie (comme dans Modifier mon profil), ou
  // l'illustration d'une carte du catalogue.
  avatarImage(high = true) {
    const avatar = this.data.avatar;
    if (avatar === NEW_AVATAR_PHOTO)
      return { src: this.data.photo, photo: true };
    const photo = avatarPhotoUrl(avatar);
    if (photo) return { src: photo, photo: true };
    const card = avatar ? byCard.get(avatar) : null;
    return { src: card ? avatarSource(card, high) : null, photo: false };
  },
  avatarImg() {
    const { src, photo } = this.avatarImage();
    return src
      ? `<img src="${esc(src)}" alt=""${photo ? ' class="pl-vraie-photo"' : ' referrerpolicy="no-referrer"'}>`
      : "";
  },
  pokemonCard(name) {
    const wanted = norm(name);
    let found = null;
    for (const card of byCard.values())
      if (norm(card.name) === wanted && avatarSource(card)) found = card;
    return found;
  },
  drawPhoto() {
    const box = this.contenu();
    box.innerHTML = `
      <div class="pl-photo-apercu">${this.avatarImg() || "<span>+</span>"}</div>
      <button type="button" class="pl-galerie">${AVATAR_CAMERA_ICON}<span>Choisir une photo de ma galerie</span></button>
      <input type="file" class="pl-cache" accept="image/jpeg,image/png,image/webp" tabindex="-1" aria-hidden="true">
      <label class="pl-recherche"><span class="pl-cache">Chercher une carte</span><input type="search" maxlength="40" placeholder="Chercher une carte (ex. Pikachu)" value="${esc(this.data.search)}" autocomplete="off"></label>
      <div class="pl-photos"></div>`;
    const input = box.querySelector("input");
    input.oninput = () => {
      this.data.search = input.value;
      this.drawPhotoChoices();
    };
    const file = box.querySelector('input[type="file"]');
    box.querySelector(".pl-galerie").onclick = () => file.click();
    file.onchange = async () => {
      const chosen = file.files[0];
      file.value = "";
      if (!chosen) return;
      try {
        this.data.photo = await prepareAvatarPhoto(chosen);
        this.data.avatar = NEW_AVATAR_PHOTO;
        this.showAvatar();
        for (const other of box.querySelectorAll("[data-card]"))
          other.setAttribute("aria-pressed", "false");
        this.refresh();
      } catch (e) {
        this.error(e.message);
      }
    };
    this.drawPhotoChoices();
  },
  showAvatar() {
    this.contenu().querySelector(".pl-photo-apercu").innerHTML =
      this.avatarImg() || "<span>+</span>";
  },
  drawPhotoChoices() {
    const box = this.contenu().querySelector(".pl-photos");
    const query = norm(this.data.search.trim());
    let cards = [];
    if (query.length >= 2) {
      for (const card of byCard.values()) {
        if (!norm(card.name).includes(query) || !avatarSource(card)) continue;
        cards.push(card);
      }
      cards = cards.reverse().slice(0, 30);
    } else
      cards = PREMIER_LANCEMENT_POKEMON.map((n) => this.pokemonCard(n)).filter(
        Boolean,
      );
    box.innerHTML = cards.length
      ? cards
          .map(
            (card) =>
              `<button type="button" data-card="${esc(card.id)}" aria-pressed="${card.id === this.data.avatar}" aria-label="${esc(card.name)} · ${esc(card.setName || "")}"><img src="${esc(avatarSource(card))}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`,
          )
          .join("")
      : `<p class="pl-vide">Aucune carte trouvée.</p>`;
    for (const button of box.querySelectorAll("[data-card]"))
      button.onclick = () => {
        this.data.avatar = button.dataset.card;
        this.showAvatar();
        for (const other of box.querySelectorAll("[data-card]"))
          other.setAttribute("aria-pressed", String(other === button));
        this.refresh();
      };
  },

  drawBio() {
    const box = this.contenu();
    box.innerHTML = `
      <label class="pl-cache" for="pl-bio">Ta bio</label>
      <textarea id="pl-bio" class="pl-bio" maxlength="${PREMIER_LANCEMENT_BIO}" rows="5" placeholder="Fan de type Feu depuis 2010, je complète Écarlate et Violet.">${esc(this.data.bio)}</textarea>
      <span class="pl-compteur">${this.data.bio.length} / ${PREMIER_LANCEMENT_BIO}</span>`;
    const area = box.querySelector("textarea");
    area.oninput = () => {
      this.data.bio = area.value.slice(0, PREMIER_LANCEMENT_BIO);
      box.querySelector(".pl-compteur").textContent =
        `${this.data.bio.length} / ${PREMIER_LANCEMENT_BIO}`;
      this.refresh();
    };
  },

  drawDecors() {
    const box = this.contenu();
    box.innerHTML = `<div class="pl-decors">${Object.entries(
      PREMIER_LANCEMENT_DECORS,
    )
      .map(
        ([id, label]) =>
          `<button type="button" data-decor="${id}" aria-pressed="${this.data.banner === id}"><span class="pl-decor-image"><img class="jour" src="${Boosters.preview(id, false)}" alt="" loading="lazy"><img class="nuit" src="${Boosters.preview(id, true)}" alt="" loading="lazy"></span>${label}</button>`,
      )
      .join("")}</div>`;
    for (const b of box.querySelectorAll("[data-decor]"))
      b.onclick = () => {
        this.data.banner = b.dataset.decor;
        this.root.dataset.decor = this.data.banner;
        for (const other of box.querySelectorAll("[data-decor]"))
          other.setAttribute("aria-pressed", String(other === b));
        this.refresh();
      };
  },

  async drawPlayers() {
    const box = this.contenu();
    if (!this.players) {
      box.innerHTML = `<p class="pl-vide">Chargement…</p>`;
      try {
        const response = await fetch("/api/community/explore/dresseurs", {
          credentials: "same-origin",
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw Error();
        this.players = (data.collectors || []).filter(
          (p) => p.handle && p.id !== Account.user.id,
        );
      } catch {
        this.players = [];
      }
      if (this.step !== 3 || this.contenu() !== box) return;
    }
    if (!this.players.length) {
      box.innerHTML = `<p class="pl-vide">Personne à te proposer pour l’instant.</p>`;
      return;
    }
    box.innerHTML = `<div class="pl-joueurs">${this.players
      .slice(0, 8)
      .map((p) => {
        const on = this.data.follows.has(p.id);
        return `<div class="pl-joueur">
          ${profileAvatar(p.displayName, p.avatarCardId, "small")}
          <span class="pl-joueur-nom"><b>${esc(p.displayName)}</b><small>@${esc(p.handle)}</small></span>
          <button type="button" data-suivre="${esc(p.id)}" aria-pressed="${on}">${on ? "Suivi ✓" : "Suivre"}</button>
        </div>`;
      })
      .join("")}</div>`;
    for (const b of box.querySelectorAll("[data-suivre]"))
      b.onclick = () => {
        const id = b.dataset.suivre;
        if (this.data.follows.has(id)) this.data.follows.delete(id);
        else this.data.follows.add(id);
        const on = this.data.follows.has(id);
        b.setAttribute("aria-pressed", String(on));
        b.textContent = on ? "Suivi ✓" : "Suivre";
        this.refresh();
      };
  },

  drawRules() {
    const box = this.contenu();
    box.innerHTML = `<div class="pl-regles">${PREMIER_LANCEMENT_REGLES.map(
      ([icon, title, text]) =>
        `<div class="pl-regle"><span aria-hidden="true">${icon}</span><span><b>${title}</b><small>${text}</small></span></div>`,
    ).join("")}
      <label class="pl-accord"><input type="checkbox" ${this.data.rules ? "checked" : ""}><span class="pl-case" aria-hidden="true"></span>J’ai lu et j’accepte les règles de DexVault</label>
    </div>`;
    const accord = box.querySelector("input");
    accord.onchange = () => {
      this.data.rules = accord.checked;
      this.refresh();
    };
  },

  async save() {
    const button = this.root.querySelector(".pl-suivant");
    this.saving = true;
    button.setAttribute("aria-busy", "true");
    this.error("");
    try {
      const mine =
        Players.mine || (await Players.loadMine().catch(() => null)) || {};
      // Photo de la galerie : envoyée d'abord, elle devient « photo-<jeton> ».
      if (this.data.avatar === NEW_AVATAR_PHOTO) {
        const uploaded = await Players.act("avatar", {
          photo: this.data.photo,
        });
        if (!uploaded)
          throw Error("Pas de connexion : réessaie dans un instant.");
        this.data.avatar = uploaded.avatarCardId;
        this.data.photo = null;
      }
      const handle =
        mine.handle ||
        PlayerProfile.data?.handle ||
        this.data.handle.trim().replace(/^@/, "").toLowerCase();
      const saved = await Players.act("settings", {
        visibility: mine.visibility || "players",
        bio: this.data.bio.trim(),
        favoritePokemon: mine.favoritePokemon || "",
        banner: this.data.banner,
        grailCardId: mine.grailCardId || null,
        showcaseCards: mine.showcaseCards || [],
        identity: {
          displayName: Account.user.displayName,
          handle,
          avatarCardId: this.data.avatar,
        },
      });
      if (!saved) throw Error("Pas de connexion : réessaie dans un instant.");
      Boosters.accept(saved.banner || this.data.banner);
      for (const id of this.data.follows)
        await Players.act("follow", { id }).catch(() => null);
      if (PlayerProfile.data) {
        PlayerProfile.data.avatarCardId = this.data.avatar;
        PlayerProfile.data.handle = saved.profile?.handle || handle;
      }
      Players.mine = null;
      Players.loadMine().catch(() => {});
      DisplayPreferences.set(PREMIER_LANCEMENT_CLE, null);
      this.welcome(handle);
    } catch (e) {
      // Pseudo déjà pris : retour à son étape pour en choisir un autre.
      if (this.data.askHandle && /pseudo/i.test(e.message || "")) {
        this.step = 0;
        this.draw();
      }
      this.error(
        e instanceof TypeError || e?.name === "TimeoutError"
          ? "Connexion à DexVault impossible. Vérifie ton réseau, puis réessaie."
          : e.message || "Ton profil n’a pas pu être enregistré.",
      );
    } finally {
      this.saving = false;
      button.removeAttribute("aria-busy");
    }
  },

  // Fin : « Bienvenue sur DexVault, @pseudo ! », puis les deux portes.
  welcome(handle) {
    this.root.innerHTML = `
      <div class="pl-bienvenue">
        <div class="pl-fete" aria-hidden="true">
          <span class="pl-flottante gauche"></span>
          <span class="pl-flottante droite"></span>
          <span class="pl-avatar">${this.avatarImg()}</span>
          <span class="pl-etincelle un">✨</span><span class="pl-etincelle deux">✨</span><span class="pl-etincelle trois">⭐</span>
        </div>
        <h2 id="pl-title" tabindex="-1">Bienvenue sur DexVault,<br>@${esc(handle || "")} !</h2>
        <p>Ton profil est prêt, pour ta collection comme pour la communauté.</p>
      </div>
      <button type="button" class="pl-suivant">C’est parti !</button>`;
    this.root.querySelector("#pl-title").focus({ preventScroll: true });
    this.root.querySelector(".pl-suivant").onclick = () => {
      const after = this.after;
      this.after = null;
      this.close();
      if (after) after();
    };
  },
};
