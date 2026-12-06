// E-mails de DexVault : HTML aux couleurs de l'appli et texte de secours, lien intact et échappé.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { emailMessage } = require("../server/emails.cjs");

execFileSync(process.execPath, ["--check", "server/start.cjs"]);
const url = "https://dexvault.fr/connexion#account=reset&token=abc_DEF-123";
for (const purpose of ["reset", "verify"]) {
  const m = emailMessage({ purpose, url });
  assert.match(m.subject, /^DexVault — /);
  assert(m.text.includes(url), "le texte contient le lien exact");
  assert(
    m.html.includes(`href="${url.replace("&", "&amp;")}"`),
    "le bouton pointe vers le lien, échappé",
  );
  assert(!m.html.includes("&token"), "aucun & non échappé dans le HTML");
  assert.doesNotMatch(m.html, /<img|<script|src=/i, "aucune image ni script");
  assert.match(m.html, /lang="fr"/);
}
assert.match(emailMessage({ purpose: "reset", url }).text, /30 minutes/);
assert.match(emailMessage({ purpose: "verify", url }).text, /24 heures/);
// Un lien piégé ne peut pas sortir de l'attribut href.
const evil = emailMessage({ purpose: "reset", url: 'https://x/"><b>' }).html;
assert(!evil.includes('"><b>'));
// Signalement : texte simple, sans HTML.
const report = emailMessage({
  purpose: "report",
  url: "https://dexvault.fr",
  report: {
    reason: "Arnaque",
    reporter: { displayName: "Alice", handle: "alice" },
    reported: { displayName: "Bob", handle: "bob" },
    excerpt: "Envoie-moi 50 € <b>vite</b>",
    sentAt: "2026-12-04T10:00:00Z",
  },
});
assert.equal(report.subject, "DexVault — message signalé : Arnaque");
assert.equal(report.html, undefined);
assert.match(report.text, /Signalé par : Alice \(@alice\)/);
assert.match(report.text, /Auteur du message : Bob \(@bob\)/);
assert.match(report.text, /Envoie-moi 50 € <b>vite<\/b>/);
console.log(
  "PASS: e-mails — HTML aux couleurs de DexVault et texte de secours, lien exact et échappé, aucune image ni script.",
);
