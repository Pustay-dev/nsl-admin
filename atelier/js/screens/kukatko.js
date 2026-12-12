// Kukátko: hravý přehled "jak nám jde web" pro Lukyho a Vojtu. Pár velkých čísel, trend po dnech, nejhezčí portréty.
// Čísla: RPC admin_kukatko (skutečné relace, portréty a objednávky z databáze, bez cookies; migrace 20261212030000). Od 27. 11. = jednostránkový funnel.
// Obrázky: admin_wall (hotové portréty zaplacených objednávek). Clarity se otevírá v nové záložce.
import { ui, set, empty } from '../ui.js';
import { esc, num, pct, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const CLARITY = 'https://clarity.microsoft.com/projects/view/zeieyznfek/';
const FUNNEL_SINCE = '2026-11-27';
const DOW = ['pondělí', 'úterý', 'středu', 'čtvrtek', 'pátek', 'sobotu', 'neděli'];
const sinceDays = () => Math.max(1, Math.ceil((Date.now() - new Date(FUNNEL_SINCE).getTime()) / 864e5));
const st = () => (ui.f.kk ||= { since: true });
const dm = d => { const x = new Date(d); return x.getDate() + '.' + NB + (x.getMonth() + 1) + '.'; };

const big = (el, ico, label, value, sub, tone = '') => `<div class="kk-big ${tone}" data-el="${el}"><span class="kk-big-ico">${icon(ico, 22)}</span>
  <span class="kk-big-n">${value}</span><span class="kk-big-l">${label}</span><span class="kk-big-s">${sub}</span></div>`;

function trend(daily) {
  const mx = Math.max(1, ...daily.map(d => d.generated));
  const step = Math.ceil(daily.length / 8);
  return `<div class="kk-chart" role="img" aria-label="Portréty a objednávky po dnech">${daily.map((d, i) => `<div class="kk-col-bar" title="${esc(dm(d.day))}: ${d.generated} portrétů, ${d.orders} objednávek">
      ${d.orders ? `<span class="kk-ord">${d.orders}</span>` : '<span class="kk-ord"></span>'}
      <span class="kk-stick"><i data-css="height:${Math.max(2, (d.generated / mx) * 100)}%"></i></span>
      <span class="kk-day">${i % step === 0 ? esc(dm(d.day)) : ''}</span></div>`).join('')}</div>
    <p class="muted small kk-legend"><span class="kk-dot"></span> portréty za den · číslo nad sloupcem = objednané portréty</p>`;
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
  const f = st(), days = f.since ? sinceDays() : 7;
  const head = lede => `<header class="page-head"><div class="titles"><h1>Kukátko</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Období">
      <button type="button" aria-pressed="${f.since}" data-act="kk-since" data-arg="1">Od 27.${NB}11.</button>
      <button type="button" aria-pressed="${!f.since}" data-act="kk-since" data-arg="0">7${NB}dní</button></div>
      <button type="button" class="btn" data-act="kk-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  if (!data.analytics) return `<div class="page kukatko">${head('Jak nám jde web.')}${empty({ title: 'Kukátko ukazuje jen živá data', text: 'Otevři Ateliér na admin.pustay.cz/atelier/ a přihlas se.' })}</div>`;
  const r = use('kukatko:an:' + days, () => data.analytics(days));
  if (!r.data) return `<div class="page kukatko">${head(r.status === 'error' ? (/PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code) ? 'Čeká na zapnutí v databázi.' : 'Čísla se nepodařilo načíst.') : 'Načítám…')}${r.status === 'error' ? `<section class="card"><p class="muted">${esc(r.error?.message || 'Chyba')}</p></section>` : ''}</div>`;
  const a = r.data, F = a.funnel || {}, daily = a.daily || [];
  const gen = daily.reduce((s, d) => s + d.generated, 0), ord = daily.reduce((s, d) => s + d.orders, 0);
  const per100 = F.sessions ? Math.round(((F.paid || 0) / F.sessions) * 1000) / 10 : 0;
  const best = (a.heatmap || []).reduce((m, x) => (x.n > (m?.n || 0) ? x : m), null);
  const styles = (a.styles || []).slice(0, 6), smx = Math.max(1, ...styles.map(s => s.generated));
  const lede = f.since ? 'Od spuštění jednostránkového funnelu, 27. 11. Žádné cookies, jen skutečné relace a objednávky.' : 'Posledních 7 dní.';
  return `<div class="page kukatko">${head(lede)}
    <div class="kk-bigs">
      ${big('kukatko-navstevy', 'eye', 'návštěv', num(F.sessions || 0), 'lidí, co otevřeli generátor')}
      ${big('kukatko-portrety', 'spark', 'portrétů', num(gen), F.generated ? `${num(F.generated)}${NB}lidí si nechalo nakreslit` : '', 'lilac')}
      ${big('kukatko-kosik', 'bag', 'v košíku', num(F.carted || 0), F.sessions ? pct(((F.carted || 0) / F.sessions) * 100) + ' návštěv' : '', 'peach')}
      ${big('kukatko-objednavky', 'coins', 'objednaných portrétů', num(ord), `zaplatilo ${num(F.paid || 0)}${NB}lidí · ${String(per100).replace('.', ',')}${NB}% návštěv`, 'mint')}
    </div>
    <div class="kk-two">
      <section class="card"><div class="card-head"><h2>Den po dni</h2></div>${trend(daily)}</section>
      <section class="card kk-fun"><div class="card-head"><h2>Zajímavosti</h2></div>
        <p>${best ? `Nejživěji je v <b>${DOW[best.dow - 1]} kolem ${best.hour}:00</b>. Tehdy točit a postovat.` : 'Zatím málo dat na nejlepší čas.'}</p>
        <p>${F.multi ? `<b>${num(F.multi)}</b> lidí zkusilo víc než jeden portrét.` : ''}</p>
        <p>${a.latency?.p50 ? `Portrét trvá mediánově <b>${Math.round(a.latency.p50)}${NB}s</b>.` : ''}</p>
        <div class="kk-actions"><a class="btn btn-sm btn-soft" href="${CLARITY}impressions" target="_blank" rel="noopener noreferrer">${icon('play', 14)}Nahrávky z Clarity</a>
          <a class="btn btn-sm btn-quiet" href="${CLARITY}heatmaps" target="_blank" rel="noopener noreferrer">Heatmapy ↗</a></div>
        <p class="muted small kk-note">Nejde to otevřít? <a href="https://clarity.microsoft.com/projects" target="_blank" rel="noopener noreferrer">Otevři Clarity a vyber projekt ručně ↗</a></p></section>
    </div>
    <div class="kk-two">
      <section class="card"><div class="card-head"><h2>Poslední zaplacené portréty</h2></div>${portraits()}</section>
      <section class="card"><div class="card-head"><h2>Nejoblíbenější styly</h2></div>${styles.length ? styles.map(s => `<div class="kk-row"><span class="trunc">${esc(s.name)}</span><b>${num(s.generated)}</b><span class="kk-bar"><i data-css="width:${Math.max(3, (s.generated / smx) * 100)}%"></i></span></div>`).join('') : '<p class="muted">Zatím bez dat.</p>'}</section>
    </div></div>`;
}

export default {
  title: () => 'Kukátko',
  render,
  act: {
    'kk-reload': () => reload('kukatko'),
    'kk-since': el => { st().since = el.dataset.arg === '1'; set({}); },
  },
};
