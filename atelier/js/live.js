// Shared vocabulary for the live production + support screens: real states from the database, Czech labels,
// Prague-time formatting and the "what needs attention" list that Dnes and Tužka both use.
import { num, count, NB } from './format.js';

const TZ = 'Europe/Prague';
export const ms = t => (t ? new Date(t).getTime() : 0);
export const tShort = t => (t ? new Date(t).toLocaleString('cs-CZ', { timeZone: TZ, day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
export const dShort = t => (t ? new Date(t).toLocaleDateString('cs-CZ', { timeZone: TZ, day: 'numeric', month: 'numeric' }) : '—');
export const hoursBetween = (t, now) => (t ? (ms(now) - ms(t)) / 36e5 : 0);
export const age = (t, now) => { const h = hoursBetween(t, now); return h < 1 ? 'necelou hodinu' : h < 48 ? Math.round(h) + ' h' : count(Math.round(h / 24), 'den', 'dny', 'dní'); };

// production_status of an order item, in the order work flows
export const STAV = {
  queued: ['Ve frontě', 'neutral'], preparing: ['Příprava tisku', 'neutral'], awaiting_qc: ['Čeká na kontrolu', 'lilac'], ready_to_print: ['Připraveno k tisku', 'info'],
  submitted: ['V tiskárně', 'info'], fulfilled: ['Odesláno', 'ok'], blocked: ['Blokováno', 'bad'], cancelled: ['Zrušeno', 'neutral'],
};
export const STAV_ORDER = ['blocked', 'awaiting_qc', 'ready_to_print', 'preparing', 'queued', 'submitted', 'fulfilled', 'cancelled'];
export const mainState = stavy => STAV_ORDER.find(s => (stavy || []).includes(s)) || (stavy || [])[0] || 'queued';
export const stavBadge = s => { const [l, tone] = STAV[s] || [s, 'neutral']; return `<span class="badge ${tone}">${l}</span>`; };
export const QC = { pending: 'čeká', approved: 'schváleno', rejected: 'vráceno' };
export const DUVOD = { PRINT_INPUT_INVALID: 'Podklady pro tisk nejsou v pořádku', REFUND_REVIEW_REQUIRED: 'Čeká na rozhodnutí o vrácení peněz', ORDER_CANCELLED: 'Zrušeno v Shopify, čeká na rozhodnutí' };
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

// Co potřebuje člověka, nejnaléhavější první. Číslo v nadpisu = počet řádků, které člověk uvidí po kliknutí (objednávky, konverzace).
// key + sig = „Skrýt, dokud se počet nezmění“; act: 'discuss' = v adminu na to není stránka, řeší se s Tužkou; go = přímá cesta k práci.
// tiskChyby = objednávky u tiskárny ve stavu „Ke kontrole“ (stejné číslo jako záložka v Tisku).
// konv = { n, koncept, rucne, selhalo } podle Inboxu (null, dokud není načtený), kroky = selhaná vrácení peněz a slevy mimo otevřené konverzace.
const kody = z => DUVOD[z.duvod] || (/^[A-Z0-9_]+$/.test(z.duvod || '') ? 'zastaveno, důvod je v objednávce' : z.duvod) || 'bez uvedeného důvodu';
const cisla = (list, max = 3) => list.slice(0, max).join(' · ') + (list.length > max ? ` · a${NB}další${NB}${num(list.length - max)}` : '');
export function attention(o, { konv = null, kroky = 0, tiskChyby = 0 } = {}) {
  const out = [], v = o.vyroba || {}, p = o.podpora || {}, now = o.at;
  if (v.awaiting_qc) out.push({ key: 'kontrola', sig: v.awaiting_qc, sev: hoursBetween(o.qc_nejstarsi, now) > 48 ? 'bad' : 'warn', ico: 'stack', title: `${count(v.awaiting_qc, 'portrét čeká', 'portréty čekají', 'portrétů čeká')} na kontrolu`, sub: `Nejstarší od ${tShort(o.qc_nejstarsi)}, tedy ${age(o.qc_nejstarsi, now)}.`, href: o.write ? '#/varka' : '#/objednavky/s/awaiting_qc', ask: null });
  const by = stav => { const m = new Map(); for (const z of o.zaseknute || []) if (z.stav === stav) m.set(z.id, [...(m.get(z.id) || []), z]); return [...m.values()]; };
  const stoji = by('blocked'), hotove = by('ready_to_print'), kusu = l => l.flat().reduce((a, z) => a + (z.n || 1), 0);
  if (stoji.length) out.push({ key: 'stoji', sig: stoji.map(z => z[0].id).sort().join(), sev: 'bad', ico: 'alert', title: `${count(stoji.length, `objednávka stojí a${NB}čeká`, `objednávky stojí a${NB}čekají`, `objednávek stojí a${NB}čeká`)} na rozhodnutí`,
    sub: cisla(stoji.map(z => `${z[0].cislo || '#' + z[0].id}: ${[...new Set(z.map(kody))].join(', ')}`)), href: stoji.length === 1 ? '#/objednavky/' + stoji[0][0].id : '#/objednavky/s/blocked', ask: `Proč stojí objednávky ${cisla(stoji.map(z => z[0].cislo || z[0].id), 10)} a jak je odblokujeme?` });
  if (hotove.length) out.push({ key: 'tisk', sig: hotove.length, sev: 'warn', ico: 'printer', title: `${count(hotove.length, 'schválená objednávka čeká', 'schválené objednávky čekají', 'schválených objednávek čeká')} na tisk${o.approx ? '' : ' déle než den'}`,
    sub: `${count(kusu(hotove), 'portrét', 'portréty', 'portrétů')}, nejstarší z${NB}${dShort(hotove.flat().map(z => z.od).filter(Boolean).sort((a, b) => ms(a) - ms(b))[0])}${o.posledni_predani ? ` Poslední předání tiskárně ${tShort(o.posledni_predani)}.` : ''}`, href: '#/objednavky/s/ready_to_print', go: ['#/varka', 'Do Kontroly', hotove[0][0].id], ask: null });
  if (tiskChyby) out.splice(out.findIndex(x => x.key === 'tisk') + 1 || out.length, 0, { key: 'tisk-chyby', sig: tiskChyby, sev: 'bad', ico: 'printer', title: `${count(tiskChyby, 'objednávka', 'objednávky', 'objednávek')} u${NB}tiskárny ke kontrole`, sub: 'Důvod a další krok jsou v Tisku. Znovu je pošlete, až to ověříte.', href: '#/tisk', ask: null });
  const g = o.bez_gls;
  if (g?.starsi_5_dni) out.push({ key: 'gls', sig: g.starsi_5_dni, sev: 'bad', ico: 'truck', title: `${count(g.objednavek, 'objednávka je', 'objednávky jsou', 'objednávek je')} v${NB}tiskárně bez čísla zásilky`, sub: `Z${NB}toho ${num(g.starsi_5_dni)} déle než ${o.approx ? 'týden od zaplacení' : '5' + NB + 'dní'}, nejstarší z${NB}${dShort(g.nejstarsi)}${o.posledni_gls ? ` Poslední číslo zapsáno ${tShort(o.posledni_gls)}.` : ''}`, href: '#/gls', ask: 'Které objednávky čekají na číslo zásilky nejdéle a kde se to zaseklo?' });
  const n = konv ? konv.n : (p.awaiting_approval || 0) + (p.needs_review || 0) + (p.new || 0);
  if (n) out.push({ key: 'zpravy', sig: n, sev: konv?.selhalo ? 'bad' : 'warn', ico: 'chat', title: `${count(n, konv ? 'konverzace čeká' : 'zpráva čeká', konv ? 'konverzace čekají' : 'zprávy čekají', konv ? 'konverzací čeká' : 'zpráv čeká')} na odpověď`,
    sub: konv ? [konv.selhalo && `${count(konv.selhalo, 'má', 'mají', 'má')} potíž s${NB}odesláním`, konv.koncept && `${count(konv.koncept, 'má', 'mají', 'má')} hotový návrh`, konv.rucne && `${num(konv.rucne)} bez návrhu`].filter(Boolean).join(', ') + '.' : 'Odpověď odejde, až ji schválí člověk.', href: '#/inbox', ask: null });
  if (kroky) out.push({ key: 'kroky', sig: kroky, sev: 'bad', ico: 'coins', title: `${count(kroky, 'krok u odpovědi selhal', 'kroky u odpovědí selhaly', 'kroků u odpovědí selhalo')}`, sub: 'Vrácení peněz, sleva nebo odeslání. Podrobnosti jsou v Provozu.', href: '#/provoz', ask: null });
  if (o.gls_k_parovani) out.push({ key: 'parovani', sig: o.gls_k_parovani, sev: 'warn', ico: 'truck', title: `${count(o.gls_k_parovani, 'číslo zásilky čeká', 'čísla zásilek čekají', 'čísel zásilek čeká')} na spárování`, sub: 'Tiskárna poslala číslo, které nesedí na žádnou objednávku. Otevře Tužku.', act: 'discuss', ask: 'Která čísla GLS se nespárovala s objednávkou? Navrhni, ke které patří.' });
  if (o.shopify_sync_chyby) out.push({ key: 'shopify', sig: o.shopify_sync_chyby, sev: 'bad', ico: 'bag', title: count(o.shopify_sync_chyby, 'zápis do Shopify selhal', 'zápisy do Shopify selhaly', 'zápisů do Shopify selhalo'), sub: 'Zákazník nevidí správný stav objednávky.', href: '#/provoz', ask: 'Které zápisy do Shopify selhaly a proč?' });
  // Objednávky pozastavené kvůli stornu nebo vrácení tu nejsou schválně (Jakub 9. 12.), jsou vidět v detailu objednávky.
  return out;
}
