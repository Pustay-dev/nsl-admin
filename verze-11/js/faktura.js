// Faktura from a Shopify order (Jakub 9. 12.). Preview takes no number; "Vystavit" gives the next number of the year
// (DB admin_order_invoice_issue) and opens the browser's print dialog → "Uložit jako PDF". Nothing is sent to anyone.
import { ui, set, toast } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';

const rozepsane = new Map(); // objednávka → rozepsaný odběratel: zavření okna ani výpadek nesmí smazat, co člověk napsal
const CHYBY = { UNSURE: 'Spojení vypadlo. Zkuste to znovu, druhé číslo se nepřidělí.', BUYER_NAME_REQUIRED: 'Doplňte firmu nebo jméno odběratele.', ORDER_DATA_NOT_FOUND: 'K téhle objednávce nemáme data ze Shopify, fakturu tu vystavit nejde.' };
const cesky = (e, jinak) => { const k = e?.code || e?.message || ''; return CHYBY[k] || (/^[A-Z][A-Z0-9_]{4,}$/.test(e?.message || '') ? `${jinak} (${k})` : e?.message || jinak); };
const inv = { order: null, d: null, buyer: null, busy: false, error: null };
const COUNTRY = { CZ: 'Česká republika', SK: 'Slovensko' };
const money = (n, cur) => new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: cur || 'CZK', minimumFractionDigits: 2 }).format(Number(n) || 0);
const day = t => (t ? new Date(t).toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' }) : '');
const FIELDS = [['company', 'Firma'], ['name', 'Jméno'], ['ico', 'IČO'], ['dic', 'DIČ'], ['address1', 'Ulice'], ['address2', 'Doplněk adresy'], ['zip', 'PSČ'], ['city', 'Město'], ['country', 'Země'], ['email', 'E-mail']];

// Buyer from the Shopify billing address; IČO/DIČ typed into address or name fields are pulled out.
export function buyerFromOrder(o) {
  const b = o.billing || o.shipping || {}, txt = [b.company, b.name, b.address1, b.address2].filter(Boolean).join(' ');
  const ico = (txt.match(/I[ČC]O?\s*:?\s*(\d{6,8})\b/i) || [])[1] || '', dic = (txt.match(/DI[ČC]\s*:?\s*([A-Z]{2}\s?\d{8,10})\b/i) || [])[1] || '';
  const strip = s => String(s || '').replace(/DI[ČC]\s*:?\s*[A-Z]{2}\s?\d{8,10}\.?/gi, '').replace(/I[ČC]O?\s*:?\s*\d{6,8}\.?/gi, '').replace(/\s{2,}/g, ' ').replace(/^[\s,.]+|[\s,]+$/g, ''); // tečku na konci nech: „s.r.o.“ patří do názvu firmy
  return { company: strip(b.company), name: strip(b.name), ico, dic: dic.replace(/\s/g, ''), address1: strip(b.address1), address2: strip(b.address2),
    zip: b.zip || '', city: b.city || '', country: COUNTRY[b.country_code] || b.country || '', email: o.email || '' };
}

export async function openInvoice(orderId) {
  const req = (inv.req || 0) + 1; // a late answer for a previously opened order must never land in this one
  Object.assign(inv, { order: orderId, d: null, buyer: null, busy: true, error: null, req });
  show();
  try {
    const d = await data.invoice(orderId);
    if (inv.req !== req) return;
    inv.d = d; inv.buyer = { ...puvodni(d), ...rozepsane.get(String(orderId)) };
  } catch (e) { if (inv.req !== req) return; inv.error = cesky(e, 'Fakturu se nepodařilo načíst.'); }
  inv.busy = false; set({});
}
const puvodni = d => (d.invoice?.buyer ? { ...d.invoice.buyer } : buyerFromOrder(d.order));
const show = () => set({ modal: { type: 'custom', html } });

function sheet(d, b, number) {
  const o = d.order, s = d.seller || {}, cur = o.currency;
  const rows = (o.lines || []).filter(l => l.qty > 0).map(l => { const total = l.qty * l.unit - (l.discount || 0);
    return `<tr><td>${esc(l.title)}${l.variant ? ' – ' + esc(l.variant) : ''}</td><td class="n">${l.qty}</td><td class="n">${money(l.unit, cur)}</td><td class="n">${l.discount ? '−' + money(l.discount, cur) : ''}</td><td class="n">${money(total, cur)}</td></tr>`; });
  for (const sh of o.shipping_lines || []) rows.push(`<tr><td>${esc(String(sh.title || 'Doprava').replace(/\s*\(.*\)\s*$/, ''))}</td><td class="n">1</td><td class="n">${money(sh.amount, cur)}</td><td></td><td class="n">${money(sh.amount, cur)}</td></tr>`);
  const pay = o.paid ? `Uhrazeno ${(o.gateways || []).some(g => /shopify_payments|card|stripe/i.test(g)) ? 'platební kartou online ' : ''}dne ${day(o.paid_at)}.` : 'K úhradě při převzetí (dobírka).';
  const addr = x => [x.address1, x.address2, [x.zip, x.city].filter(Boolean).join(' '), x.country].filter(Boolean).map(esc).join('<br>');
  return `<article class="inv-sheet" data-el="faktura-list" data-noflag>
    <header class="inv-head"><div><div class="inv-brand">${esc(s.web || 'nechsenakreslit.cz')}</div><div class="inv-muted">${esc(s.email || '')}</div></div>
      <div class="inv-title"><h1>Faktura</h1><div>${number ? 'č. ' + esc(number) : '<span class="inv-muted">číslo se přidělí při vystavení</span>'}</div></div></header>
    <section class="inv-parties">
      <div><h2>Dodavatel</h2><p><b>${esc(s.name || '')}</b><br>${(s.address || []).map(esc).join('<br>')}<br>IČO: ${esc(s.ico || '')}${s.dic ? '<br>DIČ: ' + esc(s.dic) : ''}</p>
        <p class="inv-muted">${esc(s.vat_note || '')}. ${esc(s.register || '')}.</p>${s.bank ? `<p>Účet: ${esc(s.bank)}</p>` : ''}</div>
      <div><h2>Odběratel</h2><p><b>${esc(b.company || b.name || '')}</b>${b.company && b.name ? '<br>' + esc(b.name) : ''}<br>${addr(b)}${b.ico ? '<br>IČO: ' + esc(b.ico) : ''}${b.dic ? '<br>DIČ: ' + esc(b.dic) : ''}${b.email ? '<br>' + esc(b.email) : ''}</p></div>
    </section>
    <dl class="inv-meta"><div><dt>Datum vystavení</dt><dd>${day(d.invoice?.issued_at || new Date())}</dd></div><div><dt>Datum úhrady</dt><dd>${o.paid ? day(o.paid_at) : '—'}</dd></div>
      <div><dt>Variabilní symbol</dt><dd>${esc(number || '—')}</dd></div><div><dt>Objednávka</dt><dd>${esc(o.order_name || '')}</dd></div></dl>
    <table class="inv-lines"><thead><tr><th>Položka</th><th class="n">Ks</th><th class="n">Cena/ks</th><th class="n">Sleva</th><th class="n">Celkem</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <div class="inv-total"><span>${o.paid ? 'Celkem (uhrazeno)' : 'Celkem k úhradě'}</span><b>${money(o.total, cur)}</b></div>
    <p class="inv-pay">${esc(pay)} ${o.paid ? 'Neplaťte, faktura je již uhrazena.' : ''}</p>
    <p class="inv-muted">Dodavatel není plátcem DPH.</p>
  </article>`;
}

function html() {
  const close = `<button type="button" class="btn btn-icon btn-quiet" data-act="modal-cancel" aria-label="Zavřít fakturu" data-autofocus>${icon('x')}</button>`;
  const head = t => `<div class="inv-bar"><h2 class="grow">${t}</h2>${close}</div>`;
  if (inv.busy && !inv.d) return `<div class="layer-back" data-act="modal-cancel"></div><div class="inv-dialog" role="dialog" aria-modal="true" aria-label="Faktura" data-layer>${head('Faktura')}<div class="skeleton sk-block"></div></div>`;
  if (inv.error && !inv.d) return `<div class="layer-back" data-act="modal-cancel"></div><div class="inv-dialog" role="dialog" aria-modal="true" aria-label="Faktura" data-layer>${head('Faktura')}<div class="note warn">${icon('alert', 18)}<p>${esc(inv.error)}</p></div><div class="inv-again"><button type="button" class="btn" data-act="o-inv-again">${icon('refresh', 18)}Zkusit znovu</button></div></div>`;
  const d = inv.d, b = inv.buyer, number = d.invoice?.number || null;
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="inv-dialog" role="dialog" aria-modal="true" aria-label="Faktura ${esc(d.order.order_name || '')}" data-el="faktura" data-layer>
    ${head(`Faktura ${esc(d.order.order_name || '')}${number ? ' · ' + esc(number) : ''}`)}
    <div class="inv-wrap" data-scroll="inv-w${esc(inv.order)}">
      <form class="inv-form" data-submit="o-inv-issue" data-el="faktura-odberatel" data-scroll="inv-f${esc(inv.order)}">
        <p class="section-title">Odběratel</p>
        ${rozepsane.has(String(inv.order)) ? `<div class="note" data-el="faktura-rozepsano">${icon('pencil', 18)}<p class="grow">Vaše neuložené úpravy.</p><button type="button" class="btn btn-sm btn-quiet" data-act="o-inv-reset">Vrátit původní</button></div>` : ''}
        ${d.order.refunded ? `<div class="note warn">${icon('alert', 18)}<p>Objednávka má vrácení peněz nebo storno. Faktura ukazuje původní částky.</p></div>` : ''}
        <div class="inv-fields">${FIELDS.map(([k, l]) => `<label class="label">${l}<input class="input" data-input="o-inv" data-f="${k}" data-k="inv-${k}" value="${esc(b[k] || '')}" maxlength="200" autocomplete="off"${k === 'ico' || k === 'zip' ? ' inputmode="numeric"' : k === 'email' ? ' inputmode="email"' : ''}></label>`).join('')}</div>
        ${inv.error ? `<div class="note warn" role="alert" data-el="faktura-chyba">${icon('alert', 18)}<p>${esc(inv.error)}</p></div>` : ''}
        <p class="muted small">${number ? `Vystaveno ${day(d.invoice.issued_at)}. Změna odběratele přepíše tuto fakturu, číslo zůstává.` : 'Vystavením se přidělí další číslo v řadě a vzít ho zpět nejde. Odběratele půjde opravit i potom. Zákazníkovi nic neodejde.'}</p>
        <div class="row wrap-row"><span class="grow"></span><button class="btn btn-primary" data-k="inv-ok" ${inv.busy ? 'disabled aria-busy="true"' : ''}>${icon('download', 18)}${inv.busy ? 'Ukládám…' : number ? 'Uložit a stáhnout PDF' : 'Vystavit a stáhnout PDF'}</button></div>
      </form>
      <div class="inv-preview">${sheet(d, b, number)}</div>
    </div>
  </div>`;
}

// Enter v poli nesmí fakturu vystavit: číslo se přidělí napořád. Opravu už vystavené Enter uložit smí.
if (!window.__invKeys) {
  window.__invKeys = true;
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && !inv.d?.invoice?.number && e.target.matches?.('[data-el="faktura-odberatel"] input')) e.preventDefault(); }, true);
}

export const invoiceActs = {
  // Při psaní se překreslí jen náhled: celé okno znovu by na telefonu odskočilo na začátek a pole by zmizelo pod klávesnicí.
  'o-inv': el => {
    if (!inv.buyer || !inv.d) return;
    inv.buyer[el.dataset.f] = el.value; rozepsane.set(String(inv.order), { ...inv.buyer });
    const p = document.querySelector('.inv-preview'); if (p) p.innerHTML = sheet(inv.d, inv.buyer, inv.d.invoice?.number || null);
  },
  'o-inv-reset': () => { if (inv.busy || !inv.d) return; rozepsane.delete(String(inv.order)); inv.buyer = puvodni(inv.d); set({}); },
  'o-inv-again': () => openInvoice(inv.order),
  'o-inv-issue': async () => {
    if (inv.busy || !inv.d) return;
    if (!String(inv.buyer.company || inv.buyer.name || '').trim()) { inv.error = CHYBY.BUYER_NAME_REQUIRED; set({}); return; }
    inv.busy = true; inv.error = null; set({});
    const req = inv.req, order = String(inv.order), poslano = { ...inv.buyer };
    try {
      const d = await data.invoiceIssue(inv.order, poslano);
      if (JSON.stringify(rozepsane.get(order) || poslano) === JSON.stringify(poslano)) rozepsane.delete(order);
      if (inv.req !== req) return toast(`Faktura ${d.invoice?.number || ''} k ${d.order?.order_name || 'objednávce'} je vystavená.`, { ico: 'check', ms: 6000 }); // another order's invoice was opened meanwhile
      inv.d = d; inv.buyer = { ...d.invoice.buyer };
      inv.busy = false; set({});
      printInvoice();
    } catch (e) {
      const t = cesky(e, 'Fakturu se nepodařilo vystavit.');
      if (inv.req === req) { inv.busy = false; inv.error = t; set({}); if (document.querySelector('.inv-dialog')) return; } // chyba zůstane u tlačítka, dokud se to nepovede
      toast(t, { tone: 'warn', ico: 'alert', ms: 8000 });
    }
  },
};

// Print only the invoice sheet (css/faktura.css @media print); the PDF file name follows the page title.
function printInvoice() {
  const n = inv.d?.invoice?.number, title = document.title;
  requestAnimationFrame(() => {
    // Dialog closed while the invoice was being issued: printing now would give a blank PDF.
    if (!document.querySelector('.inv-sheet')) { toast(`Faktura ${n || ''} je vystavená. PDF stáhnete, když ji znovu otevřete.`, { ico: 'check', ms: 6000 }); return; }
    document.title = 'Faktura ' + (n || '') + ' ' + (inv.d?.order?.order_name || '');
    document.body.classList.add('printing-invoice');
    const done = () => { document.body.classList.remove('printing-invoice'); document.title = title; removeEventListener('afterprint', done); clearTimeout(t); };
    addEventListener('afterprint', done);
    const t = setTimeout(done, 60_000); // iPhone print() nečeká a okno tisku kreslí až pak: po vteřině už by byl list prázdný
    window.print();
  });
}
