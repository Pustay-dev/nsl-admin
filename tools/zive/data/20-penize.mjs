// Peníze, kapitál, kalendář provozu, Kukátko. Čísla jsou vymyšlená tak, aby šla spočítat na papíře (viz VZOR a RUCNE).
import { RpcError } from '../server.mjs';

const TZ = { timeZone: 'Europe/Prague' };
export const dnes = () => new Date().toLocaleDateString('sv-SE', TZ);
export const den = (k, n) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ZACATEK = '2026-10-12', pred = min => new Date(Date.now() - min * 6e4).toISOString();

// Běžný den: tržby 10 000 − reklama 2 000 − AI 100 − tisk 3 000 − poplatky 200 = 4 700, daň 10 % = 470, zisk 4 230 Kč.
const VZOR = { orders: 6, sales: 10000, refunds: 0, refunds_pending: 0, ads: 2000, ads_source: 'meta', generation: 100, printing: 3000, fees: 200, subscriptions: 0, other: 0, missing_print: 0, vat_sk: 0, sales_sk: 0, company: 0 };
const ZVLASTNI = { // kolik dní zpět: co je jinak
  0: { orders: 2, sales: 3000, ads: null, ads_source: null, generation: 40, printing: 800, fees: 60 },            // dnes, reklama ještě není: 3 000 − 40 − 800 − 60 = 2 100 (daň server nepočítá)
  1: { refunds: 500.5 },                                                                                            // 4 700 − 500,50 = 4 199,50, daň 419,95, zisk 3 779,55
  3: { ads: null, ads_source: null },                                                                               // chybí útrata: 10 000 − 100 − 3 000 − 200 = 6 700 (nadsazené)
  4: { sales_sk: 2420, vat_sk: 420, company: 1000 },                                                                // slovenská DPH a firemní výdaj: 4 700 − 420 − 1 000 = 3 280, daň 328, zisk 2 952, DPH celkem 748
  5: { missing_print: 2, printing: 2400 },                                                                          // dva kusy bez ceny: 5 300, daň 530, zisk 4 770
  6: { refunds_pending: 1200 },                                                                                     // Shopify teprve vrací, zisk beze změny 4 230
  9: { ads: 12000 },                                                                                                // ztrátový den: −5 300, daň −530, zisk −4 770
  12: { ads: 1500, ads_source: 'manual_checkpoint' },                                                               // ruční zápis: 5 200, daň 520, zisk 4 680
  20: { orders: 0, sales: 0, fees: 0, printing: 0 },                                                                // den bez prodeje: −2 100, daň −210, zisk −1 890
};
// Ručně sečteno (tržby, vratky, reklama, AI, tisk, poplatky, daň, zisk, objednávky):
//  7 dní  = dnes + 1 + 3 + 4 + 5 + 6 + běžný (2): tržby 3 000 + 6×10 000; reklama 5×2 000; tisk 800 + 2 400 + 5×3 000; DPH 419,95 + 530 + 748 + 2×470; zisk 2 100 + 3 779,55 + 6 700 + 4 770 + 2 952 + 2×4 230
//  14 dní = 7 dní + 9 (ztráta) + 12 (ruční zápis) + pět běžných
//  30 dní = 14 dní + 20 (bez prodeje) + patnáct běžných
export const RUCNE = {
  d7: { orders: 38, sales: 63000, refunds: 500.5, ads: 10000, ai: 640, prod: 18200, other: 1260, vat: 2637.95, company: 1000, margin: 28761.55 },
  d14: { orders: 80, sales: 133000, refunds: 500.5, ads: 33500, ai: 1340, prod: 39200, other: 2660, vat: 4977.95, company: 1000, margin: 49821.55 },
  d30: { orders: 170, sales: 283000, refunds: 500.5, ads: 65500, ai: 2940, prod: 84200, other: 5660, vat: 11817.95, company: 1000, margin: 111381.55 },
};
export function finance() {
  const t = dnes(), days = [];
  for (let d = ZACATEK; d <= t; d = den(d, 1)) {
    const zpet = Math.round((Date.parse(t) - Date.parse(d)) / 864e5), x = { ...VZOR, ...ZVLASTNI[zpet] }, revenue = x.sales - x.refunds;
    const pre = x.ads == null ? null : revenue - x.ads - x.generation - x.printing - x.fees - x.vat_sk - x.company, dan = pre == null ? 0 : Math.round(pre * 10) / 100, vat = x.vat_sk + dan;
    days.push({ day: d, ...x, revenue, unresolved_refunds: 0, missing_payment: 0, revenue_source: 'shopify_report', vat, profit: pre == null ? null : pre - dan });
  }
  return { days, from: ZACATEK, today: t, vat_rate: 0.21, vat_profit_rate: 0.1, service_vat_rate: 0.21, sk_vat_rate: 0.21, revenue_source: 'shopify_report', sales_last_success: pred(12), sales_error: null, fees_error: null, meta_synced_at: pred(95), meta_ads_from: '2026-10-20', payments_last_success: pred(12), payments_error: null,
    missing_print_cost: 2, settings: { ads_start_date: '2026-10-12', delivery_czk: 120, cost_per_generation_usd: 0.17, usd_czk: 21.5 } };
}

const clen = (s, jm) => s.kapital.find(m => m.name === jm);
const kapital = s => (s.kapital ||= [
  { mine: true, name: 'Ukázka', entries: [{ id: 'k1', date: '2026-12-09', amount: 20000, title: 'Meta reklama', kind: 'capital' }, { id: 'k2', date: '2026-11-20', amount: 3500.5, title: 'Vzorky tisku a poštovné na zkušební zásilky pro celou rodinu', kind: 'expense' }] },
  { mine: false, name: 'Bohumil', entries: [{ id: 'k3', date: '2026-12-01', amount: 4200, title: 'Doména', kind: 'expense' }] },
  { mine: false, name: 'Ctirad', entries: [] },
  { mine: false, company: true, name: 'Firma', entries: [{ id: 'k4', date: '2026-12-15', amount: 990, title: 'Fakturoid', kind: 'expense' }] }]);
const soucet = (m, k) => m.entries.filter(x => !k || x.kind === k).reduce((a, x) => a + x.amount, 0);
const zapisKap = ({ p_id, p_date, p_amount, p_title, p_name, p_kind, p_company }, { state }) => {
  kapital(state); if (!(p_amount > 0) || p_amount >= 1e8) throw new RpcError('CAPITAL_AMOUNT_INVALID'); if (!p_date || p_date > den(dnes(), 1) || p_date < '2025-01-01') throw new RpcError('CAPITAL_DATE_INVALID');
  const m = p_company ? clen(state, 'Firma') : state.kapital.find(x => x.mine), e = { id: p_id || 'n' + (state.kapN = (state.kapN || 0) + 1), date: p_date, amount: Math.round(p_amount * 100) / 100, title: p_title, kind: p_company ? 'expense' : p_kind };
  if (p_id) { const i = m.entries.findIndex(x => x.id === p_id); if (i < 0) throw new RpcError('CAPITAL_ENTRY_NOT_FOUND'); m.entries[i] = e; } else m.entries.unshift(e);
  if (p_name) m.name = p_name; return { id: e.id };
};
const smazKap = ({ p_id }, { state }) => { for (const m of kapital(state)) if (m.mine || m.company) { const i = m.entries.findIndex(x => x.id === p_id); if (i >= 0) { m.entries.splice(i, 1); return { id: p_id }; } } throw new RpcError('CAPITAL_ENTRY_NOT_FOUND'); };

const SLUZBY = [['MGE', null], ['GLS', 'CZ'], ['GLS', 'SK'], ['PPL', 'CZ'], ['PPL', 'SK'], ['DHL', 'CZ'], ['DHL', 'SK']];
const kal = s => (s.kal ||= (() => {
  const t = dnes(), r = (id, kdo, zeme, datum_od, datum_do, dny, stav, overeno, zdroj, poznamka = null, zdroj_url = null) => ({ id, kdo, zeme, datum_od, datum_do, dny, stav, overeno, overeno_dne: overeno ? den(t, -2) : null, zdroj, poznamka, zdroj_url, created_at: pred(9000), updated_at: pred(9000), updated_by: 'ukazka' });
  return [r(1, 'MGE', null, null, null, [1, 2, 3, 4, 5], 'jede', true, 'MGE, telefon'), r(2, 'MGE', null, den(t, 1), den(t, 5), null, 'nejede', true, 'MGE, zpráva 23. 12.', 'Celozávodní dovolená, zakázky přijímají dál, tisknout začnou první pracovní den po ní. Naléhavé věci řešit telefonem s dílnou.'),
    r(3, 'GLS', 'CZ', null, null, [1, 2, 3, 4, 5], 'jede', true, 'gls-group.com', null, 'https://gls-group.com/CZ/cs/'), r(4, 'GLS', 'CZ', den(t, 4), den(t, 4), null, 'omezene', false, 'Odhad z loňska'),
    r(5, 'GLS', 'SK', null, null, [1, 2, 3, 4, 5], 'jede', false, 'Odhad'), r(6, 'PPL', 'CZ', null, null, [1, 2, 3, 4, 5, 6], 'jede', true, 'ppl.cz'), r(7, 'PPL', 'SK', null, null, null, 'nevime', false, 'Zatím nikdo neověřil')];
})());
const denStav = (s, kdo, zeme, d) => {
  const my = kal(s).filter(r => r.kdo === kdo && r.zeme === zeme), x = my.find(r => r.datum_od && d >= r.datum_od && d <= r.datum_do); if (x) return { stav: x.stav, overeno: x.overeno, poznamka: x.poznamka, radek: x.id };
  const b = my.find(r => !r.datum_od); if (!b) return { stav: 'nevime', overeno: false, poznamka: null, radek: null };
  const wd = new Date(d + 'T12:00:00Z').getUTCDay() || 7; return { stav: b.stav === 'nevime' ? 'nevime' : b.dny.includes(wd) ? 'jede' : 'nejede', overeno: b.overeno, poznamka: b.poznamka, radek: b.id };
};

const kukatko = ({ p_days, p_channel, p_device, p_visitor }) => {
  const n = Math.min(60, p_days), filt = !!(p_channel || p_device || p_visitor), k = filt ? 0.3 : 1, z = v => Math.round(v * k);
  const daily = Array.from({ length: n }, (_, i) => ({ day: den(dnes(), i - n + 1), sessions: z(100 + i * 3), generated: z(150 + (i % 7) * 20), orders: z(4 + (i % 5)), revenue: z(9000 + (i % 5) * 1500) })), s = key => daily.reduce((a, d) => a + d[key], 0);
  const st = (name, sessions, buyers, revenue) => ({ name, sessions: z(sessions), generated: z(sessions * 1.6), buyers: z(buyers), orders: z(buyers * 1.1), revenue: z(revenue) });
  return { days: n, filtered: filt, cached_at: pred(6), coverage: { tracked: z(1200), all: 3200 }, funnel: { sessions: s('sessions'), uploaded: z(1500), generated: z(1200), multi: z(300), carted: z(400), paid: z(160), items: s('orders'), revenue: s('revenue') }, daily,
    styles: [st('Královský portrét', 420, 40, 92000), st('Bohyně Olympu', 380, 12, 21000), st('Vánoční chalupa s velmi dlouhým názvem, který se nevejde', 300, 30, 60000), st('Olejomalba', 260, 20, 40000), st('Akvarel', 200, 15, 28000), st('Rytíř a dáma', 150, 9, 18000), st('Komiks', 120, 4, 7000), st('Renesance', 90, 8, 16000), st('Fotbalista', 60, 1, 1500), st('Kosmonaut', 20, 2, 5000), st('Pirát', 12, 0, 0)],
    attempts: [{ b: '1', sessions: 700, paid: 60 }, { b: '2', sessions: 250, paid: 40 }, { b: '3', sessions: 120, paid: 25 }, { b: '4–5', sessions: 80, paid: 20 }, { b: '6–10', sessions: 40, paid: 12 }, { b: '11+', sessions: 10, paid: 3 }].map(x => ({ ...x, sessions: z(x.sessions), paid: z(x.paid) })),
    sizes: [{ size: '40x60', items: z(110), revenue: z(230000) }, { size: '60x90', items: z(50), revenue: z(140000) }, { size: null, items: 1, revenue: 0 }], cart_sizes: [{ size: '40x60', items: 12 }, { size: null, items: 2 }],
    heatmap: Array.from({ length: 168 }, (_, i) => ({ dow: 1 + Math.floor(i / 24), hour: i % 24, n: (i * 7) % 31 })).filter(x => x.n), order_hours: filt ? [] : [{ dow: 7, hour: 20, n: 9 }, { dow: 1, hour: 11, n: 5 }],
    segments: { channel: [{ k: 'meta', sessions: 800, generated: 400, paid: 40 }, { k: 'direct', sessions: 250, generated: 90, paid: 12 }, { k: '?', sessions: 30, generated: 9, paid: 0 }], device: [{ k: 'mobile', sessions: 900, generated: 430, paid: 45 }, { k: 'desktop', sessions: 180, generated: 60, paid: 7 }], visitor: [{ k: 'new', sessions: 950, generated: 440, paid: 38 }, { k: 'returning', sessions: 130, generated: 59, paid: 14 }] },
    latency: { p50: 21.4, p90: 48 } };
};

export const rpc = {
  admin_finance_summary_v3: () => finance(),
  admin_finance_summary_v2: () => finance(),
  admin_finance_shopify_payouts: () => ({ last_attempt: pred(20), last_success: pred(20), error: null, snapshot: { balance: [{ amount: '18432.55', currencyCode: 'CZK' }], payouts: [
    { issuedAt: pred(1440), status: 'IN_TRANSIT', net: { amount: '21500.00', currencyCode: 'CZK' } }, { issuedAt: pred(2880), status: 'PAID', net: { amount: '35120.40', currencyCode: 'CZK' } }, { issuedAt: pred(4320), status: 'PAID', net: { amount: '28800.10', currencyCode: 'CZK' } }, { issuedAt: pred(5760), status: 'FAILED', net: { amount: '1200', currencyCode: 'CZK' } }] } }),
  admin_capital_entries: (_, { state }) => ({ me: 'ukazka@example.cz', has_name: true, members: kapital(state).map(m => ({ mine: !!m.mine, company: !!m.company, name: m.name, total: soucet(m), capital: soucet(m, 'capital'), expense: soucet(m, 'expense'), entries: m.entries })) }),
  admin_capital_entry_save_kind: zapisKap, admin_team_entry_save: zapisKap, admin_capital_entry_void: smazKap, admin_team_entry_void: smazKap,
  admin_team_payouts: (_, { state }) => ({ me: 'ukazka@example.cz', share_visible: true, profit: 250000, expenses: 8690.5, tax: 24130.95, tax_rate: 0.1, members_count: 4, share: 54294.64, rows: (state.vybery ||= [{ id: 'v1', date: '2026-12-10', amount: 5000, note: null, name: 'Ukázka', mine: true, company: false }]),
    members: kapital(state).map(m => ({ name: m.name, mine: !!m.mine, company: !!m.company, capital: soucet(m, 'capital'), paid: state.vybery.filter(v => v.name === m.name).reduce((a, v) => a + v.amount, 0) })) }),
  admin_team_payout_record: ({ p_date, p_amount, p_note, p_company }, { state }) => { if (p_amount > 60000) throw new RpcError('PAYOUT_OVER_SHARE'); const id = 'v' + (state.vybery.length + 1); state.vybery.unshift({ id, date: p_date, amount: p_amount, note: p_note, name: p_company ? 'Firma' : 'Ukázka', mine: !p_company, company: !!p_company }); return { id }; },
  admin_team_payout_update: ({ p_id, p_date, p_amount, p_note }, { state }) => { const v = state.vybery.find(x => x.id === p_id); if (!v) throw new RpcError('PAYOUT_NOT_FOUND'); Object.assign(v, { date: p_date, amount: p_amount, note: p_note }); return { id: p_id }; },
  admin_team_payout_void: ({ p_id }, { state }) => { const i = state.vybery.findIndex(x => x.id === p_id); if (i < 0) throw new RpcError('PAYOUT_NOT_FOUND'); state.vybery.splice(i, 1); return { id: p_id }; },
  admin_provoz_kalendar: (_, { state }) => ({ dnes: dnes(), radky: kal(state), dny: SLUZBY.flatMap(([kdo, zeme]) => Array.from({ length: 21 }, (_, i) => { const d = den(dnes(), i); return { kdo, zeme, den: d, ...denStav(state, kdo, zeme, d) }; })) }),
  admin_provoz_save: ({ p }, { state }) => {
    const all = kal(state), old = p.id == null ? null : all.find(r => r.id === p.id);
    if (p.id != null && !old) throw new RpcError('PROVOZ_NOT_FOUND'); if (old && old.updated_at !== p.updated_at) throw new RpcError('PROVOZ_CHANGED');
    if (p.datum_od && all.some(r => r !== old && r.kdo === p.kdo && r.zeme === (p.zeme || null) && r.datum_od && r.datum_od <= p.datum_do && r.datum_do >= p.datum_od)) throw new RpcError('PROVOZ_OVERLAP');
    const row = { ...(old || { id: Math.max(...all.map(r => r.id)) + 1, created_at: pred(0) }), ...p, id: old?.id ?? Math.max(...all.map(r => r.id)) + 1, zeme: p.zeme || null, poznamka: p.poznamka?.trim() || null, zdroj_url: p.zdroj_url?.trim() || null, overeno_dne: p.overeno ? dnes() : null, updated_at: new Date().toISOString(), updated_by: 'ukazka' };
    if (old) Object.assign(old, row); else all.push(row); return { ok: true, id: row.id }; },
  admin_provoz_remove: ({ p_id }, { state }) => { const i = kal(state).findIndex(r => r.id === p_id && r.datum_od); if (i < 0) throw new RpcError('PROVOZ_NOT_FOUND'); state.kal.splice(i, 1); return { ok: true }; },
  admin_kukatko_cached: kukatko,
};
export const fn = {};
