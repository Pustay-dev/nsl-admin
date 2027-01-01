// Návrhy webu (Jakub 22. 12.: "nová sekce s návrhy na změny v tématu, kde vždy budou přiložené fotky, jednoduché a intuitivní").
// Návrh zakládá Claude (private.web_proposals + fotky v bucketu web-proposals, postup v CLAUDE.md). Tady: podívat se a vybrat.
// Schválit = souhlas s nasazením na živý web (Jakub 2. 1. 2027: „Odteď vždy“). Smí jen vlastník s druhým ověřením, souhlas se zapíše
// do private.web_proposal_consents a naplánovaný úkol Clauda změnu nasadí (RUNS). Do převzetí jde vzít zpět. Web odsud nikdo přímo nemění.
import { ui, set, toast } from '../ui.js';
import { esc, ago, count } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { DATA, WRITES } from '../config.js';
import { auth } from '../auth.js';

const st = () => (ui.f.nav ||= { tab: 'new', busy: {} });
const TABS = [['new', 'K rozhodnutí', ['new']], ['approved', 'Schválené', ['approved']], ['done', 'Ostatní', ['live', 'later', 'rejected']]];
const BADGE = { live: ['ok', 'Na webu'], later: ['neutral', 'Odloženo'], rejected: ['neutral', 'Zamítnuto'], approved: ['warn', 'Schváleno, zatím není na webu'] };
const canDecide = () => DATA === 'mock' || (WRITES && auth.who?.role === 'owner');
const rows = () => use('web-proposals', () => data.webProposals()).data?.rows || [];
const day = d => new Date(d + 'T12:00:00').toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' });
const RUNS = [9, 13, 17, 21]; // hodiny v Praze, kdy Claude schválené změny nasazuje (úkol „Nasadit schválené návrhy webu“)
const nextRun = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Europe/Prague' }).format(new Date())) % 24, x = RUNS.find(r => r > h); return x ? `dnes po ${x}. hodině` : `zítra po ${RUNS[0]}. hodině`; };
const choice = p => (p.options || []).find(o => o.id === p.choice);

const shots = p => (p.images || []).length ? `<div class="nav-shots" role="group" aria-label="Fotky návrhu" tabindex="0">${p.images.map((x, i) => `<button type="button" class="nav-shot" data-act="nav-zoom" data-arg="${esc(p.id)}" data-i="${i}" aria-label="${esc('Zvětšit: ' + (x.label || 'fotka ' + (i + 1)))}">
    ${x.url ? `<img src="${esc(x.url)}" alt="" decoding="async" ${x.w && x.h ? `width="${Number(x.w)}" height="${Number(x.h)}"` : ''}>` : `<span class="nav-noimg muted small">Fotku se nepodařilo načíst</span>`}
    ${x.label ? `<span class="nav-cap">${esc(x.label)}</span>` : ''}</button>`).join('')}</div>` : '';

function decide(p) {
  const busy = st().busy[p.id] ? 'disabled' : '', id = esc(p.id);
  if (p.status === 'approved') {
    const back = l => canDecide() ? `<div class="nav-btns"><button type="button" class="btn" data-act="nav-set" data-arg="${id}" data-status="new" ${busy}>${icon('undo', 16)}${l}</button></div>` : '';
    if (p.work_note) return `<div class="nav-next"><p><b>Na web se to nedostalo</b><br><span class="small">${esc(p.work_note)}</span></p>${back('Vrátit k rozhodnutí')}</div>`;
    if (p.taken_at) return '<div class="nav-next"><p><b>Claude to právě nasazuje na web</b><br><span class="small">Výsledek se ukáže tady.</span></p></div>';
    return `<div class="nav-next"><p><b>${esc(choice(p)?.label || 'Schváleno')}</b><br><span class="small">Na web to Claude nasadí ${nextRun()}. Do té doby to jde vzít zpět.</span></p>${back('Vzít zpět')}</div>`;
  }
  if (p.status !== 'new') return canDecide() && p.status !== 'live' ? `<div class="nav-btns"><button type="button" class="btn btn-quiet" data-act="nav-set" data-arg="${id}" data-status="new" ${busy}>${icon('undo', 16)}Vrátit k rozhodnutí</button></div>` : '';
  if (!canDecide()) return '<p class="muted small">Rozhoduje vlastník.</p>';
  const yes = (p.options || []).filter(o => o.id !== 'ne'); // „Zatím ne“ je tlačítko Odložit
  const opts = yes.length ? yes : [{ id: '', label: 'Schválit a nasadit', text: '' }];
  return `${p.reask ? `<p class="nav-warn">${icon('alert', 18)}<span><b>Návrh se po vašem schválení změnil.</b> Podívejte se na něj a schvalte ho prosím znovu.</span></p>` : ''}<div class="nav-opts">${opts.map(o => `<button type="button" class="nav-opt${o.recommended ? ' is-rec' : ''}" data-act="nav-set" data-arg="${id}" data-status="approved" data-choice="${esc(o.id)}" ${busy}>
      <span class="nav-opt-t"><b>${esc(o.label)}</b>${o.recommended ? '<span class="badge lilac">Doporučeno</span>' : ''}</span>${o.text ? `<span class="small">${esc(o.text)}</span>` : ''}${icon('chevR', 18)}</button>`).join('')}</div>
    <div class="nav-btns"><button type="button" class="btn" data-act="nav-set" data-arg="${id}" data-status="later" ${busy}>${icon('clock', 16)}Odložit</button>
      <button type="button" class="btn btn-quiet" data-act="nav-set" data-arg="${id}" data-status="rejected" ${busy}>${icon('x', 16)}Zamítnout</button></div>
    <p class="small muted nav-hint">Klepnutím schvalujete nasazení na živý web. Claude ho udělá ${nextRun()}.</p>`;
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
    ${p.status === 'live' && p.work_note ? `<p class="small muted">${esc(p.work_note)}</p>` : ''}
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
        await data.webProposalDecide(id, status, el.dataset.choice || null, rows().find(x => x.id === id)?.seen);
        toast({ approved: 'Schváleno, Claude to nasadí', later: 'Odloženo, najdete to v Ostatních', rejected: 'Zamítnuto, najdete to v Ostatních', new: 'Vráceno k rozhodnutí' }[status]);
        f.tab = status === 'approved' ? 'approved' : 'new'; // po výběru je hned vidět další krok
      } catch (e) { toast(e?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
      delete f.busy[id]; reload('web-proposals');
    },
  },
};
