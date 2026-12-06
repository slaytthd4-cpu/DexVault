// Transactions PostgreSQL du serveur (server/database.cjs), avec un faux pool :
// l'erreur d'origine est toujours rendue, et une connexion dont l'annulation
// échoue est fermée au lieu de revenir dans le pool.
const assert = require("node:assert/strict");
const Module = require("node:module");

let failRollback = false;
const released = [];
const client = {
  async query(sql) {
    if (sql === "ROLLBACK" && failRollback) throw Error("connexion coupée");
    return { rows: [] };
  },
  release: (error) => released.push(error),
};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "pg")
    return {
      Pool: class {
        on() {}
        connect() {
          return client;
        }
      },
    };
  return load.call(this, request, ...rest);
};
const { database } = require("../server/database.cjs");
Module._load = load;
const db = database();

(async () => {
  assert.equal(await db.transaction(async () => 42), 42);
  assert.equal(released.pop(), undefined, "connexion rendue au pool");
  await assert.rejects(
    db.transaction(async () => {
      throw Error("refus métier");
    }),
    /refus métier/,
  );
  assert.equal(
    released.pop(),
    undefined,
    "annulation réussie : connexion gardée",
  );
  failRollback = true;
  await assert.rejects(
    db.transaction(async () => {
      throw Error("refus métier");
    }),
    /refus métier/,
    "l'erreur d'origine n'est pas masquée",
  );
  assert.match(released.pop().message, /connexion coupée/, "connexion fermée");
  console.log(
    "PASS: transactions — résultat, annulation, erreur d'origine gardée et connexion fermée si l'annulation échoue.",
  );
})();
