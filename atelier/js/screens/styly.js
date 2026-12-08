// Styly: the live portrait-style catalogue. A style (family) belongs to one collection and has one variant per audience;
// each variant has its own status, card image and prompt. Read-only here; editing stays in the current admin for now.
import { ui, set, drawer, empty } from '../ui.js';
import { esc, num, pct, count, norm, dateLong } from '../format.js';
import { icon } from '../icons.js';
import { artSearch } from '../art.js';
import { data, mode } from '../data/index.js';
import { use, reload } from '../remote.js';
import { OLD_ADMIN_URL } from '../config.js';
import { botSection, botActs } from './styly-bot.js';

// Five statuses in the database, three on screen (same grouping as the current admin).
const SHOWN = s => (s === 'live' ? 'live' : s === 'review' || s === 'draft' ? 'review' : 'hidden');
const LABEL = { live: ['Živý', 'ok'], review: ['K posouzení', 'warn'], hidden: ['Skrytý', 'neutral'] };
const RAW = { live: 'živý', review: 'k posouzení', draft: 'rozpracovaný', hidden: 'skrytý, jen přes odkaz', retired: 'vyřazený' };
const FACTORY = { ready: 'připraveno', needs_review: 'čeká na kontrolu', published: 'zveřejněno' };
const PERIODS = [[3, '3 dny'], [7, '7 dní'], [30, '30 dní']];
const SORTS = [['trend', 'Nejvíc portrétů'], ['orders', 'Nejvíc objednávek'], ['conv', 'Nejlepší konverze'], ['fix', 'K opravě'], ['new', 'Nejnovější'], ['name', 'A až Z']];
const f = () => (ui.f.styles ||= { st: 'live', col: 'all', aud: 'all', sort: 'trend', days: 7 });
const badge = s => { const [l, tone] = LABEL[SHOWN(s)]; return `<span class="badge ${tone}">${l}</span>`; };
const img = (src, alt = '') => (src && /^https:\/\//.test(src) ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">` : '');

// what a style is missing to be healthy on the shop (same rules as the current admin)
export function issues(x) {
  const out = [], live = x.variants.filter(v => v.status === 'live');
  if (x.status === 'review') out.push('čeká na posouzení');
  if (x.status === 'live' && !live.length) out.push('živý styl bez živé varianty');
  if (x.status === 'live' && !x.cover_url) out.push('chybí titulní obrázek');
  if (live.some(v => !v.image)) out.push('varianta bez obrázku karty');
  if (x.status === 'live' && live.length === 1) out.push('jen pro jedno publikum');
  if (x.status === 'live' && (x.examples_ready ?? 0) < 6) out.push('galerie ukázek ' + (x.examples_ready ?? 0) + '/6');
  return out;
}

function model() {
  const fl = f(), cat = use('styles', data.styles), rec = use('styles-recent:' + fl.days, () => data.styleRecent(fl.days));
  if (!cat.data) return { cat, fl };
  const r = rec.data || {}, q = norm(ui.q.styles || '');
  const all = cat.data.styles.map(x => { const g = r[x.id]?.generated ?? 0, o = r[x.id]?.orders ?? 0; return { x, g, o, conv: g ? o / g * 100 : 0, fix: issues(x) }; });
  const base = all.filter(a => (fl.col === 'all' || a.x.collection === fl.col)
    && (fl.aud === 'all' || a.x.variants.some(v => v.audience === fl.aud && v.status !== 'retired'))
    && (!q || norm([a.x.name, a.x.id, ...a.x.variants.flatMap(v => [v.id, v.name])].join(' ')).includes(q)));
  const list = base.filter(a => fl.st === 'all' || SHOWN(a.x.status) === fl.st);
  const by = { trend: a => a.g, orders: a => a.o, conv: a => a.conv * 1e3 + a.o, fix: a => a.fix.length * 1e6 + a.g, new: a => new Date(a.x.created_at).getTime() }[fl.sort];
  list.sort(fl.sort === 'name' ? (a, b) => a.x.name.localeCompare(b.x.name, 'cs') : (a, b) => by(b) - by(a));
  return { cat, rec, fl, all, base, list };
}

function card(a, total, periodLabel) {
  const { x } = a, live = x.variants.filter(v => v.status === 'live'), cover = live.find(v => v.image)?.image || x.cover_url || x.variants.find(v => v.image)?.image;
  return `<article class="card style-card card-link is-${SHOWN(x.status)}" data-el="styl-${esc(x.id)}">
    <a class="style-art" href="#/styly/${esc(x.id)}" data-k="st-${esc(x.id)}" aria-label="${esc(x.name)}, detail stylu">${img(cover)}${badge(x.status)}${a.fix.length ? `<span class="badge warn style-fix" title="${esc(a.fix.join(' · '))}">${a.fix.length} k opravě</span>` : ''}</a>
    <div class="style-body"><h2>${esc(x.name)}</h2>
      <p class="muted small">${count(live.length, 'živá varianta', 'živé varianty', 'živých variant')}${x.variants.length > live.length ? ' z ' + x.variants.length : ''}</p>
      <dl class="style-stats"><div><dt>Portréty</dt><dd>${num(a.g)}</dd></div><div><dt>Objednávky</dt><dd>${num(a.o)}</dd></div><div><dt>Konverze</dt><dd>${a.g ? pct(a.conv) : '—'}</dd></div></dl>
      <div class="share" aria-hidden="true" title="Podíl na portrétech za ${esc(periodLabel)}"><span data-css="width:${(a.g / total) * 100}%"></span></div></div>
  </article>`;
}

function detail(id) {
  const cat = use('styles', data.styles); if (!cat.data) return '';
  const x = cat.data.styles.find(s => s.id === id); if (!x) return '';
  const col = cat.data.collections.find(c => c.id === x.collection), aud = Object.fromEntries(cat.data.audiences.map(a => [a.id, a.label]));
  const fix = issues(x), vs = x.variants;
  const rows = vs.map(v => `<tr><td><div class="row cell-portrait"><span class="thumb sm">${img(v.image)}</span><span class="cell-2"><span class="trunc">${esc(v.name)}</span><span class="muted tiny">${esc(aud[v.audience] || v.audience)}</span></span></div></td>
      <td><span class="badge ${LABEL[SHOWN(v.status)][1]}" title="${esc(RAW[v.status] || v.status)}">${esc(RAW[v.status] || v.status)}</span></td>
      <td class="r">${num(v.generated_7d)}</td><td class="r hide-sm">${num(v.generated_total)}</td><td class="r">${num(v.orders)}</td></tr>`).join('');
  const body = `
    ${x.cover_url ? `<figure class="style-cover">${img(x.cover_url, 'Titulní obrázek stylu ' + x.name)}</figure>` : ''}
    ${x.tagline ? `<div class="note">${icon('chat', 18)}<p>${esc(x.tagline)}</p></div>` : ''}
    ${fix.length ? `<div class="note warn">${icon('alert', 18)}<p><b>K opravě:</b> ${esc(fix.join(', '))}.</p></div>` : ''}
    <dl class="facts">
      <div><dt>Kolekce</dt><dd>${esc(col?.label || x.collection || '—')}</dd></div>
      <div><dt>Stav v databázi</dt><dd>${esc(RAW[x.status] || x.status)}</dd></div>
      <div><dt>Portrétů celkem</dt><dd class="tnum">${num(x.generated_total)}</dd></div>
      <div><dt>Galerie ukázek</dt><dd>${x.examples_ready ?? 0} / 6</dd></div>
      <div><dt>Referenční obrázek stylu</dt><dd>${x.has_reference ? 'ano' : 'ne'}</dd></div>
      <div><dt>Továrna na styly</dt><dd>${x.factory ? esc(FACTORY[x.factory.status] || x.factory.status) : 'ruční styl'}</dd></div>
      <div><dt>Vytvořeno</dt><dd>${dateLong(new Date(x.created_at).getTime())}</dd></div>
      <div><dt>ID</dt><dd>${esc(x.id)}</dd></div>
    </dl>
    <div><p class="section-title">Varianty podle publika</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Varianta</th><th>Stav</th><th class="r">7 dní</th><th class="r hide-sm">Celkem</th><th class="r">Objednávky</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted tiny">Portréty za 7 dní a celkem, objednávky za celou dobu. Zákazník vidí jen živé varianty živého stylu.</p></div>`;
  const foot = `<span class="muted small">Tady jen ke čtení.</span><a class="btn btn-primary" href="${OLD_ADMIN_URL}/#/styles/${encodeURIComponent(x.id)}" target="_blank" rel="noopener">${icon('link', 18)}Upravit v současném adminu</a>`;
  return drawer({ el: 'detail-stylu', label: 'Styl ' + x.name, title: `<div class="row"><h2>${esc(x.name)}</h2>${badge(x.status)}</div>`, sub: `${esc(col?.label || '')} · ${count(vs.length, 'varianta', 'varianty', 'variant')}`, body, foot, close: '#/styly' });
}

export default {
  title: ({ r }) => (r.params[0] ? r.params[0] + ' · Styly' : 'Styly'),
  render() {
    const m = model(), { cat, fl } = m;
    const head = (lede, actions = '') => `<header class="page-head"><div class="titles"><h1>Styly</h1><p class="lede">${lede}</p></div><div class="actions">${actions}</div></header>`;
    if (!cat.data) return `<div class="page styles">${head(cat.status === 'error' ? 'Katalog stylů se nepodařilo načíst.' : 'Načítám katalog stylů…')}
      ${cat.status === 'error' ? `<section class="card">${empty({ art: artSearch(), title: 'Data nejsou k dispozici', text: cat.error?.message || 'Zkuste to znovu.', action: '<button type="button" class="btn" data-act="st-reload">Zkusit znovu</button>' })}</section>` : '<div class="style-grid" aria-busy="true">' + '<div class="card style-card skeleton"></div>'.repeat(6) + '</div>'}</div>`;
    const { all, base, list, rec } = m, periodLabel = PERIODS.find(p => p[0] === fl.days)[1];
    const liveStyles = all.filter(a => a.x.status === 'live'), liveVars = liveStyles.reduce((n, a) => n + a.x.variants.filter(v => v.status === 'live').length, 0);
    const best = [...all].sort((a, b) => b.g - a.g)[0], total = Math.max(1, all.reduce((n, a) => n + a.g, 0)), toFix = liveStyles.filter(a => a.fix.length).length;
    const lede = `Na webu ${liveStyles.length >= 2 && liveStyles.length <= 4 ? 'jsou' : 'je'} ${count(liveStyles.length, 'živý styl', 'živé styly', 'živých stylů')} v${' '}${count(liveVars, 'variantě', 'variantách', 'variantách')}.`
      + (best?.g ? ` Za ${esc(periodLabel)} nejvíc táhne <b>${esc(best.x.name)}</b> (${pct(best.g / total * 100)} portrétů).` : '')
      + (toFix ? ` <span class="lede-warn">${icon('alert', 16)}${count(toFix, 'živý styl má', 'živé styly mají', 'živých stylů má')} co opravit.</span>` : '');
    const n = k => (k === 'all' ? base.length : base.filter(a => SHOWN(a.x.status) === k).length);
    return `<div class="page styles">
      ${head(lede, `<div class="seg" role="group" aria-label="Období" data-el="filtr-obdobi">${PERIODS.map(([d, l]) => `<button type="button" aria-pressed="${fl.days === d}" data-act="st-days" data-arg="${d}">${l}</button>`).join('')}</div>`)}
      ${mode === 'mock' ? `<div class="note">${icon('eye', 18)}<p><b>Ukázková data:</b> zkrácený snímek živého katalogu z 6. 12. (15 z 60 stylů). Živá data po přihlášení: <a class="link" href="?data=api#/styly">přepnout</a>.</p></div>` : ''}
      ${botSection()}
      <section class="card" data-el="katalog-stylu">
        <div class="toolbar">
          <label class="search"><span class="sr">Hledat styl</span>${icon('search', 18)}<input class="input" data-search data-input="q" data-k="styles-q" value="${esc(ui.q.styles || '')}" placeholder="Název stylu nebo varianty…" autocomplete="off"><kbd>/</kbd></label>
          <label class="sr" for="st-aud">Publikum</label><select class="select" id="st-aud" data-change="st-aud" data-k="st-aud"><option value="all">Všechna publika</option>${cat.data.audiences.map(a => `<option value="${esc(a.id)}" ${fl.aud === a.id ? 'selected' : ''}>${esc(a.label)}${a.enabled ? '' : ' (vypnuto)'}</option>`).join('')}</select>
          <label class="sr" for="st-sort">Řazení</label><select class="select" id="st-sort" data-change="st-sort" data-k="st-sort">${SORTS.map(([k, l]) => `<option value="${k}" ${fl.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        </div>
        <div class="chips" role="group" aria-label="Stav" data-el="filtr-stav">${['live', 'review', 'hidden', 'all'].map(k => `<button type="button" class="chip" aria-pressed="${fl.st === k}" data-act="st-status" data-arg="${k}">${k === 'all' ? 'Vše' : LABEL[k][0]}<span class="n">${num(n(k))}</span></button>`).join('')}</div>
        <div class="chips" role="group" aria-label="Kolekce" data-el="filtr-kolekce"><button type="button" class="chip" aria-pressed="${fl.col === 'all'}" data-act="st-col" data-arg="all">Všechny kolekce</button>${cat.data.collections.map(c => `<button type="button" class="chip" aria-pressed="${fl.col === c.id}" data-act="st-col" data-arg="${esc(c.id)}">${esc(c.label)}</button>`).join('')}</div>
      </section>
      ${list.length ? `<div class="style-grid">${list.map(a => card(a, total, periodLabel)).join('')}</div>`
        : `<section class="card">${empty({ art: artSearch(), title: 'Nic tu není', text: 'Na tenhle filtr nesedí žádný styl.', action: '<button type="button" class="btn" data-act="st-reset">Zrušit filtry</button>' })}</section>`}
      <p class="muted small center">Portréty a objednávky za ${esc(periodLabel)}${rec?.status === 'loading' ? ' (načítám…)' : ''}. Konverze = objednané portréty z vygenerovaných.</p>
    </div>`;
  },
  layer: ({ r }) => (r.params[0] ? detail(r.params[0]) : ''),
  input: { q: el => { ui.q.styles = el.value; set({}); } },
  act: {
    'st-days': el => { f().days = Number(el.dataset.arg); set({}); },
    'st-status': el => { f().st = el.dataset.arg; set({}); },
    'st-col': el => { f().col = el.dataset.arg; set({}); },
    'st-aud': el => { f().aud = el.value; set({}); },
    'st-sort': el => { f().sort = el.value; set({}); },
    'st-reset': () => { ui.f.styles = null; ui.q.styles = ''; set({}); },
    'st-reload': () => reload('styles'),
    ...botActs,
  },
};
