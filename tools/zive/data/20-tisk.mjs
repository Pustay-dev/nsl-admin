// Tisk (MGE), Zásilky (GLS) a Mini zdarma. Tvary podle funkcí admin_mge_*, admin_gls_board, admin_urgent_* a admin_mini_codes.
// Schválně i nepříjemné: nejasná odpověď tiskárny, konflikt během odesílání, zaseknutá fronta, dlouhá jména, víc GLS čísel, chybějící hodnoty.
import { items, uuid, now } from './10-objednavky.mjs';
import { RpcError } from '../server.mjs';
const H = 36e5, D = 24 * H, iso = t => new Date(t).toISOString();
const MESTA = [['Praha 4', 'CZ', '14000'], ['Brno', 'CZ', '60200'], ['Nové Město na Moravě', 'CZ', '59231'], ['Ostrava', 'CZ', '70030'], ['Košice', 'SK', '04001'], ['Kostelec nad Černými lesy', 'CZ', '28163']];
const misto = i => MESTA[i % MESTA.length];
const skupiny = s => { const m = new Map(); for (const i of items(s)) { if (!m.has(i.shopify_order_id)) m.set(i.shopify_order_id, []); m.get(i.shopify_order_id).push(i); } return [...m].map(([id, its]) => ({ id, its, o: its[0] })); };

function pripravene(s) {
  if (s.mgeReady) return s.mgeReady;
  const G = skupiny(s).filter(g => ['awaiting_qc', 'ready_to_print', 'blocked'].includes(g.o.production));
  return (s.mgeReady = G.map((g, i) => {
    const m = misto(i), soft = i === 3 ? ['zákazník psal mail'] : i === 5 ? ['chybí ulice (jen číslo domu)'] : i === 7 ? ['úprava od zákazníka', 'tiskový soubor byl měněn po schválení'] : i === 9 ? ['dotisk: už předáno KvikTisku'] : [];
    const tvrde = g.o.production === 'blocked' ? ['objednávka je podržená'] : i === 11 ? ['chybí telefon'] : [];
    return { id: g.id, name: g.o.order_name, customer: g.o.customer_name, city: m[0], country: m[1], num: Number(g.o.order_name.slice(1)), paid_at: g.o.at, items: g.its.length, added_at: i === 9 ? iso(now - H) : g.o.at,
      sizes: g.its.map(x => ({ size: x.size, qty: i === 0 ? 2 : 1 })), unsupported: g.its.some(x => x.size === '90x135'), urgent: !!g.o.express, picked: i === 9, printed: i === 9 ? 'už předáno KvikTisku' : null, reprint_ok: i === 9,
      mail: i === 3 ? 'open' : i === 4 ? 'answered' : null, mail_msg: i === 3 || i === 4 ? uuid(700 + i) : null, reasons: [...soft.filter(x => !x.startsWith('dotisk')), ...tvrde], soft };
  }));
}
const radek = (g, n, x) => ({ id: uuid(300000 + n), order: g.id, name: g.o.order_name, status: 'submitted', error: null, mge_order_id: 'MGE-' + (81000 + n), mge_status: 'In production', tracking_number: null, tracking_url: null, can_cancel: false, action_required: false,
  manufacturing: 'STD', reprint: false, items: g.its.length, created_at: iso(now - n * 5 * H - H), submitted_at: iso(now - n * 5 * H - H + 6e4), shipped_at: null, delivered_at: null, ...x });
function uTiskarny(s) {
  if (s.mgeOrders) return s.mgeOrders;
  const G = skupiny(s).filter(g => ['submitted', 'fulfilled'].includes(g.o.production));
  return (s.mgeOrders = G.slice(0, 60).map((g, i) => radek(g, i,
    i === 0 ? { status: 'needs_review', error: 'MGE_LEASE_EXPIRED_AMBIGUOUS', mge_order_id: null, submitted_at: null }
      : i === 1 ? { status: 'needs_review', error: 'objednávka má novou položku', mge_order_id: null, submitted_at: null }
        : i === 2 ? { error: `KONFLIKT: během odesílání se změnila kontrola/obraz/storno (${g.o.order_name} 10790). Zrušit u tiskárny a vyřešit.`, action_required: true, can_cancel: true }
          : i === 3 ? { status: 'queued', mge_order_id: null, submitted_at: null, created_at: iso(now - 40 * 6e4) }
            : i < 8 ? { can_cancel: true, mge_status: 'Accepted', created_at: iso(now - 5 * H), submitted_at: iso(now - 5 * H) }
              : i > 20 ? { tracking_number: g.o.tracking || '9000' + i, shipped_at: iso(now - i * H), delivered_at: i > 40 ? iso(now - 20 * H) : null } : {})));
}
const najdi = (s, id) => { const r = uTiskarny(s).find(x => x.id === id); if (!r) throw new RpcError('MGE_ROW_MISSING'); return r; };
const vratit = (s, r) => { r.status = 'cancelled'; const g = skupiny(s).find(x => x.id === r.order), m = misto(1);
  pripravene(s).push({ id: r.order, name: r.name, customer: g?.o.customer_name || '', city: m[0], country: m[1], num: Number(r.name.slice(1)), paid_at: g?.o.at, added_at: g?.o.at, items: 1, sizes: (g?.its || []).map(x => ({ size: x.size, qty: 1 })), unsupported: false, urgent: false, picked: false, printed: null, reprint_ok: false, mail: null, mail_msg: null, reasons: [], soft: [] }); };

function zasilky(s) {
  if (s.gls) return s.gls;
  const G = skupiny(s).filter(g => ['submitted', 'fulfilled'].includes(g.o.production));
  const rows = G.map((g, i) => {
    const m = misto(i), t = +new Date(g.o.dispatched_at || now), cislo = g.o.tracking, x = { id: g.id, name: i === 30 ? null : g.o.order_name, customer: g.o.customer_name, city: m[0], country: m[1], zip: m[2], zip_now: i === 25 ? '11000' : m[2],
      submitted_at: iso(t - 12 * H), gls_at: cislo ? iso(t) : null, items: g.its.length, items_no_gls: cislo ? (g.its.length > 1 && i % 7 === 0 ? 1 : 0) : g.its.length, numbers: cislo ? (g.its.length > 2 ? [cislo, cislo + '1'] : [cislo]) : [], hold: i === 4,
      status: null, delivered_at: null, in_transit_at: null, estimated_at: null, event: null, event_at: null, message: null, checked_at: cislo ? iso(now - 12 * 6e4) : null, error: null };
    if (!cislo) return x;
    const d = i % 10;
    if (i === 23) Object.assign(x, { status: 'ATTEMPTED_DELIVERY', event_at: iso(now - 26 * H), in_transit_at: iso(t + D), message: 'Příjemce nebyl zastižen, balík je uložen na výdejním místě do 3. 1.' });
    else if (i === 26) Object.assign(x, { status: 'FAILURE', event_at: iso(now - 3 * D), message: 'Address incomplete' });
    else if (d < 6) Object.assign(x, { status: 'DELIVERED', delivered_at: iso(Math.min(now - H, t + 3 * D)), event_at: iso(t + 3 * D), in_transit_at: iso(t + D) });
    else if (d < 8) Object.assign(x, { status: 'IN_TRANSIT', in_transit_at: iso(t + D), event_at: iso(i === 27 ? now - 5 * D : now - 20 * H), estimated_at: iso(now + D) });
    return x;
  });
  return (s.gls = { at: iso(now), checked_at: iso(now - 12 * 6e4), rows });
}
const problemy = s => (s.urgent ||= [
  { id: 41, order_name: '#3462', note: 'Zákaznice píše, že balík GLS vrátilo na depo. Volat dispečink a domluvit nové doručení, spěchá to na oslavu v sobotu.', done: false, gls_number: null, outcome: 'resime', created_by: 'ukazka@example.cz', created_at: iso(now - D) },
  { id: 40, order_name: 'GLS90000001295', note: '', done: false, gls_number: '90000001295', outcome: null, created_by: 'ukazka@example.cz', created_at: iso(now - 2 * D) },
  { id: 39, order_name: '#3440', note: 'Rozbitý rám, posíláme nový.', done: true, gls_number: '90000001850', outcome: 'dorazi', created_by: 'ukazka@example.cz', created_at: iso(now - 6 * D) },
  { id: 38, order_name: '#3470', note: 'Jen urgentní výroba, není problém se zásilkou', done: false, gls_number: null, outcome: null, created_by: 'ukazka@example.cz', created_at: iso(now - 6 * D) },
]);
const kody = s => (s.mini ||= [
  { id: 3, code: 'VIDEO-7KQ2M', kind: 'video', note: '3401', created_by: 'ukazka@example.cz', created_at: iso(now - 3 * H), status: 'active', ends_at: iso(now + 10 * D), error: null },
  { id: 2, code: 'OMLUVA-P9XTA', kind: 'omluva', note: 'zpožděná zásilka paní z Nového Města, posláno i s omluvným mailem a vysvětlením od dopravce', created_by: 'ukazka@example.cz', created_at: iso(now - 26 * H), status: 'pending', ends_at: iso(now + 9 * D), error: 'Shopify timeout' },
  { id: 1, code: 'OMLUVA-C4RRB', kind: 'omluva', note: null, created_by: 'ukazka@example.cz', created_at: iso(now - 14 * D), status: 'active', ends_at: iso(now - 4 * D), error: null },
  { id: 0, code: 'VIDEO-FAILX', kind: 'video', note: '', created_by: 'ukazka@example.cz', created_at: iso(now - 15 * D), status: 'failed', ends_at: null, error: 'Shopify 500' },
]);

export const rpc = {
  admin_mge_ready: (_, { state }) => pripravene(state).filter(x => !uTiskarny(state).some(m => m.order === x.id && m.status !== 'cancelled')),
  admin_mge_overview: (_, { state }) => { const orders = uTiskarny(state), counts = {}; for (const x of orders) counts[x.status] = (counts[x.status] || 0) + 1; return { config: { enabled: true, dry_run: false, manufacturing: 'STD', ...state.mgeConfig }, counts, orders }; },
  admin_mge_enqueue: ({ p_orders, p_force }, { state }) => {
    if (!p_orders?.length) throw new RpcError('MGE_EMPTY'); if (p_orders.length > 80) throw new RpcError('MGE_TOO_MANY');
    let queued = 0;
    const orders = p_orders.map(id => {
      const x = pripravene(state).find(r => r.id === id); if (!x) return { order: id, name: null, status: 'error', error: 'chybí číslo objednávky' };
      if (uTiskarny(state).some(m => m.order === id && m.status !== 'cancelled')) return { order: id, name: x.name, status: 'error', error: 'už je v MGE' };
      const zbyva = x.reasons.filter(r => !(p_force || []).includes(id) || !x.soft.includes(r)); if (zbyva.length) return { order: id, name: x.name, status: 'skipped', reasons: zbyva };
      uTiskarny(state).unshift(radek({ id, o: { order_name: x.name }, its: x.sizes }, 900 + uTiskarny(state).length, { status: 'queued', mge_order_id: null, submitted_at: null, created_at: iso(Date.now()), manufacturing: x.urgent ? 'EXP' : 'STD' })); queued++;
      return { order: id, name: x.name, status: 'queued', items: x.sizes.length, manufacturing: x.urgent ? 'EXP' : 'STD' };
    });
    return { queued, orders };
  },
  admin_mge_resolve: ({ p_id, p_action }, { state }) => { const r = najdi(state, p_id); if (!['needs_review', 'validated', 'queued'].includes(r.status)) throw new RpcError('MGE_STATUS_' + r.status);
    if (p_action === 'requeue') { r.status = 'queued'; r.error = null; r.created_at = iso(Date.now()); } else if (p_action === 'drop') { if (r.mge_order_id) throw new RpcError('MGE_HAS_ORDER_USE_CANCEL'); vratit(state, r); } else throw new RpcError('MGE_BAD_ACTION'); return { ok: true }; },
  admin_mge_pick: ({ p_order_name, p_reprint }, { state }) => {
    const n = String(p_order_name).replace(/\D/g, ''), g = skupiny(state).find(x => x.o.order_name === '#' + n);
    if (!g) return { ok: false, error: `Objednávka ${p_order_name} neexistuje.` };
    if (uTiskarny(state).some(m => m.order === g.id && m.status !== 'cancelled')) return { ok: false, error: `#${n} už je u nové tiskárny.` };
    const byla = ['submitted', 'fulfilled'].includes(g.o.production) ? 'už předáno KvikTisku' : null;
    if (byla && !p_reprint) return { ok: false, needs_confirm: true, order: g.id, name: '#' + n, printed: byla };
    const old = pripravene(state).find(x => x.id === g.id), m = misto(2);
    if (old) Object.assign(old, { picked: true, added_at: iso(Date.now()) });
    else pripravene(state).push({ id: g.id, name: '#' + n, customer: g.o.customer_name, city: m[0], country: m[1], num: Number(n), paid_at: g.o.at, added_at: iso(Date.now()), items: g.its.length, sizes: g.its.map(x => ({ size: x.size, qty: 1 })), unsupported: g.its.some(x => x.size === '90x135'), urgent: false, picked: true, printed: byla, reprint_ok: !!byla, mail: null, mail_msg: null, reasons: [], soft: byla ? ['dotisk: ' + byla] : [] });
    return { ok: true, order: g.id, name: '#' + n, printed: byla };
  },
  admin_mge_unpick: ({ p_order }, { state }) => { const x = pripravene(state).find(r => r.id === p_order); if (x) { x.picked = false; if (x.printed) state.mgeReady = pripravene(state).filter(r => r !== x); } return { ok: true }; },
  admin_mge_set_urgent: ({ p_order, p_urgent }, { state }) => { const x = pripravene(state).find(r => r.id === p_order); if (x) x.urgent = p_urgent; return { ok: true, urgent: p_urgent }; },
  admin_gls_board: (_, { state }) => zasilky(state),
  admin_urgent_list: (_, { state }) => problemy(state),
  admin_urgent_save: ({ p_id, p_order_name, p_note, p_done, p_delete }, { state }) => {
    const l = problemy(state); let r = l.find(x => x.id === Number(p_id));
    if (p_id == null) { if (!p_order_name) throw new RpcError('URGENT_ORDER_REQUIRED'); r = { id: 50 + l.length, order_name: p_order_name, note: p_note || '', done: false, gls_number: null, outcome: null, created_by: 'ukazka@example.cz', created_at: iso(Date.now()) }; l.unshift(r); return r; }
    if (!r) throw new RpcError('URGENT_NOT_FOUND');
    if (p_delete) { state.urgent = l.filter(x => x !== r); return r; }
    if (p_order_name) r.order_name = p_order_name; if (p_note != null) r.note = p_note; if (p_done != null) r.done = p_done; return r;
  },
  admin_urgent_ship: ({ p_id, p_gls, p_outcome }, { state }) => { const r = problemy(state).find(x => x.id === Number(p_id)); if (!r) throw new RpcError('URGENT_NOT_FOUND'); if (p_gls != null) r.gls_number = p_gls || null; if (p_outcome != null) r.outcome = p_outcome || null; return r; },
  admin_mini_codes: (_, { state }) => kody(state),
};
export const fn = {
  'mge-handoff': ({ action, order, id }, { state }) => {
    if (action === 'run') { const q = uTiskarny(state).filter(x => x.status === 'queued' && x.created_at > iso(now - 6e4)).slice(0, 5); return { enabled: true, dry_run: false, results: q.map(x => { x.status = 'submitted'; x.mge_order_id = 'MGE-N' + x.name.slice(1); x.mge_status = 'Accepted'; x.can_cancel = true; x.submitted_at = iso(Date.now()); return { id: x.id, name: x.name, result: 'submitted' }; }) }; }
    if (action === 'sync') return { updated: 3, checked: 24 };
    if (action === 'check') { const x = pripravene(state).find(r => r.id === order); return x?.country === 'SK' ? { ok: false, http: 422, result: { errors: { recipient: { phone: ['Phone number is not valid for SK'] } } } } : { ok: true, http: 200, result: { total_price: 412.5, currency: 'CZK' } }; }
    if (action === 'cancel') { const r = najdi(state, id); if (!r.can_cancel) throw new RpcError('MGE_CANNOT_CANCEL'); vratit(state, r); return { ok: true }; }
    throw new RpcError('MGE_BAD_ACTION');
  },
  'atelier-mini-kod': ({ kind, note }, { state }) => { const l = kody(state), x = { id: 100 + l.length, code: (kind === 'video' ? 'VIDEO-' : 'OMLUVA-') + 'NEW' + l.length, kind, note, created_by: 'ukazka@example.cz', created_at: iso(Date.now()), status: 'active', ends_at: iso(now + 10 * D), error: null }; l.unshift(x); return { ok: true, ...x }; },
};
