// Shared vocabulary for the live production + support screens: real states from the database, Czech labels,
// Prague-time formatting and the "what needs attention" list that Dnes and Tužka both use.
import { num, count } from './format.js';

const TZ = 'Europe/Prague';
export const ms = t => (t ? new Date(t).getTime() : 0);
export const tShort = t => (t ? new Date(t).toLocaleString('cs-CZ', { timeZone: TZ, day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
export const dShort = t => (t ? new Date(t).toLocaleDateString('cs-CZ', { timeZone: TZ, day: 'numeric', month: 'numeric' }) : '—');
export const hoursBetween = (t, now) => (t ? (ms(now) - ms(t)) / 36e5 : 0);
export const age = (t, now) => { const h = hoursBetween(t, now); return h < 1 ? 'necelou hodinu' : h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' dní'; };

// production_status of an order item, in the order work flows
export const STAV = {
  queued: ['Ve frontě', 'neutral'], preparing: ['Příprava tisku', 'neutral'], awaiting_qc: ['Čeká na kontrolu', 'lilac'], ready_to_print: ['Připraveno k tisku', 'info'],
  submitted: ['V tiskárně', 'info'], fulfilled: ['Odesláno', 'ok'], blocked: ['Blokováno', 'bad'], cancelled: ['Zrušeno', 'neutral'],
};
export const STAV_ORDER = ['blocked', 'awaiting_qc', 'ready_to_print', 'preparing', 'queued', 'submitted', 'fulfilled', 'cancelled'];
export const mainState = stavy => STAV_ORDER.find(s => (stavy || []).includes(s)) || (stavy || [])[0] || 'queued';
export const stavBadge = s => { const [l, tone] = STAV[s] || [s, 'neutral']; return `<span class="badge ${tone}">${l}</span>`; };
export const QC = { pending: 'čeká', approved: 'schváleno', rejected: 'vráceno' };
export const DUVOD = { PRINT_INPUT_INVALID: 'Neplatný vstup pro tisk', REFUND_REVIEW_REQUIRED: 'Čeká na rozhodnutí o vrácení peněz' };
export const CO = { register_file: 'Připraven tiskový soubor', approve_file: 'Schváleno v kontrole', reject_file: 'Vráceno v kontrole', record_submission: 'Předáno tiskárně', cancel_submission: 'Předání zrušeno', recall_submission: 'Staženo z tiskárny', mark_dispatched: 'Odesláno zákazníkovi', mark_delivered: 'Doručeno', odpoved_auto: 'Odpověď zákazníkovi odeslána samostatně', odpoved_schvalena: 'Odpověď zákazníkovi po schválení' };
export const MATERIAL = { canvas: 'Plátno', poster: 'Plakát', framed: 'Obraz v rámu' };

// support message status (private.support_messages.status)
export const MSG = {
  new: ['Nová', 'lilac'], drafting: ['Tužka píše koncept', 'lilac'], awaiting_approval: ['Čeká na schválení', 'warn'], needs_review: ['Ruční kontrola', 'bad'],
  answered: ['Odpovězeno', 'ok'], ignored: ['Ignorováno', 'neutral'], spam: ['Spam', 'neutral'], system: ['Systémová', 'neutral'],
};
export const MSG_OPEN = ['new', 'drafting', 'awaiting_approval', 'needs_review'];
export const msgBadge = s => { const [l, tone] = MSG[s] || [s, 'neutral']; return `<span class="badge ${tone}">${l}</span>`; };
export const DRAFT = { pending: 'čeká na schválení', approved: 'schváleno', sending: 'odesílá se', sent: 'odesláno', rejected: 'zamítnuto', failed: 'odeslání selhalo', needs_review: 'ruční kontrola' };
export const KAT = { order_status: 'Stav objednávky', question: 'Dotaz', change_request: 'Žádost o změnu', complaint: 'Reklamace', refund: 'Vrácení peněz', cancel: 'Storno', other: 'Ostatní' };
export const AKCE = { refund: 'Vrátit peníze', discount_code: 'Slevový kód', free_mini: 'Mini portrét zdarma' };
export const AKCE_STAV = { proposed: 'navrženo', approved: 'schváleno', running: 'běží', done: 'provedeno', failed: 'selhalo', needs_review: 'ruční kontrola', rejected: 'zamítnuto' };

// What needs a person, most urgent first. Each item: { sev, ico, title, sub, href, ask }
export function attention(o) {
  const out = [], v = o.vyroba || {}, p = o.podpora || {}, now = o.at;
  if (v.awaiting_qc) { const h = hoursBetween(o.qc_nejstarsi, now); out.push({ sev: h > 48 ? 'bad' : 'warn', ico: 'stack', title: `${count(v.awaiting_qc, 'položka čeká', 'položky čekají', 'položek čeká')} na kontrolu`, sub: `Nejstarší od ${tShort(o.qc_nejstarsi)}, tedy ${age(o.qc_nejstarsi, now)}.`, href: o.write ? '#/varka' : '#/objednavky/s/awaiting_qc', ask: `Na kontrolu čeká ${v.awaiting_qc} položek. Co s tím uděláme, aby to stihlo uzávěrku 20. 12.?` }); }
  if (o.bez_gls?.starsi_5_dni) out.push({ sev: 'bad', ico: 'truck', title: o.approx ? `${count(o.bez_gls.starsi_5_dni, 'objednávka čeká', 'objednávky čekají', 'objednávek čeká')} na číslo GLS déle než týden od zaplacení` : `${count(o.bez_gls.starsi_5_dni, 'objednávka je', 'objednávky jsou', 'objednávek je')} v tiskárně přes 5 dní bez čísla GLS`, sub: `Bez čísla zásilky celkem ${num(o.bez_gls.objednavek)}, nejstarší ${o.approx ? 'objednaná' : 'předaná'} ${dShort(o.bez_gls.nejstarsi)}.${o.posledni_gls ? ` Poslední číslo GLS zapsáno ${tShort(o.posledni_gls)}.` : ''}`, href: '#/objednavky/s/submitted', ask: 'Které objednávky čekají na číslo GLS nejdéle a kde se to zaseklo?' });
  const by = {};
  for (const z of o.zaseknute || []) { const k = z.stav === 'blocked' ? (z.duvod || 'blocked') : 'ready'; by[k] = (by[k] || 0) + (z.n || 1); }
  for (const [k, n] of Object.entries(by)) out.push(k === 'ready'
    ? { sev: 'warn', ico: 'printer', title: o.approx ? `${count(n, 'schválená položka stojí', 'schválené položky stojí', 'schválených položek stojí')} před tiskem` : `${count(n, 'schválená položka stojí', 'schválené položky stojí', 'schválených položek stojí')} před tiskem déle než den`, sub: o.posledni_predani ? `Poslední předání tiskárně ${tShort(o.posledni_predani)}.` : 'Schválené, ale ZIP pro tiskárnu neodešel.', href: '#/objednavky/s/ready_to_print', ask: 'Proč schválené položky ve stavu ready_to_print neodešly do tiskárny?' }
    : { sev: 'warn', ico: 'alert', title: `${count(n, 'položka blokována', 'položky blokovány', 'položek blokováno')}: ${DUVOD[k] || k}`, sub: k, href: '#/objednavky/s/blocked', ask: `Proč jsou položky blokované s důvodem ${k} a jak je odblokujeme?` });
  if (p.awaiting_approval) out.push({ sev: 'warn', ico: 'chat', title: `${count(p.awaiting_approval, 'odpověď čeká', 'odpovědi čekají', 'odpovědí čeká')} na schválení`, sub: 'Tužka připravila koncept, poslat ho může jen člověk.', href: '#/inbox', ask: 'Projdi se mnou odpovědi čekající na schválení. Které můžu poslat tak, jak jsou?' });
  if (p.needs_review) out.push({ sev: 'bad', ico: 'chat', title: `${count(p.needs_review, 'zpráva potřebuje', 'zprávy potřebují', 'zpráv potřebuje')} ruční kontrolu`, sub: 'Tužka si s ní neporadila.', href: '#/inbox', ask: 'Co je za zprávu ve stavu needs_review a co s ní?' });
  if (p.new) out.push({ sev: '', ico: 'mail', title: `${count(p.new, 'nová zpráva', 'nové zprávy', 'nových zpráv')} bez konceptu`, sub: 'Tužka je zpracuje do minuty.', href: '#/inbox', ask: null });
  if (o.gls_k_parovani) out.push({ sev: 'warn', ico: 'truck', title: `${count(o.gls_k_parovani, 'číslo GLS čeká', 'čísla GLS čekají', 'čísel GLS čeká')} na ruční spárování`, sub: 'Tiskárna poslala číslo, které nesedí na žádnou objednávku.', href: '#/objednavky', ask: 'Která čísla GLS se nespárovala s objednávkou?' });
  if (o.shopify_sync_chyby) out.push({ sev: 'bad', ico: 'bag', title: count(o.shopify_sync_chyby, 'zápis do Shopify selhal', 'zápisy do Shopify selhaly', 'zápisů do Shopify selhalo'), sub: 'Zákazník nevidí správný stav objednávky.', href: '#/objednavky', ask: 'Které synchronizace do Shopify selhaly a proč?' });
  // Holds from cancel/refund: hidden from the to-do list on Jakub's request (9. 12.), not a priority. Still visible in the order detail.
  if (false && o.holdy) out.push({ sev: '', ico: 'pause', title: `${count(o.holdy, 'objednávka pozastavena', 'objednávky pozastaveny', 'objednávek pozastaveno')} kvůli stornu nebo vrácení`, sub: 'Nepůjdou do tisku, dokud je někdo neuvolní.', href: '#/objednavky', ask: 'Které objednávky jsou pozastavené a je u nich potřeba něco rozhodnout?' });
  return out;
}
