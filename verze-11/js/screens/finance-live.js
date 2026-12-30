// Finance (live): sales, refunds and every cost per day from admin_finance_summary_v3 → contribution profit.
// Sales = that day's orders before refunds; refunds = money returned on that day, whatever day the order is from (Jakub 23. 12.).
// revenue = sales − refunds, used only for the profit; anything labelled "Tržby" shows sales. Print = KvikTisk price list × pieces + delivery; AI = generations × calibrated
// cost; ads = Meta API, or the manual checkpoint where Meta is missing; subscriptions + other = manual entries. Read only.
import { capitalAct, expensesCard } from './capital.js';
import { ui, set, toast, refresh } from '../ui.js';
import { esc, kc, num, pct, dateShort, weekday, time, dayKey, ago, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { flap } from '../flap.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { det } from './ostatni-spolecne.js';

// Period like Shopify (Jakub 10. 12.): quick presets, more in the menu, or any from–to range in the calendar.
// Every number on the screen comes from the days inside the range; tiles also compare with the previous period of the same length.
const todayKey = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' }); // dny počítá server v Praze
const keyOf = d => d.toLocaleDateString('sv-SE');
const addDays = (k, n) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return keyOf(d); };
const span = (a, b) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 864e5) + 1;
const PRESETS = {
  today: ['Dnes', t => [t, t]],
  yesterday: ['Včera', t => [addDays(t, -1), addDays(t, -1)]],
  d7: ['7 dní', t => [addDays(t, -6), t]],
  d14: ['14 dní', t => [addDays(t, -13), t]],
  d30: ['30 dní', t => [addDays(t, -29), t]],
  week: ['Tento týden', t => { const wd = (new Date(t + 'T12:00:00').getDay() + 6) % 7; return [addDays(t, -wd), t]; }],
  lastweek: ['Minulý týden', t => { const wd = (new Date(t + 'T12:00:00').getDay() + 6) % 7; return [addDays(t, -wd - 7), addDays(t, -wd - 1)]; }],
  month: ['Tento měsíc', t => [t.slice(0, 8) + '01', t]],
  lastmonth: ['Minulý měsíc', t => { const first = t.slice(0, 8) + '01', end = addDays(first, -1); return [end.slice(0, 8) + '01', end]; }],
  all: ['Celkově', () => [null, null]],
};
const QUICK = ['today', 'yesterday', 'd7', 'd30', 'month', 'all'];
const MORE = ['d14', 'week', 'lastweek', 'lastmonth'];
const rangeState = () => (ui.f.finRange ??= { preset: 'all' });
// { from, to, label, prev: [from, to] | null } for the summary s (from/to null = since the start).
function rangeOf(s) {
  const st = rangeState(), t = todayKey(), start = s?.from || '2026-10-12';
  let [from, to] = st.preset === 'custom' ? [st.from, st.to] : PRESETS[st.preset]?.[1](t) || PRESETS.d14[1](t);
  from = from || start; to = to || t; if (from > to) [from, to] = [to, from];
  if (to > t) to = t; if (from < start) from = start; if (from > to) from = to; // před začátkem prodeje ani v budoucnu žádná čísla nejsou
  const len = span(from, to), prev = st.preset === 'all' ? null : [addDays(from, -len), addDays(from, -1)];
  const label = st.preset === 'all' ? `celou dobu od ${dateShort(Date.parse(start + 'T12:00:00'))}` : from === to ? (from === t ? 'dnešek' : dateShort(Date.parse(from + 'T12:00:00'))) : `${dateShort(Date.parse(from + 'T12:00:00'))} – ${dateShort(Date.parse(to + 'T12:00:00'))}`;
  return { from, to, label, prev };
}
const inRange = (rows, a, b) => rows.filter(x => x.key >= a && x.key <= b);
// Jakub 29. 12.: kolik zbývá doplatit KvikTisku = všechno, co tiskli (do 17. 12.), podle cen z jejich faktury, minus co už dostali. Celková částka, nezávisí na zvoleném období.
const zbyvaKt = s => [s.kviktisk?.remaining != null ? `Zbývá doplatit KvikTisku <b>${kc(s.kviktisk.remaining)}</b>` : '', s.mge?.total != null ? `MGE podle jejich ceníku <b>${kc(s.mge.total)}</b>` : ''].filter(Boolean).join('<br>') || 'podle ceníku + doprava';
const T = iso => (iso ? Date.parse(iso) : 0);
const n = v => Number(v) || 0;

const signed = v => (v < 0 ? '−' + kc(-v) : kc(v));
// Jakub 29. 12.: reklama, AI a poplatky Shopify jsou od serveru už s DPH, slovenská DPH je zvlášť (vat_sk), firemní výdaje (company) snižují zisk v den platby.
const sDph = s => (s.service_vat_rate ? `s${NB}DPH ${pct(s.service_vat_rate * 100)}` : '');
const minus = v => (v ? '−' + kc(v) : '—'); // refunds are always shown as money out
// Rozpis dne ukazuje i haléře, aby šel přepočítat; jinde jsou celé koruny.
const kc2 = v => { const a = Math.round(Math.abs(v) * 100) / 100; return (v < 0 ? '−' : '') + (Number.isInteger(a) ? kc(a) : a.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\s/g, NB) + NB + 'Kč'); };
const kdy = iso => (iso ? ago(T(iso)) : 'zatím nikdy');

// Kdy se čísla naposledy opravdu načetla. Neúspěšná obnova na pozadí nechá na obrazovce stará čísla, tak ať je to vidět.
const last = { ok: 0, bad: false };
const summary = () => use('finance', () => data.finance().then(d => { if (last.bad) setTimeout(refresh, 0); last.ok = Date.now(); last.bad = false; return d; }, e => { last.bad = true; setTimeout(refresh, 0); throw e; }));
const staleNote = r => { if (r.status !== 'ok' || !r.error) return ''; const at = last.ok || r.okAt;
  return `<div class="fin-stale" role="status">${icon('alert', 18)}<span class="grow">Čísla se nepodařilo obnovit${at ? `, tahle jsou z${NB}${dayKey(at) === dayKey(Date.now()) ? time(at) : dateShort(at) + ' ' + time(at)}` : ''}.</span><button type="button" class="btn btn-sm" data-act="fin-retry">Zkusit znovu</button></div>`; };
const payoutsR = () => data.payouts ? use('finance-payouts', () => data.payouts()) : null;
const vatNote = s => (s.vat_rate ? `bez DPH ${pct(s.vat_rate * 100)}<br>` : s.vat_rate === 0 ? `s${NB}DPH<br>` : '');

function payoutsCard() {
  const r = payoutsR(); if (!r) return '';
  const card = (meta, body) => `<section class="card" aria-labelledby="h-pay" data-el="vyplaty-shopify"><div class="card-head"><h2 id="h-pay">Výplaty ze Shopify</h2><span class="meta">${meta}</span></div>${body}</section>`;
  if (r.status === 'loading') return card('načítám…', '');
  if (r.status !== 'ok' || !r.data) return card('', `<p class="muted small">Výplaty se nepodařilo načíst. Zkusíme to znovu za chvíli.</p>`);
  const p = r.data, snap = p.snapshot, meta = p.error ? `<span class="warn-t">poslední načtení selhalo, data ${kdy(p.last_success)}</span>` : 'načteno ' + kdy(p.last_success);
  if (!snap) return card(meta, '<p class="muted small">Shopify zatím žádné výplaty neposlalo.</p>');
  const list = [...(snap.payouts || [])].sort((a, b) => T(b.issuedAt) - T(a.issuedAt)), czk = st => list.filter(x => st.includes(x.status) && x.net?.currencyCode === 'CZK'), total = l => l.reduce((a, x) => a + n(x.net.amount), 0);
  const bal = (snap.balance || []).filter(b => b.currencyCode === 'CZK'), paid = czk(['PAID']), way = czk(['IN_TRANSIT', 'SCHEDULED']);
  const ST = { PAID: ['', 'Vyplaceno'], IN_TRANSIT: ['lilac', 'Na cestě'], SCHEDULED: ['neutral', 'Naplánováno'], FAILED: ['bad', 'Selhalo'], CANCELED: ['neutral', 'Zrušeno'] };
  return card(meta, `<div class="mini-stats"><div><span class="mini-v">${bal.length ? kc(bal.reduce((a, b) => a + n(b.amount), 0)) : 'nevíme'}</span><span class="muted small">zůstatek ve Shopify Payments</span></div><div><span class="mini-v">${kc(total(paid))}</span><span class="muted small">vyplaceno na účet (${count(paid.length, 'výplata', 'výplaty', 'výplat')})</span></div><div><span class="mini-v">${kc(total(way))}</span><span class="muted small">na cestě na účet</span></div></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Datum</th><th>Stav</th><th class="r">Částka</th></tr></thead><tbody>${list.slice(0, 10).map(x => `<tr><td>${dateShort(T(x.issuedAt))}</td><td><span class="badge ${(ST[x.status] || ['neutral'])[0]}">${esc((ST[x.status] || [0, x.status])[1])}</span></td><td class="r">${x.net?.currencyCode === 'CZK' ? kc(n(x.net.amount)) : esc(`${x.net?.amount ?? '?'} ${x.net?.currencyCode ?? ''}`)}</td></tr>`).join('')}</tbody></table></div>${list.length > 10 ? `<p class="muted small fin-note">Posledních 10 z ${num(list.length)}, součty jsou za všechny.</p>` : ''}`);
}

export function rowsOf(s, d) {
  const all = (s.days || []).map(x => {
    const revenue = n(x.revenue), ads = n(x.ads), ai = n(x.generation), prod = n(x.printing), fees = n(x.fees), subs = n(x.subscriptions), misc = n(x.other), other = subs + misc + fees, vat = n(x.vat), company = n(x.company);
    return { key: x.day, t: Date.parse(x.day + 'T12:00:00'), orders: n(x.orders), revenue, sales: x.sales != null ? n(x.sales) : revenue + n(x.refunds), refunds: n(x.refunds), pending: n(x.refunds_pending), ads, ai, prod, other, vat, fees, subs, misc, noPrice: n(x.missing_print),
      adsMissing: x.ads == null && x.day < todayKey(), // dny před začátkem reklamy posílá server jako 0, prázdné = útratu neznáme
      adsPending: x.ads == null && x.day >= todayKey(), adsSrc: x.ads_source,
      company, vatSk: n(x.vat_sk), salesSk: n(x.sales_sk), margin: revenue - ads - ai - prod - other - vat - company };
  });
  return d ? all.slice(-d) : all;
}
const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);

// Kde číslo není celé: dnešek běží, chybí reklama, kus bez ceny tisku. Hvězdička v tabulce, důvod v rozpisu dne.
export const dayGaps = (x, today) => [(x.key === today || x.last === today) && 'Dnešek ještě běží, čísla porostou.', x.adsMissing && 'Chybí útrata za reklamu, skutečný zisk je nižší.', x.missN && `Chybí útrata za reklamu za ${count(x.missN, 'den', 'dny', 'dní')}, skutečný zisk je nižší.`, x.adsPending && 'Útrata za reklamu za dnešek zatím nepřišla.', x.noPrice && `${count(x.noPrice, 'kus nemá', 'kusy nemají', 'kusů nemá')} v ceníku cenu tisku, skutečný zisk je nižší.`, x.pending && `Shopify teprve vrací ${kc(x.pending)}, zatím to není odečtené.`].filter(Boolean);
const adsText = x => (x.adsMissing ? 'chybí' : x.adsPending ? 'zatím není' : null);

// Dlouhé období: 77 sloupců po dnech je na telefonu tenčích než vlas, proto graf ukáže týdny. Součty jsou stejné, dny zůstávají v tabulce.
function weeks(rows) {
  const by = new Map();
  for (const r of rows) { const mon = addDays(r.key, -((new Date(r.key + 'T12:00:00').getDay() + 6) % 7)); if (!by.has(mon)) by.set(mon, []); by.get(mon).push(r); }
  return [...by.values()].map(l => ({ ...Object.fromEntries(['orders', 'revenue', 'sales', 'refunds', 'pending', 'ads', 'ai', 'prod', 'other', 'fees', 'subs', 'misc', 'vat', 'vatSk', 'salesSk', 'company', 'noPrice', 'margin'].map(k => [k, sum(l, k)])), key: 't' + l[0].key, t: l[0].t, last: l[l.length - 1].key, n: l.length, missN: l.filter(x => x.adsMissing).length, adsPending: false, adsMissing: false, noAds: l.some(x => x.adsPending) }));
}
const nameOf = r => (r.n > 1 ? `${dateShort(r.t)} – ${dateShort(Date.parse(r.last + 'T12:00:00'))}` : `${weekday(r.t)} ${dateShort(r.t)}`);

// Rozpis dne jako účtenka: jde přepočítat shora dolů a vyjde řádek Zisk.
function receipt(x, s, today) {
  const line = (l, v, note = '', cls = '') => `<div class="fin-rc ${cls}"><dt>${l}${note ? ` <span class="muted small">${note}</span>` : ''}</dt><dd>${v}</dd></div>`, out = v => (v ? kc2(-v) : '0' + NB + 'Kč');
  return `<dl class="fin-receipt" data-el="rozpis-dne">
    ${line('Tržby', kc2(x.sales), x.orders ? `${count(x.orders, 'objednávka', 'objednávky', 'objednávek')}, průměr ${kc(x.sales / x.orders)}` : 'žádná objednávka')}
    ${line('Vratky', out(x.refunds), 'podle dne vrácení')}
    ${line('Reklama', adsText(x) || out(x.ads), x.adsSrc === 'manual_checkpoint' ? 'z ručního zápisu' : x.adsSrc === 'meta' ? 'Meta' + (sDph(s) ? ', ' + sDph(s) : '') : '', adsText(x) ? 'warn-t' : '')}
    ${line('AI generování', out(x.ai), 'odhad' + (sDph(s) ? ' ' + sDph(s) : ''))}
    ${line('Tisk a doprava', out(x.prod), 'podle ceníku')}
    ${line('Poplatky Shopify', s.fees_error ? 'nevíme' : out(x.fees), s.fees_error ? '' : sDph(s), s.fees_error ? 'warn-t' : '')}
    ${x.subs ? line('Předplatná', out(x.subs)) : ''}${x.misc ? line('Ostatní', out(x.misc)) : ''}
    ${x.vatSk ? line('DPH ze Slovenska', out(x.vatSk), `v ceně, tržby ${kc(x.salesSk)}`) : ''}
    ${s.vat_profit_rate ? line('DPH ze zisku', x.adsMissing || x.adsPending ? 'dopočítá se s reklamou' : x.vat - x.vatSk < 0 ? '+' + kc2(x.vatSk - x.vat) : out(x.vat - x.vatSk), `${pct(s.vat_profit_rate * 100)} ze zisku${x.vat - x.vatSk < 0 ? ', ztráta ji snižuje' : ''}`) : ''}
    ${x.company ? line('Firemní výdaje', out(x.company), 'seznam je níž na stránce') : ''}
    ${line('Zisk', kc2(x.margin), '', 'is-sum' + (x.margin < 0 ? ' neg' : ''))}
  </dl>${dayGaps(x, today).map(g => `<p class="small warn-t fin-gap">${g}</p>`).join('')}`;
}

// Graf po dnech: tržby a vedle nich náklady na sebe. Názvy a čísla stejné jako v kartách a v tabulce; klik ukáže rozpis dne.
const byWeek = days => days.length > 45;
function dayChart(days, s, today) {
  const rows = byWeek(days) ? weeks(days) : days, isNow = r => r.key === today || r.last === today;
  const parts = r => ({ prod: r.prod, rest: Math.max(0, r.other + r.vat + r.company), ai: r.ai, ads: r.ads, back: r.refunds }), cost = r => Object.values(parts(r)).reduce((a, v) => a + v, 0);
  const peak = Math.max(...rows.map(r => Math.max(r.sales, cost(r)))) || 1;
  const tick = [250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000].find(x => x * 4 >= peak) || Math.ceil(peak / 4 / 1e4) * 1e4, max = tick * 4;
  const step = byWeek(days) ? Math.ceil(rows.length / 6) : rows.length > 31 ? 7 : rows.length > 14 ? 5 : rows.length > 7 ? 2 : 1, sel = rows.find(r => r.key === ui.f.finChartDay), focusable = sel || rows[rows.length - 1];
  const has = k => rows.some(r => parts(r)[k] > 0), LEG = [['ads', 'Reklama'], ['ai', 'AI'], ['prod', 'Tisk a doprava'], ['rest', rows.some(r => r.company) ? 'Poplatky, DPH a firemní výdaje' : rows.some(r => r.vat) ? 'Poplatky, DPH a ostatní' : 'Poplatky a ostatní'], ['back', 'Vratky']];
  const tip = r => [`${nameOf(r)}${isNow(r) ? ' (zatím)' : ''}`, `Tržby ${kc(r.sales)} · ${r.orders} obj.`, r.refunds ? `Vratky ${minus(r.refunds)}` : '', `Reklama ${adsText(r) || kc(r.ads)}`, `AI ${kc(r.ai)}`, `Tisk a doprava ${kc(r.prod)}`, `Poplatky a ostatní ${kc(r.other)}`, r.vat ? `DPH ${signed(r.vat)}` : '', r.company ? `Firemní výdaje ${kc(r.company)}` : '', `Zisk ${signed(r.margin)}${r.adsMissing || r.adsPending ? ' (bez reklamy)' : r.missN || r.noAds ? ' (reklama není celá)' : ''}`].filter(Boolean).join('\n');
  return `<div class="chart fin-chart" role="group" aria-label="Tržby a náklady ${byWeek(days) ? 'po týdnech' : 'po dnech'}, šipkami vlevo a vpravo" data-el="graf-financi">
    <div class="chart-grid" aria-hidden="true">${[1, .75, .5, .25].map(f => `<span data-css="bottom:${f * 100}%"><em>${max >= 4000 ? String(max * f / 1000).replace('.', ',') + NB + 'tis.' : num(max * f)}</em></span>`).join('')}</div>
    <div class="chart-cols" data-css="--n:${rows.length}">${rows.map((r, i) => { const p = parts(r), t = tip(r), edge = rows.length > 6 && (i < rows.length * .2 ? 'is-l' : i > rows.length * .8 ? 'is-r' : '');
      return `<button type="button" class="col ${isNow(r) ? 'is-today' : ''} ${edge || ''}" data-act="fin-col" data-arg="${r.key}" data-k="fin-col-${r.key}" tabindex="${r === focusable ? 0 : -1}" aria-pressed="${r === sel}" data-tip="${esc(t)}" aria-label="${esc(t.replace(/\n/g, ', '))}">
        <span class="bar rev" data-css="height:${(r.sales / max) * 100}%"></span>
        <span class="bar cost" data-css="height:${(cost(r) / max) * 100}%">${['prod', 'rest', 'ai', 'ads', 'back'].filter(k => p[k] > 0).map(k => `<i class="${k}" data-css="flex:${p[k]}"></i>`).join('')}</span>
        <span class="x">${(rows.length - 1 - i) % step === 0 ? (isNow(r) ? (r.n ? 'teď' : 'dnes') : r.n || rows.length > 31 ? dateShort(r.t) : dateShort(r.t).replace(NB, '<i class="x-m">' + NB) + '</i>') : ''}</span></button>`; }).join('')}</div>
    <div class="legend"><span><i class="sw rev"></i>Tržby</span>${LEG.filter(([k]) => has(k)).map(([k, l]) => `<span><i class="sw ${k}"></i>${l}</span>`).join('')}</div>
  </div>${sel ? `<div class="fin-sel"><div class="fin-sel-h"><b>${esc(nameOf(sel))}</b><button type="button" class="btn btn-icon btn-quiet" data-act="fin-col" data-arg="${sel.key}" aria-label="Zavřít rozpis">${icon('x', 18)}</button></div>${receipt(sel, s, today)}</div>` : ''}`;
}
document.addEventListener('keydown', e => {
  const c = e.target.closest?.('.fin-chart .col'); if (!c || !/^Arrow(Left|Right)$/.test(e.key)) return;
  e.preventDefault(); (e.key === 'ArrowLeft' ? c.previousElementSibling : c.nextElementSibling)?.focus();
});

const SHOWN = 31; // delší období: starší dny jsou složené do jednoho řádku, součet zůstává vidět
function dayTable(rows, t, s, today) {
  const hasVat = rows.some(x => x.vat), hasCo = rows.some(x => x.company), cols = 9 + hasVat + hasCo, all = ui.f.finAll || rows.length <= SHOWN + 7, desc = [...rows].reverse(), head = all ? desc : desc.slice(0, SHOWN), rest = all ? [] : desc.slice(SHOWN);
  const c = (v, cls = '') => `<td class="r ${cls}">${String(v).replace(NB + 'Kč', `<span class="fin-u">${NB}Kč</span>`)}</td>`, cells = x => c(kc(x.ai), 'hide-sm') + c(kc(x.prod) + (x.noPrice ? '*' : ''), 'hide-sm') + c(kc(x.other), 'hide-sm') + (hasVat ? c(signed(x.vat), 'hide-sm') : '') + (hasCo ? c(kc(x.company), 'hide-sm') : '');
  const row = x => { const op = ui.f.finDay === x.key, name = x.key === today ? '<b>Dnes</b> <span class="badge lilac">zatím</span>' : `${esc(weekday(x.t).slice(0, 2))} ${dateShort(x.t)}`, star = dayGaps(x, today).length ? '*' : '';
    return `<tr class="click ${x.key === today ? 'is-today' : ''} ${op ? 'is-open' : ''}" data-act="fin-day" data-arg="${x.key}"><td><button type="button" class="fin-day-b" data-act="fin-day" data-arg="${x.key}" data-k="fin-day-${x.key}" aria-expanded="${op}" aria-label="${esc(x.key === today ? 'Dnes' : weekday(x.t) + ' ' + dateShort(x.t))}, rozpis dne">${icon('chevR', 14)}<span>${name}</span></button></td>${c(x.orders, 'fin-hs')}${c(kc(x.sales))}${c(x.refunds || !x.pending ? minus(x.refunds) : 'čeká', 'fin-hs ' + (x.refunds ? 'neg' : x.pending ? 'warn-t' : ''))}${c(x.adsMissing ? 'chybí' : x.adsPending ? 'zatím není' : kc(x.ads), adsText(x) ? 'warn-t' : '')}${cells(x)}${c(signed(x.margin) + star, x.margin < 0 ? 'neg' : '')}</tr>${op ? `<tr class="fin-det"><td colspan="${cols}">${receipt(x, s, today)}</td></tr>` : ''}`; };
  const restSum = k => sum(rest, k);
  return `<div class="table-wrap"><table class="table fin-table"><thead><tr><th>Den</th><th class="r fin-hs">Obj.</th><th class="r">Tržby</th><th class="r fin-hs">Vratky</th><th class="r">Reklama</th><th class="r hide-sm">AI</th><th class="r hide-sm">Tisk</th><th class="r hide-sm">Ostatní</th>${hasVat ? '<th class="r hide-sm">DPH</th>' : ''}${hasCo ? '<th class="r hide-sm">Firemní</th>' : ''}<th class="r">Zisk</th></tr></thead>
    <tbody>${head.map(row).join('')}${rest.length ? `<tr class="click fin-rest" data-act="fin-all"><td><button type="button" class="fin-day-b" data-act="fin-all" data-k="fin-all" aria-label="Ukázat starších ${rest.length} dní">${icon('chevD', 14)}<span>Starších ${rest.length}${NB}dní</span></button></td>${c(num(restSum('orders')), 'fin-hs')}${c(kc(restSum('sales')))}${c(minus(restSum('refunds')), 'fin-hs ' + (restSum('refunds') ? 'neg' : ''))}${c(kc(restSum('ads')) + (rest.some(x => x.adsMissing) ? '*' : ''))}${cells({ ai: restSum('ai'), prod: restSum('prod'), other: restSum('other'), vat: restSum('vat'), company: restSum('company'), noPrice: restSum('noPrice') })}${c(signed(restSum('margin')) + (rest.some(x => dayGaps(x, today).length) ? '*' : ''), restSum('margin') < 0 ? 'neg' : '')}</tr>` : ''}</tbody>
    <tfoot><tr><td>Celkem</td>${c(num(t.orders), 'fin-hs')}${c(kc(t.sales))}${c(minus(t.refunds), 'fin-hs ' + (t.refunds ? 'neg' : ''))}${c(kc(t.ads))}${cells({ ...t, noPrice: 0 })}${c(signed(t.margin), t.margin < 0 ? 'neg' : '')}</tr></tfoot></table></div>
    <p class="muted small fin-note">Ťuknutím na den se ukáže celý rozpis.${rows.some(x => dayGaps(x, today).length) ? ' * = číslo ještě není celé, důvod je v rozpisu.' : ''} Počítáme na haléře a ukazujeme celé koruny, součet řádků se proto může lišit o pár korun.</p>`;
}

function sources(s, rows) {
  const noPrice = sum(rows, 'noPrice'), miss = rows.filter(r => r.adsMissing).length, manual = rows.filter(r => r.adsSrc === 'manual_checkpoint').length;
  const line = (ok, name, note) => `<li class="list-row"><span class="dot ${ok ? '' : ok === null ? 'warn' : 'bad'}"></span><span class="grow"><b>${name}</b><span class="muted small block">${note}</span></span></li>`;
  return `<section class="card" aria-labelledby="h-src" data-el="zdroje-financi"><div class="card-head"><h2 id="h-src">Odkud čísla jsou</h2><span class="meta">obnova 1× za minutu</span></div><ul class="list">
    ${s.revenue_source === 'shopify_report'
      ? line(!s.sales_error, 'Tržby: report Shopify', `${s.sales_error ? 'Poslední stažení ze Shopify selhalo, ukazuji předchozí data. ' : ''}Tržby podle dne objednávky, po slevách a před vratkami, <b>${s.vat_rate ? 'bez DPH ' + pct(s.vat_rate * 100) : 's DPH'}</b>. Vratky v den, kdy se peníze vracely, i když je objednávka starší. Zrušené nezaplacené objednávky se nepočítají. Staženo ${kdy(s.sales_last_success)}.`)
      : line(s.vat_rate != null ? null : !s.payments_error, 'Tržby: Shopify platby', `${s.sales_error ? 'Report Shopify zatím nejde, proto počítáme z plateb. ' : ''}${s.payments_error ? 'Stažení plateb selhalo, čísla nemusí být úplná.' : `Staženo ${kdy(s.payments_last_success)}. Vratky zvlášť podle dne vrácení${s.vat_rate ? ', bez DPH' : ''}.`}`)}
    ${s.vat_rate != null ? line(s.fees_error ? false : true, 'Poplatky Shopify Payments', s.fees_error ? 'Poplatky se nepodařilo načíst, zisk je proto nadsazený.' : 'Odečtené podle dne transakce (ve sloupci Ostatní)' + (s.service_vat_rate ? `, připočítaná DPH ${pct(s.service_vat_rate * 100)}.` : '.')) : ''}
    ${line(miss ? false : manual ? null : true, 'Reklama: Meta', `${s.meta_synced_at ? 'Data z API naposledy ' + ago(T(s.meta_synced_at)) + '.' : 'API zatím nic nedodalo.'}${manual ? ` ${count(manual, 'den', 'dny', 'dní')} z${NB}ručního zápisu.` : ''}${miss ? ` <b class="bad-t">${count(miss, 'den', 'dny', 'dní')} bez útraty</b>, zisk je proto nadsazený.` : ''} ${s.service_vat_rate ? `Připočítaná DPH ${pct(s.service_vat_rate * 100)}, Meta ji v útratě neukazuje. ` : ''}TikTok zatím není napojený.`)}
    ${line(noPrice ? false : true, 'Tisk a doprava: ceník KvikTisku a MGE', `${noPrice ? `<b class="bad-t">${count(noPrice, 'kus nemá', 'kusy nemají', 'kusů nemá')} v ceníku cenu</b>, zisk je proto nadsazený. ` : ''}Odhad podle ceníku × kusy + doprava. Objednávky do 17. 12. (KvikTisk) cenami KvikTisku, novější cenami MGE. Faktury se zatím nepárují. Obojí je s${NB}DPH.`)}
    ${s.kviktisk?.remaining != null ? line(!s.kviktisk.unpriced, 'Zbývá doplatit KvikTisku', `${num(s.kviktisk.orders)} objednávek a ${num(s.kviktisk.pieces)} obrazů z${NB}KvikTisku podle cen z${NB}jejich faktury i s${NB}dopravou: ${kc(s.kviktisk.total)}. Odečteno: ${(s.kviktisk.payments || []).map(p => `${esc(p.what)} ${kc(n(p.amount))}`).join(', ')}. Zbývá <b>${kc(s.kviktisk.remaining)}</b>. Objednávky z${NB}MGE tu nejsou.`) : ''}
    ${s.mge?.total != null ? line(!s.mge.unpriced, 'Ceník MGE', `S${NB}DPH: ${[['20x30', 'Mini 20×30'], ['60x40', 'Klasik 40×60'], ['60x80', 'Prémiový 60×80']].map(([k, l]) => `${l} ${kc(n(s.mge.print?.[k]))}`).join(', ')}, doprava ${kc(n(s.mge.delivery))} na objednávku. Odesláno do tisku: ${num(s.mge.orders)} objednávek, ${num(s.mge.pieces)} obrazů, celkem <b>${kc(s.mge.total)}</b>. Kolik je z${NB}toho zaplaceno, tu zatím není.`) : ''}
    ${line(null, 'AI: OpenAI', `Odhad ${String(n(s.settings?.cost_per_generation_usd)).replace('.', ',')}${NB}$ za generaci × kurz ${String(n(s.settings?.usd_czk)).replace('.', ',')}, ne skutečná faktura.${s.service_vat_rate ? ` Připočítaná DPH ${pct(s.service_vat_rate * 100)}.` : ''}`)}
    ${s.sk_vat_rate ? line(true, 'DPH ze slovenských tržeb', `Zákazník ji zaplatil v ceně, proto ji ze zisku odečítáme: ${pct(s.sk_vat_rate * 100)}, z ceny 1${NB}000${NB}Kč je to ${kc(1000 * s.sk_vat_rate / (1 + s.sk_vat_rate))}. Podle země doručení, po vratkách.`) : ''}
    ${line(null, 'Firemní výdaje', 'Odečítají se ze zisku v den platby. Server sám nic nepřidává: předplatná (Shopify, Supabase, Claude…), daně a právo tu jsou jen, když je někdo zapíše.')}
  </ul></section>`;
}

// Datum psané na klávesnici hlásí změnu po každé číslici: počkáme, až člověk dopíše, jinak by překreslení pole pod rukama vyměnilo.
let pickT = null; const picked = {};
function pickDate(el, side) {
  clearTimeout(pickT); if (!el.value) return;
  const psani = el.value < '2000-01-01', pole = () => { const rg = rangeOf(summary().data); for (const [k, v] of [['fin-from', rg.from], ['fin-to', rg.to]]) { const i = document.querySelector(`[data-k="${k}"]`); if (i && i.value !== v) i.value = v; } };
  if (!psani) picked[side] = el.value;
  pickT = setTimeout(() => {
    if (psani) return pole(); // rok zůstal nedopsaný: v poli se zase ukáže platné datum
    const rg = rangeOf(summary().data); ui.f.finRange = { preset: 'custom', from: rg.from, to: rg.to, ...picked }; delete picked.from; delete picked.to; set({}); setTimeout(pole, 0);
  }, psani ? 3000 : 700);
}

export default {
  title: () => 'Peníze',
  // Na telefonu se předvolby posouvají do strany: vybraná musí být vidět i po překreslení.
  after: () => { const b = document.querySelector('.fin-period .seg [aria-pressed="true"]'), s = b?.parentElement; if (s && s.scrollWidth > s.clientWidth) s.scrollLeft += b.getBoundingClientRect().right + 12 - s.getBoundingClientRect().right; },
  render() {
    const r = summary(), st = rangeState(), rg = rangeOf(r.data);
    const head = (lede, chybi = []) => `<header class="page-head"><div class="titles"><h1>Peníze</h1><p class="lede">${lede}</p>${chybi.length ? `<details class="fin-chybi small" ${det('fin-chybi')}><summary data-k="fin-chybi">Co chybí (${chybi.length})</summary><ul>${chybi.map(x => `<li>${x}</li>`).join('')}</ul></details>` : ''}</div>
      <div class="actions fin-period" data-el="filtr-obdobi-finance"><div class="seg" role="group" aria-label="Období">${QUICK.map(k => `<button type="button" aria-pressed="${st.preset === k}" data-act="fin-preset" data-arg="${k}">${PRESETS[k][0]}</button>`).join('')}</div>
        <select class="input fin-more" data-change="fin-more" aria-label="Další období"><option value="">${MORE.includes(st.preset) ? '' : 'Další…'}</option>${MORE.map(k => `<option value="${k}" ${st.preset === k ? 'selected' : ''}>${PRESETS[k][0]}</option>`).join('')}</select>
        <span class="fin-dates"><input class="input" type="date" data-change="fin-from" data-k="fin-from" aria-label="Od" min="${esc(r.data?.from || '2026-10-12')}" value="${esc(rg.from)}" max="${esc(todayKey())}"><span class="muted">–</span><input class="input" type="date" data-change="fin-to" data-k="fin-to" aria-label="Do" min="${esc(r.data?.from || '2026-10-12')}" value="${esc(rg.to)}" max="${esc(todayKey())}"></span>
        <button type="button" class="btn btn-primary fin-csv" data-act="csv" data-el="stahnout-csv" aria-label="Stáhnout CSV" ${r.status === 'ok' ? '' : 'disabled'}>${icon('download', 18)}<span class="m-hide">Stáhnout CSV</span></button></div></header>`;
    if (r.status === 'loading') return `<div class="page finance">${head('Načítám živá čísla…')}<div class="fin-kpis" aria-hidden="true">${'<div class="card kpi fin-kpi"><div class="skeleton fin-sk"></div></div>'.repeat(6)}</div><section class="card"><div class="skeleton sk-block"></div></section></div>`;
    if (r.status === 'error') return `<div class="page finance">${head('Čísla se nepodařilo načíst.')}<section class="card fin-err" role="alert"><p>${esc(r.error?.message && !/^[A-Z_0-9]+$|fetch/i.test(r.error.message) ? r.error.message : 'Server neodpověděl. Zkontrolujte připojení a zkuste to znovu.')}</p><button type="button" class="btn btn-primary" data-act="fin-retry">${icon('refresh', 18)}Zkusit znovu</button></section></div>`;
    const s = r.data, all = rowsOf(s, 0), rows = inRange(all, rg.from, rg.to), today = todayKey();
    if (!rows.length) return `<div class="page finance">${head(`Za ${rg.label} zatím nejsou žádná čísla.`)}${staleNote(r)}<section class="card"><p class="muted">Data máme od ${dateShort(Date.parse((all[0]?.key || rg.from) + 'T12:00:00'))} do ${dateShort(Date.parse((all[all.length - 1]?.key || rg.to) + 'T12:00:00'))} Vyberte jiné období, nebo chvíli počkejte.</p></section></div>`;
    // Srovnání jen z hotových dnů: rozběhnutý dnešek proti celému dni by vždycky vypadal jako propad.
    const done = rows.filter(x => x.key < today), before = done.length && rg.prev ? [addDays(done[0].key, -done.length), addDays(done[0].key, -1)] : null;
    const prevRows = before && before[0] >= (s.from || '') ? inRange(all, before[0], before[1]) : null, adsGap = !!prevRows && [...done, ...prevRows].some(x => x.adsMissing);
    const delta = (k, good = 1) => { if (!prevRows?.length || (adsGap && /ads|margin/.test(k))) return ''; const cur = sum(done, k), prev = sum(prevRows, k); if (!prev) return ''; const ch = ((cur - prev) / Math.abs(prev)) * 100, up = ch >= 0, flat = Math.abs(ch) < 0.5;
      return ` <span class="fin-delta ${flat ? 'muted' : (up ? 1 : -1) * good > 0 ? 'ok-t' : 'bad-t'}" title="${count(done.length, 'hotový den', 'hotové dny', 'hotových dní')}: ${signed(cur)}, stejně dlouho předtím: ${signed(prev)}">${flat ? '=' : up ? '↑' : '↓'}${NB}${pct(Math.abs(ch))}</span>`; };
    const t = { orders: sum(rows, 'orders'), sales: sum(rows, 'sales'), refunds: sum(rows, 'refunds'), pending: sum(rows, 'pending'), ads: sum(rows, 'ads'), ai: sum(rows, 'ai'), prod: sum(rows, 'prod'), other: sum(rows, 'other'), vat: sum(rows, 'vat'), vatSk: sum(rows, 'vatSk'), salesSk: sum(rows, 'salesSk'), company: sum(rows, 'company'), margin: sum(rows, 'margin'), noPrice: sum(rows, 'noPrice') };
    const miss = rows.filter(x => x.adsMissing).length, mPct = t.sales ? (t.margin / t.sales) * 100 : 0;
    const per = v => (t.orders ? `${kc(v / t.orders)} na objednávku` : 'žádná objednávka'), pending = rows.some(x => x.adsPending);
    const label = rg.label;
    const tile = (el, lab, value, sub, cls = '', dl = '') => `<div class="card kpi fin-kpi ${cls}" data-el="${el}"><span class="kpi-label">${lab}${dl}</span><span class="kpi-value">${flap(el, value)}</span><span class="kpi-sub">${sub}</span></div>`;
    const lede = `Zisk po nákladech za ${label} je <b>${signed(t.margin)}</b>${t.sales ? ` (${pct(mPct)} z tržeb)` : ''}.`;
    const chybi = [rg.to === today && rg.from !== today && 'Dnešek ještě běží, čísla porostou.', pending && 'Dnešní reklama zatím nepřišla.', miss && `Chybí útrata za reklamu za ${count(miss, 'den', 'dny', 'dní')}, skutečný zisk je nižší.`,
      t.noPrice && `${count(t.noPrice, 'kus nemá', 'kusy nemají', 'kusů nemá')} v ceníku cenu tisku, skutečný zisk je nižší.`, s.fees_error && 'Chybí poplatky Shopify, skutečný zisk je nižší.'].filter(Boolean);
    return `<div class="page finance">${head(lede, chybi)}${staleNote(r)}
      <div class="fin-kpis">
        ${tile('fin-trzby', 'Tržby', kc(t.sales), `${vatNote(s)}${t.orders ? `${count(t.orders, 'objednávka', 'objednávky', 'objednávek')} · průměr ${kc(t.sales / t.orders)}` : 'žádná objednávka'}`, '', delta('sales'))}
        ${tile('fin-vratky', 'Vratky', minus(t.refunds), t.pending ? `<span class="warn-t">dalších ${kc(t.pending)} Shopify teprve vrací</span>` : `podle dne vrácení${t.sales ? ` · ${pct((t.refunds / t.sales) * 100)} z tržeb` : ''}`, '', delta('refunds', -1))}
        ${tile('fin-reklama', 'Reklama', pending && rows.length === 1 ? 'zatím není' : miss === rows.length ? 'chybí' : kc(t.ads), miss ? `<span class="warn-t">${count(miss, 'den', 'dny', 'dní')} chybí</span>` : pending ? `za dnešek zatím nepřišla` : per(t.ads) + (sDph(s) ? ', ' + sDph(s) : ''), '', delta('ads', -1))}
        ${tile('fin-ai', 'AI generování', kc(t.ai), `${per(t.ai)} · odhad${sDph(s) ? ' ' + sDph(s) : ''}`, '', delta('ai', -1))}
        ${tile('fin-vyroba', 'Tisk a doprava', kc(t.prod), t.noPrice ? `<span class="warn-t">${count(t.noPrice, 'kus', 'kusy', 'kusů')} bez ceny v ceníku</span><br>${zbyvaKt(s)}` : zbyvaKt(s), '', delta('prod', -1))}
        ${tile('fin-dph', 'DPH ze Slovenska', kc(t.vatSk), t.salesSk ? `${s.sk_vat_rate ? pct(s.sk_vat_rate * 100) + ' v ceně, ' : ''}slovenské tržby ${kc(t.salesSk)}` : 'žádné slovenské tržby', '', delta('vatSk', -1))}
        ${tile('fin-vydaje', 'Firemní výdaje', kc(t.company), t.company ? 'daně, právo, předplatná…' : 'v tomhle období žádné', '', delta('company', -1))}
        ${tile('fin-marze', 'Zisk po nákladech', signed(t.margin), `${t.sales ? `${pct(mPct)} z tržeb${s.vat_rate ? ' bez DPH' : ''}` : 'bez tržeb'}${t.other ? ` · poplatky a ostatní ${kc(t.other)}` : ''}`, 'is-accent', delta('margin'))}
      </div>
      ${prevRows?.length ? `<p class="muted small fin-cmp">Šipky srovnávají ${rg.to === today ? 'jen hotové dny (bez dneška)' : 'vybrané dny'} se stejně dlouhou dobou předtím.</p>` : ''}
      <section class="card" aria-labelledby="h-chart"><div class="card-head"><h2 id="h-chart">${byWeek(rows) ? 'Po týdnech' : 'Po dnech'}</h2><span class="meta">ťuknutím na ${byWeek(rows) ? 'týden' : 'den'} se ukáže rozpis</span></div>${dayChart(rows, s, today)}</section>
      <section class="card" aria-labelledby="h-tab" data-el="tabulka-financi"><div class="card-head"><h2 id="h-tab">Přehled</h2><span class="meta">Shopify ${kdy(s.sales_last_success || s.payments_last_success)}${rg.to === today ? ' · dnešek ještě běží' : ''}</span></div>${dayTable(rows, t, s, today)}</section>
      ${expensesCard()}
      ${payoutsCard()}
      ${sources(s, rows)}
    </div>`;
  },
  act: {
    ...Object.fromEntries(['cap-new-co', 'cap-edit', 'cap-cancel', 'cap-void', 'cap-save'].map(k => [k, el => capitalAct[k](el)])), // až při ťuknutí: capital.js a tenhle soubor se načítají navzájem
    'fin-preset': el => { ui.f.finRange = { preset: el.dataset.arg }; set({}); },
    'fin-more': el => { if (el.value) { ui.f.finRange = { preset: el.value }; set({}); } },
    'fin-from': el => pickDate(el, 'from'),
    'fin-to': el => pickDate(el, 'to'),
    'fin-day': el => { if (String(getSelection?.() || '').trim()) return; ui.f.finDay = ui.f.finDay === el.dataset.arg ? null : el.dataset.arg; set({}); }, // označování čísla ke kopírování řádek nesklápí
    'fin-col': el => { ui.f.finChartDay = ui.f.finChartDay === el.dataset.arg ? null : el.dataset.arg; set({}); },
    'fin-all': () => { ui.f.finAll = true; set({}); },
    'fin-retry': () => { toast('Načítám znovu…', { ico: 'refresh', ms: 1800 }); reload('finance'); },
    csv: () => {
      const s = summary().data; if (!s) return toast('Čísla se ještě nenačetla, zkuste to za chvíli.', { tone: 'warn', ico: 'alert' });
      const today = todayKey(), rg = rangeOf(s), rows = inRange(rowsOf(s, 0), rg.from, rg.to), kc2csv = v => v.toFixed(2).replace(/^-0\.00$/, '0.00').replace('.', ','); // na haléře, aby součet sloupců seděl s obrazovkou
      if (!rows.length) return toast('Za tohle období zatím nejsou žádná čísla.', { tone: 'warn', ico: 'alert' });
      const ads = r => (r.adsMissing || r.adsPending ? '' : kc2csv(r.ads)); // neznámá útrata zůstane prázdná, ne nula
      const csv = ['den;objednavky;trzby;vratky;trzby_po_vratkach;reklama;reklama_chybi;ai;tisk_doprava;ostatni;dph;firemni_vydaje;zisk;poznamka', ...rows.map(r => [r.key, r.orders, kc2csv(r.sales), kc2csv(-r.refunds), kc2csv(r.revenue), ads(r), r.adsMissing || r.adsPending ? 1 : 0, kc2csv(r.ai), kc2csv(r.prod), kc2csv(r.other), kc2csv(r.vat), kc2csv(r.company), kc2csv(r.margin), dayGaps(r, today).join(' ').replace(/\u00a0/g, ' ')].join(';'))].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `finance-${rg.from}_${rg.to}.csv`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000); // telefon soubor otevírá až po chvíli
      toast(`CSV staženo (${count(rows.length, 'den', 'dny', 'dní')})`, { ico: 'download' });
    },
  },
};
