// GitHub-style calendar and small SVG line charts.
import { dayKey } from './store.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SVG = 'http://www.w3.org/2000/svg';

const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
};

export function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function prettyDate(key) {
  return parseKey(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * Calendar heatmap: one column per week (Sunday at top), the last `weeks` weeks.
 * `summaryFor(key)` returns {level, fullSets, target}.
 */
export function renderHeatmap(container, summaryFor, onPick, { weeks = 26, selected } = {}) {
  container.innerHTML = '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - start.getDay() - (weeks - 1) * 7);

  let lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    const weekStart = new Date(start);
    weekStart.setDate(start.getDate() + w * 7);
    const label = document.createElement('div');
    label.className = 'mlabel';
    if (weekStart.getMonth() !== lastMonth) {
      // Label the first week that starts in a new month.
      if (w > 0 || weekStart.getDate() <= 7) label.textContent = MONTHS[weekStart.getMonth()];
      lastMonth = weekStart.getMonth();
    }
    container.appendChild(label);

    for (let d = 0; d < 7; d++) {
      const date = new Date(weekStart);
      date.setDate(weekStart.getDate() + d);
      const key = dayKey(date);
      const cell = document.createElement('button');
      if (date > today) {
        cell.className = 'cell future';
        cell.tabIndex = -1;
      } else {
        const s = summaryFor(key);
        cell.className = `cell ${s.level}` + (key === selected ? ' sel' : '');
        const what = s.level === 'none' ? 'no exercises' : `${s.fullSets} of ${s.target} sets`;
        cell.title = `${prettyDate(key)}: ${what}`;
        cell.setAttribute('aria-label', cell.title);
        cell.addEventListener('click', () => onPick(key));
      }
      container.appendChild(cell);
    }
  }
  // Show the most recent weeks first on narrow screens.
  container.parentElement.scrollLeft = container.parentElement.scrollWidth;
}

/**
 * Line chart over dates. series: [{name, color, points: [{key, v}]}]
 * All series share one y axis (mm).
 */
export function renderLineChart(container, series, { unit = 'mm' } = {}) {
  container.innerHTML = '';
  const keys = [...new Set(series.flatMap((s) => s.points.map((p) => p.key)))].sort();
  if (!keys.length) {
    container.innerHTML = '<div class="empty">No measurements yet. They are recorded from each completed hold.</div>';
    return;
  }

  if (series.length > 1) {
    const lg = document.createElement('div');
    lg.className = 'chart-legend';
    lg.innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('');
    container.appendChild(lg);
  }

  const W = 340,
    H = 170,
    m = { l: 30, r: 44, t: 10, b: 22 };
  const iw = W - m.l - m.r,
    ih = H - m.t - m.b;
  const t0 = parseKey(keys[0]).getTime();
  const t1 = parseKey(keys[keys.length - 1]).getTime();
  const span = Math.max(t1 - t0, 86400000);
  const x = (key) => m.l + (keys.length === 1 ? iw / 2 : ((parseKey(key).getTime() - t0) / span) * iw);

  const all = series.flatMap((s) => s.points.map((p) => p.v));
  const vmax = Math.max(...all);
  const step = niceStep(vmax / 4);
  const ymax = Math.max(step * 4, Math.ceil(vmax / step) * step);
  const y = (v) => m.t + ih - (v / ymax) * ih;

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  svg.setAttribute('aria-label', series.map((s) => `${s.name}: latest ${s.points.at(-1)?.v ?? '–'} ${unit}`).join('; '));
  const grid = el('g', { class: 'grid' }, svg);
  for (let v = 0; v <= ymax + 1e-9; v += step) {
    el('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }, grid);
    el('text', { x: m.l - 6, y: y(v) + 3, 'text-anchor': 'end', class: 'tick' }, svg).textContent = +v.toFixed(1);
  }
  // First and last date on the x axis.
  const fmt = (k) => parseKey(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  el('text', { x: x(keys[0]), y: H - 4, 'text-anchor': keys.length === 1 ? 'middle' : 'start', class: 'tick' }, svg).textContent = fmt(keys[0]);
  if (keys.length > 1)
    el('text', { x: x(keys.at(-1)), y: H - 4, 'text-anchor': 'end', class: 'tick' }, svg).textContent = fmt(keys.at(-1));

  for (const s of series) {
    if (!s.points.length) continue;
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.key).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    el('path', { d, class: 'line', stroke: s.color }, svg);
    const last = s.points.at(-1);
    el('circle', { cx: x(last.key), cy: y(last.v), r: 4, fill: s.color, class: 'dot' }, svg);
    // Direct label on the latest value.
    el('text', { x: x(last.key) + 8, y: y(last.v) + 4, class: 'label' }, svg).textContent =
      `${last.v.toFixed(1)}`;
  }

  // Hover / tap: crosshair + tooltip on the nearest day.
  const xhair = el('line', { class: 'xhair', y1: m.t, y2: m.t + ih, visibility: 'hidden' }, svg);
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;
  const hit = el('rect', { x: m.l - 10, y: 0, width: iw + 20, height: H, fill: 'transparent' }, svg);
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    let best = keys[0];
    for (const k of keys) if (Math.abs(x(k) - px) < Math.abs(x(best) - px)) best = k;
    xhair.setAttribute('x1', x(best));
    xhair.setAttribute('x2', x(best));
    xhair.setAttribute('visibility', 'visible');
    const rows = series
      .map((s) => {
        const p = s.points.find((q) => q.key === best);
        return p ? `<div><i style="background:${s.color}"></i>${s.name}: <b>${p.v.toFixed(1)} ${unit}</b></div>` : '';
      })
      .join('');
    tip.innerHTML = `<div>${fmt(best)}</div>${rows}`;
    tip.hidden = false;
    tip.style.left = `${(x(best) / W) * r.width}px`;
    tip.style.top = `${(m.t / H) * r.height + (container.querySelector('.chart-legend')?.offsetHeight || 0)}px`;
  };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', () => {
    tip.hidden = true;
    xhair.setAttribute('visibility', 'hidden');
  });
  container.appendChild(svg);
  container.appendChild(tip);
}

function niceStep(raw) {
  if (raw <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
