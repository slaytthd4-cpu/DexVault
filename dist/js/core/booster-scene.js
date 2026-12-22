/* Ouverture d'un booster sur grand écran (demande d'Evan du 22/12/2026) :
 * une vraie mise en scène en largeur, et plus l'ouverture du téléphone
 * agrandie. `Boosters.open` garde les gestes, le serveur et les boutons ;
 * ici, seulement l'image.
 *
 *   1. Le paquet arrive du fond en tournant ; neuf cartes mystère se
 *      déploient en cercle derrière lui, sous les projecteurs.
 *   2. Pendant la coupe, la lumière sort par la fente et la caméra avance.
 *   3. Le haut s'envole, les neuf cartes sont aspirées dans le paquet, la
 *      carte gagnée en sort et se charge de lumière.
 *   4. Elle se retourne : le décor du thème s'ouvre depuis elle et remplit
 *      l'écran, puis elle se range à gauche du résultat.
 *
 * Tout est calculé à partir de deux horloges (depuis l'arrivée, depuis la
 * déchirure) par `frame()` : pas de transition CSS à synchroniser. Une image
 * de fond (.bs-back) et une de devant (.bs-front) portent la lumière et les
 * particules ; le paquet et les cartes sont de vrais éléments en 3D.
 * Styles : css/boosters.css, « Mise en scène grand écran ».
 */
const BoosterScene = (() => {
  const FLIP = 2.95; // la carte montre sa face (secondes après la déchirure)
  const DONE = 3.6; // le nom du thème et les boutons arrivent
  const HOLD = 2.6; // on attend ici si le décor n'est pas encore chargé
  const BLUE = [96, 156, 255];
  // Particules du thème : sens (vy), balancement, rotation, taille, nombre.
  const KINDS = {
    neige: { vy: 0.07, sway: 26, spin: 0, size: [5, 20], n: 90 },
    feuilles: { vy: 0.09, sway: 70, spin: 1.1, size: [16, 44], n: 34 },
    bulles: { vy: -0.08, sway: 18, spin: 0, size: [8, 40], n: 46 },
    feux: { vy: -0.03, sway: 60, spin: 0, size: [22, 80], n: 34, blink: 1 },
    eclairs: { vy: -0.02, sway: 20, spin: 0, size: [14, 44], n: 26, blink: 4 },
    braises: { vy: -0.13, sway: 34, spin: 0, size: [6, 26], n: 80, blink: 2 },
    petales: { vy: 0.08, sway: 80, spin: 0.9, size: [12, 30], n: 60 },
    ecailles: { vy: 0.05, sway: 30, spin: 0.7, size: [8, 26], n: 44, blink: 2 },
    etoiles: { vy: 0.008, sway: 6, spin: 0, size: [6, 30], n: 70, blink: 1.5 },
  };

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  // Avancement 0 → 1 de t entre a et b.
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const outExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
  const outCubic = (t) => 1 - (1 - t) ** 3;
  const inCubic = (t) => t ** 3;
  const inOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const bump = (t) => Math.sin(Math.PI * clamp(t));
  // Hasard fixe pour un numéro donné : chaque image se recalcule seule.
  const rnd = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  /* ---------- Dessins préparés une fois ---------- */
  const sheet = (w, h, draw) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext("2d"), w, h);
    return canvas;
  };
  const glow = (c) =>
    sheet(256, 256, (g) => {
      const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      r.addColorStop(0, rgba(c, 1));
      r.addColorStop(0.25, rgba(c, 0.5));
      r.addColorStop(0.6, rgba(c, 0.12));
      r.addColorStop(1, rgba(c, 0));
      g.fillStyle = r;
      g.fillRect(0, 0, 256, 256);
    });
  // Faisceau : part d'un point en haut et s'élargit en s'éteignant.
  const beam = (c) =>
    sheet(256, 512, (g) => {
      for (let y = 0; y < 512; y += 2) {
        const half = 10 + (y / 512) * 116;
        const a = (1 - y / 512) ** 1.4;
        const r = g.createLinearGradient(128 - half, 0, 128 + half, 0);
        r.addColorStop(0, rgba(c, 0));
        r.addColorStop(0.5, rgba(c, a));
        r.addColorStop(1, rgba(c, 0));
        g.fillStyle = r;
        g.fillRect(128 - half, y, half * 2, 2);
      }
    });
  const rays = (c) =>
    sheet(1024, 1024, (g) => {
      g.translate(512, 512);
      for (let i = 0; i < 46; i++) {
        const angle = (i / 46) * Math.PI * 2 + rnd(i) * 0.2;
        const wide = 0.012 + rnd(i + 90) * 0.045;
        const reach = 300 + rnd(i + 50) * 210;
        const r = g.createRadialGradient(0, 0, 60, 0, 0, reach);
        r.addColorStop(0, rgba(c, 0.55));
        r.addColorStop(1, rgba(c, 0));
        g.fillStyle = r;
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, reach, angle - wide, angle + wide);
        g.fill();
      }
    });
  const SHAPES = {
    neige: (g) => dot(g, [255, 255, 255]),
    feux: (g) => dot(g, [176, 130, 255]),
    braises: (g) => dot(g, [255, 140, 52]),
    feuilles: (g) => leaf(g, "#c4f5a4", "#2f9440", 0.36),
    petales: (g) => leaf(g, "#ffe9f3", "#ff86ba", 0.46),
    bulles: (g) => {
      const r = g.createRadialGradient(26, 24, 2, 32, 32, 30);
      r.addColorStop(0, "rgba(255,255,255,.75)");
      r.addColorStop(0.3, "rgba(170,225,255,.12)");
      r.addColorStop(0.85, "rgba(150,215,255,.16)");
      r.addColorStop(1, "rgba(225,245,255,.85)");
      g.fillStyle = r;
      g.beginPath();
      g.arc(32, 32, 30, 0, 7);
      g.fill();
    },
    eclairs: (g) => {
      g.shadowColor = "#ffd21f";
      g.shadowBlur = 8;
      poly(g, "#fff3a6", [
        [38, 6],
        [16, 36],
        [30, 36],
        [24, 58],
        [48, 26],
        [34, 26],
        [44, 6],
      ]);
    },
    ecailles: (g) => {
      const r = g.createLinearGradient(12, 8, 52, 56);
      r.addColorStop(0, "#e4e9ff");
      r.addColorStop(1, "#4f67e0");
      poly(g, r, [
        [32, 4],
        [54, 32],
        [32, 60],
        [10, 32],
      ]);
    },
    etoiles: (g) => {
      g.shadowColor = "#b9a4ff";
      g.shadowBlur = 8;
      poly(
        g,
        "#fff",
        Array.from({ length: 8 }, (_, i) => {
          const r = i % 2 ? 5 : 28;
          const a = (i / 8) * Math.PI * 2;
          return [32 + Math.cos(a) * r, 32 + Math.sin(a) * r];
        }),
      );
    },
  };
  function dot(g, c) {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 31);
    r.addColorStop(0, "#fff");
    r.addColorStop(0.3, rgba(c, 0.95));
    r.addColorStop(0.6, rgba(c, 0.3));
    r.addColorStop(1, rgba(c, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  }
  function leaf(g, light, dark, belly) {
    const r = g.createLinearGradient(10, 10, 54, 54);
    r.addColorStop(0, light);
    r.addColorStop(1, dark);
    g.fillStyle = r;
    g.beginPath();
    g.moveTo(32, 3);
    g.bezierCurveTo(32 + 64 * belly, 16, 32 + 64 * belly, 46, 32, 61);
    g.bezierCurveTo(32 - 64 * belly, 46, 32 - 64 * belly, 16, 32, 3);
    g.fill();
    g.strokeStyle = "rgba(255,255,255,.35)";
    g.beginPath();
    g.moveTo(32, 8);
    g.lineTo(32, 56);
    g.stroke();
  }
  function poly(g, fill, points) {
    g.fillStyle = fill;
    g.beginPath();
    points.forEach(([x, y]) => g.lineTo(x, y));
    g.fill();
  }

  return {
    // Écran large. La hauteur minimale reste basse : un portable en
    // affichage agrandi (125 ou 150 %) n'a souvent que 480 px de haut.
    wanted: () =>
      matchMedia("(min-width: 900px) and (min-height: 420px)").matches,

    /**
     * Installe la scène dans la fenêtre d'ouverture.
     * colors : couleurs des cartes mystère (« r g b »).
     * Renvoie { cut(0→1), reveal({ color, kind, art, onRise, onFlip, onDone }) }.
     */
    mount(stage, colors) {
      const $$ = (s) => stage.querySelector(s);
      const scene = $$(".booster-scene");
      const tear = $$(".booster-tear");
      const card = $$(".booster-card");
      const top = $$(".booster-top");
      const cutLine = $$(".booster-cut");
      const make = (tag, name) => {
        const el = document.createElement(tag);
        el.className = name;
        el.setAttribute("aria-hidden", "true");
        return el;
      };
      stage.classList.add("grand");
      // Animations coupées sur l'appareil (« Effets d'animation » de Windows) :
      // la même scène en doux, sans tournoiement, secousse ni éclair.
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const world = make("span", "bs-world");
      const veil = make("span", "bs-veil");
      const floor = make("span", "bs-floor");
      const night = make("span", "bs-night");
      const back = make("canvas", "bs-back");
      const front = make("canvas", "bs-front");
      stage.prepend(floor, night, world, veil);
      // Lumière et particules posées sur le décor, derrière la carte.
      veil.after(back);
      scene.after(front);
      // Épaisseur et dos du paquet, puis son reflet sur le sol.
      for (const z of [-7, -4, 4, 7]) {
        const body = make("span", "bs-body");
        body.style.transform = `translateZ(${z}px)`;
        tear.prepend(body);
      }
      const mirror = make("span", "bs-mirror");
      tear.prepend(make("span", "bs-behind"), mirror);
      const ring = colors.map((color) => {
        const el = make("span", "bs-mystery");
        el.style.setProperty("--c", color);
        el.innerHTML = '<img src="assets/dexvault-logo.webp" alt="" /><i></i>';
        scene.prepend(el);
        return { el, shade: el.lastElementChild };
      });

      const gBack = back.getContext("2d");
      const gFront = front.getContext("2d");
      const blue = { glow: glow(BLUE), beam: beam(BLUE) };
      const white = {
        glow: glow([255, 255, 255]),
        beam: beam([225, 238, 255]),
      };
      let tint = null; // les mêmes, à la couleur du thème
      let shape = null;
      let kind = null;

      let W, H, pw, ph, ratio;
      let quality = 1;
      const resize = () => {
        W = innerWidth;
        H = innerHeight;
        pw = Math.min(W * 0.25, H * 0.355, 430);
        ph = (pw * 676) / 365;
        ratio = Math.min(1, Math.sqrt(2.2e6 / (W * H))) * quality;
        for (const c of [back, front]) {
          c.width = Math.round(W * ratio);
          c.height = Math.round(H * ratio);
        }
        stage.style.setProperty("--pw", pw.toFixed(1) + "px");
      };
      resize();
      addEventListener("resize", resize);

      // Souris : lissée, pour que tout suive sans à-coup.
      const aim = { x: 0, y: 0 };
      const eye = { x: 0, y: 0 };
      stage.addEventListener("pointermove", (event) => {
        aim.x = clamp((event.clientX / W) * 2 - 1, -1, 1);
        aim.y = clamp((event.clientY / H) * 2 - 1, -1, 1);
      });

      let cut = 0; // coupe demandée
      let slit = 0; // coupe affichée (lissée)
      let life = 0; // secondes depuis l'arrivée
      let run = -1; // secondes depuis la déchirure (-1 : pas encore)
      let speed = 1;
      let waited = 0;
      let show = null; // ce que reveal() a reçu
      let ready = false;
      let last = performance.now();
      let slow = 0;
      const sparks = [];
      const fired = new Set();
      const once = (name, at, action) => {
        if (run < at || fired.has(name)) return;
        fired.add(name);
        action?.();
      };
      // Un clic pendant la révélation l'accélère.
      stage.addEventListener("pointerdown", () => {
        if (run > 0.4 && run < DONE) speed = 2.6;
      });

      const put = (g, img, x, y, w, h, alpha, angle = 0) => {
        if (alpha <= 0.004) return;
        g.globalAlpha = Math.min(1, alpha);
        if (angle) {
          g.save();
          g.translate(x, y);
          g.rotate(angle);
          g.drawImage(img, -w / 2, -h / 2, w, h);
          g.restore();
        } else g.drawImage(img, x - w / 2, y - h / 2, w, h);
      };
      // Faisceau partant de (x, y) ; angle 0 = vers le bas.
      const ray = (g, img, x, y, w, h, alpha, angle) => {
        if (alpha <= 0.004) return;
        g.save();
        g.globalAlpha = Math.min(1, alpha);
        g.translate(x, y);
        g.rotate(angle);
        g.drawImage(img, -w / 2, 0, w, h);
        g.restore();
      };

      const moveRing = (t) => {
        if (t > 1.6) {
          ring.forEach(({ el }) => (el.style.display = "none"));
          return;
        }
        const n = ring.length;
        ring.forEach(({ el, shade }, i) => {
          const inn = calm
            ? 1
            : outExpo(seg(life, 0.45 + i * 0.06, 2.1 + i * 0.06));
          const suck = calm
            ? 0
            : inCubic(seg(t, 0.12 + i * 0.055, 0.78 + i * 0.055));
          const a =
            (i / n) * Math.PI * 2 +
            life * 0.13 +
            slit * 0.5 -
            (1 - inn) * 2.4 +
            suck * 3.6;
          const wide = W * 0.52 * inn * (1 - suck);
          const x = Math.sin(a) * wide;
          const y = lerp(
            H * (0.07 * Math.cos(a) - 0.03) +
              Math.sin(life * 0.8 + i * 1.7) * H * 0.012,
            -ph * 0.4,
            suck,
          );
          const z = lerp(-880 + 580 * Math.cos(a) * inn, 0, suck);
          const size = Math.max(0.001, inn * lerp(1, 0.1, suck));
          const turn = Math.sin(a) * -42 + suck * 420 + (1 - inn) * 200;
          el.style.transform = `translate(-50%,-50%) translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,${z.toFixed(1)}px) rotateY(${turn.toFixed(2)}deg) rotateZ(${(suck * 60).toFixed(1)}deg) scale(${size.toFixed(3)})`;
          el.style.opacity = calm ? 1 - seg(t, 0.2, 1) : suck > 0.94 ? 0 : 1;
          shade.style.opacity = (
            lerp(0.12 + 0.62 * (0.5 - Math.cos(a) / 2), 0, suck) *
            (1 - slit * 0.3)
          ).toFixed(2);
        });
      };

      const frame = (now) => {
        if (!stage.isConnected) {
          removeEventListener("resize", resize);
          return;
        }
        requestAnimationFrame(frame);
        const gap = now - last;
        const dt = clamp(gap / 1000, 0, 0.1);
        last = now;
        // Ordinateur qui peine : lumière dessinée moins fin.
        slow = gap > 30 && gap < 400 ? slow + 1 : Math.max(0, slow - 0.5);
        if (slow > 40 && quality > 0.5) {
          quality -= 0.25;
          slow = 0;
          resize();
        }
        life += dt;
        if (run >= 0) {
          if (!ready && run >= HOLD && waited < 3) waited += dt;
          else run += dt * speed;
          if (run >= DONE) speed = 1;
        }
        const follow = 1 - Math.exp(-dt * 7);
        eye.x += (aim.x - eye.x) * follow;
        eye.y += (aim.y - eye.y) * follow;
        slit += (cut - slit) * (1 - Math.exp(-dt * 16));

        const t = Math.max(0, run);
        const lit = run >= 0 ? 1 : 0;
        once("rise", 1.1, show?.onRise);
        once("flip", FLIP, show?.onFlip);
        once("done", DONE, show?.onDone);

        const cx = W / 2;
        const cy = H * 0.48;
        const aside = Math.min(W * 0.2, 400);
        const theme = lit * inOut(seg(t, 0.8, 1.5));
        const dim = lit * inOut(seg(t, 1.7, 2.5));
        const opened = lit * inOut(seg(t, FLIP - 0.06, FLIP + 0.85));
        const settle = lit * inOut(seg(t, 3.2, 4.1));

        /* Caméra */
        const jolt =
          (calm ? 0 : lit) *
          (12 * Math.exp(-t * 7) +
            (t > FLIP ? 11 * Math.exp((FLIP - t) * 6) : 0) +
            3 * seg(t, 0.3, 1.1) * (1 - seg(t, 1.1, 1.3)));
        const shakeX = Math.sin(life * 83) * jolt;
        const shakeY = Math.cos(life * 71) * jolt;
        const push = lerp(slit * 150, 0, lit * inOut(seg(t, 1.1, 2)));
        scene.style.transform = `translate(-50%,-50%) translate3d(${shakeX.toFixed(1)}px,${(slit * ph * 0.05 * (1 - lit * seg(t, 1.1, 2)) + shakeY).toFixed(1)}px,${push.toFixed(1)}px) rotateX(${(-eye.y * 3).toFixed(2)}deg) rotateY(${(eye.x * 4).toFixed(2)}deg)`;

        /* Paquet */
        const come = calm ? 1 : outExpo(seg(life, 0, 1.9));
        const fall = lit * inCubic(seg(t, 1.45, 2.15));
        const strain =
          (calm ? 0 : lit) * seg(t, 0.3, 1.2) * (1 - seg(t, 1.2, 1.5));
        const packY = lerp(-H * 0.16, 0, come) + fall * H * 1.25;
        const packTurn =
          -(1 - come) * 560 +
          eye.x * 15 +
          Math.sin(life * 0.9) * 5 * (1 - slit) +
          Math.sin(life * 61) * strain * 2;
        const packLean = -eye.y * 10 + fall * -40;
        const packRoll =
          -3 * (1 - slit) + Math.sin(life * 53) * strain * 1.4 + fall * 9;
        tear.style.transform = `translate3d(0,${packY.toFixed(1)}px,${(lerp(-3400, 0, come) - fall * 300).toFixed(1)}px) rotateX(${packLean.toFixed(2)}deg) rotateY(${packTurn.toFixed(2)}deg) rotateZ(${packRoll.toFixed(2)}deg) scale(${(1 + strain * 0.05).toFixed(3)})`;
        tear.style.visibility = fall >= 1 ? "hidden" : "";
        mirror.style.opacity = (0.26 * come * (1 - seg(t, 1.3, 1.6))).toFixed(
          2,
        );
        // Le haut du paquet part vers la caméra en tournoyant.
        if (lit) {
          const off = outCubic(seg(t, 0, 0.75));
          top.style.transform = `translate3d(${(off * pw * 1.5).toFixed(1)}px,${(-off * ph * 0.75 + off * off * ph * 0.25).toFixed(1)}px,${(12 + off * 620).toFixed(1)}px) rotateX(${(off * -300).toFixed(1)}deg) rotateZ(${(off * 70).toFixed(1)}deg)`;
          top.style.opacity = 1 - seg(t, 0.4, 0.75);
        }

        moveRing(lit ? t : -1);

        /* Carte gagnée */
        const rise = lit * inOut(seg(t, 1.1, 1.85));
        const center = lit * inOut(seg(t, 1.75, 2.35));
        const charge = lit * seg(t, 2.1, FLIP - 0.15) * (t < FLIP ? 1 : 0);
        const shiver = calm ? 0 : charge * charge;
        const flip = lit * inOut(seg(t, FLIP - 0.3, FLIP + 0.42));
        card.style.visibility = rise > 0 ? "visible" : "hidden";
        if (rise > 0) {
          const y = lerp(lerp(pw * 0.06, -pw * 1.22, rise), 0, center);
          const size =
            lerp(0.72, 0.84, center) +
            charge * 0.05 +
            bump(seg(t, FLIP - 0.3, FLIP + 0.5)) * 0.2 +
            settle * 0.12;
          const calm = 1 - center;
          const turn =
            packTurn * calm +
            flip * (calm ? 180 : 540) +
            (center - flip) * eye.x * 8 +
            settle * (11 + eye.x * 13) +
            Math.sin(life * 0.8) * 2.5 * settle +
            Math.sin(life * 67) * shiver * 2.4;
          const lean = packLean * calm - eye.y * 9 * center;
          const roll = packRoll * calm + Math.cos(life * 59) * shiver * 1.4;
          card.style.transform = `translate3d(${(-aside * settle).toFixed(1)}px,${(y + Math.sin(life * 1.1) * 5 * settle).toFixed(1)}px,${(center * 40).toFixed(1)}px) rotateX(${lean.toFixed(2)}deg) rotateY(${turn.toFixed(2)}deg) rotateZ(${roll.toFixed(2)}deg) scale(${size.toFixed(4)})`;
        }

        /* Décor du thème : il s'ouvre depuis la carte. */
        if (opened > 0) {
          const far = Math.hypot(W, H) * 0.56;
          world.style.visibility = "visible";
          world.style.clipPath =
            opened < 1
              ? `circle(${(opened * far).toFixed(0)}px at 50% 48%)`
              : "none";
          world.style.transform = `translate(${(-eye.x * 14).toFixed(1)}px,${(-eye.y * 9).toFixed(1)}px) scale(${(1.04 + 0.16 * (1 - outExpo(seg(t, FLIP, FLIP + 2.6)))).toFixed(4)})`;
        }
        night.style.opacity = (dim * 0.82).toFixed(3);
        veil.style.opacity = settle.toFixed(3);

        /* ---------- Lumière derrière ---------- */
        let g = gBack;
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        g.globalCompositeOperation = "source-over";
        g.clearRect(0, 0, W, H);
        g.globalCompositeOperation = "lighter";
        const set = seg(life, 0.2, 1.5) * (1 - opened);
        const spot = set * (1 - dim * 0.75);
        for (let i = 0; i < 6; i++) {
          const side = (i - 2.5) / 2.5;
          const swing =
            side * 0.42 + Math.sin(life * 0.35 + i * 2.1) * 0.1 - eye.x * 0.04;
          const x = cx + side * W * 0.46;
          const power = spot * (0.2 + 0.09 * Math.sin(life * 0.6 + i));
          const args = [x, -H * 0.12, W * 0.24, H * 1.25];
          ray(g, blue.beam, ...args, power * (1 - theme), swing);
          if (tint) ray(g, tint.beam, ...args, power * theme * 1.3, swing);
        }
        // Flaque de lumière au sol et halo du paquet.
        const land = 1 + 0.7 * bump(seg(life, 0.55, 1.5));
        const pool = tint && theme > 0.5 ? tint.glow : blue.glow;
        put(g, pool, cx, H * 0.9, pw * 4.2, H * 0.22, spot * 0.5 * land);
        put(
          g,
          blue.glow,
          cx,
          cy,
          pw * 4.4,
          ph * 1.7,
          set * 0.42 * land * (1 - theme) * (1 - dim),
        );
        if (tint) {
          const halo = theme * (1 - opened) * (0.55 + charge * 0.45);
          put(g, tint.glow, cx, cy, pw * 7, pw * 5.4, halo);
        }
        // Poussière dans les projecteurs.
        for (let i = 0; i < 80; i++) {
          const deep = 0.3 + rnd(i) * 0.7;
          const x =
            (((rnd(i + 11) * W + life * 9 * deep - eye.x * 30 * deep) % W) +
              W) %
            W;
          const y =
            (((rnd(i + 37) * H - life * 14 * deep - eye.y * 18 * deep) % H) +
              H) %
            H;
          const s = 3 + deep * 7;
          const a = 0.25 + 0.35 * Math.sin(life * (0.5 + rnd(i)) + i);
          put(g, white.glow, x, y, s, s, a * set);
        }
        // Colonne de lumière qui sort du paquet ouvert.
        const jet =
          lit *
          seg(t, 0, 0.12) *
          (1 - seg(t, 1.7, 2.2)) *
          (0.55 + 0.35 * seg(t, 0.2, 1.1) + 0.1 * Math.sin(life * 31));
        const mouth = cy - ph * 0.4 + slit * ph * 0.02;
        if (jet > 0) {
          const colored = tint || blue;
          for (const [spread, power] of [
            [0, 0.85],
            [-0.32, 0.6],
            [0.32, 0.6],
            [-0.66, 0.4],
            [0.66, 0.4],
          ])
            ray(
              g,
              colored.beam,
              cx,
              mouth + pw * 0.2,
              pw * 1.9,
              H * 1.05,
              jet * power,
              Math.PI + spread + Math.sin(life * 1.3 + spread * 9) * 0.05,
            );
          ray(
            g,
            white.beam,
            cx,
            mouth + pw * 0.2,
            pw * 0.95,
            H * 0.9,
            jet * 0.8,
            Math.PI,
          );
        }
        // Rayons derrière la carte retournée.
        const cardX = cx - aside * settle;
        if (tint && t > FLIP - 0.25) {
          const flare = seg(t, FLIP - 0.25, FLIP + 0.1);
          const power = flare * lerp(1, 0.16, seg(t, FLIP + 0.1, FLIP + 1.4));
          const size = pw * lerp(3.4, 6.4, outExpo(seg(t, FLIP - 0.2, 4)));
          put(g, tint.rays, cardX, cy, size, size, power, life * 0.07);
          put(g, tint.rays, cardX, cy, size, size, power * 0.6, -life * 0.05);
          put(g, tint.glow, cardX, cy, pw * 4, pw * 4.4, power * 0.5);
        }
        // Onde de choc.
        const wave = seg(t, FLIP, FLIP + 0.8);
        if (lit && wave > 0 && wave < 1) {
          g.globalAlpha = (1 - wave) * 0.8;
          g.strokeStyle = "#fff";
          for (const [k, w] of [
            [1, 9],
            [0.82, 3],
          ]) {
            g.lineWidth = w * (1 - wave) + 1;
            g.beginPath();
            g.arc(cx, cy, outCubic(wave) * W * 0.62 * k, 0, 7);
            g.stroke();
          }
        }
        if (shape) weather(g, t, 0);

        /* ---------- Lumière devant ---------- */
        g = gFront;
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        g.globalCompositeOperation = "source-over";
        g.clearRect(0, 0, W, H);
        g.globalCompositeOperation = "lighter";
        if (slit > 0.01 && t < 1.6) scissors(g, dt, t);
        // Étincelles aspirées par la carte qui se charge.
        if (charge > 0) {
          for (let i = 0; i < 150; i++) {
            const loop = (rnd(i) + t * (0.8 + rnd(i + 5) * 0.7)) % 1;
            const a = rnd(i + 23) * Math.PI * 2 + loop * 0.9;
            const reach = (1 - inCubic(loop)) * pw * (1.6 + rnd(i + 8) * 2.4);
            const s = 6 + rnd(i + 41) * 16 * loop;
            put(
              g,
              i % 3 ? tint.glow : white.glow,
              cx + Math.cos(a) * reach * 1.25,
              cy + Math.sin(a) * reach,
              s * 2,
              s * 2,
              Math.sin(loop * Math.PI) * charge,
            );
          }
        }
        if (shape) weather(g, t, 1);
        // Éclair blanc au moment où la carte se retourne.
        const flash =
          (calm ? 0.2 : lit) *
          seg(t, FLIP - 0.12, FLIP) *
          (1 - outCubic(seg(t, FLIP, 3.5)));
        if (flash > 0) {
          put(g, white.glow, cx, cy, W * 1.5, W * 1.5, flash);
          g.globalCompositeOperation = "source-over";
          g.globalAlpha = flash * 0.82;
          g.fillStyle = "#fff";
          g.fillRect(0, 0, W, H);
        }
      };

      // Fente lumineuse et étincelles du ciseau.
      function scissors(g, dt, t) {
        const line = cutLine.getBoundingClientRect();
        const width = line.width * slit;
        const fade = 1 - seg(t, 1.1, 1.6);
        const y = line.top + line.height / 2;
        const hot = tint ? tint.glow : blue.glow;
        put(
          g,
          hot,
          line.left + width / 2,
          y,
          width * 1.5 + 40,
          pw * 0.6,
          slit * 0.8 * fade,
        );
        put(
          g,
          white.glow,
          line.left + width / 2,
          y,
          width * 1.25 + 20,
          pw * 0.12,
          fade,
        );
        const moving = cut - slit;
        if (run < 0 && moving > 0.004)
          for (let i = 0; i < 5; i++)
            sparks.push({
              x: line.left + width,
              y,
              vx: (Math.random() - 0.7) * 620,
              vy: -Math.random() * 560 - 60,
              age: 0,
              size: 4 + Math.random() * 9,
            });
        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.age += dt;
          if (s.age > 0.7) {
            sparks.splice(i, 1);
            continue;
          }
          s.vy += 1500 * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          put(g, white.glow, s.x, s.y, s.size, s.size, 1 - s.age / 0.7);
          put(g, hot, s.x, s.y, s.size * 3, s.size * 3, 0.6 - s.age);
        }
      }

      // Particules du thème : la gerbe au retournement, puis une pluie lente
      // dans tout le décor. layer 0 : derrière la carte ; 1 : devant.
      function weather(g, t, layer) {
        const since = t - FLIP;
        if (since < 0) return;
        g.globalCompositeOperation = "source-over";
        const count = quality < 0.8 ? 40 : 90;
        for (let i = layer; i < count; i += 2) {
          const life01 = since / (1.5 + rnd(i + 3) * 1.1);
          if (life01 >= 1) continue;
          const a = rnd(i) * Math.PI * 2;
          const reach =
            (1 - Math.exp(-since * 4.2)) * W * (0.14 + rnd(i + 70) * 0.42);
          const s = lerp(...kind.size, rnd(i + 9)) * (layer ? 1.4 : 1);
          put(
            g,
            shape,
            W / 2 + Math.cos(a) * reach,
            H * 0.48 +
              Math.sin(a) * reach * 0.8 +
              Math.sign(kind.vy) * since ** 2 * 60,
            s,
            s,
            (1 - life01) * 1.4,
            kind.spin ? a + since * 3 * (rnd(i + 2) - 0.5) : 0,
          );
        }
        const arrive = seg(since, 0.3, 1.8);
        const total = Math.round(kind.n * (quality < 0.8 ? 0.5 : 1));
        for (let i = 0; i < total; i++) {
          const near = rnd(i + 200);
          // Une sur quatre passe devant, plus grande et plus pâle.
          if ((near > 0.75 ? 1 : 0) !== layer) continue;
          const pace = kind.vy * (0.5 + near);
          const y = (((rnd(i + 300) + since * pace) % 1.2) + 1.2) % 1.2;
          const x = (rnd(i + 400) + eye.x * -0.02 * (0.5 + near) + 1) % 1;
          const s = lerp(...kind.size, near) * (layer ? 1.5 : 1);
          const blink = kind.blink
            ? 0.55 + 0.45 * Math.sin(life * kind.blink + i * 2.4)
            : 1;
          put(
            g,
            shape,
            x * W + Math.sin(life * 0.7 + i) * kind.sway,
            (y - 0.1) * H,
            s,
            s,
            arrive * blink * (layer ? 0.55 : 0.85),
            kind.spin ? life * kind.spin * (rnd(i + 6) - 0.5) * 2 + i : 0,
          );
        }
        g.globalCompositeOperation = "lighter";
      }
      requestAnimationFrame(frame);

      return {
        cut(value) {
          cut = value;
        },
        reveal(options) {
          show = options;
          const c = options.color.split(" ").map(Number);
          tint = { glow: glow(c), beam: beam(c), rays: rays(c) };
          kind = KINDS[options.kind];
          if (kind) shape = sheet(64, 64, SHAPES[options.kind]);
          const image = new Image();
          image.onload = image.onerror = () => {
            world.style.backgroundImage = `url("${image.src}")`;
            ready = true;
          };
          image.src = options.art;
          cut = 1;
          run = 0;
        },
      };
    },
  };
})();
