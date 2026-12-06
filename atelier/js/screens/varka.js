// Kontrola várky: one portrait at a time → approve or return with a reason → summary → send to print → confirmation.
import * as store from '../store.js';
import { ui, set, toast, confirm } from '../ui.js';
import { esc, kc, count, time, when, NB, dateShort, dateLong, DAY, startOfDay } from '../format.js';
import { icon } from '../icons.js';
import { portrait, artPrinted, artDone, STYLE_LOOK } from '../art.js';
import { go } from '../router.js';

const REASONS = ['Obličej neodpovídá fotce', 'Chyba v rukou nebo očích', 'Neodpovídá zvolenému stylu', 'Nízká kvalita pro tisk', 'Nesplňuje přání zákazníka'];
const CHECKS = ['Obličej odpovídá fotce', 'Bez chyb v rukou, očích a prstech', 'Styl sedí k objednávce', 'Splňuje poznámku zákazníka'];
const PET_REASONS = ['Zvíře neodpovídá fotce', 'Chyba v očích, uších nebo tlapkách', 'Neodpovídá zvolenému stylu', 'Nízká kvalita pro tisk', 'Nesplňuje přání zákazníka'];
const isPet = o => o.subject.kind === 'dog' || o.subject.kind === 'cat';
const PET_CHECKS = ['Zvíře odpovídá fotce', 'Bez chyb v očích, uších a tlapkách', 'Styl sedí k objednávce', 'Splňuje poznámku zákazníka'];
const rv = () => (ui.f.rv ||= { returning: false, reason: '', text: '', checks: {} });
const resetRv = () => { ui.f.rv = { returning: false, reason: '', text: '', checks: {} }; };

function strip(r) {
  return `<ol class="rv-strip" aria-label="Portréty ve várce">${r.ids.map((id, i) => { const o = store.order(id), d = r.decisions[id];
    return `<li><button type="button" class="rv-thumb ${i === r.idx ? 'is-current' : ''} ${d ? 'is-' + d.d : ''}" data-act="rv-go" data-arg="${i}" aria-label="${esc(o.id)}, ${d ? (d.d === 'ok' ? 'schváleno' : 'vráceno') : 'čeká'}" ${i === r.idx ? 'aria-current="true"' : ''} data-k="rvt-${i}">
      ${portrait(o.subject, o.style)}${d ? `<span class="rv-mark">${icon(d.d === 'ok' ? 'check' : 'return', 12)}</span>` : ''}</button></li>`; }).join('')}
    <li><button type="button" class="rv-thumb rv-sum ${r.idx === r.ids.length ? 'is-current' : ''}" data-act="rv-go" data-arg="${r.ids.length}" aria-label="Souhrn" data-k="rvt-sum">${icon('printer', 18)}</button></li></ol>`;
}

function itemView(r) {
  const id = r.ids[r.idx], o = store.order(id), c = store.customer(o.customerId), p = store.product(o.productId), st = store.style(o.style), d = r.decisions[id], v = rv();
  const decided = d ? `<div class="rv-decided ${d.d}" data-el="rozhodnuti">${icon(d.d === 'ok' ? 'check' : 'return', 18)}<div class="grow"><b>${d.d === 'ok' ? 'Schváleno do tisku' : 'Vráceno k úpravě'}</b>${d.reason ? `<span>${esc(d.reason)}</span>` : ''}</div>
      <button type="button" class="btn btn-sm" data-act="rv-clear" data-arg="${id}">Změnit</button></div>` : '';
  const returnPanel = v.returning && !d ? `<form class="rv-return" data-submit="rv-return" data-el="duvod-vraceni">
      <p class="label" id="rv-reasons">Proč portrét vracíte?</p>
      <div class="chips" role="radiogroup" aria-labelledby="rv-reasons">${(isPet(o) ? PET_REASONS : REASONS).map((x, i) => `<button type="button" class="chip" role="radio" aria-checked="${v.reason === x}" aria-pressed="${v.reason === x}" data-act="rv-reason" data-arg="${i}" data-k="rvr-${i}">${esc(x)}</button>`).join('')}</div>
      <textarea class="textarea" data-input="rv-text" data-k="rv-text" rows="2" placeholder="Poznámka pro úpravu (nepovinné)">${esc(v.text)}</textarea>
      <div class="row"><button type="button" class="btn btn-quiet" data-act="rv-cancel">Zrušit</button><span class="grow"></span>
        <button class="btn btn-primary" ${v.reason ? '' : 'disabled'} data-k="rv-return-ok">${icon('return', 18)}Vrátit k úpravě</button></div>
    </form>` : '';
  return `<div class="rv-grid">
    <section class="card rv-stage" data-el="porovnani" aria-label="Porovnání fotky a portrétu">
      <figure class="rv-portrait">${portrait(o.subject, o.style, { label: 'Portrét: ' + o.subject.label })}<figcaption><span class="badge lilac">${esc(st.name)}</span></figcaption></figure>
      <figure class="rv-photo">${portrait(o.subject, 'foto', { label: 'Fotka od zákazníka' })}<figcaption>Fotka od zákazníka</figcaption></figure>
    </section>
    <aside class="card rv-side" data-el="detail-portretu">
      <div class="rv-head"><span class="muted small">${r.idx + 1} z${NB}${r.ids.length}</span><h2>${esc(o.subject.label)}</h2><p class="ink2 small">${esc(o.id)} · ${esc(c.name)} · ${esc(p.name)}</p></div>
      ${o.note ? `<div class="note" data-el="poznamka-zakaznika">${icon('chat', 18)}<p><b>Poznámka zákazníka:</b> ${esc(o.note)}</p></div>` : ''}
      <fieldset class="rv-checks"><legend class="label">Kontrolní body</legend>${(isPet(o) ? PET_CHECKS : CHECKS).map((x, i) => `<label class="check"><input type="checkbox" data-change="rv-check" data-arg="${i}" data-k="rvc-${i}" ${v.checks[i] ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span>${esc(x)}</span></label>`).join('')}</fieldset>
      ${decided}${returnPanel}
      ${!d && !v.returning ? `<div class="rv-actions">
        <button type="button" class="btn btn-lg btn-primary" data-act="rv-ok" data-k="rv-ok" data-el="schvalit">${icon('check', 18)}Schválit<kbd>A</kbd></button>
        <button type="button" class="btn btn-lg" data-act="rv-back" data-k="rv-back" data-el="vratit">${icon('return', 18)}Vrátit k úpravě<kbd>R</kbd></button></div>` : ''}
      <div class="rv-nav"><button type="button" class="btn btn-quiet btn-sm" data-act="rv-go" data-arg="${r.idx - 1}" ${r.idx === 0 ? 'disabled' : ''}>${icon('arrowL', 16)}Předchozí</button>
        <span class="muted tiny">Zaplaceno ${when(o.paidAt, store.now())}</span>
        <button type="button" class="btn btn-quiet btn-sm" data-act="rv-go" data-arg="${r.idx + 1}">Další${icon('arrowR', 16)}</button></div>
    </aside>
  </div>`;
}

function summary(r) {
  const ok = r.ids.filter(id => r.decisions[id]?.d === 'ok'), back = r.ids.filter(id => r.decisions[id]?.d === 'back'), rest = r.ids.filter(id => !r.decisions[id]);
  const sum = ok.reduce((s, id) => s + store.order(id).total, 0);
  const tile = (id, extra = '') => { const o = store.order(id); return `<button type="button" class="sum-tile" data-act="rv-go" data-arg="${r.ids.indexOf(id)}"><span class="thumb">${portrait(o.subject, o.style)}</span><span class="grow"><b class="trunc">${esc(o.subject.label)}</b><span class="muted tiny trunc">${esc(o.id)} · ${esc(extra || store.style(o.style).name)}</span></span></button>`; };
  return `<section class="card rv-summary" data-el="souhrn-varky">
    <div class="sum-top"><div><h2>Souhrn várky</h2><p class="ink2">${count(ok.length, 'portrét půjde', 'portréty půjdou', 'portrétů půjde')} do tisku${back.length ? `, ${count(back.length, 'se vrací', 'se vrací', 'se vrací')} k${NB}úpravě` : ''}.</p></div>
      <div class="sum-nums"><div><span class="kpi-value">${ok.length}</span><span class="muted small">do tisku</span></div><div><span class="kpi-value">${back.length}</span><span class="muted small">k úpravě</span></div><div><span class="kpi-value">${kc(sum)}</span><span class="muted small">hodnota</span></div></div></div>
    ${rest.length ? `<div class="note warn">${icon('alert', 18)}<p>${count(rest.length, 'portrét ještě nemá', 'portréty ještě nemají', 'portrétů ještě nemá')} rozhodnutí. <button type="button" class="link" data-act="rv-go" data-arg="${r.ids.indexOf(rest[0])}">Dokončit kontrolu</button></p></div>` : ''}
    <div class="sum-cols">
      <div><p class="section-title">Do tisku</p><div class="sum-list">${ok.map(id => tile(id)).join('') || '<p class="muted small">Zatím nic.</p>'}</div></div>
      <div><p class="section-title">K úpravě</p><div class="sum-list">${back.map(id => tile(id, r.decisions[id].reason)).join('') || '<p class="muted small">Nic se nevrací.</p>'}</div></div>
    </div>
    <div class="sum-foot"><a class="btn btn-quiet" href="#/dnes">Dokončit později</a><span class="grow"></span>
      <button type="button" class="btn btn-lg btn-primary" data-act="rv-send" data-k="rv-send" data-el="odeslat-do-tisku" ${rest.length || (!ok.length && !back.length) ? 'disabled' : ''}>${icon('printer', 18)}${ok.length ? `Odeslat ${count(ok.length, 'portrét', 'portréty', 'portrétů')} do tisku` : 'Dokončit kontrolu'}</button></div>
  </section>`;
}

function successView() {
  const s = store.get(), ls = s.lastSent, b = ls?.id ? s.batches.find(x => x.id === ls.id) : null;
  if (!ls) return `<section class="card">${'<div class="empty">' + artDone() + '<h3>Nic ke kontrole</h3><p>Nové objednávky se tu objeví hned po zaplacení. Zatím si odpočiňte.</p><a class="btn btn-primary" href="#/dnes">Zpět na Dnes</a></div>'}</section>`;
  return `<section class="card rv-done" data-el="varka-odeslana">
    ${artPrinted()}
    <h2>${b ? `Várka ${esc(b.id)} je na cestě do tiskárny` : 'Kontrola dokončena'}</h2>
    <p class="ink2">${b ? `${count(b.orderIds.length, 'portrét odešel', 'portréty odešly', 'portrétů odešlo')} v${NB}${time(b.sentAt)}. Tisk trvá zhruba dvě hodiny, potom balíky předáte Zásilkovně` : 'Do tisku tentokrát nic nejde'}${ls.back ? `. ${count(ls.back, 'portrét se vrátil', 'portréty se vrátily', 'portrétů se vrátilo')} k${NB}úpravě.` : '.'}</p>
    <div class="row center"><a class="btn btn-lg btn-primary" href="#/dnes" data-autofocus data-k="done-home">Zpět na Dnes</a><a class="btn btn-lg" href="#/objednavky" data-act="orders-print">Zobrazit v${NB}objednávkách</a></div>
  </section>`;
}

export default {
  title: () => 'Kontrola várky',
  render() {
    const s = store.get(), r = s.review, q = store.batchQueue();
    let body;
    if (r && r.ids.length) body = `${strip(r)}${r.idx >= r.ids.length ? summary(r) : itemView(r)}`;
    else if (q.length) body = '<div class="card"><p class="muted">Připravuji várku…</p></div>';
    else body = successView();
    const done = r ? r.ids.filter(id => r.decisions[id]).length : 0;
    return `<div class="page varka">
      <header class="page-head"><div class="titles"><a class="eyebrow back" href="#/dnes">${icon('arrowL', 16)}Dnes</a><h1>Kontrola várky</h1>
        <p class="lede">${r && r.ids.length ? `${done} z${NB}${r.ids.length} rozhodnuto. Schvalujte klávesou <kbd>A</kbd>, vracejte klávesou <kbd>R</kbd>.` : q.length ? '' : 'Tady procházíte portréty před tiskem.'}</p></div></header>
      ${body}
    </div>`;
  },
  after() { const s = store.get(), q = store.batchQueue(); if (q.length && (!s.review || q.some(o => !s.review.ids.includes(o.id)))) store.actions.startReview(); },
  act: {
    'rv-go': el => { const r = store.get().review; const i = Number(el.dataset.arg); if (i < 0 || i > r.ids.length) return; resetRv(); store.actions.reviewGo(i); },
    'rv-ok': () => { const r = store.get().review, id = r.ids[r.idx]; resetRv(); store.actions.decide(id, 'ok'); toast('Schváleno: ' + store.order(id).subject.label, { undo: true, ms: 3500 }); },
    'rv-back': () => { rv().returning = true; set({}); setTimeout(() => document.querySelector('[data-k="rvr-0"]')?.focus(), 0); },
    'rv-cancel': () => { resetRv(); set({}); },
    'rv-reason': el => { const r = store.get().review, o = store.order(r.ids[r.idx]); rv().reason = (isPet(o) ? PET_REASONS : REASONS)[Number(el.dataset.arg)]; set({}); },
    'rv-check': el => { const v = rv(); v.checks[el.dataset.arg] = el.checked; },
    'rv-return': () => {
      const v = rv(); if (!v.reason) return;
      const r = store.get().review, id = r.ids[r.idx], reason = v.reason + (v.text.trim() ? ' – ' + v.text.trim() : '');
      resetRv(); store.actions.decide(id, 'back', reason); toast('Vráceno k úpravě: ' + store.order(id).subject.label, { undo: true, ico: 'return', ms: 3500 });
    },
    'rv-clear': el => { resetRv(); store.actions.clearDecision(el.dataset.arg); },
    'rv-send': async () => {
      const r = store.get().review, ok = r.ids.filter(id => r.decisions[id]?.d === 'ok'), back = r.ids.length - ok.length;
      const dz = store.service('doprava');
      if (ok.length) {
        const yes = await confirm({ title: `Odeslat ${count(ok.length, 'portrét', 'portréty', 'portrétů')} do tisku?`, ok: 'Odeslat do tisku', el: 'potvrdit-tisk',
          body: `<p>Tiskárna dostane tiskové soubory a začne do hodiny. Hodnota várky ${kc(ok.reduce((s, id) => s + store.order(id).total, 0))}.</p>${back ? `<p>${count(back, 'portrét se vrátí', 'portréty se vrátí', 'portrétů se vrátí')} k úpravě.</p>` : ''}${dz.status !== 'ok' ? `<div class="note warn">${icon('alert', 18)}<p>${esc(dz.note)}</p></div>` : ''}` });
        if (!yes) return;
      }
      const res = store.actions.sendBatch();
      toast(res.id ? `Várka ${res.id} odeslána do tisku` : 'Kontrola dokončena', { ico: 'printer', tone: 'ok' });
    },
    'orders-print': () => { ui.f.orders = { status: 'tisk', period: 'all' }; ui.q.orders = ''; go('objednavky'); },
  },
  input: { 'rv-text': el => { rv().text = el.value; } },
  keys(e) {
    const r = store.get().review; if (!r) return;
    const k = e.key.toLowerCase();
    if (k === 'arrowright') { e.preventDefault(); this.act['rv-go']({ dataset: { arg: r.idx + 1 } }); }
    else if (k === 'arrowleft') { e.preventDefault(); this.act['rv-go']({ dataset: { arg: r.idx - 1 } }); }
    else if (r.idx < r.ids.length && !r.decisions[r.ids[r.idx]] && !rv().returning) {
      if (k === 'a') { e.preventDefault(); this.act['rv-ok'](); }
      else if (k === 'r') { e.preventDefault(); this.act['rv-back'](); }
    }
  },
  escape() { if (rv().returning) { resetRv(); set({}); return true; } return false; },
};
void STYLE_LOOK;
