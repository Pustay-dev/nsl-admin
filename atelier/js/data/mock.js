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
export const inbox = () => wait(INBOX.map(({ text, odpoved, uvaha, ...m }) => m));
export const message = id => wait(messageDetail(id));
// QC queue in the shape of RPC admin_orders_with_fulfilment (one row per portrait). Read-only in mock mode.
const MAT = ['canvas', 'poster', 'canvas'], SIZE = ['30x40', '40x60', '20x30'];
export const items = async () => wait(ORDERS.flatMap(o => Array.from({ length: o.polozek }, (_, k) => ({ id: `00000000-0000-4000-9000-${o.id.slice(-4)}0000000${k}`, shopify_order_id: o.id, order_name: o.cislo,
  customer_name: 'Ukázkový zákazník', at: o.vytvoreno, production: o.stavy[k] || o.stavy[0], qc: 'pending', payment: 'paid', test: false, hold: o.hold ? o.duvod : null, has_file: true, revision: 1,
  code: 10000 + (Number(o.id.slice(-3)) % 900) * 3 + k, material: MAT[k % 3], size: SIZE[(Number(o.id.slice(-2)) + k) % 3], qty: 1, style: 'royal-portrait', thumb: null, tracking: null, edit_note: o.uprava && !k ? 'Změnit barvu očí na modrou.' : null }))));
export const printUrl = async () => null;
export const signed = async () => null;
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
export const urgentSave = async (id, order, note, done, del = false) => {
  const now = new Date().toISOString(), me = 'ukazka@studio';
  if (id == null) { const n = String(order).replace(/\s+/g, ''); const u = { id: Date.now(), order_name: /^\d+$/.test(n) ? '#' + n : n, note: note || '', done: false, created_by: me, created_at: now, updated_by: me, updated_at: now, done_by: null, done_at: null }; URG.unshift(u); return u; }
  URG = URG.flatMap(u => String(u.id) !== String(id) ? [u] : del ? [] : [{ ...u, note: note ?? u.note, done: done ?? u.done, done_by: done ? me : done === false ? null : u.done_by, done_at: done ? now : done === false ? null : u.done_at, updated_by: me, updated_at: now }]);
  return {};
};

// Zeď zpětné vazby (ukázka jen na localhostu; videa v _test/, která se necommitují).
const FBW = {
  media: [1, 2, 3, 4].map(i => ({ ref: 'up:m' + i, kind: 'video', url: `_test/v${i}.mp4`, source: i === 3 ? 'mail' : 'upload', name: i === 3 ? 'Monika K.' : null, filename: `video-${i}.mp4`, at: new Date(Date.now() - i * 36e5).toISOString(), hidden: false, pinned: i === 2 })),
  quotes: [
    { ref: 'quote:a@x', kind: 'quote', name: 'Lenka G.', body: 'Obraz dorazil v pořádku a je naprosto nádherný! Manžel byl dojatý, visí u nás v obýváku nad gaučem. Moc děkujeme.', at: new Date(Date.now() - 2e7).toISOString(), consent: 'true', hidden: false, pinned: false, order: '#1188' },
    { ref: 'quote:b@x', kind: 'quote', name: 'Michal C.', body: 'Vypadá to fakt super 👍 jsem max. spokojený.', at: new Date(Date.now() - 5e7).toISOString(), consent: 'true', hidden: false, pinned: false },
    { ref: 'quote:c@x', kind: 'quote', name: 'Jana B.', body: 'Zásilka v pořádku dorazila, balení perfektní a portrét babičky jako královny sklidil úspěch u celé rodiny.', at: new Date(Date.now() - 9e7).toISOString(), consent: 'waiting', hidden: false, pinned: false },
  ],
};
export const feedbackWall = () => wait(structuredClone(FBW));
export const feedbackWallSet = async (ref, patch) => { for (const x of [...FBW.media, ...FBW.quotes]) if (x.ref === ref) { if ('consent' in patch) patch.consent = patch.consent == null ? 'waiting' : String(patch.consent); Object.assign(x, patch); } return { ok: true }; };
export const feedbackUpload = async (file, onProgress) => { for (let p = 0; p <= 1; p += .25) { onProgress?.(p); await new Promise(r => setTimeout(r, 150)); } FBW.media.unshift({ ref: 'up:' + Date.now(), kind: /^image/.test(file.type) ? 'image' : 'video', url: URL.createObjectURL(file), source: 'upload', filename: file.name, at: new Date().toISOString(), hidden: false, pinned: false }); return { ok: true }; };
