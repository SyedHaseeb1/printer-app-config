import { h, fmtClock, fmtTime } from './dom.js';
import { WARN_TEMP_C, HIGH_TEMP_C } from '../printer.js';

const RANGES = [
  { hours: 1, label: '1 h' },
  { hours: 6, label: '6 h' },
  { hours: 24, label: '24 h' },
  { hours: 168, label: '7 d' },
];
const MAX_POINTS = 160;

/** Average samples into at most `n` equal time buckets. */
export function bucketize(points, since, until, n = MAX_POINTS) {
  if (points.length <= n) return points;
  const size = (until - since) / n;
  const buckets = new Map();
  for (const p of points) {
    const i = Math.min(n - 1, Math.floor((p.timestamp - since) / size));
    const b = buckets.get(i) || { sum: 0, count: 0, ts: 0 };
    b.sum += p.temperature;
    b.count += 1;
    b.ts += p.timestamp;
    buckets.set(i, b);
  }
  return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => ({ timestamp: b.ts / b.count, temperature: b.sum / b.count }));
}

export function mountChart(root, { controller, storage }) {
  let hours = 24;
  let pts = [];
  let geometry = null;
  const canvas = h('canvas', { class: 'chart-canvas', role: 'img', 'aria-label': 'Printhead temperature history' });
  const readout = h('p', { class: 'muted chart-readout' }, '');
  const stats = h('p', { class: 'muted' }, '');
  const select = h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': 'Chart range' },
    RANGES.map((r) =>
      h('button', { type: 'button', class: `seg-btn${r.hours === hours ? ' active' : ''}`, dataset: { hours: r.hours }, onClick: (e) => {
        hours = r.hours;
        for (const b of select.children) b.classList.toggle('active', b === e.currentTarget);
        draw();
      } }, r.label)
    )
  );
  root.append(h('div', { class: 'row space' }, h('h3', { class: 'card-title' }, 'Temperature history'), select), h('div', { class: 'chart-box' }, canvas), readout, stats);

  const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  function draw() {
    const now = Date.now();
    const since = now - hours * 3600 * 1000;
    pts = bucketize(storage.listTemperatures(hours, now), since, now);
    const box = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(200, Math.floor(box.width));
    const hgt = 220;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = hgt * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hgt}px`;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    const text = css('--text-dim', '#9aa4b2');
    const grid = css('--border', '#2a3340');
    const line = css('--accent', '#4da3ff');
    ctx.font = '11px system-ui, sans-serif';
    geometry = null;

    if (pts.length === 0) {
      ctx.fillStyle = text;
      ctx.textAlign = 'center';
      ctx.fillText('No temperature data in this range yet (samples are stored every 30 s)', w / 2, hgt / 2);
      stats.textContent = '';
      readout.textContent = '';
      return;
    }
    const temps = pts.map((p) => p.temperature);
    let lo = Math.floor(Math.min(...temps) - 3);
    let hi = Math.ceil(Math.max(...temps) + 3);
    if (hi - lo < 20) hi = lo + 20;
    const m = { l: 40, r: 12, t: 10, b: 24 };
    const pw = w - m.l - m.r;
    const ph = hgt - m.t - m.b;
    const x = (ts) => m.l + ((ts - since) / (now - since)) * pw;
    const y = (t) => m.t + (1 - (t - lo) / (hi - lo)) * ph;

    ctx.strokeStyle = grid;
    ctx.fillStyle = text;
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4;
      const yy = y(v);
      ctx.beginPath();
      ctx.moveTo(m.l, yy);
      ctx.lineTo(w - m.r, yy);
      ctx.stroke();
      ctx.fillText(`${v.toFixed(0)}\u00b0`, m.l - 6, yy + 4);
    }
    for (const [lvl, color] of [[WARN_TEMP_C, css('--warn', '#f5a524')], [HIGH_TEMP_C, css('--critical', '#f31260')]]) {
      if (lvl > lo && lvl < hi) {
        ctx.strokeStyle = color;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(m.l, y(lvl));
        ctx.lineTo(w - m.r, y(lvl));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.fillStyle = text;
    ctx.textAlign = 'left';
    ctx.fillText(hours > 24 ? new Date(since).toLocaleDateString() : fmtClock(since), m.l, hgt - 6);
    ctx.textAlign = 'right';
    ctx.fillText('now', w - m.r, hgt - 6);

    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(x(p.timestamp), y(p.temperature)) : ctx.moveTo(x(p.timestamp), y(p.temperature))));
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineTo(x(pts[pts.length - 1].timestamp), m.t + ph);
    ctx.lineTo(x(pts[0].timestamp), m.t + ph);
    ctx.closePath();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = line;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (pts.length < 3) {
      ctx.fillStyle = line;
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(x(p.timestamp), y(p.temperature), 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    geometry = { x, pts };
    const min = Math.min(...temps);
    const max = Math.max(...temps);
    const avg = temps.reduce((a, b) => a + b, 0) / temps.length;
    stats.textContent = `Min ${min.toFixed(1)}\u00b0C  |  Avg ${avg.toFixed(1)}\u00b0C  |  Max ${max.toFixed(1)}\u00b0C  |  ${pts.length} point${pts.length === 1 ? '' : 's'}`;
    readout.textContent = 'Hover the chart for values.';
  }

  canvas.addEventListener('mousemove', (e) => {
    if (!geometry) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let best = geometry.pts[0];
    for (const p of geometry.pts) if (Math.abs(geometry.x(p.timestamp) - mx) < Math.abs(geometry.x(best.timestamp) - mx)) best = p;
    readout.textContent = `${fmtTime(best.timestamp)}: ${best.temperature.toFixed(1)}\u00b0C`;
  });

  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => draw()).observe(canvas.parentElement);
  controller.on('temps', draw);
  draw();
  return { redraw: draw };
}
