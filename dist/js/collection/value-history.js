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

// Les courbes à montrer, chacune avec ses points { day, value } : les cartes en
// blanc et, si le joueur en a, le scellé en doré (à partir du premier jour où
// il en possède). La couleur suit la courbe, même seule.
function historySeries(points) {
  const from = points.findIndex((p) => p.sealed > 0);
  if (from < 0) return [{ key: "cards", name: "Cartes", points }];
  const sealed = {
    key: "sealed",
    name: "Scellé",
    points: points
      .slice(from)
      .filter((p) => p.sealed !== null)
      .map((p) => ({ day: p.day, value: p.sealed })),
  };
  return points.some((p) => p.copies)
    ? [{ key: "cards", name: "Cartes", points }, sealed]
    : [sealed];
}
// Courbes éteintes par un appui sur leur nom ; il en reste toujours une.
const historyHidden = new Set();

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

function drawValueHistory(section, data) {
  const all = data.points;
  if (!all.length) {
    section.innerHTML = "";
    return;
  }
  const points = pointsInPeriod(all, historyPeriod, data.today);
  const series = historySeries(points);
  const shown = series.filter((s) => !historyHidden.has(s.key));
  const visible = shown.length ? shown : series;
  const change = historyChange(series[0].points);
  const both = series.length > 1;
  const periodName =
    historyPeriod === "all"
      ? "depuis le début"
      : `sur ${historyPeriods.find(([k]) => k === historyPeriod)[1]}`;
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
      points.length < 2
        ? ""
        : both
          ? `<div class="history-legend" role="group" aria-label="Courbes affichées">${series
              .map((s) => {
                const move = historyChange(s.points);
                return `<button type="button" data-serie="${s.key}" aria-pressed="${visible.includes(s)}"><i class="history-key ${s.key}"></i><b>${s.name}</b>${move ? `<span class="history-change ${move.up ? "up" : "down"}">${changeText(move)}</span>` : ""}</button>`;
              })
              .join("")}<small>${periodName}</small></div>`
          : change
            ? `<div class="history-summary"><span class="history-change ${change.up ? "up" : "down"}">${changeText(change)}</span><small>${periodName}</small></div>`
            : ""
    }
    ${
      points.length < 2
        ? `<p class="history-start">L’historique commence le ${historyLongDay.format(since)}. Reviens demain : un point est ajouté chaque jour et la courbe se dessinera.</p>`
        : `<div class="history-chart" id="history-chart"></div>`
    }
    <details class="history-table"><summary>Voir le détail jour par jour</summary>
      <table><thead><tr><th scope="col">Jour</th>${series.map((s) => `<th scope="col">${both ? s.name : "Valeur"}</th>`).join("")}${both ? "" : '<th scope="col">Cartes</th>'}</tr></thead><tbody>${[
        ...points,
      ]
        .reverse()
        .map(
          (p) =>
            `<tr><td>${historyDay.format(dayDate(p.day))}</td>${series.map((s) => `<td>${historyValue(s, p.day)}</td>`).join("")}${both ? "" : `<td>${p.copies}</td>`}</tr>`,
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
  section.querySelectorAll("[data-serie]").forEach(
    (b) =>
      (b.onclick = () => {
        const key = b.dataset.serie;
        if (!historyHidden.delete(key) && visible.length > 1)
          historyHidden.add(key);
        drawValueHistory(section, data);
      }),
  );
  const chart = section.querySelector("#history-chart");
  if (chart) drawHistoryChart(chart, visible);
}
// Valeur d'une courbe un jour donné, « — » si elle n'avait pas commencé.
function historyValue(series, day) {
  const point = series.points.find((p) => p.day === day);
  return point ? euros.format(point.value) : "—";
}

// Courbes en SVG : traits de 2 px, voile léger sous une courbe seule, trois
// repères discrets, et un curseur qui suit le doigt (ou les flèches du clavier).
// `series` : une ou deux courbes de historySeries, sur la même échelle en euros.
function drawHistoryChart(box, series) {
  const alone = series.length === 1;
  const days = [
    ...new Set(series.flatMap((s) => s.points.map((p) => p.day))),
  ].sort();
  const width = Math.max(260, box.clientWidth || 320),
    padL = 8,
    padR = 8,
    padT = alone ? 56 : 76, // bande du haut réservée à la bulle d'info
    padB = 26,
    height = padT + 172;
  const values = series.flatMap((s) => s.points.map((p) => p.value));
  let min = Math.min(...values),
    max = Math.max(...values);
  if (max - min < 1) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  min = Math.max(0, min - span * 0.12);
  max += span * 0.12;
  const t0 = dayDate(days[0]).getTime(),
    t1 = dayDate(days.at(-1)).getTime();
  const x = (day) =>
    padL +
    ((dayDate(day).getTime() - t0) / (t1 - t0 || 1)) * (width - padL - padR);
  const y = (v) =>
    padT + (1 - (v - min) / (max - min)) * (height - padT - padB);
  const lineOf = (points) =>
    points
      .map(
        (p, i) =>
          `${i ? "L" : "M"}${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`,
      )
      .join("");
  const base = height - padB;
  const grid = [0, 0.5, 1].map((f) => min + (max - min) * f);
  const names = alone ? "de la valeur" : "de la valeur des cartes et du scellé";
  const tint = series[0].key === "sealed" ? "#ffb52e" : "#27dcb5";
  const [first] = series;
  box.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" tabindex="0" aria-label="Courbe ${names}, du ${historyLongDay.format(dayDate(days[0]))} au ${historyLongDay.format(dayDate(days.at(-1)))}. Flèches gauche et droite pour parcourir les jours.">
      ${
        alone
          ? `<defs><linearGradient id="history-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tint}" stop-opacity=".22"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></linearGradient></defs>
      <path d="${lineOf(first.points)}L${x(first.points.at(-1).day).toFixed(1)},${base}L${x(first.points[0].day).toFixed(1)},${base}Z" fill="url(#history-fill)"/>`
          : ""
      }
      ${grid
        .map(
          (v) =>
            `<line class="history-grid" x1="${padL}" x2="${width - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`,
        )
        .join("")}
      ${series
        .map(({ key, points }) => {
          const last = points.at(-1);
          return `<path class="history-line ${key}" d="${lineOf(points)}"/><circle class="history-end ${key}" cx="${x(last.day).toFixed(1)}" cy="${y(last.value).toFixed(1)}" r="4.5"/>`;
        })
        .join("")}
      ${grid
        .map(
          (v) =>
            `<text class="history-label" x="${width - padR}" y="${(y(v) - 5).toFixed(1)}" text-anchor="end">${historyAxis.format(v)}</text>`,
        )
        .join("")}
      <text class="history-label" x="${padL}" y="${height - 6}">${historyDay.format(dayDate(days[0]))}</text>
      <text class="history-label" x="${width - padR}" y="${height - 6}" text-anchor="end">${historyDay.format(dayDate(days.at(-1)))}</text>
      <g class="history-cursor" hidden><line y1="${padT - 6}" y2="${base}"/>${series.map(({ key }) => `<circle class="${key}" r="5"/>`).join("")}</g>
    </svg><div class="history-tip" role="status" hidden></div>`;
  const svg = box.querySelector("svg"),
    cursor = svg.querySelector(".history-cursor"),
    tip = box.querySelector(".history-tip");
  let current = days.length - 1;
  const show = (i) => {
    current = Math.max(0, Math.min(days.length - 1, i));
    const day = days[current],
      px = x(day);
    cursor.hidden = false;
    cursor.querySelector("line").setAttribute("x1", px);
    cursor.querySelector("line").setAttribute("x2", px);
    tip.hidden = false;
    tip.innerHTML = "";
    let copies;
    series.forEach(({ key, name, points }, n) => {
      const p = points.find((point) => point.day === day);
      const dot = cursor.querySelectorAll("circle")[n];
      // display : l'attribut hidden ne cache pas un élément SVG partout.
      dot.style.display = p ? "" : "none";
      if (!p) return;
      dot.setAttribute("cx", px);
      dot.setAttribute("cy", y(p.value));
      copies ??= p.copies;
      const value = document.createElement("strong");
      if (!alone) {
        const mark = document.createElement("i");
        mark.className = "history-key " + key;
        const label = document.createElement("span");
        label.textContent = name;
        value.append(mark, label);
      }
      value.append(euros.format(p.value));
      tip.append(value);
    });
    const info = document.createElement("small");
    info.textContent =
      historyLongDay.format(dayDate(day)) +
      // Le scellé n'a pas de nombre de cartes.
      (alone && copies !== undefined
        ? ` · ${copies} carte${copies > 1 ? "s" : ""}`
        : "");
    tip.append(info);
    const scale = svg.getBoundingClientRect().width / width || 1;
    const half = tip.offsetWidth / 2;
    tip.style.left =
      Math.min(Math.max(px * scale, half), box.clientWidth - half) + "px";
  };
  const hide = () => {
    cursor.hidden = true;
    tip.hidden = true;
  };
  const nearest = (event) => {
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    let best = 0;
    days.forEach((day, i) => {
      if (Math.abs(x(day) - px) < Math.abs(x(days[best]) - px)) best = i;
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
function historySparkline(points, key = "cards") {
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
  return `<svg class="hero-spark ${key}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
}
