// Objednávky: the real production pipeline. One row per Shopify order, states come from order_items.production_status.
// Read-only: approving, releasing holds and handing over to the printer stay in the current admin until writes are approved.
import { ui, set, drawer, empty, toast, confirm } from '../ui.js';
import { esc, num, count, norm, NB, pcode } from '../format.js';
import { osoba } from '../ucet.js';
import { icon } from '../icons.js';
import { artSearch } from '../art.js';
import { go } from '../router.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { LIVE, OLD_ADMIN_URL, WRITES } from '../config.js';
import { STAV, STAV_ORDER, mainState, stavBadge, QC, DUVOD, CO, MATERIAL, MSG, tShort, dShort, age, hoursBetween } from '../live.js';
import { discuss } from '../tuzka.js';
import { openInvoice, invoiceActs } from '../faktura.js';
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

// Delivery address: current one + change form (DB and Shopify together; KvikTisk only by mail if already handed over).
const FIELDS = [['name', 'Jméno a příjmení'], ['company', 'Firma'], ['address1', 'Ulice a číslo'], ['address2', 'Doplněk adresy'], ['city', 'Město'], ['zip', 'PSČ'], ['country_code', 'Země (CZ/SK)'], ['phone', 'Telefon']];
const oneLine = a => [a.name, a.company, a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(' '), a.country_code].filter(Boolean).join(', ');
function adresa(o, items, oid) {
  const a = o?.adresa; if (!a) return '';
  const name = o.cislo, f = (ui.f.addr ||= {})[name], sent = items.filter(i => ['submitted', 'fulfilled'].includes(i.stav)).length;
  const last = (a.changes || [])[0];
  if (!f) return `<div class="note" data-el="adresa"><p><b>Doručovací adresa:</b> ${esc(oneLine(a))}${a.phone ? ' · tel. ' + esc(a.phone) : ''}${last ? `<br><span class="muted small">Změněno ${tShort(last.at)} (${esc(String(last.by || '').split('@')[0])}), Shopify ${last.shopify === 'done' ? 'zapsáno' : last.shopify === 'failed' ? 'NEZAPSÁNO' : 'čeká'}</span>` : ''}</p>
    ${WRITES && data.changeAddress ? `<button type="button" class="btn btn-quiet" data-act="o-addr-edit" data-arg="${esc(name)}" data-oid="${esc(oid)}">${icon('truck', 18)}Změnit</button>` : ''}</div>`;
  return `<form class="card addr-form" data-submit="o-addr-save" data-arg="${esc(name)}" data-oid="${esc(oid)}" data-el="zmena-adresy">
    <p class="section-title">Změna doručení</p>
    ${sent ? `<div class="note warn">${icon('alert', 18)}<p>${count(sent, 'portrét už je', 'portréty už jsou', 'portrétů už je')} u KvikTisku. Adresa se změní v DB a Shopify, tiskárně ji musíte poslat mailem.</p></div>` : ''}
    <div class="addr-grid">${FIELDS.map(([k, l]) => `<label class="label">${l}<input class="input" data-input="o-addr" data-arg="${esc(name)}" data-f="${k}" value="${esc(f[k] ?? '')}" maxlength="200"></label>`).join('')}</div>
    <label class="label">Poznámka (odkud změna je, např. mail zákazníka)<input class="input" data-input="o-addr" data-arg="${esc(name)}" data-f="note" value="${esc(f.note || '')}" maxlength="300"></label>
    <div class="row wrap-row"><span class="grow"></span><button type="button" class="btn" data-act="o-addr-cancel" data-arg="${esc(name)}">Zrušit</button>
      <button class="btn btn-primary" ${f.busy ? 'disabled' : ''}>${f.busy ? 'Ukládám…' : 'Uložit do DB a Shopify'}</button></div></form>`;
}

// Manual cancel (Jakub 8. 12.): nothing goes to KvikTisk and the order is cancelled in Shopify. Only after the confirm dialog.
// Anything already at KvikTisk = warning only (the DB refuses it too: ALREADY_AT_SUPPLIER).
const CANCEL_REASON = [['CUSTOMER', 'Zákazník si to rozmyslel'], ['STAFF', 'Chyba na naší straně'], ['OTHER', 'Jiný důvod']];
function zrusit(o, items, oid) {
  if (!WRITES || !data.cancelOrder) return '';
  const name = o?.cislo || '#' + oid, f = (ui.f.cancel ||= {})[name];
  const sent = items.filter(i => ['submitted', 'fulfilled'].includes(i.stav) || i.predano_tiskarne).length;
  const done = items.length && items.every(i => i.stav === 'cancelled');
  if (done) return `<div class="note" data-el="zruseno"><p><b>Objednávka je zrušená.</b> Do tisku nepůjde. Pokud ji Shopify pořád ukazuje jako aktivní, zkuste zápis znovu.</p>
    <button type="button" class="btn btn-quiet" data-act="o-cancel-retry" data-arg="${esc(name)}" data-oid="${esc(oid)}">${icon('refresh', 18)}Zrušit znovu v${NB}Shopify</button></div>`;
  if (sent) return `<div class="note warn" data-el="zrusit-nelze">${icon('alert', 18)}<p><b>Zrušit tady nejde:</b> ${count(sent, 'portrét už je', 'portréty už jsou', 'portrétů už je')} u KvikTisku. Napište jim mail (níže) a objednávku zrušte ručně v${NB}Shopify.</p></div>`;
  if (!f) return `<div class="row wrap-row" data-el="zrusit"><span class="grow"></span><button type="button" class="btn btn-quiet txt-bad" data-act="o-cancel-open" data-arg="${esc(name)}">${icon('x', 18)}Zrušit objednávku</button></div>`;
  return `<form class="card addr-form" data-submit="o-cancel-save" data-arg="${esc(name)}" data-oid="${esc(oid)}" data-el="zrusit-form">
    <p class="section-title">Zrušit objednávku ${esc(name)}</p>
    <p class="muted small">Nepůjde do tisku (vyřadí se z várky i fronty pro KvikTisk) a zruší se v${NB}Shopify. Zákazníkovi Shopify nic nepošle.</p>
    <label class="label">Důvod<select class="input" data-change="o-cancel" data-arg="${esc(name)}" data-f="reason">${CANCEL_REASON.map(([k, l]) => `<option value="${k}" ${f.reason === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="label">Poznámka (uloží se do Shopify jako interní)<input class="input" data-input="o-cancel" data-arg="${esc(name)}" data-f="note" value="${esc(f.note || '')}" maxlength="200"></label>
    <label class="row"><input type="checkbox" data-change="o-cancel" data-arg="${esc(name)}" data-f="refund" ${f.refund ? 'checked' : ''}> Vrátit peníze na původní platební metodu</label>
    <div class="row wrap-row"><span class="grow"></span><button type="button" class="btn" data-act="o-cancel-close" data-arg="${esc(name)}">Zpět</button>
      <button class="btn btn-primary" ${f.busy ? 'disabled' : ''}>${f.busy ? 'Ruším…' : 'Zrušit objednávku'}</button></div></form>`;
}
const CANCEL_ERR = { ALREADY_AT_SUPPLIER: 'Část objednávky už je u KvikTisku, tady ji zrušit nejde. Napište jim mail.', SUPPLIER_SEND_IN_PROGRESS: 'Zrovna se odesílá KvikTisku (nebo čeká na kontrolu odeslání). Zkuste to za minutu, případně napište KvikTisku.', ALREADY_CANCELLED: 'Objednávka už je zrušená.', ORDER_NOT_FOUND: 'Objednávku jsem nenašel.' };
async function runCancel(name, oid, body, f) {
  try {
    const r = await data.cancelOrder({ order: name, ...body });
    if (ui.f.cancel) delete ui.f.cancel[name];
    const ok = r.shopify?.status === 'requested';
    toast(ok ? `${name} zrušena: do tisku nepůjde, Shopify ji ruší${r.refund ? ' i s vrácením peněz' : ''}.` : `${name} zrušena v DB (do tisku nepůjde), ale Shopify se nepovedlo: ${r.shopify?.error || 'neznámá chyba'}`, { tone: ok ? undefined : 'warn', ico: ok ? 'check' : 'alert', ms: 10000 });
    reload('order:' + oid); reload('order');
  } catch (err) { if (f) f.busy = false; set({}); toast(CANCEL_ERR[err.message] || err.message || 'Zrušení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
}

// Mails to KvikTisk: prepared drafts (edit + send) and a free mail with templates. Sent from business@ by n8n, CC vyroba@.
const SM_STAV = { draft: ['Návrh', 'neutral'], queued: ['Odesílá se', 'warn'], sending: ['Odesílá se', 'warn'], sent: ['Odesláno', 'ok'], failed: ['NEODESLÁNO, zkontrolujte', 'bad'], cancelled: ['Zrušeno', 'neutral'] };
const SIGN = '\n\nDěkujeme,\nnechsenakreslit.cz';
function smTemplate(kind, o, items) {
  const n = String(o?.cislo || '').replace(/[^0-9]/g, ''), ref = 'NSL-' + n, a = o?.adresa || {};
  const its = items.map((i, k) => `${ref}-${k + 1}${i.rozmer_cm || i.kod ? ' (' + [i.rozmer_cm, i.kod && 'kód ' + i.kod].filter(Boolean).join(', ') + ')' : ''}`).join(', ');
  if (kind === 'address_change') return { kind, subject: `DŮLEŽITÉ: ${ref} – změna doručovací adresy`, body: `Dobrý den,\n\nDŮLEŽITÉ – u objednávky ${ref} (${its}) prosíme o změnu doručovací adresy na:\n\n${[a.name, a.company, a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(' '), a.country_code && a.country_code !== 'CZ' ? a.country_code : ''].filter(Boolean).join('\n')}${a.phone ? '\ntel. ' + a.phone : ''}\n\nPokud už zásilka odešla, dejte nám prosím číslo GLS, přesměrujeme ji sami. Prosíme o krátké potvrzení.${SIGN}` };
  if (kind === 'status_query') return { kind, subject: `${ref} – dotaz na stav objednávky`, body: `Dobrý den,\n\nprosíme o informaci, v jakém stavu je objednávka ${ref} (${its}). Pokud už odešla, pošlete nám prosím číslo GLS.${SIGN}` };
  return { kind: 'other', subject: `${ref} – `, body: `Dobrý den,\n\nu objednávky ${ref} ${SIGN}` };
}
function kviktisk(o, items, oid) {
  if (!WRITES || !data.supplierMails || !o?.cislo) return '';
  const name = o.cislo, res = use('smail:' + name, () => data.supplierMails(name)), list = res.data || [], ed = (ui.f.smail ||= {});
  const form = (key, m, draft) => { const e = (ed[key] ||= { subject: m.subject, body: m.body, kind: m.kind || 'other' });
    return `<form class="card addr-form" data-submit="sm-send" data-arg="${esc(key)}" data-order="${esc(name)}" data-el="mail-kviktisku">
      <div class="row wrap-row"><p class="section-title grow">${draft ? 'Připravený mail pro KvikTisk' : 'Nový mail pro KvikTisk'}</p>
        ${draft ? '' : ['address_change', 'status_query', 'other'].map(k => `<button type="button" class="chip" aria-pressed="${e.kind === k}" data-act="sm-tpl" data-arg="${esc(key)}" data-kind="${k}" data-order="${esc(name)}" data-oid="${esc(oid)}">${{ address_change: 'Změna adresy', status_query: 'Dotaz na stav', other: 'Vlastní' }[k]}</button>`).join('')}</div>
      <p class="muted small">Z business@ na nechsenakreslit@kviktisk.cz, v kopii vyroba@kviktisk.cz.</p>
      <label class="label">Předmět<input class="input" data-input="sm" data-arg="${esc(key)}" data-f="subject" value="${esc(e.subject)}" maxlength="300"></label>
      <label class="label">Text<textarea class="textarea" rows="9" data-input="sm" data-arg="${esc(key)}" data-f="body" maxlength="20000">${esc(e.body)}</textarea></label>
      <div class="row wrap-row"><span class="grow"></span>
        <button type="button" class="btn" data-act="${draft ? 'sm-cancel' : 'sm-close'}" data-arg="${esc(key)}" data-order="${esc(name)}">${draft ? 'Zahodit návrh' : 'Zavřít'}</button>
        <button class="btn btn-primary" ${e.busy ? 'disabled' : ''}>${icon('send', 18)}${e.busy ? 'Odesílám…' : 'Odeslat KvikTisku'}</button></div></form>`; };
  const drafts = list.filter(m => m.status === 'draft'), rest = list.filter(m => m.status !== 'draft');
  return `<div data-el="kviktisk-maily">
    ${drafts.map(m => form(m.id, m, true)).join('')}
    ${ed['new:' + name] ? form('new:' + name, ed['new:' + name], false) : `<div class="row"><button type="button" class="btn btn-quiet" data-act="sm-new" data-order="${esc(name)}" data-oid="${esc(oid)}">${icon('mail', 18)}Napsat KvikTisku</button></div>`}
    ${rest.length ? `<div><p class="section-title">Maily KvikTisku</p><ul class="mini">${rest.map(m => `<li>${icon('send', 16)}<span class="grow trunc" title="${esc(m.body)}">${esc(m.subject)}</span><span class="badge ${SM_STAV[m.status]?.[1] || 'neutral'}">${esc(SM_STAV[m.status]?.[0] || m.status)}</span><span class="muted tiny nowrap">${tShort(m.sent_at || m.created_at)}</span></li>`).join('')}</ul></div>` : ''}
  </div>`;
}

const SHOP_ADMIN = 'https://admin.shopify.com/store/e1b5tx-eu/orders/';
const sig = path => (path && data.signed ? use('sig:' + path, () => data.signed(path)).data : null);
// Fullscreen viewer with a close button (also used by the Inbox). Shows the preview at once, then swaps in the print file.
const lb = { url: '', alt: '', note: '', req: 0 };
export const lightbox = (url, alt, note = '') => { Object.assign(lb, { url, alt, note }); const html = () => `<div class="layer-back lb-back" data-act="modal-cancel"></div>
  <div class="lightbox" role="dialog" aria-modal="true" aria-label="${esc(lb.alt)}" data-el="nahled" data-layer><img class="zoomable" src="${esc(lb.url)}" alt="${esc(lb.alt)}" data-act="modal-cancel" title="Kolečkem přiblížit, tažením posunout, dvojklik zpět">
    ${lb.note ? `<span class="lb-note tiny">${esc(lb.note)}</span>` : ''}<button type="button" class="btn btn-icon lb-x" data-act="modal-cancel" aria-label="Zavřít" data-autofocus>${icon('x')}</button></div>`; set({ modal: { type: 'custom', over: true, html } }); return html; }; // returns this viewer's identity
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
// Order detail drawer. Also opened beside an Inbox conversation (close then goes back to the conversation).
export function detail(id, close = '#/objednavky') {
  const res = use('order:' + id, () => data.order(id)), d = res.data;
  if (!d) return drawer({ el: 'detail-objednavky', label: 'Objednávka', title: `<h2>${res.status === 'error' ? 'Objednávku se nepodařilo načíst' : 'Načítám objednávku…'}</h2>`, body: res.status === 'error' ? `<div class="note warn">${icon('alert', 18)}<p>${esc(res.error?.message || '')}</p></div>` : '<div class="skeleton sk-block"></div>', close });
  const o = d.objednavka, items = d.polozky || [];
  if (!items.length) return drawer({ el: 'detail-objednavky', label: 'Objednávka', title: '<h2>Objednávka nenalezena</h2>', body: empty({ art: artSearch(), title: 'Nic tu není', text: LIVE ? 'Ve výrobě není žádná položka s tímhle číslem.' : 'Tahle objednávka patří do ukázkových dat jiné obrazovky.' }), close });
  const name = o?.cislo || '#' + id, st = mainState(items.map(i => i.stav)), now = Date.now();
  const hold = items.some(i => i.hold) || d.hold_shopify?.aktivni, reason = items.find(i => i.duvod)?.duvod;
  const body = `
    ${hold ? `<div class="note warn">${icon('pause', 18)}<p><b>Pozastaveno${d.hold_shopify?.refund ? ' kvůli vrácení peněz' : d.hold_shopify?.zruseno ? ' kvůli stornu' : ''}.</b> ${esc(DUVOD[reason] || reason || 'Do tisku nepůjde, dokud ji někdo neuvolní.')}</p></div>` : ''}
    ${o?.poznamka_zakaznika ? `<div class="note">${icon('chat', 18)}<p><b>Poznámka zákazníka:</b> ${esc(o.poznamka_zakaznika)}</p></div>` : ''}
    <dl class="facts">
      <div><dt>Zákazník</dt><dd>${(o?.relace || [])[0] ? `<a class="link" href="#/zakaznici/${esc(o.relace[0])}" data-el="o-zakaznik" title="Otevřít účet zákazníka (galerie, všechny objednávky)">${esc(o?.jmeno || 'Účet zákazníka')}</a>` : esc(o?.jmeno || '—')}</dd></div>
      <div><dt>E-mail</dt><dd>${o?.email ? `<button type="button" class="link trunc" data-act="o-mail" data-arg="${esc(o.email)}" data-el="o-email" title="Zprávy s tímto zákazníkem v Inboxu">${esc(o.email)}</button>` : '—'}</dd></div>
      <div><dt>Doručení</dt><dd>${esc([o?.mesto, o?.zeme].filter(Boolean).join(', ') || '—')}</dd></div>
      <div><dt>Doprava</dt><dd>${esc(o?.doprava || '—')}</dd></div>
      <div><dt>Zaplaceno</dt><dd>${tShort(o?.vytvoreno || items[0].vytvoreno)}</dd></div>
    </dl>
    ${o?.email || (o?.relace || []).length ? `<div class="row wrap-row" data-el="o-zakaznik-akce">${(o.relace || []).map((r, k, all) => `<a class="btn btn-sm" href="#/zakaznici/${esc(r)}">${icon('people', 16)}Účet zákazníka${all.length > 1 ? ' ' + (k + 1) : ''}</a>`).join('')}${o.email ? `<button type="button" class="btn btn-sm" data-act="o-mail" data-arg="${esc(o.email)}">${icon('chat', 16)}Zprávy v${NB}Inboxu</button>` : ''}</div>` : ''}
    ${adresa(o, items, id)}
    ${kviktisk(o, items, id)}
    ${zrusit(o, items, id)}
    <div><p class="section-title">${count(items.length, 'portrét', 'portréty', 'portrétů')}</p>
      <ul class="items">${items.map((i, k) => { const u = sig(i.thumb); return `<li class="item item-pv" data-el="polozka-${k}">
        <button type="button" class="o-pv" data-act="o-print" data-arg="${esc(i.item || '')}" data-thumb="${esc(i.thumb || '')}" data-file="${i.tiskovy_soubor ? 1 : ''}" title="${i.tiskovy_soubor ? 'Otevřít tiskový soubor' : 'Tiskový soubor zatím není, otevře se náhled'}" ${i.item || i.thumb ? '' : 'disabled'}>${u ? `<img src="${esc(u)}" alt="Portrét ${esc(name)}" loading="lazy">` : `<span class="o-pv-empty">${icon('eye', 20)}</span>`}</button>
        <div class="item-txt"><div class="row wrap-row"><b>${esc(MATERIAL[i.material] || i.material || 'Portrét')}${i.rozmer_cm ? ' ' + esc(String(i.rozmer_cm).replace('x', ' × ')) + NB + 'cm' : ''}</b>${pcode(i.kod)}${stavBadge(i.stav)}${i.platba && i.platba !== 'paid' ? `<span class="badge bad">${i.platba === 'refunded' ? 'Vráceno' : 'Platba zrušena'}</span>` : ''}</div>
        <div class="muted small">Kontrola: ${esc(QC[i.qc] || i.qc || '—')} · tiskový soubor ${i.tiskovy_soubor ? 'připraven' : 'chybí'}${i.revize > 1 ? ' · revize ' + i.revize : ''}${i.original_px && i.original_px !== 'x' ? ' · originál ' + esc(i.original_px.replace('x', ' × ')) + NB + 'px' : ''}</div>
        ${i.predano_tiskarne ? `<div class="muted small">Předáno tiskárně ${tShort(i.predano_tiskarne)} · ${i.gls ? 'GLS ' + esc(i.gls) : 'číslo GLS zatím není'}</div>` : ''}
        ${i.pozadavek_na_upravu ? `<div class="note">${icon('return', 18)}<p><b>Žádost o úpravu:</b> ${esc(i.pozadavek_na_upravu)}</p></div>` : ''}
        ${i.duvod && !i.hold ? `<div class="muted small">Poznámka z kontroly: ${esc(DUVOD[i.duvod] || i.duvod)}</div>` : ''}</div></li>`; }).join('')}</ul></div>
    <div><p class="section-title">Průběh</p>${(d.historie || []).length ? `<ol class="timeline">${[...d.historie].reverse().map(e => `<li class="tl ${/reject|cancel|recall/.test(e.co) ? 'k-return' : /dispatched|delivered|submission/.test(e.co) ? 'k-ship' : ''}"><div class="t">${tShort(e.kdy)}${e.kdo ? ' · ' + osoba(e.kdo) : ''}</div><div class="x">${esc(CO[e.co] || e.co)}</div></li>`).join('')}</ol>` : '<p class="muted small">Zatím žádný zaznamenaný krok výroby.</p>'}</div>
    ${(d.shopify_sync || []).length ? `<div><p class="section-title">Zápis stavu do Shopify</p><ul class="mini">${d.shopify_sync.map(s => `<li><span class="dot ${s.stav === 'done' ? '' : s.stav === 'failed' ? 'bad' : 'warn'}"></span><span class="grow">${esc({ in_progress: 'Ve výrobě', handoff: 'Předáno dopravci', fulfil: 'Odesláno' }[s.akce] || s.akce)} · ${esc({ done: 'zapsáno', failed: 'selhalo', queued: 've frontě', leased: 'zapisuje se' }[s.stav] || s.stav)}${s.chyba ? ' · ' + esc(String(s.chyba).slice(0, 120)) : ''}</span><span class="muted tiny">${tShort(s.kdy)}</span></li>`).join('')}</ul></div>` : ''}
    ${(d.zpravy || []).length ? `<div><p class="section-title">Zprávy k objednávce</p><ul class="mini">${d.zpravy.map(m => `<li>${icon(m.smer === 'out' ? 'send' : 'mail', 16)}<a class="link grow trunc" href="#/inbox/${esc(m.id)}">${esc(m.predmet || '(bez předmětu)')}</a><span class="muted tiny nowrap">${esc((MSG[m.stav] || [m.stav])[0])} · ${dShort(m.kdy)}</span></li>`).join('')}</ul></div>` : ''}`;
  const foot = `${data.invoice ? `<button type="button" class="btn" data-act="o-inv-open" data-arg="${esc(id)}" data-el="faktura-otevrit">${icon('download', 18)}Faktura</button>` : ''}<button type="button" class="btn" data-act="discuss" data-arg="Podívej se na objednávku ${esc(name)}. V jakém je stavu, co ji drží a co navrhuješ?">${icon('spark', 18)}Probrat s${NB}Tužkou</button>
    ${o?.shopify_id ? `<a class="btn btn-primary" href="${SHOP_ADMIN}${esc(o.shopify_id)}" target="_blank" rel="noopener" data-k="o-shopify">Otevřít v${NB}Shopify${icon('arrowR', 18)}</a>` : `<a class="btn btn-primary" href="${OLD_ADMIN_URL}/#/orders" target="_blank" rel="noopener" data-k="o-step">Otevřít v${NB}současném adminu${icon('arrowR', 18)}</a>`}`;
  return drawer({ el: 'detail-objednavky', label: 'Objednávka ' + name, title: `<div class="row">${o?.shopify_id ? `<h2><a class="link" href="${SHOP_ADMIN}${esc(o.shopify_id)}" target="_blank" rel="noopener" title="Otevřít v Shopify">${esc(name)}</a></h2>` : `<h2>${esc(name)}</h2>`}${stavBadge(st)}</div>`, sub: `${count(items.length, 'portrét', 'portréty', 'portrétů')} · zaplaceno ${tShort(o?.vytvoreno || items[0].vytvoreno)}${res.busy ? ' · obnovuji…' : ''}`, body, foot, close });
}

export default {
  title: ({ r }) => (r.params[0] && r.params[0] !== 's' ? '#' + r.params[0] + ' · Objednávky' : 'Objednávky'),
  render({ r }) {
    if (r.params[0] === 's' && STAV[r.params[1]]) ui.f.ordStav = r.params[1];
    const res = use('orders', data.orders), all = res.data, stav = cur(), q = norm(ui.q.orders || '').replace(/^#/, ''), limit = ui.f.ordersLimit || 40, now = Date.now();
    const head = (lede, extra = '') => `<header class="page-head"><div class="titles"><h1>Objednávky</h1><p class="lede">${lede}</p></div>
      <div class="actions">${extra}<button type="button" class="btn" data-act="o-reload" ${res.busy ? 'disabled' : ''}>${icon('refresh', 18)}Obnovit</button></div></header>`;
    if (!all) return `<div class="page orders">${head(res.status === 'error' ? 'Objednávky se nepodařilo načíst.' : 'Načítám objednávky…')}
      <section class="card">${res.status === 'error' ? empty({ art: artSearch(), title: 'Data nejsou k dispozici', text: res.error?.message || '', action: '<button type="button" class="btn" data-act="o-reload">Zkusit znovu</button>' }) : '<div class="skeleton sk-block"></div>'}</section></div>`;
    const fresh = all.filter(o => !o.stary);
    let os = stav === 'all' ? all : all.filter(o => hasState(o, stav));
    const qd = q.replace(/[^0-9]/g, '');
    if (q) os = os.filter(o => norm([o.cislo, o.id, o.zeme, o.duvod, o.jmeno, o.emaily].join(' ')).includes(q) || (qd.length >= 6 && String(o.telefon || '').replace(/[^0-9]/g, '').includes(qd)));
    else os = os.filter(o => !o.stary);
    const oldestFirst = stav !== 'all' && stav !== 'fulfilled';
    os = [...os].sort((a, b) => (oldestFirst ? 1 : -1) * (new Date(a.vytvoreno) - new Date(b.vytvoreno)));
    const open = all.filter(o => !o.stary && (o.stavy || []).some(s => s !== 'fulfilled' && s !== 'cancelled')).length, qc = all.filter(o => hasState(o, 'awaiting_qc')).length;
    const rows = os.slice(0, limit).map(o => { const s = stav !== 'all' ? stav : mainState(o.stavy), more = (o.stavy || []).filter(x => x !== s);
      return `<tr class="click" data-act="nav" data-arg="#/objednavky/${esc(o.id)}" data-el="objednavka-${esc(o.id)}">
        <td><a class="row-link" href="#/objednavky/${esc(o.id)}" data-k="ol-${esc(o.id)}"><b>${esc(label(o))}</b></a><div class="muted tiny nowrap">${tShort(o.vytvoreno)}</div></td>
        <td>${strip(o)}<span class="nowrap muted tiny">${count(o.polozek, 'portrét', 'portréty', 'portrétů')}</span></td>
        <td>${stavBadge(s)}${more.length ? `<div class="muted tiny">+ ${more.map(x => esc((STAV[x] || [x])[0].toLowerCase())).join(', ')}</div>` : ''}</td>
        <td class="hide-md">${printer(o, now)}</td>
        <td class="hide-lg">${flags(o) || '<span class="muted dash">—</span>'}</td></tr>`; }).join('');
    return `<div class="page orders">
      ${head(`<b>${count(open, 'otevřená objednávka', 'otevřené objednávky', 'otevřených objednávek')}</b>${qc ? `, z${NB}toho ${num(qc)} čeká na kontrolu` : ''}.<span class="m-hide"> Starší odeslané najdete hledáním (číslo, jméno, e-mail, telefon).</span>`,
        qc ? (WRITES ? `<a class="btn btn-primary" href="#/varka" data-el="akce-kontrola">${icon('stack', 18)}Zkontrolovat várku</a>` : `<a class="btn btn-primary" href="${OLD_ADMIN_URL}/#/orders" target="_blank" rel="noopener" data-el="akce-kontrola">${icon('stack', 18)}Schvalovat v${NB}současném adminu</a>`) : '')}
      ${res.error ? `<div class="note warn">${icon('alert', 18)}<p><b>Obnovení se nepovedlo:</b> ${esc(res.error.message)}</p></div>` : ''}
      <section class="card" data-el="seznam-objednavek">
        <div class="toolbar">
          <label class="search"><span class="sr">Hledat objednávky</span>${icon('search', 18)}<input class="input" data-search data-input="q" data-k="orders-q" value="${esc(ui.q.orders || '')}" placeholder="Číslo, jméno, e-mail, telefon…" autocomplete="off"><kbd>/</kbd></label>
          <span class="muted small m-hide">${LIVE ? 'Živá data' : 'Ukázková data'}${WRITES ? '' : ' · jen čtení'}</span>
        </div>
        <div class="chips status-chips" role="group" aria-label="Stav" data-el="filtr-stav">${FILTERS.map(s => `<button type="button" class="chip" aria-pressed="${stav === s}" data-act="o-stav" data-arg="${s}">${s === 'all' ? 'Vše' : esc(STAV[s][0])}<span class="n">${num(s === 'all' ? fresh.length : fresh.filter(o => hasState(o, s)).length)}</span></button>`).join('')}</div>
        ${os.length ? `<div class="table-wrap"><table class="table orders-table"><thead><tr><th>Objednávka</th><th>Portréty</th><th>Stav výroby</th><th class="hide-md">Tiskárna a GLS</th><th class="hide-lg">Pozor</th></tr></thead><tbody>${rows}</tbody></table></div>
          ${os.length > limit ? `<div class="more-row"><button type="button" class="btn" data-act="more-rows">Zobrazit dalších ${Math.min(40, os.length - limit)} z${NB}${os.length - limit}</button></div>` : ''}`
          : empty({ art: artSearch(), title: 'Nic tu není', text: ui.q.orders ? `Na „${ui.q.orders}“ nesedí žádná objednávka v tomhle filtru.` : 'V tomhle stavu teď není žádná objednávka.', action: '<button type="button" class="btn" data-act="reset-filters">Zrušit filtry</button>' })}
      </section>
    </div>`;
  },
  layer: ({ r }) => (r.params[0] && r.params[0] !== 's' ? detail(r.params[0]) : ''),
  act: {
    'o-stav': el => { ui.f.ordStav = el.dataset.arg; ui.f.ordersLimit = 40; go('objednavky'); set({}); },
    'o-reload': () => reload('order'),
    'o-mail': el => { ui.q.inbox = el.dataset.arg; go('inbox'); },
    'more-rows': () => { ui.f.ordersLimit = (ui.f.ordersLimit || 40) + 40; set({}); },
    'reset-filters': () => { ui.f.ordStav = 'all'; ui.q.orders = ''; go('objednavky'); set({}); },
    discuss: el => discuss(el.dataset.arg),
    'o-print': el => openPrint(el),
    'o-addr-edit': el => { const id = el.dataset.oid, o = use('order:' + id, () => data.order(id)).data?.objednavka;
      (ui.f.addr ||= {})[el.dataset.arg] = { ...(o?.adresa || {}), note: '' }; set({}); },
    'o-inv-open': el => openInvoice(el.dataset.arg),
    'o-inv-issue': invoiceActs['o-inv-issue'],
    'o-cancel': el => { const f = ui.f.cancel?.[el.dataset.arg]; if (f) { f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; set({}); } },
    'o-cancel-open': el => { (ui.f.cancel ||= {})[el.dataset.arg] = { reason: 'CUSTOMER', note: '', refund: false }; set({}); },
    'o-cancel-close': el => { delete (ui.f.cancel ||= {})[el.dataset.arg]; set({}); },
    'o-cancel-save': async form => {
      const name = form.dataset.arg, f = ui.f.cancel?.[name]; if (!f || f.busy) return;
      if (!(await confirm({ title: 'Zrušit objednávku ' + name + '?', ok: 'Zrušit objednávku', cancel: 'Nerušit', el: 'potvrdit-zruseni', body: `<p>${esc((CANCEL_REASON.find(r => r[0] === f.reason) || [, ''])[1])}${f.note ? ' · ' + esc(f.note) : ''}</p><p class="muted small">Do tisku nepůjde a zruší se v Shopify${f.refund ? ', <b>peníze se vrátí zákazníkovi</b>' : ', peníze se nevrací'}. Zákazníkovi nic neodejde. Nejde vzít zpět.</p>` }))) return;
      f.busy = true; set({});
      await runCancel(name, form.dataset.oid, { reason: f.reason, note: f.note, refund: !!f.refund }, f);
    },
    'o-cancel-retry': async el => {
      if (!(await confirm({ title: 'Zrušit znovu v Shopify?', ok: 'Zkusit', el: 'potvrdit-zruseni-znovu', body: '<p class="muted small">V databázi už je zrušená. Zkusí se jen zápis do Shopify (se stejným nastavením vrácení peněz).</p>' }))) return;
      await runCancel(el.dataset.arg, el.dataset.oid, {}, null);
    },
    'o-addr-cancel': el => { delete (ui.f.addr ||= {})[el.dataset.arg]; set({}); },
    'o-addr-save': async form => {
      const name = form.dataset.arg, f = ui.f.addr?.[name]; if (!f || f.busy) return;
      const addr = Object.fromEntries(FIELDS.map(([k]) => [k, String(f[k] ?? '').trim()])); addr.country_code = addr.country_code.toUpperCase();
      if (!(await confirm({ title: 'Změnit doručení ' + name + '?', ok: 'Změnit', el: 'potvrdit-adresu', body: `<p>${esc(oneLine(addr))}${addr.phone ? ' · tel. ' + esc(addr.phone) : ''}</p><p class="muted small">Zapíše se do databáze (podklad pro tiskárnu) i do Shopify. Zákazníkovi nic neodejde.</p>` }))) return;
      f.busy = true; set({});
      try {
        const r = await data.changeAddress(name, addr, f.note || '');
        delete ui.f.addr[name];
        toast(r.shopify?.status === 'done' ? 'Adresa změněna v DB i Shopify' : 'Adresa změněna v DB, Shopify se nepovedlo: ' + (r.shopify?.error || ''), { tone: r.shopify?.status === 'done' ? undefined : 'warn', ico: r.shopify?.status === 'done' ? 'check' : 'alert', ms: 9000 });
        if (r.kviktisk) toast(r.kviktisk, { tone: 'warn', ico: 'alert', ms: 12000 });
        reload('order:' + form.dataset.oid); reload('order');
      } catch (err) { f.busy = false; set({}); toast(err.message || 'Změna adresy se nepovedla.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    },
    'sm-new': el => { const name = el.dataset.order, id = el.dataset.oid, d = use('order:' + id, () => data.order(id)).data;
      (ui.f.smail ||= {})['new:' + name] = smTemplate('status_query', d?.objednavka || { cislo: name }, d?.polozky || []); set({}); },
    'sm-tpl': el => { const key = el.dataset.arg, name = el.dataset.order, id = el.dataset.oid, d = use('order:' + id, () => data.order(id)).data;
      (ui.f.smail ||= {})[key] = smTemplate(el.dataset.kind, d?.objednavka || { cislo: name }, d?.polozky || []); set({}); },
    'sm-close': el => { delete (ui.f.smail ||= {})[el.dataset.arg]; set({}); },
    'sm-cancel': async el => {
      if (!(await confirm({ title: 'Zahodit připravený mail?', ok: 'Zahodit', el: 'potvrdit-zahodit-mail', body: '<p class="muted small">KvikTisku nic neodejde.</p>' }))) return;
      try { await data.supplierMailCancel(el.dataset.arg); delete (ui.f.smail ||= {})[el.dataset.arg]; reload('smail:' + el.dataset.order); }
      catch (err) { toast(err.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert' }); }
    },
    'sm-send': async form => {
      const key = form.dataset.arg, name = form.dataset.order, e = ui.f.smail?.[key]; if (!e || e.busy) return;
      const subject = String(e.subject || '').trim(), body = String(e.body || '').trim();
      if (subject.length < 3 || body.length < 10) return toast('Doplňte předmět a text.', { tone: 'warn', ico: 'alert' });
      if (!(await confirm({ title: 'Odeslat mail KvikTisku?', ok: 'Odeslat', el: 'potvrdit-mail-kviktisku', body: `<p><b>${esc(subject)}</b></p><p class="muted small">Z business@ na nechsenakreslit@kviktisk.cz, v kopii vyroba@kviktisk.cz. Odejde do minuty a nejde vzít zpět.</p>` }))) return;
      e.busy = true; set({});
      try {
        await data.supplierMailSend(key.startsWith('new:') ? null : key, name, subject, body, e.kind);
        delete ui.f.smail[key]; toast('Mail pro KvikTisk je ve frontě, odejde do minuty.', { ico: 'check', ms: 7000 }); reload('smail:' + name);
      } catch (err) { e.busy = false; set({}); toast(({ SUPPLIER_MAIL_NOT_DRAFT: 'Tenhle návrh už byl odeslán nebo zrušen.', ORDER_RECIPIENT_NOT_FOUND: 'K objednávce nemám adresu.' })[err.code || err.message] || err.message || 'Odeslání se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    },
  },
  input: { q: el => { ui.q.orders = el.value; ui.f.ordersLimit = 40; set({}); }, 'o-addr': el => { const f = ui.f.addr?.[el.dataset.arg]; if (f) f[el.dataset.f] = el.value; }, sm: el => { const f = ui.f.smail?.[el.dataset.arg]; if (f) f[el.dataset.f] = el.value; }, 'o-cancel': el => { const f = ui.f.cancel?.[el.dataset.arg]; if (f) f[el.dataset.f] = el.value; }, 'o-inv': invoiceActs['o-inv'] },
};
