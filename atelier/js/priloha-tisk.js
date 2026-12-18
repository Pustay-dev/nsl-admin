// Inbox: a picture the customer sent → print. Under each image attachment "Připravit k tisku" opens a dialog:
// 1) Nahradit portrét v objednávce (pick which portrait) or Přidat k objednávce (pick a size),
// 2) the 2:3 crop (orientation + position), 3) one click: the browser crops to 1024×1536 JPEG, uploads it as a new
// portrait of the order's session and admin_attachment_to_order swaps / adds the item. The print worker prepares the
// print file within a few minutes and the portrait comes back to Várka for review. Nothing goes to the printer by itself.
import { ui, set, toast } from './ui.js';
import { esc, count, NB } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use, reload } from './remote.js';
import { WRITES } from './config.js';

const SIZES = [['20x30', 'Mini 20 × 30 cm'], ['60x40', 'Klasický 40 × 60 cm'], ['60x90', 'Prémiový 60 × 90 cm']];
const SIZE = Object.fromEntries(SIZES);
const OK = ['queued', 'awaiting_qc', 'blocked'];
const WHY = { preparing: 'Právě se připravuje, zkuste to za pár minut.', ready_to_print: 'Už je schválený do tisku.', submitted: 'Už je u tiskárny.', fulfilled: 'Už je odeslaný.', cancelled: 'Zrušený.' };
const canSwap = i => OK.includes(i.stav) && !i.gls;
const st = () => ui.f.prTisk;

export const enabled = () => WRITES && !!data.attachmentToOrder;
// Button under a customer's image attachment. conv = conversation key (the customer card is cached under it).
export const button = (a, conv) => enabled() && (a.mime || '').startsWith('image/') && a.id && a.url
  ? `<button type="button" class="btn btn-sm att-print" data-act="pt-open" data-arg="${esc(a.id)}" data-conv="${esc(conv)}" data-url="${esc(a.url)}" data-name="${esc(a.filename || '')}">${icon('plus', 14)}Připravit k${NB}tisku</button>` : '';

function orders() { const s = st(); return use('cust:' + s.conv, () => Promise.reject(new Error('Karta zákazníka není načtená.'))).data?.objednavky || []; }

function html() {
  const s = st(); if (!s) return '';
  const os = orders(), o = os.find(x => x.id === s.order) || null;
  const step1 = `<div class="seg seg-full" role="group" aria-label="Co s obrázkem">
      <button type="button" aria-pressed="${s.mode === 'replace'}" data-act="pt-mode" data-arg="replace">Nahradit portrét v${NB}objednávce</button>
      <button type="button" aria-pressed="${s.mode === 'add'}" data-act="pt-mode" data-arg="add">Přidat k${NB}objednávce</button></div>`;
  const pickOrder = os.length > 1 ? `<div class="chips" role="group" aria-label="Objednávka">${os.map(x => `<button type="button" class="chip" aria-pressed="${x.id === s.order}" data-act="pt-order" data-arg="${esc(x.id)}">${esc(x.cislo)}</button>`).join('')}</div>`
    : !os.length ? '<p class="small txt-bad">K téhle konverzaci jsme nenašli žádnou objednávku.</p>' : '';
  const items = !o ? '' : s.mode === 'replace'
    ? `<div class="pt-items" role="group" aria-label="Který portrét nahradit">${o.polozky.map(i => { const ok = canSwap(i), u = i.thumb ? use('sig:' + i.thumb, () => data.signed(i.thumb)).data : null;
        return `<button type="button" class="pt-item${i.id === s.item ? ' is-on' : ''}" data-act="pt-item" data-arg="${esc(i.id)}" ${ok ? '' : 'disabled'} title="${esc(ok ? '' : WHY[i.stav] || 'Teď nahradit nejde.')}">
          ${u ? `<img src="${esc(u)}" alt="" decoding="async">` : '<span class="pt-ph"></span>'}<span class="tiny">${i.kod ? esc(i.kod) + ' · ' : ''}${esc(SIZE[i.rozmer] || i.rozmer || '')}</span>${ok ? '' : `<span class="tiny muted">${esc(WHY[i.stav] || 'nelze')}</span>`}</button>`; }).join('')}</div>`
    : `<div class="seg seg-full" role="group" aria-label="Velikost">${SIZES.map(([k, l]) => `<button type="button" aria-pressed="${s.size === k}" data-act="pt-size" data-arg="${k}">${l}</button>`).join('')}</div>
       <p class="muted tiny">Přidá se jako kus navíc zdarma (v${NB}Shopify ho objednávka nemá).</p>`;
  const frame = `<div class="pt-crop ${s.orient}"><img src="${esc(s.url)}" alt="Ořez pro tisk" data-css="object-position: ${s.orient === 'portrait' ? `50% ${s.pos}%` : `${s.pos}% 50%`}"></div>
    <div class="row wrap-row"><button type="button" class="btn btn-sm" data-act="pt-orient">Otočit na ${s.orient === 'portrait' ? 'šířku' : 'výšku'}</button>
      <label class="grow small">Posun ořezu <input type="range" min="0" max="100" step="1" value="${s.pos}" data-change="pt-pos" data-input="pt-pos" aria-label="Posun ořezu"></label></div>
    ${s.low ? `<p class="small txt-bad">Obrázek má nízké rozlišení (${esc(s.low)}). Na plátně může být rozmazaný.</p>` : ''}`;
  const target = o && (s.mode === 'replace' ? o.polozky.find(i => i.id === s.item) : s.size);
  const label = !target ? 'Vyberte' : s.mode === 'replace' ? `Nahradit portrét${target.kod ? ' ' + target.kod : ''}` : `Přidat ${SIZE[s.size].split(' ')[0]} k${NB}${o.cislo}`;
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog pt-dialog" role="dialog" aria-modal="true" aria-labelledby="pt-t" data-el="priloha-k-tisku" data-layer>
    <h2 id="pt-t">Připravit k tisku</h2>
    <div class="body">${step1}${pickOrder}${items}${frame}
      <p class="muted tiny">${s.mode === 'replace' ? 'Původní tiskový soubor se zahodí. ' : ''}Tiskový soubor se připraví do pár minut (stejně jako u nové objednávky) a portrét se vrátí do Várky ke kontrole. Do tisku nic neodejde samo.</p></div>
    <div class="foot"><button type="button" class="btn" data-act="modal-cancel" ${s.busy ? 'disabled' : ''}>Zrušit</button>
      <button type="button" class="btn btn-primary" data-act="pt-go" ${target && !s.busy ? '' : 'disabled'} ${s.busy ? 'aria-busy="true"' : ''}>${s.busy ? 'Připravuji…' : esc(label)}</button></div>
  </div>`;
}

export const act = {
  'pt-open': el => {
    const os = use('cust:' + el.dataset.conv, () => Promise.reject(new Error('—'))).data?.objednavky || [];
    ui.f.prTisk = { att: el.dataset.arg, conv: el.dataset.conv, url: el.dataset.url, name: el.dataset.name, mode: 'replace', order: os[0]?.id || null, item: null, size: '20x30', orient: 'portrait', pos: 50, low: '', busy: false };
    const img = new Image(); img.onload = () => { const s = st(); if (!s || s.url !== el.dataset.url) return; s.orient = img.naturalWidth > img.naturalHeight ? 'landscape' : 'portrait'; s.low = lowRes(img.naturalWidth, img.naturalHeight, s.orient); set({}); }; img.src = el.dataset.url;
    set({ modal: { type: 'custom', html } });
  },
  'pt-mode': el => { st().mode = el.dataset.arg; set({}); },
  'pt-order': el => { const s = st(); s.order = el.dataset.arg; s.item = null; set({}); },
  'pt-item': el => { st().item = el.dataset.arg; set({}); },
  'pt-size': el => { st().size = el.dataset.arg; set({}); },
  'pt-orient': () => { const s = st(); s.orient = s.orient === 'portrait' ? 'landscape' : 'portrait'; s.pos = 50; set({}); },
  'pt-pos': el => { const s = st(); s.pos = Number(el.value) || 0; const im = el.closest('.dialog')?.querySelector('.pt-crop img'); if (im) im.style.objectPosition = s.orient === 'portrait' ? `50% ${s.pos}%` : `${s.pos}% 50%`; },
  'pt-go': async () => {
    const s = st(); if (!s || s.busy) return;
    const o = orders().find(x => x.id === s.order); if (!o) return;
    const it = s.mode === 'replace' ? o.polozky.find(i => i.id === s.item) : null;
    if (s.mode === 'replace' && !it) return;
    s.busy = true; set({});
    try {
      const r = await data.attachmentToOrder({ attachment: s.att, url: s.url, order: o.id, mode: s.mode, item: it?.id || null, revision: it?.rev ?? null, size: s.size, orient: s.orient, pos: s.pos / 100, note: s.note || '' });
      ui.f.prTisk = null; set({ modal: null });
      toast(s.mode === 'replace' ? `Portrét ${it.kod || ''} nahrazen. Tiskový soubor bude do pár minut ve Várce ke kontrole.` : `Přidáno k ${o.cislo}${r?.code ? ' (kód ' + r.code + ')' : ''}. Tiskový soubor bude do pár minut ve Várce ke kontrole.`, { ico: 'check', ms: 9000 });
      reload('cust:'); reload('orders'); reload('order:'); reload('overview');
    } catch (err) { s.busy = false; set({}); toast(err.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
  },
};
export const input = { 'pt-pos': act['pt-pos'] };

// Short side of the 2:3 crop under ~1000 px gets blurry when upscaled to canvas size.
function lowRes(w, h, orient) {
  const a = orient === 'portrait' ? 2 / 3 : 3 / 2, cw = w / h > a ? h * a : w, ch = w / h > a ? h : w / a;
  return Math.min(cw, ch) < 900 ? `${Math.round(cw)} × ${Math.round(ch)} px` : '';
}
