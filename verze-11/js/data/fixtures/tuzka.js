// Ukázková data pro výrobu a podporu ve stejném tvaru, jaký vrací živé dotazy (artifact.js).
// Souhrnná čísla jsou snímek z 6. 12. 2026; objednávky, jména a zprávy jsou vymyšlené.
const T0 = Date.parse('2026-12-06T06:48:00Z'), H = 36e5;
const iso = h => new Date(T0 - h * H).toISOString();

export const OVERVIEW = {
  at: iso(0), holdy: 16, gls_k_parovani: 0, shopify_sync_chyby: 0,
  vyroba: { blocked: 5, fulfilled: 111, submitted: 249, awaiting_qc: 119, ready_to_print: 4 },
  bez_gls: { polozek: 248, objednavek: 126, nejstarsi: '2026-11-26T12:53:05Z', starsi_5_dni: 35 },
  podpora: { ignored: 19, answered: 43, needs_review: 1, awaiting_approval: 3 },
  qc_nejstarsi: '2026-12-02T18:04:57Z', qc_po_dnech: [{ den: '2026-12-02', n: 1 }, { den: '2026-12-04', n: 47 }, { den: '2026-12-05', n: 69 }, { den: '2026-12-06', n: 2 }],
  posledni_predani: '2026-12-04T06:13:11Z', posledni_gls: '2026-12-03T15:15:27Z',
  dnes: { objednavek: 7, objednavek_vcera: 27, portretu: 675, portretu_vcera: 2010, gen_24h: { hotovo: 2033, selhalo: 7 } },
  zaseknute: [
    { id: '9001022', cislo: '#1022', stav: 'blocked', qc: 'rejected', duvod: 'REFUND_REVIEW_REQUIRED', od: '2026-11-27T13:21:51Z', n: 1 },
    { id: '9001085', cislo: '#1085', stav: 'ready_to_print', qc: 'approved', duvod: null, od: '2026-12-01T14:41:34Z', n: 1 },
    { id: '9001208', cislo: '#1208', stav: 'ready_to_print', qc: 'approved', duvod: null, od: '2026-12-04T06:00:28Z', n: 2 },
    { id: '9001223', cislo: '#1223', stav: 'blocked', qc: 'pending', duvod: 'PRINT_INPUT_INVALID', od: '2026-12-04T13:38:48Z', n: 1 },
    { id: '9001259', cislo: '#1259', stav: 'blocked', qc: 'pending', duvod: 'PRINT_INPUT_INVALID', od: '2026-12-05T18:34:45Z', n: 2 },
  ],
  koncepty: [
    { id: '00000000-0000-4000-8000-000000000001', predmet: 'Doplnění telefonního čísla k objednávce #1151', kategorie: 'order_status', jistota: 1, stav: 'pending', od: iso(23), objednavka: '#1151', akce: null },
    { id: '00000000-0000-4000-8000-000000000002', predmet: 'Možnost úpravy královského dvojportrétu', kategorie: 'question', jistota: 0.95, stav: 'pending', od: iso(17), objednavka: null, akce: null },
    { id: '00000000-0000-4000-8000-000000000003', predmet: 'Změna barvy očí u portrétu, objednávka #1260', kategorie: 'change_request', jistota: 1, stav: 'pending', od: iso(11), objednavka: '#1260', akce: null },
  ],
  aktivita: [
    { kdy: iso(1), typ: 'vyroba', co: 'register_file', kdo: 'n8n verified print preparation', n: 2 },
    { kdy: iso(9), typ: 'vyroba', co: 'register_file', kdo: 'n8n verified print preparation', n: 15 },
    { kdy: iso(17), typ: 'podpora', co: 'odpoved_schvalena', kdo: 'jakub', n: 1 },
    { kdy: iso(19), typ: 'vyroba', co: 'register_file', kdo: 'n8n verified print preparation', n: 10 },
    { kdy: iso(33), typ: 'podpora', co: 'odpoved_schvalena', kdo: 'jakub', n: 3 },
    { kdy: iso(49), typ: 'vyroba', co: 'record_submission', kdo: 'n8n KvikTisk po kontrole', n: 38 },
    { kdy: iso(68), typ: 'podpora', co: 'odpoved_auto', kdo: 'Tužka', n: 2 },
  ],
};

const SPEC = [['canvas', '20x30'], ['canvas', '40x60'], ['canvas', '60x40'], ['poster', '30x40'], ['canvas', '60x90']];
const mk = (n, h, stavy, x = {}) => ({ id: '900' + n, cislo: '#' + n, vytvoreno: iso(h), polozek: x.polozek || 1, stavy, platby: x.platby || ['paid'], hold: !!x.hold, duvod: x.duvod || null,
  s_gls: stavy.includes('fulfilled') ? (x.polozek || 1) : 0, predano: stavy.some(s => s === 'submitted' || s === 'fulfilled') ? iso(Math.max(1, h - 20)) : null, zmeneno: iso(Math.max(0, h - 21)), uprava: !!x.uprava, zeme: x.zeme || 'CZ' });
export const ORDERS = [
  mk(1266, 2, ['awaiting_qc']), mk(1265, 4, ['awaiting_qc'], { polozek: 2 }), mk(1264, 9, ['awaiting_qc']), mk(1263, 12, ['awaiting_qc'], { uprava: true }), mk(1262, 13, ['awaiting_qc']),
  mk(1261, 14, ['awaiting_qc'], { zeme: 'SK' }), mk(1260, 15, ['awaiting_qc'], { uprava: true }), mk(1259, 12, ['blocked'], { polozek: 2, hold: true, duvod: 'PRINT_INPUT_INVALID' }),
  mk(1251, 22, ['awaiting_qc'], { polozek: 3 }), mk(1244, 30, ['awaiting_qc']), mk(1240, 36, ['awaiting_qc', 'submitted'], { polozek: 2 }), mk(1223, 41, ['blocked'], { hold: true, duvod: 'PRINT_INPUT_INVALID' }),
  mk(1208, 49, ['ready_to_print'], { polozek: 2 }), mk(1201, 55, ['submitted']), mk(1196, 58, ['submitted'], { polozek: 2 }), mk(1188, 66, ['submitted']), mk(1151, 80, ['submitted']),
  mk(1128, 90, ['ready_to_print']), mk(1117, 100, ['submitted']), mk(1102, 112, ['fulfilled']), mk(1099, 118, ['fulfilled'], { polozek: 2 }), mk(1085, 122, ['ready_to_print']),
  mk(1071, 150, ['submitted']), mk(1050, 170, ['submitted'], { polozek: 2 }), mk(1034, 200, ['submitted']), mk(1022, 236, ['blocked'], { hold: true, duvod: 'REFUND_REVIEW_REQUIRED' }),
  mk(1019, 240, ['submitted'], { polozek: 2 }), mk(1017, 246, ['submitted'], { polozek: 2 }), mk(1016, 250, ['submitted'], { polozek: 2 }),
];
const ACT = { awaiting_qc: ['register_file'], blocked: [], ready_to_print: ['register_file', 'approve_file'], submitted: ['register_file', 'approve_file', 'record_submission'], fulfilled: ['register_file', 'approve_file', 'record_submission', 'mark_dispatched'] };
const WHO = { register_file: 'n8n verified print preparation', approve_file: 'jakub', record_submission: 'n8n KvikTisk po kontrole', mark_dispatched: 'supplier-tracking' };
export function orderDetail(key) {
  const o = ORDERS.find(x => x.id === String(key) || x.cislo === '#' + key); if (!o) return { objednavka: null, polozky: null, historie: null, hold_shopify: null, shopify_sync: null, zpravy: null };
  const t = Date.parse(o.vytvoreno), n = Number(o.cislo.slice(1)), main = o.stavy[0];
  return {
    objednavka: { cislo: o.cislo, shopify_id: o.id, jmeno: 'Ukázkový zákazník', mesto: ['Praha', 'Brno', 'Olomouc', 'Plzeň'][n % 4], zeme: o.zeme, doprava: 'GLS na adresu', poznamka_zakaznika: o.uprava ? 'Prosím o světlejší pozadí.' : null, vytvoreno: o.vytvoreno, email: 'zakaznik@example.com', relace: ['11111111-1111-4111-8111-111111111111'] },
    polozky: Array.from({ length: o.polozek }, (_, k) => { const [material, rozmer_cm] = SPEC[(n + k) % SPEC.length], stav = o.stavy[k] || main;
      return { item: `00000000-0000-4000-9000-${String(n * 10 + k).padStart(12, '0')}`, stav, qc: stav === 'awaiting_qc' || stav === 'blocked' ? 'pending' : 'approved', platba: 'paid', hold: o.hold, duvod: o.duvod, pozadavek_na_upravu: o.uprava && !k ? 'Změnit barvu očí na modrou.' : null, material, rozmer_cm, original_px: '1024x1536', revize: 1, tiskovy_soubor: stav !== 'blocked', predano_tiskarne: o.predano, gls: stav === 'fulfilled' ? '9005' + n + k : null, vytvoreno: o.vytvoreno }; }),
    historie: (ACT[main] || []).map((co, i) => ({ kdy: new Date(t + (i * 6 + 0.1) * H).toISOString(), co, kdo: WHO[co] })),
    hold_shopify: o.duvod === 'REFUND_REVIEW_REQUIRED' ? { aktivni: true, zruseno: false, refund: true, od: o.zmeneno } : null,
    shopify_sync: main === 'fulfilled' ? [{ akce: 'fulfil', stav: 'done', chyba: null, kdy: o.zmeneno }] : null,
    zpravy: INBOX.filter(m => m.objednavka === o.cislo).map(m => ({ id: m.id, kdy: m.kdy, smer: 'in', predmet: m.predmet, stav: m.stav })),
  };
}

const msg = (k, h, od, predmet, stav, objednavka, koncept, text, odpoved, uvaha) => ({ id: `00000000-0000-4000-8000-00000000000${k}`, kdy: iso(h), od, predmet, uryvek: text.slice(0, 150), stav, objednavka, koncept, text, odpoved, uvaha });
const K = (stav, kategorie, jistota, auto = false, akce = null) => ({ stav, kategorie, jistota, auto, akce });
export const INBOX = [
  msg(3, 11, 'Petra N.', 'Změna barvy očí u portrétu, objednávka #1260', 'awaiting_approval', '#1260', K('pending', 'change_request', 1), 'Dobrý den, na portrétu má manžel hnědé oči, ale má je modré. Šlo by to ještě před tiskem opravit? Děkuji.', 'Dobrý den,\nděkujeme za zprávu. Portrét ještě nešel do tisku, barvu očí upravíme a před tiskem ho znovu zkontrolujeme. Na termínu doručení se nic nemění.\nS pozdravem\ntým nechsenakreslit.cz', 'Objednávka #1260 je ve stavu awaiting_qc, úprava před tiskem je možná.'),
  msg(2, 17, 'Tomáš K.', 'Možnost úpravy královského dvojportrétu', 'awaiting_approval', null, K('pending', 'question', 0.95), 'Dobrý den, chtěl bych objednat královský portrét pro rodiče. Jde tam doplnit i pes?', 'Dobrý den,\nano, ve stylu Jeho Veličenstvo můžete nahrát až tři fotky a mazlíčka přidat. Stačí ho nahrát jako další fotku.\nS pozdravem\ntým nechsenakreslit.cz', 'Obecný dotaz, bez objednávky. Odpověď z nabídky stylů.'),
  msg(1, 23, 'Jana S.', 'Doplnění telefonního čísla k objednávce #1151', 'awaiting_approval', '#1151', K('pending', 'order_status', 1), 'Dobrý den, zapomněla jsem uvést telefon pro kurýra. Můžete ho doplnit?', 'Dobrý den,\nděkujeme, telefon k objednávce #1151 doplníme. Zásilka je v tiskárně, číslo GLS vám přijde e-mailem.\nS pozdravem\ntým nechsenakreslit.cz', 'Objednávka nalezena podle čísla, stav submitted.'),
  msg(4, 60, 'Martin D.', 'Poškozený rám po doručení', 'needs_review', '#1099', K('needs_review', 'complaint', 0.55, false, ['refund']), 'Dobrý den, obraz dorazil s prasklým rámem. Posílám fotku. Chci vrátit peníze nebo nový kus.', 'Dobrý den,\nomlouváme se za poškození při dopravě. Navrhujeme vrácení peněz v plné výši.\nS pozdravem\ntým nechsenakreslit.cz', 'Reklamace s návrhem vrácení peněz. Nízká jistota, vyžaduje člověka.'),
  msg(5, 70, 'Lucie V.', 'Kdy dorazí objednávka #1102?', 'answered', '#1102', K('sent', 'order_status', 1, true), 'Dobrý den, kdy mohu čekat doručení?', 'Dobrý den,\nobjednávka #1102 byla předána GLS, doručení čekejte do dvou pracovních dnů.\nS pozdravem\ntým nechsenakreslit.cz', 'Stav fulfilled, číslo GLS existuje.'),
  msg(6, 95, 'newsletter', 'Black Friday pro e-shopy', 'ignored', null, null, 'Reklamní sdělení.', null, null),
];
export function messageDetail(id) {
  const m = INBOX.find(x => x.id === id); if (!m) return null;
  return { id: m.id, predmet: m.predmet, kdy: m.kdy, stav: m.stav, objednavka: m.objednavka, od: m.od, email: 'zakaznik@example.com', sparovano: m.objednavka ? 'order_number' : 'none', text_zakaznika: m.text,
    koncepty: m.odpoved ? [{ ...m.koncept, uvaha: m.uvaha, predmet: 'Re: ' + m.predmet, text: m.odpoved, upraveno_clovekem: false, vytvoreno: m.kdy, odeslano: m.koncept.stav === 'sent' ? m.kdy : null, schvalil: '', akce: (m.koncept.akce || []).map(druh => ({ druh, stav: 'proposed', parametry: { castka: 1290 }, chyba: null })) }] : null, vlakno: null };
}
