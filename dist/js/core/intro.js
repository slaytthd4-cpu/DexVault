// Introduction animée à l'ouverture de l'appli.
//
// À chaque ouverture : « Le coffre-fort » en 3D (choix d'Evan, 22/12/2026,
// core/intro-coffre.js), environ 4 secondes. La porte s'ouvre sur
// l'appli, puis le logo glisse jusqu'à sa place sur l'écran des deux portes.
// Si le catalogue charge encore, le logo attend devant la porte ouverte.
// Page rechargée sans avoir fermé l'appli : le logo seul, qui s'efface dès que
// le catalogue est prêt.
// Un appui passe l'introduction. Jamais plus de 7 secondes.
//
// Le coffre est dessiné dans un worker (il ne saccade pas pendant que la page
// charge) ; sinon dans la page ; sinon, sans 3D, l'ancienne animation du logo
// (classe « intro-classique », css/intro.css) prend sa place.
(() => {
  const intro = document.getElementById("intro");
  if (!intro?.isConnected) return;
  const SCRIPT = "js/core/intro-coffre.js?v=2";
  const LIMIT = 7000;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // « ?intro » dans l'adresse : la rejouer autant de fois qu'on veut (essais).
  const again = /[?&]intro\b/.test(window.location.search);
  // Effacée par le navigateur quand l'appli (ou l'onglet) se ferme.
  const MARK = "myvault-intro";
  let reloaded = false;
  try {
    reloaded = !again && sessionStorage.getItem(MARK) === "1";
    sessionStorage.setItem(MARK, "1");
  } catch {
    // Stockage refusé : l'intro se joue, c'est tout.
  }
  let done = false;
  let vault = null; // { ready(rect), resize(l, h), stop() }

  // L'appli est affichée dessous (ou n'a pas pu charger).
  const loaded = () =>
    (typeof ready !== "undefined" && ready) ||
    (typeof loadError !== "undefined" && loadError);

  const leave = () => {
    document.body.classList.remove("intro-coffre", "intro-entre");
    removeEventListener("resize", resize);
    vault?.stop();
    intro.remove();
  };
  const finish = () => {
    if (done) return;
    done = true;
    intro.classList.add("intro-out");
    document.body.classList.add("intro-entre");
    setTimeout(leave, reloaded ? 300 : 650);
  };
  const resize = () => vault?.resize(innerWidth, innerHeight);
  intro.addEventListener("click", finish);

  /* ---------- Le logo seul ---------- */
  const classic = () => {
    const from = performance.now();
    const minimum = reloaded ? 0 : calm ? 500 : 2800;
    intro.classList.add("intro-classique");
    document.body.classList.remove("intro-coffre");
    const check = () => {
      if (done) return;
      const elapsed = performance.now() - from;
      if ((loaded() && elapsed >= minimum) || performance.now() > LIMIT)
        return finish();
      intro.classList.toggle("intro-waiting", elapsed > minimum + 300);
      setTimeout(check, reloaded ? 30 : 100);
    };
    check();
  };
  if (reloaded) {
    intro.classList.add("intro-quick");
    return classic();
  }

  /* ---------- Le coffre-fort ---------- */
  const image = (src) => {
    const img = new Image();
    img.src = src;
    return img.decode().then(() => createImageBitmap(img));
  };
  const canvas = () => {
    intro.querySelector("canvas")?.remove();
    const el = document.createElement("canvas");
    el.className = "intro-toile";
    intro.prepend(el);
    return el;
  };
  // Le logo de l'écran des portes, là où celui de l'intro va se poser.
  const landing = () => document.querySelector("#portes .portes-logo img");
  let started = 0;

  const tell = (type) => {
    if (done) return;
    if (type === "start") {
      started = performance.now();
      intro.classList.add("intro-3d");
      wait();
    }
    // La toile cache tout jusque-là : le fond bleu nuit ne sert plus.
    if (type === "open") intro.classList.add("intro-ouverte");
    if (type === "enter") document.body.classList.add("intro-entre");
    if (type === "end") {
      done = true;
      leave();
    }
  };
  // Attend l'appli, puis laisse la scène se terminer dessus.
  const wait = () => {
    if (done) return;
    const late = performance.now() > LIMIT;
    if (!loaded() && !late) {
      intro.classList.toggle(
        "intro-waiting",
        performance.now() - started > 4000,
      );
      return setTimeout(wait, 50);
    }
    intro.classList.remove("intro-waiting");
    // L'écran des portes s'ouvre juste après le chargement.
    setTimeout(() => {
      const box = landing()?.getBoundingClientRect();
      vault?.ready(
        box?.width ? { x: box.x, y: box.y, width: box.width } : null,
      );
    }, 60);
  };

  const options = (images) => ({
    images,
    calm,
    width: innerWidth,
    height: innerHeight,
    ratio: devicePixelRatio || 1,
  });
  const inWorker = (images) =>
    new Promise((resolve, reject) => {
      const el = canvas();
      const toile = el.transferControlToOffscreen();
      const worker = new Worker(new URL(SCRIPT, document.baseURI));
      worker.onerror = reject;
      worker.onmessage = ({ data }) => {
        if (data === "fail") {
          worker.terminate();
          return reject(new Error("3D indisponible dans un worker"));
        }
        if (data === "start") {
          vault = {
            ready: (rect) => worker.postMessage({ type: "ready", rect }),
            resize: (width, height) =>
              worker.postMessage({ type: "resize", width, height }),
            stop: () => worker.terminate(),
          };
          resolve();
        }
        tell(data);
      };
      // Images copiées, pas transférées : il en faut encore si le worker échoue.
      worker.postMessage({ type: "play", canvas: toile, ...options(images) }, [
        toile,
      ]);
    });
  const inPage = (images) =>
    new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT;
      script.onerror = reject;
      script.onload = resolve;
      document.head.append(script);
    }).then(() => {
      if (done) return;
      vault = IntroCoffre.play({ canvas: canvas(), ...options(images) }, tell);
      if (!vault) throw new Error("3D indisponible");
    });

  document.body.classList.add("intro-coffre");
  addEventListener("resize", resize);
  // Filet de sécurité : l'intro ne bloque jamais l'appli.
  setTimeout(finish, LIMIT + 5000);
  Promise.all(
    ["gauche", "droite", "eclat", "lettres"]
      .map((name) => `img/intro/intro-${name}.webp`)
      .concat("img/eclat.webp")
      .map(image),
  )
    .then(([left, right, spark, name, star]) => {
      const images = { left, right, spark, name, star };
      return inWorker(images).catch(() => (done ? null : inPage(images)));
    })
    .catch(() => {
      if (done) return;
      intro.querySelector("canvas")?.remove();
      classic();
    });
  // Déjà dans le cache quand le logo s'y pose.
  new Image().src = "assets/dexvault-titre.webp";
})();
