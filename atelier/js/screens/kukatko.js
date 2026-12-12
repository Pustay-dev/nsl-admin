// Kukátko: Microsoft Clarity + chování na webu pro Lukyho a Vojtu (retargeting a organic obsah).
// Čísla: RPC admin_cx_report (návštěvníci, kteří přijali analytické cookies, takže jde o poměry, ne o objem).
// Obrázky: admin_wall (hotové portréty zaplacených objednávek). Clarity se otevírá v nové záložce, vložit ho nejde.
import { ui, set, toast, empty } from '../ui.js';
import { esc, num, ago, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const CLARITY_ID = 'zeieyznfek'; // projekt, který načítá živé téma (Nastavení motivu → Analytika CX)
const FUNNEL_SINCE = '2026-11-27'; // jednostránkový funnel od Black Friday: dřívější čísla patří starému toku
const CL = 'https://clarity.microsoft.com/projects/view/' + CLARITY_ID + '/';
const DOORS = [
  ['Nahrávky', 'Kukni lidem přes rameno: jak nahrávají foto, čekají na portrét, váhají u košíku.', 'impressions', 'play'],
  ['Heatmapy', 'Kam klikají a kam doscrollují. Ukáže mrtvá místa na webu.', 'heatmaps', 'grid'],
  ['Přehled', 'Rage kliky, mrtvé kliky, rychlé návraty. Za týden uvidíš trend.', 'dashboard', 'pulse'],
  ['Copilot', 'Zeptej se: „proč lidé odcházejí z košíku?“ a dostaneš shrnutí nahrávek.', 'copilot', 'spark'],
  ['Nastavení', 'Kód, maskování, pozvánky do týmu.', 'settings', 'menu'],
];
const GROUPS = [
  { id: 'portrait', ico: 'people', title: 'Měli portrét, nic víc', from: 'portrait', to: 'cart', tone: 'lilac',
    story: 'Viděli svůj portrét a odešli. Nejlevnější lidé na dohnání: ukaž jim výsledek znovu.',
    meta: 'Návštěvníci /creator za posledních 7 dní, kteří nepřidali do košíku. Vylouč zákazníky (nákup 30 dní).',
    clarity: 'Filtr: Smart event „portrait_ready“ ANO a „cart_add“ NE. Koukni, kde zaváhali u velikostí.',
    ad: 'Tvůj portrét už čeká. Dárek, který nikdo jiný nemá. Objednej včas a stihneš Vánoce.' },
  { id: 'cart', ico: 'bag', title: 'V košíku, bez platby', from: 'cart', to: 'checkout', tone: 'peach',
    story: 'Nejžhavější skupina. Cena, doprava nebo termín? Nahrávky ukážou, co je zarazilo.',
    meta: 'Návštěvníci /cart za 3 dny bez nákupu. Portrét v reklamě nejde (soukromí), použij styl a termín doručení.',
    clarity: 'Filtr: stránka /cart ANO, Smart event „buy_click“ NE. Řaď podle délky nahrávky.',
    ad: 'Portrét máte v košíku. Doručíme před Vánoci, stačí dokončit objednávku.' },
  { id: 'checkout', ico: 'alert', title: 'U pokladny, nezaplatili', from: 'checkout', to: 'paid', tone: 'bad',
    story: 'Došli až k platbě. Většinou nejde o cenu, ale o platbu nebo dopravu. Nahrávky těchto lidí projdi první.',
    meta: 'Návštěvníci checkoutu za 3 dny bez nákupu. Krátké okno, vyšší frekvence.',
    clarity: 'Filtr: Smart event „buy_click“ ANO a nákup NE. Hledej rage kliky a návraty zpět.',
    ad: 'Jste kousek od cíle. Potřebujete s objednávkou pomoct? Napište nám, odpovídáme hned.' },
  { id: 'photo', ico: 'download', title: 'Nahráli foto, netvořili', from: 'upload', to: 'generate', tone: 'mint',
    story: 'Zaujalo je to, ale nedůvěřovali tomu. Dobrá skupina pro ukázky „před a po“.',
    meta: 'Návštěvníci /creator za 7 dní bez portrétu. Kreativa: before/after.',
    clarity: 'Filtr: Smart event „upload_start“ ANO a „generate_click“ NE.',
    ad: 'Nahraj fotku a za pár vteřin uvidíš sám/sama. První pokusy zdarma.' },
];
const TODO = [
  'Najdi v Clarity 3 nahrávky s „wow“ po zobrazení portrétu (reakce = nápad na reel)',
  'Vyber 5 hotových portrétů níže a ulož je do složky na příští týden',
  'Zkontroluj heatmapu /creator na telefonu: kde přestávají scrollovat?',
  'Pošli Jakubovi 1 věc, která v nahrávkách zlobí (rage klik, zamrzlé čekání)',
  'Nastav v Meta publikum „Měli portrét, nic víc“ a vylouč zákazníky',
];
const KEY = 'atelier.kukatko.todo';
const done = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const sinceDays = () => Math.max(1, Math.ceil((Date.now() - new Date(FUNNEL_SINCE).getTime()) / 864e5));
const st = () => (ui.f.kk ||= { since: true, days: 7 });
const pc = (a, b) => (b ? (Math.round((a / b) * 1000) / 10).toLocaleString('cs-CZ') + NB + '%' : '–');

const door = d => `<a class="card kk-door" href="${CL + d[2]}" target="_blank" rel="noopener noreferrer" data-el="kukatko-dvere">
  <span class="kk-door-ico">${icon(d[3], 22)}</span><b>${d[0]}</b><span class="muted small">${d[1]}</span><span class="small kk-out">Otevřít v Clarity ↗</span></a>`;

const aud = (g, F) => {
  const n = Math.max(0, (F[g.from] || 0) - (F[g.to] || 0));
  return `<article class="card kk-aud kk-${g.tone}" data-el="kukatko-publikum">
    <div class="kk-aud-head"><span class="kk-aud-ico">${icon(g.ico, 18)}</span><h3 class="grow">${esc(g.title)}</h3><b class="kk-n">≈${NB}${num(n)}</b></div>
    <p class="muted">${esc(g.story)}</p>
    <div class="kk-recipe"><span class="kk-tag">Meta publikum</span>${esc(g.meta)}</div>
    <div class="kk-recipe"><span class="kk-tag">Clarity</span>${esc(g.clarity)}</div>
    <div class="kk-recipe"><span class="kk-tag">Nápad na text</span>${esc(g.ad)}</div>
    <div class="kk-actions"><button type="button" class="btn btn-sm btn-soft" data-act="kk-copy" data-arg="${g.id}">${icon('link', 14)}Zkopírovat zadání</button>
      <a class="btn btn-sm btn-quiet" href="${CL}impressions" target="_blank" rel="noopener noreferrer">Nahrávky ↗</a></div></article>`;
};

function portraits() {
  const r = use('kukatko:wall', async () => {
    const rows = ((await data.wall('paid', null, 12)) || []).filter(x => x.thumb || x.preview);
    return Promise.all(rows.map(async x => { const p = x.thumb || x.preview; return { url: await data.signed(p).catch(() => null) }; }));
  });
  if (!r.data) return `<p class="muted">${r.status === 'error' ? 'Fotky se nenačetly.' : 'Načítám portréty…'}</p>`;
  const ok = r.data.filter(x => x.url);
  return ok.length ? `<div class="kk-grid">${ok.map(x => `<div class="kk-img"><img src="${esc(x.url)}" alt="" loading="lazy" decoding="async"></div>`).join('')}</div>`
    : '<p class="muted">Zatím žádné zaplacené portréty.</p>';
}

function render() {
  const f = st(), days = f.since ? sinceDays() : f.days;
  const head = lede => `<header class="page-head"><div class="titles"><h1>Kukátko</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Období">
      <button type="button" class="${f.since ? 'on' : ''}" aria-pressed="${f.since}" data-act="kk-since" data-arg="1">Od nového funnelu${NB}(${sinceDays()}${NB}dní)</button>
      <button type="button" class="${f.since ? '' : 'on'}" aria-pressed="${!f.since}" data-act="kk-since" data-arg="0">Posledních 7${NB}dní</button></div>
      <button type="button" class="btn" data-act="kk-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  if (!data.cx) return `<div class="page kukatko">${head('Kam se lidé dívají a koho dohnat.')}${empty({ title: 'Kukátko ukazuje jen živá data', text: 'Otevři Ateliér na admin.pustay.cz/atelier/ a přihlas se.' })}</div>`;
  const r = use('kukatko:cx:' + days, () => data.cx(days));
  const F = r.data?.funnel || {}, q = r.data?.quality || {};
  const lede = r.data ? `Kam se lidé dívají, kde váhají a koho dohnat. Jen návštěvníci, kteří přijali analytiku${q.last_event ? ' · poslední událost ' + esc(ago(Date.parse(q.last_event))) : ''}.`
    : r.status === 'error' ? 'Čísla se nepodařilo načíst, odkazy do Clarity fungují.' : 'Načítám čísla…';
  const kpi = (label, v, sub, ico) => `<div class="card kpi" data-el="kukatko-cislo"><span class="kpi-top"><span class="kpi-ico">${icon(ico)}</span><span class="kpi-label">${label}</span></span><span class="kpi-value">${r.data ? num(v || 0) : '–'}</span><span class="kpi-sub">${sub}</span></div>`;
  const ch = (r.data?.channels || []).slice(0, 6), mx = Math.max(1, ...ch.map(c => c.visitors));
  const clicks = (r.data?.clicks || []).slice(0, 6);
  const dn = done();
  return `<div class="page kukatko">${head(lede)}
    <div class="kk-kpis">${kpi('Návštěvníci', F.landed, 'přijali analytiku', 'people')}${kpi('Dostali portrét', F.portrait, F.landed ? pc(F.portrait, F.landed) + ' návštěvníků' : '', 'spark')}${kpi('V košíku', F.cart, '', 'bag')}${kpi('Zaplatili', F.paid, '', 'coins')}</div>
    <h2 class="kk-h">Teleport do Clarity</h2><div class="kk-doors">${DOORS.map(door).join('')}</div>
    <h2 class="kk-h">Retargeting: koho dohnat</h2>
    <p class="muted kk-note">Počty jsou odhad z lidí, kteří přijali analytické cookies. Pro velikost publika ber Meta a Shopify.</p>
    <div class="kk-auds">${r.data ? GROUPS.map(g => aud(g, F)).join('') : '<p class="muted">Načítám…</p>'}</div>
    <h2 class="kk-h">Organic: co natočit</h2>
    <div class="kk-org"><section class="card"><div class="card-head"><h2>Hotové portréty zaplacených objednávek</h2></div>${portraits()}
        <p class="muted small kk-note">Před použitím na sítích zkontroluj souhlas zákazníka.</p></section>
      <div class="kk-col">
        <section class="card"><div class="card-head"><h2>Odkud chodí lidé</h2></div>${ch.length ? ch.map(c => `<div class="kk-row"><span class="trunc">${esc(c.k)}</span><b>${num(c.visitors)}</b><span class="kk-bar"><i data-css="width:${Math.max(3, (c.visitors / mx) * 100)}%"></i></span></div>`).join('') : '<p class="muted">Zatím bez dat.</p>'}</section>
        <section class="card"><div class="card-head"><h2>Na co klikají</h2></div>${clicks.length ? clicks.map(c => `<div class="kk-row"><span class="trunc">${esc(c.name)}</span><b>${num(c.clicks)}</b></div>`).join('') : '<p class="muted">Zatím bez dat.</p>'}</section>
        <section class="card"><div class="card-head"><h2>Tvůj týden v kukátku</h2><span class="muted small">${dn.length}/${TODO.length}</span></div>
          ${TODO.map((t, i) => `<label class="kk-todo"><input type="checkbox" data-act="kk-todo" data-arg="${i}" ${dn.includes(i) ? 'checked' : ''}><span class="${dn.includes(i) ? 'muted' : ''}">${esc(t)}</span></label>`).join('')}</section></div></div>
    <p class="muted small kk-note">Clarity projekt <code>${CLARITY_ID}</code> · načítá se po souhlasu s analytikou na hlavní stránce, v tvůrci, u produktu a v košíku.</p></div>`;
}

export default {
  title: () => 'Kukátko',
  render,
  act: {
    'kk-reload': () => reload('kukatko'),
    'kk-since': el => { st().since = el.dataset.arg === '1'; set({}); },
    'kk-todo': el => { const i = Number(el.dataset.arg), d = done(), nx = d.includes(i) ? d.filter(x => x !== i) : [...d, i]; try { localStorage.setItem(KEY, JSON.stringify(nx)); } catch { /* private mode */ } set({}); },
    'kk-copy': async el => {
      const g = GROUPS.find(x => x.id === el.dataset.arg); if (!g) return;
      try { await navigator.clipboard.writeText([g.title, 'Meta: ' + g.meta, 'Clarity: ' + g.clarity, 'Text reklamy: ' + g.ad].join('\n')); toast('Zadání zkopírováno'); }
      catch { toast('Schránka je zablokovaná', { tone: 'warn', ico: 'alert' }); }
    },
  },
};
