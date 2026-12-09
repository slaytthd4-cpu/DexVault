// Modération (docs/COMMUNAUTE.md, « Brique Modération », migration 016) :
// signalement des nouveautés du fil, file des signalements, contenus masqués
// et comptes suspendus. La base vérifie tout (sécurité par ligne) : seuls les
// modérateurs (table myvault.moderators) lisent les signalements des autres
// et décident ; un compte suspendu ne peut plus rien publier ni écrire.
const { HttpError } = require("./security.cjs");
const { collectionTransaction } = require("./collection.cjs");
const { REASONS } = require("./messages.cjs");
const { blockPlayer } = require("./players.cjs");

const QUEUE_SIZE = 100;
const DECISIONS = {
  hide: "hidden",
  suspend: "suspended",
  dismiss: "dismissed",
};
const POST_KINDS = new Set([
  "post",
  "reply",
  "profile",
  "listing",
  "legit",
  "legit_review",
  "trade_offer",
  "trade_review",
]);
const KINDS = {
  message: "message_reports",
  activity: "content_reports",
  post: "content_reports",
  reply: "content_reports",
  profile: "content_reports",
  listing: "content_reports",
  legit: "content_reports",
  legit_review: "content_reports",
  trade_offer: "content_reports",
  trade_review: "content_reports",
};
const MAX_REASON = 300;

const uuid = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

// Le compte est-il modérateur ? (pour afficher l'entrée « Modération »)
async function isModerator(db, me) {
  if (!me) return false;
  const {
    rows: [row],
  } = await collectionTransaction(db, me, (tx) =>
    tx.query("SELECT myvault.is_moderator() AS ok"),
  );
  return !!row?.ok;
}

async function requireModerator(tx) {
  const {
    rows: [row],
  } = await tx.query("SELECT myvault.is_moderator() AS ok");
  if (!row?.ok) throw new HttpError(403, "Réservé aux modérateurs.");
}

// Texte lisible d'une nouveauté, gardé avec le signalement.
function activityExcerpt(a) {
  const data = a.data || {};
  let line = `Badge : ${a.key}`;
  if (a.kind === "cards") {
    const cards = Array.isArray(data.cards) ? data.cards.slice(0, 6) : [];
    line = `Cartes ajoutées : ${Number(data.count) || 0}`;
    if (cards.length) line += ` (${cards.join(", ")})`;
  }
  return `[nouveauté du fil] ${line}`.slice(0, 1200);
}

// Signaler la nouveauté d'un ami (et le bloquer en même temps si on veut).
// Rend aussi de quoi prévenir le propriétaire (e-mail).
async function reportActivity(db, me, body) {
  if (!uuid(body.id)) throw new HttpError(400, "Nouveauté inconnue.");
  if (!Object.hasOwn(REASONS, body.reason))
    throw new HttpError(400, "Choisis un motif.");
  const thenBlock = body.block === true;
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [a],
    } = await tx.query(
      "SELECT user_id, kind, key, data, created_at FROM myvault.activity_for_report($1)",
      [body.id],
    );
    if (!a) throw new HttpError(404, "Cette nouveauté n’est plus visible.");
    const excerpt = activityExcerpt(a);
    const { rows: saved } = await tx.query(
      `INSERT INTO myvault.content_reports(reporter_id,reported_id,kind,target_id,reason,excerpt)
      VALUES ($1,$2,'activity',$3,$4,$5)
      ON CONFLICT (reporter_id,kind,target_id) DO NOTHING RETURNING created_at`,
      [me, a.user_id, body.id, body.reason, excerpt],
    );
    const person = await reportPeople(tx, me, a.user_id);
    // Bloquer : plus d'abonnement entre vous, comme « Bloquer » sur un profil.
    if (thenBlock) await blockPlayer(tx, me, a.user_id);
    return {
      status: saved.length ? "reported" : "already",
      blocked: thenBlock,
      alert: saved.length
        ? {
            kind: "activity",
            reason: REASONS[body.reason],
            reporter: person(me),
            reported: person(a.user_id),
            excerpt,
            sentAt: a.created_at,
          }
        : null,
    };
  });
}

async function reportPeople(tx, reporter, reported) {
  const { rows } = await tx.query(
    `SELECT u.id, u.display_name, p.handle FROM myvault.users u
    LEFT JOIN myvault.profiles p ON p.user_id = u.id WHERE u.id = ANY($1::uuid[])`,
    [[reporter, reported]],
  );
  return (id) => {
    const row = rows.find((person) => person.id === id);
    return {
      displayName: row?.display_name || "?",
      handle: row?.handle || null,
    };
  };
}

async function reportContent(db, me, { kind, id, reason, block }, testers) {
  if (!POST_KINDS.has(kind) || !uuid(id))
    throw new HttpError(400, "Contenu inconnu.");
  if (!Object.hasOwn(REASONS, reason))
    throw new HttpError(400, "Choisis un motif.");
  return collectionTransaction(db, me, async (tx) => {
    const {
      rows: [report],
    } = await tx
      .query(
        ...(kind === "listing"
          ? [
              "SELECT * FROM myvault.market_report($1,$2,$3)",
              [id, reason, testers],
            ]
          : kind === "legit" || kind === "legit_review"
            ? [
                "SELECT * FROM myvault.legit_report($1,$2,$3,$4)",
                [kind, id, reason, testers],
              ]
            : kind === "trade_offer" || kind === "trade_review"
              ? [
                  "SELECT * FROM myvault.trade_report($1,$2,$3,$4)",
                  [kind, id, reason, testers],
                ]
              : [
                  "SELECT * FROM myvault.new_content_report($1,$2,$3,$4)",
                  [kind, id, reason, testers],
                ]),
      )
      .catch((error) => {
        if (error.code === "P0002")
          throw new HttpError(404, "Ce contenu n’est plus visible.");
        if (error.code === "22023")
          throw new HttpError(404, "Ce contenu ne peut pas être signalé.");
        if (error.code === "54000")
          throw new HttpError(
            429,
            "Tu as atteint la limite. Réessaie plus tard.",
          );
        throw error;
      });
    const person = report.saved
      ? await reportPeople(tx, me, report.reported_id)
      : null;
    if (block === true) await blockPlayer(tx, me, report.reported_id);
    return {
      status: report.saved ? "reported" : "already",
      blocked: block === true,
      alert: report.saved
        ? {
            kind,
            reason: REASONS[reason],
            reporter: person(me),
            reported: person(report.reported_id),
            excerpt: report.excerpt,
            sentAt: report.created_at,
          }
        : null,
    };
  });
}

async function reportPhoto(db, me, id, position) {
  if (!uuid(id)) throw new HttpError(400, "Signalement inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    await requireModerator(tx);
    const {
      rows: [row],
    } = await tx.query("SELECT myvault.post_report_photo($1,$2) AS photo", [
      id,
      position,
    ]);
    return row?.photo;
  });
}

// File des signalements à traiter et comptes suspendus (modérateurs).
async function queue(db, me) {
  return collectionTransaction(db, me, async (tx) => {
    await requireModerator(tx);
    const { rows } = await tx.query(
      "SELECT * FROM myvault.moderation_queue($1)",
      [QUEUE_SIZE],
    );
    const { rows: suspended } = await tx.query(
      "SELECT * FROM myvault.moderation_suspended()",
    );
    const postReportIds = rows
      .filter((row) => ["post", "listing", "legit"].includes(row.kind))
      .map((row) => row.id);
    const photoCounts = new Map();
    if (postReportIds.length) {
      const { rows: counts } = await tx.query(
        "SELECT id, myvault.post_report_photo_count(id) AS count FROM unnest($1::uuid[]) AS u(id)",
        [postReportIds],
      );
      for (const { id, count } of counts) photoCounts.set(id, count);
    }
    const who = (id, name, handle) =>
      id ? { id, displayName: name || "?", handle: handle || null } : null;
    return {
      reports: rows.map((r) => ({
        kind: r.kind,
        id: r.id,
        reason: REASONS[r.reason] || r.reason,
        excerpt: r.excerpt,
        at: r.created_at,
        reporter: who(r.reporter_id, r.reporter_name, r.reporter_handle),
        reported: who(r.reported_id, r.reported_name, r.reported_handle),
        reportedSuspended: r.reported_suspended,
        hidden: r.hidden,
        reportsAgainst: r.reports_against,
        photos: Array.from(
          { length: photoCounts.get(r.id) ?? 0 },
          (_, index) => `/api/moderation/reports/${r.id}/photo/${index + 1}`,
        ),
      })),
      suspended: suspended.map((s) => ({
        id: s.user_id,
        displayName: s.display_name || "?",
        handle: s.handle || null,
        reason: s.reason,
        at: s.created_at,
      })),
    };
  });
}

// Suite donnée à un signalement : masquer le contenu, suspendre l'auteur
// (le contenu est aussi masqué) ou classer sans suite.
async function decide(db, me, body) {
  const table = Object.hasOwn(KINDS, body.kind) ? KINDS[body.kind] : null;
  if (!table || !uuid(body.id))
    throw new HttpError(400, "Signalement inconnu.");
  if (!Object.hasOwn(DECISIONS, body.decision))
    throw new HttpError(400, "Décision non valide.");
  const why = typeof body.reason === "string" ? body.reason.trim() : "";
  if (body.decision === "suspend" && (!why || why.length > MAX_REASON))
    throw new HttpError(
      400,
      "Écris le motif de la suspension (300 caractères au plus).",
    );
  return collectionTransaction(db, me, async (tx) => {
    await requireModerator(tx);
    const message = body.kind === "message";
    const target = message ? "message_id" : "target_id";
    const kind = message ? "" : " AND kind=$2";
    const {
      rows: [report],
    } = await tx.query(
      `SELECT ${target} AS target_id, reported_id, status FROM myvault.${table} WHERE id=$1${kind} FOR UPDATE`,
      message ? [body.id] : [body.id, body.kind],
    );
    if (!report) throw new HttpError(404, "Ce signalement n’existe plus.");
    if (report.status !== "open")
      return { status: report.status, already: true };
    if (body.decision !== "dismiss" && report.target_id)
      await tx.query(
        `INSERT INTO myvault.hidden_content(kind,target_id,created_by) VALUES ($1,$2,$3)
        ON CONFLICT DO NOTHING`,
        [body.kind, report.target_id, me],
      );
    // Profil masqué ou compte suspendu : sa photo de profil importée est
    // retirée (migration 034).
    if (body.kind === "profile" && body.decision !== "dismiss")
      await tx.query("SELECT myvault.avatar_photo_remove($1)", [
        report.reported_id || report.target_id,
      ]);
    if (body.decision === "suspend") {
      if (!report.reported_id || report.reported_id === me)
        throw new HttpError(400, "Ce compte ne peut pas être suspendu.");
      await tx.query(
        `INSERT INTO myvault.suspensions(user_id,reason,created_by) VALUES ($1,$2,$3)
        ON CONFLICT (user_id) DO NOTHING`,
        [report.reported_id, why, me],
      );
    }
    const status = DECISIONS[body.decision];
    await tx.query(
      `UPDATE myvault.${table} SET status=$2, handled_by=$3, handled_at=now() WHERE id=$1`,
      [body.id, status, me],
    );
    return { status };
  });
}

// Lever la suspension d'un compte.
async function unsuspend(db, me, body) {
  if (!uuid(body.id)) throw new HttpError(400, "Joueur inconnu.");
  return collectionTransaction(db, me, async (tx) => {
    await requireModerator(tx);
    const { rows } = await tx.query(
      "DELETE FROM myvault.suspensions WHERE user_id=$1 RETURNING 1",
      [body.id],
    );
    if (!rows.length) throw new HttpError(404, "Ce compte n’est pas suspendu.");
    return { status: "lifted" };
  });
}

// Après un refus de la base (sécurité par ligne), le compte est-il suspendu ?
// (politiques « account_active » de la migration 016)
async function isSuspended(db, me) {
  if (!me) return false;
  const {
    rows: [row],
  } = await collectionTransaction(db, me, (tx) =>
    tx.query("SELECT myvault.is_suspended(myvault.current_user_id()) AS ok"),
  );
  return !!row?.ok;
}
const SUSPENDED_MESSAGE =
  "Ton compte est suspendu : tu ne peux plus publier, réagir ni écrire. Écris-nous si tu penses que c’est une erreur.";

module.exports = {
  isModerator,
  reportActivity,
  reportContent,
  reportPhoto,
  queue,
  decide,
  unsuspend,
  isSuspended,
  SUSPENDED_MESSAGE,
  activityExcerpt,
};
