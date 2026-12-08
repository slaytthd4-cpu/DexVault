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

module.exports = { list, markSeen };
