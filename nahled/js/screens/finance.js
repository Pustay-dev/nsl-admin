// Finance: revenue vs. ads, AI and production per day. Same numbers as Dnes (today's row = today's KPIs).
import * as store from '../store.js';
import { ui, set, toast } from '../ui.js';
import { esc, kc, num, pct, dateShort, weekday, NB, dayKey } from '../format.js';
import { icon } from '../icons.js';

const PERIODS = [[7, '7 dní'], [14, '14 dní'], [30, '30 dní']];
const days = () => (ui.f.finDays ||= 14);

function totals(rows) {
  const t = rows.reduce((a, r) => { for (const k of ['orders', 'revenue', 'ads', 'ai', 'prod', 'margin', 'gens']) a[k] += r[k]; return a; }, { orders: 0, revenue: 0, ads: 0, ai: 0, prod: 0, margin: 0, gens: 0 });
  return t;
}

export function chart(rows, today = store.todayKey()) {
  // Live rows have sales and refunds apart (finance-live.js); sample rows only revenue.
  const salesOf = r => r.sales ?? r.revenue, back = r => r.refunds || 0, hasBack = rows.some(back);
  const peak = Math.max(...rows.map(r => Math.max(salesOf(r), r.ads + r.ai + r.prod + back(r)))) || 1;
  const tick = [1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000].find(x => x * 4 >= peak) || Math.ceil(peak / 4 / 1e4) * 1e4;
  const max = tick * 4; // round gridlines: 5, 10, 15, 20 tis.
  const step = rows.length > 31 ? 7 : rows.length > 14 ? 5 : rows.length > 7 ? 2 : 1;
  return `<div class="chart" role="img" aria-label="Tržby a náklady po dnech" data-el="graf-financi">
    <div class="chart-grid" aria-hidden="true">${[1, .75, .5, .25].map(f => `<span data-css="bottom:${f * 100}%"><em>${String(max * f / 1000).replace('.', ',')}${NB}tis.</em></span>`).join('')}</div>
    <div class="chart-cols" data-css="--n:${rows.length}">${rows.map((r, i) => {
      const cost = r.ads + r.ai + r.prod + back(r), tip = `${weekday(r.t)} ${dateShort(r.t)}${r.key === today ? ' (zatím)' : ''}\nTržby ${kc(salesOf(r))} · ${r.orders} obj.${back(r) ? `\nVratky ${kc(-back(r))}` : ''}\nReklama ${kc(r.ads)}\nAI ${kc(r.ai)}\nVýroba, poplatky, DPH a výdaje ${kc(r.prod)}\nMarže ${kc(r.margin)}`;
      return `<div class="col ${r.key === today ? 'is-today' : ''}" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ', '))}">
        <span class="bar rev" data-css="height:${(salesOf(r) / max) * 100}%"></span>
        <span class="bar cost" data-css="height:${(cost / max) * 100}%"><i class="prod" data-css="flex:${r.prod}"></i><i class="ai" data-css="flex:${r.ai}"></i><i class="ads" data-css="flex:${r.ads}"></i>${back(r) ? `<i class="back" data-css="flex:${back(r)}"></i>` : ''}</span>
        <span class="x">${i % step === 0 || i === rows.length - 1 ? (r.key === today ? 'dnes' : new Date(r.t).getDate() + '.') : ''}</span></div>`; }).join('')}</div>
    <div class="legend"><span><i class="sw rev"></i>Tržby</span><span><i class="sw ads"></i>Reklama</span><span><i class="sw ai"></i>AI</span><span><i class="sw prod"></i>Výroba, poplatky, DPH a výdaje</span>${hasBack ? '<span><i class="sw back"></i>Vratky</span>' : ''}</div>
  </div>`;
}

export default {
  title: () => 'Peníze',
  render() {
    const d = days(), rows = store.financeRows(d), t = totals(rows), today = store.todayKey();
    const mPct = t.revenue ? (t.margin / t.revenue) * 100 : 0, cac = t.orders ? t.ads / t.orders : 0, aov = t.orders ? t.revenue / t.orders : 0;
    const tile = (el, label, value, sub, cls = '') => `<div class="card kpi fin-kpi ${cls}" data-el="${el}"><span class="kpi-label">${label}</span><span class="kpi-value">${value}</span><span class="kpi-sub">${sub}</span></div>`;
    return `<div class="page finance">
      <header class="page-head"><div class="titles"><h1>Peníze</h1><p class="lede">Za posledních ${d} dní zůstalo po reklamě, AI a výrobě <b>${kc(t.margin)}</b> (${pct(mPct)} z tržeb).</p></div>
        <div class="actions"><div class="seg" role="group" aria-label="Období" data-el="filtr-obdobi-finance">${PERIODS.map(([k, l]) => `<button type="button" aria-pressed="${d === k}" data-act="days" data-arg="${k}">${l}</button>`).join('')}</div>
          <button type="button" class="btn btn-primary fin-csv" data-act="csv" data-el="stahnout-csv" aria-label="Stáhnout CSV">${icon('download', 18)}<span class="m-hide">Stáhnout CSV</span></button></div></header>
      <div class="fin-kpis">
        ${tile('fin-trzby', 'Tržby', kc(t.revenue), `${num(t.orders)} objednávek · průměr ${kc(aov)}`)}
        ${tile('fin-reklama', 'Reklama', kc(t.ads), `${kc(cac)} na objednávku`)}
        ${tile('fin-ai', 'AI generování', kc(t.ai), `${num(t.gens)} portrétů · ${String(store.AI_UNIT).replace('.', ',')}${NB}Kč/ks`)}
        ${tile('fin-vyroba', 'Výroba a doprava', kc(t.prod), 'plátna, tisk, rámy, Zásilkovna')}
        ${tile('fin-marze', 'Příspěvková marže', kc(t.margin), `${pct(mPct)} z tržeb`, 'is-accent')}
      </div>
      <section class="card" aria-labelledby="h-chart"><div class="card-head"><h2 id="h-chart">Po dnech</h2><span class="meta">najetím zobrazíte detail dne</span></div>${chart(rows)}</section>
      <section class="card" aria-labelledby="h-tab" data-el="tabulka-financi"><div class="card-head"><h2 id="h-tab">Přehled</h2><span class="meta">dnešní řádek je průběžný</span></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Den</th><th class="r">Obj.</th><th class="r">Tržby</th><th class="r">Reklama</th><th class="r">AI</th><th class="r hide-sm">Výroba</th><th class="r">Marže</th></tr></thead>
        <tbody>${[...rows].reverse().map(r => `<tr ${r.key === today ? 'class="is-today"' : ''}><td>${r.key === today ? '<b>Dnes</b> <span class="badge lilac">zatím</span>' : `${esc(weekday(r.t).slice(0, 2))} ${dateShort(r.t)}`}</td><td class="r">${r.orders}</td><td class="r">${kc(r.revenue)}</td><td class="r">${kc(r.ads)}</td><td class="r">${kc(r.ai)}</td><td class="r hide-sm">${kc(r.prod)}</td><td class="r ${r.margin < 0 ? 'neg' : ''}">${kc(r.margin)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Celkem</td><td class="r">${num(t.orders)}</td><td class="r">${kc(t.revenue)}</td><td class="r">${kc(t.ads)}</td><td class="r">${kc(t.ai)}</td><td class="r hide-sm">${kc(t.prod)}</td><td class="r">${kc(t.margin)}</td></tr></tfoot></table></div></section>
    </div>`;
  },
  act: {
    days: el => { ui.f.finDays = Number(el.dataset.arg); set({}); },
    csv: () => {
      const rows = store.financeRows(days());
      const csv = ['den;objednavky;trzby;reklama;ai;vyroba;marze', ...rows.map(r => [r.key, r.orders, r.revenue, r.ads, r.ai, r.prod, r.margin].join(';'))].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `finance-${dayKey(store.now())}-${days()}d.csv`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('CSV staženo (' + days() + ' dní)', { ico: 'download' });
    },
  },
};
