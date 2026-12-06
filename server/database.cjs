const { Pool } = require("pg");
function database() {
  const pool = new Pool({
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    ssl: { rejectUnauthorized: true },
  });
  pool.on("error", () => console.error("PostgreSQL : connexion interrompue."));
  return {
    query: (sql, params) => pool.query(sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      let broken;
      try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
      } catch (e) {
        // Si l'annulation échoue aussi (connexion coupée), on garde l'erreur
        // d'origine et la connexion est fermée au lieu de revenir dans le pool.
        await client.query("ROLLBACK").catch((error) => (broken = error));
        throw e;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}
module.exports = { database };
