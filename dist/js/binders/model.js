const BinderModel = {
  bulkPlan(b, count, start = 0) {
    if (
      !Number.isInteger(count) ||
      count < 0 ||
      !Number.isInteger(start) ||
      start < 0
    )
      throw Error("Sélection invalide");
    const positions = [];
    let index = start;
    while (positions.length < count) {
      if (!b.slots[index]) positions.push(index);
      index++;
    }
    const pages = Math.max(b.pageCount, Math.ceil(index / b.pageSize));
    return { positions, extraPages: pages - b.pageCount, pages };
  },
  putMany(state, b, cards, start, variant, kind, makeId) {
    if (!["new", "reserve"].includes(kind) || cards.some((c) => !c?.id))
      throw Error("Sélection invalide");
    const plan = this.bulkPlan(b, cards.length, start);
    cards.forEach((card, i) =>
      this.put(state, b, plan.positions[i], card, variant, kind, makeId()),
    );
    b.pageCount = plan.pages;
    return plan.positions;
  },
  ensure(state, b) {
    b.pageSize = b.pageSize === 12 ? 12 : 9;
    b.slots = Array.isArray(b.slots) ? b.slots : [];
    const records = state.cards.filter((r) => r.binder === b.id),
      byId = new Map(records.map((r) => [r.id, r])),
      placed = new Set();
    b.slots = b.slots.map((slot) => {
      if (!slot) return null;
      if (slot.recordId) {
        const r = byId.get(slot.recordId);
        if (!r) return { ...slot, recordId: null, reserved: true };
        if (placed.has(r.id)) return null;
        placed.add(r.id);
        return {
          ...slot,
          cardId: r.cardId,
          name: r.name,
          variant: r.variant,
          reserved: false,
        };
      }
      return slot;
    });
    for (const r of records)
      if (!placed.has(r.id)) {
        const slot = {
            recordId: r.id,
            cardId: r.cardId,
            name: r.name,
            variant: r.variant,
            reserved: false,
          },
          empty = b.slots.indexOf(null);
        if (empty >= 0) b.slots[empty] = slot;
        else b.slots.push(slot);
      }
    b.pageCount = Math.max(
      1,
      Number(b.pageCount) || 1,
      Math.ceil(b.slots.length / b.pageSize),
    );
    return b;
  },
  resize(b, size) {
    const capacity = b.pageCount * b.pageSize;
    b.pageSize = size === 12 ? 12 : 9;
    b.pageCount = Math.max(
      1,
      Math.ceil(Math.max(capacity, b.slots.length) / b.pageSize),
    );
  },
  swap(b, a, z) {
    if (
      a < 0 ||
      z < 0 ||
      a >= b.pageCount * b.pageSize ||
      z >= b.pageCount * b.pageSize
    )
      throw Error("Emplacement invalide");
    const x = b.slots[a] || null;
    b.slots[a] = b.slots[z] || null;
    b.slots[z] = x;
  },
  pageContent(b, page) {
    const start = page * b.pageSize,
      content = { cards: 0, reserved: 0 };
    for (let i = start; i < start + b.pageSize; i++) {
      const slot = b.slots[i];
      if (slot?.reserved) content.reserved++;
      else if (slot) content.cards++;
    }
    return content;
  },
  removePage(state, b, page) {
    if (!Number.isInteger(page) || page < 0 || page >= b.pageCount)
      throw Error("Cette page n’existe plus.");
    if (b.pageCount <= 1)
      throw Error("Un classeur garde toujours au moins une page.");
    const start = page * b.pageSize,
      removed = b.slots.slice(start, start + b.pageSize);
    // Les pages suivantes avancent d'une page, dans le même ordre.
    if (b.slots.length > start) b.slots.splice(start, b.pageSize);
    b.pageCount--;
    // Les cartes de la page restent dans la collection et deviennent « à ranger ».
    let copies = 0;
    for (const slot of removed) {
      if (!slot?.recordId) continue;
      if (b.slots.some((other) => other?.recordId === slot.recordId)) continue;
      const record = state.cards.find((r) => r.id === slot.recordId);
      if (record && record.binder === b.id) {
        record.binder = "";
        copies += Number(record.qty || 1);
      }
    }
    return { copies, reserved: removed.filter((s) => s?.reserved).length };
  },
  removeBinder(state, binderId) {
    const index = state.binders.findIndex((b) => b.id === binderId);
    if (index < 0) throw Error("Ce classeur n’existe plus.");
    const binder = state.binders[index];
    let copies = 0;
    // Les exemplaires sont conservés et deviennent « à ranger » : seul le champ
    // `binder` est vidé, sans suppression, fusion ni duplication.
    for (const record of state.cards)
      if (record.binder === binderId) {
        record.binder = "";
        copies += Number(record.qty || 1);
      }
    const reserved = binder.slots.filter((slot) => slot?.reserved).length;
    state.binders.splice(index, 1);
    return { copies, reserved, pages: binder.pageCount };
  },
  clear(state, b, index) {
    const slot = b.slots[index];
    if (slot?.recordId) {
      const r = state.cards.find((r) => r.id === slot.recordId);
      if (r) r.binder = "";
    }
    b.slots[index] = null;
  },
  put(state, b, index, card, variant, kind, id) {
    if (b.slots[index]) throw Error("Cet emplacement est déjà occupé.");
    if (kind === "reserve") {
      b.slots[index] = {
        cardId: card.id,
        name: card.name,
        variant,
        reserved: true,
      };
      return;
    }
    let record;
    if (kind.startsWith("existing:")) {
      const old = state.cards.find(
        (r) => r.id === kind.slice(9) && r.cardId === card.id && !r.binder,
      );
      if (!old) throw Error("Cet exemplaire n’est plus disponible.");
      if (Number(old.qty) > 1) {
        old.qty--;
        record = { ...old, id, qty: 1, binder: b.id };
        state.cards.push(record);
      } else {
        record = old;
        record.binder = b.id;
      }
    } else {
      record = {
        id,
        cardId: card.id,
        name: card.name,
        set: card.setId,
        variant,
        binder: b.id,
        qty: 1,
      };
      state.cards.push(record);
    }
    b.slots[index] = {
      recordId: record.id,
      cardId: card.id,
      name: card.name,
      variant: record.variant,
      reserved: false,
    };
    return record;
  },
};
