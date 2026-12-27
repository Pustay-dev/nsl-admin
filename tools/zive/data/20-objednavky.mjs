// Objednávky: příjemce a stav zásilek, faktura, storno, změna adresy. Tvar podle admin_order_recipient, private.order_shipping_state,
// admin_order_invoice(_issue), admin_order_cancel(_check) a Edge funkcí atelier-address / atelier-cancel (23.–27. 12. 2026). Vše vymyšlené.
import { items } from './10-objednavky.mjs';
import { RpcError } from '../server.mjs';
const H = 36e5, plus = (t, h) => new Date(new Date(t).getTime() + h * H).toISOString();
const najdi = (s, klic) => { const k = String(klic || ''), its = items(s); const a = its.filter(i => i.shopify_order_id === k); return a.length ? a : its.filter(i => i.order_name === '#' + k.replace(/^#+/, '')); };
const ADR = [['Dlouhá 12', 'Praha', '110 00'], ['Na Vymyšleném kopci 1548/27a', 'Ústí nad Labem-Severní Terasa', '40011'], ['Příkladná 3', 'Brno', '602 00'], ['Lhota 48', 'Lhota pod Horami', '54472']];
const cislo = i => Number(i.order_name.slice(1));
const adresa = (s, its) => (s.prijemci ||= {})[its[0].shopify_order_id] ||= (() => { const n = cislo(its[0]), a = ADR[n % ADR.length], sk = /Ján|Hronská/.test(its[0].customer_name);
  return { name: its[0].customer_name, company: n % 9 === 0 ? 'Vymyšlená firma s dlouhým názvem, s.r.o.' : null, address1: a[0], address2: n % 6 === 0 ? 'zvonek Novákovi, 3. patro' : null, city: sk ? 'Žilina' : a[1], zip: sk ? '010 01' : a[2], country_code: sk ? 'SK' : 'CZ', phone: its[0].phone }; })();
function stav(s, its) {
  const zive = its.filter(i => i.production !== 'cancelled' && i.payment === 'paid'), zas = [], by = new Map();
  for (const i of zive.filter(x => ['submitted', 'fulfilled'].includes(x.production))) { const k = i.tracking || ''; by.set(k, [...(by.get(k) || []), i]); }
  for (const [t, l] of by) { const mge = cislo(l[0]) % 4 !== 0, d = l[0].production === 'fulfilled' && cislo(l[0]) % 3 === 0;
    zas.push({ tiskarna: mge ? 'MGE' : 'KvikTisk', ...(mge ? { mge_id: 'MGE-' + (50000 + cislo(l[0])) } : {}), stav: d ? 'doruceno' : t || l[0].production === 'fulfilled' ? 'dopravce' : 'tiskarna', dopravce: t ? 'GLS' : null, cislo_baliku: t || null,
      predano_dopravci: t && mge ? plus(l[0].dispatched_at, 40) : null, doruceno: d && mge ? plus(l[0].dispatched_at, 66) : null, lze_zrusit_u_mge: false, dotisk: false, portrety: l.map(i => i.code) }); }
  return { zasilky: zas, ceka_na_tisk: zive.filter(x => !['submitted', 'fulfilled'].includes(x.production)).map(i => ({ portret: i.code, rozmer: i.size, pozastaveno: i.hold })) };
}
const zbyva = st => st.zasilky.filter(z => ['dopravce', 'tiskarna', 'nejasne'].includes(z.stav)).map(z => ({ kde: z.stav === 'dopravce' ? z.dopravce || 'dopravce' : z.tiskarna, stav: z.stav, tiskarna: z.tiskarna, mge_id: z.mge_id ?? null, cislo_baliku: z.cislo_baliku, lze_zrusit_u_mge: z.lze_zrusit_u_mge }));
const CENA = { '40x60': 1290, '60x90': 1990, '20x30': 690, '90x135': 3490 };
function dataFaktury(s, its) {
  const a = adresa(s, its), adr = { ...a, country: a.country_code === 'SK' ? 'Slovakia' : 'Czech Republic' };
  const lines = its.map((i, k) => ({ title: 'Portrét na plátně podle vaší fotografie', variant: i.size.replace('x', ' × ') + ' cm', qty: 1, unit: CENA[i.size] || 990, discount: k ? 200 : 0 })), doprava = 129;
  return { shopify_order_id: its[0].shopify_order_id, order_name: its[0].order_name, currency: 'CZK', paid: true, financial_status: 'paid', paid_at: its[0].at, gateways: ['shopify_payments'], email: its[0].buyer_email,
    billing: { ...adr, company: a.company && a.company + ' IČO: 12345678 DIČ: CZ12345678' }, shipping: adr, lines, shipping_lines: [{ title: 'GLS na adresu (2-4 dny)', amount: doprava }],
    total: lines.reduce((x, l) => x + l.unit - l.discount, doprava), refunded: !!s.storna?.[its[0].shopify_order_id] };
}
const faktura = (s, its) => ({ seller: { web: 'nechsenakreslit.cz', email: 'ukazka@example.cz', name: 'Vymyšlený Dodavatel', address: ['Ukázková 1', '100 00 Praha'], ico: '00000000', vat_note: 'Neplátce DPH', register: 'Zapsán v živnostenském rejstříku', bank: '0000000000/0000' }, order: dataFaktury(s, its), invoice: s.faktury?.[its[0].shopify_order_id] || null });
const zadna = klic => { throw new RpcError(klic); };

export const rpc = {
  admin_order_recipient: ({ p_order }, { state }) => { const its = najdi(state, p_order); if (!its.length) return null; const st = stav(state, its);
    return { ...adresa(state, its), email: its[0].buyer_email, shipping_method: 'GLS na adresu', customer_note: cislo(its[0]) % 10 === 5 ? 'Prosím doručit až po 16. hodině, přes den nejsme doma.' : null,
      stav_zasilek: { ...st, zmena_adresy_zbyva: zbyva(st) }, changes: [...(state.zmenyAdres?.[its[0].shopify_order_id] || [])].reverse() }; },
  admin_supplier_mails: ({ p_order }, { state }) => { const its = najdi(state, p_order); return its.length && cislo(its[0]) % 25 === 0 ? [{ id: 'sm1', kind: 'supplier_order', subject: 'Objednávka ' + its[0].order_name, body: 'Dobrý den, posíláme podklady.', status: 'sent', created_by: 'ukazka@example.cz', created_at: its[0].at, approved_by: 'ukazka@example.cz', sent_at: its[0].at, error: null }] : []; },
  admin_order_invoice: ({ p_order }, { state }) => { const its = najdi(state, p_order); return its.length ? faktura(state, its) : zadna('ORDER_DATA_NOT_FOUND'); },
  admin_order_invoice_issue: ({ p_order, p_buyer }, { state }) => { const its = najdi(state, p_order); if (!its.length) zadna('ORDER_DATA_NOT_FOUND');
    if (!(p_buyer?.name || p_buyer?.company || '').trim()) zadna('BUYER_NAME_REQUIRED');
    const id = its[0].shopify_order_id, f = (state.faktury ||= {}), buyer = Object.fromEntries(Object.entries(p_buyer).filter(([, v]) => String(v || '').trim()));
    f[id] = f[id] ? { ...f[id], buyer, updated_at: new Date().toISOString() } : { number: '2026' + String(Object.keys(f).length + 1).padStart(4, '0'), issued_at: new Date().toISOString(), issued_by: 'ukazka@example.cz', buyer, updated_at: null };
    return faktura(state, its); },
  admin_order_cancel_check: ({ p_order }, { state }) => { const its = najdi(state, p_order); if (!its.length) return null; const c = state.storna?.[its[0].shopify_order_id] || null;
    return { shopify_order_id: its[0].shopify_order_id, items: its.length, at_supplier: its.filter(i => ['submitted', 'fulfilled'].includes(i.production)).length, in_flight: 0, cancelled: !!c, manual: c }; },
};
export const fn = {
  'atelier-address': ({ order, address, note }, { state }) => { const its = najdi(state, order); if (!its.length) zadna('ORDER_RECIPIENT_NOT_FOUND');
    if (['name', 'address1', 'city', 'zip', 'country_code'].some(k => !address?.[k])) zadna('ADDRESS_INCOMPLETE');
    const a = adresa(state, its), id = its[0].shopify_order_id; if (Object.keys(address).every(k => (address[k] || '') === (a[k] || ''))) zadna('ADDRESS_UNCHANGED');
    const zb = zbyva(stav(state, its)); Object.assign(a, address);
    ((state.zmenyAdres ||= {})[id] ||= []).push({ at: new Date().toISOString(), by: 'ukazka@example.cz', shopify: 'done', submitted_items: 0, note, zbyva: zb, zbyva_vysledek: null });
    if (zb.length) (state.adresy ||= []).push({ id: 'a-' + id, cislo: its[0].order_name, shopify_id: id, kdy: new Date().toISOString(), kdo: 'ukazka@example.cz', shopify: 'done', adresa: { ...a }, zbyva: zb }); // seznam čte admin_address_todos z 20-dnes.mjs
    return { ok: true, shopify: { status: 'done' }, zbyva: zb }; },
  'atelier-cancel': ({ order, reason, refund }, { state }) => { const its = najdi(state, order); if (!its.length) zadna('ORDER_NOT_FOUND');
    const id = its[0].shopify_order_id, c = (state.storna ||= {}); if (c[id] && c[id].shopify !== 'failed') zadna('ALREADY_CANCELLED');
    if (its.some(i => ['submitted', 'fulfilled'].includes(i.production))) zadna('ALREADY_AT_SUPPLIER');
    c[id] = { at: new Date().toISOString(), by: 'ukazka@example.cz', reason: reason || c[id]?.reason, refund: refund ?? c[id]?.refund ?? false, shopify: 'requested', error: null };
    for (const i of its) i.production = 'cancelled';
    return { ok: true, order_name: its[0].order_name, refund: c[id].refund, items: its.length, shopify: { status: 'requested' } }; },
};
