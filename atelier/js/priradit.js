// Inbox: the customer sent a screenshot of a portrait (e.g. from their cart) → "Přiřadit k portrétu".
// Dialog: the screenshot next to every finished portrait of this customer (all their galleries, with numbers), pick the one
// it shows, then one quick action: put it into the order instead of one of the ordered portraits (admin_order_swap_image:
// print file is prepared again, back in Várka for review). The link screenshot → portrait is kept for Tužka when the
// database supports it (admin_attachment_link); without it the dialog still swaps.
import { ui, set, toast } from './ui.js';
import { esc, NB } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use, reload } from './remote.js';
import { WRITES } from './config.js';

const OK = ['queued', 'awaiting_qc', 'blocked'];
const WHY = { preparing: 'právě se připravuje', ready_to_print: 'schválený do tisku', submitted: 'u tiskárny', fulfilled: 'odeslaný', cancelled: 'zrušený' };
const SIZE = { '20x30': 'Mini', '60x40': 'Klasický', '60x90': 'Prémiový', '90x135': 'Obrovský' };
const st = () => ui.f.prirad;
const sig = p => (p ? use('sig:previews:' + p, () => data.signed(p, 'previews')).data : null);

export const enabled = () => WRITES && !!data.swapImage && !!data.orderGallery;
export const button = (a, conv) => enabled() && (a.mime || '').startsWith('image/') && a.id && a.url
  ? `<button type="button" class="btn btn-sm att-print" data-act="pr-open" data-arg="${esc(a.id)}" data-conv="${esc(conv)}" data-url="${esc(a.url)}" data-name="${esc(a.filename || '')}">${icon('link', 14)}Přiřadit k${NB}portrétu</button>` : '';

const cust = () => use('cust:' + st().conv, () => Promise.reject(new Error('Karta zákazníka není načtená.'))).data;
// Every finished portrait of the customer: the order galleries (they have numbers) + other galleries of the same e-mail.
function portraits() {
  const k = cust(); if (!k) return { list: [], loading: true };
  const og = k.objednavky.map(o => use('pmgal:' + o.id, () => data.orderGallery(o.id)));
  const sg = k.sessions.length && data.gallery ? use('gal:' + k.sessions.join(','), () => data.gallery(k.sessions)) : null;
  const by = new Map();
  for (const r of og) for (const x of r.data || []) by.set(x.id, x);
  for (const x of sg?.data || []) if (!by.has(x.id)) by.set(x.id, { ...x, cislo: null });
  const list = [...by.values()].sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  return { list, loading: og.some(r => r.status === 'loading' && !r.data) || (sg && sg.status === 'loading' && !sg.data) };
}

function html() {
  const s = st(); if (!s) return '';
  const k = cust(), { list, loading } = portraits(), pick = list.find(x => x.id === s.pick) || s.found || null;
  const q = (s.q || '').trim(), shown = q ? list.filter(x => String(x.cislo || '').includes(q) || String(x.styl || '').toLowerCase().includes(q.toLowerCase())) : list;
  const items = (k?.objednavky || []).flatMap(o => o.polozky.map(i => ({ ...i, cislo: o.cislo })));
  const grid = loading && !list.length ? '<p class="muted small">Načítám portréty zákazníka…</p>' : !shown.length ? `<p class="muted small">${q ? 'Nic neodpovídá.' : 'Zákazník nemá žádné hotové portréty.'}</p>`
    : `<div class="pr-grid">${shown.slice(0, 90).map(x => { const u = sig(x.thumb || x.preview); return `<button type="button" class="pr-g${x.id === s.pick ? ' is-on' : ''}${x.objednano ? ' is-ordered' : ''}" data-act="pr-pick" data-arg="${esc(x.id)}" title="${esc([x.cislo ? 'č. ' + x.cislo : '', x.styl, x.objednano ? 'už objednaný' : ''].filter(Boolean).join(' · '))}">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : '<span class="pr-ph"></span>'}<span class="tiny">${x.cislo ? 'č.' + NB + esc(x.cislo) : esc((x.styl || '').slice(0, 14))}</span></button>`; }).join('')}</div>`;
  const swap = !pick ? '' : `<section class="pr-sec"><h3 class="section-title">Dát do objednávky místo</h3>
    <div class="pr-items">${items.map(i => { const ok = OK.includes(i.stav) && !i.gls, u = sig(i.thumb); return `<button type="button" class="pt-item${i.id === s.item ? ' is-on' : ''}" data-act="pr-item" data-arg="${esc(i.id)}" ${ok ? '' : 'disabled'} title="${esc(ok ? '' : WHY[i.stav] || 'nelze')}">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : '<span class="pt-ph"></span>'}<span class="tiny">${esc(i.cislo)} · ${i.kod ? esc(i.kod) : ''} ${esc(SIZE[i.rozmer] || '')}</span>${ok ? '' : `<span class="tiny muted">${esc(WHY[i.stav] || 'nelze')}</span>`}</button>`; }).join('') || '<p class="muted small">Zákazník nemá objednávku.</p>'}</div></section>`;
  const target = items.find(i => i.id === s.item);
  return `<div class="layer-back" data-act="pr-close"></div>
  <div class="dialog pr-dialog" role="dialog" aria-modal="true" aria-labelledby="pr-t" data-el="priradit-k-portretu" data-layer>
    <div class="row"><h2 id="pr-t" class="grow">Přiřadit k${NB}portrétu</h2><button type="button" class="btn btn-icon btn-quiet" data-act="pr-close" aria-label="Zavřít" data-autofocus>${icon('x')}</button></div>
    <div class="body"><div class="pr-top"><figure class="pr-shot"><img src="${esc(s.url)}" alt="Obrázek od zákazníka"><figcaption class="tiny muted trunc">${esc(s.name || 'příloha')}</figcaption></figure>
      <div class="pr-pick grow">${pick ? `<div class="pr-chosen">${sig(pick.thumb || pick.preview) ? `<img src="${esc(sig(pick.thumb || pick.preview))}" alt="">` : ''}<div><b>${pick.cislo ? 'Portrét č.' + NB + esc(pick.cislo) : 'Vybraný portrét'}</b><p class="muted tiny">${esc(pick.styl || '')}${pick.objednano ? ' · už je v objednávce' : ''}</p>${s.linked ? `<span class="badge ok">${icon('check', 12)} přiřazeno</span>` : ''}</div></div>` : '<p class="muted small">Který z portrétů zákazníka je na obrázku? Vyberte ho níže.</p>'}</div></div>
      <form class="row" data-submit="pr-find"><input class="input input-sm grow" data-input="pr-q" value="${esc(s.q || '')}" placeholder="Hledat číslo nebo styl" aria-label="Hledat číslo nebo styl" autocomplete="off"><button class="btn btn-sm">Najít</button></form>
      ${grid}${swap}</div>
    <div class="foot"><button type="button" class="btn" data-act="pr-close">Zavřít</button>
      ${pick && data.attachmentLink ? `<button type="button" class="btn" data-act="pr-link" ${s.busy || s.linked ? 'disabled' : ''}>${icon('link', 16)}Jen přiřadit</button>` : ''}
      <button type="button" class="btn btn-primary" data-act="pr-go" ${pick && target && !s.busy ? '' : 'disabled'} ${s.busy ? 'aria-busy="true"' : ''}>${s.busy ? 'Měním…' : target ? `Vyměnit portrét ${esc(target.kod || '')}` : 'Vyberte, co nahradit'}</button></div>
  </div>`;
}

export const act = {
  'pr-open': el => { ui.f.prirad = { att: el.dataset.arg, conv: el.dataset.conv, url: el.dataset.url, name: el.dataset.name, pick: null, found: null, item: null, q: '', busy: false, linked: false }; set({ modal: { type: 'custom', html } }); },
  'pr-close': () => { ui.f.prirad = null; set({ modal: null }); },
  'pr-pick': el => { const s = st(); s.pick = s.pick === el.dataset.arg ? null : el.dataset.arg; s.linked = false; set({}); },
  'pr-item': el => { const s = st(); s.item = s.item === el.dataset.arg ? null : el.dataset.arg; set({}); },
  'pr-find': async () => {
    const s = st(), q = (s.q || '').trim(); if (!/^[0-9]{3,}$|^[0-9a-f-]{36}$/i.test(q)) { set({}); return; }
    const { list } = portraits(); if (list.some(x => String(x.cislo) === q || x.id === q)) { s.pick = list.find(x => String(x.cislo) === q || x.id === q).id; set({}); return; }
    const x = await data.imageFind(q).catch(() => null);
    if (!x?.id || x.tisknutelny === false) { toast('Hotový portrét s tímto číslem jsem nenašel.', { tone: 'warn', ico: 'alert' }); return; }
    s.found = x; s.pick = x.id; set({});
  },
  'pr-link': async () => {
    const s = st(); if (!s?.pick || s.busy) return; s.busy = true; set({});
    try { await data.attachmentLink(s.att, s.pick); s.linked = true; reload('message:'); toast('Obrázek je přiřazený k portrétu. Tužka o tom ví.', { ico: 'link' }); }
    catch (e) { toast(e.message || 'Přiřazení se nepovedlo.', { tone: 'warn', ico: 'alert' }); }
    s.busy = false; set({});
  },
  'pr-go': async () => {
    const s = st(); if (!s?.pick || !s.item || s.busy) return; s.busy = true; set({});
    try {
      const live = await data.itemLive(s.item); if (!live) throw new Error('Portrét v objednávce se nepodařilo načíst.');
      if (data.attachmentLink && !s.linked) await data.attachmentLink(s.att, s.pick).catch(() => null);
      await data.swapImage(s.item, live.rev, s.pick, '');
      toast(`Portrét ${live.kod || ''} vyměněn, připravuje se tiskový soubor. Pak bude ve Várce.`, { ico: 'check', ms: 8000 });
      ui.f.prirad = null; reload('cust:'); reload('pmgal:'); reload('message:'); set({ modal: null });
    } catch (e) { s.busy = false; set({}); toast(e.message || 'Výměna se nepovedla.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
  },
};
export const input = { 'pr-q': el => { const s = st(); if (s) s.q = el.value; } };
