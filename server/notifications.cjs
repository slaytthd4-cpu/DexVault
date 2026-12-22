const { collectionTransaction } = require("./collection.cjs");
const { communityName, containsContact } = require("./community-text.cjs");

// Notifications de l'Espace Commu (migration 023) : j'aime et réponses sur
// mes publications, nouveaux abonnés et @mentions des 30 derniers jours.
function cleanItem({ actor, excerpt, ...item }) {
  return {
    ...item,
    excerpt: excerpt && !containsContact(excerpt) ? excerpt : "",
    actor: {
      id: actor.id,
      handle: actor.handle,
      displayName: communityName(actor.displayName, actor.handle),
      avatarCardId: actor.avatarCardId,
    },
  };
}

async function list(db, me, testers) {
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [{ result }],
    } = await tx.query("SELECT myvault.my_notifications($1) AS result", [
      testers,
    ]);
    return { items: result.items.map(cleanItem), unread: result.unread };
  });
}

// Ouvrir la page Notifications : tout ce qui est arrivé avant est « vu ».
async function markSeen(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    await tx.query(
      "UPDATE myvault.profiles SET notifications_seen_at=now() WHERE user_id=$1",
      [me],
    );
    return { unread: 0 };
  });
}

// Notification sur le téléphone d'un événement de l'Espace Commu (migration
// 036) : le texte cité est retiré s'il contient un moyen de contact, comme
// dans la cloche.
function quote(text) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean || containsContact(clean)) return "";
  return clean.length > 100 ? clean.slice(0, 99) + "…" : clean;
}

function pushEvent(kind, sender, details = {}) {
  const name = communityName(sender.displayName, sender.handle);
  const said = quote(details.text);
  const post = "/?vue=communaute&post=" + details.postId;
  const quoted = said ? "« " + said + " »" : "";
  switch (kind) {
    case "reply":
      return {
        type: "publications",
        from: name,
        title: `${name} a répondu à ta publication`,
        body: quoted,
        many: "ont répondu à ta publication.",
        url: post,
        tag: "post-" + details.postId,
      };
    case "mention":
      return {
        type: "publications",
        from: name,
        title: `${name} t’a mentionné`,
        body: quoted,
        url: post,
        tag: "mention-" + details.postId,
      };
    case "trade_review":
      return {
        type: "echanges",
        from: name,
        title: `${name} t’a laissé un avis`,
        body: `${"★".repeat(details.stars)}${"☆".repeat(5 - details.stars)} après votre échange`,
        url: "/?vue=notifications",
        tag: "avis",
      };
    case "legit_review":
      return {
        type: "authentification",
        from: name,
        title: `${name} a donné son avis sur ta carte`,
        body: quoted,
        many: "ont donné leur avis sur ta carte.",
        url: "/?vue=communaute&authentification=" + details.checkId,
        tag: "legit-" + details.checkId,
      };
    default:
      throw Error("Notification inconnue : " + kind);
  }
}

module.exports = { list, markSeen, pushEvent };
