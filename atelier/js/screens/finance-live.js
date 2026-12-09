// Finance (live): revenue and every cost per day from admin_finance_summary_v2 → contribution profit.
// Revenue = Shopify transactions minus refunds (the RPC already nets refunds); print = KvikTisk price list × pieces + delivery; AI = generations × calibrated
// cost; ads = Meta API, or the manual checkpoint where Meta is missing; subscriptions + other = manual entries. Read only.
import { ui, set, toast } from '../ui.js';
import { esc, kc, num, pct, dateShort, weekday, ago, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use } from '../remote.js';
import { chart } from './finance.js';

const PERIODS = [[7, '7 dní'], [14, '14 dní'], [30, '30 dní'], [0, 'Vše']];
const days = () => (ui.f.finLiveDays ??= 14);
const todayKey = () => new Date().toLocaleDateString('sv-SE');
const T = iso => (iso ? Date.parse(iso) : 0);
const n = v => Number(v) || 0;

const summary = () => use('finance', () => data.finance());
const payoutsR = () => data.payouts ? use('finance-payouts', () => data.payouts()) : null;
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
    const revenue = n(x.revenue), ads = n(x.ads), ai = n(x.generation), prod = n(x.printing), other = n(x.subscriptions) + n(x.other) + n(x.fees);
    return { gross: x.revenue_gross != null ? n(x.revenue_gross) : null, key: x.day, t: Date.parse(x.day + 'T12:00:00'), orders: n(x.orders), revenue, refunds: n(x.refunds), ads, ai, prod, other,
      adsMissing: x.ads == null && x.day < todayKey() && x.day >= (s.meta_ads_from || s.settings?.ads_start_date || '9999'), adsPending: x.ads == null && x.day >= todayKey(), adsSrc: x.ads_source,
      margin: revenue - ads - ai - prod - other };
  });
  return d ? all.slice(-d) : all;
}
const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);

function sources(s, rows) {
  const miss = rows.filter(r => r.adsMissing).length, manual = rows.filter(r => r.adsSrc === 'manual_checkpoint').length;
  const line = (ok, name, note) => `<li class="list-row"><span class="dot ${ok ? '' : ok === null ? 'warn' : 'bad'}"></span><span class="grow"><b>${name}</b><span class="muted small block">${note}</span></span></li>`;
  return `<section class="card" aria-labelledby="h-src" data-el="zdroje-financi"><div class="card-head"><h2 id="h-src">Odkud čísla jsou</h2><span class="meta">obnova 1× za minutu</span></div><ul class="list">
    ${s.revenue_source === 'shopify_report'
      ? line(!s.sales_error, 'Tržby: report Shopify', `${s.sales_error ? 'Poslední synchronizace selhala (' + esc(s.sales_error) + '), ukazuji předchozí data. ' : ''}Čisté tržby podle dne objednávky, po slevách a vratkách, <b>${s.vat_rate ? 'bez DPH ' + pct(s.vat_rate * 100) : 's DPH'}</b>. Synchronizace ${ago(T(s.sales_last_success))}.`)
      : line(s.vat_rate != null ? null : !s.payments_error, 'Tržby: Shopify platby', `${s.sales_error ? 'Report Shopify zatím nejde (' + esc(s.sales_error) + '), proto platby. ' : ''}${s.payments_error ? 'Synchronizace hlásí chybu: ' + esc(s.payments_error) : `Poslední synchronizace ${ago(T(s.payments_last_success))}. Odečtené vratky${s.vat_rate ? ', bez DPH' : ''}.`}`)}
    ${s.vat_rate != null ? line(s.fees_error ? false : true, 'Poplatky Shopify Payments', s.fees_error ? 'Poplatky se nepodařilo načíst (' + esc(s.fees_error) + '), zisk je nadsazený.' : 'Odečtené podle dne transakce (ve sloupci Ostatní).') : ''}
    ${line(miss ? false : manual ? null : true, 'Reklama: Meta', `${s.meta_synced_at ? 'Data z API naposledy ' + ago(T(s.meta_synced_at)) + '.' : 'API zatím nic nedodalo.'}${manual ? ` ${count(manual, 'den', 'dny', 'dní')} z${NB}ručního zápisu.` : ''}${miss ? ` <b class="bad-t">${count(miss, 'den', 'dny', 'dní')} bez útraty</b>, zisk je proto nadsazený.` : ''} TikTok zatím není napojený.`)}
    ${line(true, 'Tisk a doprava: ceník KvikTisku', `Odhad podle ceníku × kusy + doprava ${kc(n(s.settings?.delivery_czk))} na objednávku. Faktury se zatím nepárují.`)}
    ${line(null, 'AI: OpenAI', `Odhad ${String(n(s.settings?.cost_per_generation_usd)).replace('.', ',')}${NB}$ za generaci × kurz ${String(n(s.settings?.usd_czk)).replace('.', ',')}, ne skutečná faktura.`)}
    ${line(null, 'Předplatná', 'Zatím chybí (Shopify, Supabase, server, Claude…). Kniha „kdo co zaplatil“ do zisku nevstupuje.')}
  </ul></section>`;
}

export default {
  title: () => 'Finance',
  render() {
    const r = summary(), d = days();
    const head = lede => `<header class="page-head"><div class="titles"><h1>Finance</h1><p class="lede">${lede}</p></div>
      <div class="actions"><div class="seg" role="group" aria-label="Období" data-el="filtr-obdobi-finance">${PERIODS.map(([k, l]) => `<button type="button" aria-pressed="${d === k}" data-act="days" data-arg="${k}">${l}</button>`).join('')}</div>
        <button type="button" class="btn btn-primary" data-act="csv" data-el="stahnout-csv" ${r.status === 'ok' ? '' : 'disabled'}>${icon('download', 18)}Stáhnout CSV</button></div></header>`;
    if (r.status === 'loading') return `<div class="page finance">${head('Načítám živá čísla…')}</div>`;
    if (r.status === 'error') return `<div class="page finance">${head(esc(r.error?.message || 'Finance se nepodařilo načíst.'))}</div>`;
    const s = r.data, rows = rowsOf(s, d), today = todayKey();
    const t = { gross: rows.reduce((a, r) => a + (r.gross ?? r.revenue), 0), orders: sum(rows, 'orders'), revenue: sum(rows, 'revenue'), refunds: sum(rows, 'refunds'), ads: sum(rows, 'ads'), ai: sum(rows, 'ai'), prod: sum(rows, 'prod'), other: sum(rows, 'other'), margin: sum(rows, 'margin') };
    const miss = rows.filter(x => x.adsMissing).length, mPct = t.revenue ? (t.margin / t.revenue) * 100 : 0;
    const cac = t.orders ? t.ads / t.orders : 0, aov = t.orders ? t.revenue / t.orders : 0;
    const label = d ? `posledních ${d} dní` : `celou dobu od ${dateShort(Date.parse(s.from + 'T12:00:00'))}`;
    const tile = (el, lab, value, sub, cls = '') => `<div class="card kpi fin-kpi ${cls}" data-el="${el}"><span class="kpi-label">${lab}</span><span class="kpi-value">${value}</span><span class="kpi-sub">${sub}</span></div>`;
    const lede = `Za ${label} zůstalo po reklamě, AI, výrobě a ostatních výdajích <b>${kc(t.margin)}</b> (${pct(mPct)} z tržeb).${miss ? ` <span class="warn-t">Chybí útrata za reklamu za ${count(miss, 'den', 'dny', 'dní')}, skutečný zisk je nižší.</span>` : ''}`;
    return `<div class="page finance">${head(lede)}
      <div class="fin-kpis">
        ${tile('fin-trzby', 'Tržby', kc(t.revenue), `${vatNote(s)}${num(t.orders)} objednávek · průměr ${kc(aov)}${t.refunds ? ` · vratky ${kc(t.refunds)}` : ''}`)}
        ${tile('fin-reklama', 'Reklama', kc(t.ads), miss ? `<span class="warn-t">${count(miss, 'den', 'dny', 'dní')} chybí</span>` : `${kc(cac)} na objednávku`)}
        ${tile('fin-ai', 'AI generování', kc(t.ai), `AIPA ${kc(t.orders ? t.ai / t.orders : 0)} na objednávku · odhad`)}
        ${tile('fin-vyroba', 'Tisk a doprava', kc(t.prod), 'ceník KvikTisku + doprava')}
        ${tile('fin-marze', 'Zisk po nákladech', kc(t.margin), `${pct(mPct)} z tržeb${s.vat_rate ? ' bez DPH' : ''}${t.other ? ` · poplatky a ostatní ${kc(t.other)}` : ''}`, 'is-accent')}
      </div>
      <section class="card" aria-labelledby="h-chart"><div class="card-head"><h2 id="h-chart">Po dnech</h2><span class="meta">najetím zobrazíte detail dne</span></div>${chart(rows.map(x => ({ ...x, prod: x.prod + x.other })), today)}</section>
      <section class="card" aria-labelledby="h-tab" data-el="tabulka-financi"><div class="card-head"><h2 id="h-tab">Přehled</h2><span class="meta">živě ze Shopify a databáze · dnešní řádek je průběžný</span></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Den</th><th class="r">Obj.</th><th class="r">Tržby</th><th class="r">Reklama</th><th class="r">AI</th><th class="r hide-sm">Tisk</th><th class="r hide-sm">Ostatní</th><th class="r">Zisk</th></tr></thead>
        <tbody>${[...rows].reverse().map(x => `<tr ${x.key === today ? 'class="is-today"' : ''}><td>${x.key === today ? '<b>Dnes</b> <span class="badge lilac">zatím</span>' : `${esc(weekday(x.t).slice(0, 2))} ${dateShort(x.t)}`}</td><td class="r">${x.orders}</td><td class="r">${kc(x.revenue)}</td><td class="r ${x.adsMissing ? 'warn-t' : ''}" ${x.adsMissing ? 'title="Útrata za reklamu chybí (Meta)"' : x.adsSrc === 'manual_checkpoint' ? 'title="Z ručního zápisu"' : ''}>${x.adsMissing ? 'chybí' : x.adsPending ? '—' : kc(x.ads)}</td><td class="r">${kc(x.ai)}</td><td class="r hide-sm">${kc(x.prod)}</td><td class="r hide-sm">${kc(x.other)}</td><td class="r ${x.margin < 0 ? 'neg' : ''}">${kc(x.margin)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Celkem</td><td class="r">${num(t.orders)}</td><td class="r">${kc(t.revenue)}</td><td class="r">${kc(t.ads)}</td><td class="r">${kc(t.ai)}</td><td class="r hide-sm">${kc(t.prod)}</td><td class="r hide-sm">${kc(t.other)}</td><td class="r">${kc(t.margin)}</td></tr></tfoot></table></div></section>
      ${payoutsCard()}
      ${sources(s, rows)}
    </div>`;
  },
  act: {
    days: el => { ui.f.finLiveDays = Number(el.dataset.arg); set({}); },
    csv: () => {
      const s = summary().data; if (!s) return;
      const rows = rowsOf(s, days());
      const csv = ['den;objednavky;trzby_po_vratkach;vratky;reklama;reklama_chybi;ai;tisk_doprava;ostatni;zisk', ...rows.map(r => [r.key, r.orders, r.revenue, r.refunds, r.ads, r.adsMissing ? 1 : 0, r.ai, r.prod, r.other, r.margin].map(v => String(v).replace('.', ',')).join(';'))].join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `finance-${todayKey()}-${days() || 'vse'}.csv`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('CSV staženo', { ico: 'download' });
    },
  },
};
