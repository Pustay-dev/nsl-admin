// Kukátko: hravý, ale důkladný přehled "jak nám jde web" pro Lukyho a Vojtu.
// Všechno z jednoho rychlého RPC admin_kukatko (skutečné relace, portréty a objednávky z databáze). Filtry (zdroj, zařízení,
// nový/vracející se) fungují jen pro návštěvníky, kteří přijali analytické cookies; bez filtru jsou započteni všichni.
// Obrázky: admin_wall (hotové portréty zaplacených objednávek). Clarity se otevírá v nové záložce.
import { ui, set, empty } from '../ui.js';
import { esc, num, pct, kc, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const CLARITY = 'https://clarity.microsoft.com/projects/view/zeieyznfek/';
const FUNNEL_SINCE = '2026-11-27';
const DOW = ['pondělí', 'úterý', 'středu', 'čtvrtek', 'pátek', 'sobotu', 'neděli'];
const DOW_S = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const CHANNELS = [['meta', 'Meta (FB/IG)'], ['direct', 'Přímo'], ['organic_search', 'Vyhledávání'], ['social', 'Sociální sítě'], ['email', 'E-mail'], ['referral', 'Odkaz'], ['paid_other', 'Jiná reklama']];
const CH = Object.fromEntries(CHANNELS);
const DEV = { mobile: 'Telefon', desktop: 'Počítač', tablet: 'Tablet' };
const sinceDays = () => Math.max(1, Math.ceil((Date.now() - new Date(FUNNEL_SINCE).getTime()) / 864e5));
const st = () => (ui.f.kk ||= { range: 'since', channel: '', device: '', visitor: '', styles: 'score', metric: 'generated', hours: 'generated', fresh: 0 });
const dm = d => { const x = new Date(d); return x.getDate() + '.' + NB + (x.getMonth() + 1) + '.'; };
const p1 = (a, b) => (b ? (Math.round((a / b) * 1000) / 10).toLocaleString('cs-CZ') + NB + '%' : '–');
const seg = (act, cur, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button type="button" aria-pressed="${cur === v}" data-act="${act}" data-arg="${esc(v)}">${l}</button>`).join('')}</div>`;

const big = (el, ico, label, value, sub, tone = '') => `<div class="kk-big ${tone}" data-el="${el}"><span class="kk-big-ico">${icon(ico, 22)}</span>
  <span class="kk-big-n">${value}</span><span class="kk-big-l">${label}</span><span class="kk-big-s">${sub}</span></div>`;

function funnel(F) {
  const rows = [['Otevřeli generátor', F.sessions], ['Nahráli fotku', F.uploaded], ['Dostali portrét', F.generated], ['Zkusili víc portrétů', F.multi], ['Dali do košíku', F.carted], ['Zaplatili', F.paid]];
  const top = Math.max(1, rows[0][1]);
  return rows.map(([l, n], i) => `<div class="kk-fun-row"><div class="kk-fun-top"><span>${l}</span><span><b>${num(n || 0)}</b> <span class="muted small">${i ? p1(n, rows[i - 1][1]) + ' z předchozího · ' : ''}${p1(n, top)} všech</span></span></div>
    <span class="kk-bar"><i data-css="width:${Math.max(2, ((n || 0) / top) * 100)}%"></i></span></div>`).join('');
}

const METRICS = [['generated', 'Portréty'], ['sessions', 'Návštěvy'], ['orders', 'Objednané portréty'], ['revenue', 'Tržby']];
function trend(daily, m) {
  const mx = Math.max(1, ...daily.map(d => d[m] || 0)), step = Math.ceil(daily.length / 8);
  const lab = v => (m === 'revenue' ? (v >= 1000 ? Math.round(v / 1000) + 'k' : String(v)) : String(v));
  return `<div class="kk-chart" role="img" aria-label="Trend po dnech">${daily.map((d, i) => `<div class="kk-col-bar" title="${esc(dm(d.day))}: ${esc(m === 'revenue' ? kc(d.revenue) : num(d[m] || 0))}">
      <span class="kk-ord">${(d[m] || 0) && (daily.length <= 10 || i % step === 0) ? lab(d[m]) : ''}</span><span class="kk-stick"><i data-css="height:${Math.max(2, ((d[m] || 0) / mx) * 100)}%"></i></span>
      <span class="kk-day">${i % step === 0 ? esc(dm(d.day)) : ''}</span></div>`).join('')}</div>`;
}

// Hodnocení stylu: kolik Kč styl vydělal navíc (+) nebo méně (−) proti průměrnému stylu se stejným počtem lidí.
// Tržba na člověka je vyhlazená k průměru (K lidí „průměrného“ stylu navíc), takže styl s pár lidmi zůstane blízko nuly
// a velké skóre dostane jen styl, který je zároveň populární a vydělává líp (nebo hůř) než ostatní.
const K = 100;
function scored(list) {
  const ses = list.reduce((a, r) => a + (r.sessions || 0), 0), rev = list.reduce((a, r) => a + (r.revenue || 0), 0);
  const avg = ses ? rev / ses : 0;
  return list.map(s => ({ ...s, conv: s.sessions ? s.buyers / s.sessions : 0,
    score: s.sessions ? (s.sessions / (s.sessions + K)) * ((s.revenue || 0) - s.sessions * avg) : 0 }));
}
const sc = v => (v >= 0 ? '+' : '−') + kc(Math.abs(Math.round(v)));

function styles(list, mode) {
  const MIN = 30; // styl s méně lidmi nechává konverzi náhodě
  const rows = scored(list);
  if (mode === 'score') {
    const all = [...rows].sort((a, b) => b.score - a.score), top = all.slice(0, 6), low = all.length > 9 ? all.slice(-3) : [];
    const mx = Math.max(1, ...all.map(r => Math.abs(r.score)));
    const row = (r, i) => `<div class="kk-row"><span class="trunc"><span class="muted">${i}.</span> ${esc(r.name)}</span><b>${sc(r.score)}</b>
      <span class="kk-bar"><i data-css="width:${Math.max(3, (Math.abs(r.score) / mx) * 100)}%${r.score < 0 ? ';background:var(--bad-dot)' : ''}"></i></span>
      <span class="muted small kk-sub">${num(r.sessions)} lidí zkusilo · ${num(r.buyers)} koupilo (${p1(r.buyers, r.sessions)}) · ${kc(r.revenue)}</span></div>`;
    return `<div class="kk-styles">${top.map((r, i) => row(r, i + 1)).join('') || '<p class="muted">Zatím bez dat.</p>'}
      ${low.length ? `<h3 class="kk-h3">Nejvíc ztrácí</h3>${low.map((r, i) => row(r, all.length - low.length + i + 1)).join('')}` : ''}</div>
      <p class="muted small kk-note">Skóre = o kolik Kč styl vydělal víc (+) nebo míň (−) než průměrný styl při stejném počtu lidí. Styly s málo lidmi zůstávají blízko nuly.</p>`;
  }
  const key = mode === 'convert' ? r => r.conv : mode === 'revenue' ? r => r.revenue : r => r.generated;
  const shown = (mode === 'convert' ? rows.filter(r => r.sessions >= MIN) : rows).sort((a, b) => key(b) - key(a)).slice(0, 8);
  const mx = Math.max(1e-9, ...shown.map(key));
  const val = r => (mode === 'convert' ? p1(r.buyers, r.sessions) : mode === 'revenue' ? kc(r.revenue) : num(r.generated));
  return `<div class="kk-styles">${shown.map((r, i) => `<div class="kk-row"><span class="trunc"><span class="muted">${i + 1}.</span> ${esc(r.name)}</span><b>${val(r)}</b>
    <span class="kk-bar"><i data-css="width:${Math.max(3, (key(r) / mx) * 100)}%"></i></span>
    <span class="muted small kk-sub">${num(r.sessions)} lidí zkusilo · ${num(r.buyers)} koupilo · ${num(r.orders)} portrétů · ${kc(r.revenue)} · skóre ${sc(r.score)}</span></div>`).join('') || '<p class="muted">Zatím bez dat.</p>'}</div>
    ${mode === 'convert' ? `<p class="muted small kk-note">Jen styly, které zkusilo aspoň ${MIN} lidí, ať konverzi nehýbe náhoda.</p>` : ''}`;
}

function attempts(a) {
  if (!a.length) return '<p class="muted">Zatím bez dat.</p>';
  const mx = Math.max(1, ...a.map(x => x.sessions));
  return a.map(x => `<div class="kk-row"><span>${esc(x.b)}${NB}${x.b === '1' ? 'pokus' : 'pokusů'}</span><b>${p1(x.paid, x.sessions)}</b><span class="kk-bar"><i data-css="width:${Math.max(3, (x.sessions / mx) * 100)}%"></i></span>
    <span class="muted small kk-sub">${num(x.sessions)} lidí · ${num(x.paid)} koupilo</span></div>`).join('');
}

function hours(list) {
  const grid = {}; let mx = 1; for (const x of list) { grid[x.dow + '-' + x.hour] = x.n; mx = Math.max(mx, x.n); }
  let html = '<div class="kk-heat"><span></span>' + Array.from({ length: 24 }, (_, h) => `<span class="kk-hl">${h % 3 === 0 ? h : ''}</span>`).join('');
  for (let d = 1; d <= 7; d++) {
    html += `<span class="kk-hd">${DOW_S[d - 1]}</span>`;
    for (let h = 0; h < 24; h++) { const n = grid[d + '-' + h] || 0; html += `<span class="kk-hc" title="${DOW_S[d - 1]} ${h}:00 · ${n}" data-css="opacity:${n ? (0.18 + 0.82 * n / mx).toFixed(2) : 0.06}"></span>`; }
  }
  return html + '</div>';
}

function segTable(title, rows, label, act, cur) {
  if (!rows.length) return '';
  return `<div class="kk-seg"><h3>${title}</h3>${rows.map(r => `<button type="button" class="kk-seg-row" aria-pressed="${cur === r.k}" data-act="${act}" data-arg="${esc(r.k)}">
    <span class="trunc">${esc(label(r.k))}</span><span class="muted small">${num(r.sessions)} návštěv</span><b>${p1(r.paid, r.sessions)}</b></button>`).join('')}</div>`;
}

function portraits() {
  const r = use('kukatko:wall', async () => {
    const rows = ((await data.wall('paid', null, 12)) || []).filter(x => x.thumb || x.preview);
    return Promise.all(rows.map(async x => ({ url: await data.signed(x.thumb || x.preview).catch(() => null) })));
  });
  if (!r.data) return `<p class="muted">${r.status === 'error' ? 'Fotky se nenačetly.' : 'Načítám portréty…'}</p>`;
  const ok = r.data.filter(x => x.url);
  return ok.length ? `<div class="kk-grid">${ok.map(x => `<div class="kk-img"><img src="${esc(x.url)}" alt="" loading="lazy" decoding="async"></div>`).join('')}</div>` : '<p class="muted">Zatím žádné zaplacené portréty.</p>';
}

function render() {
  const f = st(), days = f.range === 'since' ? sinceDays() : Number(f.range);
  const head = lede => `<header class="page-head"><div class="titles"><h1>Kukátko</h1><p class="lede">${lede}</p></div>
    <div class="actions"><button type="button" class="btn" data-act="kk-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  const filters = `<div class="kk-filters" data-el="kukatko-filtry">
    ${seg('kk-range', f.range, [['since', `Od 27.${NB}11.`], ['14', '14 dní'], ['7', '7 dní']])}
    <label class="kk-sel">Zdroj <select class="select" data-change="kk-channel"><option value="">Všechny</option>${CHANNELS.map(([k, l]) => `<option value="${k}" ${f.channel === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${seg('kk-device', f.device, [['', 'Vše'], ['mobile', 'Telefon'], ['desktop', 'Počítač'], ['tablet', 'Tablet']])}
    ${seg('kk-visitor', f.visitor, [['', 'Všichni'], ['new', 'Noví'], ['returning', 'Vracející se']])}</div>`;
  if (!data.analytics) return `<div class="page kukatko">${head('Jak nám jde web.')}${empty({ title: 'Kukátko ukazuje jen živá data', text: 'Otevři Ateliér na admin.pustay.cz/atelier/ a přihlas se.' })}</div>`;
  const r = use(`kukatko:an:${days}:${f.channel}:${f.device}:${f.visitor}:${f.fresh}`, () => data.analytics(days, f.channel || null, f.device || null, f.visitor || null));
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page kukatko">${head(r.status === 'error' ? (off ? 'Čeká na zapnutí v databázi.' : /timeout|57014/.test(String(r.error?.message) + r.error?.code) ? 'Výpočet s tímhle filtrem trval moc dlouho. Zkus to za chvíli znovu nebo bez filtru.' : 'Čísla se nepodařilo načíst.') : 'Načítám…')}${filters}${r.status === 'error' && !off ? `<section class="card"><p class="muted">${esc(r.error?.message || 'Chyba')}</p></section>` : ''}</div>`;
  }
  const a = r.data, F = a.funnel || {}, daily = a.daily || [], seg_ = a.segments || {};
  const gen = daily.reduce((s, d) => s + d.generated, 0);
  const best = (a.heatmap || []).reduce((m, x) => (x.n > (m?.n || 0) ? x : m), null);
  const bestOrd = (a.order_hours || []).reduce((m, x) => (x.n > (m?.n || 0) ? x : m), null);
  const filtered = a.filtered, cov = a.coverage || {};
  const lede = (f.range === 'since' ? 'Od spuštění jednostránkového funnelu, 27. 11.' : `Posledních ${days} dní.`) + (filtered ? ` Filtr bere jen návštěvníky, které umíme rozpoznat (${p1(cov.tracked, cov.all)} všech).` : ' Skutečné relace a objednávky, bez cookies.');
  const cartSizes = a.cart_sizes || [], sizes = a.sizes || [];
  const upd = a.cached_at ? ` Čísla z ${new Date(a.cached_at).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}, obnovují se á 10${NB}min.` : '';
  return `<div class="page kukatko">${head(lede + upd)}${filters}
    <div class="kk-bigs kk-bigs5">
      ${big('kukatko-navstevy', 'eye', 'návštěv', num(F.sessions || 0), `${p1(F.uploaded, F.sessions)} nahrálo fotku`)}
      ${big('kukatko-portrety', 'spark', 'lidí dostalo portrét', num(F.generated || 0), `celkem ${num(gen)} portrétů, ${num(F.multi || 0)} zkusilo víc`, 'lilac')}
      ${big('kukatko-kosik', 'bag', 'v košíku', num(F.carted || 0), `${p1(F.carted, F.sessions)} návštěv`, 'peach')}
      ${big('kukatko-objednavky', 'box', 'zaplatilo', num(F.paid || 0), `${num(F.items || 0)} portrétů · ${p1(F.paid, F.sessions)} návštěv`, 'mint')}
      ${big('kukatko-trzby', 'coins', 'tržby', kc(F.revenue || 0), F.paid ? `${kc((F.revenue || 0) / F.paid)} na zákazníka` : '', 'mint')}
    </div>
    <div class="kk-two">
      <section class="card"><div class="card-head"><h2>Cesta zákazníka</h2></div>${funnel(F)}</section>
      <section class="card"><div class="card-head"><h2>Den po dni</h2>${seg('kk-metric', f.metric, METRICS)}</div>${trend(daily, f.metric)}</section>
    </div>
    <div class="kk-two">
      <section class="card"><div class="card-head"><h2>Styly</h2>${seg('kk-styles', f.styles, [['score', 'Hodnocení'], ['popular', 'Nejoblíbenější'], ['convert', 'Konverze'], ['revenue', 'Tržby']])}</div>${styles(a.styles || [], f.styles)}</section>
      <section class="card"><div class="card-head"><h2>Kolik pokusů, tolik kupců</h2></div>${attempts(a.attempts || [])}
        <p class="muted small kk-note">Podíl lidí, kteří koupili, podle počtu portrétů, které si nechali nakreslit.</p></section>
    </div>
    <div class="kk-two kk-two-even">
      <section class="card"><div class="card-head"><h2>Velikosti</h2></div>${sizes.length ? sizes.map(s => `<div class="kk-row"><span>${esc(String(s.size).replace('x', '×'))}${NB}cm</span><b>${num(s.items)}${NB}ks</b><span class="muted small kk-sub">${kc(s.revenue || 0)}</span></div>`).join('') : '<p class="muted">Zatím bez dat.</p>'}
        ${cartSizes.length ? `<h3 class="kk-h3">V košících teď</h3><div class="chips">${cartSizes.map(s => `<span class="chip">${esc(s.size || '?')} · ${num(s.items)}</span>`).join('')}</div>` : ''}</section>
      <section class="card"><div class="card-head"><h2>Kdy se děje kouzlo</h2>${seg('kk-hours', f.hours, [['generated', 'Portréty'], ['orders', 'Objednávky']])}</div>${hours(f.hours === 'orders' ? a.order_hours || [] : a.heatmap || [])}
        <p class="muted small kk-note">${f.hours === 'orders' ? (bestOrd ? `Nejvíc se kupuje v <b>${DOW[bestOrd.dow - 1]} kolem ${bestOrd.hour}:00</b>.` : '') : (best ? `Nejživěji je v <b>${DOW[best.dow - 1]} kolem ${best.hour}:00</b>. Tehdy točit a postovat.` : '')}${a.latency?.p50 ? ` Portrét trvá mediánově <b>${Math.round(a.latency.p50)}${NB}s</b>.` : ''}</p></section>
    </div>
    <section class="card kk-segs"><div class="card-head"><h2>Kdo nakupuje</h2><span class="muted small">Klikni na řádek a stránka se přefiltruje. Číslo vpravo = podíl návštěv, které zaplatily.</span></div>
      <div class="kk-segcols">${segTable('Zdroj', seg_.channel || [], k => CH[k] || (k === '?' ? 'Neznámý' : k), 'kk-channel', f.channel)}${segTable('Zařízení', seg_.device || [], k => DEV[k] || k, 'kk-device', f.device)}${segTable('Zákazník', seg_.visitor || [], k => (k === 'new' ? 'Nový' : 'Vracející se'), 'kk-visitor', f.visitor)}</div></section>
    <div class="kk-two">
      <section class="card"><div class="card-head"><h2>Poslední zaplacené portréty</h2></div>${portraits()}</section>
      <section class="card kk-fun"><div class="card-head"><h2>Do Clarity</h2></div>
        <p class="muted">Nahrávky a heatmapy z Clarity nejdou vložit sem, otevřou se vedle.</p>
        <div class="kk-actions"><a class="btn btn-sm btn-soft" href="${CLARITY}impressions" target="_blank" rel="noopener noreferrer">${icon('play', 14)}Nahrávky</a>
          <a class="btn btn-sm btn-quiet" href="${CLARITY}heatmaps" target="_blank" rel="noopener noreferrer">Heatmapy ↗</a></div>
        <p class="muted small kk-note">Nejde to otevřít? <a href="https://clarity.microsoft.com/projects" target="_blank" rel="noopener noreferrer">Vyber projekt ručně ↗</a></p></section>
    </div></div>`;
}

const sel = (key, el) => { st()[key] = el.dataset.arg ?? el.value ?? ''; set({}); };
export default {
  title: () => 'Kukátko',
  render,
  act: {
    'kk-reload': () => { st().fresh++; reload('kukatko'); },
    'kk-range': el => sel('range', el), 'kk-device': el => { const s = st(); s.device = s.device === el.dataset.arg ? '' : el.dataset.arg; set({}); },
    'kk-visitor': el => { const s = st(); s.visitor = s.visitor === el.dataset.arg ? '' : el.dataset.arg; set({}); },
    'kk-channel': el => { const s = st(); s.channel = el.tagName === 'SELECT' ? el.value : (s.channel === el.dataset.arg ? '' : el.dataset.arg); set({}); },
    'kk-metric': el => sel('metric', el), 'kk-styles': el => sel('styles', el), 'kk-hours': el => sel('hours', el),
  },
};
