// Finance (live): sales, refunds and every cost per day from admin_finance_summary_v3 → contribution profit.
// Sales = that day's orders before refunds; refunds = money returned on that day, whatever day the order is from (Jakub 23. 12.).
// revenue = sales − refunds, used only for the profit; anything labelled "Tržby" shows sales. Print = KvikTisk price list × pieces + delivery; AI = generations × calibrated
// cost; ads = Meta API, or the manual checkpoint where Meta is missing; subscriptions + other = manual entries. Read only.
import { capitalAct, expensesCard } from './capital.js';
import { ui, set, toast } from '../ui.js';
import { esc, kc, num, pct, dateShort, weekday, ago, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { flap } from '../flap.js';
import { data } from '../data/index.js';
import { use } from '../remote.js';
import { chart } from './finance.js';

// Period like Shopify (Jakub 10. 12.): quick presets, more in the menu, or any from–to range in the calendar.
// Every number on the screen comes from the days inside the range; tiles also compare with the previous period of the same length.
const todayKey = () => new Date().toLocaleDateString('sv-SE');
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
// Naposledy zvolené období se pamatuje v zařízení (jen předvolby; vlastní Od–Do uloženou volbu nemění).
const RANGE_KEY = 'atelier.fin.range';
const read = () => { try { const v = localStorage.getItem(RANGE_KEY); return v && Object.hasOwn(PRESETS, v) ? v : 'all'; } catch { return 'all'; } };
const choose = preset => { ui.f.finRange = { preset }; try { localStorage.setItem(RANGE_KEY, preset); } catch { /* blocked */ } set({}); };
const rangeState = () => (ui.f.finRange ??= { preset: read() });
// { from, to, label, prev: [from, to] | null } for the summary s (from/to null = since the start).
function rangeOf(s) {
  const st = rangeState(), t = todayKey(), start = s?.from || '2026-10-12';
  let [from, to] = st.preset === 'custom' ? [st.from, st.to] : PRESETS[st.preset]?.[1](t) || PRESETS.d14[1](t);
  from = from || start; to = to || t; if (from > to) [from, to] = [to, from];
  const len = span(from, to), prev = st.preset === 'all' ? null : [addDays(from, -len), addDays(from, -1)];
  const label = st.preset === 'all' ? `celou dobu od ${dateShort(Date.parse(start + 'T12:00:00'))}` : from === to ? (from === t ? 'dnešek' : dateShort(Date.parse(from + 'T12:00:00'))) : `${dateShort(Date.parse(from + 'T12:00:00'))} – ${dateShort(Date.parse(to + 'T12:00:00'))}`;
  return { from, to, label, prev };
}
// Hodnoty v polích Od/Do: u vlastního rozsahu přesně to, co uživatel zadal. Prohozené pořadí (Od > Do) řeší jen rangeOf pro čísla,
// jinak by rozepsané datum přepsalo druhé pole.
const fieldsOf = rg => (rangeState().preset === 'custom' ? { from: rangeState().from, to: rangeState().to } : rg);
// Při psaní roku chodí z Chromu 0002, 0020, 0202: ty se neberou.
const setDate = (key, value) => { if (value >= '2000') { const f = fieldsOf(rangeOf(summary().data)); ui.f.finRange = { preset: 'custom', from: f.from, to: f.to, [key]: value }; set({}); } };
const inRange = (rows, a, b) => rows.filter(x => x.key >= a && x.key <= b);
// Jakub 29. 12.: kolik zbývá doplatit KvikTisku = všechno, co tiskli (do 17. 12.), podle cen z jejich faktury, minus co už dostali. Celková částka, nezávisí na zvoleném období.
const zbyvaKt = s => [s.kviktisk?.remaining != null ? `Zbývá doplatit KvikTisku <b>${kc(s.kviktisk.remaining)}</b>` : '', s.mge?.total != null ? `MGE podle jejich ceníku <b>${kc(s.mge.total)}</b>` : ''].filter(Boolean).join('<br>') || 'podle ceníku + doprava';
const T = iso => (iso ? Date.parse(iso) : 0);
const n = v => Number(v) || 0;

const summary = () => use('finance', () => data.finance());
const payoutsR = () => data.payouts ? use('finance-payouts', () => data.payouts()) : null;
// Jakub 29. 12.: reklama, AI a poplatky Shopify jsou od serveru už s DPH, slovenská DPH je zvlášť (vat_sk), firemní výdaje (company) snižují zisk v den platby.
const sDph = s => (s.service_vat_rate ? `s${NB}DPH ${pct(s.service_vat_rate * 100)}` : '');
const minus = v => (v ? kc(-v) : '—'); // refunds are always shown as money out
const vatNote = s => (s.vat_rate ? `bez DPH ${pct(s.vat_rate * 100)}<br>` : s.vat_rate === 0 ? `s${NB}DPH<br>` : '');

function payoutsCard() {
  const r = payoutsR(); if (!r || r.status !== 'ok' || !r.data) return '';
  const p = r.data, snap = p.snapshot || {}, list = [...(snap.payouts || [])].sort((a, b) => T(b.issuedAt) - T(a.issuedAt));
  const bal = (snap.balance || []).filter(b => b.currencyCode === 'CZK').reduce((a, b) => a + n(b.amount), 0);
  const paid = list.filter(x => x.status === 'PAID' && x.net?.currencyCode === 'CZK').reduce((a, x) => a + n(x.net.amount), 0);
  const ST = { PAID: ['', 'Vyplaceno'], IN_TRANSIT: ['lilac', 'Na cestě'], SCHEDULED: ['neutral', 'Naplánováno'], FAILED: ['bad', 'Selhalo'], CANCELED: ['neutral', 'Zrušeno'] };
  return `<section class="card" aria-labelledby="h-pay" data-el="vyplaty-shopify"><div class="card-head"><h2 id="h-pay">Výplaty ze Shopify</h2><span class="meta">${p.error ? '<span class="warn-t">synchronizace selhala, starší data</span>' : 'synchronizace ' + ago(T(p.last_success))}</span></div>
    <div class="mini-stats"><div><span class="mini-v">${kc(bal)}</span><span class="muted small">zůstatek ve Shopify Payments</span></div><div><span class="mini-v">${kc(paid)}</span><span class="muted small">vyplaceno na účet celkem (${list.filter(x => x.status === 'PAID').length}×)</span></div><div><span class="mini-v">${kc(list.filter(x => ['IN_TRANSIT', 'SCHEDULED'].includes(x.status)).reduce((a, x) => a + n(x.net?.amount), 0))}</span><span class="muted small">na cestě na účet</span></div></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Datum</th><th>Stav</th><th class="r">Částka</th></tr></thead><tbody>${list.slice(0, 10).map(x => `<tr><td>${dateShort(T(x.issuedAt))}</td><td><span class="badge ${(ST[x.status] || ['neutral'])[0]}">${esc((ST[x.status] || [0, x.status])[1])}</span></td><td class="r">${kc(n(x.net?.amount))}</td></tr>`).join('')}</tbody></table></div></section>`;
}

export function rowsOf(s, d) {
  const all = (s.days || []).map(x => {
    const revenue = n(x.revenue), ads = n(x.ads), ai = n(x.generation), prod = n(x.printing), other = n(x.subscriptions) + n(x.other) + n(x.fees), vat = n(x.vat), company = n(x.company);
    return { key: x.day, t: Date.parse(x.day + 'T12:00:00'), orders: n(x.orders), revenue, sales: x.sales != null ? n(x.sales) : revenue + n(x.refunds), refunds: n(x.refunds), pending: n(x.refunds_pending), ads, ai, prod, other, vat,
      adsMissing: x.ads == null && x.day < todayKey() && x.day >= (s.meta_ads_from || s.settings?.ads_start_date || '9999'), adsPending: x.ads == null && x.day >= todayKey(), adsSrc: x.ads_source,
      company, vatSk: n(x.vat_sk), salesSk: n(x.sales_sk), margin: revenue - ads - ai - prod - other - vat - company };
  });
  return d ? all.slice(-d) : all;
}
const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);

function sources(s, rows) {
  const miss = rows.filter(r => r.adsMissing).length, manual = rows.filter(r => r.adsSrc === 'manual_checkpoint').length;
  const line = (ok, name, note) => `<li class="list-row"><span class="dot ${ok ? '' : ok === null ? 'warn' : 'bad'}"></span><span class="grow"><b>${name}</b><span class="muted small block">${note}</span></span></li>`;
  return `<section class="card" aria-labelledby="h-src" data-el="zdroje-financi"><div class="card-head"><h2 id="h-src">Odkud čísla jsou</h2><span class="meta">obnova 1× za minutu</span></div><ul class="list">
    ${s.revenue_source === 'shopify_report'
      ? line(!s.sales_error, 'Tržby: report Shopify', `${s.sales_error ? 'Poslední synchronizace selhala (' + esc(s.sales_error) + '), ukazuji předchozí data. ' : ''}Tržby podle dne objednávky, po slevách a před vratkami, <b>${s.vat_rate ? 'bez DPH ' + pct(s.vat_rate * 100) : 's DPH'}</b>. Vratky v den, kdy se peníze vracely, i když je objednávka starší. Zrušené nezaplacené objednávky se nepočítají. Synchronizace ${ago(T(s.sales_last_success))}.`)
      : line(s.vat_rate != null ? null : !s.payments_error, 'Tržby: Shopify platby', `${s.sales_error ? 'Report Shopify zatím nejde (' + esc(s.sales_error) + '), proto platby. ' : ''}${s.payments_error ? 'Synchronizace hlásí chybu: ' + esc(s.payments_error) : `Poslední synchronizace ${ago(T(s.payments_last_success))}. Vratky zvlášť podle dne vrácení${s.vat_rate ? ', bez DPH' : ''}.`}`)}
    ${s.vat_rate != null ? line(s.fees_error ? false : true, 'Poplatky Shopify Payments', s.fees_error ? 'Poplatky se nepodařilo načíst (' + esc(s.fees_error) + '), zisk je nadsazený.' : 'Odečtené podle dne transakce (ve sloupci Ostatní)' + (s.service_vat_rate ? `, připočítaná DPH ${pct(s.service_vat_rate * 100)}.` : '.')) : ''}
    ${line(miss ? false : manual ? null : true, 'Reklama: Meta', `${s.meta_synced_at ? 'Data z API naposledy ' + ago(T(s.meta_synced_at)) + '.' : 'API zatím nic nedodalo.'}${manual ? ` ${count(manual, 'den', 'dny', 'dní')} z${NB}ručního zápisu.` : ''}${miss ? ` <b class="bad-t">${count(miss, 'den', 'dny', 'dní')} bez útraty</b>, zisk je proto nadsazený.` : ''} ${s.service_vat_rate ? `Připočítaná DPH ${pct(s.service_vat_rate * 100)}, Meta ji v útratě neukazuje. ` : ''}TikTok zatím není napojený.`)}
    ${line(true, 'Tisk a doprava: ceník KvikTisku a MGE', `Odhad podle ceníku × kusy + doprava. Objednávky do 17. 12. (KvikTisk) cenami KvikTisku, novější cenami MGE. Faktury se zatím nepárují. Obojí je s${NB}DPH.`)}
    ${s.kviktisk?.remaining != null ? line(!s.kviktisk.unpriced, 'Zbývá doplatit KvikTisku', `${num(s.kviktisk.orders)} objednávek a ${num(s.kviktisk.pieces)} obrazů z${NB}KvikTisku podle cen z${NB}jejich faktury i s${NB}dopravou: ${kc(s.kviktisk.total)}. Odečteno: ${(s.kviktisk.payments || []).map(p => `${esc(p.what)} ${kc(n(p.amount))}`).join(', ')}. Zbývá <b>${kc(s.kviktisk.remaining)}</b>. Objednávky z${NB}MGE tu nejsou.`) : ''}
    ${s.mge?.total != null ? line(!s.mge.unpriced, 'Ceník MGE', `S${NB}DPH: ${[['20x30', 'Mini 20×30'], ['60x40', 'Klasik 40×60'], ['60x80', 'Prémiový 60×80']].map(([k, l]) => `${l} ${kc(n(s.mge.print?.[k]))}`).join(', ')}, doprava ${kc(n(s.mge.delivery))} na objednávku. Odesláno do tisku: ${num(s.mge.orders)} objednávek, ${num(s.mge.pieces)} obrazů, celkem <b>${kc(s.mge.total)}</b>. Kolik je z${NB}toho zaplaceno, tu zatím není.`) : ''}
    ${line(null, 'AI: OpenAI', `Odhad ${String(n(s.settings?.cost_per_generation_usd)).replace('.', ',')}${NB}$ za generaci × kurz ${String(n(s.settings?.usd_czk)).replace('.', ',')}, ne skutečná faktura.${s.service_vat_rate ? ` Připočítaná DPH ${pct(s.service_vat_rate * 100)}.` : ''}`)}
    ${s.sk_vat_rate ? line(true, 'DPH ze slovenských tržeb', `Zákazník ji zaplatil v ceně, proto ji ze zisku odečítáme: ${pct(s.sk_vat_rate * 100)}, z ceny 1${NB}000${NB}Kč je to ${kc(1000 * s.sk_vat_rate / (1 + s.sk_vat_rate))}. Podle země doručení, po vratkách.`) : ''}
    ${line(null, 'Firemní výdaje', 'Odečítají se ze zisku v den platby. Server sám nic nepřidává: předplatná (Shopify, Supabase, Claude…), daně a právo tu jsou jen, když je někdo zapíše.')}
  </ul></section>`;
}

export default {
  title: () => 'Peníze',
  render() {
    const r = summary(), st = rangeState(), rg = rangeOf(r.data), fld = fieldsOf(rg);
    const head = lede => `<header class="page-head"><div class="titles"><h1>Peníze</h1><p class="lede">${lede}</p></div>
      <div class="actions fin-period" data-el="filtr-obdobi-finance"><div class="seg" role="group" aria-label="Období">${QUICK.map(k => `<button type="button" aria-pressed="${st.preset === k}" data-act="fin-preset" data-arg="${k}">${PRESETS[k][0]}</button>`).join('')}</div>
        <select class="input fin-more" data-change="fin-more" aria-label="Další období"><option value="">${MORE.includes(st.preset) ? '' : 'Další…'}</option>${MORE.map(k => `<option value="${k}" ${st.preset === k ? 'selected' : ''}>${PRESETS[k][0]}</option>`).join('')}</select>
        <span class="fin-dates"><input class="input" type="date" data-change="fin-from" aria-label="Od" value="${esc(fld.from)}" max="${esc(todayKey())}"><span class="muted">–</span><input class="input" type="date" data-change="fin-to" aria-label="Do" value="${esc(fld.to)}" max="${esc(todayKey())}"></span>
        <button type="button" class="btn btn-primary fin-csv" data-act="csv" data-el="stahnout-csv" aria-label="Stáhnout CSV" ${r.status === 'ok' ? '' : 'disabled'}>${icon('download', 18)}<span class="m-hide">Stáhnout CSV</span></button></div></header>`;
    if (r.status === 'loading') return `<div class="page finance">${head('Načítám živá čísla…')}</div>`;
    if (r.status === 'error') return `<div class="page finance">${head(esc(r.error?.message || 'Finance se nepodařilo načíst.'))}</div>`;
    const s = r.data, all = rowsOf(s, 0), rows = inRange(all, rg.from, rg.to), today = todayKey();
    const prevRows = rg.prev && rg.prev[0] >= (s.from || '') ? inRange(all, rg.prev[0], rg.prev[1]) : null;
    const pv = k => prevRows ? sum(prevRows, k) : null;
    const delta = (cur, prev, good = 1) => { if (prev == null || !prevRows?.length) return ''; if (!prev) return ''; const ch = ((cur - prev) / Math.abs(prev)) * 100, up = ch >= 0, flat = Math.abs(ch) < 0.5;
      return ` <span class="fin-delta ${flat ? 'muted' : (up ? 1 : -1) * good > 0 ? 'ok-t' : 'bad-t'}" title="Předchozí období: ${kc(prev)}">${flat ? '=' : up ? '↑' : '↓'}${NB}${pct(Math.abs(ch))}</span>`; };
    const t = { orders: sum(rows, 'orders'), sales: sum(rows, 'sales'), refunds: sum(rows, 'refunds'), pending: sum(rows, 'pending'), ads: sum(rows, 'ads'), ai: sum(rows, 'ai'), prod: sum(rows, 'prod'), other: sum(rows, 'other'), vat: sum(rows, 'vat'), vatSk: sum(rows, 'vatSk'), salesSk: sum(rows, 'salesSk'), company: sum(rows, 'company'), margin: sum(rows, 'margin') };
    const miss = rows.filter(x => x.adsMissing).length, mPct = t.sales ? (t.margin / t.sales) * 100 : 0;
    const cac = t.orders ? t.ads / t.orders : 0, aov = t.orders ? t.sales / t.orders : 0;
    const label = rg.label;
    const tile = (el, lab, value, sub, cls = '', dl = '') => `<div class="card kpi fin-kpi ${cls}" data-el="${el}"><span class="kpi-label">${lab}${dl}</span><span class="kpi-value">${flap(el, value)}</span><span class="kpi-sub">${sub}</span></div>`;
    const lede = `Za ${label} zůstalo po vratkách, reklamě, AI, výrobě${t.vat ? ', DPH' : ''}${t.company ? ', firemních' : ''} a ostatních výdajích <b>${kc(t.margin)}</b> (${pct(mPct)} z tržeb).${miss ? ` <span class="warn-t">Chybí útrata za reklamu za ${count(miss, 'den', 'dny', 'dní')}, skutečný zisk je nižší.</span>` : ''}`;
    return `<div class="page finance">${head(lede)}
      <div class="fin-kpis">
        ${tile('fin-trzby', 'Tržby', kc(t.sales), `${vatNote(s)}${num(t.orders)} objednávek · průměr ${kc(aov)}`, '', delta(t.sales, pv('sales')))}
        ${tile('fin-vratky', 'Vratky', minus(t.refunds), t.pending ? `<span class="warn-t">dalších ${kc(t.pending)} Shopify teprve vrací</span>` : `podle dne vrácení${t.sales ? ` · ${pct((t.refunds / t.sales) * 100)} z tržeb` : ''}`, '', delta(t.refunds, pv('refunds'), -1))}
        ${tile('fin-reklama', 'Reklama', kc(t.ads), miss ? `<span class="warn-t">${count(miss, 'den', 'dny', 'dní')} chybí</span>` : `${kc(cac)} na objednávku${sDph(s) ? ', ' + sDph(s) : ''}`, '', delta(t.ads, pv('ads'), -1))}
        ${tile('fin-ai', 'AI generování', kc(t.ai), `AIPA ${kc(t.orders ? t.ai / t.orders : 0)} na objednávku · odhad${sDph(s) ? ' ' + sDph(s) : ''}`, '', delta(t.ai, pv('ai'), -1))}
        ${tile('fin-vyroba', 'Tisk a doprava', kc(t.prod), zbyvaKt(s), '', delta(t.prod, pv('prod'), -1))}
        ${tile('fin-dph', 'DPH ze Slovenska', kc(t.vatSk), t.salesSk ? `${s.sk_vat_rate ? pct(s.sk_vat_rate * 100) + ' v ceně, ' : ''}slovenské tržby ${kc(t.salesSk)}` : 'žádné slovenské tržby', '', delta(t.vatSk, pv('vatSk'), -1))}
        ${tile('fin-vydaje', 'Firemní výdaje', kc(t.company), t.company ? 'daně, právo, předplatná…' : 'v tomhle období žádné', '', delta(t.company, pv('company'), -1))}
        ${tile('fin-marze', 'Zisk po nákladech', kc(t.margin), `${pct(mPct)} z tržeb${s.vat_rate ? ' bez DPH' : ''}${t.other ? ` · poplatky a ostatní ${kc(t.other)}` : ''}`, 'is-accent', delta(t.margin, pv('margin')))}
      </div>
      <section class="card" aria-labelledby="h-chart"><div class="card-head"><h2 id="h-chart">Po dnech</h2><span class="meta">najetím zobrazíte detail dne</span></div>${chart(rows.map(x => ({ ...x, prod: x.prod + x.other + x.vat + x.company })), today)}</section>
      <section class="card" aria-labelledby="h-tab" data-el="tabulka-financi"><div class="card-head"><h2 id="h-tab">Přehled</h2><span class="meta">živě ze Shopify a databáze · dnešní řádek je průběžný</span></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Den</th><th class="r">Obj.</th><th class="r">Tržby</th><th class="r">Vratky</th><th class="r">Reklama</th><th class="r hide-sm">AI</th><th class="r hide-sm">Tisk</th><th class="r hide-sm">Ostatní</th>${t.vat ? '<th class="r hide-sm">DPH</th>' : ''}${t.company ? '<th class="r hide-sm">Firemní</th>' : ''}<th class="r">Zisk</th></tr></thead>
        <tbody>${[...rows].reverse().map(x => `<tr ${x.key === today ? 'class="is-today"' : ''}><td>${x.key === today ? '<b>Dnes</b> <span class="badge lilac">zatím</span>' : `${esc(weekday(x.t).slice(0, 2))} ${dateShort(x.t)}`}</td><td class="r">${x.orders}</td><td class="r">${kc(x.sales)}</td><td class="r ${x.refunds ? 'neg' : x.pending ? 'warn-t' : ''}" ${x.pending ? `title="Shopify teprve vrací ${kc(x.pending)}, zatím není odečteno"` : ''}>${x.refunds || !x.pending ? minus(x.refunds) : 'čeká'}</td><td class="r ${x.adsMissing ? 'warn-t' : ''}" ${x.adsMissing ? 'title="Útrata za reklamu chybí (Meta)"' : x.adsSrc === 'manual_checkpoint' ? 'title="Z ručního zápisu"' : ''}>${x.adsMissing ? 'chybí' : x.adsPending ? '—' : kc(x.ads)}</td><td class="r hide-sm">${kc(x.ai)}</td><td class="r hide-sm">${kc(x.prod)}</td><td class="r hide-sm">${kc(x.other)}</td>${t.vat ? `<td class="r hide-sm">${kc(x.vat)}</td>` : ''}${t.company ? `<td class="r hide-sm">${kc(x.company)}</td>` : ''}<td class="r ${x.margin < 0 ? 'neg' : ''}">${kc(x.margin)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Celkem</td><td class="r">${num(t.orders)}</td><td class="r">${kc(t.sales)}</td><td class="r ${t.refunds ? 'neg' : ''}">${minus(t.refunds)}</td><td class="r">${kc(t.ads)}</td><td class="r hide-sm">${kc(t.ai)}</td><td class="r hide-sm">${kc(t.prod)}</td><td class="r hide-sm">${kc(t.other)}</td>${t.vat ? `<td class="r hide-sm">${kc(t.vat)}</td>` : ''}${t.company ? `<td class="r hide-sm">${kc(t.company)}</td>` : ''}<td class="r">${kc(t.margin)}</td></tr></tfoot></table></div></section>
      ${expensesCard()}
      ${payoutsCard()}
      ${sources(s, rows)}
    </div>`;
  },
  act: {
    ...Object.fromEntries(['cap-new-co', 'cap-edit', 'cap-cancel', 'cap-void', 'cap-save'].map(k => [k, el => capitalAct[k](el)])), // až při ťuknutí: capital.js a tenhle soubor se načítají navzájem
    'fin-preset': el => choose(el.dataset.arg),
    'fin-more': el => { if (el.value) choose(el.value); },
    'fin-from': el => setDate('from', el.value),
    'fin-to': el => setDate('to', el.value),
    csv: () => {
      const s = summary().data; if (!s) return;
      const rg = rangeOf(s), rows = inRange(rowsOf(s, 0), rg.from, rg.to);
      const csv = ['den;objednavky;trzby;vratky;trzby_po_vratkach;reklama;reklama_chybi;ai;tisk_doprava;ostatni;dph;firemni_vydaje;zisk', ...rows.map(r => [r.key, r.orders, r.sales, -r.refunds || 0, r.revenue, r.ads, r.adsMissing ? 1 : 0, r.ai, r.prod, r.other, r.vat, r.company, r.margin].map(v => String(v).replace('.', ',')).join(';'))].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `finance-${rg.from}_${rg.to}.csv`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('CSV staženo', { ico: 'download' });
    },
  },
};
