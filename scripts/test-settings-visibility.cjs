// Réglages du compte : export de la collection en ligne et import d'un fichier
// exporté (demande d'Evan du 10/12/2026), sans l'ancien import depuis le
// navigateur (export-local / preview-local).
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const elements = {};
const panel = {
  innerHTML: "",
  querySelector(selector) {
    assert.ok(
      ["#export", "#import", "#import-file"].includes(selector),
      selector,
    );
    return (elements[selector] ??= { onclick: null, onchange: null });
  },
};
const context = {
  state: { cards: [{ id: "a" }], binders: [], wishes: [], lists: [] },
  catalog: { cards: Array(10), sets: Array(2) },
};
vm.createContext(context);
vm.runInContext(fs.readFileSync("dist/js/core/settings.js", "utf8"), context);
context.renderAccountSettings(panel);
assert.match(panel.innerHTML, /id="export"/);
assert.match(panel.innerHTML, /Importer ma collection/);
assert.match(panel.innerHTML, /type="file" id="import-file" accept="\.json/);
assert.match(panel.innerHTML, /10 cartes et 2 extensions/);
assert.doesNotMatch(panel.innerHTML, /export-local|preview-local/);
assert.equal(typeof elements["#export"].onclick, "function");
assert.equal(typeof elements["#import"].onclick, "function");
assert.equal(typeof elements["#import-file"].onchange, "function");
console.log(
  "PASS: réglages du compte — export et import d'un fichier de collection, sans ancien import du navigateur.",
);
