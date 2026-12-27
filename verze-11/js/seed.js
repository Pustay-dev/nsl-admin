// Deterministic sample data, relative to "today". Realistic for a small Czech portrait shop in the Christmas rush.
import { startOfDay, dayKey, DAY } from './format.js';

function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const TEAM = [
  { id: 'jakub', name: 'Jakub', role: 'Technika a provoz', tone: 'lilac' },
  { id: 'oliver', name: 'Oliver', role: 'Marketing', tone: 'mint' },
  { id: 'ema', name: 'Ema', role: 'Výroba a expedice', tone: 'peach' },
];
export const ME = 'jakub';

export const PRODUCTS = [
  { id: 'platno-30', name: 'Plátno 30 × 40', price: 1490, cost: 410 },
  { id: 'platno-40', name: 'Plátno 40 × 50', price: 1890, cost: 520 },
  { id: 'tisk-a4', name: 'Fine art tisk A4', price: 890, cost: 180 },
  { id: 'ram-30', name: 'V rámu 30 × 40', price: 2290, cost: 690 },
];
export const SHIPPING_COST = 79;
export const AI_UNIT = 2.9; // Kč per generated portrait

const STYLES = [
  { id: 'akvarel', name: 'Akvarel', desc: 'Měkké přechody a papírová textura. Nejčastější dárek pro babičky.', status: 'live', since: 64 },
  { id: 'pastel', name: 'Pastel', desc: 'Jemné barvy a kulaté tvary. Sluší dětem i párům.', status: 'live', since: 58 },
  { id: 'linie', name: 'Linka', desc: 'Jednou čarou na krémovém papíře. Minimalistické a elegantní.', status: 'live', since: 41 },
  { id: 'pop', name: 'Pop art', desc: 'Sytá žlutá, růžová a rastr. Pro odvážné dárky.', status: 'live', since: 33 },
  { id: 'komiks', name: 'Komiks', desc: 'Silné obrysy a výbuch v pozadí. Oblíbené u mazlíčků.', status: 'live', since: 21 },
  { id: 'olej', name: 'Olejomalba', desc: 'Teplé tóny a hloubka starých mistrů. Pozastaveno kvůli kvalitě rukou.', status: 'paused', since: 12 },
];

const F = ['Jana', 'Petra', 'Lucie', 'Kateřina', 'Tereza', 'Veronika', 'Markéta', 'Eva', 'Hana', 'Barbora', 'Michaela', 'Zuzana', 'Klára', 'Alena', 'Monika', 'Simona', 'Lenka', 'Adéla', 'Martina', 'Ivana'];
const M = ['Petr', 'Tomáš', 'Martin', 'Jakub', 'Jan', 'Lukáš', 'Ondřej', 'David', 'Michal', 'Pavel', 'Filip', 'Vojtěch', 'Marek', 'Josef', 'Radek', 'Adam'];
const LAST = [['Novák', 'Nováková'], ['Svoboda', 'Svobodová'], ['Dvořák', 'Dvořáková'], ['Černý', 'Černá'], ['Procházka', 'Procházková'], ['Kučera', 'Kučerová'], ['Veselý', 'Veselá'], ['Horák', 'Horáková'], ['Němec', 'Němcová'], ['Pokorný', 'Pokorná'], ['Marek', 'Marková'], ['Pospíšil', 'Pospíšilová'], ['Hájek', 'Hájková'], ['Král', 'Králová'], ['Jelínek', 'Jelínková'], ['Růžička', 'Růžičková'], ['Beneš', 'Benešová'], ['Fiala', 'Fialová'], ['Sedláček', 'Sedláčková'], ['Doležal', 'Doležalová'], ['Zeman', 'Zemanová'], ['Kolář', 'Kolářová'], ['Navrátil', 'Navrátilová'], ['Čermák', 'Čermáková']];
const CITY = ['Praha', 'Brno', 'Ostrava', 'Plzeň', 'Olomouc', 'Liberec', 'České Budějovice', 'Hradec Králové', 'Pardubice', 'Zlín', 'Jihlava', 'Kladno', 'Opava', 'Tábor', 'Písek', 'Kolín'];
const SUBJECT = [
  ['Babička', 'person'], ['Děda', 'person'], ['Maminka', 'person'], ['Tatínek', 'person'], ['Manžel', 'person'], ['Manželka', 'person'],
  ['Dcera', 'person'], ['Syn', 'person'], ['Rodiče', 'couple'], ['Pes Bady', 'dog'], ['Fenka Bella', 'dog'], ['Kocour Mourek', 'cat'],
  ['Kamarádka', 'person'], ['Sestra', 'person'], ['Prarodiče', 'couple'], ['Pes Max', 'dog'], ['Kočka Líza', 'cat'],
];
const PET_NOTES = ['', '', 'Má jedno ucho sklopené, prosím zachovat.', 'Bílá skvrna na čumáku je důležitá.', '', 'Klidně s obojkem, nosí ho pořád.', ''];
const SKIN = ['#F7D7C4', '#EEC1A2', '#D9A27E', '#B97A57', '#8D5A3C'];
const HAIR = ['#2B1E1A', '#5A3A28', '#8A5A35', '#C9A06A', '#E3D3B5', '#B9B4B0', '#7A2E1F'];
const CLOTH = ['#7C6CF2', '#5FB49C', '#F08A6C', '#3E5C99', '#E7B84F', '#C76D9A', '#4D8FCB'];
const FUR = ['#C68A4E', '#8B5E3C', '#E8D7BF', '#3A302C', '#D9A066', '#9A9A9A'];
const NOTES = ['', '', '', 'Prosím bez brýlí, nosí je jen na čtení.', 'Je to dárek k 80. narozeninám.', 'Prosím zachovat pihy.', 'Pozadí klidně světlejší.', '', 'Prosím zvýraznit úsměv.', 'Spěchá, předáváme 20. 12.', ''];

export function seed(now = Date.now()) {
  const r = rng(20261206);
  const pick = a => a[Math.floor(r() * a.length)];
  const today = startOfDay(now);
  const at = (daysBack, minutes) => today - daysBack * DAY + minutes * 6e4;

  const customers = [];
  function customer() {
    if (customers.length > 12 && r() < 0.12) return pick(customers);
    const fem = r() < 0.72, last = pick(LAST), first = fem ? pick(F) : pick(M);
    const name = first + ' ' + last[fem ? 1 : 0];
    const slug = (first + '.' + last[fem ? 1 : 0]).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const c = { id: 'c' + (customers.length + 1), name, email: slug + '@example.cz', city: pick(CITY), since: 0, note: '' };
    customers.push(c);
    return c;
  }

  function subject() {
    const [label, kind] = pick(SUBJECT);
    const base = { kind, label, skin: pick(SKIN), hair: pick(HAIR), cloth: pick(CLOTH), hairStyle: pick(['short', 'long', 'bun', 'curly', 'short', 'long']), glasses: r() < 0.22, beard: false, fur: pick(FUR) };
    if (/Děda|Tatínek|Manžel$|Syn/.test(label)) { base.hairStyle = pick(['short', 'bald', 'short']); base.beard = r() < 0.35; }
    if (/Babička|Děda|Prarodiče/.test(label)) base.hair = pick(['#B9B4B0', '#E3D3B5', '#9D9893']);
    if (kind === 'couple') base.partner = { skin: pick(SKIN), hair: base.hair, cloth: pick(CLOTH), hairStyle: pick(['short', 'bald']), beard: r() < 0.4, glasses: r() < 0.3 };
    return base;
  }

  const orders = [], gens = {}, adSpend = {};
  let num = 3418;
  const liveStyles = STYLES.filter(s => s.status === 'live').map(s => s.id);
  for (let d = 29; d >= 0; d--) {
    const ramp = (29 - d) / 29; // more orders closer to Christmas
    let n = Math.round(4 + ramp * 4 + r() * 3);
    if (d === 0) n = 7; // today so far (by ~9:40)
    const dk = dayKey(at(d, 0));
    for (let k = 0; k < n; k++) {
      const minutes = d === 0 ? 20 + Math.floor((k + r()) * (540 / n)) : 7 * 60 + Math.floor(r() * 15 * 60);
      const p = PRODUCTS[r() < 0.45 ? 0 : r() < 0.55 ? 1 : r() < 0.6 ? 3 : 2];
      const style = d > 12 && r() < 0.12 ? 'olej' : pick(liveStyles);
      const c = customer();
      const o = { id: 'NK-' + (++num), customerId: c.id, productId: p.id, total: p.price, style, subject: subject(), note: '', paidAt: at(d, minutes), status: 'doruceno', events: [] };
      o.note = pick(o.subject.kind === 'dog' || o.subject.kind === 'cat' ? PET_NOTES : NOTES);
      o.events.push({ t: o.paidAt, k: 'paid', text: 'Zaplaceno kartou' });
      orders.push(o);
    }
    gens[dk] = d === 0 ? 7 * 9 + 11 : Math.round(n * 9 + 18 + r() * 24);
    adSpend[dk] = d === 0 ? 640 : Math.round((1250 + ramp * 600 + r() * 380) / 10) * 10;
  }
  orders.sort((a, b) => b.paidAt - a.paidAt);
  orders.forEach((o, i) => { o.id = 'NK-' + (3419 + orders.length - 1 - i); }); // numbers follow payment time

  // statuses by age: paid → reviewed same day → next morning's batch to print (7:05) → shipped the day after (9:05) → delivered ~1.6 days later
  const batchId = t => 'V' + dayKey(t).slice(5).replace('-', '');
  const batchMap = new Map();
  for (const o of orders) {
    const a = Math.round((today - startOfDay(o.paidAt)) / DAY);
    if (a === 0) { o.status = 'kontrola'; continue; }
    o.events.push({ t: o.paidAt + 50 * 6e4, k: 'review', text: 'Portrét schválen v kontrole' });
    const sentAt = startOfDay(o.paidAt) + DAY + (7 * 60 + 5) * 6e4;
    o.batchId = batchId(sentAt); o.status = 'tisk';
    o.events.push({ t: sentAt, k: 'print', text: 'Odesláno do tisku ve várce ' + o.batchId });
    if (!batchMap.has(o.batchId)) batchMap.set(o.batchId, { id: o.batchId, sentAt, orderIds: [], by: 'ema' });
    batchMap.get(o.batchId).orderIds.push(o.id);
    const shipAt = sentAt + DAY + 2 * 36e5;
    if (shipAt > now) continue;
    o.tracking = 'Z' + String(4800000 + Math.floor(r() * 99999));
    o.events.push({ t: shipAt, k: 'ship', text: 'Předáno Zásilkovně · ' + o.tracking });
    o.status = 'odeslano';
    const doneAt = shipAt + Math.round(1.6 * DAY);
    if (doneAt > now) continue;
    o.events.push({ t: doneAt, k: 'done', text: 'Doručeno na výdejní místo' });
    o.status = 'doruceno';
  }
  const batches = [...batchMap.values()].sort((x, y) => y.sentAt - x.sentAt);
  // one portrait from yesterday was returned for rework (customer wants glasses kept)
  const back = orders.find(o => o.status === 'tisk' && o.subject.kind === 'person');
  if (back) {
    back.status = 'uprava'; Object.assign(back.subject, { label: 'Babička', glasses: true, beard: false, hairStyle: 'bun', hair: '#B9B4B0' }); back.batchId = null; back.note = 'Babička nosí brýle pořád, prosím nechat.';
    back.returnReason = 'Chybí brýle, které zákaznice chtěla zachovat';
    back.events = back.events.filter(e => e.k === 'paid');
    back.events.push({ t: back.paidAt + 3 * 36e5, k: 'return', text: 'Vráceno k úpravě: ' + back.returnReason });
    for (const bt of batches) bt.orderIds = bt.orderIds.filter(id => id !== back.id);
  }
  for (const c of customers) {
    const mine = orders.filter(o => o.customerId === c.id);
    c.since = Math.min(...mine.map(o => o.paidAt));
  }

  const today0 = orders.filter(o => o.status === 'kontrola');
  const cust = id => customers.find(c => c.id === id);
  const fem = o => /á$/.test(cust(o.customerId).name); // Czech surnames: -ová / -á
  const g = (o, f, m) => (fem(o) ? f : m);
  const th = (id, o, status, msgs) => ({ id, customerId: o.customerId, orderId: o.id, status, subject: msgs.subject, messages: msgs.list.map(([from, mins, text]) => ({ from, t: at(mins[0], mins[1]), text })) });
  const delivered = orders.filter(o => o.status === 'doruceno');
  const shipped = orders.filter(o => o.status === 'odeslano');
  const threads = [
    th('t1', today0[1], 'nove', { subject: 'Stihnete to do Vánoc?', list: [['customer', [0, 8 * 60 + 52], 'Dobrý den, dnes ráno ' + g(today0[1], 'jsem objednala', 'jsem objednal') + ' portrét jako dárek. Stihnete ho doručit do 20. prosince? Předáváme dřív, protože odjíždíme na hory. Děkuji, ' + cust(today0[1].customerId).name.split(' ')[0]]] }),
    th('t2', today0[3], 'nove', { subject: 'Změna rozměru na 40 × 50', list: [['customer', [0, 7 * 60 + 31], 'Ahoj, omylem ' + g(today0[3], 'jsem objednala', 'jsem objednal') + ' menší plátno. Šlo by to změnit na 40 × 50 a doplatit rozdíl? Díky moc.']] }),
    ...(back ? [th('t3', back, 'nove', { subject: 'Na portrétu chybí brýle', list: [
      ['customer', [1, 18 * 60 + 2], 'Dobrý den, v náhledu ' + g(back, 'jsem viděla', 'jsem viděl') + ', že babička nemá brýle. Ona je ale nosí pořád, bez nich by to nebyla ona. Dá se to opravit?'],
      ['team', [1, 18 * 60 + 40], 'Dobrý den, děkujeme za upozornění. Portrét jsme vrátili k úpravě a brýle doplníme. Nový náhled pošleme do zítřka.'],
      ['customer', [1, 21 * 60 + 10], 'Super, moc děkuji! A půjde to pořád do Vánoc?'],
    ] })] : []),
    th('t4', shipped[0], 'odpovezeno', { subject: 'Kdy přijde balík?', list: [['customer', [1, 10 * 60 + 15], 'Dobrý den, kdy mi přijde balíček? Ještě nemám SMS ze Zásilkovny.'], ['team', [1, 11 * 60 + 2], 'Dobrý den, balík je na cestě (číslo ' + shipped[0].tracking + '). Na výdejním místě by měl být zítra, SMS přijde ráno.']] }),
    th('t5', delivered[2], 'vyrizeno', { subject: 'Děkujeme!', list: [['customer', [3, 19 * 60 + 40], 'Jen ' + g(delivered[2], 'jsem chtěla', 'jsem chtěl') + ' poděkovat. Babička se rozplakala dojetím, visí jí to nad gaučem. Objednám ještě jeden pro sestru.'], ['team', [3, 20 * 60 + 5], 'To je nejhezčí zpráva dne, děkujeme! ' + g(delivered[2], 'Kdybyste chtěla', 'Kdybyste chtěl') + ' stejný styl, napište a pošleme slevový kód.']] }),
    th('t6', delivered[5], 'vyrizeno', { subject: 'Faktura na firmu', list: [['customer', [5, 9 * 60 + 12], 'Prosím o fakturu na firmu, IČO 27074358.'], ['team', [5, 10 * 60 + 30], 'Hotovo, faktura vám přišla do e-mailu. Hezký den!']] }),
    th('t7', shipped[1] || delivered[7], 'odpovezeno', { subject: 'Lze přidat věnování?', list: [['customer', [2, 14 * 60], 'Dá se na zadní stranu plátna připsat krátké věnování?'], ['team', [2, 14 * 60 + 25], 'Tentokrát už je plátno vytištěné, ale přibalili jsme kartičku, na kterou můžete věnování napsat sami.']] }),
    th('t8', delivered[9], 'vyrizeno', { subject: 'Poškozený rám', list: [['customer', [6, 16 * 60 + 5], 'Rám přišel s prasklým rohem. Posílám fotku.'], ['team', [6, 16 * 60 + 40], 'Moc nás to mrzí. Nový rám odešel dnes, starý si nechte nebo vyhoďte.'], ['customer', [4, 12 * 60], 'Přišel, vše v pořádku, díky za rychlost.']] }),
  ];

  const services = [
    { id: 'web', name: 'Web a obchod', icon: 'globe', status: 'ok', latency: 412, note: 'Obchod odpovídá normálně.', lastCheck: at(0, 9 * 60 + 36) },
    { id: 'generator', name: 'Generátor portrétů', icon: 'spark', status: 'ok', latency: 21400, note: 'Fronta prázdná, průměr 21 s na portrét.', lastCheck: at(0, 9 * 60 + 38) },
    { id: 'db', name: 'Databáze', icon: 'db', status: 'ok', latency: 38, note: 'Bez chyb za posledních 24 hodin.', lastCheck: at(0, 9 * 60 + 36) },
    { id: 'platby', name: 'Platby', icon: 'card', status: 'ok', latency: 260, note: 'Poslední platba prošla v ' + '9:12.', lastCheck: at(0, 9 * 60 + 30) },
    { id: 'tisk', name: 'Tiskárna', icon: 'printer', status: 'ok', latency: 0, note: 'Ranní várka vytištěna, balíky čekají na předání.', lastCheck: at(0, 9 * 60 + 10) },
    { id: 'doprava', name: 'Zásilkovna', icon: 'truck', status: 'warn', latency: 690, note: 'Zpožděný svoz v Praze: dnešní balíky odjedou až zítra ráno.', lastCheck: at(0, 9 * 60 + 25) },
    { id: 'emaily', name: 'E-maily a follow-up', icon: 'mail', status: 'ok', latency: 180, note: 'Ranní follow-up odeslán 14 zákazníkům.', lastCheck: at(0, 8 * 60) },
  ];
  const incidents = [
    { id: 'i1', service: 'doprava', level: 'warn', title: 'Zpožděný svoz v Praze', started: at(0, 8 * 60 + 20), resolved: null, text: 'Zásilkovna hlásí výpadek svozu na depu Praha-Zličín. Dnešní balíky odjedou zítra ráno, zákazníky stačí upozornit u spěchajících objednávek.' },
    { id: 'i2', service: 'generator', level: 'bad', title: 'Výpadek AI generátoru', started: at(4, 13 * 60 + 5), resolved: at(4, 13 * 60 + 47), text: 'Poskytovatel AI vracel chyby 42 minut. Fronta se po obnovení dopočítala sama, žádná objednávka nepropadla.' },
    { id: 'i3', service: 'web', level: 'warn', title: 'Pomalé načítání obchodu', started: at(9, 20 * 60 + 10), resolved: at(9, 20 * 60 + 35), text: 'Špička po spuštění reklamy, odezva až 2,8 s. Vyřešeno samo po odeznění návalu.' },
    { id: 'i4', service: 'emaily', level: 'warn', title: 'Follow-up se neodeslal', started: at(15, 8 * 60), resolved: at(15, 10 * 60 + 15), text: 'Vypršel token e-mailové služby. Po obnovení se odeslalo 11 čekajících e-mailů.' },
  ];

  const tasks = [
    { id: 'k1', title: 'Zkontrolovat dnešní várku', who: ['jakub', 'ema'], pinned: true, done: false },
    { id: 'k2', title: 'Spustit kampaň „Poslední termín do Vánoc“', who: ['oliver'], pinned: false, done: false },
    { id: 'k3', title: 'Objednat plátna 40 × 50 do zásoby', who: ['ema'], pinned: false, done: false },
    { id: 'k4', title: 'Odpovědět na dotazy v Inboxu', who: ['jakub'], pinned: false, done: false },
    { id: 'k5', title: 'Vyfotit 3 hotové portréty na Instagram', who: ['oliver', 'ema'], pinned: false, done: true },
  ];

  return {
    v: 1, seedDay: dayKey(now), base: now,
    styles: STYLES.map(s => ({ ...s })), customers, orders, threads, services, incidents, adSpend, gens, tasks, batches,
    checks: [{ t: at(0, 9 * 60 + 36), ok: 6, warn: 1, bad: 0, by: 'auto' }],
    review: null, // in-progress review session
  };
}
