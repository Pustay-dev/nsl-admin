// Zákazníci a Zeď: tvar odpovědí = public.admin_sessions / admin_session / admin_session_references / admin_wall / admin_customer_photos.
// Prvních 70 galerií patří k objednávkám z 10-objednavky.mjs, zbytek nikdy nic nekoupil. Schválně: dlouhé e-maily, bez e-mailu,
// prázdná galerie, odmítnuté filtrem, plný košík bez platby, eura v košíku, omezený zákazník, galerie s desítkami portrétů.
import { items, uuid, now } from './10-objednavky.mjs';
import { RpcError } from '../server.mjs';
const MIN = 6e4, H = 60 * MIN;
const iso = t => new Date(t).toISOString();
const STYLY = ['kralovsky-portret', 'bohyne-olympu', 'vanocni-chalupa', 'olejomalba', 'akvarel'];
const POCET = 260;
const hex = n => String(n).padStart(12, '0');
const id = (p, n) => `${p}0000000-0000-4000-8000-${hex(n)}`;

function buildSessions(state) {
  const by = new Map(); for (const o of items(state)) { if (!by.has(o.session)) by.set(o.session, []); by.get(o.session).push(o); }
  return Array.from({ length: POCET }, (_, i) => {
    const sid = uuid(500000 + i), ords = by.get(sid) || [], last = now - (i * 7 + (i % 5)) * MIN * (i > 100 ? 3 : 1), created = last - (i % 9) * 5 * H - 40 * MIN;
    const typ = ords.length ? 'objednal' : ['prazdny', 'fotky', 'filtr', 'portrety', 'kosik', 'kosik-eur', 'chyba', 'bezi'][i % 8];
    const nImg = typ === 'objednal' ? Math.max(ords.length, i % 6) + (i === 5 ? 40 : 0) : { portrety: 1 + (i % 7), kosik: 3, 'kosik-eur': 2 }[typ] || 0;
    const nUp = typ === 'prazdny' ? 0 : i === 5 ? 9 : 1 + (i % 2);
    const uploads = Array.from({ length: nUp }, (_, k) => ({ id: id('3', i * 100 + k), status: 'ready', photos: 1 + ((i + k) % 3), at: iso(created + (k + 1) * 5 * MIN) })).reverse();
    const images = Array.from({ length: nImg }, (_, k) => { const im = ords[k]?.image_id || id('4', i * 100 + k); return { id: im, ref: 'P' + i + '-' + k, thumb: `${sid}/${im}/thumb.webp`, preview: `${sid}/${im}/preview.webp`, at: iso(created + (k + 2) * 6 * MIN), style: STYLY[(i + k) % STYLY.length], selected: k === 0 }; }).reverse();
    const jobs = images.map((im, k) => ({ id: id('5', i * 100 + k), ref: 'J' + k, style: im.style, status: 'completed', stage: 'done', error: null, subjects: '1', at: im.at, seconds: 40, image_id: im.id, upload: uploads[0]?.id }));
    const bad = (error, k, status = 'failed') => jobs.unshift({ id: id('6', i * 100 + k), ref: 'F' + k, style: STYLY[k % 5], status, stage: 'generate', error, subjects: '1', at: iso(last - k * MIN), seconds: 12, image_id: null, upload: uploads[0]?.id });
    if (typ === 'filtr') { bad('SAFETY_REJECTED', 1); bad('SAFETY_REJECTED', 0); }
    if (typ === 'chyba') bad('PROVIDER_TRANSIENT_ERROR', 0);
    if (typ === 'bezi') bad(null, 0, 'processing');
    if (i === 2) for (let k = 0; k < 13; k++) bad(k % 3 ? 'SAFETY_REJECTED' : 'WORKER_STEP_FAILED', k);
    const cart = typ === 'kosik' ? [{ title: 'Portrét na plátně', variant_title: '40 × 60 cm', quantity: 1, price: 199000 }, { title: 'Mini portrét zdarma', quantity: 1, price: 0 }] : typ === 'kosik-eur' ? [{ title: 'Portrét na plátně s velmi dlouhým názvem varianty', variant_title: '60 × 90 cm / svislý / bez rámu', quantity: 2, price: 11990 }] : [];
    const email = typ === 'objednal' ? (i % 6 === 4 ? null : ords[0].email) : i % 3 === 0 ? (i % 9 === 0 ? `velmi.dlouha.adresa.zakaznika.cislo.${i}@jeste-delsi-domena-ukazka.example.cz` : `navstevnik${i}@example.cz`) : null;
    return { id: sid, ref: 'Z' + (1000 + i), label: null, created, last, typ, ords, uploads, images, jobs, cart, email, recipient: ords[0]?.buyer_email || null, restricted: i === 77 };
  });
}
export const sessions = s => (s.sessions ||= buildSessions(s));
const gens = x => x.jobs.filter(j => j.status === 'completed').length, bads = x => x.jobs.filter(j => ['failed', 'needs_review'].includes(j.status)).length;
const cartVal = x => x.cart.reduce((a, c) => a + c.price * c.quantity, 0) / 100;
const row = x => ({ id: x.id, ref: x.ref, label: x.label, created_at: iso(x.created), last_at: iso(x.last), archived: false, restricted: x.restricted, uploads: x.uploads.length, generations: gens(x), failed: bads(x),
  safety: x.jobs.filter(j => j.error === 'SAFETY_REJECTED').length, orders: x.ords.length, test_orders: 0, cart: x.cart.length, cart_value: cartVal(x), email: x.email || x.recipient, thumb: x.images[0]?.thumb || null, styles: null, score: 1 });
const SITO = { all: () => true, orders: x => x.ords.length, carts: x => x.cart.length, generated: x => gens(x), contacts: x => x.email, failed: x => bads(x), safety: x => x.jobs.some(j => j.error === 'SAFETY_REJECTED') };
const najdi = (state, p) => { const x = sessions(state).find(s => s.id === p); if (!x) throw new RpcError('query returned no rows'); return x; };
const photos = state => (state.photos ||= sessions(state).flatMap(x => x.uploads.flatMap(u => Array.from({ length: u.photos }, (_, k) => ({ id: u.id.replace(/^3/, String(7 + (k % 3))), upload: u.id, session: x.id, ref: x.ref, at: u.at, path: `${x.id}/${u.id}/${k}.jpg`, thumb: k % 2 ? null : `${x.id}/${u.id}/${k}.webp`, safety: x.jobs.some(j => j.error === 'SAFETY_REJECTED'), safety_styles: null })))).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.upload < b.upload ? 1 : a.upload > b.upload ? -1 : 0)));
const pred = (r, at, key) => !at || r.at < at || (r.at === at && r[key[0]] < key[1]);
const wallAll = (state, src) => { // state.wallNew = portréty, které „přibyly“ během testu (nejnovější první)
  const paid = new Map(items(state).filter(o => o.payment === 'paid').map(o => [o.image_id, o]));
  return [...(state.wallNew || []), ...sessions(state).flatMap(x => x.images.map(i => ({ id: i.id, thumb: i.thumb, preview: i.preview, at: i.at, session: x.id, item: paid.get(i.id)?.id || null, has_file: !!paid.get(i.id)?.has_file })))].filter(r => src !== 'paid' || r.item).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
};
export const rpc = {
  admin_sessions: ({ p_search, p_filter = 'all', p_limit = 50, p_offset = 0, p_sort = 'recent' }, { state }) => {
    const q = (p_search || '').toLowerCase().trim(), ord = { newest: x => x.created, value: x => cartVal(x) + x.ords.length * 1e5, hot: x => x.cart.length * 4 + x.ords.length * 10 }[p_sort] || (x => x.last);
    const all = sessions(state).filter(x => (SITO[p_filter] || SITO.all)(x) && (!q || [x.ref, x.email, x.recipient, x.id].some(v => String(v || '').toLowerCase().includes(q)))).sort((a, b) => ord(b) - ord(a) || b.last - a.last);
    return { total: sessions(state).length, rows: all.slice(p_offset, p_offset + Math.min(Math.max(p_limit, 1), 200)).map(row) }; // databáze nikdy nevrátí víc než 200
  },
  admin_session: ({ p_id }, { state }) => {
    const x = najdi(state, p_id);
    return { session: { id: x.id, internal_reference: x.ref, admin_label: x.label, created_at: iso(x.created), updated_at: iso(x.last), last_seen_at: iso(x.last), generation_limit: 20, completed_count: gens(x), admin_restricted_at: x.restricted ? iso(x.last) : null, admin_restrict_reason: x.restricted ? 'Zkoušel obejít limit portrétů zdarma' : null },
      contact: x.email ? { email: x.email, verified: true, marketing: x.ords.length % 2 === 0, at: iso(x.created) } : null, uploads: x.uploads, jobs: x.jobs, images: x.images,
      orders: x.ords.map(o => ({ id: o.id, shopify_order_id: o.shopify_order_id, express: o.express, image_id: o.image_id, qty: 1, spec: { size: o.size, material: o.material }, payment: o.payment, production: o.production, hold: o.hold, test: false, at: o.at, tracking: o.tracking })),
      cart: x.cart.length ? { items: x.cart, at: iso(x.last - 3 * H) } : null };
  },
  admin_session_references: ({ p_id }, { state }) => najdi(state, p_id).uploads.flatMap(u => Array.from({ length: u.photos }, (_, k) => ({ upload: u.id, status: 'ready', at: u.at, n: k + 1, path: `${p_id}/${u.id}/${k}.jpg` }))),
  admin_session_cooldown: () => ({ has_policy: false, policy: null, tracking_since: null, events: [] }),
  admin_sessions_cooldowns: () => ({}),
  admin_wall: ({ p_source = 'paid', p_before_at, p_before_id, p_limit = 60 }, { state }) => wallAll(state, p_source).filter(r => pred(r, p_before_at, ['id', p_before_id])).slice(0, p_limit),
  admin_customer_photos: ({ p_safety, p_before_at, p_before_id, p_limit = 40 }, { state }) => { // stránkuje po nahráních, ne po fotkách
    const out = [], ups = new Set(), pryc = state.smazane || new Set();
    for (const f of photos(state)) { if (pryc.has(f.id) || (p_safety && !f.safety) || !pred(f, p_before_at, ['upload', p_before_id])) continue; if (!ups.has(f.upload)) { if (ups.size >= p_limit) break; ups.add(f.upload); } out.push(f); }
    return out;
  },
};
export const fn = {
  'atelier-photo-remove': ({ photo_id }, { state }) => { const s = state.smazane ||= new Set(); if (s.has(photo_id)) throw new RpcError('PHOTO_ALREADY_REMOVED'); s.add(photo_id); return { ok: true, has_order: true }; },
};
