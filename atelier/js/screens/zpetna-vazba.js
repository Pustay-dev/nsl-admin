// Zpětná vazba: co nám zákazníci řekli. Zdroj 1 = recenze z generátoru (okno po 30 generacích + starší z galerie,
// RPC admin_feedback, moderace admin_feedback_moderate = jen interní stav, nic se nezveřejňuje).
// Další zdroje (komentáře Meta/IG, naše videa) přibydou jako další položky v SOURCES.
import { ui, set, toast, empty } from '../ui.js';
import { esc, num, dateShort, ago, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { WRITES } from '../config.js';
import { detail as customer } from './zakaznici-live.js';

const SOURCES = [
  { id: 'review', label: 'Recenze z generátoru', live: true },
  { id: 'meta', label: 'Komentáře Facebook a Instagram', live: false },
  { id: 'video', label: 'Naše videa', live: false },
];
const FILTERS = [['pending', 'Ke kontrole'], ['approved', 'Schválené'], ['rejected', 'Zamítnuté'], ['all', 'Vše']];
const STARS = [5, 4, 3, 2, 1];
const st = () => (ui.f.fb ||= { status: 'all', stars: 0, q: '' });
const stars = n => `<span class="fb-stars" aria-label="${n} z 5 hvězd">${'★'.repeat(n)}<span class="fb-off">${'★'.repeat(5 - n)}</span></span>`;
const BADGE = { pending: ['warn', 'Ke kontrole'], approved: ['ok', 'Schváleno'], rejected: ['bad', 'Zamítnuto'] };

function row(x) {
  const [tone, lab] = BADGE[x.status] || ['', x.status];
  return `<li class="fb-item" data-el="recenze">
    <div class="fb-top">${stars(x.rating)}<b class="trunc">${esc(x.name || 'Bez jména')}</b><span class="badge ${tone}">${lab}</span>
      <span class="muted small fb-when" title="${esc(new Date(x.at).toLocaleString('cs-CZ'))}">${esc(ago(Date.parse(x.at)))}</span></div>
    <p class="fb-body">${esc(x.body)}</p>
    <div class="fb-meta muted small">${x.email ? esc(x.email) + ' · ' : ''}${x.generations ? count(x.generations, 'portrét', 'portréty', 'portrétů') + ' · ' : ''}<a href="#/zpetna-vazba/z/${esc(x.id)}">Zákazník</a>
      ${WRITES ? `<span class="grow"></span>${x.status !== 'approved' ? `<button type="button" class="btn btn-sm btn-soft" data-act="fb-set" data-arg="${esc(x.id)}" data-status="approved">${icon('check', 14)}Schválit</button>` : ''}
        ${x.status !== 'rejected' ? `<button type="button" class="btn btn-sm btn-quiet" data-act="fb-set" data-arg="${esc(x.id)}" data-status="rejected">${icon('x', 14)}Zamítnout</button>` : ''}
        ${x.status !== 'pending' ? `<button type="button" class="btn btn-sm btn-quiet" data-act="fb-set" data-arg="${esc(x.id)}" data-status="pending" title="Vrátit ke kontrole">${icon('undo', 14)}</button>` : ''}` : ''}</div>
  </li>`;
}

function render() {
  const head = lede => `<header class="page-head"><div class="titles"><h1>Zpětná vazba</h1><p class="lede">${lede}</p></div>
    <div class="actions"><button type="button" class="btn" data-act="fb-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  if (!data.feedback) return `<div class="page">${head('Co nám zákazníci píšou.')}${empty({ title: 'Zpětná vazba ukazuje jen živá data', text: 'Otevřete Ateliér na admin.pustay.cz/atelier/ a přihlaste se.' })}</div>`;
  const r = use('feedback', () => data.feedback());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page">${head(r.status === 'error' ? (off ? 'Ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(off ? 'Čeká na zapnutí v databázi.' : r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  }
  const c = r.data.counts || {}, all = r.data.rows || [], f = st();
  const dist = STARS.map(n => [n, all.filter(x => x.rating === n).length]), max = Math.max(1, ...dist.map(d => d[1]));
  const q = f.q.trim().toLowerCase();
  const rows = all.filter(x => (f.status === 'all' || x.status === f.status) && (!f.stars || x.rating === f.stars) && (!q || `${x.name} ${x.body} ${x.email}`.toLowerCase().includes(q)));
  const lede = c.total ? `<b>${count(c.total, 'recenze', 'recenze', 'recenzí')}</b>, průměr <b>${String(c.avg ?? 0).replace('.', ',')}${NB}★</b>${c.pending ? ` · <b>${c.pending}</b> ke kontrole` : ''}${c.week ? ` · ${c.week} za 7${NB}dní` : ''}.` : 'Zatím žádná recenze. Okno s recenzí se ukáže zákazníkům po 30 generacích.';
  return `<div class="page feedback">${head(lede)}
    <div class="fb-grid">
      <aside class="fb-side">
        <section class="card fb-sum" data-el="hodnoceni">
          <div class="fb-avg"><span class="fb-big tnum">${String(c.avg ?? '–').replace('.', ',')}</span>${stars(Math.round(c.avg || 0))}<span class="muted small">${count(c.total || 0, 'hodnocení', 'hodnocení', 'hodnocení')}</span></div>
          <ul class="fb-dist">${dist.map(([n, k]) => `<li><button type="button" class="fb-bar ${f.stars === n ? 'is-on' : ''}" data-act="fb-stars" data-arg="${n}" aria-pressed="${f.stars === n}"><span class="tnum">${n}${NB}★</span><span class="progress thin"><span data-css="width:${((k / max) * 100).toFixed(1)}%"></span></span><span class="tnum muted">${k}</span></button></li>`).join('')}</ul>
        </section>
        <section class="card fb-sources" data-el="zdroje"><div class="card-head"><h2>Zdroje</h2></div>
          <ul>${SOURCES.map(s => `<li class="${s.live ? '' : 'muted'}"><span class="dot ${s.live ? 'ok' : 'off'}" aria-hidden="true"></span>${esc(s.label)}${s.live ? `<span class="tnum muted small">${num(c.total || 0)}</span>` : '<span class="badge">brzy</span>'}</li>`).join('')}</ul>
        </section>
      </aside>
      <section class="card fb-list" data-el="recenze-seznam">
        <div class="fb-tools">
          <div class="seg" role="group" aria-label="Stav">${FILTERS.map(([k, l]) => `<button type="button" aria-pressed="${f.status === k}" data-act="fb-status" data-arg="${k}">${l}${k !== 'all' && c[k] ? ` <span class="muted">${c[k]}</span>` : ''}</button>`).join('')}</div>
          <label class="search"><span class="sr">Hledat v recenzích</span>${icon('search', 18)}<input class="input" data-input="fb-q" data-k="fb-q" value="${esc(f.q)}" placeholder="Hledat v recenzích…" autocomplete="off"></label>
          ${f.stars ? `<button type="button" class="chip" aria-pressed="true" data-act="fb-stars" data-arg="${f.stars}">${f.stars}${NB}★ ${icon('x', 12)}</button>` : ''}
        </div>
        ${rows.length ? `<ul class="fb-items">${rows.map(row).join('')}</ul>` : `<p class="muted fb-none">${all.length ? 'Nic neodpovídá filtru.' : 'Zatím tu nic není.'}</p>`}
      </section>
    </div></div>`;
}

export default {
  title: () => 'Zpětná vazba',
  render,
  layer: ({ r }) => (r.params[0] === 'z' && r.params[1] && data.sessionDetail ? customer(r.params[1], '#/zpetna-vazba') : ''),
  input: { 'fb-q': el => { st().q = el.value; set({}); } },
  act: {
    'fb-reload': () => reload('feedback'),
    'fb-status': el => { st().status = el.dataset.arg; set({}); },
    'fb-stars': el => { const n = Number(el.dataset.arg); st().stars = st().stars === n ? 0 : n; set({}); },
    'fb-set': async el => {
      el.disabled = true;
      try { await data.feedbackModerate(el.dataset.arg, el.dataset.status); toast(el.dataset.status === 'approved' ? 'Recenze schválena' : el.dataset.status === 'rejected' ? 'Recenze zamítnuta' : 'Vráceno ke kontrole', { ico: 'check' }); reload('feedback'); }
      catch (err) { el.disabled = false; toast(err.message || 'Nepodařilo se uložit.', { tone: 'warn', ico: 'alert' }); }
    },
  },
};
