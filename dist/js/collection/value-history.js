/**
 * Historique de la valeur (Statistiques, et petite courbe de l'accueil).
 * Un point par jour enregistré par le serveur (/api/collection/history).
 */
let valueHistoryCache = null; // { at, data }

async function loadValueHistory(maxAge = 60000) {
  if (valueHistoryCache && Date.now() - valueHistoryCache.at < maxAge)
    return valueHistoryCache.data;
  const response = await fetch("/api/collection/history", {
    credentials: "same-origin",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error();
  const data = await response.json();
  valueHistoryCache = { at: Date.now(), data };
  return data;
}

const historyPeriods = [
  ["7", "7 j"],
  ["30", "1 mois"],
  ["90", "3 mois"],
  ["365", "1 an"],
  ["all", "Tout"],
];
let historyPeriod = "30";

const historyDay = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const historyLongDay = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const historyAxis = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});
const dayDate = (day) => new Date(day + "T00:00:00Z");

function pointsInPeriod(points, period, today) {
  if (period === "all") return points;
  const from = dayDate(today);
  from.setUTCDate(from.getUTCDate() - Number(period));
  return points.filter((p) => dayDate(p.day) >= from);
}

// Variation entre le premier et le dernier point : « ▲ +12,40 € · +4,6 % ».
function historyChange(points) {
  if (points.length < 2) return null;
  const first = points[0].value,
    last = points.at(-1).value,
    diff = last - first;
  const pct = first ? (diff / first) * 100 : null;
  return { diff, pct, up: diff >= 0 };
}
function changeText(change) {
  if (!change) return "";
  const sign = change.up ? "+" : "−";
  const pct =
    change.pct === null
      ? ""
      : ` · ${sign}${Math.abs(change.pct).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;
  return `${change.up ? "▲" : "▼"} ${sign}${euros.format(Math.abs(change.diff))}${pct}`;
}

function renderValueHistory(section) {
  section.innerHTML = `<div class="history-card"><h2>Évolution de la valeur</h2><span class="skeleton skeleton-row history-skeleton"></span></div>`;
  loadValueHistory()
    .then((data) => {
      if (section.isConnected) drawValueHistory(section, data);
    })
    .catch(() => {
      if (section.isConnected)
        section.innerHTML = `<div class="history-card"><h2>Évolution de la valeur</h2><p class="note">L’historique est momentanément indisponible. Réessaie dans quelques minutes.</p></div>`;
    });
}

// Aussi utilisée pour la valeur du scellé (scelle.js), sans nombre de cartes.
function drawValueHistory(section, data) {
  const all = data.points;
  const withCopies = all[0]?.copies !== undefined;
  if (!all.length) {
    section.innerHTML = "";
    return;
  }
  const points = pointsInPeriod(all, historyPeriod, data.today);
  const change = historyChange(points);
  const since = dayDate(all[0].day);
  section.innerHTML = `<div class="history-card">
    <div class="history-head">
      <h2>Évolution de la valeur</h2>
      ${
        all.length < 2
          ? ""
          : `<div class="history-periods" role="group" aria-label="Période">${historyPeriods
              .map(
                ([key, label]) =>
                  `<button type="button" data-period="${key}" aria-pressed="${key === historyPeriod}">${label}</button>`,
              )
              .join("")}</div>`
      }
    </div>
    ${
      change
        ? `<div class="history-summary"><span class="history-change ${change.up ? "up" : "down"}">${changeText(change)}</span><small>${historyPeriod === "all" ? "depuis le début" : `sur ${historyPeriods.find(([k]) => k === historyPeriod)[1]}`}</small></div>`
        : ""
    }
    ${
      points.length < 2
        ? `<p class="history-start">L’historique commence le ${historyLongDay.format(since)}. Reviens demain : un point est ajouté chaque jour et la courbe se dessinera.</p>`
        : `<div class="history-chart" id="history-chart"></div>`
    }
    <details class="history-table"><summary>Voir le détail jour par jour</summary>
      <table><thead><tr><th scope="col">Jour</th><th scope="col">Valeur</th>${withCopies ? '<th scope="col">Cartes</th>' : ""}</tr></thead><tbody>${[
        ...points,
      ]
        .reverse()
        .map(
          (p) =>
            `<tr><td>${historyDay.format(dayDate(p.day))}</td><td>${euros.format(p.value)}</td>${withCopies ? `<td>${p.copies}</td>` : ""}</tr>`,
        )
        .join("")}</tbody></table>
    </details>
  </div>`;
  section.querySelectorAll("[data-period]").forEach(
    (b) =>
      (b.onclick = () => {
        historyPeriod = b.dataset.period;
        drawValueHistory(section, data);
      }),
  );
  const chart = section.querySelector("#history-chart");
  if (chart) drawHistoryChart(chart, points);
}

// Courbe en SVG : trait de 2 px, voile léger dessous, trois repères discrets,
// et un curseur qui suit le doigt (ou les flèches du clavier).
function drawHistoryChart(box, points) {
  const width = Math.max(260, box.clientWidth || 320),
    height = 228,
    padL = 8,
    padR = 8,
    padT = 56, // bande du haut réservée à la bulle d'info
    padB = 26;
  const values = points.map((p) => p.value);
  let min = Math.min(...values),
    max = Math.max(...values);
  if (max - min < 1) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  min = Math.max(0, min - span * 0.12);
  max += span * 0.12;
  const t0 = dayDate(points[0].day).getTime(),
    t1 = dayDate(points.at(-1).day).getTime();
  const x = (p) =>
    padL +
    ((dayDate(p.day).getTime() - t0) / (t1 - t0 || 1)) * (width - padL - padR);
  const y = (v) =>
    padT + (1 - (v - min) / (max - min)) * (height - padT - padB);
  const line = points
    .map(
      (p, i) => `${i ? "L" : "M"}${x(p).toFixed(1)},${y(p.value).toFixed(1)}`,
    )
    .join("");
  const base = height - padB;
  const area = `${line}L${x(points.at(-1)).toFixed(1)},${base}L${x(points[0]).toFixed(1)},${base}Z`;
  const grid = [0, 0.5, 1].map((f) => min + (max - min) * f);
  const last = points.at(-1);
  box.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" tabindex="0" aria-label="Courbe de la valeur, du ${historyLongDay.format(dayDate(points[0].day))} au ${historyLongDay.format(dayDate(last.day))}. Flèches gauche et droite pour parcourir les jours.">
      <defs><linearGradient id="history-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27dcb5" stop-opacity=".22"/><stop offset="1" stop-color="#27dcb5" stop-opacity="0"/></linearGradient></defs>
      ${grid
        .map(
          (v) =>
            `<line class="history-grid" x1="${padL}" x2="${width - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="history-label" x="${width - padR}" y="${(y(v) - 5).toFixed(1)}" text-anchor="end">${historyAxis.format(v)}</text>`,
        )
        .join("")}
      <path d="${area}" fill="url(#history-fill)"/>
      <path class="history-line" d="${line}"/>
      <circle class="history-end" cx="${x(last).toFixed(1)}" cy="${y(last.value).toFixed(1)}" r="4.5"/>
      <text class="history-label" x="${padL}" y="${height - 6}">${historyDay.format(dayDate(points[0].day))}</text>
      <text class="history-label" x="${width - padR}" y="${height - 6}" text-anchor="end">${historyDay.format(dayDate(last.day))}</text>
      <g class="history-cursor" hidden><line y1="${padT - 6}" y2="${base}"/><circle r="5"/></g>
    </svg><div class="history-tip" role="status" hidden></div>`;
  const svg = box.querySelector("svg"),
    cursor = svg.querySelector(".history-cursor"),
    tip = box.querySelector(".history-tip");
  let current = points.length - 1;
  const show = (i) => {
    current = Math.max(0, Math.min(points.length - 1, i));
    const p = points[current],
      px = x(p),
      py = y(p.value);
    cursor.hidden = false;
    cursor.querySelector("line").setAttribute("x1", px);
    cursor.querySelector("line").setAttribute("x2", px);
    cursor.querySelector("circle").setAttribute("cx", px);
    cursor.querySelector("circle").setAttribute("cy", py);
    tip.hidden = false;
    tip.innerHTML = "";
    const value = document.createElement("strong");
    value.textContent = euros.format(p.value);
    const info = document.createElement("small");
    info.textContent =
      historyLongDay.format(dayDate(p.day)) +
      // La courbe d'un produit scellé n'a pas de nombre de cartes.
      (p.copies === undefined
        ? ""
        : ` · ${p.copies} carte${p.copies > 1 ? "s" : ""}`);
    tip.append(value, info);
    const scale = svg.getBoundingClientRect().width / width || 1;
    tip.style.left =
      Math.min(Math.max(px * scale, 70), box.clientWidth - 70) + "px";
  };
  const hide = () => {
    cursor.hidden = true;
    tip.hidden = true;
  };
  const nearest = (event) => {
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(x(p) - px) < Math.abs(x(points[best]) - px)) best = i;
    });
    return best;
  };
  svg.onpointermove = svg.onpointerdown = (event) => show(nearest(event));
  svg.onpointerleave = hide;
  svg.onfocus = () => show(current);
  svg.onblur = hide;
  svg.onkeydown = (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      show(current + (event.key === "ArrowRight" ? 1 : -1));
    }
  };
}

// Petite courbe de l'accueil : 30 derniers jours, sans axes.
// Petite courbe suivie du gain ou de la perte (Accueil et Scellé).
function historyTrend(points) {
  const change = historyChange(points);
  const days = Math.round(
    (dayDate(points.at(-1).day) - dayDate(points[0].day)) / 86400000,
  );
  return `${historySparkline(points)}<span class="${change.up ? "up" : "down"}">${changeText(change)} <small>sur ${days} j</small></span>`;
}
function historySparkline(points) {
  if (points.length < 2) return "";
  const w = 120,
    h = 32,
    values = points.map((p) => p.value);
  const min = Math.min(...values),
    max = Math.max(...values),
    range = max - min || 1;
  const d = points
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${((i / (points.length - 1)) * (w - 4) + 2).toFixed(1)},${(h - 3 - ((p.value - min) / range) * (h - 6)).toFixed(1)}`,
    )
    .join("");
  return `<svg class="hero-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
}
