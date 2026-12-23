// Změna adresy: co se opravdu změnilo (u nás, Shopify) a co zbývá člověku (tiskárna, dopravce).
// Zápis u nás a v Shopify adresu na hotovém balíku nemění: MGE API to neumí a k GLS přístup nemáme (Jakub 23. 12.).
import { toast, confirm } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use, reload } from './remote.js';
import { WRITES } from './config.js';

const digits = v => String(v || '').replace(/\D/g, '');
// Skutečný stav zásilek objednávky; null = ještě nevíme.
const shipState = cislo => data.shipState ? use('ship:' + digits(cislo), () => data.shipState(digits(cislo))) : null;
const where = z => z.stav === 'dopravce' ? `u ${z.kde || 'dopravce'}${z.cislo_baliku ? ' na balíku ' + z.cislo_baliku : ''}` : `u ${z.tiskarna === 'MGE' ? 'MGE' : 'KvikTisku'}${z.mge_id ? ' (' + z.mge_id + ')' : ''}`;
export const zbyvaText = list => (list || []).map(where).join(', ');
const row = (tone, ico, text) => `<li class="${tone}">${icon(ico, 16)}<span>${text}</span></li>`;

// Před potvrzením a po provedení kroku v Inboxu, chatu s Tužkou i ve formuláři objednávky.
export function dopad(cislo, { done = false, zbyva } = {}) {
  let list = zbyva;
  if (!list) {
    const r = shipState(cislo);
    if (r && !r.data) return `<ul class="adr-kde">${row(r.status === 'error' ? 'is-todo' : '', r.status === 'error' ? 'alert' : 'clock', r.status === 'error' ? 'Stav zásilek se nepodařilo načíst. Ověřte ručně, kde objednávka je.' : 'Zjišťuji, kde objednávka je…')}</ul>`;
    list = r?.data?.zmena_adresy_zbyva || [];
  }
  return `<ul class="adr-kde" data-el="adresa-dopad">${row('is-ok', 'check', done ? 'Změněno u nás a v Shopify' : 'Změní se u nás a v Shopify')}
    ${list.map(z => row('is-todo', 'alert', `<b>${done ? 'Zbývá' : 'Nezmění se'}</b> ${esc(where(z))}`)).join('')}</ul>`;
}
// Věta do potvrzovacího okna (jen když něco zbývá).
export function varovani(cislo) {
  const z = shipState(cislo)?.data?.zmena_adresy_zbyva || [];
  return z.length ? `<p class="small"><b>Adresa se nezmění ${esc(zbyvaText(z))}.</b> Zůstane vám to jako krok k dotažení.</p>` : '';
}

const lines = a => [a.name, a.company, a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(' '), a.country_code, a.phone && 'tel. ' + a.phone].filter(Boolean).join('\n');
// Hotová zpráva pro tiskárnu. Jen ke zkopírování, nic se neposílá samo.
export function zprava(t) {
  return t.zbyva.map(z => {
    const co = [z.mge_id && 'objednávka ' + z.mge_id, 'naše číslo ' + t.cislo].filter(Boolean).join(', ');
    return z.stav === 'dopravce'
      ? `Dobrý den, prosíme o změnu doručovací adresy u balíku ${z.kde || ''} ${z.cislo_baliku || ''} (${co}). Odesílatelem jste u dopravce vy, my k zásilce přístup nemáme.\n\nNová adresa:\n${lines(t.adresa)}\n\nNapište nám prosím, jestli ji dopravce přijal.`
      : `Dobrý den, prosíme o změnu doručovací adresy, než zásilku předáte dopravci (${co}).\n\nNová adresa:\n${lines(t.adresa)}\n\nNapište nám prosím, jestli to ještě jde, nebo jestli máme objednávku zrušit a poslat znovu.`;
  }).join('\n\n');
}

const all = () => (data.addressTodos ? use('addr-todos', data.addressTodos).data : null) || [];
function card(t) {
  const shop = t.shopify === 'done' || t.shopify === 'ok', tisk = [...new Set(t.zbyva.map(z => z.tiskarna))].join(' a ');
  return `<section class="adr-todo" data-el="adresa-zbyva"><p><b>${esc(t.cislo)}: nová adresa ještě není na balíku</b></p>
    <ul class="adr-kde">${row('is-ok', 'check', 'Změněno u nás' + (shop ? ' a v Shopify' : ''))}${shop ? '' : row('is-todo', 'alert', '<b>Nezapsáno</b> v Shopify')}
      ${t.zbyva.map(z => row('is-todo', 'alert', `<b>Zbývá</b> ${esc(where(z))}`)).join('')}</ul>
    <div class="row wrap-row"><button type="button" class="btn btn-sm" data-act="adr-copy" data-arg="${esc(t.id)}">${icon('link', 16)}Zkopírovat zprávu pro ${esc(tisk)}</button>
      ${WRITES && data.addressTodoDone ? `<button type="button" class="btn btn-sm btn-quiet" data-act="adr-done" data-arg="${esc(t.id)}" data-v="potvrzeno">Změna potvrzena</button><button type="button" class="btn btn-sm btn-quiet" data-act="adr-done" data-arg="${esc(t.id)}" data-v="nejde">Změnit nejde</button>` : ''}</div></section>`;
}
// Otevřené kroky: všechny (Dnes), nebo jen pro čísla objednávek (konverzace, detail).
export const adresaTodo = cisla => all().filter(t => !cisla || cisla.map(digits).includes(digits(t.cislo))).map(card).join('');
export const adresaDnes = () => { const h = adresaTodo(); return h ? `<section class="card a-hori" data-el="adresy-k-dotazeni"><div class="card-head"><h2>Adresy k dotažení</h2></div>${h}</section>` : ''; };
export const poZmene = cislo => { reload('addr-todos'); reload('ship:' + digits(cislo)); reload('order'); };

export const adresaAct = {
  'adr-copy': el => { const t = all().find(x => x.id === el.dataset.arg); if (!t) return;
    (navigator.clipboard?.writeText(zprava(t)) || Promise.reject()).then(() => toast('Zpráva zkopírovaná, pošlete ji tiskárně', { ico: 'check' }), () => toast('Kopírování tu není povolené.', { tone: 'warn', ico: 'alert' })); },
  'adr-done': async el => { const t = all().find(x => x.id === el.dataset.arg), ok = el.dataset.v === 'potvrzeno'; if (!t) return;
    if (!(await confirm({ title: ok ? 'Je adresa opravdu změněná?' : 'Adresu už změnit nejde?', ok: ok ? 'Ano, potvrzeno' : 'Ano, nejde', el: 'potvrdit-adresu-hotovo', body: `<p>${esc(t.cislo)}: ${esc(zbyvaText(t.zbyva))}.</p><p class="muted small">${ok ? 'Potvrďte, jen když vám to napsala tiskárna nebo dopravce. Tužka to pak smí napsat zákazníkovi.' : 'Krok zmizí. Zákazníkovi dejte vědět, ať adresu řeší s dopravcem.'}</p>` }))) return;
    try { await data.addressTodoDone(t.id, el.dataset.v); toast('Uloženo'); } catch (e) { toast(e?.message || 'Uložení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
    poZmene(t.cislo); },
};
