// Návrhy webu (Jakub 22. 12.: "nová sekce s návrhy na změny v tématu, kde vždy budou přiložené fotky, jednoduché a intuitivní").
// Návrh zakládá Claude (private.web_proposals + fotky v bucketu web-proposals, postup v CLAUDE.md). Tady: podívat se a vybrat.
// Výběr NIC nenasazuje, jen zapíše rozhodnutí (jen vlastník). Na živý web jde změna až po pokynu ve vlákně.
import { ui, set, toast } from '../ui.js';
import { esc, ago, count } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { DATA, WRITES } from '../config.js';
import { auth } from '../auth.js';

const st = () => (ui.f.nav ||= { tab: 'new', busy: {} });
const TABS = [['new', 'K rozhodnutí', ['new']], ['approved', 'Vybrané', ['approved']], ['done', 'Ostatní', ['live', 'later', 'rejected']]];
const BADGE = { live: ['ok', 'Na webu'], later: ['neutral', 'Odloženo'], rejected: ['neutral', 'Zamítnuto'], approved: ['warn', 'Vybráno, zatím není na webu'] };
const canDecide = () => DATA === 'mock' || (WRITES && auth.who?.role === 'owner');
const rows = () => use('web-proposals', () => data.webProposals()).data?.rows || [];
const day = d => new Date(d + 'T12:00:00').toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' });
const order = p => `Nasaď návrh „${p.title}“` + (choice(p) ? `, varianta „${choice(p).label}“.` : '.');
const choice = p => (p.options || []).find(o => o.id === p.choice);

const shots = p => (p.images || []).length ? `<div class="nav-shots" role="group" aria-label="Fotky návrhu" tabindex="0">${p.images.map((x, i) => `<button type="button" class="nav-shot" data-act="nav-zoom" data-arg="${esc(p.id)}" data-i="${i}" aria-label="${esc('Zvětšit: ' + (x.label || 'fotka ' + (i + 1)))}">
    ${x.url ? `<img src="${esc(x.url)}" alt="" decoding="async" ${x.w && x.h ? `width="${Number(x.w)}" height="${Number(x.h)}"` : ''}>` : `<span class="nav-noimg muted small">Fotku se nepodařilo načíst</span>`}
    ${x.label ? `<span class="nav-cap">${esc(x.label)}</span>` : ''}</button>`).join('')}</div>` : '';

function decide(p) {
  const busy = st().busy[p.id] ? 'disabled' : '', id = esc(p.id);
  if (p.status === 'approved') {
    return `<div class="nav-next"><p><b>${esc(choice(p)?.label || 'Schváleno')}</b><br><span class="small">Na web se to dostane, až to potvrdíte ve vlákně. Zpráva je připravená, stačí ji vložit.</span></p>
      <div class="nav-btns">${p.thread_url ? `<button type="button" class="btn btn-primary" data-act="nav-send" data-arg="${id}">${icon('link', 18)}Zkopírovat zprávu a otevřít vlákno</button>` : ''}
      ${canDecide() ? `<button type="button" class="btn btn-quiet" data-act="nav-set" data-arg="${id}" data-status="new" ${busy}>${icon('undo', 16)}Změnit výběr</button>` : ''}</div></div>`;
  }
  if (p.status !== 'new') return canDecide() && p.status !== 'live' ? `<div class="nav-btns"><button type="button" class="btn btn-quiet" data-act="nav-set" data-arg="${id}" data-status="new" ${busy}>${icon('undo', 16)}Vrátit k rozhodnutí</button></div>` : '';
  if (!canDecide()) return '<p class="muted small">Rozhoduje vlastník.</p>';
  const opts = p.options?.length ? p.options : [{ id: '', label: 'Schválit', text: '' }];
  return `<div class="nav-opts">${opts.map(o => `<button type="button" class="nav-opt${o.recommended ? ' is-rec' : ''}" data-act="nav-set" data-arg="${id}" data-status="approved" data-choice="${esc(o.id)}" ${busy}>
      <span class="nav-opt-t"><b>${esc(o.label)}</b>${o.recommended ? '<span class="badge lilac">Doporučeno</span>' : ''}</span>${o.text ? `<span class="small">${esc(o.text)}</span>` : ''}${icon('chevR', 18)}</button>`).join('')}</div>
    <div class="nav-btns"><button type="button" class="btn" data-act="nav-set" data-arg="${id}" data-status="later" ${busy}>${icon('clock', 16)}Odložit</button>
      <button type="button" class="btn btn-quiet" data-act="nav-set" data-arg="${id}" data-status="rejected" ${busy}>${icon('x', 16)}Zamítnout</button></div>
    <p class="small muted nav-hint">Výběr se jen uloží. Na web nic nejde, dokud to nepotvrdíte ve vlákně.</p>`;
}

function card(p) {
  const [tone, lab] = BADGE[p.status] || [];
  return `<article class="card nav-card" data-el="navrh-${esc(p.id)}">
    <header class="nav-h"><h2>${esc(p.title)}</h2>
      <p class="nav-sum">${esc(p.summary)}</p></header>
    ${p.status === 'approved' ? decide(p) : ''}
    ${shots(p)}
    ${p.warning && p.status !== 'live' ? `<p class="nav-warn">${icon('alert', 18)}<span>${p.due_on ? `<b>Rozhodnout do ${esc(day(p.due_on))}</b> ` : ''}${esc(p.warning)}</span></p>` : ''}
    ${p.status === 'approved' ? '' : decide(p)}
    <footer class="nav-foot small muted">${lab ? `<span class="badge ${tone}">${lab}</span>` : ''}<span>Přidáno ${esc(ago(Date.parse(p.created_at)))}</span>
      ${p.preview_url ? `<a href="${esc(p.preview_url)}" target="_blank" rel="noopener">${icon('eye', 14)}Vyzkoušet na webu</a>` : ''}
      ${p.thread_url ? `<a href="${esc(p.thread_url)}" target="_blank" rel="noopener">${icon('chat', 14)}Napsat připomínku</a>` : ''}</footer>
    ${p.reason ? `<details class="nav-why"><summary>Proč to navrhujeme</summary><p>${esc(p.reason)}</p></details>` : ''}
  </article>`;
}

function render() {
  const f = st(), r = data.webProposals ? use('web-proposals', () => data.webProposals()) : null;
  const all = r?.data?.rows || [], n = all.filter(p => p.status === 'new').length;
  const head = lede => `<header class="page-head"><div class="titles"><h1>Návrhy webu</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Stav">${TABS.map(([k, l, s]) => { const c = all.filter(p => s.includes(p.status)).length; return `<button type="button" aria-pressed="${f.tab === k}" data-act="nav-tab" data-arg="${k}">${l}${c ? ` <span class="muted">${c}</span>` : ''}</button>`; }).join('')}</div>
    <button type="button" class="btn btn-icon" data-act="nav-reload" aria-label="Obnovit" title="Obnovit">${icon('refresh', 18)}</button></div></header>`;
  if (!r) return `<div class="page">${head('Jen v živém adminu.')}</div>`;
  if (!r.data) return `<div class="page">${head(r.status === 'error' ? 'Nepodařilo se načíst.' : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  const list = all.filter(p => TABS.find(t => t[0] === f.tab)[2].includes(p.status));
  return `<div class="page navrhy">${head(n ? `<b>${count(n, 'návrh čeká', 'návrhy čekají', 'návrhů čeká')}</b> na vaše rozhodnutí.` : 'Nic nečeká na rozhodnutí.')}
    ${list.length ? `<div class="nav-list">${list.map(card).join('')}</div>` : `<section class="card"><p class="muted">${f.tab === 'new' ? 'Až bude připravená další změna webu, objeví se tady i s fotkami.' : 'Zatím nic.'}</p></section>`}</div>`;
}

// Prohlížeč fotek přes celou obrazovku; img.zoomable = přiblížení ze zoom.js.
const Z = { id: null, i: 0 };
const zoomHtml = () => {
  const p = rows().find(x => x.id === Z.id), im = p?.images || [], x = im[Z.i];
  if (!x) return '';
  return `<div class="layer-back lb-back" data-act="modal-cancel"></div>
  <div class="lightbox" role="dialog" aria-modal="true" aria-label="${esc(x.label || p.title)}" data-el="nahled" data-layer><img class="zoomable" src="${esc(x.url || '')}" alt="${esc(x.label || p.title)}">
    <span class="lb-note tiny">${esc(x.label || '')}${im.length > 1 ? ` · ${Z.i + 1}/${im.length}` : ''}</span>
    ${im.length > 1 ? `<button type="button" class="btn btn-icon nav-lb nav-lb-l" data-act="nav-step" data-arg="-1" aria-label="Předchozí fotka">${icon('arrowL')}</button><button type="button" class="btn btn-icon nav-lb nav-lb-r" data-act="nav-step" data-arg="1" aria-label="Další fotka">${icon('arrowR')}</button>` : ''}
    <button type="button" class="btn btn-icon lb-x" data-act="modal-cancel" aria-label="Zavřít" data-autofocus>${icon('x')}</button></div>`;
};

export default {
  title: () => 'Návrhy webu',
  render,
  act: {
    'nav-tab': el => { st().tab = el.dataset.arg; set({}); },
    'nav-reload': () => reload('web-proposals'),
    'nav-zoom': el => { Z.id = el.dataset.arg; Z.i = Number(el.dataset.i); set({ modal: { type: 'custom', over: true, html: zoomHtml } }); },
    'nav-step': el => { const n = rows().find(x => x.id === Z.id)?.images?.length || 1; Z.i = (Z.i + Number(el.dataset.arg) + n) % n; set({}); },
    'nav-set': async el => {
      const f = st(), id = el.dataset.arg, status = el.dataset.status; if (f.busy[id]) return;
      f.busy[id] = true; set({});
      try {
        await data.webProposalDecide(id, status, el.dataset.choice || null);
        toast({ approved: 'Vybráno. Zbývá potvrdit ve vlákně', later: 'Odloženo, najdete to v Ostatních', rejected: 'Zamítnuto, najdete to v Ostatních', new: 'Vráceno k rozhodnutí' }[status]);
        f.tab = status === 'approved' ? 'approved' : 'new'; // po výběru je hned vidět další krok
      } catch (e) { toast(e?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
      delete f.busy[id]; reload('web-proposals');
    },
    'nav-send': el => {
      const p = rows().find(x => x.id === el.dataset.arg); if (!p?.thread_url) return;
      const copied = navigator.clipboard?.writeText(order(p)) || Promise.reject();
      copied.then(() => toast('Zpráva zkopírována, vložte ji do vlákna'), () => toast('Napište do vlákna: ' + order(p), { ms: 12000 }));
      window.open(p.thread_url, '_blank', 'noopener');
    },
  },
};
