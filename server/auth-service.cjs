const {
  HttpError,
  digest,
  randomToken,
  mac,
  hashPassword,
  verifyPassword,
  validatePassword,
  emailAddress,
  displayName,
} = require("./security.cjs");
const { handle: playerHandle } = require("./profile.cjs");
const REMEMBER_SECONDS = 400 * 86400;
const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  displayName: u.display_name,
  emailVerified: !!u.email_verified_at,
  // Moins de 15 ans sans l'accord d'un parent : compte en attente.
  parentPending: !!u.parent_pending,
  // Accès à l'Espace Commu selon l'âge (migration 038) : « ok », « missing »
  // (date jamais donnée : compte d'avant la migration 021), « too_young »
  // (moins de 13 ans) ou « parent » (13-14 ans, accord du parent attendu).
  commuAge: u.commu_age || "ok",
  // 13-14 ans : l'adresse d'un parent est-elle déjà donnée ?
  ...(u.commu_age === "parent" ? { parentAsked: !!u.parent_asked } : {}),
});
// Comptes en attente de l'accord d'un parent (migration 021). Un compte qui
// a donné sa date à l'entrée de l'Espace Commu (migration 038) garde sa
// collection : seul l'Espace Commu attend l'accord (COMMU_AGE).
const PARENT_PENDING = `(u.birth_date IS NOT NULL AND u.birth_date > current_date - interval '15 years'
  AND u.parent_consent_at IS NULL AND u.age_asked_at IS NULL) AS parent_pending,
  CASE WHEN u.birth_date IS NULL THEN 'missing'
    WHEN u.birth_date > current_date - interval '13 years' THEN 'too_young'
    WHEN u.birth_date > current_date - interval '15 years' AND u.parent_consent_at IS NULL THEN 'parent'
    ELSE 'ok' END AS commu_age,
  (u.parent_email IS NOT NULL) AS parent_asked`;
// Date de naissance « AAAA-MM-JJ » : âge en années révolues au jour donné.
function ageOn(birth, today = new Date()) {
  const [y, m, d] = birth.split("-").map(Number);
  let age = today.getUTCFullYear() - y;
  const month = today.getUTCMonth() + 1;
  if (month < m || (month === m && today.getUTCDate() < d)) age--;
  return age;
}
function birthDate(value) {
  const text = typeof value === "string" ? value.trim() : "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const date = match && new Date(text + "T00:00:00Z");
  if (
    !match ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== text ||
    date > new Date() ||
    ageOn(text) > 120
  )
    throw new HttpError(400, "Indique ta date de naissance.");
  return text;
}
class AuthService {
  constructor(db, { secret, origin, mailer = null, onError }) {
    Object.assign(this, { db, secret, origin, mailer, onError });
  }
  async limit(kind, value, max, seconds, message) {
    const bucket = kind + ":" + mac(this.secret, String(value));
    const r = await this.db.query(
      `INSERT INTO myvault_auth.rate_limits(bucket,hits,expires_at)
      VALUES ($1,1,now()+$2*interval '1 second') ON CONFLICT(bucket) DO UPDATE SET
      hits=CASE WHEN myvault_auth.rate_limits.expires_at<=now() THEN 1 ELSE myvault_auth.rate_limits.hits+1 END,
      expires_at=CASE WHEN myvault_auth.rate_limits.expires_at<=now() THEN now()+$2*interval '1 second' ELSE myvault_auth.rate_limits.expires_at END
      RETURNING hits`,
      [bucket, seconds],
    );
    if (r.rows[0].hits > max)
      throw new HttpError(
        429,
        message ||
          "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
      );
  }
  async createSession(tx, userId, oldToken, rememberMe) {
    if (oldToken)
      await tx.query("DELETE FROM myvault_auth.sessions WHERE token_hash=$1", [
        digest(oldToken),
      ]);
    const token = randomToken();
    await tx.query(
      `INSERT INTO myvault_auth.sessions(token_hash,user_id,expires_at,idle_expires_at)
      VALUES ($1,$2,
        now()+CASE WHEN $3 THEN $4*interval '1 second' ELSE interval '7 days' END,
        CASE WHEN $3 THEN 'infinity'::timestamptz ELSE now()+interval '1 day' END)`,
      [digest(token), userId, rememberMe === true, REMEMBER_SECONDS],
    );
    // Borne le nombre de sessions actives d'un compte.
    await tx.query(
      `DELETE FROM myvault_auth.sessions WHERE token_hash IN
      (SELECT token_hash FROM myvault_auth.sessions WHERE user_id=$1 ORDER BY created_at DESC,token_hash LIMIT ALL OFFSET 10)`,
      [userId],
    );
    return token;
  }
  async register(body, ip, oldToken) {
    await this.limit("register-ip", ip, 5, 3600);
    await this.limit("register-global", "all", 100, 3600);
    // Le pseudo de l'inscription est le @pseudo unique : majuscules gardées
    // pour l'affichage (« SlayTthd »), recherche en minuscules (@slaytthd).
    const email = emailAddress(body.email),
      pseudo = playerHandle(body.displayName),
      name = displayName(String(body.displayName).trim().replace(/^@/, ""));
    if (!pseudo) throw new HttpError(400, "Choisis ton pseudo.");
    // Âge : 13 ans minimum ; avant 15 ans, l'accord d'un parent par e-mail.
    const born = birthDate(body.birthDate);
    const age = ageOn(born);
    if (age < 13)
      throw new HttpError(
        403,
        "Il faut avoir au moins 13 ans pour créer un compte DexVault.",
      );
    let parent = null;
    if (age < 15) {
      parent = emailAddress(body.parentEmail);
      if (parent === email)
        throw new HttpError(
          400,
          "L’adresse du parent doit être différente de la tienne.",
        );
    }
    if (body.acceptTerms !== true)
      throw new HttpError(
        400,
        "Accepte la politique de confidentialité pour créer ton compte.",
      );
    if (body.password !== body.confirmPassword)
      throw new HttpError(400, "Les mots de passe ne correspondent pas.");
    const hash = await hashPassword(body.password);
    try {
      const result = await this.db.transaction(async (tx) => {
        const {
          rows: [user],
        } = await tx.query(
          `INSERT INTO myvault.users(email,display_name,password_hash,birth_date,parent_email)
          VALUES ($1,$2,$3,$4,$5)
          RETURNING id,email,display_name,email_verified_at,
            ($6::boolean) AS parent_pending,
            CASE WHEN $6::boolean THEN 'parent' ELSE 'ok' END AS commu_age,
            ($6::boolean) AS parent_asked`,
          [email, name, hash, born, parent, parent !== null],
        );
        await tx.query("SELECT set_config('myvault.user_id',$1,true)", [
          user.id,
        ]);
        await tx.query(
          "INSERT INTO myvault.profiles(user_id,handle) VALUES ($1,$2)",
          [user.id, pseudo],
        );
        return {
          user: publicUser(user),
          token: await this.createSession(
            tx,
            user.id,
            oldToken,
            body.rememberMe,
          ),
        };
      });
      if (this.mailer) {
        await this.issueMail(result.user.id, "verify").catch(() => {});
        if (parent)
          await this.issueMail(result.user.id, "parent").catch(() => {});
      }
      return result;
    } catch (e) {
      if (
        e.code === "23505" &&
        (e.table === "profiles" ||
          /profiles|handle/.test(String(e.constraint || e.message)))
      )
        throw new HttpError(
          409,
          "Ce pseudo est déjà pris. Choisis-en un autre.",
        );
      if (e.code === "23505")
        throw new HttpError(
          409,
          "Création impossible avec ces informations. Essayez de vous connecter ou de récupérer votre compte.",
        );
      throw e;
    }
  }
  async login(body, ip, oldToken) {
    await this.limit("login-ip", ip, 40, 900);
    // « E-mail ou pseudo » : sans @ au milieu, c'est un pseudo (migration 035).
    const typed = typeof body.email === "string" ? body.email.trim() : "";
    const pseudo = /^@?[A-Za-z0-9_]{3,20}$/.test(typed)
      ? typed.replace(/^@/, "").toLowerCase()
      : null;
    const email = pseudo ? null : emailAddress(typed);
    // Les pseudos sont publics : n'importe qui peut bloquer celui d'un autre.
    // Le message rappelle alors que l'e-mail, compté à part, marche toujours.
    await this.limit(
      "login-email",
      email || "@" + pseudo,
      10,
      900,
      pseudo
        ? "Trop d'essais avec ce pseudo. Connecte-toi avec ton e-mail, ou réessaie dans 15 minutes."
        : undefined,
    );
    const {
      rows: [user],
    } = await this.db.query(
      `SELECT u.id,u.email,u.display_name,u.email_verified_at,u.password_hash,${PARENT_PENDING}
      FROM myvault.users u WHERE ${pseudo ? "u.id=myvault.login_user_by_handle($1)" : "u.email=$1"}`,
      [email || pseudo],
    );
    if (!(await verifyPassword(body.password, user?.password_hash)))
      throw new HttpError(401, "E-mail, pseudo ou mot de passe incorrect.");
    return this.db.transaction(async (tx) => {
      // Un changement de mot de passe concurrent ne doit pas rouvrir une ancienne session.
      const {
        rows: [fresh],
      } = await tx.query(
        `SELECT u.id,u.email,u.display_name,u.email_verified_at,u.password_hash,${PARENT_PENDING}
        FROM myvault.users u WHERE u.id=$1 FOR UPDATE`,
        [user.id],
      );
      if (!fresh || fresh.password_hash !== user.password_hash)
        throw new HttpError(401, "E-mail, pseudo ou mot de passe incorrect.");
      return {
        user: publicUser(fresh),
        token: await this.createSession(
          tx,
          fresh.id,
          oldToken,
          body.rememberMe,
        ),
      };
    });
  }
  async session(token) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token))
      return null;
    // L'échéance d'inactivité infinie distingue les sessions renouvelables.
    const {
      rows: [user],
    } = await this.db.query(
      `WITH active AS (
      UPDATE myvault_auth.sessions SET
        expires_at=CASE WHEN idle_expires_at='infinity' THEN now()+$2*interval '1 second' ELSE expires_at END,
        idle_expires_at=CASE WHEN idle_expires_at='infinity' THEN idle_expires_at ELSE LEAST(expires_at,now()+interval '1 day') END
      WHERE token_hash=$1 AND expires_at>now() AND idle_expires_at>now()
      RETURNING user_id,idle_expires_at='infinity' AS remember_me)
      SELECT u.id,u.email,u.display_name,u.email_verified_at,a.remember_me,${PARENT_PENDING}
      FROM myvault.users u JOIN active a ON a.user_id=u.id`,
      [digest(token), REMEMBER_SECONDS],
    );
    return user
      ? { user: publicUser(user), rememberMe: user.remember_me }
      : null;
  }
  // Droit à l'effacement : collection puis compte, après le mot de passe.
  // Sessions et liens e-mail sont supprimés avec le compte (ON DELETE CASCADE).
  async deleteAccount(userId, password) {
    await this.limit("delete-account", userId, 5, 3600);
    const {
      rows: [user],
    } = await this.db.query(
      "SELECT password_hash FROM myvault.users WHERE id=$1",
      [userId],
    );
    if (!(await verifyPassword(password, user?.password_hash)))
      throw new HttpError(401, "Mot de passe incorrect.");
    await this.db.transaction(async (tx) => {
      await tx.query("SELECT set_config('myvault.user_id',$1,true)", [userId]);
      await tx.query(
        "DELETE FROM myvault.collection_snapshots WHERE owner_id=$1",
        [userId],
      );
      await tx.query("DELETE FROM myvault.value_history WHERE owner_id=$1", [
        userId,
      ]);
      await tx.query("DELETE FROM myvault.profiles WHERE user_id=$1", [userId]);
      const { rows } = await tx.query(
        "DELETE FROM myvault.users WHERE id=$1 AND password_hash=$2 RETURNING id",
        [userId, user.password_hash],
      );
      if (rows.length !== 1)
        throw new HttpError(
          409,
          "Le mot de passe vient de changer. Reconnectez-vous puis réessayez.",
        );
    });
  }
  async logout(token) {
    if (token)
      await this.db.query(
        "DELETE FROM myvault_auth.sessions WHERE token_hash=$1",
        [digest(token)],
      );
  }
  async issueMail(userId, purpose) {
    if (!this.mailer)
      throw new HttpError(
        503,
        "Les e-mails de récupération ne sont pas encore disponibles.",
      );
    const token = randomToken();
    const email = await this.db.transaction(async (tx) => {
      const {
        rows: [u],
      } = await tx.query(
        `SELECT email,email_verified_at,parent_email,parent_consent_at,age_asked_at
        FROM myvault.users WHERE id=$1 FOR UPDATE`,
        [userId],
      );
      if (!u || (purpose === "verify" && u.email_verified_at)) return null;
      if (purpose === "parent" && (!u.parent_email || u.parent_consent_at))
        return null;
      await tx.query(
        "DELETE FROM myvault_auth.tokens WHERE user_id=$1 AND purpose=$2",
        [userId, purpose],
      );
      await tx.query(
        `INSERT INTO myvault_auth.tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,$3,now()+$4*interval '1 minute')`,
        [
          digest(token),
          userId,
          purpose,
          { reset: 30, verify: 1440, parent: 10080 }[purpose],
        ],
      );
      // Compte d'avant l'âge à l'inscription : l'accord ouvre l'Espace Commu.
      return purpose === "parent"
        ? { to: u.parent_email, account: u.email, commu: !!u.age_asked_at }
        : { to: u.email };
    });
    if (email)
      await this.mailer({
        ...email,
        purpose,
        url: `${this.origin}/connexion#account=${purpose}&token=${token}`,
      });
  }
  // Date de naissance demandée à l'entrée de l'Espace Commu, pour un compte
  // qui n'en a pas (migration 038) : mêmes règles qu'à l'inscription, mais la
  // collection reste ouverte. Une date donnée ne change plus.
  async declareAge(userId, body) {
    await this.limit("age", userId, 10, 3600);
    const result = await this.db.transaction(async (tx) => {
      const {
        rows: [u],
      } = await tx.query(
        `SELECT email,to_char(birth_date,'YYYY-MM-DD') AS born,parent_email,parent_consent_at
        FROM myvault.users WHERE id=$1 FOR UPDATE`,
        [userId],
      );
      if (!u) throw new HttpError(401, "Reconnectez-vous pour continuer.");
      // Date déjà donnée : seule l'adresse d'un parent peut manquer (un
      // joueur de moins de 13 ans qui a eu 13 ans depuis).
      const born = u.born || birthDate(body.birthDate);
      const age = ageOn(born);
      if (
        u.born &&
        !(age >= 13 && age < 15 && !u.parent_email && !u.parent_consent_at)
      )
        throw new HttpError(409, "Ta date de naissance est déjà enregistrée.");
      let parent = null;
      if (age >= 13 && age < 15) {
        parent = emailAddress(body.parentEmail);
        if (parent === u.email)
          throw new HttpError(
            400,
            "L’adresse du parent doit être différente de la tienne.",
          );
      }
      if (u.born)
        await tx.query("UPDATE myvault.users SET parent_email=$2 WHERE id=$1", [
          userId,
          parent,
        ]);
      else
        await tx.query(
          "UPDATE myvault.users SET birth_date=$2,parent_email=$3,age_asked_at=now() WHERE id=$1",
          [userId, born, parent],
        );
      return { commuAge: age < 13 ? "too_young" : parent ? "parent" : "ok" };
    });
    if (result.commuAge === "parent" && this.mailer)
      await this.issueMail(userId, "parent").catch(() => {});
    return result;
  }
  async forgot(body, ip) {
    if (!this.mailer)
      throw new HttpError(
        503,
        "La récupération par e-mail n’est pas encore disponible.",
      );
    await this.limit("forgot-ip", ip, 10, 3600);
    const email = emailAddress(body.email);
    await this.limit("forgot-email", email, 3, 3600);
    const {
      rows: [u],
    } = await this.db.query("SELECT id FROM myvault.users WHERE email=$1", [
      email,
    ]);
    // La durée d'un envoi SMTP ne doit pas révéler l'existence du compte.
    if (u)
      setImmediate(() => {
        this.issueMail(u.id, "reset").catch(() =>
          this.onError?.("password_reset_email_failed"),
        );
      });
    return {
      message:
        "Si un compte correspond à cette adresse, un lien de récupération vous sera envoyé.",
    };
  }
  async consumeToken(token, purpose, password) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new HttpError(400, "Ce lien est invalide ou a expiré.");
    const hash = purpose === "reset" ? await hashPassword(password) : null;
    await this.db.transaction(async (tx) => {
      const {
        rows: [ticket],
      } = await tx.query(
        "SELECT user_id FROM myvault_auth.tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now()",
        [digest(token), purpose],
      );
      if (!ticket)
        throw new HttpError(400, "Ce lien est invalide ou a expiré.");
      await tx.query("SELECT id FROM myvault.users WHERE id=$1 FOR UPDATE", [
        ticket.user_id,
      ]);
      const used = await tx.query(
        "DELETE FROM myvault_auth.tokens WHERE token_hash=$1 AND purpose=$2 AND expires_at>now() RETURNING user_id",
        [digest(token), purpose],
      );
      if (!used.rows.length)
        throw new HttpError(400, "Ce lien est invalide ou a expiré.");
      if (purpose === "reset") {
        await tx.query(
          "UPDATE myvault.users SET password_hash=$1 WHERE id=$2",
          [hash, ticket.user_id],
        );
        await tx.query("DELETE FROM myvault_auth.sessions WHERE user_id=$1", [
          ticket.user_id,
        ]);
        await tx.query(
          "DELETE FROM myvault_auth.tokens WHERE user_id=$1 AND purpose='reset'",
          [ticket.user_id],
        );
      } else if (purpose === "parent")
        await tx.query(
          "UPDATE myvault.users SET parent_consent_at=now() WHERE id=$1 AND parent_consent_at IS NULL",
          [ticket.user_id],
        );
      else
        await tx.query(
          "UPDATE myvault.users SET email_verified_at=now() WHERE id=$1",
          [ticket.user_id],
        );
    });
  }
  async cleanup() {
    await this.db.query(
      "DELETE FROM myvault_auth.sessions WHERE expires_at<=now() OR idle_expires_at<=now()",
    );
    await this.db.query(
      "DELETE FROM myvault_auth.tokens WHERE expires_at<=now()",
    );
    await this.db.query(
      "DELETE FROM myvault_auth.rate_limits WHERE expires_at<=now()",
    );
  }
}
module.exports = {
  ageOn,
  AuthService,
  REMEMBER_SECONDS,
};
