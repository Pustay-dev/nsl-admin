// Inbox → customer card → click a portrait: the portrait menu. Big preview, live state of its print file (spinner while the
// print worker prepares it, refreshed every few seconds), and two ways to change it before it is approved for print:
//   Vyměnit za jiný portrét: any finished portrait from the customer's gallery, or one found by its number / id,
//   Nahradit obrázkem z mailu: opens the crop dialog (priloha-tisk.js) with this portrait preselected.
// Optional comment = one AI edit the print worker applies while preparing (same as "poslat zpět").
import { ui, set, toast } from './ui.js';
import { esc, NB } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use, reload, peek } from './remote.js';
import { zprava, hlaska } from './zpravy-data.js';
import { WRITES } from './config.js';
import { STAV } from './live.js';
import * as PT from './priloha-tisk.js';

const SIZE = { '20x30': 'Mini 20 × 30 cm', '60x40': 'Klasický 40 × 60 cm', '60x90': 'Prémiový 60 × 90 cm', '90x135': 'Obrovský 90 × 135 cm' };
const SWAP = ['queued', 'awaiting_qc', 'blocked'];
const BUSY = ['queued', 'preparing'];
const st = () => ui.f.pm;
const sig = (path, bucket = 'previews') => (path ? use('sig:' + bucket + ':' + path, () => data.signed(path, bucket)).data : null);
let timer = null;

export const enabled = () => !!data.swapImage;
// Replaces the lightbox click on a portrait in the customer card.
export const attrs = (it, order, conv, ids) => `data-act="pm-open" data-arg="${esc(it.id)}" data-order="${esc(order.id)}" data-cislo="${esc(order.cislo)}" data-conv="${esc(conv)}" data-ids="${esc(ids)}"`;

function status(i) {
  if (!i) return '<p class="muted small">Načítám stav…</p>';
  const note = i.pozn ? `<p class="small pm-note">${icon('spark', 14)}Komentář k${NB}úpravě: ${esc(i.pozn)}</p>` : '';
  if (BUSY.includes(i.stav) || (i.stav === 'awaiting_qc' && !i.soubor)) return `<div class="pm-status is-busy" role="status"><span class="pm-spin" aria-hidden="true"></span><div><b>Připravuje se tiskový soubor…</b><p class="muted small">Obvykle do 3${NB}minut${i.pozn ? ', s úpravou podle komentáře o něco déle' : ''}. Stav se tu sám obnoví.</p>${note}</div></div>`;
  if (i.stav === 'awaiting_qc') return `<div class="pm-status is-ok">${icon('check', 18)}<div><b>Tiskový soubor je hotový</b><p class="muted small">Čeká na kontrolu.</p>${note}<div class="row wrap-row"><button type="button" class="btn btn-sm" data-act="pm-print">${icon('eye', 16)}Otevřít tiskový soubor</button><a class="btn btn-sm" href="#/varka">${icon('check', 16)}Jít na kontrolu</a></div></div></div>`;
  if (i.stav === 'blocked') return `<div class="pm-status is-bad">${icon('alert', 18)}<div><b>Příprava se zastavila</b><p class="muted small">${esc(i.hold || i.qc_pozn || 'Potřebuje ruční kontrolu.')}</p>${note}</div></div>`;
  return `<div class="pm-status">${icon('check', 18)}<div><b>${esc(STAV[i.stav]?.[0] || i.stav)}</b><p class="muted small">${i.stav === 'cancelled' ? 'Zrušený portrét.' : 'Už je schválený nebo u tiskárny, měnit ho tady nejde.'}</p></div></div>`;
}

function html() {
  const s = st(); if (!s) return '';
  const i = s.live || s.item, can = WRITES && i && SWAP.includes(i.stav) && !s.busy;
  const g = use('pmgal:' + s.order, () => data.orderGallery(s.order)), list = (g.data || []).filter(x => !(i?.thumb && x.thumb === i.thumb));
  const files = s.ids.flatMap(id => zprava(id).data?.prilohy || []).filter(a => (a.mime || '').startsWith('image/') && a.url && a.id);
  const pick = s.pick ? (list.find(x => x.id === s.pick) || s.found) : null;
  const gal = !can ? '' : `<section class="pm-sec"><h3 class="section-title">Vyměnit za jiný portrét</h3>
      <form class="row" data-submit="pm-find"><input class="input input-sm grow" name="ref" value="${esc(s.ref || '')}" data-input="pm-ref" placeholder="Číslo nebo ID portrétu" aria-label="Číslo nebo ID portrétu" autocomplete="off"><button class="btn btn-sm">Najít</button></form>
      ${s.found ? `<div class="pm-grid"><button type="button" class="pm-g${s.pick === s.found.id ? ' is-on' : ''}" data-act="pm-pick" data-arg="${esc(s.found.id)}" title="${esc(s.found.styl || '')}">${thumb(s.found)}<span class="tiny">č.${NB}${esc(s.found.cislo || '')}</span></button></div>` : ''}
      ${g.status === 'loading' && !g.data ? '<p class="muted small">Načítám galerii zákazníka…</p>' : list.length ? `<p class="muted tiny">Galerie zákazníka (${list.length})</p><div class="pm-grid">${list.slice(0, 60).map(x => `<button type="button" class="pm-g${s.pick === x.id ? ' is-on' : ''}${x.objednano ? ' is-ordered' : ''}" data-act="pm-pick" data-arg="${esc(x.id)}" title="${esc([x.styl, x.objednano ? 'už objednaný' : ''].filter(Boolean).join(' · '))}">${thumb(x)}<span class="tiny">č.${NB}${esc(x.cislo || '')}</span></button>`).join('')}</div>` : '<p class="muted small">V galerii zákazníka nejsou další portréty.</p>'}
    </section>
    ${files.length ? `<section class="pm-sec"><h3 class="section-title">Nahradit obrázkem z${NB}mailu</h3><div class="pm-grid">${files.map(a => `<button type="button" class="pm-g" data-act="pm-att" data-arg="${esc(a.id)}" data-url="${esc(a.url)}" data-name="${esc(a.filename || '')}" title="${esc(a.filename || '')}"><img src="${esc(a.url)}" alt="" decoding="async"><span class="tiny trunc">${esc(a.filename || 'příloha')}</span></button>`).join('')}</div></section>` : ''}
    <label class="pm-sec"><span class="section-title">Komentář k${NB}úpravě <span class="muted tiny">(nepovinné)</span></span><textarea class="textarea" rows="2" maxlength="500" data-input="pm-note" placeholder="Např. odstranit brýle z hlavy. Bez komentáře se portrét jen připraví k tisku.">${esc(s.note || '')}</textarea>
      <span class="muted tiny">S komentářem ho AI při přípravě tisku jednou upraví (placená úprava).</span></label>`;
  const big = sig(i?.thumb);
  return `<div class="layer-back" data-act="pm-close"></div>
  <div class="dialog pm-dialog" role="dialog" aria-modal="true" aria-labelledby="pm-t" data-el="menu-portretu" data-layer>
    <div class="row"><h2 id="pm-t" class="grow">Portrét ${esc(i?.kod || '')}</h2><button type="button" class="btn btn-icon btn-quiet" data-act="pm-close" aria-label="Zavřít" data-autofocus>${icon('x')}</button></div>
    <p class="muted small">${esc(s.cislo)} · ${esc(SIZE[i?.rozmer] || i?.rozmer || '')}${i?.styl ? ' · ' + esc(i.styl) : ''}</p>
    <div class="body"><div class="pm-top">${big ? (['awaiting_qc', 'ready_to_print', 'submitted', 'fulfilled'].includes(i?.stav) ? `<button type="button" class="pm-bigbtn" data-act="pm-print" title="Otevřít tiskový soubor" aria-label="Otevřít tiskový soubor"><img class="pm-big" src="${esc(big)}" alt="Portrét ${esc(i?.kod || '')}"><span class="pm-bigtip">${icon('eye', 14)}Tiskový soubor</span></button>` : `<img class="pm-big" src="${esc(big)}" alt="Portrét ${esc(i?.kod || '')}">`) : '<span class="pm-big is-empty"></span>'}<div class="grow">${status(i)}</div></div>${gal}</div>
    ${can ? `<div class="foot"><button type="button" class="btn btn-primary" data-act="pm-go" ${pick || (s.note || '').trim() ? '' : 'disabled'}>${pick ? 'Vyměnit portrét' : 'Upravit podle komentáře'}</button></div>` : s.busy ? '<div class="foot"><button type="button" class="btn btn-primary" disabled aria-busy="true">Měním…</button></div>' : ''}
  </div>`;
}
const thumb = x => { const u = sig(x.thumb || x.preview); return u ? `<img src="${esc(u)}" alt="" decoding="async">` : '<span class="pm-ph"></span>'; };

// Fresh state of the portrait every 5 s while it is being prepared (or right after a change).
function poll() {
  clearTimeout(timer);
  const s = st(); if (!s || ui.modal?.type !== 'custom' || ui.modal.html !== html) return;
  timer = setTimeout(async () => {
    const s2 = st(); if (!s2) return;
    try { const i = await data.itemLive(s2.id); if (st() === s2 && i) { const was = s2.live?.stav; s2.live = i; if (was && BUSY.includes(was) && !BUSY.includes(i.stav)) reload('cust:'); set({}); } } catch { /* next tick */ }
    poll();
  }, 5000);
}

export const act = {
  'pm-open': el => {
    const c = peek('cust:' + el.dataset.conv);
    const item = c?.objednavky.flatMap(o => o.polozky).find(x => x.id === el.dataset.arg) || null;
    ui.f.pm = { id: el.dataset.arg, order: el.dataset.order, cislo: el.dataset.cislo, conv: el.dataset.conv, ids: (el.dataset.ids || '').split(',').filter(Boolean), item, live: null, pick: null, found: null, ref: '', note: '', busy: false };
    set({ modal: { type: 'custom', html } });
    data.itemLive(el.dataset.arg).then(i => { const s = st(); if (s && s.id === el.dataset.arg && i) { s.live = i; set({}); } }).catch(() => {});
    poll();
  },
  'pm-close': () => { clearTimeout(timer); ui.f.pm = null; set({ modal: null }); },
  'pm-pick': el => { const s = st(); if (!s) return; s.pick = s.pick === el.dataset.arg ? null : el.dataset.arg; set({}); },
  'pm-find': async f => {
    const s = st(), ref = (s?.ref || '').trim(); if (!ref) return;
    try { const x = await data.imageFind(ref); if (!x?.id) { toast('Portrét s tímto číslem ani ID neexistuje.', { tone: 'warn', ico: 'alert' }); return; }
      if (x.tisknutelny === false) { toast('Tento obrázek není hotový portrét.', { tone: 'warn', ico: 'alert' }); return; }
      s.found = x; s.pick = x.id; set({}); }
    catch (e) { toast(hlaska(e, 'Hledání se nepovedlo.'), { tone: 'warn', ico: 'alert' }); }
  },
  'pm-att': el => {
    const s = st(); if (!s) return; clearTimeout(timer); ui.f.pm = null;
    el.dataset.conv = s.conv; PT.act['pt-open'](el);
    Object.assign(ui.f.prTisk, { order: s.order, item: s.id, mode: 'replace', note: s.note || '' }); set({});
  },
  'pm-print': async () => { const s = st(); if (!s) return; const u = await data.printUrl(s.id, true).catch(() => null); if (u) window.open(u, '_blank', 'noopener'); else toast('Tiskový soubor se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' }); },
  'pm-go': async () => {
    const s = st(); if (!s || s.busy || !(s.pick || (s.note || '').trim())) return;
    s.busy = true; set({});
    try {
      const live = await data.itemLive(s.id); if (!live) throw new Error('Portrét se nepodařilo načíst.');
      const note = (s.note || '').trim();
      await data.swapImage(s.id, live.rev, s.pick || null, note);
      toast(s.pick ? `Portrét ${live.kod || ''} vyměněn, připravuje se tiskový soubor.` : `Portrét ${live.kod || ''} se upraví podle komentáře.`, { ico: 'check', ms: 7000 });
      Object.assign(s, { busy: false, pick: null, found: null, ref: '', note: '', live: { ...live, rev: live.rev + 1, stav: 'queued', soubor: false, pozn: note || null } });
      reload('cust:'); reload('pmgal:'); set({}); poll();
    } catch (e) { s.busy = false; set({}); toast(hlaska(e, 'Výměna se nepovedla.'), { tone: 'warn', ico: 'alert', ms: 9000 }); }
  },
};
export const input = {
  'pm-ref': el => { const s = st(); if (s) s.ref = el.value; },
  'pm-note': el => { const s = st(); if (!s) return; const had = !!(s.note || '').trim(); s.note = el.value; if (had !== !!el.value.trim()) set({}); },
};
