// Dnes: Hoří (naléhavé maily + ručně zapsané objednávky), úkoly týmu, adresy k dotažení, kapitál, výplaty, finance.
import { items, uuid, now } from './10-objednavky.mjs';
import { RpcError } from '../server.mjs';
const H = 36e5, iso = h => new Date(now - h * H).toISOString();
const CLAUDE = 'pustay.claude@gmail.com';
const mail = (n, h, name, order_name, todo, summary) => ({ id: uuid(300000 + n), at: iso(h), name, email: `zakaznik${n}@example.cz`, subject: 'Dotaz', order_name, todo, summary });
const mails = s => (s.horiMails ||= [
  mail(1, 70, 'Jana Benešová', '#3488', 'Chce peníze zpět nebo storno', 'Objednala dvakrát omylem, druhou objednávku chce zrušit a vrátit peníze na účet.'),
  mail(2, 51, 'Maximilián Dlouhoprstý ze Lhoty pod Horami', '#3476', 'Řeší, kde je zásilka, a chce vědět, jestli dorazí do narozenin v sobotu', 'Zásilka se tři dny nehýbe. '.repeat(14)),
  mail(3, 30, null, null, 'Špatný nebo poškozený portrét', 'Roh rámu je prasklý, posílá fotku.'),
  mail(4, 9, 'Ján Vzorový', '#3479', 'Tlačí ho termín', 'Chce to mít do pátku.'),
  mail(5, 5, 'Eva Doležalová', '#3485', 'Řeší, kde je zásilka', 'Podle GLS doručeno, doma nic není.'),
  mail(6, 2, 'Karel Vzor', '#3481', 'Chce peníze zpět nebo storno', 'Nelíbí se mu barvy.'),
]);
let nid = 40;
const urg = (o, note, x = {}) => ({ id: ++nid, order_name: o, note, done: false, created_by: 'ukazka@example.cz', created_at: iso(20), updated_at: iso(20), done_by: null, done_at: null, gls_number: null, outcome: null, ...x });
const urgent = s => (s.urgent ||= [urg('#3470', 'Zavolat zákazníkovi, chce jinou velikost než na objednávce, a domluvit se, kdo zaplatí rozdíl v ceně i dopravu'), urg('#3466', ''), urg('GLS90000001', 'Balík se vrátil', { gls_number: '90000001', outcome: 'resime' }), urg('#3401', 'Poslat znovu', { done: true })]);
const tags = s => (s.tags ||= { ['m:' + uuid(300001)]: { who: [CLAUDE], reply: 'Vrátit peníze za druhou objednávku.\nObě objednávky mají stejný portrét i adresu, platby jsou dvě.\nODPOVĚĎ:\nDobrý den, omlouváme se za zmatek. Druhou objednávku jsme zrušili a peníze vracíme.', replied_at: iso(1) } });
const tasks = s => (s.tasks ||= { revision: 7, tasks: [
  { id: 't1', title: 'Dohodnout s tiskárnou lednové ceny', who: ['jakub'], pinned: true, done: false },
  { id: 't2', title: 'Projít reklamace z minulého týdne a sepsat, co se nejčastěji kazí při balení', who: [], pinned: false, done: false },
  { id: 't3', title: 'Hotový úkol', who: [], pinned: false, done: true }] });
const days = Array.from({ length: 77 }, (_, i) => { const d = new Date(Date.UTC(2026, 9, 12 + i)).toISOString().slice(0, 10), sales = Math.round(9000 + 7000 * Math.sin(i / 5) + i * 120), refunds = i % 9 ? 0 : 900;
  return { day: d, orders: Math.round(sales / 1100), revenue: sales - refunds, sales, refunds, refunds_pending: 0, ads: Math.round(sales * .3), generation: 240, printing: Math.round(sales * .28), subscriptions: 60, other: 0, fees: Math.round(sales * .02), vat: Math.round(sales * .05), ads_source: 'meta' }; });
export const rpc = {
  admin_urgent_mails: (_, { state }) => mails(state).filter(m => !(state.horiDone ||= {})['m:' + m.id]),
  admin_urgent_list: (_, { state }) => [...urgent(state)].filter(u => !u.deleted).sort((a, b) => a.done - b.done),
  admin_hori_tags: (_, { state }) => tags(state),
  admin_hori_tag: ({ p_key, p_who }, { state }) => { tags(state)[p_key] = { ...tags(state)[p_key], who: p_who }; return { key: p_key, who: p_who }; },
  admin_hori_done: ({ p_key, p_done }, { state }) => { (state.horiDone ||= {})[p_key] = p_done; return { key: p_key, done: p_done }; },
  admin_urgent_save: ({ p_id, p_order_name, p_note, p_done, p_delete }, { state }) => {
    const l = urgent(state), u = p_id ? l.find(x => String(x.id) === String(p_id)) : urg('', '');
    if (!u) throw new RpcError('URGENT_NOT_FOUND');
    if (!p_id) l.unshift(u);
    if (p_order_name) u.order_name = /^\d+$/.test(p_order_name) ? '#' + p_order_name : p_order_name;
    if (p_note != null) u.note = p_note; if (p_done != null) u.done = p_done; if (p_delete) u.deleted = true;
    return u;
  },
  admin_team_tasks_get: (_, { state }) => tasks(state),
  admin_team_tasks_save: ({ p_tasks, p_revision }, { state }) => { const t = tasks(state); if (t.revision !== p_revision) throw new RpcError('TASKS_CHANGED'); state.tasks = { tasks: p_tasks, revision: t.revision + 1 }; return { revision: t.revision + 1 }; },
  admin_address_todos: (_, { state }) => (state.adresy ||= [{ id: uuid(77), cislo: '#3460', shopify_id: '7000000004110', kdy: iso(26), kdo: 'ukazka@example.cz', shopify: 'done', adresa: { name: 'Petr Kučera', address1: 'Ukázková 12', city: 'Brno', zip: '60200', country_code: 'CZ' }, zbyva: [{ stav: 'tiskarna', tiskarna: 'MGE', mge_id: 'MG-1' }] }]),
  admin_address_todo_done: ({ p_id }, { state }) => { state.adresy = (state.adresy || []).filter(x => x.id !== p_id); return null; },
  admin_order_refund_resolve: ({ p_order, p_outcome }, { state }) => { const its = items(state).filter(i => i.shopify_order_id === p_order && i.hold); if (!its.length) throw new RpcError('NO_ACTIVE_REFUND_HOLD'); for (const i of its) { i.hold = null; i.production = p_outcome === 'cancel' ? 'cancelled' : 'awaiting_qc'; } return { outcome: p_outcome, items: its.length, already_at_supplier: 0 }; },
  admin_finance_summary_v3: () => ({ from: '2026-10-12', days, vat_rate: 0, vat_profit_rate: .15, meta_ads_from: '2026-10-12', settings: {} }),
  admin_capital_entries: () => ({ me: 'ukazka@example.cz', has_name: true, members: [{ mine: true, company: false, name: 'Ukázka', total: 52000, capital: 40000, expense: 12000, entries: [{ id: 'c1', date: '2026-11-02', amount: 40000, title: 'Vklad', kind: 'capital' }, { id: 'c2', date: '2026-11-20', amount: 12000, title: 'Focení', kind: 'expense' }] }, { mine: false, company: true, name: 'Firma', total: 8000, capital: 0, expense: 8000, entries: [] }] }),
  admin_team_payouts: () => ({ me: 'ukazka@example.cz', share_visible: false, profit: 180000, expenses: 20000, members: [{ name: 'Ukázka', mine: true, company: false, capital: 40000, paid: 15000 }, { name: 'Firma', mine: false, company: true, capital: 0, paid: 0 }], rows: [{ id: 'p1', date: '2026-12-01', amount: 15000, note: null, name: 'Ukázka', mine: true, company: false }] }),
};
export const fn = { 'hori-claude': () => ({ started: true }) };
