const { HttpError } = require("./security.cjs");

const {
  coverColors,
  coverPatterns,
  coverExclusives,
} = require("../dist/js/binders/cover-options.js");

// Identifiants internes : exemplaire (`recordId`), classeur, liste.
const id = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value);
// Références publiques du catalogue (`cardId`). Le catalogue réel contient des
// points (`sv03.5-001`, `swsh12.5-001`) et deux Zarbi (`exu-!`, `exu-%3F`).
// Ce format reste fermé : il commence par une lettre ou un chiffre, n'accepte
// que `.`, `_`, `-`, `!` et la seule séquence `%3F` (« ? » encodé), sans
// `..`, espace, barre oblique, guillemet ni chevron.
const catalogId = (value) =>
  typeof value === "string" &&
  value.length <= 120 &&
  /^[A-Za-z0-9](?:[A-Za-z0-9._!-]|%3F)*$/.test(value) &&
  !value.includes("..");
const text = (value, max) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  !value.includes("\0");
const object = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);
const array = (value, max) => Array.isArray(value) && value.length <= max;
const optionalText = (value, max) =>
  value == null || value === "" || text(value, max);
const optionalCents = (value) =>
  value == null ||
  (Number.isSafeInteger(value) && value >= 0 && value <= 999999999999999);

function validCopyDetails(details) {
  if (details == null) return true;
  if (
    !object(details) ||
    !optionalText(details.condition, 40) ||
    !optionalText(details.grade, 80) ||
    !optionalText(details.source, 160) ||
    !optionalText(details.notes, 2000) ||
    !optionalCents(details.purchasePriceCents) ||
    !optionalCents(details.estimatedValueCents)
  )
    return false;
  const date = details.purchaseDate;
  if (date == null || date === "") return true;
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    date.startsWith("0000")
  )
    return false;
  const instant = new Date(date);
  return (
    Number.isFinite(instant.getTime()) &&
    instant.toISOString().slice(0, 10) === date
  );
}

function validateCollection(state) {
  const invalid = () => {
    throw new HttpError(400, "La collection contient des données non valides.");
  };
  if (
    !object(state) ||
    !array(state.cards, 40000) ||
    !array(state.binders, 1000) ||
    !array(state.wishes, 1000) ||
    !array(state.lists, 1000)
  )
    invalid();

  const cards = new Map();
  for (const card of state.cards) {
    if (
      !object(card) ||
      !id(card.id) ||
      cards.has(card.id) ||
      !text(card.name, 250) ||
      (card.cardId && !catalogId(card.cardId)) ||
      !optionalText(card.variant, 120) ||
      !validCopyDetails(card.details) ||
      (card.binder && !id(card.binder)) ||
      !Number.isSafeInteger(card.qty) ||
      card.qty < 1 ||
      card.qty > 100000
    )
      invalid();
    cards.set(card.id, card);
  }
  const binders = new Set(),
    placed = new Set();
  for (const binder of state.binders) {
    if (
      !object(binder) ||
      !id(binder.id) ||
      binders.has(binder.id) ||
      !text(binder.name, 70) ||
      !optionalText(binder.icon, 32) ||
      (binder.cover != null &&
        (!object(binder.cover) ||
          typeof binder.cover.color !== "string" ||
          !Object.hasOwn(coverColors, binder.cover.color) ||
          typeof binder.cover.pattern !== "string" ||
          !Object.hasOwn(coverPatterns, binder.cover.pattern) ||
          (binder.cover.art != null &&
            (typeof binder.cover.art !== "string" ||
              !Object.hasOwn(coverExclusives, binder.cover.art))) ||
          (binder.cover.fond != null &&
            typeof binder.cover.fond !== "boolean"))) ||
      ![9, 12].includes(binder.pageSize) ||
      !Number.isInteger(binder.pageCount) ||
      binder.pageCount < 1 ||
      binder.pageCount > 5000 ||
      !array(binder.slots, binder.pageSize * binder.pageCount)
    )
      invalid();
    binders.add(binder.id);
    for (const slot of binder.slots) {
      if (slot === null) continue;
      if (
        !object(slot) ||
        (slot.cardId && !catalogId(slot.cardId)) ||
        !optionalText(slot.name, 250) ||
        !optionalText(slot.variant, 120)
      )
        invalid();
      if (slot.reserved === true) {
        if (!catalogId(slot.cardId) || slot.recordId) invalid();
      } else {
        const card = cards.get(slot.recordId);
        if (
          !card ||
          placed.has(card.id) ||
          card.binder !== binder.id ||
          (card.cardId || "") !== (slot.cardId || "")
        )
          invalid();
        placed.add(card.id);
      }
    }
  }
  for (const card of cards.values()) {
    if (card.binder && !placed.has(card.id)) invalid();
  }

  for (const lists of [state.wishes, state.lists]) {
    const ids = new Set();
    for (const list of lists) {
      if (
        !object(list) ||
        !id(list.id) ||
        ids.has(list.id) ||
        !text(list.name, 70) ||
        !array(list.entries, 40000)
      )
        invalid();
      ids.add(list.id);
      for (const entry of list.entries) {
        if (
          !object(entry) ||
          (entry.cardId && !catalogId(entry.cardId)) ||
          !optionalText(entry.name, 250)
        )
          invalid();
      }
    }
  }
  return state;
}

module.exports = { validateCollection, catalogId };
