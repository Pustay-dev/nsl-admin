// Sample data with the same shapes the live RPCs return. No network, no sign-in.
import { OVERVIEW, ORDERS, INBOX, orderDetail, messageDetail } from './fixtures/tuzka.js';
import { COLLECTIONS, AUDIENCES, STYLES } from './fixtures/styles.js';

const wait = (v, ms = 120) => new Promise(r => setTimeout(() => r(structuredClone(v)), ms));

export const session = async () => ({ step: 'ok', who: { email: 'ukazka@studio', role: 'owner' } });
export const signIn = async () => {};
export const verifyTotp = async () => {};
export const signOut = async () => {};

export const styles = () => wait({ collections: COLLECTIONS, audiences: AUDIENCES, styles: STYLES.map(({ r7, ...s }) => s) });
// The snapshot only knows the last 7 days; other periods are scaled so the screen has something to show.
export const styleRecent = days => wait(Object.fromEntries(STYLES.map(s => [s.id, { generated: Math.round(s.r7.generated * days / 7), orders: Math.round(s.r7.orders * days / 7) }])));

export const overview = () => wait(OVERVIEW);
export const orders = () => wait(ORDERS);
export const order = id => wait(orderDetail(String(id).replace(/[^0-9]/g, '')));
export const orderNotes = () => wait(INBOX.filter(m => m.email || m.objednavka).slice(0, 1).map(m => ({ cislo: m.objednavka || '#1234', email: m.email || null, text: 'Převod 119,90 €, VS 120269999. Objednávka je zrušená, ale zákaznice poslala doklad o platbě. Nepsat, že platba nedorazila. Ověřit v bance.' })));
const SEV = [[3, 'chce opravit barvu očí', 'approve', 'mění se něco u objednávky'], [4, 'dotaz před objednávkou', 'bot', 'běžná věc bez zásahu'], [3, 'doplňuje telefon', 'approve', 'mění se něco u objednávky'], [2, 'poškozený rám, chce peníze zpět', 'human', 'vážná věc, rozhoduje člověk'], [4, 'ptá se na doručení', 'bot', 'běžná věc bez zásahu'], [5, 'reklamní nabídka', 'none', 'není na co odpovídat']];
export const inbox = () => wait(INBOX.map(({ text, odpoved, uvaha, ...m }, i) => ({ ...m, tema: m.tema || 'other', zavaznost: SEV[i]?.[0] || null, zavaznostProc: SEV[i]?.[1], resi: SEV[i]?.[2], resiProc: SEV[i]?.[3] })));
export const supportSeverityStats = () => wait({ days: 7, levels: [[1, 1, 0, 2.1], [2, 14, 9, 5.4], [3, 31, 28, 7], [4, 52, 60, 6.5], [5, 24, 18, null]].map(([p, n, prev, median_h]) => ({ p, n, prev, median_h })), handlers: { human: 15, approve: 55, bot: 38, none: 14 }, bot_checked: 30, bot_same: 12, corrected: 0, auto: { on: true, sent: 3, max: 10 } });
export const message = id => wait(messageDetail(id));
// QC queue in the shape of RPC admin_orders_with_fulfilment (one row per portrait). Read-only in mock mode.
const MAT = ['canvas', 'poster', 'canvas'], SIZE = ['30x40', '40x60', '20x30'];
export const items = async () => wait(ORDERS.flatMap(o => Array.from({ length: o.polozek }, (_, k) => ({ id: `00000000-0000-4000-9000-${o.id.slice(-4)}0000000${k}`, shopify_order_id: o.id, order_name: o.cislo,
  customer_name: 'Ukázkový zákazník', at: o.vytvoreno, production: o.stavy[k] || o.stavy[0], qc: 'pending', payment: 'paid', test: false, hold: o.hold ? o.duvod : null, has_file: true, revision: 1,
  code: 10000 + (Number(o.id.slice(-3)) % 900) * 3 + k, material: MAT[k % 3], size: SIZE[(Number(o.id.slice(-2)) + k) % 3], qty: 1, style: 'royal-portrait', thumb: null, tracking: null, edit_note: o.uprava && !k ? 'Změnit barvu očí na modrou.' : null }))));
export const printUrl = async () => null;
export const signed = async (path, bucket) => (bucket === 'feedback-videos' || bucket === 'support-attachments' ? `_test/${path}` : null); // ukázková videa Zdi
// No Claude outside the artifact: the conversation screen explains where it works.
export const ask = null;

// Návrhář stylů: one waiting test proposal and one publish packet (illustrative, no images in mock mode).
const BOT_NOW = Date.now();
let BOT = [
  { id: 'b0000000-0000-4000-8000-000000000001', created_by: 'scheduled-creative-director', status: 'review', fingerprint: 'f1',
    created_at: new Date(BOT_NOW - 2 * 3600e3).toISOString(), expires_at: new Date(BOT_NOW + 5 * 86400e3).toISOString(), tests: [],
    body: { phase: 'production', title: 'Návrhy stylů 8. 12.', image_calls_max: 11, estimated_cost_czk: 55, bot: { stage: 'test' },
      summary: 'Bohyně Olympu má hodně portrétů a slabou konverzi: zkusím výraznější šaty a větší tváře. Nový styl Vánoční chalupa pro rodiny a páry. Max 11 obrázků ≈ 55 Kč (odhad).',
      actions: [
        { kind: 'test', label: 'Bohyně Olympu: čitelnější tváře · women', reason: 'Tváře jsou v celé postavě malé a róba splývá s pozadím.', evidence: '1 532 portrétů, 26 objednávek, konverze 1,7 % proti mediánu 2,9 %.', patch: { variant_id: 'olympian-goddess' } },
        { kind: 'factory', label: 'Nový styl: Vánoční chalupa', reason: 'Katalog nemá útulný vánoční motiv pro rodinu, a je sezóna.', evidence: 'Rodiny a páry tvoří většinu objednávek.', patch: { family_id: 'vanocni-chalupa' } } ] } },
  { id: 'b0000000-0000-4000-8000-000000000002', created_by: 'scheduled-creative-director', status: 'review', fingerprint: 'f2',
    created_at: new Date(BOT_NOW - 26 * 3600e3).toISOString(), expires_at: new Date(BOT_NOW + 4 * 86400e3).toISOString(), tests: [],
    body: { phase: 'launch', title: 'Zveřejnit vylepšené Vikingy', image_calls_max: 0, estimated_cost_czk: 0, bot: { stage: 'launch' },
      summary: 'Test na všech 4 variantách prošel: tváře větší, rodina i pes na místě.',
      actions: [{ kind: 'style', label: 'Vikingové: nový základní prompt', reason: 'Scéna byla přeplněná, tváře malé.', evidence: '1 170 portrétů, konverze 1,9 %.', patch: { id: 'viking' },
        qa: { notes: 'Rodina: 4 lidé a pes, tváře čitelné. Miminko v kožešině působí přirozeně. Selfie: brýle zachované.' } }] } },
];
export const styleBotList = () => wait(BOT);
export const directorDecide = async (id, _f, approve) => { BOT = BOT.map(p => p.id === id ? { ...p, status: approve ? 'applied' : 'rejected', decided_at: new Date().toISOString() } : p); return { status: approve ? 'applied' : 'rejected' }; };
// Kapitál týmu (ukázka): výdaje členů po záznamech
export const capitalEntries = () => wait({ me: 'ukazka@studio', has_name: true, members: [
  { mine: true, name: 'Jakub', total: 23500, capital: 20000, expense: 3500, entries: [{ id: 'm1', date: '2026-12-09', amount: 20000, title: 'Meta', kind: 'capital' }, { id: 'm2', date: '2026-11-20', amount: 3500, title: 'Vzorky tisku', kind: 'expense' }] },
  { mine: false, name: 'Oliver', total: 4200, capital: 0, expense: 4200, entries: [{ id: 'm3', date: '2026-12-01', amount: 4200, title: 'Doména a Shopify', kind: 'expense' }] },
] });
export const styleSave = async () => ({ ok: true });
export const variantSave = async () => ({ ok: true });
export const styleImageUpload = async () => 'https://nfurbsycuufhfgfnaiej.supabase.co/storage/v1/object/public/style-assets/mock.webp';
// GLS · Urgentní objednávky: vzorová data jen v prohlížeči.
let URG = [{ id: 1, order_name: '#1201', note: 'Zákaznice volala, potřebuje do pátku. Ověřit u tiskárny.', done: false, created_by: 'jakub@ukazka', created_at: new Date(Date.now() - 864e5).toISOString(), updated_by: 'vojta@ukazka', updated_at: new Date().toISOString(), done_by: null, done_at: null },
  { id: 2, order_name: '#1188', note: 'Nová adresa poslána tiskárně.', done: true, created_by: 'vojta@ukazka', created_at: new Date(Date.now() - 2 * 864e5).toISOString(), updated_by: 'vojta@ukazka', updated_at: new Date().toISOString(), done_by: 'vojta@ukazka', done_at: new Date().toISOString() }];
export const urgentList = () => wait(URG.map(u => ({ ...u })));
const HORI = { 'm:m2': { who: ['pustay.claude@gmail.com'], reply: 'Poslat správný portrét zdarma\nSprávný obrázek je v galerii objednávky. Dotisk musí potvrdit člověk.\nODPOVĚĎ:\nDobrý den, omlouváme se, správný portrét vám připravíme zdarma.', replied_at: new Date().toISOString() } };
const HORI_DONE = new Set();
export const horiDone = (key, done = true) => { done ? HORI_DONE.add(key) : HORI_DONE.delete(key); return wait({ key, done }); };
export const horiRun = key => { setTimeout(() => { HORI[key] = { ...HORI[key], reply: 'Zkontrolovat zásilku v GLS\nUkázkový návrh.' }; }, 7000); return wait({ started: true }); };
export const horiTags = () => wait(structuredClone(HORI));
export const horiTag = (key, who) => { HORI[key] = { ...HORI[key], who }; return wait({ key, who }); };
export const urgentMails = () => wait([
  { id: 'm1', at: new Date(Date.now() - 26 * 36e5).toISOString(), name: 'Petra Vzorová', email: 'petra@example.com', subject: 'Balík nedorazil', order_name: '#1199', todo: 'Chce peníze zpět nebo storno', summary: 'Zákaznice píše, že balík nedorazil a chce vrátit peníze. Stav u GLS je potřeba ověřit, peníze zatím nevracet.' },
  { id: 'm2', at: new Date(Date.now() - 2 * 36e5).toISOString(), name: 'Karel Ukázka', email: 'karel@example.com', subject: 'Špatný portrét', order_name: null, todo: 'Špatný nebo poškozený portrét', summary: 'Zákazník dostal jiný obrázek, než objednal. Navrhuji poslat správný zdarma.' },
].filter(m => !HORI_DONE.has('m:' + m.id)));
export const urgentShip = (id, gls, outcome) => { const u = URG.find(x => String(x.id) === String(id)); if (u) { if (gls != null) u.gls_number = gls || null; if (outcome != null) u.outcome = outcome || null; } return wait({ ...u }); };
export const urgentSave = async (id, order, note, done, del = false) => {
  const now = new Date().toISOString(), me = 'ukazka@studio';
  if (id == null) { const n = String(order).replace(/\s+/g, ''); const u = { id: Date.now(), order_name: /^\d+$/.test(n) ? '#' + n : n, note: note || '', done: false, created_by: me, created_at: now, updated_by: me, updated_at: now, done_by: null, done_at: null }; URG.unshift(u); return u; }
  URG = URG.flatMap(u => String(u.id) !== String(id) ? [u] : del ? [] : [{ ...u, note: note ?? u.note, done: done ?? u.done, done_by: done ? me : done === false ? null : u.done_by, done_at: done ? now : done === false ? null : u.done_at, updated_by: me, updated_at: now }]);
  return {};
};
// Fulfilment 2.0 (ukázka): fronta nové tiskárny.
const MGE_READY = [
  { id: '9001', num: 1612, urgent: true, name: '#1612', customer: 'Jana Nováková', city: 'Praha', country: 'CZ', paid_at: '2026-12-17T18:02:00Z', items: 1, sizes: [{ size: '60x40', qty: 1 }], unsupported: false, reasons: [], soft: [] },
  { id: '9002', num: 1613, mail: 'open', mail_msg: 'm1', name: '#1613', customer: 'Peter Horváth', city: 'Žilina', country: 'SK', paid_at: '2026-12-17T18:40:00Z', items: 2, sizes: [{ size: '20x30', qty: 2 }], unsupported: false, reasons: ['zákazník psal mail'], soft: ['zákazník psal mail'] },
  { id: '9003', num: 1614, name: '#1614', customer: 'Eva Malá', city: 'Brno', country: 'CZ', paid_at: '2026-12-17T19:11:00Z', items: 1, sizes: [{ size: '90x135', qty: 1 }], unsupported: true, reasons: [], soft: [] },
  { id: '9004', num: 1615, mail: 'answered', mail_msg: 'm2', name: '#1615', customer: 'Tomáš Černý', city: 'Ostrava', country: 'CZ', paid_at: '2026-12-17T20:30:00Z', items: 1, sizes: [{ size: '60x90', qty: 1 }], unsupported: false, reasons: ['chybí číslo domu'], soft: [] },
  { id: '9005', num: 1616, name: '#1616', customer: 'Mária Kováčová', city: 'Nitra', country: 'SK', paid_at: '2026-12-17T20:40:00Z', items: 1, sizes: [{ size: '60x40', qty: 1 }], unsupported: false, reasons: ['chybí ulice (31, Nitra)'], soft: ['chybí ulice (31, Nitra)'] },
  { id: '9007', num: 1618, name: '#1618', customer: 'Petr Novák', city: 'Brno', country: 'CZ', paid_at: '2026-12-17T20:40:00Z', items: 1, sizes: [{ size: '60x40', qty: 1 }], unsupported: false, reasons: ['adresa k ověření (PSČ neověřeno)'], soft: ['adresa k ověření (PSČ neověřeno)'] },
];
const MGE_ROWS = [
  { id: 'a1', order: '8001', name: '#1598', status: 'submitted', mge_order_id: 'MGE-55120', mge_status: 'Ve výrobě', tracking_number: null, can_cancel: true, items: 1, created_at: '2026-12-18T06:10:00Z', submitted_at: '2026-12-18T06:10:05Z' },
  { id: 'a2', order: '8002', name: '#1601', status: 'submitted', mge_order_id: 'MGE-55121', mge_status: 'Odesláno', tracking_number: '6210098812', tracking_url: null, can_cancel: false, items: 2, created_at: '2026-12-18T06:10:00Z', submitted_at: '2026-12-18T06:10:07Z', shipped_at: '2026-12-18T14:00:00Z' },
  { id: 'a3', order: '8003', name: '#1604', status: 'needs_review', error: 'MGE_RESULT_UNKNOWN', items: 1, created_at: '2026-12-18T06:12:00Z' },
];
export const mgeOverview = () => wait({ config: { enabled: true, dry_run: false, manufacturing: 'STD' }, counts: { submitted: 2, needs_review: 1 }, orders: MGE_ROWS });
export const mgeReady = () => wait(MGE_READY);
export const mgeEnqueue = orders => wait({ queued: orders.length, orders: orders.map(o => ({ order: o, status: 'queued' })) });
export const mgeResolve = () => wait({ ok: true });
export const mgePick = (name, urgent = null, reprint = false) => {
  const n = String(name).replace(/\D/g, '');
  if (n === '1500' && !reprint) return wait({ ok: false, needs_confirm: true, order: '7500', name: '#1500', printed: 'už předáno KvikTisku' });
  if (!MGE_READY.some(x => x.name === '#' + n)) MGE_READY.push({ id: '7' + n, name: '#' + n, num: +n, customer: 'Ručně přidaná', city: 'Praha', country: 'CZ', paid_at: '2026-12-10T10:00:00Z', added_at: new Date().toISOString(), items: 1, sizes: [{ size: '60x40', qty: 1 }], picked: true, urgent: !!urgent, printed: reprint ? 'už předáno KvikTisku' : null, reprint_ok: !!reprint, reasons: [], soft: reprint ? ['dotisk: už předáno KvikTisku'] : [] });
  return wait({ ok: true, name: '#' + n });
};
export const mgeSetUrgent = (order, urgent) => { const x = MGE_READY.find(r => r.id === String(order)); if (x) x.urgent = !!urgent; MGE_READY.sort((a, b) => (b.urgent - a.urgent) || (a.num || 0) - (b.num || 0)); return wait({ ok: true }); };
export const mgeUnpick = order => { const i = MGE_READY.findIndex(r => r.id === String(order)); if (i >= 0) MGE_READY.splice(i, 1); return wait({ ok: true }); };
export const mgeAction = action => wait(action === 'check' ? { ok: true, result: { total_price: 612, currency: 'CZK' } } : action === 'sync' ? { checked: 2, updated: 2 } : { enabled: true, dry_run: false, results: [] });

// Zeď zpětné vazby (ukázka jen na localhostu; videa v _test/, která se necommitují).
const FBW = {
  media: [1, 2, 3, 4].map(i => ({ ref: 'up:m' + i, kind: 'video', bucket: 'feedback-videos', path: i === 2 ? 'v2.mov' : `v${i}.mp4`, ...(i === 3 ? { play: 'v2web.mp4', poster: 'v2.jpg' } : {}), source: i === 3 ? 'mail' : 'upload', name: i === 3 ? 'Monika K.' : null, order: i === 3 ? '#1071' : null, filename: i === 2 ? 'IMG_6738.mov' : `video-${i}.mp4`, at: new Date(Date.now() - i * 36e5).toISOString(), hidden: false, pinned: i === 2 })).concat([['#1071', 'f1.jpg'], ['#1158', 'f2.jpg'], ['#1158', 'f3.jpg'], ['#1422', 'f4.jpg']].map(([o, f], i) => ({ ref: 'att:f' + i, kind: 'image', bucket: 'support-attachments', path: f, source: 'mail', name: o === '#1071' ? 'Monika K.' : o === '#1158' ? 'Hella K.' : 'Irena P.', order: o, at: new Date(Date.now() - (i + 2) * 5e6).toISOString(), hidden: false, pinned: false }))).concat([{ ref: 'link:1', kind: 'link', url: 'https://drive.google.com/file/d/x/view', source: 'mail', name: 'Katarína Š.', order: '#1165', at: new Date(Date.now() - 2e7).toISOString(), hidden: false, pinned: false }]),
  quotes: [
    { ref: 'quote:a@x', kind: 'quote', name: 'Lenka G.', body: 'Obraz dorazil v pořádku a je naprosto nádherný! Manžel byl dojatý, visí u nás v obýváku nad gaučem. Moc děkujeme.', at: new Date(Date.now() - 2e7).toISOString(), consent: 'true', hidden: false, pinned: false, order: '#1188' },
    { ref: 'quote:b@x', kind: 'quote', name: 'Michal C.', body: 'Vypadá to fakt super 👍 jsem max. spokojený.', at: new Date(Date.now() - 5e7).toISOString(), consent: 'true', hidden: false, pinned: false },
    { ref: 'quote:c@x', kind: 'quote', name: 'Jana B.', body: 'Zásilka v pořádku dorazila, balení perfektní a portrét babičky jako královny sklidil úspěch u celé rodiny.', at: new Date(Date.now() - 9e7).toISOString(), consent: 'waiting', hidden: false, pinned: false },
  ],
};
export const feedbackWall = () => wait(structuredClone(FBW));
export const feedbackWallSet = async (ref, patch) => { for (const x of [...FBW.media, ...FBW.quotes]) if (x.ref === ref) { if ('consent' in patch) patch.consent = patch.consent == null ? 'waiting' : String(patch.consent); Object.assign(x, patch); } return { ok: true }; };
export const feedbackUpload = async (file, onProgress) => { for (let p = 0; p <= 1; p += .25) { onProgress?.(p); await new Promise(r => setTimeout(r, 150)); } FBW.media.unshift({ ref: 'up:' + Date.now(), kind: /^image/.test(file.type) ? 'image' : 'video', url: URL.createObjectURL(file), source: 'upload', filename: file.name, at: new Date().toISOString(), hidden: false, pinned: false }); return { ok: true }; };

// Tužka lessons (Naučeno).
let LES = [{ id: 'l1', text: 'Na poděkování odpovídej jen díkem, bez stavu dalších objednávek.', kdo: 'pustay.jakub', kdy: '2026-12-18T02:00:00Z', zdroj: 'chat', aktivni: true }];
export const tuzkaLessons = () => wait(LES.map(l => ({ ...l })));
export const tuzkaLessonAdd = async text => { LES.unshift({ id: 'l' + Date.now(), text, kdo: 'ukazka', kdy: new Date().toISOString(), zdroj: 'atelier', aktivni: true }); return { ok: true }; };
export const tuzkaLessonSet = async (id, on) => { LES = LES.map(l => l.id === id ? { ...l, aktivni: on } : l); return { ok: true }; };

// Týmový chat: ukázková data jen v prohlížeči (localhost).
const CH = { threads: [
  { id: '11111111-1111-4111-8111-111111111111', title: 'Obecné', emoji: '💬', last_at: new Date(Date.now() - 6e5).toISOString() },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Tisk a nová tiskárna', emoji: '🖨️', last_at: new Date(Date.now() - 36e5).toISOString() },
  { id: '33333333-3333-4333-8333-333333333333', title: 'Reklamy', emoji: '📣', last_at: new Date(Date.now() - 864e5).toISOString() },
], msgs: [
  // starší historie Obecné (kvůli oddělovači „Nové zprávy“ a posunu dolů)
  ...Array.from({ length: 24 }, (_, i) => ({ id: i + 1, thread_id: '11111111-1111-4111-8111-111111111111', author: i % 3 ? 'tonda@x' : 'ukazka@studio', name: i % 3 ? 'Tonda' : 'Jakub', mine: !(i % 3), kind: 'text', body: ['Ráno jsem kontroloval várku.', 'Dorazily fotky od zákazníka, dávám do Inboxu.', 'Kreativa s babičkou má nejlepší CTR.', 'Tiskárna potvrdila zítřejší svoz.'][i % 4], created_at: new Date(Date.now() - 2 * 864e5 + i * 6e6).toISOString() })),
  { id: 25, thread_id: '11111111-1111-4111-8111-111111111111', author: 'tonda@x', name: 'Tonda', mine: false, kind: 'text', body: 'Nová kreativa jede, ROAS zatím 3,1.', created_at: new Date(Date.now() - 9e5).toISOString() },
  { id: 26, thread_id: '11111111-1111-4111-8111-111111111111', author: 'tonda@x', name: 'Tonda', mine: false, kind: 'text', body: 'Nechám ji běžet do večera a pak porovnáme.', created_at: new Date(Date.now() - 6e5).toISOString() },
  { id: 27, thread_id: '22222222-2222-4222-8222-222222222222', author: 'vojta@x', name: 'Vojta', mine: false, kind: 'text', body: 'Várka odešla, 42 kusů.', created_at: new Date(Date.now() - 36e5).toISOString() },
], next: 28 };
export const chatThreads = () => wait(CH.threads.map(t => { const m = CH.msgs.filter(x => x.thread_id === t.id).at(-1); return { ...t, last: m ? { author: m.name, email: m.author, mine: !!m.mine, avatar: null, kind: m.kind, body: m.body } : null, unread: t.emoji === '📣' ? 0 : t.emoji === '🖨️' ? 1 : 10 }; }).sort((a, b) => b.last_at.localeCompare(a.last_at)));
export const chatUnread = () => wait(1);
export const chatNew = (title, emoji) => { const t = { id: crypto.randomUUID(), title, emoji, last_at: new Date().toISOString() }; CH.threads.push(t); return wait(t); };
export const chatSet = (id, p) => { const t = CH.threads.find(x => x.id === id); if (p.title) t.title = p.title; if (p.archived) CH.threads.splice(CH.threads.indexOf(t), 1); return wait(t); };
export const chatMessages = (thread, after = 0) => wait(CH.msgs.filter(m => m.thread_id === thread && m.id > after));
export const chatSend = (thread, body, f = {}) => { const m = { id: CH.next++, thread_id: thread, author: 'ukazka@studio', name: 'Jakub', mine: true, kind: f.kind || 'text', body, path: f.path || null, mime: f.mime, duration_s: f.duration, created_at: new Date().toISOString() }; CH.msgs.push(m); CH.threads.find(t => t.id === thread).last_at = m.created_at; return wait({ id: m.id }); };
export const chatHide = id => { CH.msgs = CH.msgs.filter(m => m.id !== id); return wait(null); };
export const chatReads = thread => wait([{ email: 'tonda@x', name: 'Tonda', avatar: null, last_read_id: Math.max(0, ...CH.msgs.filter(m => m.thread_id === thread && m.mine).map(m => m.id)) }, { email: 'vojta@x', name: 'Vojta', avatar: null, last_read_id: 1 }]);
export const chatPhoto = (id, photo) => { const t = CH.threads.find(x => x.id === id); if (t) t.photo = photo || null; return wait({ id }); };
export const chatSearch = q => { const n = String(q || '').toLowerCase(); return wait(n.length < 2 ? [] : CH.msgs.filter(m => (m.body || '').toLowerCase().includes(n)).slice(-40).reverse().map(m => { const t = CH.threads.find(x => x.id === m.thread_id) || {}; return { ...m, thread_title: t.title, thread_emoji: t.emoji, thread_photo: t.photo || null, avatar: null }; })); };
// Ukázkové fotky do zdi médií: barevné plochy jako data: obrázky (bez externích souborů).
const MOCK_PIX = ['#EA653F', '#F2B880', '#7A9E7E', '#B84328', '#E8D5C4', '#5C6B8A', '#D98E73', '#A3B18A', '#C9A227'];
const pix = (i, w = 300, h = 400) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${MOCK_PIX[i % 9]}"/><stop offset="1" stop-color="${MOCK_PIX[(i + 4) % 9]}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w / 2}" cy="${h * 0.42}" r="${w / 5}" fill="rgba(255,255,255,.55)"/><rect x="${w * 0.22}" y="${h * 0.66}" width="${w * 0.56}" height="${h * 0.3}" rx="40" fill="rgba(255,255,255,.4)"/></svg>`);
const MOCK_MEDIA = Array.from({ length: 11 }, (_, i) => ({ id: 900 + i, thread_id: i % 3 ? '11111111-1111-4111-8111-111111111111' : '22222222-2222-4222-8222-222222222222', thread_title: i % 3 ? 'Obecné' : 'Tisk a nová tiskárna', author: i % 2 ? 'tonda@x' : 'vojta@x', name: i % 2 ? 'Tonda' : 'Vojta', mine: false, kind: i === 4 || i === 8 ? 'voice' : i === 10 ? 'file' : 'image', path: 'mock/' + i, duration_s: 7 + i, body: i === 2 ? 'Hotový obraz z tiskárny' : '', created_at: new Date(Date.now() - i * 54e5).toISOString(), avatar: null }));
export const chatMedia = (thread, kind) => wait(MOCK_MEDIA.filter(m => (!thread || m.thread_id === thread) && (!kind || m.kind === kind)));
export const chatTranscript = () => wait(null);
const chatBlobs = new Map();
export const chatUrl = async path => chatBlobs.get(path) || (/^mock\/\d+$/.test(path) ? pix(Number(path.slice(5))) : null);
export const chatUpload = async (thread, blob, ext) => { const path = `${thread}/${crypto.randomUUID()}.${ext}`; chatBlobs.set(path, URL.createObjectURL(blob)); return { path, mime: blob.type, bytes: blob.size }; };
export const chatDictate = async () => { await new Promise(r => setTimeout(r, 900)); return 'Tohle je ukázkový přepis diktování.'; };
export const chatTranscribe = async () => { throw new Error('Přepis hlasovek na serveru zatím není zapnutý.'); };
export const profileGet = () => wait({ me: 'ukazka@studio', team: [{ email: 'ukazka@studio', name: 'Jakub' }, { email: 'vojta@studio', name: 'Vojta' }, { email: 'oliver@studio', name: 'Oliver' }, { email: 'pustay.claude@gmail.com', name: 'Claude' }] });
export const profileSave = () => profileGet();
// Mini zdarma (ukázka): kódy jen v prohlížeči, nic se v Shopify nevytváří.
let MINI = [{ id: 'm1', code: 'VIDEO-7K2QHM4P', kind: 'video', note: '#1045', created_by: 'jakub@ukazka', created_at: new Date(Date.now() - 3600e3).toISOString(), status: 'active', ends_at: new Date(Date.now() + 10 * 864e5).toISOString() }];
export const miniCodes = () => wait(MINI.map(x => ({ ...x })));
export const miniCreate = async (kind, note) => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', code = (kind === 'video' ? 'VIDEO-' : 'OMLUVA-') + Array.from({ length: 8 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
  const x = { id: code, code, kind, note: note || null, created_by: 'ukazka@studio', created_at: new Date().toISOString(), status: 'active', ends_at: new Date(Date.now() + 10 * 864e5).toISOString() };
  MINI.unshift(x); return { ok: true, ...x, link: `https://nechsenakreslit.cz/?nsl_mini=1&kod=${code}` };
};
// Videa ze štítku QR (ukázka)
const QRV = { auto_send_mail: false, enabled: true, stuck: [
  { id: 's1', email: 'karel.dvorak@example.cz', order_name: null, known_order: '#1088', filename: 'IMG_7781.MOV', bytes: 412e6, progress_pct: 63, upload_error: 'NETWORK', created_at: new Date(Date.now() - 3 * 3600e3).toISOString() },
], rows: [
  { id: 'q1', path: 'a.mp4', email: 'jana.novakova@example.cz', order_name: '1045', filename: 'IMG_4512.MOV', mime: 'video/quicktime', bytes: 23e6, status: 'pending', created_at: new Date(Date.now() - 2 * 3600e3).toISOString(), consent_at: new Date(Date.now() - 2 * 3600e3).toISOString(), others: 0, others_approved: 0, known_order: '#1045', url: '' },
  { id: 'q2', path: 'b.mp4', email: 'petr@example.cz', order_name: null, filename: 'video.mp4', mime: 'video/mp4', bytes: 8e6, status: 'approved', created_at: new Date(Date.now() - 26 * 3600e3).toISOString(), consent_at: new Date(Date.now() - 26 * 3600e3).toISOString(), decided_by: 'jakub@ukazka', mini_code: 'VIDEO-7K2QHM4P', mini_link: 'https://nechsenakreslit.cz/pages/mini-zdarma?kod=VIDEO-7K2QHM4P', draft_status: 'pending', others: 0, others_approved: 0, url: '' },
] };
const qrCounts = () => ({ pending: QRV.rows.filter(x => x.status === 'pending').length, approved: QRV.rows.filter(x => x.status === 'approved').length, rejected: QRV.rows.filter(x => x.status === 'rejected').length });
export const qrVideos = () => wait({ ...QRV, counts: qrCounts() });
export const qrVideoStuckClose = async id => { QRV.stuck = QRV.stuck.filter(r => r.id !== id); return { ok: true }; };
export const qrVideoReject = async id => { const x = QRV.rows.find(r => r.id === id); if (x) x.status = 'rejected'; return { ok: true }; };
export const qrVideoReopen = async id => { const x = QRV.rows.find(r => r.id === id); if (x) x.status = 'pending'; return { ok: true }; };
export const qrVideoConfig = async auto => { QRV.auto_send_mail = !!auto; return { ok: true }; };
export const qrVideoApprove = async id => { const x = QRV.rows.find(r => r.id === id); const code = 'VIDEO-UKAZKA12'; Object.assign(x, { status: 'approved', mini_code: code, mini_link: 'https://nechsenakreslit.cz/pages/mini-zdarma?kod=' + code, draft_status: QRV.auto_send_mail ? 'approved' : 'pending' }); return { ok: true, code, draft_status: x.draft_status }; };

// Zálohy témat: ukázka pro audit vzhledu.
const ZAL_NOW = Date.now(), zm = m => new Date(ZAL_NOW - m * 60000).toISOString();
const ZAL = { at: zm(0), last_run_at: zm(3), enabled: true, stored_bytes: 187_000_000, last_result: { errors: [], more: false },
  restores: [{ id: 1, snapshot_id: 3, name: 'Obnoveno: Funnel 2.10 – záloha bez Vánoc (18.12. 15:40)', status: 'done', new_theme_id: 203900000000, requested_at: zm(40), error: null }],
  themes: [
    { theme_id: 1, name: 'Funnel 2.11 – Vánoce do 22.12. + 60×80', role: 'MAIN', gone_at: null, versions: [
      { id: 5, name: 'Funnel 2.11 – Vánoce do 22.12. + 60×80', taken_at: zm(12), files: 612, bytes: 148_000_000 },
      { id: 4, name: 'Funnel 2.11 – Vánoce do 22.12. + 60×80', taken_at: zm(95), files: 611, bytes: 147_900_000 },
      { id: 2, name: 'Funnel 2.7 – bez Vánoc', taken_at: zm(400), files: 605, bytes: 146_000_000 }] },
    { theme_id: 2, name: 'Funnel 2.10 – záloha bez Vánoc', role: 'UNPUBLISHED', gone_at: zm(70), versions: [
      { id: 3, name: 'Funnel 2.10 – záloha bez Vánoc', taken_at: zm(200), files: 608, bytes: 147_000_000 }] },
    { theme_id: 3, name: 'Funnel 2.9 – dárkový list (Claude, 17.12.)', role: 'UNPUBLISHED', gone_at: null, versions: [
      { id: 1, name: 'Funnel 2.9 – dárkový list (Claude, 17.12.)', taken_at: zm(900), files: 598, bytes: 140_000_000 }] },
  ] };
export const themeBackups = () => wait(ZAL);
export const themeRestore = async id => ({ ok: true, id: 2, name: 'Obnoveno: ukázka' });

// Návrhy webu: ukázka pro audit vzhledu.
const NAVRHY = [{ id: 'n1', title: 'Okno „Který portrét chcete na Mini?“', summary: 'Před pokladnou si zákazník sám klepne na portrét, který chce na Mini zdarma. Dnes ho web vybírá za něj.',
  reason: 'Ukázkové zdůvodnění návrhu.', warning: 'Sleva na Mini v Shopify končí 31. 12., web ji slibuje do 31. 1.', due_on: '2026-12-31',
  images: [{ url: '_test/telefon.webp', label: 'Telefon', w: 762, h: 1300 }, { url: '_test/pocitac.webp', label: 'Počítač', w: 1849, h: 1300 }, { url: '_test/maly-telefon.webp', label: 'Malý telefon', w: 732, h: 1300 }],
  options: [{ id: 'a', label: 'Nasadit a prodloužit Mini', text: 'Okno půjde na web a sleva poběží do 31. 1.', recommended: true }, { id: 'b', label: 'Nasadit jen okno', text: 'Sleva skončí 31. 12.' }],
  thread_url: 'https://claude.ai/code', status: 'new', created_at: new Date(Date.now() - 7200000).toISOString() }];
export const webProposals = () => wait(structuredClone({ rows: NAVRHY, pending: NAVRHY.filter(p => p.status === 'new').length }));
export const webProposalDecide = async (id, status, choice) => { Object.assign(NAVRHY.find(p => p.id === id), { status, choice }); return { ok: true }; };

// Kalendář provozu: ukázka pro audit vzhledu.
const KAL = [['MGE', null, null, null, null, 'nevime', false], ['MGE', null, 1, 1, null, 'nejede', false], ['GLS', 'CZ', null, null, [1, 2, 3, 4, 5], 'jede', true], ['GLS', 'CZ', 1, 3, null, 'nejede', true],
  ['GLS', 'CZ', 4, 4, null, 'omezene', true], ['GLS', 'SK', null, null, [1, 2, 3, 4, 5], 'jede', false], ['GLS', 'SK', 1, 2, null, 'nejede', true], ['PPL', 'CZ', null, null, [1, 2, 3, 4, 5], 'jede', true],
  ['PPL', 'SK', null, null, null, 'nevime', false], ['DHL', 'CZ', null, null, null, 'nevime', false], ['DHL', 'SK', null, null, null, 'nevime', false]];
const kalDay = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
let kalRows = KAL.map(([kdo, zeme, a, b, dny, stav, overeno], i) => ({ id: i + 1, kdo, zeme, datum_od: a == null ? null : kalDay(a), datum_do: b == null ? null : kalDay(b), dny, stav, overeno, overeno_dne: overeno ? kalDay(0) : null,
  poznamka: 'Ukázková poznámka.', zdroj: 'Ukázkový zdroj', zdroj_url: overeno ? 'https://gls-group.com/' : null, updated_at: '2026-12-23T00:00:00Z' }));
export const provozKalendar = () => wait({ dnes: kalDay(0), radky: structuredClone(kalRows), dny: [...new Set(KAL.map(k => k[0] + '|' + (k[1] || '')))].flatMap(k => { const [kdo, z] = k.split('|'), zeme = z || null, my = kalRows.filter(r => r.kdo === kdo && r.zeme === zeme);
  return Array.from({ length: 21 }, (_, n) => { const den = kalDay(n), wd = (new Date(den + 'T12:00:00').getDay() + 6) % 7 + 1, r = my.find(x => x.datum_od && x.datum_od <= den && x.datum_do >= den) || my.find(x => !x.datum_od);
    return { kdo, zeme, den, stav: r.datum_od || r.stav === 'nevime' ? r.stav : r.dny.includes(wd) ? 'jede' : 'nejede', overeno: r.overeno, poznamka: r.poznamka, radek: r.id }; }); }) });
export const provozSave = async p => { if (p.id) Object.assign(kalRows.find(r => r.id === p.id), p); else kalRows.push({ ...p, id: Date.now() }); return { ok: true }; };
export const provozRemove = async id => { kalRows = kalRows.filter(r => r.id !== id); return { ok: true }; };
// Address change on an order that is already with GLS (js/adresa-stav.js).
const GLS_TODO = [{ kde: 'GLS', stav: 'dopravce', tiskarna: 'MGE', mge_id: 'MGE0000001', cislo_baliku: '90000000001', lze_zrusit_u_mge: false }];
export const shipState = async n => wait({ zasilky: [], ceka_na_tisk: [], zmena_adresy_zbyva: n === '1151' ? GLS_TODO : [] });
export const addressTodos = async () => wait([{ id: 'adr-1', cislo: '#1151', shopify: 'done', zbyva: GLS_TODO, adresa: { name: 'Jana Ukázková', address1: 'Vzorová 31', city: 'Brno', zip: '602 00', country_code: 'CZ', phone: '777 000 000' } }]);

// Požadavky na vývoj adminu: ukázka pro audit vzhledu.
const devAt = m => new Date(Date.now() - m * 60e3).toISOString();
const DEV_OK = { kod: { ok: true, text: 'Změna je malá a dělá jen to, co má.' }, bezpecnost: { ok: true, text: 'Bez nových přístupů a cizích adres.' }, soukromi: { ok: true, text: 'Neukazuje žádná nová data zákazníků.' } };
const DEV = [
  { id: 6, body: 'V Objednávkách chci filtr na expres.', status: 'building', run_at: devAt(4), updated_at: devAt(4) },
  { id: 5, body: 'Chci si u objednávky uložit vlastní štítek.', title: 'Vlastní štítek u objednávky', summary: 'V detailu objednávky přibylo pole Štítek. Uloží se a vidí ho celý tým.', status: 'ready', preview: true, review: { ...DEV_OK, databaze: { ok: true, text: 'Přidává jednu novou tabulku. Nic nemaže ani nemění.' } }, tests: 'Uložení, smazání, telefon i počítač.', sql: 'create table private.order_labels (order_id text primary key, label text not null);', sql_status: 'pending', flags: ['Přidává novou tabulku v databázi.'], shots: [], run_at: devAt(50), updated_at: devAt(20), pr_number: 2 },
  { id: 4, body: 'Když klinknu na položku v menu na straně, stránka vyskočí nahoru.', title: 'Menu na Kukátku neskáče nahoru', summary: 'Po kliknutí v bočním menu zůstane stránka tam, kde jste byli.', status: 'ready', preview: true, review: DEV_OK, tests: 'Kliknutí na všechny položky, telefon i počítač.', shots: [{ path: 'a', url: '_test/telefon.webp', label: 'Před' }, { path: 'b', url: '_test/maly-telefon.webp', label: 'Po' }], run_at: devAt(90), updated_at: devAt(35), pr_number: 1, build_url: 'https://claude.ai/code', review_url: 'https://claude.ai/code' },
  { id: 3, body: 'Přidej tlačítko, které vrátí zákazníkovi peníze.', title: 'Vrácení peněz z adminu', summary: 'Vratky odsud měnit nejde. Napište to do hlavního chatu, tam se to udělá s vaším souhlasem.', status: 'blocked', updated_at: devAt(300) },
  { id: 2, body: 'Větší písmo v Kalendáři.', title: 'Větší písmo v Kalendáři', summary: 'Dny a poznámky jsou o stupeň větší.', status: 'live', review: DEV_OK, updated_at: devAt(1500) },
].map(r => ({ email: 'ukazka', flags: null, shots: [], ...r }));
export const devRequests = () => wait(structuredClone({ rows: DEV, pending: DEV.filter(r => r.status === 'ready').length }));
export const devRequestAdd = async body => { DEV.unshift({ id: DEV[0].id + 1, body, status: 'new', shots: [], updated_at: devAt(0) }); return DEV[0].id; };
export const devRequestSet = async (id, action, note) => { const r = DEV.find(x => x.id === id); Object.assign(r, action === 'sql_ok' ? { sql_status: 'approved' } : { status: action === 'reject' ? 'rejected' : 'new', note }, { updated_at: devAt(0) }); return r; };
export const devCall = async (action, id) => { const r = DEV.find(x => x.id === id); if (r && action === 'approve') r.status = 'live'; if (r && action === 'revert') r.status = 'reverted'; return { ok: true }; };
