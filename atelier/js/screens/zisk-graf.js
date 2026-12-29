// Dnes: graf denního zisku (Jakub 18. 12.). Jedna linka, výchozí od 1. 11., najetím/dotykem detail dne.
// Zisk dne = stejný jako sloupec Zisk ve Financích (rowsOf.margin): tržby − vratky toho dne − reklama − AI − tisk a doprava − poplatky a ostatní − DPH − firemní výdaje.
// Firemní výdaje jsou v den platby (Jakub 29. 12.), den s velkou platbou proto může být hluboko v minusu.
import { ui, set } from '../ui.js';
import { esc, kc, weekday, dateShort, NB } from '../format.js';
import { data } from '../data/index.js';
import { use } from '../remote.js';
import { rowsOf, dayGaps } from './finance-live.js';

const RANGES = [['nov', 'Od 1. 11.'], ['d30', '30 dní'], ['all', 'Celkově']];
const todayKey = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
const W = 1000, H = 200;
let pts = []; // body posledního vykresleného grafu pro najetí myší

const missing = r => dayGaps(r, todayKey()).filter(g => !/^Dnešek/.test(g));
const say = p => `${weekday(p.r.t)} ${dateShort(p.r.t)}${p.today ? ' (zatím)' : ''}: zisk ${kc(p.r.margin)}. ${missing(p.r).join(' ')}`.trim();
const short = v => { const a = Math.abs(v); return (v < 0 ? '−' : '') + (a >= 1000 ? String(Math.round(a / 100) / 10).replace('.', ',') + NB + 'tis.' : Math.round(a) + NB + 'Kč'); };

export function profitChart() {
  if (!data.finance) return '';
  const fin = use('finance', () => data.finance());
  const range = ui.f.ziskRange || 'nov';
  const head = meta => `<div class="card-head"><h2 id="h-zisk">Zisk po dnech</h2><span class="meta">${meta}</span>
    <div class="seg zg-seg" role="group" aria-label="Období grafu">${RANGES.map(([k, l]) => `<button type="button" aria-pressed="${range === k}" data-act="zisk-range" data-arg="${k}">${l}</button>`).join('')}</div></div>`;
  if (fin.status !== 'ok' || !fin.data) return `<section class="card a-zisk" aria-labelledby="h-zisk" data-el="graf-zisku">${head(fin.status === 'error' ? 'nepodařilo se načíst' : 'načítám…')}</section>`;
  const t = todayKey(), all = rowsOf(fin.data, 0).filter(r => r.key <= t);
  const from = range === 'nov' ? '2026-11-01' : range === 'd30' ? new Date(Date.parse(t + 'T12:00:00Z') - 29 * 864e5).toISOString().slice(0, 10) : '0000';
  const rows = all.filter(r => r.key >= from);
  if (rows.length < 2) { pts = []; return `<section class="card a-zisk" aria-labelledby="h-zisk" data-el="graf-zisku">${head('')}<p class="muted small">Zatím málo dní na graf.</p></section>`; }
  const vals = rows.map(r => r.margin), total = vals.reduce((a, v) => a + v, 0);
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals); const pad = (hi - lo) * 0.08 || 1000; hi += pad; if (lo < 0) lo -= pad;
  const x = i => (i / (rows.length - 1)) * W, y = v => H - ((v - lo) / (hi - lo)) * H;
  pts = rows.map((r, i) => ({ x: x(i) / W, y: y(r.margin) / H, r, today: r.key === t }));
  const path = (a, b) => rows.slice(a, b).map((r, i) => `${i ? 'L' : 'M'}${x(a + i).toFixed(1)},${y(r.margin).toFixed(1)}`).join('');
  const line = path(0), open = rows[rows.length - 1].key === t; // úsek do dneška je čárkovaně, den ještě běží
  const zero = y(0).toFixed(1), area = `${line}L${W},${zero}L0,${zero}Z`;
  const cele = rows.filter(r => !r.adsMissing && !r.adsPending && !r.noPrice), best = (cele.length ? cele : rows).reduce((a, r) => (r.margin > a.margin ? r : a)); // den bez známé reklamy nebo ceny tisku vypadá lépe, než byl
  const step = Math.ceil(rows.length / 8);
  // Popisky osy X: ~8 na šířku, na mobilu každý druhý (třída odd); poslední den vždy.
  const tickIdx = rows.map((_, i) => i).filter(i => i % step === 0 && rows.length - 1 - i >= step / 2).concat(rows.length - 1);
  const ticks = tickIdx.map((i, j) => `<span class="${j % 2 && j !== tickIdx.length - 1 ? 'odd' : ''}" data-css="left:${(x(i) / W * 100).toFixed(2)}%">${rows[i].key === t ? 'dnes' : dateShort(rows[i].t)}</span>`).join('');
  return `<section class="card a-zisk" aria-labelledby="h-zisk" data-el="graf-zisku">
    ${head(`celkem <b>${kc(total)}</b> · nejlepší den ${dateShort(best.t)} ${kc(best.margin)}`)}
    <div class="zg">
      <div class="zg-y" aria-hidden="true"><span>${short(hi - pad)}</span>${lo < 0 ? `<span data-css="top:${(zero / H * 100).toFixed(2)}%">0</span>` : ''}<span class="zg-y0">${lo < 0 ? short(lo + pad) : '0'}</span></div>
      <div class="zg-plot" role="slider" tabindex="0" data-k="zg-plot" aria-label="${esc(`Zisk po dnech od ${dateShort(rows[0].t)}, celkem ${kc(total)}. Šipkami mezi dny.`)}" aria-valuemin="1" aria-valuemax="${rows.length}" aria-valuenow="${rows.length}" aria-valuetext="${esc(say(pts[pts.length - 1]))}">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
          <line class="zg-zero" x1="0" x2="${W}" y1="${zero}" y2="${zero}" vector-effect="non-scaling-stroke"/>
          <path class="zg-area" d="${area}"/>
          <path class="zg-line" d="${open ? path(0, -1) : line}" vector-effect="non-scaling-stroke"/>${open ? `<path class="zg-line zg-open" d="${path(rows.length - 2)}" vector-effect="non-scaling-stroke"/>` : ''}
        </svg>
        <i class="zg-cross" hidden></i><i class="zg-dot" hidden></i>
        <div class="zg-tip" hidden></div>
      </div>
      <div class="zg-x" aria-hidden="true">${ticks}</div>
    </div>
  </section>`;
}

export const profitAct = { 'zisk-range': el => { ui.f.ziskRange = el.dataset.arg; set({}); } };

// Najetí myší / prstem: bez překreslení stránky, jen posune bod a bublinu.
function hover(e) {
  const plot = e.target.closest?.('.zg-plot'); if (!plot || !pts.length) return;
  const b = plot.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width));
  show(plot, Math.round(f * (pts.length - 1)));
}
let at = -1;
function show(plot, i) {
  at = i; const b = plot.getBoundingClientRect(), p = pts[i], r = p.r, gap = missing(r);
  const cross = plot.querySelector('.zg-cross'), dot = plot.querySelector('.zg-dot'), tip = plot.querySelector('.zg-tip');
  cross.hidden = dot.hidden = tip.hidden = false;
  cross.style.setProperty('left', p.x * 100 + '%');
  dot.style.setProperty('left', p.x * 100 + '%'); dot.style.setProperty('top', p.y * 100 + '%');
  dot.classList.toggle('neg', r.margin < 0);
  tip.innerHTML = `<b>${esc(weekday(r.t))} ${dateShort(r.t)}${p.today ? ' (zatím)' : ''}</b><span class="zg-v ${r.margin < 0 ? 'neg' : ''}">${kc(r.margin)}</span><span class="muted tiny">tržby ${kc(r.sales)} · ${r.orders}${NB}obj.${r.refunds ? ` · vratky ${kc(-r.refunds)}` : ''} · reklama ${r.adsMissing ? 'chybí' : r.adsPending ? 'zatím není' : kc(r.ads)}</span>${gap.map(g => `<span class="tiny warn-t zg-gap">${g}</span>`).join('')}`;
  plot.setAttribute('aria-valuenow', i + 1); plot.setAttribute('aria-valuetext', say(p));
  // Bublina vpravo od bodu, u pravého kraje vlevo; nikdy nepřeteče přes kartu.
  const px = p.x * b.width, tw = tip.offsetWidth;
  let left = px + 14; if (left + tw > b.width) left = px - 14 - tw;
  tip.style.setProperty('left', Math.max(-48, Math.min(b.width - tw, left)) + 'px');
}
function leave(e) { const plot = e.target.closest?.('.zg-plot'); if (plot && !plot.contains(e.relatedTarget)) for (const el of plot.querySelectorAll('.zg-cross, .zg-dot, .zg-tip')) el.hidden = true; }
document.addEventListener('keydown', e => {
  const plot = e.target.closest?.('.zg-plot'); if (!plot || !pts.length || !/^(Arrow(Left|Right)|Home|End|Escape)$/.test(e.key)) return;
  if (e.key === 'Escape') { at = -1; for (const el of plot.querySelectorAll('.zg-cross, .zg-dot, .zg-tip')) el.hidden = true; return; }
  e.preventDefault(); const n = pts.length - 1, now = at < 0 || at > n ? n : at;
  show(plot, e.key === 'Home' ? 0 : e.key === 'End' ? n : Math.max(0, Math.min(n, now + (e.key === 'ArrowLeft' ? (at < 0 ? 0 : -1) : 1))));
});
document.addEventListener('pointermove', hover);
document.addEventListener('pointerdown', hover);
document.addEventListener('pointerout', leave);
