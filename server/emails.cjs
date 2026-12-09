// Contenu des e-mails envoyés par DexVault : une version HTML aux couleurs de l'appli
// et une version texte, pour les messageries qui n'affichent pas le HTML.

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const MESSAGES = {
  reset: {
    subject: "DexVault — réinitialiser votre mot de passe",
    title: "Choisis un nouveau mot de passe",
    intro:
      "Tu as demandé à changer le mot de passe de ton compte DexVault. Touche le bouton ci-dessous pour en choisir un nouveau.",
    button: "Choisir un nouveau mot de passe",
    validity: "Ce lien est valable 30 minutes et ne fonctionne qu’une fois.",
    footer:
      "Tu n’as rien demandé ? Ignore simplement ce message : ton mot de passe ne change pas.",
  },
  parent: {
    subject: "DexVault — votre accord pour le compte de votre enfant",
    title: "Votre enfant veut rejoindre DexVault",
    intro:
      "Un compte DexVault, une appli pour ranger ses cartes Pokémon et échanger avec d’autres collectionneurs, vient d’être créé avec votre adresse comme contact d’un parent. Son titulaire a moins de 15 ans : il ne pourra s’en servir qu’avec votre accord.",
    button: "Je donne mon accord",
    validity: "Ce lien est valable 7 jours.",
    footer:
      "Vous ne connaissez pas ce compte ou vous refusez ? Ignorez ce message : le compte restera bloqué.",
  },
  // Compte déjà créé, qui veut entrer dans l'Espace Commu (migration 038).
  parentCommu: {
    subject: "DexVault — votre accord pour l’Espace Commu de votre enfant",
    title: "Votre enfant veut rejoindre l’Espace Commu",
    intro:
      "Votre enfant utilise DexVault, une appli pour ranger ses cartes Pokémon. Il veut entrer dans l’Espace Commu, où l’on publie et discute avec d’autres collectionneurs. Il a moins de 15 ans : il n’y aura accès qu’avec votre accord. Sa collection reste accessible dans tous les cas.",
    button: "Je donne mon accord",
    validity: "Ce lien est valable 7 jours.",
    footer:
      "Vous ne connaissez pas ce compte ou vous refusez ? Ignorez ce message : l’Espace Commu restera fermé.",
  },
  verify: {
    subject: "DexVault — confirmer votre adresse e-mail",
    title: "Confirme ton adresse e-mail",
    intro:
      "Bienvenue sur DexVault ! Touche le bouton ci-dessous pour confirmer que cette adresse est bien la tienne.",
    button: "Confirmer mon adresse",
    validity: "Ce lien est valable 24 heures.",
    footer:
      "Tu n’as pas créé de compte DexVault ? Ignore simplement ce message.",
  },
};

// Signalements : texte simple pour le propriétaire, sans lien vers le
// contenu signalé. Les photos se consultent dans la page Modération.
const REPORT_CONTENT = {
  activity: [
    "nouveauté signalée",
    "une nouveauté du fil",
    "de la nouveauté",
    "Nouveauté",
  ],
  post: [
    "publication signalée",
    "une publication",
    "de la publication",
    "Publication",
  ],
  reply: ["réponse signalée", "une réponse", "de la réponse", "Réponse"],
  profile: ["profil signalé", "un profil", "du profil", "Profil"],
  listing: [
    "annonce signalée",
    "une annonce du Marché",
    "de l’annonce",
    "Annonce",
  ],
  message: ["message signalé", "un message", "du message", "Message"],
};
function reportMessage(report = {}, origin = "") {
  const who = (p) =>
    `${String(p?.displayName || "?").slice(0, 80)}${p?.handle ? " (@" + p.handle + ")" : ""}`;
  const [title, content, author, label] = Object.hasOwn(
    REPORT_CONTENT,
    report.kind,
  )
    ? REPORT_CONTENT[report.kind]
    : REPORT_CONTENT.message;
  const subject = `DexVault — ${title} : ${String(report.reason || "?")}`;
  const text = [
    `Un joueur a signalé ${content} sur DexVault.`,
    "",
    "Motif : " + String(report.reason || "?"),
    "Signalé par : " + who(report.reporter),
    `Auteur ${author} : ${who(report.reported)}`,
    "Envoyé le : " +
      (report.sentAt
        ? new Date(report.sentAt).toLocaleString("fr-FR", {
            timeZone: "Europe/Paris",
          })
        : "?"),
    "",
    label + " :",
    "-----",
    String(report.excerpt || "").slice(0, 1200),
    "-----",
    "",
    "À traiter dans DexVault : Mon compte → 🛡️ Modération (masquer, suspendre ou classer).",
    "",
    "— DexVault" + (origin ? " · " + origin : ""),
  ].join("\n");
  return { subject, text };
}

function emailMessage({ purpose, url, report, account, commu }) {
  if (purpose === "report") return reportMessage(report, url);
  const base =
    purpose === "parent" && commu
      ? MESSAGES.parentCommu
      : MESSAGES[Object.hasOwn(MESSAGES, purpose) ? purpose : "verify"];
  // E-mail au parent : l'adresse du compte concerné, pour le reconnaître.
  const m =
    purpose === "parent" && account
      ? { ...base, intro: `${base.intro} Adresse du compte : ${account}.` }
      : base;
  const link = escape(url);
  const text = `${m.title}\n\n${m.intro}\n\n${url}\n\n${m.validity}\n\n${m.footer}\n\n— DexVault · Chaque carte a sa place.`;
  // Mise en page en tableaux et styles en ligne : la seule forme fiable dans
  // Gmail, Outlook et Apple Mail. Aucune image externe, donc rien de bloqué.
  const html = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${escape(m.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#060e16;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(m.intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#060e16;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
<tr><td style="padding:0 4px 18px;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:bold;color:#f7f8ff;">
<span style="color:#27dcb5;">◆</span> DexVault
</td></tr>
<tr><td style="background:#0d2330;border:1px solid #254957;border-radius:18px;padding:28px 24px;font-family:Arial,Helvetica,sans-serif;">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#f7f8ff;">${escape(m.title)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#c9dde3;">${escape(m.intro)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
<tr><td align="center" bgcolor="#27dcb5" style="border-radius:12px;background:#27dcb5;background-image:linear-gradient(90deg,#148bff,#36ed99);">
<a href="${link}" target="_blank" style="display:block;padding:15px 20px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#06141c;text-decoration:none;border-radius:12px;">${escape(m.button)}</a>
</td></tr>
</table>
<p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#9ab9c4;">${escape(m.validity)}</p>
<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #254957;font-size:12px;line-height:1.5;color:#9ab9c4;">Le bouton ne marche pas ? Copie ce lien dans ton navigateur :<br><a href="${link}" style="color:#27dcb5;word-break:break-all;">${link}</a></p>
</td></tr>
<tr><td style="padding:18px 8px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#7d97a1;text-align:center;">
${escape(m.footer)}<br>DexVault · Chaque carte a sa place.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { subject: m.subject, text, html };
}

module.exports = { emailMessage };
