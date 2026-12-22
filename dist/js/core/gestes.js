/**
 * Gestes au doigt sur téléphone (docs/ARCHITECTURE.md, « Gestes au doigt »).
 * - Retour : glisser depuis le bord gauche, partout (page, fiche, volet).
 *   Une flèche en verre suit le doigt et devient blanche quand on peut
 *   lâcher. Un geste lent marche aussi, un petit coup rapide suffit.
 * - Rubriques : un coup rapide sur le côté, ailleurs dans la page, passe à
 *   la rubrique voisine de la barre du bas.
 * - Volets du bas (fenêtres qui montent du bas, avec leur petite barre) :
 *   on les tire vers le bas pour les fermer, ils suivent le doigt ; un appui
 *   à côté du volet le ferme aussi.
 */
const Gestes = {
  // Largeur du bord gauche qui lance « retour ».
  edge: 44,
  // Distance (px) ou vitesse (px/ms) pour valider un retour ou fermer un volet.
  backDistance: 70,
  closeDistance: 90,
  flick: 0.45,
  // Éléments qui gèrent eux-mêmes un glissé sur le côté.
  ownSwipe:
    "input, textarea, select, [contenteditable=true], [role=slider], #bindertray, .binder-slot.filled, .binder-pagination, .gallery-current, .cm-showcase-stage, .friend-binder-page, .history-chart",
  phone() {
    return window.matchMedia("(max-width: 650px)").matches;
  },
  reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  },
};

// Vitesse des 120 dernières millisecondes, pour reconnaître un coup rapide.
function gestureTracker(x, y, time) {
  const points = [{ x, y, time }];
  return {
    add(x, y, time) {
      points.push({ x, y, time });
      while (points.length > 2 && time - points[0].time > 120) points.shift();
    },
    speed(axis) {
      const first = points[0],
        last = points[points.length - 1];
      const elapsed = last.time - first.time;
      return elapsed > 0 ? (last[axis] - first[axis]) / elapsed : 0;
    },
  };
}

// Flèche « retour » en verre : elle passe au-dessus des fenêtres ouvertes
// (calque du haut, popover) quand le navigateur le permet.
const BackHint = {
  el: null,
  show(y) {
    if (!this.el) {
      this.el = document.createElement("div");
      this.el.className = "geste-retour";
      this.el.setAttribute("aria-hidden", "true");
      this.el.innerHTML =
        '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
      if (typeof this.el.showPopover === "function")
        this.el.setAttribute("popover", "manual");
      document.body.append(this.el);
    }
    const el = this.el;
    el.classList.remove("ready", "leaving");
    el.style.top = Math.min(window.innerHeight - 70, Math.max(70, y)) + "px";
    el.style.setProperty("--pull", "0");
    if (el.hasAttribute("popover")) {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
        el.showPopover();
      } catch {
        // Sans calque du haut, la flèche reste sous les fenêtres.
      }
    }
    el.hidden = false;
  },
  move(dx, ready) {
    if (!this.el) return;
    this.el.style.setProperty("--pull", String(Math.min(1, dx / 90)));
    this.el.classList.toggle("ready", ready);
  },
  hide(done) {
    const el = this.el;
    if (!el || el.hidden) return;
    el.classList.toggle("ready", done);
    el.classList.add("leaving");
    setTimeout(
      () => {
        el.hidden = true;
        el.classList.remove("leaving", "ready");
        if (el.hasAttribute("popover") && el.matches(":popover-open"))
          el.hidePopover();
      },
      done ? 160 : 120,
    );
  },
};

// Assez loin, ou un petit coup rapide vers la droite.
function backReady(gesture, dx) {
  return (
    dx >= Gestes.backDistance ||
    (dx >= 28 && gesture.track.speed("x") >= Gestes.flick)
  );
}

// Retour par le bord gauche, et rubriques voisines ailleurs dans la page.
function bindSideSwipes() {
  const tabs = () =>
    Array.from(
      bottomNav.querySelectorAll("[data-nav]:not([hidden])"),
      (el) => el.dataset.nav,
    );
  let start = null;

  // Une bande qui défile sur le côté garde son geste, sauf depuis le bord
  // gauche quand elle est déjà au début.
  function sideScroller(target) {
    for (let el = target; el && el !== document.body; el = el.parentElement)
      if (
        el.scrollWidth > el.clientWidth + 1 &&
        /auto|scroll/.test(getComputedStyle(el).overflowX)
      )
        return el;
    return null;
  }

  function begin(event) {
    start = null;
    const target = event.target;
    if (
      !Gestes.phone() ||
      bottomNav.hidden ||
      event.touches.length !== 1 ||
      CollectionSync.busy ||
      !target.closest?.(".app, #bottomnav, dialog[open]:not(.filter-dock)") ||
      target.closest("input, textarea, select, [contenteditable=true]")
    )
      return;
    const dialog = target.closest("dialog[open]:not(.filter-dock)");
    const touch = event.touches[0];
    const edge = touch.clientX <= Gestes.edge;
    if (
      !dialog &&
      ((isBulkSelection() && (!edge || selectedCards.size)) ||
        (page === "Classeur" && binderMove !== null))
    )
      return;
    if (edge) {
      if (target.closest("[role=slider], #bindertray, .binder-slot.filled"))
        return;
      if (sideScroller(target)?.scrollLeft > 0) return;
    } else if (
      dialog ||
      touch.clientX > window.innerWidth - 18 ||
      target.closest(Gestes.ownSwipe) ||
      sideScroller(target)
    )
      return;
    const back = edge ? backAction(dialog) : null;
    if (edge && !back) return;
    start = {
      back,
      dialog,
      target,
      page,
      section: navSection,
      id: touch.identifier,
      x: touch.clientX,
      y: touch.clientY,
      time: event.timeStamp,
      track: gestureTracker(touch.clientX, touch.clientY, event.timeStamp),
      locked: false,
    };
  }

  function move(event) {
    if (!start) return;
    const touch = [...event.touches].find((t) => t.identifier === start.id);
    if (!touch || event.touches.length !== 1) return cancel();
    const dx = touch.clientX - start.x,
      dy = touch.clientY - start.y;
    start.track.add(touch.clientX, touch.clientY, event.timeStamp);
    if (!start.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
        // Pas encore décidé : depuis le bord, on empêche la page de partir
        // en défilement si le doigt va plutôt vers la droite.
        if (start.back && dx > 0 && dx >= Math.abs(dy) && event.cancelable)
          event.preventDefault();
        return;
      }
      // Le doigt part surtout vers le haut ou le bas : c'est un défilement.
      if (Math.abs(dy) > Math.abs(dx) || (start.back && dx < 0))
        return cancel();
      start.locked = true;
      if (start.back) BackHint.show(start.y);
    }
    if (start.back) {
      if (event.cancelable) event.preventDefault();
      BackHint.move(Math.max(0, dx), backReady(start, dx));
    }
  }

  function cancel() {
    if (start?.back && start.locked) BackHint.hide(false);
    start = null;
  }

  function end(event) {
    const origin = start;
    if (!origin) return;
    const touch = [...event.changedTouches].find(
      (t) => t.identifier === origin.id,
    );
    if (!touch) return;
    start = null;
    const dx = touch.clientX - origin.x,
      dy = touch.clientY - origin.y;
    origin.track.add(touch.clientX, touch.clientY, event.timeStamp);
    const still =
      !event.touches.length &&
      !CollectionSync.busy &&
      origin.target.isConnected &&
      page === origin.page &&
      (!origin.dialog || origin.dialog.open) &&
      navSection === origin.section;
    if (origin.back) {
      const go = still && origin.locked && dx > 0 && backReady(origin, dx);
      if (origin.locked) BackHint.hide(go);
      if (!go) return;
      if (event.cancelable) event.preventDefault();
      origin.back();
      return;
    }
    if (
      !still ||
      event.timeStamp - origin.time > 850 ||
      Math.abs(dx) < 60 ||
      Math.abs(dx) < 1.6 * Math.abs(dy)
    )
      return;
    // Rubrique absente de la barre (Mon compte, Souhaits dans la nouvelle
    // navigation) : pas de balayage.
    const visible = tabs();
    const index = visible.indexOf(origin.section);
    const next = index < 0 ? null : visible[index + (dx < 0 ? 1 : -1)];
    if (!next) return;
    if (event.cancelable) event.preventDefault();
    visitSection(next);
  }

  document.addEventListener("touchstart", begin, { passive: true });
  document.addEventListener("touchmove", move, { passive: false });
  document.addEventListener("touchend", end, { passive: false });
  document.addEventListener("touchcancel", cancel, { passive: true });
}

// Une fenêtre ouverte qui monte du bas de l'écran (volet) sur téléphone, ou
// un volet de l'Espace Commu (au centre sur ordinateur).
function isSheet(dialog) {
  if (!dialog?.open) return false;
  if (
    dialog.querySelector(":scope > #modalbody > :is(.cm-sheet, .cm-comments)")
  )
    return true;
  if (!Gestes.phone()) return false;
  const box = dialog.getBoundingClientRect();
  return (
    box.top > 24 &&
    box.bottom >= window.innerHeight - 2 &&
    box.width >= window.innerWidth - 2
  );
}

function closeSheet(dialog) {
  const action = backAction(dialog);
  if (action) action();
  else dialog.close();
}

// Volets : tirer vers le bas pour fermer, appui à côté pour fermer.
function bindSheetGestures() {
  let drag = null;

  // Le contenu touché défile-t-il encore vers le haut ? Alors le doigt
  // fait d'abord défiler, comme sur iPhone.
  function scrolledDown(target, dialog) {
    for (let el = target; el; el = el.parentElement) {
      if (
        el.scrollTop > 0 &&
        el.scrollHeight > el.clientHeight + 1 &&
        /auto|scroll/.test(getComputedStyle(el).overflowY)
      )
        return true;
      if (el === dialog) break;
    }
    return false;
  }

  function reset(dialog, animate) {
    dialog.style.transition = animate ? "transform 0.2s ease-out" : "";
    dialog.style.transform = "";
    if (animate)
      setTimeout(() => {
        if (!drag || drag.dialog !== dialog) dialog.style.transition = "";
      }, 220);
  }

  document.addEventListener(
    "touchstart",
    (event) => {
      drag = null;
      if (event.touches.length !== 1) return;
      const target = event.target;
      const dialog = target.closest?.("dialog[open]:not(.filter-dock)");
      if (
        !dialog ||
        target === dialog ||
        target.closest(
          "input, textarea, select, [contenteditable=true], [role=slider], .gallery-current, .zoom-card",
        ) ||
        !isSheet(dialog)
      )
        return;
      const touch = event.touches[0];
      // Le bord gauche reste au geste « retour ».
      if (touch.clientX <= Gestes.edge) return;
      drag = {
        dialog,
        target,
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        track: gestureTracker(touch.clientX, touch.clientY, event.timeStamp),
        state: "wait",
      };
    },
    { passive: true },
  );

  document.addEventListener(
    "touchmove",
    (event) => {
      if (!drag || drag.state === "off") return;
      const touch = [...event.touches].find((t) => t.identifier === drag.id);
      if (!touch || event.touches.length !== 1) {
        if (drag.state === "drag") reset(drag.dialog, true);
        drag = null;
        return;
      }
      const dx = touch.clientX - drag.x,
        dy = touch.clientY - drag.y;
      drag.track.add(touch.clientX, touch.clientY, event.timeStamp);
      if (drag.state === "wait") {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (
          dy <= 0 ||
          Math.abs(dx) > dy ||
          scrolledDown(drag.target, drag.dialog)
        ) {
          drag.state = "off";
          return;
        }
        drag.state = "drag";
        drag.dialog.style.transition = "none";
      }
      if (event.cancelable) event.preventDefault();
      drag.dialog.style.transform = `translateY(${Math.max(0, dy)}px)`;
    },
    { passive: false },
  );

  const finish = (event) => {
    const current = drag;
    if (!current) return;
    const touch = [...(event.changedTouches || [])].find(
      (t) => t.identifier === current.id,
    );
    if (event.type === "touchend" && !touch) return;
    drag = null;
    if (current.state !== "drag") return;
    const dialog = current.dialog;
    const dy = touch ? touch.clientY - current.y : 0;
    if (touch) current.track.add(touch.clientX, touch.clientY, event.timeStamp);
    const close =
      event.type === "touchend" &&
      dialog.open &&
      (dy >= Gestes.closeDistance ||
        (dy >= 30 && current.track.speed("y") >= Gestes.flick));
    if (!close) return reset(dialog, true);
    if (event.cancelable) event.preventDefault();
    const done = () => {
      dialog.style.transition = "";
      dialog.style.transform = "";
      if (dialog.open) closeSheet(dialog);
    };
    if (Gestes.reducedMotion()) return done();
    dialog.style.transition = "transform 0.18s ease-in";
    dialog.style.transform = "translateY(105%)";
    setTimeout(done, 170);
  };
  document.addEventListener("touchend", finish, { passive: false });
  document.addEventListener("touchcancel", finish, { passive: true });

  // Appui à côté du volet (sur le fond assombri) : il se ferme.
  document.addEventListener("click", (event) => {
    const dialog = event.target;
    if (!(dialog instanceof HTMLDialogElement) || !isSheet(dialog)) return;
    const box = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    // Un clic au clavier (Entrée) n'a pas de position : on l'ignore.
    if (inside || (event.clientX === 0 && event.clientY === 0)) return;
    closeSheet(dialog);
  });
}

bindSideSwipes();
bindSheetGestures();
