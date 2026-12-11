/**
 * Marché de l'Espace Commu (maquette validée, docs/COMMUNAUTE.md) : onglet de
 * la barre du bas. Serveur : /api/community/market (server/market.cjs).
 * - Recherche en pilule, pastilles Tout · DexVault · eBay · Vinted ·
 *   Cardmarket · Mes annonces, puis les annonces en tuiles de verre (photo
 *   ou carte, site, prix, carte, état, vendeur, Contacter / ⚙︎ Gérer, ↗).
 * - Toucher une annonce ouvre sa fiche dans un volet (photos recto / verso
 *   ou « Les photos sont sur l'annonce … », détails, vendeur, Contacter,
 *   Voir sur … ↗, ⚙︎ Gérer mon annonce, ⋯ Signaler).
 * - Bouton rond (étiquette + ＋) : la fenêtre « Nouvelle annonce ».
 * Aucun paiement sur DexVault : Contacter ouvre la messagerie.
 */
const MARKET_API = "/api/community/market";
const MARKET_SITES = {
  dexvault: "DexVault",
  ebay: "eBay",
  vinted: "Vinted",
  cardmarket: "Cardmarket",
};
// Même liste que server/market.cjs.
const MARKET_LINKS = [
  [
    "ebay",
    /^https:\/\/(?:www\.|m\.)?ebay\.(?:fr|com|de|it|es|be|ch|at|nl|ie|ca|co\.uk|com\.au)(?:\/\S*)?$/i,
  ],
  [
    "vinted",
    /^https:\/\/(?:www\.)?vinted\.(?:fr|be|es|it|de|nl|pl|pt|lu|at|co\.uk|com|cz|lt|sk|hu|ro|se|fi|dk|gr|hr|ie)(?:\/\S*)?$/i,
  ],
  ["cardmarket", /^https:\/\/(?:www\.)?cardmarket\.com(?:\/\S*)?$/i],
];
const MARKET_SCOPES = [
  ["all", "Tout"],
  ["dexvault", "DexVault"],
  ["ebay", "eBay"],
  ["vinted", "Vinted"],
  ["cardmarket", "Cardmarket"],
  ["mine", "Mes annonces"],
];
const MARKET_CONDITIONS = [
  ["mint", "Mint"],
  ["near_mint", "Near Mint"],
  ["good", "Good"],
  ["played", "Played"],
  ["poor", "Poor"],
];
const MARKET_DELIVERIES = [
  ["envoi", "Envoi"],
  ["main", "Main propre"],
  ["deux", "Les deux"],
];
const MARKET_ICONS = {
  tag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  camera:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
};

const Market = {
  scope: "all",
  q: "",
  items: [],
  next: null,
  counts: null,
  failed: false,
  loading: false,
  ticket: 0,
};

async function marketRequest(path, body) {
  if (body && !Offline.canWrite()) return null;
  const response = await fetch(MARKET_API + path, {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(body?.photos?.length ? 45000 : 15000),
    ...(body && {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": Account.csrf,
      },
      body: JSON.stringify(body),
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.error || "La demande n’a pas abouti.");
  return result;
}

function marketPrice(cents) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

// « 12,50 », « 12.5 €», « 30 » → centimes ; null si ce n'est pas un prix.
function marketCents(value) {
  const text = String(value || "")
    .replace(/[\s  €]/g, "")
    .replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return cents >= 1 && cents <= 10_000_000 ? cents : null;
}

function marketLinkSource(value) {
  return MARKET_LINKS.find(([, pattern]) => pattern.test(value))?.[0] || null;
}

function marketAgo(at) {
  const minutes = Math.max(0, (Date.now() - new Date(at).getTime()) / 60000);
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${Math.floor(minutes)} min`;
  if (minutes < 1440) return `il y a ${Math.floor(minutes / 60)} h`;
  if (minutes < 10080) return `il y a ${Math.floor(minutes / 1440)} j`;
  return new Date(at).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
  });
}

const marketCondition = (id) =>
  MARKET_CONDITIONS.find(([key]) => key === id)?.[1] || "";
const marketDelivery = (id) =>
  MARKET_DELIVERIES.find(([key]) => key === id)?.[1] || "";

function marketStateLine(item) {
  return [
    marketCondition(item.condition),
    item.trade ? "échange possible" : "",
    item.delivery === "main" ? "main propre" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

// Photo d'une annonce : en entier (jamais coupée), sur la même photo
// agrandie et floutée qui remplit le cadre.
function marketPhoto(src, alt, loading = "eager") {
  return `<img class="mk-photo-bg" src="${src}" alt="" loading="${loading}" aria-hidden="true" data-on-error="remove"><img class="mk-photo" src="${src}" alt="${alt}" loading="${loading}" data-on-error="remove">`;
}

function marketImage(item) {
  if (item.photoCount)
    return marketPhoto(`${MARKET_API}/${esc(item.id)}/photo/1`, "", "lazy");
  const src = avatarSource(byCard.get(item.cardId));
  return src
    ? `<img class="mk-card" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">`
    : "";
}

function marketTile(item, wishes) {
  const site = MARKET_SITES[item.source] || "";
  const link = item.source !== "dexvault";
  const wish = !item.mine && !item.sold && wishes.has(item.cardId);
  return `<article class="mk-tile" data-mk-id="${esc(item.id)}">
    <button type="button" class="mk-art" data-mk-open aria-label="Voir l’annonce ${esc(item.title)}">
      ${marketImage(item)}
      <span class="mk-site" data-site="${esc(item.source)}"><i aria-hidden="true"></i>${esc(site)}</span>
      ${item.sold ? '<span class="mk-sold"><b>VENDUE</b></span>' : ""}
      ${wish ? '<span class="mk-wish"><svg class="coeur-plein" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg>Tes souhaits</span>' : ""}
    </button>
    <button type="button" class="mk-info" data-mk-open tabindex="-1">
      <b class="mk-price">${esc(marketPrice(item.price))}</b>
      <span class="mk-name">${esc(item.cardName)}</span>
      <small>${esc(marketStateLine(item))}</small>
    </button>
    <button type="button" class="mk-seller" data-mk-seller>${profileAvatar(item.seller.displayName, item.seller.avatarCardId, "small")}<span>${esc(item.mine ? "Moi" : item.seller.displayName)}</span></button>
    <div class="mk-actions">
      ${
        item.mine
          ? '<button type="button" class="mk-act mk-manage" data-mk-manage>⚙︎ Gérer</button>'
          : '<button type="button" class="mk-act mk-contact" data-mk-contact>Contacter</button>'
      }
      ${link && !item.mine ? `<button type="button" class="mk-act mk-link" data-mk-link aria-label="Voir sur ${esc(site)}">↗</button>` : ""}
    </div>
  </article>`;
}

function marketView() {
  $("#title").textContent = "Marché";
  const main = $("#main");
  main.innerHTML = `<section class="cm-page mk-page" aria-label="Marché">
    <label class="cm-search mk-search"><span aria-hidden="true">${COMMU_ICONS.search}</span><input type="search" id="mk-search" maxlength="80" placeholder="Chercher une carte à acheter…" aria-label="Chercher une carte" autocomplete="off" enterkeyhint="search" value="${esc(Market.q)}"></label>
    <div class="mk-chips" role="group" aria-label="Annonces">${MARKET_SCOPES.map(
      ([id, label]) =>
        `<button type="button" data-mk-scope="${id}" data-site="${id}" aria-pressed="${Market.scope === id}"><i aria-hidden="true"></i>${label}</button>`,
    ).join("")}</div>
    <div class="cm-tile mk-summary" id="mk-summary" hidden></div>
    <div class="mk-grid" id="mk-grid"></div>
    <p class="cm-empty" id="mk-empty"></p>
    <button type="button" class="cm-button wide" id="mk-more" hidden>Voir plus</button>
  </section>
  <button type="button" class="mk-fab" id="mk-new" aria-label="Publier une annonce">${MARKET_ICONS.tag}<span aria-hidden="true">${MARKET_ICONS.plus}</span></button>`;
  const search = $("#mk-search");
  let pending = 0;
  search.oninput = () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      Market.q = search.value.trim();
      loadMarket();
    }, 300);
  };
  for (const button of main.querySelectorAll("[data-mk-scope]"))
    button.onclick = () => {
      Market.scope = button.dataset.mkScope;
      for (const b of main.querySelectorAll("[data-mk-scope]"))
        b.setAttribute("aria-pressed", String(b === button));
      loadMarket();
    };
  $("#mk-more").onclick = () => loadMarket(true);
  $("#mk-new").onclick = () => openListingComposer();
  $("#mk-grid").onclick = (event) => {
    const tile = event.target.closest("[data-mk-id]");
    const item = Market.items.find((i) => i.id === tile?.dataset.mkId);
    if (!item) return;
    if (event.target.closest("[data-mk-open]")) openListing(item);
    else if (event.target.closest("[data-mk-seller]")) openSeller(item);
    else if (event.target.closest("[data-mk-contact]")) contactSeller(item);
    else if (event.target.closest("[data-mk-manage]")) manageListing(item);
    else if (event.target.closest("[data-mk-link]")) openListingLink(item);
  };
  drawMarket();
  loadMarket();
}

async function loadMarket(more = false) {
  if (more && (!Market.next || Market.loading)) return;
  const ticket = ++Market.ticket;
  const params = new URLSearchParams();
  if (Market.scope !== "all") params.set("scope", Market.scope);
  if (Market.q) params.set("q", Market.q);
  if (more && Market.next) params.set("before", Market.next);
  Market.loading = true;
  if (!more) drawMarket();
  try {
    const query = params.toString();
    const result = await marketRequest(query ? "?" + query : "");
    if (ticket !== Market.ticket) return;
    if (more) {
      const seen = new Set(Market.items.map((item) => item.id));
      Market.items = [
        ...Market.items,
        ...result.items.filter((item) => !seen.has(item.id)),
      ];
    } else Market.items = result.items;
    Market.next = result.next;
    Market.counts = result.counts || null;
    Market.failed = false;
  } catch {
    if (ticket !== Market.ticket) return;
    Market.failed = true;
    if (!more) Market.items = [];
  }
  Market.loading = false;
  if (page === "Marché") drawMarket();
}

function drawMarket() {
  const grid = $("#mk-grid");
  if (!grid) return;
  const wishes = new Set(myWishCards());
  if (Market.loading && !Market.items.length)
    grid.innerHTML = Array.from(
      { length: 4 },
      () => '<span class="mk-tile mk-skeleton" aria-hidden="true"></span>',
    ).join("");
  else grid.innerHTML = Market.items.map((i) => marketTile(i, wishes)).join("");
  const summary = $("#mk-summary");
  summary.hidden = Market.scope !== "mine" || !Market.counts;
  if (Market.counts) {
    const { onSale, sold } = Market.counts;
    summary.textContent = `${onSale} en vente · ${sold} vendue${sold > 1 ? "s" : ""}`;
  }
  $("#mk-empty").textContent = Market.loading
    ? ""
    : Market.failed
      ? "Le Marché n’a pas pu être chargé."
      : Market.items.length
        ? ""
        : Market.q
          ? "Aucune annonce trouvée."
          : "Aucune annonce pour l’instant.";
  $("#mk-more").hidden = !Market.next || Market.loading;
}

function openSeller(item) {
  closeModal();
  openPlayer(item.mine ? "me" : item.seller.handle);
}

function openListingLink(item) {
  if (!marketLinkSource(item.url || "")) return;
  window.open(item.url, "_blank", "noopener,noreferrer");
}

// Contacter : la conversation avec le vendeur, la carte jointe et un
// premier message déjà écrit (modifiable).
async function contactSeller(item, error = null) {
  if (!item.seller?.handle) return;
  try {
    await writeTo({ handle: item.seller.handle });
  } catch (e) {
    if (error) error.textContent = e.message;
    else toast(e.message, "warning");
    return;
  }
  const cur = Messages.current;
  if (page !== "Conversation" || !cur) return;
  const key = cur.id || cur.player?.id;
  if (key && !Messages.drafts.get(key))
    Messages.drafts.set(
      key,
      `Bonjour ! Ton annonce « ${item.title} » à ${marketPrice(item.price)} m’intéresse.`,
    );
  if (byCard.has(item.cardId)) Messages.attach = item.cardId;
  const text = $("#chat-text");
  if (text) {
    text.value = Messages.drafts.get(key) || "";
    drawConversation();
  }
}

function openListing(item) {
  const site = MARKET_SITES[item.source] || "";
  const link = item.source !== "dexvault";
  const card = byCard.get(item.cardId);
  const set = card
    ? `${card.setName || ""} · ${card.localId}${card.official ? "/" + card.official : ""}`
    : "";
  const rows = [
    ["Carte", item.cardName],
    ["Extension", set],
    ["État", marketCondition(item.condition)],
    ["Remise", link ? "" : marketDelivery(item.delivery)],
    ["Échange", link ? "" : item.trade ? "Possible" : "Non"],
  ].filter(([, value]) => value);
  const src = avatarSource(card);
  const photos = !link && item.photoCount;
  const hero = photos
    ? `<div class="mk-photos">${["Recto", "Verso"]
        .map(
          (label, i) =>
            `<figure>${marketPhoto(`${MARKET_API}/${esc(item.id)}/photo/${i + 1}`, label)}<figcaption>${label}</figcaption></figure>`,
        )
        .join("")}</div>`
    : src
      ? `<div class="mk-hero"><img src="${esc(src)}" alt="${esc(item.cardName)}" referrerpolicy="no-referrer" data-on-error="remove"></div>`
      : "";
  const seller = item.mine ? "Moi" : item.seller.displayName;
  modal(`<div class="post-composer mk-detail" role="dialog" aria-label="${esc(item.title)}">
    <div class="pc-head"><div class="pc-bar">
      <button type="button" class="pc-round" data-mk-close aria-label="Fermer">${POST_ICONS.close}</button>
      <h2>Annonce</h2>
      ${item.mine ? "" : `<button type="button" class="pc-round pc-small mk-more" data-mk-more aria-label="Plus d’options">${COMMU_ICONS.more}</button>`}
    </div></div>
    <div class="pc-body">
      ${hero}
      <section class="pc-tile mk-sum">
        <div class="mk-sum-top">
          <h3>${esc(item.title)}</h3>
          <b class="mk-sum-price">${esc(marketPrice(item.price))}</b>
        </div>
        <div class="mk-sum-meta">
          <span class="mk-site-pill" data-site="${esc(item.source)}"><i aria-hidden="true"></i>${esc(site)}</span>
          <span>${esc(marketAgo(item.createdAt))}</span>
          ${item.sold ? '<span class="mk-sold-pill">VENDUE</span>' : ""}
        </div>
      </section>
      <section class="pc-tile mk-rows-tile"><dl class="mk-rows">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></section>
      ${item.description ? `<section class="pc-tile"><p class="mk-desc">${esc(item.description)}</p></section>` : ""}
      <button type="button" class="pc-tile mk-seller-row" data-mk-seller>${profileAvatar(item.seller.displayName, item.seller.avatarCardId)}<span class="mk-seller-name"><b>${esc(seller)}</b>${item.seller.handle ? `<small>@${esc(item.seller.handle)}</small>` : ""}</span><span class="cm-chevron">${COMMU_ICONS.chevron}</span></button>
      <p class="pc-error mk-error" role="alert"></p>
    </div>
    <div class="pc-foot mk-foot">
      ${item.mine ? "" : '<button type="button" class="pc-publish" data-mk-contact>Contacter</button>'}
      ${link && !item.mine ? `<button type="button" class="mk-big white" data-mk-link>Voir sur ${esc(site)} ↗</button>` : ""}
      ${item.mine ? '<button type="button" class="mk-big white" data-mk-manage>Gérer mon annonce</button>' : ""}
    </div>
  </div>`);
  const root = $("#modalbody .mk-detail");
  const error = root.querySelector(".mk-error");
  const on = (selector, run) => {
    const button = root.querySelector(selector);
    if (button) button.onclick = run;
  };
  on("[data-mk-close]", () => closeModal());
  on("[data-mk-seller]", () => openSeller(item));
  on("[data-mk-contact]", () => contactSeller(item, error));
  on("[data-mk-link]", () => openListingLink(item));
  on("[data-mk-manage]", () => manageListing(item));
  on("[data-mk-more]", () =>
    commuSheet("", [
      {
        icon: "⚠️",
        label: "Signaler l’annonce",
        danger: true,
        keep: true,
        run: () =>
          Posts.openReport(
            { kind: "listing", id: item.id, name: item.seller.displayName },
            () => loadMarket(),
          ),
      },
    ]),
  );
}

// ⚙︎ Gérer : vendue / remise en vente, prix, retrait.
function manageListing(item) {
  const done = (message) => {
    toast(message);
    loadMarket();
  };
  commuSheet(`${item.cardName} · ${marketPrice(item.price)}`, [
    item.sold
      ? {
          icon: "↺",
          label: "Remettre en vente",
          run: async () => {
            if (!(await marketRequest("/sold", { id: item.id, sold: false })))
              return;
            done("Annonce remise en vente");
          },
        }
      : {
          icon: "✓",
          label: "Marquer comme vendue",
          run: async () => {
            if (!(await marketRequest("/sold", { id: item.id, sold: true })))
              return;
            done("Bravo pour ta vente ! 🎉");
          },
        },
    {
      icon: "✎",
      label: "Modifier le prix",
      keep: true,
      run: () => editListingPrice(item, done),
    },
    {
      icon: "🗑",
      label: "Retirer l’annonce",
      danger: true,
      keep: true,
      run: () =>
        commuConfirm("Retirer l’annonce ?", "Retirer l’annonce", async () => {
          if (!(await marketRequest("/remove", { id: item.id }))) return;
          done("Annonce retirée du Marché");
        }),
    },
  ]);
}

function editListingPrice(item, done) {
  commuSheet(
    "Modifier le prix",
    [
      {
        label: "Enregistrer",
        run: async () => {
          const cents = marketCents($("#mk-new-price").value);
          if (!cents) {
            $("#mk-price-error").textContent = "Indique un prix valide.";
            return true;
          }
          if (!(await marketRequest("/price", { id: item.id, price: cents })))
            return true;
          done("Prix mis à jour");
        },
      },
    ],
    {
      html: `<label class="mk-price-field"><input id="mk-new-price" inputmode="decimal" autocomplete="off" aria-label="Nouveau prix" placeholder="Nouveau prix" value="${esc(String(item.price / 100).replace(".", ","))}"><b>€</b></label>
      <p class="auth-error" id="mk-price-error" role="alert"></p>`,
    },
  );
  $("#mk-new-price").focus();
}

/**
 * Fenêtre « Nouvelle annonce » (maquette) : deux pastilles « 🔗 Partager un
 * lien » / « 📷 Annonce DexVault ». Lien : adresse eBay, Vinted ou
 * Cardmarket, nom de l'annonce, carte, prix, état. DexVault : carte, photo
 * du recto et du verso, prix, état, remise, échange possible. Description
 * facultative. Sans les champs obligatoires : message rouge dans la page.
 */
function openListingComposer() {
  const draft = {
    mode: "lien",
    cardId: null,
    condition: "near_mint",
    delivery: "envoi",
    photos: [null, null],
  };
  const choice = (name, list, current) =>
    `<div class="mk-choices" role="group" data-mk-choice="${name}">${list
      .map(
        ([id, label]) =>
          `<button type="button" data-value="${id}" aria-pressed="${id === current}">${label}</button>`,
      )
      .join("")}</div>`;
  modal(`<form class="post-composer mk-compose" novalidate>
    <div class="pc-head"><div class="pc-bar">
      <button type="button" class="pc-round" data-mk-cancel aria-label="Fermer">${POST_ICONS.close}</button>
      <h2>Nouvelle annonce</h2>
    </div></div>
    <div class="pc-body">
      <div class="cm-pills cm-pills-fill mk-modes" role="group" aria-label="Sorte d’annonce">
        <button type="button" data-mk-mode="lien" aria-pressed="true">🔗 Partager un lien</button>
        <button type="button" data-mk-mode="dex" aria-pressed="false">📷 Annonce DexVault</button>
      </div>
      <section class="pc-tile" data-mk-only="lien">
        <b class="mk-label">Lien de ton annonce</b>
        <div class="mk-link-row">
          <input id="mk-url" type="url" inputmode="url" maxlength="500" autocomplete="off" placeholder="Colle ici le lien eBay, Vinted ou Cardmarket" aria-label="Lien de ton annonce">
          <button type="button" class="mk-paste" data-mk-paste>Coller</button>
        </div>
        <small class="mk-label-small">Sites acceptés :</small>
        <div class="mk-sites">${["ebay", "vinted", "cardmarket"]
          .map(
            (id) =>
              `<span data-site="${id}"><i aria-hidden="true"></i>${MARKET_SITES[id]}</span>`,
          )
          .join("")}</div>
      </section>
      <section class="pc-tile">
        <label class="mk-field" data-mk-only="lien"><b class="mk-label">Nom de l’annonce</b>
          <input id="mk-title" maxlength="80" autocomplete="off" placeholder="Ex. : Lugia V 186/195 Tempête Argentée"></label>
        <b class="mk-label" data-mk-card-label>Carte</b>
        <div class="mk-chosen" data-mk-chosen hidden></div>
        <label class="mk-find"><span aria-hidden="true">${COMMU_ICONS.search}</span><input id="mk-find-card" type="search" maxlength="100" autocomplete="off" enterkeyhint="search" placeholder="Chercher la carte" aria-label="Chercher la carte"></label>
        <div class="pc-results" data-mk-results></div>
      </section>
      <section class="pc-tile" data-mk-only="dex" hidden>
        <div class="mk-slots">${["Photo recto", "Photo verso"]
          .map(
            (label, i) =>
              `<button type="button" class="mk-slot" data-mk-slot="${i}" aria-label="${label}"></button>`,
          )
          .join("")}</div>
        <input id="mk-photo-input" type="file" accept="image/jpeg,image/png,image/webp" hidden>
      </section>
      <section class="pc-tile">
        <div class="mk-price-row"><b class="mk-label">Prix</b><span class="mk-price-input"><input id="mk-price" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Prix"><b>€</b></span></div>
        <b class="mk-label">État</b>
        ${choice("condition", MARKET_CONDITIONS, draft.condition)}
        <div class="mk-dex-extra" data-mk-only="dex" hidden>
          <b class="mk-label">Remise</b>
          ${choice("delivery", MARKET_DELIVERIES, draft.delivery)}
          <label class="cm-switch"><input type="checkbox" id="mk-trade" checked><span>Échange possible aussi</span></label>
        </div>
      </section>
      <section class="pc-tile">
        <label class="mk-field"><b class="mk-label">Description <small>(facultatif)</small></b>
          <textarea id="mk-desc" rows="3" maxlength="500" placeholder="Défauts, envoi, échange possible…"></textarea></label>
      </section>
      <p class="auth-error pc-error" role="alert"></p>
    </div>
    <div class="pc-foot"><button class="pc-publish" type="submit">Publier l’annonce</button></div>
  </form>`);
  const form = $("#modalbody .mk-compose");
  const select = (s) => form.querySelector(s);
  const error = select(".pc-error");
  const url = select("#mk-url");
  const find = select("#mk-find-card");
  const results = select("[data-mk-results]");
  const chosen = select("[data-mk-chosen]");
  const photoInput = select("#mk-photo-input");
  let slot = 0;
  let sending = false;
  select("[data-mk-cancel]").onclick = closeModal;

  const drawMode = () => {
    for (const b of form.querySelectorAll("[data-mk-mode]"))
      b.setAttribute("aria-pressed", String(b.dataset.mkMode === draft.mode));
    for (const el of form.querySelectorAll("[data-mk-only]"))
      el.hidden = el.dataset.mkOnly !== draft.mode;
    select("[data-mk-card-label]").textContent =
      draft.mode === "dex" ? "Ta carte" : "Carte";
    error.textContent = "";
  };
  for (const b of form.querySelectorAll("[data-mk-mode]"))
    b.onclick = () => {
      draft.mode = b.dataset.mkMode;
      drawMode();
    };
  for (const group of form.querySelectorAll("[data-mk-choice]"))
    group.onclick = (event) => {
      const button = event.target.closest("[data-value]");
      if (!button) return;
      draft[group.dataset.mkChoice] = button.dataset.value;
      for (const b of group.querySelectorAll("[data-value]"))
        b.setAttribute("aria-pressed", String(b === button));
    };

  // Le site du lien s'allume dès que l'adresse est reconnue.
  const drawSites = () => {
    const source = marketLinkSource(url.value.trim());
    for (const el of form.querySelectorAll(".mk-sites [data-site]"))
      el.classList.toggle("on", el.dataset.site === source);
  };
  url.oninput = () => {
    error.textContent = "";
    drawSites();
  };
  select("[data-mk-paste]").onclick = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        url.value = text.slice(0, 500);
        drawSites();
        return;
      }
    } catch {
      // Lecture du presse-papiers refusée : on laisse coller à la main.
    }
    url.focus();
  };

  // Carte : recherche dans le catalogue, une seule carte.
  const drawChosen = () => {
    const card = draft.cardId ? byCard.get(draft.cardId) : null;
    chosen.hidden = !card;
    select(".mk-find").hidden = !!card;
    results.hidden = !!card;
    if (!card) return chosen.replaceChildren();
    const src = avatarSource(card);
    chosen.innerHTML = `<span class="pc-art">${src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span>
      <span class="mk-chosen-text"><b>${esc(card.name)}</b><small>${esc(card.setName || "")} · ${cardNumber(card)}</small></span>
      <button type="button" class="pc-round pc-small" data-mk-unpick aria-label="Changer de carte">${POST_ICONS.close}</button>`;
    chosen.querySelector("[data-mk-unpick]").onclick = () => {
      draft.cardId = null;
      drawChosen();
      find.focus();
    };
  };
  const drawResults = () => {
    const query = find.value.trim();
    if (!query) return results.replaceChildren();
    const search = cardSearch(query);
    const matches = [];
    const collect = () => {
      for (const card of byCard.values()) {
        if (search.test(card)) matches.push(card);
        if (matches.length >= 12) break;
      }
    };
    collect();
    if (!matches.length && search.relax()) collect();
    results.innerHTML =
      matches
        .map((card) => {
          const src = avatarSource(card);
          return `<button type="button" class="pc-pick" data-mk-pick="${esc(card.id)}" aria-label="${esc(card.name)} (${esc(card.setName || "")} · ${cardNumber(card)})">
        <span class="pc-art">${src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-on-error="remove">` : ""}</span>
        <small>${esc(card.name)}</small><small class="pc-num">${cardNumber(card)}</small></button>`;
        })
        .join("") || '<p class="pc-empty">Aucune carte trouvée.</p>';
    for (const button of results.querySelectorAll("[data-mk-pick]"))
      button.onclick = () => {
        draft.cardId = button.dataset.mkPick;
        find.value = "";
        results.replaceChildren();
        error.textContent = "";
        drawChosen();
      };
  };
  let pending = 0;
  find.oninput = () => {
    clearTimeout(pending);
    pending = setTimeout(drawResults, 150);
  };

  // Photos recto et verso.
  const drawSlots = () => {
    for (const button of form.querySelectorAll("[data-mk-slot]")) {
      const i = Number(button.dataset.mkSlot);
      const photo = draft.photos[i];
      const label = i ? "Photo verso" : "Photo recto";
      button.classList.toggle("on", !!photo);
      button.innerHTML = photo
        ? `<img src="${esc(photo)}" alt=""><span>${label}</span>`
        : `${MARKET_ICONS.camera}<span>${label}</span>`;
    }
  };
  for (const button of form.querySelectorAll("[data-mk-slot]"))
    button.onclick = () => {
      slot = Number(button.dataset.mkSlot);
      photoInput.value = "";
      photoInput.click();
    };
  photoInput.onchange = async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    try {
      draft.photos[slot] = await preparePostPhoto(file);
      error.textContent = "";
    } catch (e) {
      error.textContent = e.message;
    }
    drawSlots();
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (sending) return;
    const link = draft.mode === "lien";
    const title = select("#mk-title").value.trim();
    const price = marketCents(select("#mk-price").value);
    const address = url.value.trim();
    if (link && !marketLinkSource(address)) {
      error.textContent =
        "Colle le lien d’une annonce eBay, Vinted ou Cardmarket.";
      return;
    }
    if ((link && !title) || !draft.cardId || !price) {
      error.textContent = link
        ? "Remplis le nom de l’annonce, la carte et le prix."
        : "Choisis ta carte et indique le prix.";
      return;
    }
    if (!link && draft.photos.some((p) => !p)) {
      error.textContent = "Ajoute une photo du recto et une du verso.";
      return;
    }
    const body = {
      cardId: draft.cardId,
      price,
      condition: draft.condition,
      description: select("#mk-desc").value,
      ...(link
        ? { url: address, title }
        : {
            photos: draft.photos,
            delivery: draft.delivery,
            trade: select("#mk-trade").checked,
          }),
    };
    const submit = select(".pc-publish");
    sending = true;
    submit.disabled = true;
    try {
      if (!(await marketRequest("/create", body))) return;
      closeModal();
      Market.scope = "all";
      Market.q = "";
      toast("Ton annonce est en ligne dans le Marché !");
      if (page === "Marché") marketView();
      else visitSection("Marché");
    } catch (e) {
      error.textContent = e.message;
    } finally {
      sending = false;
      submit.disabled = false;
    }
  };
  drawMode();
  drawChosen();
  drawSlots();
}
