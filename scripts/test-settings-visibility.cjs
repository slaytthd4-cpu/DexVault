// Réglages du compte : export de la collection en ligne, sans ancien import depuis le navigateur.
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const button = { onclick: null };
const panel = {
  innerHTML: "",
  querySelector(selector) {
    assert.equal(selector, "#export");
    return button;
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
assert.match(panel.innerHTML, /10 cartes et 2 extensions/);
assert.doesNotMatch(panel.innerHTML, /export-local|preview-local|Importer/);
assert.equal(typeof button.onclick, "function");
console.log(
  "PASS: réglages du compte — export de la collection, sans ancien import du navigateur.",
);
