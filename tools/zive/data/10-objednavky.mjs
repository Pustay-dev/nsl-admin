// Vymyšlený svět objednávek: tvar řádku = public.admin_orders_fast / admin_orders_with_fulfilment. Žádná skutečná jména ani adresy.
// Schválně obsahuje i nepříjemné případy: dlouhá jména, Slovensko, blokace, expres, více portrétů, úpravy, chybějící náhled.
const H = 36e5, D = 24 * H;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
export const uuid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const JM = ['Jana Benešová', 'Petr Kučera', 'Lucie Němcová', 'Tomáš Ukázka', 'Markéta Svobodová-Vyskočilová', 'Eva Doležalová', 'Karel Vzor', 'Zuzana Hronská', 'Michal Příklad', 'Adéla Procházková', 'Maximilián Dlouhoprstý ze Lhoty pod Horami', 'Ivana Malá', 'Ján Vzorový', 'Kristýna Testová', 'Ondřej Zeman'];
const STYLY = ['Královský portrét', 'Bohyně Olympu', 'Vánoční chalupa', 'Olejomalba', 'Akvarel', 'Rytíř a dáma'];
const VEL = [['canvas', '40x60'], ['canvas', '40x60'], ['canvas', '60x90'], ['poster', '20x30'], ['framed', '20x30'], ['canvas', '90x135']];
export const now = Date.now();
const UPRAVY = [null, null, null, null, null, 'Prosím odstranit brýle a dát tatínkovi modrou košili. Taky by bylo super, kdyby pes koukal na nás, ne stranou, a pozadí trochu světlejší, děkujeme moc!', 'Bez loga na tričku'];
const stavPodle = (i, k) => (i < 14 ? 'awaiting_qc' : i < 17 ? 'ready_to_print' : i < 20 ? 'blocked' : i === 20 ? 'preparing' : i < 60 ? 'submitted' : i === 64 ? 'cancelled' : 'fulfilled');
export function buildItems(count = 160) {
  const out = []; let n = 0;
  for (let i = 0; i < count; i++) {
    const sid = String(7000000000000 + i * 137), cislo = '#' + (3490 - i), jm = JM[i % JM.length], ks = i % 11 === 3 ? 4 : i % 5 === 1 ? 2 : 1, stav = stavPodle(i);
    const email = `zakaznik${i % 70}@example.cz`, sess = uuid(500000 + (i % 70)), at = new Date(now - (i < 20 ? i * 5 * H + 2 * H : 4 * D + (i - 20) * 4 * H));
    for (let k = 0; k < ks; k++) {
      n++; const [material, size] = VEL[(i + k) % VEL.length], odeslano = ['submitted', 'fulfilled'].includes(stav);
      out.push({ id: uuid(n), session: sess, session_ref: 'Z' + (1000 + (i % 70)), shopify_order_id: sid, express: i % 13 === 2, image_id: uuid(900000 + n), thumb: i === 9 && k === 0 ? null : `${sess}/${uuid(900000 + n)}/thumb.webp`,
        style: STYLY[(i + k) % STYLY.length], qty: 1, size, material, payment: 'paid', production: stav, qc: stav === 'awaiting_qc' || stav === 'preparing' ? 'pending' : i === 18 ? 'rejected' : 'approved', qc_notes: i === 18 ? 'Rozmazaný obličej vlevo, vygenerovat znovu.' : null,
        qc_by: null, qc_at: null, revision: 1 + (i % 9 === 4 ? 1 : 0), has_file: stav !== 'preparing', hold: i === 17 ? 'REFUND_REVIEW_REQUIRED' : i === 19 ? 'PRINT_INPUT_INVALID' : null, test: false, at: at.toISOString(),
        tracking: odeslano && i > 34 ? String(90000000000 + i * 37) : null, dispatched_at: odeslano ? new Date(+at + 30 * H).toISOString() : null, edit_note: stav === 'awaiting_qc' ? UPRAVY[(i + k) % UPRAVY.length] : null,
        email, order_name: cislo, customer_name: jm, buyer_email: i % 8 === 5 ? `kupujici.s.dlouhou.adresou.${i}@velmidlouhadomena-ukazka.example.cz` : email, phone: '+420 600 000 ' + String(100 + i).slice(-3),
        repair: null, repair_available: true, manual_png_available: true, manual_upload_available: stav === 'awaiting_qc', repair_path: null, code: 10700 + n,
        fulfilment: { ready_to_print: 'approved', submitted: 'sent', fulfilled: i % 3 ? 'done' : 'handed_to_dls' }[stav] || null });
    }
  }
  return out;
}
export const items = s => (s.items ||= buildItems());
const najdi = (s, id) => items(s).find(i => i.id === id);
const live = (_, { state }) => items(state);
export const rpc = {
  admin_orders_with_fulfilment: live,
  admin_orders_fast: live,
  admin_country_orders: (_, { state }) => Object.fromEntries(items(state).filter(i => /Ján|Hronská/.test(i.customer_name)).map(i => [i.order_name, 'SK'])),
  admin_order_print_path: ({ p_item }, { state }) => `${najdi(state, p_item)?.session}/${p_item}/print.png`,
  admin_shopify_sync_problems: () => [],
  admin_supplier_tracking_review: () => [],
};
export const fn = {};
