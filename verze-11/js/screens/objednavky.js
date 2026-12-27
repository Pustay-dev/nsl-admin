// Objednávky: the real production pipeline. One row per Shopify order, states come from order_items.production_status.
// Read-only: approving, releasing holds and handing over to the printer stay in the current admin until writes are approved.
import { ui, set, drawer, empty, toast, confirm } from '../ui.js';
import { esc, num, count, norm, NB, pcode } from '../format.js';
import { osoba } from '../ucet.js';
import { icon } from '../icons.js';
import { artSearch } from '../art.js';
import { go } from '../router.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';
import { LIVE, OLD_ADMIN_URL, WRITES } from '../config.js';
import { STAV, STAV_ORDER, mainState, stavBadge, QC, DUVOD, CO, MATERIAL, MSG, tShort, dShort, age, hoursBetween } from '../live.js';
import { discuss } from '../tuzka.js';
import { openInvoice, invoiceActs } from '../faktura.js';
import { dopad, adresaTodo, adresaAct, zbyvaText, poZmene } from '../adresa-stav.js';
import '../zoom.js';

const FILTERS = ['all', 'awaiting_qc', 'blocked', 'ready_to_print', 'submitted', 'fulfilled'];
const cur = () => (ui.f.ordStav ||= 'all');
const label = o => o.cislo || '#' + o.id;
const hasState = (o, s) => (o.stavy || []).includes(s);

function flags(o) {
  const out = [];
  if (o.hold) out.push(`<span class="badge warn" title="${esc(DUVOD[o.duvod] || o.duvod || 'Pozastaveno')}">Pozastaveno</span>`);
  if (o.uprava) out.push('<span class="badge lilac">Žádost o úpravu</span>');
  if ((o.platby || []).some(p => p !== 'paid')) out.push(`<span class="badge bad">${(o.platby || []).includes('refunded') ? 'Vráceno' : 'Platba zrušena'}</span>`);
  if (o.zeme && o.zeme !== 'CZ') out.push(`<span class="badge neutral">${esc(o.zeme)}</span>`);
  return out.join(' ');
}
function printer(o, now) {
  if (!o.predano) return hasState(o, 'submitted') || hasState(o, 'fulfilled') ? `<span>${o.s_gls >= o.polozek ? 'GLS má číslo' : 'v tisku'}</span>${o.s_gls && o.s_gls < o.polozek ? `<div class="muted tiny">GLS ${o.s_gls}/${o.polozek}</div>` : ''}` : '<span class="muted dash">—</span>';
  if (o.s_gls >= o.polozek) return `<span>GLS má číslo</span><div class="muted tiny">předáno ${dShort(o.predano)}</div>`;
  const late = hoursBetween(o.predano, now) > 120;
  return `<span class="${late ? 'txt-bad' : ''}">${late ? 'bez GLS ' + age(o.predano, now) : 'v tisku'}</span><div class="muted tiny">předáno ${dShort(o.predano)}${o.s_gls ? ` · GLS ${o.s_gls}/${o.polozek}` : ''}</div>`;
}

// Kde portréty jsou, větou, kterou jde zákazníkovi rovnou přečíst do telefonu. Zdroj = stav zásilek z databáze (MGE i KvikTisk),
// co v něm není, se bere ze stavu položky. Nic neslibuje: termín neznáme, říká jen to, co víme.
const digits = v => String(v ?? '').replace(/\D/g, '');
const glsUrl = (n, zeme) => (zeme === 'SK' ? 'https://gls-group.com/SK/sk/sledovanie-zasielok?match=' : 'https://gls-group.com/CZ/cs/sledovani-zasilek?match=') + encodeURIComponent(n);
const tecka = t => (t.endsWith('.') ? t : t + '.'); // datum už tečkou končí
const KDE = {
  awaiting_qc: ['check', 'Čeká na kontrolu', 'Portrét je hotový a čeká na naši kontrolu před tiskem.', '', 'Portréty jsou hotové a čekají na naši kontrolu před tiskem.'],
  queued: ['clock', 'Příprava tisku', 'Připravujeme soubor pro tisk.'], preparing: ['clock', 'Příprava tisku', 'Připravujeme soubor pro tisk.'],
  ready_to_print: ['printer', 'Čeká na odeslání do tiskárny', 'Portrét je schválený, do tiskárny teprve půjde.', '', 'Portréty jsou schválené, do tiskárny teprve půjdou.'],
  blocked: ['alert', 'Blokováno', 'Do tisku teď nejde, musíme to dořešit.', 'is-bad'],
  submitted: ['printer', 'V tiskárně', 'Portrét se právě vyrábí. Jakmile ho převezme dopravce, půjde zásilka sledovat.', '', 'Portréty se právě vyrábějí. Jakmile je převezme dopravce, půjde zásilka sledovat.'],
  nejasne: ['alert', 'Odeslání do tiskárny není potvrzené', 'Ověřujeme u tiskárny, jestli objednávku má.', 'is-bad'],
  cancelled: ['x', 'Zrušeno', 'Objednávka je zrušená, do tisku nepůjde.', 'is-bad'],
};
const BEZ_KOPIE = ['awaiting_qc', 'blocked', 'nejasne']; // tohle zákazníkovi hotovou větou neříkat, nejdřív to musí někdo dořešit
const maCislo = (n, kdo, cislo, gls) => ({ s: 'submitted', n, ico: 'truck', tone: '', co: `${kdo} má číslo`, veta: `${n > 1 ? 'Portréty už mají' : 'Portrét už má'} číslo zásilky ${kdo}`, balik: cislo, vVete: true, gls });
export function kdeJe(o, items) {
  const zas = o?.adresa?.stav_zasilek?.zasilky || [], out = [], used = new Set();
  for (const z of zas) {
    const kody = (z.portrety || []).map(Number), n = kody.length; kody.forEach(k => used.add(k));
    const kdo = z.dopravce || 'dopravce', gls = !z.dopravce || /gls/i.test(z.dopravce), ks = n > 1 ? 'Portréty' : 'Portrét', co = z.dotisk ? 'Nový výtisk' : ks, mn = n > 1, st = { doruceno: 'fulfilled', dopravce: 'fulfilled', tiskarna: 'submitted', fronta: 'ready_to_print' }[z.stav] || 'nejasne', zaklad = { s: st, n: z.dotisk ? 0 : n };
    if (z.stav === 'doruceno') out.push({ ...zaklad, ico: 'check', tone: 'is-ok', co: 'Doručeno', veta: tecka(`${co} dopravce doručil${z.doruceno ? ' ' + dShort(z.doruceno) : ''}`), balik: z.cislo_baliku, gls });
    else if (z.stav === 'dopravce') out.push({ ...zaklad, ico: 'truck', tone: 'is-ok', co: 'Na cestě', veta: tecka(`${co} veze ${kdo}${z.predano_dopravci ? ', převzal ' + dShort(z.predano_dopravci) : ''}`), balik: z.cislo_baliku, gls });
    else if (st === 'submitted' && z.cislo_baliku && !z.dotisk) out.push(maCislo(n, z.dopravce || 'GLS', z.cislo_baliku, gls));
    else { const k = KDE[st], novy = { submitted: 'Nový výtisk se vyrábí v tiskárně.', ready_to_print: 'Nový výtisk teprve půjde do tiskárny.' }[st];
      out.push({ ...zaklad, ico: k[0], tone: k[3] || '', co: z.dotisk ? k[1] + ' (dotisk)' : k[1], veta: z.dotisk && novy ? novy : mn && k[4] ? k[4] : k[2], tisk: st === 'nejasne' }); }
  }
  const rest = items.filter(i => !used.has(Number(i.kod))), jenCast = rest.some(i => i.stav !== 'cancelled') || zas.length > 0;
  const kde1 = i => (i.hold && !['submitted', 'fulfilled', 'cancelled'].includes(i.stav) ? 'blocked' : i.stav); // pozastavené do tisku nepůjde, i když je schválené
  for (const s of STAV_ORDER) {
    const its = rest.filter(i => kde1(i) === s); if (!its.length) continue;
    if (s === 'cancelled' && jenCast) { out.push({ s, n: 0, ico: 'x', tone: '', co: 'Zrušeno', veta: count(its.length, 'portrét je zrušený', 'portréty jsou zrušené', 'portrétů je zrušených') + '.' }); continue; }
    const cislem = s === 'fulfilled' || s === 'submitted'; // zásilky s číslem se říkají zvlášť
    const baliky = cislem ? [...new Set(its.map(i => i.gls || ''))] : [''];
    for (const b of baliky) { const n = b ? its.filter(i => i.gls === b).length : its.filter(i => !cislem || !i.gls).length;
      if (s === 'submitted' && b) out.push(maCislo(n, 'GLS', b, true));
      else if (s === 'fulfilled') out.push({ s, n, ico: 'truck', tone: 'is-ok', co: 'Odesláno', veta: `${n > 1 ? 'Portréty už odešly' : 'Portrét už odešel'} z tiskárny.`, balik: b || null, gls: true });
      else { const k = KDE[s] || ['clock', (STAV[s] || [s])[0], '']; out.push({ s, n, ico: k[0], tone: k[3] || '', co: s === 'blocked' && its.every(i => i.hold) ? 'Pozastaveno' : k[1], veta: n > 1 && k[4] ? k[4] : k[2], proc: s === 'blocked' ? its.find(i => i.duvod && !i.hold)?.duvod : '' }); } }
  }
  return out;
}
// Štítek kusu: výroba zná jen „V tiskárně“, i když už balík veze dopravce. Přednost má skutečný stav zásilky.
const stavKusu = (o, i) => { const z = (o?.adresa?.stav_zasilek?.zasilky || []).find(x => (x.portrety || []).map(Number).includes(Number(i.kod)) && ['dopravce', 'doruceno'].includes(x.stav));
  return z ? `<span class="badge ok">${z.stav === 'doruceno' ? 'Doručeno' : 'Na cestě'}</span>` : stavBadge(i.stav); };
// kopie = víme to jistě (stav zásilek je načtený a čerstvý). Jinak tlačítko chybí: věta by mohla zákazníkovi tvrdit nepravdu.
const kdeHtml = (list, zeme, name, kopie = false) => (list.length ? `<section class="o-kde" data-el="kde-je" aria-label="Kde objednávka je">
    <ul>${list.map(x => `<li class="${x.tone}">${icon(x.ico, 20)}<div class="grow"><b>${esc(x.co)}</b>${list.length > 1 && x.n ? `<span class="muted small"> · ${count(x.n, 'portrét', 'portréty', 'portrétů')}</span>` : ''}<p>${esc(x.veta)}${x.balik ? `${x.vVete ? ' ' : ' Číslo balíku '}${x.gls ? `<a class="link tnum" href="${esc(glsUrl(x.balik, zeme))}" target="_blank" rel="noopener" title="Sledovat zásilku">${esc(x.balik)}</a>` : `<b class="tnum">${esc(x.balik)}</b>`}.` : ''}${x.tisk ? ' <a class="link" href="#/tisk">Dořešit v Tisku</a>' : ''}</p>${x.proc ? `<p class="muted small">Důvod: ${esc(DUVOD[x.proc] || x.proc)}</p>` : ''}</div></li>`).join('')}</ul>
    ${kopie && list.every(x => x.veta && !BEZ_KOPIE.includes(x.s)) ? `<button type="button" class="btn btn-sm btn-quiet" data-act="o-copy" data-arg="${esc(name + ': ' + list.map(x => (list.length > 1 && x.n ? count(x.n, 'portrét', 'portréty', 'portrétů') + ': ' : '') + x.veta + (x.balik ? `${x.vVete ? ' ' : ' Číslo balíku '}${x.balik}${x.gls ? ', sledování: ' + glsUrl(x.balik, zeme) : ''}` : '')).join(' '))}">${icon('link', 16)}Zkopírovat pro zákazníka</button>` : ''}</section>` : '');

// Delivery address: current one + change form (DB and Shopify together; parcels at the printer or carrier stay as an open step, see adresa-stav.js).
const FIELDS = [['name', 'Jméno a příjmení'], ['company', 'Firma'], ['address1', 'Ulice a číslo'], ['address2', 'Doplněk adresy'], ['city', 'Město'], ['zip', 'PSČ'], ['country_code', 'Země (CZ/SK)'], ['phone', 'Telefon']];
const oneLine = a => [a.name, a.company, a.address1, a.address2, [String(a.zip || '').replace(/\s/g, NB), a.city].filter(Boolean).join(' '), a.country_code].filter(Boolean).join(', ');
const cista = f => { const a = Object.fromEntries(FIELDS.map(([k]) => [k, String(f?.[k] ?? '').trim()])); a.country_code = a.country_code.toUpperCase(); return a; };
// Otevřený formulář do záběru. Kurzor jen na počítači: na telefonu by klávesnice zakryla půl obrazovky.
const doZaberu = (el, kam) => requestAnimationFrame(() => { const f = document.querySelector(`[data-el="${el}"]`); if (!f) return;
  if (!matchMedia('(pointer: coarse)').matches) f.querySelector(kam)?.focus({ preventScroll: true });
  f.scrollIntoView({ block: 'nearest' }); });
const stejna = (a, b) => FIELDS.every(([k]) => a[k] === b[k]);
// Co je na adrese špatně (nejde uložit) a co jen divné (řekne se v potvrzení).
function chybiAdrese(a) {
  const co = FIELDS.filter(([k]) => ['name', 'address1', 'city', 'zip', 'country_code'].includes(k) && !a[k]).map(f => f[1].replace(/ \(.*/, '').toLowerCase());
  if (co.length) return 'Doplňte: ' + co.join(', ') + '.';
  return /^(CZ|SK)$/.test(a.country_code) ? '' : 'Země musí být CZ nebo SK.';
}
const divne = a => [digits(a.zip).length !== 5 && 'PSČ nemá 5 číslic', !/\d/.test(a.address1) && 'v ulici chybí číslo domu', a.phone && digits(a.phone).length < 9 && 'telefon je krátký', !a.phone && 'chybí telefon pro dopravce'].filter(Boolean);
// Spojení spadlo nebo server neřekl proč: zápis mohl i nemusel projít, tohle se nikdy nesmí tvářit jako obyčejná chyba.
const nejiste = e => e?.code === 'UNSURE' || !e?.code && !/^[A-Z][A-Z0-9_]{4,}$/.test(e?.message || '');
const NEJISTE = 'Spojení vypadlo, nevíme, jestli se změna zapsala. Než to zkusíte znovu, podívejte se do Shopify.';
const cesky = (e, slovnik, jinak) => slovnik[e?.code || e?.message] || (/^[A-Z][A-Z0-9_]{4,}$/.test(e?.message || '') ? `${jinak} (${e.message})` : e?.message || jinak);
const sLimitem = p => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('')), 45_000); })]).finally(() => clearTimeout(t)); };
function adresa(o, oid, chybi) {
  const a = o?.adresa, name = o?.cislo;
  if (!a) return !o || !LIVE || !data.changeAddress ? '' : chybi ? `<div class="note warn" data-el="adresa-chybi">${icon('alert', 18)}<p class="grow"><b>Adresa a stav zásilky se nenačetly.</b> Kde objednávka je, píšeme jen podle výroby.</p><button type="button" class="btn btn-sm" data-act="o-reload">Zkusit znovu</button></div>`
    : `<div class="note" data-el="adresa-neni">${icon('truck', 18)}<p>Doručovací adresu u nás tahle objednávka nemá, najdete ji v${NB}Shopify.</p></div>`;
  const psana = (ui.f.addr ||= {})[name], zbyva = a.stav_zasilek?.zmena_adresy_zbyva;
  const last = (a.changes || [])[0], uNas = !!psana?.nejiste && stejna(cista(psana), cista(a));
  if (uNas) psana.zapsana = true; // odpověď se ztratila, ale zápis prošel: formulář už nemá co ukládat
  const f = psana?.zapsana ? null : psana;
  if (!f) return `<div class="note o-adr" data-el="adresa"><p><b>Doručovací adresa:</b> ${esc(oneLine(a))}${a.phone ? ' · tel. ' + esc(a.phone) : ''}${last ? `<br><span class="muted small">Změněno ${tShort(last.at)} (${esc(String(last.by || '').split('@')[0])})${last.shopify === 'done' ? ', v Shopify zapsáno' : last.shopify === 'failed' ? '' : ', Shopify čeká'}</span>` : ''}${last?.shopify === 'failed' ? `<br><b class="txt-bad">V${NB}Shopify je pořád stará adresa.</b> Opravte ji tam ručně.` : uNas && last?.shopify !== 'done' ? '<br><b class="txt-bad">U nás už je zapsaná, ověřte Shopify.</b>' : ''}</p>
    ${WRITES && data.changeAddress ? `<button type="button" class="btn btn-quiet" data-act="o-addr-edit" data-arg="${esc(name)}" data-oid="${esc(oid)}" data-k="o-addr-edit">${icon('truck', 18)}Změnit</button>` : ''}</div>${adresaTodo([name])}`;
  const jina = f.puvodni && !stejna(f.puvodni, cista(a));
  return `<form class="card addr-form" data-submit="o-addr-save" data-arg="${esc(name)}" data-oid="${esc(oid)}" data-el="zmena-adresy" novalidate>
    <p class="section-title">Změna doručení</p>
    ${dopad(name, { zbyva })}
    ${jina ? `<div class="note warn">${icon('alert', 18)}<p><b>Adresu mezitím někdo změnil</b> na: ${esc(oneLine(a))}. Uložením ji přepíšete svou.</p></div>` : ''}
    <div class="addr-grid">${FIELDS.map(([k, l]) => `<label class="label">${l}<input class="input" data-input="o-addr" data-arg="${esc(name)}" data-f="${k}" data-k="o-addr-${k}" value="${esc(f[k] ?? '')}" maxlength="200" autocomplete="off"${k === 'phone' ? ' inputmode="tel"' : ''}${k === 'zip' ? ' inputmode="numeric"' : ''}></label>`).join('')}</div>
    <label class="label">Poznámka (odkud změna je, např. mail zákazníka)<input class="input" data-input="o-addr" data-arg="${esc(name)}" data-f="note" data-k="o-addr-note" value="${esc(f.note || '')}" maxlength="300" autocomplete="off"></label>
    ${f.chyba ? `<div class="note warn" role="alert" data-el="adresa-chyba">${icon('alert', 18)}<p>${esc(f.chyba)}</p></div>` : ''}
    <div class="row wrap-row"><span class="grow"></span><button type="button" class="btn" data-act="o-addr-cancel" data-arg="${esc(name)}" ${f.busy ? 'disabled' : ''}>Zpět</button>
      <button class="btn btn-primary" data-k="o-addr-ok" ${f.busy ? 'disabled aria-busy="true"' : ''}>${f.busy ? 'Ukládám…' : 'Uložit u nás a v Shopify'}</button></div></form>`;
}

// Manual cancel (Jakub 8. 12.): nothing goes to KvikTisk and the order is cancelled in Shopify. Only after the confirm dialog.
// Anything already at the printer = warning only (the DB refuses it too: ALREADY_AT_SUPPLIER).
const CANCEL_REASON = [['CUSTOMER', 'Zákazník si to rozmyslel'], ['STAFF', 'Chyba na naší straně'], ['OTHER', 'Jiný důvod']];
function zrusit(o, items, oid) {
  if (!WRITES || !data.cancelOrder) return '';
  const name = o?.cislo || '#' + oid, f = (ui.f.cancel ||= {})[name];
  const sent = items.filter(i => ['submitted', 'fulfilled'].includes(i.stav) || i.predano_tiskarne).length, bezi = RUSIM.has(name), dlouho = RUSIM.get(name)?.dlouho ? `<div class="note" role="status" data-el="storno-dlouho">${icon('clock', 18)}<p>${DLOUHO}</p></div>` : '';
  const nejasne = LIVE && (!o?.adresa || (o.adresa.stav_zasilek?.zasilky || []).some(z => z.stav === 'nejasne'));
  const done = items.length && items.every(i => i.stav === 'cancelled');
  const shop = done && !bezi ? nezruseno()[name] : '';
  if (done) return `${dlouho}<div class="note${shop ? ' warn' : ''}" data-el="zruseno">${shop ? icon('alert', 18) : ''}<p><b>Objednávka je zrušená.</b> Do tisku nepůjde. ${shop ? `<b data-el="storno-shopify">${shop === 'ne' ? 'V Shopify se zrušit nepovedlo.' : 'Nevíme, jestli se zrušila i v Shopify.'} Vrácení peněz ověřte v Shopify.</b>` : 'Pokud ji Shopify pořád ukazuje jako aktivní, zkuste zápis znovu.'}</p>
    <button type="button" class="btn btn-quiet" data-act="o-cancel-retry" data-arg="${esc(name)}" data-oid="${esc(oid)}" ${bezi ? 'disabled aria-busy="true"' : ''}>${icon('refresh', 18)}${bezi ? 'Zkouším…' : `Zrušit znovu v${NB}Shopify`}</button></div>`;
  if (sent) return `<div class="note warn" data-el="zrusit-nelze">${icon('alert', 18)}<p><b>Zrušit tady nejde:</b> ${count(sent, 'portrét už je', 'portréty už jsou', 'portrétů už je')} u tiskárny nebo dopravce. Domluvte se s tiskárnou a objednávku zrušte ručně v${NB}Shopify.</p></div>`;
  if (!f) return `<div class="row wrap-row" data-el="zrusit"><span class="grow"></span><button type="button" class="btn btn-quiet txt-bad" data-act="o-cancel-open" data-arg="${esc(name)}" data-oid="${esc(oid)}" data-k="o-cancel-open">${icon('x', 18)}Zrušit objednávku</button></div>`;
  return `<form class="card addr-form" data-submit="o-cancel-save" data-arg="${esc(name)}" data-oid="${esc(oid)}" data-el="zrusit-form">
    <p class="section-title" tabindex="-1" data-k="o-cancel-h">Zrušit objednávku ${esc(name)}</p>
    <ul class="adr-kde">${coSeStane(f, zaplaceno(oid))}</ul>
    ${nejasne ? `<div class="note warn">${icon('alert', 18)}<p><b>Není jisté, jestli už objednávku nemá tiskárna.</b> Nejdřív to dořešte v <a class="link" href="#/tisk">Tisku</a>, jinak se může vytisknout i po zrušení.</p></div>` : ''}
    <label class="label">Důvod<select class="input" data-change="o-cancel" data-arg="${esc(name)}" data-f="reason" data-k="o-cancel-reason">${CANCEL_REASON.map(([k, l]) => `<option value="${k}" ${f.reason === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="label">Poznámka (uloží se do Shopify jako interní)<input class="input" data-input="o-cancel" data-arg="${esc(name)}" data-f="note" data-k="o-cancel-note" value="${esc(f.note || '')}" maxlength="200" autocomplete="off"></label>
    <label class="row o-refund"><input type="checkbox" data-change="o-cancel" data-arg="${esc(name)}" data-f="refund" data-k="o-cancel-refund" ${f.refund ? 'checked' : ''}> Vrátit peníze na původní platební metodu</label>
    ${f.chyba ? `<div class="note warn" role="alert" data-el="storno-chyba">${icon('alert', 18)}<p>${esc(f.chyba)}</p></div>` : ''}${dlouho}
    <div class="row wrap-row"><span class="grow"></span><button type="button" class="btn" data-act="o-cancel-close" data-arg="${esc(name)}" ${bezi ? 'disabled' : ''}>Zpět</button>
      <button class="btn btn-danger" data-k="o-cancel-ok" ${bezi ? 'disabled aria-busy="true"' : ''}>${bezi ? 'Ruším…' : 'Zrušit objednávku'}</button></div></form>`;
}
const CANCEL_ERR = { ALREADY_AT_SUPPLIER: 'Část objednávky už je u tiskárny, tady ji zrušit nejde.', SUPPLIER_SEND_IN_PROGRESS: 'Zrovna se odesílá do tisku (nebo čeká na kontrolu odeslání). Zkuste to za minutu.', ALREADY_CANCELLED: 'Objednávka už je zrušená.', ORDER_NOT_FOUND: 'Objednávku jsem nenašel.' };
const RUSIM = new Map(); // právě běžící storna, drží až do konce volání (i 150 s): druhý klik nesmí poslat druhé
const DLOUHO = 'Trvá to déle než obvykle, čekáme na odpověď. Neposílejte to znovu, výsledek se tu ukáže.';
// Shopify storno nevzalo ('ne') nebo se odpověď ztratila ('nevime'). Detail to ze serveru nedostává, proto si to pamatuje prohlížeč, i po načtení stránky.
const NEZRUSENO = 'atelier.storno-shopify'; let nezrPamet = {};
const nezruseno = () => { try { return JSON.parse(localStorage.getItem(NEZRUSENO)) || nezrPamet; } catch { return nezrPamet; } };
const zapisNezruseno = (name, v) => { const m = { ...nezruseno() }; if (v) m[name] = v; else delete m[name]; nezrPamet = m; try { localStorage.setItem(NEZRUSENO, JSON.stringify(m)); } catch { /* zůstane aspoň do zavření stránky */ } };
const zaplaceno = oid => { const t = data.invoice ? use('order-paid:' + oid, () => data.invoice(oid)).data?.order : null; return t?.total ? new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: t.currency || 'CZK', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(t.total) : ''; };
const radek = (tone, ico, t) => `<li class="${tone}">${icon(ico, 16)}<span>${t}</span></li>`;
const coSeStane = (f, castka) => radek('is-ok', 'check', 'Do tisku nepůjde a zruší se v Shopify')
  + (f.refund ? radek('is-todo', 'coins', `<b>Peníze se vrátí zákazníkovi</b>${castka ? ` (zaplaceno bylo ${esc(castka)})` : ''}`) : radek('', 'coins', `<b>Peníze se nevrátí</b>${castka ? ` (zaplaceno bylo ${esc(castka)})` : ''}`))
  + radek('', 'mail', 'Zákazníkovi nic neodejde, napište mu sami');
async function runCancel(name, oid, body, f) {
  if (RUSIM.has(name)) return;
  RUSIM.set(name, { dlouho: false }); if (f) { f.busy = true; f.chyba = ''; } set({});
  const t = setTimeout(() => { RUSIM.get(name).dlouho = true; set({}); }, 45_000);
  try {
    const r = await data.cancelOrder({ order: name, ...body });
    if (ui.f.cancel) delete ui.f.cancel[name];
    const ok = r?.shopify?.status === 'requested'; zapisNezruseno(name, ok ? '' : 'ne');
    toast(ok ? `${name} zrušena: do tisku nepůjde, Shopify ji ruší${r.refund ? ' i s vrácením peněz' : ''}.` : `${name} do tisku nepůjde, ale v Shopify se zrušit nepovedla: ${r?.shopify?.error || 'neznámá chyba'}.${r?.refund ? ' Peníze ověřte v Shopify.' : ''}`, { tone: ok ? undefined : 'warn', ico: ok ? 'check' : 'alert', ms: 10000 });
  } catch (err) {
    if (nejiste(err) && !nezruseno()[name]) zapisNezruseno(name, 'nevime');
    const text = nejiste(err) ? NEJISTE.replace('se změna zapsala', 'se objednávka zrušila') : cesky(err, CANCEL_ERR, 'Zrušení se nepovedlo.');
    if (f) f.chyba = text;
    toast(text, { tone: 'warn', ico: 'alert', ms: 9000 });
  } finally { clearTimeout(t); RUSIM.delete(name); if (f) f.busy = false; reload('order'); } // i po chybě: ať je vidět skutečný stav
}

// Mails sent to KvikTisk before 19. 12. (history only): nothing new is written to them, print runs through the MGE API.
const SM_STAV = { draft: ['Neodesláno', 'neutral'], queued: ['Neodesláno', 'neutral'], sending: ['Neodesláno', 'neutral'], sent: ['Odesláno', 'ok'], failed: ['Neodesláno', 'bad'], cancelled: ['Zrušeno', 'neutral'] };
function kviktisk(o) {
  if (!WRITES || !data.supplierMails || !o?.cislo) return '';
  const list = use('smail:' + o.cislo, () => data.supplierMails(o.cislo)).data || [];
  return list.length ? `<div data-el="kviktisk-maily"><p class="section-title">Starší maily KvikTisku</p><ul class="mini">${list.map(m => `<li>${icon('mail', 16)}<span class="grow trunc" title="${esc(m.body)}">${esc(m.subject)}</span><span class="badge ${SM_STAV[m.status]?.[1] || 'neutral'}">${esc(SM_STAV[m.status]?.[0] || m.status)}</span><span class="muted tiny nowrap">${tShort(m.sent_at || m.created_at)}</span></li>`).join('')}</ul></div>` : '';
}

const SHOP_ADMIN = 'https://admin.shopify.com/store/e1b5tx-eu/orders/';
const sig = path => (path && data.signed ? use('sig:' + path, () => data.signed(path)).data : null);
// Fullscreen viewer with a close button (also used by the Inbox). Shows the preview at once, then swaps in the print file.
// nav (optional) = { i, n, go(dir), busy }: arrows + "3 / 12" through a group of pictures; without it nothing changes.
const lb = { url: '', alt: '', note: '', nav: null, req: 0 };
const lbArrow = (dir, off) => `<button type="button" class="btn btn-icon lb-go ${dir < 0 ? 'is-prev' : 'is-next'}" data-act="lb-nav" data-arg="${dir}" data-k="lb-go${dir}" aria-label="${dir < 0 ? 'Předchozí fotka' : 'Další fotka'}" ${off ? 'disabled' : ''}>${icon(dir < 0 ? 'arrowL' : 'arrowR')}</button>`;
const lbNav = v => (v ? `<div class="lb-nav">${lbArrow(-1, v.i <= 0)}<span class="lb-pos tnum" aria-label="Fotka ${v.i + 1} z ${v.n}">${v.i + 1} / ${v.n}</span>${lbArrow(1, v.i >= v.n - 1)}</div>` : '');
if (!window.__lbKeys) {
  window.__lbKeys = true;
  document.addEventListener('keydown', e => {
    const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!dir || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !lb.nav || !ui.modal || ui.modal.html !== lb.html) return;
    e.preventDefault(); lb.nav.go(dir);
  });
}
export const lightbox = (url, alt, note = '', nav = null) => { Object.assign(lb, { url, alt, note, nav }); const html = () => `<div class="layer-back lb-back" data-act="modal-cancel"></div>
  <div class="lightbox${lb.nav ? ' has-nav' + (lb.nav.busy ? ' is-busy' : '') : ''}" role="dialog" aria-modal="true" aria-label="${esc(lb.alt)}" data-el="nahled" data-layer>${lb.nav && !lb.url ? '<p class="lb-fail">Fotku se nepodařilo načíst.</p>' : `<img class="zoomable" src="${esc(lb.url)}" alt="${esc(lb.alt)}" data-act="modal-cancel" title="Kolečkem přiblížit, tažením posunout, dvojklik zpět">`}
    ${lb.note ? `<span class="lb-note tiny">${esc(lb.note)}</span>` : ''}${lbNav(lb.nav)}<button type="button" class="btn btn-icon lb-x" data-act="modal-cancel" aria-label="Zavřít" data-k="lb-x" data-autofocus>${icon('x')}</button></div>`; lb.html = html; set({ modal: { type: 'custom', over: true, html } }); return html; }; // returns this viewer's identity
async function openPrint(el) {
  const item = el.dataset.arg, thumb = el.dataset.thumb, alt = el.title || 'Portrét', me = ++lb.req; // a later click wins
  const pv = thumb && data.signed ? await data.signed(thumb).catch(() => null) : null;
  if (me !== lb.req) return;
  const mine = pv ? lightbox(pv, alt, el.dataset.file ? 'Načítám tiskový soubor…' : 'Tiskový soubor zatím není, je to náhled.') : null;
  if (!el.dataset.file || !data.printUrl) { if (!pv) toast('Náhled se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' }); return; }
  const u = await data.printUrl(item).catch(() => null);
  if (me !== lb.req || (pv && ui.modal?.html !== mine)) return; // this viewer was closed or replaced (another portrait, invoice…)
  if (u) lightbox(u, alt, 'Tiskový soubor');
  else if (pv) { lb.note = 'Tiskový soubor se nepodařilo načíst, je to náhled.'; set({}); }
  else toast('Soubor se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' });
}
// Row strip: every portrait of the order; a click opens it fullscreen.
const strip = o => (o.nahledy || []).length ? `<div class="o-strip">${o.nahledy.map((n, k) => { const u = sig(n.thumb);
  return `<button type="button" class="o-th" data-act="o-print" data-arg="${esc(n.item)}" data-thumb="${esc(n.thumb || '')}" data-file="${n.file ? 1 : ''}" title="${esc(label(o) + ' · ' + (k + 1) + (n.styl ? ' · ' + n.styl : ''))}">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : `<span class="o-pv-empty">${icon('eye', 16)}</span>`}</button>`; }).join('')}</div>` : '';
// Na kartě v seznamu jen první portrét a kolik jich je; ťuknutí na obrázek ho otevře celý, ostatní jsou v detailu.
const prvni = o => { const n = (o.nahledy || [])[0], u = n && sig(n.thumb), k = o.polozek || (o.nahledy || []).length;
  return n ? `<button type="button" class="o-th" data-act="o-print" data-arg="${esc(n.item)}" data-thumb="${esc(n.thumb || '')}" data-file="${n.file ? 1 : ''}" title="${esc(label(o) + (n.styl ? ' · ' + n.styl : ''))}" aria-label="Ukázat portrét ${esc(label(o))}">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : `<span class="o-pv-empty">${icon('eye', 16)}</span>`}${k > 1 ? `<b aria-label="${count(k, 'portrét', 'portréty', 'portrétů')}">${k}×</b>` : ''}</button>` : `<span class="o-th is-prazdny">${icon('image', 22)}</span>`; };
// Cesta objednávky v pěti krocích. Ukazuje nejpomalejší portrét, aby neslibovala víc, než je pravda.
const KROKY = ['Kontrola', 'Příprava', 'Tiskárna', 'Na cestě', 'Doma'], KROK_STAVU = { awaiting_qc: 0, queued: 1, preparing: 1, ready_to_print: 1, blocked: 1, nejasne: 2, submitted: 2 };
const cesta = list => { const l = list.filter(x => x.s !== 'cancelled'); if (!l.length) return '';
  const k = Math.min(...l.map(x => (x.s === 'fulfilled' ? (x.co === 'Doručeno' ? 4 : 3) : KROK_STAVU[x.s] ?? 1))), stoji = l.some(x => ['blocked', 'nejasne'].includes(x.s));
  return `<div class="ob-cesta" role="img" aria-label="${k === 4 ? 'Doručeno' : `Krok ${k + 1} z 5: ${KROKY[k]}`}${stoji ? ', stojí' : ''}">${KROKY.map((n, i) => `<span class="${i < k || k === 4 ? 'je' : i === k ? (stoji ? 'stoji' : 'ted') : ''}"><i></i><small>${n}</small></span>`).join('')}</div>`; };
// Order detail drawer. Also opened beside an Inbox conversation (close then goes back to the conversation).
const znovu = `<button type="button" class="btn" data-act="o-reload">${icon('refresh', 18)}Zkusit znovu</button>`;
// Kontakt: jméno, e-mail, telefon na jedno klepnutí. Stejný v rychlém i úplném detailu, aby nic neposkočilo.
const kontakt = (o, relace) => `<dl class="facts o-facts">
      <div><dt>Zákazník</dt><dd>${relace ? `<a class="link" href="#/zakaznici/${esc(relace)}" data-el="o-zakaznik" title="Otevřít účet zákazníka (galerie, všechny objednávky)">${esc(o?.jmeno || 'Účet zákazníka')}</a>` : esc(o?.jmeno || '—')}</dd></div>
      <div><dt>Telefon</dt><dd>${o?.telefon ? `<a class="link nowrap" href="tel:${esc(String(o.telefon).replace(/[^0-9+]/g, ''))}">${esc(o.telefon)}</a>` : '—'}</dd></div>
      <div><dt>E-mail</dt><dd>${o?.email ? `<button type="button" class="link o-mejl" data-act="o-mail" data-arg="${esc(o.email)}" data-el="o-email" title="Zprávy s tímto zákazníkem">${esc(o.email)}</button>` : '—'}</dd></div>
      <div><dt>Doručení</dt><dd>${esc([o?.mesto, o?.zeme].filter(Boolean).join(', ') || '—')}${o?.doprava ? `<span class="muted small o-doprava">${esc(o.doprava)}</span>` : ''}</dd></div>
    </dl>`;
// Než dorazí celý detail (adresa a zprávy trvají i vteřiny), ukáže se hned to, co už víme ze seznamu.
function rychly(id, res, close) {
  const n = digits(id), o = (peek('orders') || []).find(x => x.id === n || digits(x.cislo) === n), chyba = res.status === 'error';
  if (!o) return drawer({ el: 'detail-objednavky', label: 'Objednávka', title: `<h2>${chyba ? 'Objednávku se nepodařilo načíst' : 'Načítám objednávku…'}</h2>`, body: chyba ? `<div class="note warn">${icon('alert', 18)}<p>${esc(res.error?.message || 'Zkuste to znovu.')}</p></div>${znovu}` : '<div class="skeleton sk-block"></div>', close });
  const items = (o.nahledy || []).map(x => ({ stav: (o.stavy || []).length === 1 ? o.stavy[0] : null, hold: o.hold }));
  const kde = items.every(i => i.stav) ? kdeJe(null, items) : (o.stavy || []).flatMap(s => kdeJe(null, [{ stav: s }])).map(x => ({ ...x, n: 0, ...(x.s === 'cancelled' ? { veta: 'Část objednávky je zrušená.' } : {}) }));
  return drawer({ el: 'detail-objednavky', label: 'Objednávka ' + label(o), title: `<div class="row"><h2>${esc(label(o))}</h2>${stavBadge(mainState(o.stavy))}${flags(o)}</div>`, sub: `${count(o.polozek, 'portrét', 'portréty', 'portrétů')} · zaplaceno ${tShort(o.vytvoreno)}${chyba ? '' : ' · načítám podrobnosti…'}`,
    cls: 'je-velky', body: `<div class="od"><div class="od-portrety">${strip(o)}</div><div class="od-vse">${cesta(kde)}${kdeHtml(kde, o.zeme, label(o))}${chyba ? `<div class="note warn">${icon('alert', 18)}<p><b>Podrobnosti se nepodařilo načíst.</b> ${esc(res.error?.message || '')}</p></div>${znovu}` : ''}${kontakt(o, '')}${chyba ? '' : '<div class="skeleton sk-block"></div>'}</div></div>`, close });
}
// Co se s objednávkou dělo: skládá se z toho, co opravdu víme (server samostatnou historii kroků neposílá).
function prubeh(d, items) {
  const o = d.objednavka, out = (d.historie || []).map(e => ({ kdy: e.kdy, kdo: e.kdo, co: CO[e.co] || e.co, k: /reject|cancel|recall/.test(e.co) ? 'k-return' : /dispatched|delivered|submission/.test(e.co) ? 'k-ship' : '' }));
  if (!out.length) {
    out.push({ kdy: o?.vytvoreno || items[0].vytvoreno, co: 'Zaplaceno' });
    for (const t of [...new Set(items.map(i => i.predano_tiskarne).filter(Boolean))]) out.push({ kdy: t, co: 'Předáno tiskárně' + (items.length > 1 ? ` (${count(items.filter(i => i.predano_tiskarne === t).length, 'portrét', 'portréty', 'portrétů')})` : ''), k: 'k-ship' });
    for (const z of o?.adresa?.stav_zasilek?.zasilky || []) { if (z.predano_dopravci) out.push({ kdy: z.predano_dopravci, co: `Převzal dopravce ${z.dopravce || ''}`.trim(), k: 'k-ship' }); if (z.doruceno) out.push({ kdy: z.doruceno, co: 'Doručeno', k: 'k-ship' }); }
    for (const c of o?.adresa?.changes || []) out.push({ kdy: c.at, kdo: c.by, co: 'Změněna doručovací adresa' });
  }
  return out.sort((a, b) => new Date(b.kdy) - new Date(a.kdy));
}
// Data z minula: když server potvrdí totéž, nic se samo nepřekreslí. „Obnovuji…“ by zůstalo a tlačítko ke zkopírování by chybělo.
const cekaNa = new Set();
const dokresli = res => { if (cekaNa.has(res)) return; cekaNa.add(res); const t = setInterval(() => { if (res.saved && !res.error) return; clearInterval(t); cekaNa.delete(res); set({}); }, 500); };
export function detail(id, close = '#/objednavky') {
  const res = use('order:' + id, () => data.order(id)), d = res.data;
  if (!d) return rychly(id, res, close);
  if (res.saved) dokresli(res);
  const o = d.objednavka, items = d.polozky || [];
  if (!items.length) return drawer({ el: 'detail-objednavky', label: 'Objednávka', title: '<h2>Objednávka nenalezena</h2>', body: empty({ art: artSearch(), title: 'Nic tu není', text: LIVE ? 'Ve výrobě není žádný portrét s tímhle číslem.' : 'Tahle objednávka patří do ukázkových dat jiné obrazovky.' }), close });
  const name = o?.cislo || '#' + id, stitky = [...new Set(items.map(i => stavKusu(o, i)))];
  const hold = items.some(i => i.hold) || d.hold_shopify?.aktivni, reason = items.find(i => i.hold && i.duvod)?.duvod;
  const kontaktni = o && { ...o, telefon: o.adresa?.phone || (peek('orders') || []).find(x => x.id === o.shopify_id)?.telefon || null }, kroky = prubeh(d, items);
  const polozka = (i, k) => { const u = sig(i.thumb); return `<li class="item item-pv" data-el="polozka-${k}">
        <button type="button" class="o-pv" data-act="o-print" data-arg="${esc(i.item || '')}" data-thumb="${esc(i.thumb || '')}" data-file="${i.tiskovy_soubor ? 1 : ''}" title="${i.tiskovy_soubor ? 'Otevřít tiskový soubor' : 'Tiskový soubor zatím není, otevře se náhled'}" ${i.item || i.thumb ? '' : 'disabled'}>${u ? `<img src="${esc(u)}" alt="Portrét ${esc(name)}" loading="lazy">` : `<span class="o-pv-empty">${icon('eye', 20)}</span>`}</button>
        <div class="item-txt"><div class="row wrap-row"><b>${esc(MATERIAL[i.material] || i.material || 'Portrét')}${i.rozmer_cm ? ' ' + esc(String(i.rozmer_cm).replace('x', ' × ')) + NB + 'cm' : ''}</b>${pcode(i.kod)}${stavKusu(o, i)}${i.platba && i.platba !== 'paid' ? `<span class="badge bad">${i.platba === 'refunded' ? 'Vráceno' : 'Platba zrušena'}</span>` : ''}</div>
        <div class="muted small">Kontrola: ${esc(QC[i.qc] || i.qc || '—')} · tiskový soubor ${i.tiskovy_soubor ? 'připraven' : 'chybí'}${i.revize > 1 ? ' · revize ' + i.revize : ''}${i.original_px && i.original_px !== 'x' ? ' · originál ' + esc(i.original_px.replace('x', ' × ')) + NB + 'px' : ''}</div>
        ${i.predano_tiskarne ? `<div class="muted small">Předáno tiskárně ${tShort(i.predano_tiskarne)} · ${i.gls ? 'GLS ' + esc(i.gls) : 'číslo GLS zatím není'}</div>` : ''}
        ${i.duvod && !i.hold ? `<div class="muted small">Poznámka z kontroly: ${esc(DUVOD[i.duvod] || i.duvod)}</div>` : ''}</div>
        ${i.pozadavek_na_upravu ? `<div class="note">${icon('return', 18)}<p><b>Žádost o úpravu:</b> ${esc(i.pozadavek_na_upravu)}</p></div>` : ''}</li>`; };
  const kde = kdeJe(o, items);
  const portrety = `<div class="od-portrety"><h3 class="sr">${count(items.length, 'portrét', 'portréty', 'portrétů')}</h3>
      <ul class="items">${items.map(polozka).join('')}</ul></div>`;
  const body = `<div class="od">${portrety}<div class="od-vse">
    ${cesta(kde)}
    ${kdeHtml(kde, o?.zeme, name, !!o?.adresa?.stav_zasilek && !(d.nenacteno || []).includes('adresa') && !res.saved && !res.error)}
    ${hold ? `<div class="note warn">${icon('pause', 18)}<p><b>Pozastaveno${d.hold_shopify?.refund ? ' kvůli vrácení peněz' : d.hold_shopify?.zruseno ? ' kvůli stornu' : ''}.</b> ${esc(DUVOD[reason] || reason || 'Do tisku nepůjde, dokud ji někdo neuvolní.')}</p></div>` : ''}
    ${o?.poznamka_zakaznika ? `<div class="note">${icon('chat', 18)}<p><b>Poznámka zákazníka:</b> ${esc(o.poznamka_zakaznika)}</p></div>` : ''}
    ${kontakt(kontaktni, (o?.relace || [])[0])}
    ${o?.email || (o?.relace || []).length ? `<div class="row wrap-row" data-el="o-zakaznik-akce">${(o.relace || []).map((r, k, all) => `<a class="btn btn-sm" href="#/zakaznici/${esc(r)}">${icon('people', 16)}Účet zákazníka${all.length > 1 ? ' ' + (k + 1) : ''}</a>`).join('')}${o.email ? `<button type="button" class="btn btn-sm" data-act="o-mail" data-arg="${esc(o.email)}">${icon('chat', 16)}Zprávy se zákazníkem</button>` : ''}</div>` : ''}
    ${adresa(o, id, (d.nenacteno || []).includes('adresa'))}
    <div><p class="section-title">Průběh</p><ol class="timeline">${kroky.map(e => `<li class="krok ${e.k || ''}"><div class="t">${tShort(e.kdy)}${e.kdo ? ' · ' + osoba(e.kdo) : ''}</div><div class="x">${esc(e.co)}</div></li>`).join('')}</ol></div>
    ${(d.shopify_sync || []).length ? `<div><p class="section-title">Zápis stavu do Shopify</p><ul class="mini">${d.shopify_sync.map(s => `<li><span class="dot ${s.stav === 'done' ? '' : s.stav === 'failed' ? 'bad' : 'warn'}"></span><span class="grow">${esc({ in_progress: 'Ve výrobě', handoff: 'Předáno dopravci', fulfil: 'Odesláno' }[s.akce] || s.akce)} · ${esc({ done: 'zapsáno', failed: 'selhalo', queued: 've frontě', leased: 'zapisuje se' }[s.stav] || s.stav)}${s.chyba ? ' · ' + esc(String(s.chyba).slice(0, 120)) : ''}</span><span class="muted tiny">${tShort(s.kdy)}</span></li>`).join('')}</ul></div>` : ''}
    ${(d.nenacteno || []).some(x => x !== 'adresa') ? `<p class="muted small">Nenačetlo se: ${esc(d.nenacteno.filter(x => x !== 'adresa').map(x => ({ 'zprávy': 'zprávy k objednávce', shopify: 'zápis stavu do Shopify' }[x] || x)).join(', '))}. <button type="button" class="link" data-act="o-reload">Zkusit znovu</button></p>` : ''}
    ${(d.zpravy || []).length ? `<div><p class="section-title">Zprávy k objednávce</p><ul class="mini">${d.zpravy.map(m => `<li>${icon(m.smer === 'out' ? 'send' : 'mail', 16)}<a class="link grow trunc" href="#/inbox/${esc(m.id)}">${esc(m.predmet || '(bez předmětu)')}</a><span class="muted tiny nowrap">${esc((MSG[m.stav] || [m.stav])[0])} · ${dShort(m.kdy)}</span></li>`).join('')}</ul></div>` : ''}
    ${kviktisk(o)}
    ${zrusit(o, items, id)}</div></div>`;
  const foot = `${data.invoice ? `<button type="button" class="btn" data-act="o-inv-open" data-arg="${esc(id)}" data-el="faktura-otevrit">${icon('download', 18)}Faktura</button>` : ''}<button type="button" class="btn" data-act="discuss" data-arg="Podívej se na objednávku ${esc(name)}. V jakém je stavu, co ji drží a co navrhuješ?">${icon('spark', 18)}<span><span class="m-hide">Probrat s${NB}</span>Tužk<span class="m-hide">ou</span><span class="m-only">a</span></span></button>
    ${o?.shopify_id ? `<a class="btn btn-primary" href="${SHOP_ADMIN}${esc(o.shopify_id)}" target="_blank" rel="noopener" data-k="o-shopify" aria-label="Otevřít v Shopify"><span><span class="m-hide">Otevřít v${NB}</span>Shopify</span>${icon('arrowR', 18)}</a>` : `<a class="btn btn-primary" href="${OLD_ADMIN_URL}/#/orders" target="_blank" rel="noopener" data-k="o-step">Otevřít v${NB}současném adminu${icon('arrowR', 18)}</a>`}`;
  return drawer({ el: 'detail-objednavky', label: 'Objednávka ' + name, title: `<div class="row">${o?.shopify_id ? `<h2><a class="link" href="${SHOP_ADMIN}${esc(o.shopify_id)}" target="_blank" rel="noopener" title="Otevřít v Shopify">${esc(name)}</a></h2>` : `<h2>${esc(name)}</h2>`}${stitky.length > 1 ? stavBadge(mainState(items.map(i => i.stav))) : stitky[0]}</div>`, sub: `${o?.jmeno ? `<b>${esc(o.jmeno)}</b>, ` : ''}${count(items.length, 'portrét', 'portréty', 'portrétů')}, zaplaceno ${tShort(o?.vytvoreno || items[0].vytvoreno)}${res.busy ? ' · obnovuji…' : ''}`, body, foot, close, cls: 'je-velky' });
}

// Hledání: číslo s # i bez, kód portrétu, jméno v jakémkoli pořadí a bez diakritiky, e-mail, telefon s mezerami i předvolbou.
const tel = v => digits(v).replace(/^00/, '').replace(/^42[01](?=\d{6})/, '').replace(/^0(?=\d{6})/, '');
export function najdi(all, dotaz, kody = {}) {
  const q = norm(dotaz).trim().replace(/^#\s*/, ''); if (!q) return all;
  const cislice = /^[\d\s+()/.-]+$/.test(q), qd = digits(q), qt = tel(q), slova = q.split(/\s+/);
  const rank = o => {
    const c = digits(o.cislo);
    if (cislice) return !qd ? 0 : c === qd || o.id === qd ? 5 : (kody[o.id] || []).includes(qd) ? 4 : qd.length >= 6 && tel(o.telefon).includes(qt) ? 3 : qd.length < 5 && c.startsWith(qd) ? 2 : (qd.length > 1 && c.includes(qd)) || (qd.length >= 3 && norm(o.emaily).includes(qd)) || (qd.length >= 9 && String(o.id).startsWith(qd)) ? 1 : 0;
    const kde = norm([o.cislo, o.jmeno, o.emaily, o.zeme, DUVOD[o.duvod] || o.duvod].join(' '));
    return slova.every(w => kde.includes(w)) ? 2 : 0;
  };
  return all.map(o => [rank(o), o]).filter(x => x[0]).sort((a, b) => b[0] - a[0] || new Date(b[1].vytvoreno) - new Date(a[1].vytvoreno)).map(x => x[1]);
}
// Kódy portrétů nejsou v seznamu objednávek, ale ve společném seznamu položek, který už je stažený: nic navíc se nevolá.
const kodyPodle = its => { const m = {}; for (const i of its || []) if (i.code) (m[String(i.shopify_order_id)] ||= []).push(String(i.code)); return m; };
let vysledek = []; // co je po hledání první: Enter to otevře
let cipyStav = ''; // filtr, ke kterému je řádek stavů dorolovaný
addEventListener('hashchange', () => { if (!/^#\/objednavky/.test(location.hash)) cipyStav = ''; });
// Enter v hledání otevře první nález; Enter podržený po otevření potvrzení nesmí rovnou potvrdit storno nebo adresu.
if (!window.__oKeys) {
  window.__oKeys = true;
  // Dvojklik na „Změnit“ v potvrzení: druhý klik padne na plochu pod oknem a zavřel by detail i s výsledkem.
  addEventListener('click', e => { if (e.detail > 1 && e.target.matches?.('.layer-back')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    if (e.repeat && ui.modal?.type === 'confirm') { e.preventDefault(); return; }
    if (e.target.dataset?.k === 'orders-q' && !e.isComposing && ui.q.orders?.trim() && vysledek[0]) { e.preventDefault(); e.target.blur(); go('objednavky/' + vysledek[0]); }
    if (e.target.matches?.('[data-el="zrusit-form"] input')) e.preventDefault(); // storno jen tlačítkem, ne Enterem z poznámky
  }, true);
}

export default {
  title: ({ r }) => (r.params[0] && r.params[0] !== 's' ? '#' + r.params[0] + ' · Objednávky' : 'Objednávky'),
  render({ r }) {
    if (r.params[0] === 's' && STAV[r.params[1]]) ui.f.ordStav = r.params[1];
    const res = use('orders', data.orders), all = res.data, stav = cur(), q = (ui.q.orders || '').trim(), limit = ui.f.ordersLimit || 40, now = Date.now();
    const head = lede => `<header class="ob-hlava"><h1>Koho hledáš?</h1><p class="slabe">${lede}</p></header>`;
    if (!all) return `<div class="page orders">${head(res.status === 'error' ? 'Objednávky se nepodařilo načíst.' : 'Načítám objednávky…')}
      ${res.status === 'error' ? empty({ art: artSearch(), title: 'Data nejsou k dispozici', text: res.error?.message || '', action: '<button type="button" class="btn" data-act="o-reload">Zkusit znovu</button>' }) : '<div class="skeleton sk-block"></div>'}</div>`;
    const fresh = all.filter(o => !o.stary);
    const vStavu = l => (stav === 'all' ? l : l.filter(o => hasState(o, stav)));
    let os, jinde = false, mimo = 0;
    if (q) {
      const kody = /^#?\s*\d{5}$/.test(q) && data.items ? use('orders-kody', () => data.items().then(kodyPodle)) : null, vse = najdi(all, q, kody?.data || {});
      os = vStavu(vse); if (!os.length && vse.length) { os = vse; jinde = true; } else mimo = vse.length - os.length; // volající čeká: radši ukázat mimo filtr než „nic tu není“
    } else {
      const oldestFirst = stav !== 'all' && stav !== 'fulfilled';
      os = vStavu(all).filter(o => !o.stary).sort((a, b) => (oldestFirst ? 1 : -1) * (new Date(a.vytvoreno) - new Date(b.vytvoreno)));
    }
    vysledek = q ? os.slice(0, 1).map(o => o.id) : [];
    const open = all.filter(o => !o.stary && (o.stavy || []).some(s => s !== 'fulfilled' && s !== 'cancelled')).length;
    const karta = o => { const s = stav !== 'all' && !jinde ? stav : mainState(o.stavy), fl = flags(o), more = (o.stavy || []).filter(x => x !== s), zakaz = hasState(o, 'submitted') || hasState(o, 'fulfilled');
      return `<li class="ob-karta click" data-act="nav" data-arg="#/objednavky/${esc(o.id)}" data-el="objednavka-${esc(o.id)}">${prvni(o)}
        <div class="ob-text"><a class="row-link" href="#/objednavky/${esc(o.id)}" data-k="ol-${esc(o.id)}"><b>${esc(o.jmeno || label(o))}</b></a>
          <span class="slabe">${o.jmeno ? esc(label(o)) + ', ' : ''}${tShort(o.vytvoreno)}</span>
          <span class="ob-stav">${stavBadge(s)}${more.length ? `<small class="slabe">+ ${more.map(x => esc((STAV[x] || [x])[0].toLowerCase())).join(', ')}</small>` : ''}${fl}</span>
          ${zakaz ? `<div class="ob-tisk">${printer(o, now)}</div>` : ''}</div></li>`; };
    return `<div class="page orders${q ? ' is-q' : ''}">
      ${head(`${count(open, 'objednávka je', 'objednávky jsou', 'objednávek je')} na cestě k${NB}zákazníkovi.<span class="m-hide"> Starší najdeš hledáním.</span>`)}
      <label class="ob-hled search"><span class="sr">Hledat objednávky</span><input class="input" data-search data-input="q" data-k="orders-q" value="${esc(ui.q.orders || '')}" placeholder="Jméno, číslo, telefon…" title="Číslo objednávky, jméno, e-mail, telefon nebo kód portrétu. Enter otevře první nález." autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search">${q ? `<button type="button" class="o-q-x" data-act="o-q-clear" aria-label="Smazat hledání">${icon('x', 20)}</button>` : icon('search', 24)}</label>
      ${res.error ? `<div class="note warn" data-el="stary-stav">${icon('alert', 18)}<p class="grow"><b>Nové údaje se nenačetly.</b> ${res.okAt ? `Vidíte stav z${NB}${tShort(res.okAt)}. ` : ''}${esc(res.error.message || '')}</p><button type="button" class="btn btn-sm" data-act="o-reload">Zkusit znovu</button></div>` : ''}
      <section data-el="seznam-objednavek">
        <div class="chips status-chips" role="group" aria-label="Stav" data-el="filtr-stav">${FILTERS.map(s => `<button type="button" class="chip" aria-pressed="${stav === s}" data-act="o-stav" data-arg="${s}">${s === 'all' ? 'Vše' : esc(STAV[s][0])}<span class="n">${num(s === 'all' ? fresh.length : fresh.filter(o => hasState(o, s)).length)}</span></button>`).join('')}</div>
        ${jinde ? `<p class="slabe o-jinde">Ve stavu „${esc(STAV[stav][0])}“ nic není, tohle je z${NB}ostatních objednávek.</p>` : mimo ? `<p class="slabe o-jinde">Jen stav „${esc(STAV[stav][0])}“. <button type="button" class="link" data-act="o-stav" data-arg="all">Ukázat i${NB}další nalezené (${num(mimo)})</button></p>` : ''}
        ${os.length ? `<ul class="ob-karty">${os.slice(0, limit).map(karta).join('')}</ul>
          ${os.length > limit ? `<div class="more-row"><button type="button" class="tl ne" data-act="more-rows">Ukázat dalších ${Math.min(40, os.length - limit)} z${NB}${os.length - limit}</button></div>` : ''}`
          : empty({ art: artSearch(), title: 'Nic tu není', text: q ? `Na „${q}“ nesedí žádná objednávka. Zkus číslo, příjmení, e-mail nebo telefon.` : 'V tomhle stavu teď není žádná objednávka.', action: q || stav !== 'all' ? `<button type="button" class="btn" data-act="reset-filters">${q ? 'Smazat hledání' : 'Ukázat všechny'}</button>` : '' })}
        <p class="ob-dole"><a class="link" href="#/zakaznici">Zákazníci a jejich galerie</a><button type="button" class="link" data-act="o-reload" ${res.busy ? 'disabled' : ''}>Obnovit</button></p>
      </section>
    </div>`;
  },
  layer: ({ r }) => (r.params[0] && r.params[0] !== 's' ? detail(r.params[0]) : ''),
  // Telefon: zapnutý filtr nesmí zůstat schovaný za okrajem posuvného řádku (odkaz z Dnes). Jen při změně filtru, ať řádek neskáče pod prstem.
  after() {
    const c = document.querySelector('.orders .status-chips'), a = c?.querySelector('[aria-pressed="true"]'); if (!a || cipyStav === cur()) return;
    cipyStav = cur(); const x = a.getBoundingClientRect(), b = c.getBoundingClientRect();
    if (x.right > b.right || x.left < b.left) c.scrollLeft += x.left - b.left - 16;
  },
  shared: ['lb-nav', 'o-mail', 'o-copy', 'o-reload', 'adr-copy', 'adr-done'], // the fullscreen picture and the order panel also open over other screens
  act: {
    'lb-nav': el => lb.nav?.go(Number(el.dataset.arg)),
    'o-stav': el => { ui.f.ordStav = el.dataset.arg; ui.f.ordersLimit = 40; go('objednavky'); set({}); },
    'o-reload': () => reload('order'),
    'o-q-clear': () => { ui.q.orders = ''; ui.f.ordersLimit = 40; set({}); document.querySelector('[data-k="orders-q"]')?.focus(); },
    'o-copy': el => (navigator.clipboard?.writeText(el.dataset.arg) || Promise.reject()).then(() => toast('Zkopírováno', { ico: 'check', ms: 2500 }), () => toast('Kopírování tu není povolené.', { tone: 'warn', ico: 'alert' })),
    'o-mail': el => { ui.q.inbox = el.dataset.arg; go('inbox'); },
    'more-rows': () => { ui.f.ordersLimit = (ui.f.ordersLimit || 40) + 40; set({}); },
    'reset-filters': () => { ui.f.ordStav = 'all'; ui.q.orders = ''; go('objednavky'); set({}); },
    discuss: el => discuss(el.dataset.arg),
    'o-print': el => openPrint(el),
    ...adresaAct,
    'o-addr-edit': el => { const id = el.dataset.oid, o = use('order:' + id, () => data.order(id)).data?.objednavka;
      if (!o?.adresa) return toast('Adresa se ještě načítá, zkuste to za chvíli.', { tone: 'warn', ico: 'alert' });
      const a = cista(o.adresa); (ui.f.addr ||= {})[el.dataset.arg] = { ...a, note: '', puvodni: a }; set({}); doZaberu('zmena-adresy', 'input'); },
    'o-inv-open': el => openInvoice(el.dataset.arg),
    'o-inv-issue': invoiceActs['o-inv-issue'],
    'o-inv-reset': invoiceActs['o-inv-reset'],
    'o-inv-again': invoiceActs['o-inv-again'],
    'o-cancel': el => { const f = ui.f.cancel?.[el.dataset.arg]; if (f && !f.busy) { f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; set({}); } },
    'o-cancel-open': el => { (ui.f.cancel ||= {})[el.dataset.arg] = { reason: 'CUSTOMER', note: '', refund: false }; set({}); doZaberu('zrusit-form', '.section-title'); },
    'o-cancel-close': el => { delete (ui.f.cancel ||= {})[el.dataset.arg]; set({}); },
    'o-cancel-save': async form => {
      const name = form.dataset.arg, oid = form.dataset.oid, f = ui.f.cancel?.[name]; if (!f || f.busy || RUSIM.has(name)) return;
      const ukol = { reason: f.reason, note: f.note, refund: !!f.refund }; // co člověk potvrdil, to se pošle
      if (!(await confirm({ title: 'Zrušit objednávku ' + name + '?', ok: f.refund ? 'Zrušit a vrátit peníze' : 'Zrušit bez vrácení peněz', cancel: 'Nerušit', tone: 'danger', el: 'potvrdit-zruseni', body: `<p>${esc((CANCEL_REASON.find(r => r[0] === f.reason) || [, ''])[1])}${f.note ? ' · ' + esc(f.note) : ''}</p><ul class="adr-kde">${coSeStane(f, zaplaceno(oid))}</ul><p class="muted small">Nejde vzít zpět.</p>` }))) return;
      await runCancel(name, oid, ukol, f);
    },
    'o-cancel-retry': async el => {
      if (RUSIM.has(el.dataset.arg)) return;
      if (!(await confirm({ title: 'Zrušit znovu v Shopify?', ok: 'Zkusit', el: 'potvrdit-zruseni-znovu', body: '<p class="muted small">V databázi už je zrušená. Zkusí se jen zápis do Shopify (se stejným nastavením vrácení peněz).</p>' }))) return;
      await runCancel(el.dataset.arg, el.dataset.oid, {}, null);
    },
    'o-addr-cancel': el => { delete (ui.f.addr ||= {})[el.dataset.arg]; set({}); },
    'o-addr-save': async form => {
      const name = form.dataset.arg, oid = form.dataset.oid, f = ui.f.addr?.[name]; if (!f || f.busy) return;
      const addr = cista(f), note = f.note || '', nyni = cista(use('order:' + oid, () => data.order(oid)).data?.objednavka?.adresa), zbyva = use('order:' + oid, () => data.order(oid)).data?.objednavka?.adresa?.stav_zasilek?.zmena_adresy_zbyva || [];
      const chybi = chybiAdrese(addr); if (chybi || stejna(addr, nyni)) { f.chyba = chybi || 'Adresa je stejná jako dosud, není co ukládat.'; set({}); return; }
      const zmeny = FIELDS.filter(([k]) => addr[k] !== nyni[k]), pozor = divne(addr);
      if (!(await confirm({ title: 'Změnit doručení ' + name + '?', ok: 'Změnit', el: 'potvrdit-adresu', body: `<dl class="o-zmeny">${zmeny.map(([k, l]) => `<div><dt>${l.replace(/ \(.*/, '')}</dt><dd>${nyni[k] ? `<s>${esc(nyni[k])}</s> ` : ''}<b>${esc(addr[k] || 'smazat')}</b></dd></div>`).join('')}</dl>
        ${pozor.length ? `<p class="small txt-bad"><b>Zkontrolujte:</b> ${esc(pozor.join(', '))}.</p>` : ''}<ul class="adr-kde">${radek('is-ok', 'check', 'Změní se u nás a v Shopify')}${zbyva.length ? radek('is-todo', 'alert', `<b>Nezmění se ${esc(zbyvaText(zbyva))}</b>, zůstane vám to jako krok k dotažení`) : ''}${radek('', 'mail', 'Zákazníkovi nic neodejde')}</ul>` }))) return;
      if (ui.f.addr[name] !== f || f.busy) return;
      f.busy = true; f.chyba = ''; f.nejiste = false; set({});
      try {
        const r = await sLimitem(data.changeAddress(name, addr, note)), hotovo = r?.shopify?.status === 'done', zb = r?.zbyva || [];
        delete ui.f.addr[name];
        toast(hotovo ? (zb.length ? `Adresa zapsaná u nás a v Shopify. Zbývá ${zbyvaText(zb)}.` : 'Adresa změněná u nás i v Shopify') : `Adresa je zapsaná u nás, v Shopify ne${r?.shopify?.error ? ' (' + r.shopify.error + ')' : ''}. Opravte ji tam ručně.`, { tone: hotovo && !zb.length ? undefined : 'warn', ico: hotovo && !zb.length ? 'check' : 'alert', ms: 10000 });
      } catch (err) {
        f.busy = false; f.nejiste = nejiste(err); f.chyba = f.nejiste ? NEJISTE : cesky(err, {}, 'Změna adresy se nepovedla.');
        toast(f.chyba, { tone: 'warn', ico: 'alert', ms: 8000 });
      }
      set({}); poZmene(name); // i po chybě: ať je vidět, co je opravdu zapsané
    },
  },
  input: { q: el => { ui.q.orders = el.value; ui.f.ordersLimit = 40; set({}); }, 'o-addr': el => { const f = ui.f.addr?.[el.dataset.arg]; if (f) f[el.dataset.f] = el.value; }, 'o-cancel': el => { const f = ui.f.cancel?.[el.dataset.arg]; if (f) f[el.dataset.f] = el.value; }, 'o-inv': invoiceActs['o-inv'] },
};
