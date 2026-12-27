// Kontrola portrétů: admin_batch_today skládá odpověď ze stejných objednávek jako 10-objednavky.mjs (tvar = private.batch_order_clean + batch_force_plan).
// Zápisy mění ctx.state, takže jde projít celá cesta: schválit, vrátit zpět, vrátit k úpravě, odeslat várku.
import { items, now } from './10-objednavky.mjs';
import { RpcError } from '../server.mjs';
import { rpc as posta } from './20-inbox.mjs';
const H = 36e5;
const najdi = (s, id) => { const i = items(s).find(x => x.id === id); if (!i) throw new RpcError('ORDER_ITEM_NOT_FOUND'); return i; };
const st = s => (s.varka ||= { marks: {}, sent: new Set(), errors: {} });
const DOPIS = 'Dobrý den, prosím vás, na fotce je i babička, která bohužel letos zemřela, tak bychom ji tam rádi měli hezky vidět. Šlo by ji dát doprostřed? A kdyby to stihlo přijít do Silvestra, byli bychom moc rádi.\n\nDěkuji mockrát, s pozdravem Markéta';
const POTIZ = { // pořadí objednávky ve světě → proč neodejde sama
  1: { r: ['zákazník psal mail'], mail: [['needs_review', DOPIS]] },
  3: { r: ['zákazník psal mail', 'chybí ulice (12, Horní Lhota pod Vysokým Kopcem)'], mail: [['answered', 'Děkuji, stačí takhle.']] },
  5: { r: ['podržená (hold nebo storno/refund ze Shopify)'], hold: 'CUSTOMER_CANCEL_REQUEST', block: ['podržená (hold nebo storno/refund ze Shopify)'] },
  6: { r: ['neúplná adresa', 'chybí telefon'], block: ['neúplná adresa', 'chybí telefon'] },
};
// Ve světě objednávek je schválně hodně zvláštních rozměrů; tady zůstane velký formát a jiný materiál jen u jedné objednávky (7. a 8.).
function polozka(i, p, n) {
  const size = i.size === '90x135' && n !== 7 ? '60x90' : i.size;
  const r = [...(p?.r || [])];
  if (i.production === 'blocked') r.push(`stav blocked/${i.qc}`); if (['queued', 'preparing'].includes(i.production)) r.push(`stav ${i.production}/pending`);
  if (!i.has_file) r.push('chybí tiskový soubor');
  if (i.revision > 1) r.push(`tiskový soubor byl měněn (revize ${i.revision})`);
  if (i.edit_note) r.push('úprava od zákazníka');
  if (n === 8) r.push(`rozměr ${size} mimo ZIP`);
  return { id: i.id, revision: i.revision, size, clean: !r.length, reasons: r };
}
const MEKKE = r => /^(úprava od|zákazník psal|automat ručně|tiskový soubor byl měněn|telefon jiné|chybí ulice|adresa k ověření)/.test(r);
export function dnes(state) {
  const by = new Map(); for (const i of items(state)) { if (!by.has(i.shopify_order_id)) by.set(i.shopify_order_id, []); by.get(i.shopify_order_id).push(i); }
  const v = st(state), out = []; let n = -1;
  for (const [id, all] of by) {
    n++; const its = all.filter(i => i.production !== 'cancelled');
    if (v.sent.has(id) || !its.some(i => i.production === 'awaiting_qc' || i.production === 'ready_to_print')) continue;
    const p = state.potize?.[id] || POTIZ[n], rows = its.map(i => polozka(i, p, n)), a = its[0];
    const reasons = [...new Set(rows.flatMap(x => x.reasons))].filter(x => x !== 'úprava od zákazníka').sort();
    const drop = its.filter(i => i.production === 'blocked').map(i => ({ id: i.id, size: i.size })), kept = rows.filter(x => !drop.some(d => d.id === x.id));
    const blockers = [...new Set(kept.flatMap(x => x.reasons).filter(x => !MEKKE(x)))], clean = !reasons.length, m = v.marks[id] || null, paid = Date.parse(a.at);
    out.push({ order: id, name: a.order_name, customer: a.customer_name, email: a.email, paid_at: a.at, clean, reasons, items: rows, hold: p?.hold || null,
      mails: (p?.mail || []).map(([status, snippet], k) => ({ id: `mail-${id}-${k}`, subject: 'Dotaz', snippet: snippet.slice(0, 280), at: a.at, status })),
      mark: m?.mark || null, express: a.express, error: v.errors[id] || null,
      auto_at: m?.mark === 'out' ? null : m?.mark === 'in' ? new Date(m.at + 3e5).toISOString() : clean ? new Date(Math.max(paid + 2 * H, Date.now())).toISOString() : null,
      plan: clean ? null : { forceable: !blockers.length && kept.length > 0, blockers, drop, release_hold: false } });
  }
  out.sort((x, y) => x.name.localeCompare(y.name));
  return { at: new Date().toISOString(), auto: { enabled: true, delay_h: 2, slots: [], next_run: new Date().toISOString(), grace_min: 5 }, orders: out, sending: { queued: 0, leased: 0, last: null }, review: 0 };
}
export const rpc = {
  // Celý dopis k objednávce ve várce (seznam posílá jen začátek); ostatní zprávy odpovídá 20-inbox.mjs.
  admin_support_get: (a, ctx) => { const m = String(a.p_id).match(/^mail-(.+)-(\d+)$/); if (!m) return posta.admin_support_get(a, ctx);
    const o = dnes(ctx.state).orders.find(x => String(x.order) === m[1]) || dnes(ctx.state).orders.find(x => x.mails.some(y => y.id === a.p_id)), x = o?.mails.find(y => y.id === a.p_id); if (!x) throw new RpcError('NOT_FOUND');
    return { message: { id: x.id, direction: 'in', from_email: 'zakaznik@example.cz', from_name: 'Zákazník', subject: x.subject, snippet: x.snippet, body_text: x.snippet.length >= 200 ? DOPIS : x.snippet, received_at: x.at, shopify_order_id: o.order, shopify_order_name: o.name, session_id: null, match_kind: 'order', status: x.status }, thread: [], draft: null, actions: [], order: null }; },
  admin_batch_today: (_, { state }) => dnes(state),
  admin_batch_mark: ({ p_order, p_mark }, { state }) => { st(state).marks[p_order] = { mark: p_mark, at: Date.now() }; return { order: p_order, mark: p_mark, at: new Date().toISOString() }; },
  admin_batch_send: ({ p_orders, p_force }, { state }) => {
    const all = dnes(state).orders, v = st(state);
    const orders = p_orders.map(o => { const x = all.find(y => y.order === o); if (!x) return { order: o, name: null, status: 'error', error: 'už je v MGE' };
      if (!x.clean && !(p_force.includes(o) && x.plan.forceable)) return { order: o, name: x.name, status: 'skipped', reasons: x.reasons };
      v.sent.add(o); return { order: o, name: x.name, status: 'queued', items: x.items.length, mge: true }; });
    return { queued: orders.filter(x => x.status === 'queued').length, first: new Date().toISOString(), last: new Date().toISOString(), orders, mge: true };
  },
  admin_order_qc: ({ p_item, p_revision, p_action, p_note }, { state }) => {
    const i = najdi(state, p_item); if (i.revision !== p_revision) throw new RpcError('STALE_PRINT_REVISION');
    if (!['awaiting_qc', 'ready_to_print', 'blocked'].includes(i.production)) throw new RpcError('INVALID_PRODUCTION_STAGE');
    if (p_action === 'reject' && !p_note) throw new RpcError('REJECTION_NOTE_REQUIRED');
    Object.assign(i, p_action === 'approve' ? { production: 'ready_to_print', qc: 'approved' } : { production: 'blocked', qc: 'rejected', qc_notes: p_note });
    return { order_item_id: p_item, revision: p_revision, status: i.production, duplicate: false };
  },
  admin_order_send_back: ({ p_item, p_revision, p_note }, { state }) => { const i = najdi(state, p_item); if (i.revision !== p_revision) throw new RpcError('STALE_PRINT_REVISION'); Object.assign(i, { revision: i.revision + 1, edit_note: p_note, production: 'queued', has_file: false }); return { order_item_id: p_item, revision: i.revision, status: 'queued' }; },
  admin_order_swap_image: ({ p_item, p_revision, p_note }, { state }) => { const i = najdi(state, p_item); if (i.revision !== p_revision) throw new RpcError('STALE_PRINT_REVISION'); Object.assign(i, { revision: i.revision + 1, edit_note: p_note || null, production: 'queued', has_file: false }); return { order_item_id: p_item, code: i.code, revision: i.revision, image_id: i.image_id }; },
  admin_order_change_size: ({ p_item, p_size }, { state }) => { const i = najdi(state, p_item); i.size = p_size; i.revision++; return { order_item_id: p_item, revision: i.revision }; },
  admin_order_gallery: ({ p_order }, { state }) => items(state).filter(i => i.shopify_order_id === p_order).map((i, k) => ({ id: i.image_id, cislo: 4000 + k, styl: i.style, at: i.at, thumb: i.thumb, preview: i.thumb, zdroj: null, objednano: true })),
  admin_order_followup: ({ p_order }) => ({ order: '9000000000001', name: p_order + '-2' }),
};
void now;
