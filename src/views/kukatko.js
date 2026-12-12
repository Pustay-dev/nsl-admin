// Kukátko: the Clarity + behaviour page for Luky and Vojta (retargeting + organic content).
// Numbers come from the existing admin_cx_report (visitors who accepted analytics cookies, so rates not volumes).
// Pictures come from admin_wall (finished portraits of paid orders). Clarity itself opens in a new tab: it cannot be embedded.
import { html, useState, useEffect, Kpi, Skel, Empty, HBar, Seg, Icon, useLoad, copy, usePeriod } from '../ui.js';
import { rpc, signed, fmt } from '../api.js';
import { CLARITY_ID, FUNNEL_SINCE } from '../config.js';

const CL = 'https://clarity.microsoft.com/projects/view/' + CLARITY_ID + '/';
const DOORS = [
  ['Nahrávky', 'Kukni lidem přes rameno: jak nahrávají foto, čekají na portrét, váhají u košíku.', 'impressions', 'play'],
  ['Heatmapy', 'Kam klikají a kam doscrollují. Ukáže mrtvá místa v landing page.', 'heatmaps', 'full'],
  ['Přehled', 'Rage kliky, mrtvé kliky, rychlé návraty. Za týden uvidíš trend.', 'dashboard', 'chart'],
  ['Copilot', 'Zeptej se česky/anglicky: „proč lidé odcházejí z košíku?“ a dostaneš shrnutí nahrávek.', 'copilot', 'flask'],
  ['Nastavení', 'Kód, maskování, sdílení projektu s Lukym a Vojtou.', 'settings', 'cog'],
];

// One card per "warm" group. n = people who got that far and stopped (approx.; consented visitors only).
const GROUPS = [
  { id: 'portrait', icon: 'users', title: 'Měli portrét, nic víc', from: 'portrait', to: 'cart', tone: 'blue',
    story: 'Viděli svůj portrét a odešli. Nejlevnější lidé na dohnání: ukaž jim jejich výsledek znovu.',
    meta: 'Návštěvníci /creator za posledních 7 dní, kteří nepřidali do košíku. Vylouč zákazníky (nákup 30 dní).',
    clarity: 'Filtr: Smart event „portrait_ready“ ANO a „cart_add“ NE. Koukni na nahrávky: kde zaváhali u velikostí?',
    ad: 'Tvůj portrét už čeká. Dárek, který nikdo jiný nemá. Objednej do 17. 12. a stihneš Vánoce.' },
  { id: 'cart', icon: 'orders', title: 'V košíku, bez platby', from: 'cart', to: 'checkout', tone: 'amber',
    story: 'Nejžhavější skupina. Cena, doprava nebo termín? Nahrávky ti řeknou, co je zarazilo.',
    meta: 'Návštěvníci /cart za 3 dny, bez nákupu. Dynamická reklama s jejich portrétem nejde (soukromí), použij styl + termín doručení.',
    clarity: 'Filtr: stránka /cart ANO, Smart event „checkout_click“ NE. Řaď podle délky nahrávky.',
    ad: 'Zapomněli jste portrét v košíku. Doručíme před Vánoci, stačí dokončit objednávku.' },
  { id: 'checkout', icon: 'lock', title: 'U pokladny, nezaplatili', from: 'checkout', to: 'paid', tone: 'red',
    story: 'Došli až k platbě. Většinou to není cena, ale platba nebo doprava. Zkontroluj nahrávky těchto lidí první.',
    meta: 'Návštěvníci checkoutu za 3 dny, bez nákupu. Krátké okno, vyšší frekvence.',
    clarity: 'Filtr: Smart event „checkout_click“ ANO a nákup NE. Hledej rage kliky a návraty zpět.',
    ad: 'Jste kousek od cíle. Potřebujete pomoct s objednávkou? Napište nám, odpovídáme hned.' },
  { id: 'photo', icon: 'upload', title: 'Nahráli foto, netvořili', from: 'upload', to: 'generate', tone: 'violet',
    story: 'Zaujalo je to, ale nedůvěřovali tomu. Dobrá skupina pro ukázky „před a po“.',
    meta: 'Návštěvníci /creator za 7 dní bez portrétu. Kreativa: before/after.',
    clarity: 'Filtr: Smart event „upload_start“ ANO a „generate_click“ NE.',
    ad: 'Nahraj fotku a za pár vteřin uvidíš sám/sama. První pokusy zdarma.' },
];

const Tile = ({ it }) => {
  const path = it.thumb || it.preview;
  const [url, set] = useState(null);
  useEffect(() => { let on = true; signed(path).then(u => on && set(u)); return () => { on = false; }; }, [path]);
  return url ? html`<div class="kk-img"><img src=${url} alt="" loading="lazy" decoding="async"/></div>` : html`<div class="kk-img"><${Skel} hgt="160"/></div>`;
};

function Door({ d }) {
  return html`<a class="card kk-door" href=${CL + d[2]} target="_blank" rel="noopener noreferrer"><${Icon} n=${d[3]} s="22"/>
    <b>${d[0]}</b><span class="small muted">${d[1]}</span><span class="tiny dim">Otevřít v Clarity ↗</span></a>`;
}

function Audience({ g, F }) {
  const n = Math.max(0, (F[g.from] || 0) - (F[g.to] || 0));
  const text = [g.title, 'Meta: ' + g.meta, 'Clarity: ' + g.clarity, 'Text reklamy: ' + g.ad].join('\n');
  return html`<div class=${'card kk-aud kk-' + g.tone}><div class="row between"><h3><${Icon} n=${g.icon}/> ${g.title}</h3><b class="kk-n">≈ ${fmt.n(n)}</b></div>
    <p class="small muted">${g.story}</p>
    <div class="kk-recipe"><span class="tiny dim">META PUBLIKUM</span><div class="small">${g.meta}</div></div>
    <div class="kk-recipe"><span class="tiny dim">CLARITY</span><div class="small">${g.clarity}</div></div>
    <div class="kk-recipe"><span class="tiny dim">NÁPAD NA TEXT</span><div class="small">${g.ad}</div></div>
    <div class="row" style="margin-top:10px"><button class="btn sm" onClick=${() => copy(text)}>Zkopírovat zadání</button>
      <a class="btn sm ghost" href=${CL + 'impressions'} target="_blank" rel="noopener noreferrer">Nahrávky ↗</a></div></div>`;
}

const TASKS_KEY = 'nsl-kukatko-todo';
const TODO = [
  'Najdi v Clarity 3 nahrávky, kde je vidět „wow“ po zobrazení portrétu (reakce = nápad na reel)',
  'Vyber 5 hotových portrétů níže a ulož je do složky na příští týden',
  'Zkontroluj heatmapu /creator na telefonu: kde přestávají scrollovat?',
  'Pošli Jakubovi 1 věc, která v nahrávkách zlobí (rage klik, zamrzlé čekání)',
  'Nastav v Meta publikum „Měli portrét, nic víc“ a vylouč zákazníky',
];
const loadDone = () => { try { return JSON.parse(localStorage.getItem(TASKS_KEY) || '[]'); } catch { return []; } };

function Todo() {
  const [done, setDone] = useState(loadDone);
  const flip = i => { const nx = done.includes(i) ? done.filter(x => x !== i) : [...done, i]; setDone(nx); try { localStorage.setItem(TASKS_KEY, JSON.stringify(nx)); } catch { /* blocked */ } };
  return html`<div class="card"><h3>Tvůj týden v kukátku <span class="dim tiny">${done.length}/${TODO.length}</span></h3><div class="col">
    ${TODO.map((t, i) => html`<label class="row small" style="gap:10px;align-items:flex-start"><input type="checkbox" checked=${done.includes(i)} onChange=${() => flip(i)}/><span class=${done.includes(i) ? 'dim' : ''}>${t}</span></label>`)}</div></div>`;
}

function Portraits() {
  const { data, error } = useLoad(() => rpc('admin_wall', { p_source: 'paid', p_before_at: null, p_before_id: null, p_limit: 12 }), []);
  if (error) return html`<${Empty}>Fotky se nenačetly: ${error.message}</>`;
  if (!data) return html`<div class="kk-grid">${[1, 2, 3, 4].map(() => html`<${Skel} hgt="160"/>`)}</div>`;
  const items = (Array.isArray(data) ? data : data.items || data.rows || []).filter(x => x.thumb || x.preview);
  if (!items.length) return html`<${Empty}>Zatím žádné zaplacené portréty.</>`;
  return html`<div class="kk-grid">${items.map(it => html`<${Tile} it=${it}/>`)}</div>`;
}

export function Kukatko() {
  const { days: pDays } = usePeriod();
  const [since, setSince] = useState(true);
  const sinceDays = Math.max(1, Math.ceil((Date.now() - new Date(FUNNEL_SINCE).getTime()) / 864e5));
  const days = since ? sinceDays : pDays;
  const { data: d, error } = useLoad(() => rpc('admin_cx_report', { p_days: days, p_device: null }), [days]);
  const F = d?.funnel || {};
  const head = html`<div class="head"><div><h1>Kukátko</h1><div class="small muted">Kam se lidé dívají, kde váhají a koho dohnat. Jen data z nového funnelu.</div></div>
    <${Seg} value=${since ? 'new' : 'period'} onChange=${v => setSince(v === 'new')} options=${[{ v: 'new', l: 'Od nového funnelu (' + sinceDays + ' dní)' }, { v: 'period', l: 'Zvolené období' }]}/></div>`;
  return html`<div class="page kukatko">${head}
    ${error && html`<div class="card red">${error.message}</div>`}
    <div class="grid g4" style="margin:12px 0">
      ${!d ? [1, 2, 3, 4].map(() => html`<${Skel} hgt="96"/>`) : html`
      <${Kpi} label="Návštěvníci" v=${F.landed || 0} sub="přijali analytiku"/>
      <${Kpi} label="Dostali portrét" v=${F.portrait || 0} sub=${F.landed ? Math.round((F.portrait / F.landed) * 1000) / 10 + ' % návštěvníků' : ''}/>
      <${Kpi} label="V košíku" v=${F.cart || 0}/>
      <${Kpi} label="Zaplatili" v=${F.paid || 0} tone="acid"/>`}</div>

    <h2 class="kk-h">Teleport do Clarity</h2>
    <div class="grid g3 kk-doors">${DOORS.map(x => html`<${Door} d=${x}/>`)}</div>

    <h2 class="kk-h">Retargeting: koho dohnat</h2>
    <div class="small muted" style="margin-bottom:10px">Počty jsou odhad z lidí, kteří přijali analytické cookies. Pro velikost publika ber Meta a Shopify.</div>
    <div class="grid g2">${d ? GROUPS.map(g => html`<${Audience} g=${g} F=${F}/>`) : [1, 2].map(() => html`<${Skel} hgt="220"/>`)}</div>

    <h2 class="kk-h">Organic: co natočit</h2>
    <div class="grid g2">
      <div class="card"><h3>Hotové portréty z platných objednávek <span class="dim tiny">nápad na reel nebo story</span></h3><${Portraits}/>
        <div class="tiny dim" style="margin-top:8px">Před použitím na sítích zkontroluj souhlas zákazníka.</div></div>
      <div class="col">
        <div class="card"><h3>Odkud chodí lidé</h3>${d && d.channels && d.channels.length ? d.channels.slice(0, 6).map(c => html`<div class="row between small"><span>${c.k}</span><span><b>${fmt.n(c.visitors)}</b> <span class="dim tiny">${c.paid || 0} zaplatilo</span></span></div><${HBar} v=${c.visitors} max=${d.channels[0].visitors}/>`) : html`<${Empty}>Zatím bez dat.</>`}</div>
        <div class="card"><h3>Na co klikají</h3>${d && d.clicks && d.clicks.length ? d.clicks.slice(0, 6).map(c => html`<div class="row between small"><span class="trunc">${c.name}</span><b>${c.clicks}</b></div>`) : html`<${Empty}>Zatím bez dat.</>`}</div>
        <${Todo}/></div></div>

    <h2 class="kk-h">Stav napojení</h2>
    <div class="card small col"><div>Poslední událost z webu: <b>${d?.quality?.last_event ? fmt.ago(d.quality.last_event) + ' zpět' : 'zatím žádná'}</b></div>
      <div>Clarity projekt: <code>${CLARITY_ID}</code> · Clarity se načítá až po souhlasu s analytikou a jen na hlavní, creator, produkt a košík.</div>
      <div class="dim">Sdílení projektu s Lukym a Vojtou: Clarity → Nastavení → Team → Invite.</div></div>
  </div>`;
}
