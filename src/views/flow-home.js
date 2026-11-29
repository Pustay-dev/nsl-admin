import { html, Icon, useLoad, usePoll, useState } from '../ui.js';
import { fmt, rpc } from '../api.js';
import { FUNCTIONS, SHOP_URL } from '../config.js';
import { toast } from '../store.js';

const shopAdmin = 'https://admin.shopify.com/store/e1b5tx-eu';
const dbAdmin = 'https://supabase.com/dashboard/project/' + new URL(FUNCTIONS).hostname.split('.')[0];
const generator = 'https://n8n.pustay.cz/workflow/mHlYfpnOJ99MP2iD/executions';
const payments = shopAdmin + '/settings/payments';
const time = ms => new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague', dateStyle: 'short', timeStyle: 'short',
}).format(new Date(ms));

export function FlowLink({ href, children, className = 'flow-link' }) {
  return html`<a class=${className} href=${href} target=${href.startsWith('https://') ? '_blank' : undefined}
    rel=${href.startsWith('https://') ? 'noopener noreferrer' : undefined}>${children}</a>`;
}

function Metric({ label, value, detail, href, warn }) {
  return html`<${FlowLink} href=${href} className=${'flow-metric' + (warn ? ' flow-negative' : '')}>
    <span>${label}</span><strong>${value}</strong><small>${detail}</small>
  </${FlowLink}>`;
}

function Payout({ payout, ready }) {
  const [now, setNow] = useState(Date.now);
  usePoll(() => setNow(Date.now()), 30000);
  const ms = payout?.at ? Date.parse(payout.at) - now : null;
  const minutes = Math.ceil((ms || 0) / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remaining = days > 0 ? days + ' d ' + hours + ' h' : hours > 0 ? hours + ' h ' + minutes % 60 + ' min' : minutes + ' min';
  return html`<${Metric} label="Další výplata" value=${ms > 0 ? remaining : ms !== null ? 'Termín uplynul' : '—'}
    detail=${payout?.at ? time(payout.at) + ' · ručně zapsáno' : ready ? 'Termín zatím chybí' : 'Čekám na údaje'}
    href="#/overview/sluzby"/>`;
}

function FlowMap({ data, stale }) {
  const g = data?.portraits, p = data?.payments, t = data?.print;
  const nodes = [
    { icon: 'ext', title: 'Landing page', href: SHOP_URL, main: 'Fotka → styl', sub: 'Otevřít obchod' },
    { icon: 'cog', title: 'Databáze', href: dbAdmin + '/logs/edge-logs', main: data ? 'Odpovídá' : '—',
      sub: data ? 'Poslední úspěšné čtení' : 'Čekám na stav' },
    { icon: 'bolt', title: 'Generátor', href: generator, main: g ? fmt.n(g.queued + g.running) + ' ve frontě a běhu' : '—',
      sub: g ? fmt.n(g.completed) + ' hotovo za 1 h' : 'Otevřít běhy', warn: g?.disabled || g?.delayed > 0 },
    { icon: 'orders', title: 'Pokladna', href: '#/orders', main: p ? fmt.n(p.waiting) + ' čeká na zpracování' : '—',
      sub: p?.last_paid ? 'Poslední platba ' + time(p.last_paid) : 'Přijaté platby', warn: p?.problems > 0 },
    { icon: 'check', title: 'Tisk', href: '#/orders', main: t ? fmt.n(t.ready) + ' připraveno k tisku' : '—',
      sub: t ? fmt.n(t.blocked) + ' k prověření' : 'Předání do výroby', warn: t?.blocked > 0 },
  ];
  return html`<section class="flow-panel" aria-labelledby="flow-map-title">
    <div class="flow-section-head"><h2 id="flow-map-title">Mapa provozu</h2><span>${data
      ? (stale ? 'Starší data · ' : 'Odečteno ') + time(data.checked_at)
      : 'Čekám na měření'}</span></div>
    <ol class="flow-nodes">${nodes.map(node => html`<li key=${node.title} class=${node.warn ? 'flow-node-warn' : ''}>
      <${FlowLink} href=${node.href} className="flow-node"><span class="flow-node-icon"><${Icon} n=${node.icon}/></span>
        <span><u>${node.title}</u><strong>${node.main}</strong><small>${node.sub}</small></span></${FlowLink}>
    </li>`)}</ol>
  </section>`;
}

function Incidents({ data }) {
  const g = data?.portraits, p = data?.payments, t = data?.print, m = data?.mail;
  const issues = [
    g?.disabled && ['Generátor je vypnutý', 'Nové portréty se nezařadí.', '#/system'],
    g?.delayed > 0 && ['Portréty čekají déle než 2 minuty', fmt.n(g.delayed) + ' čekajících úloh', generator],
    g?.problems > 0 && ['Technické chyby generátoru', fmt.n(g.problems) + ' za poslední hodinu', generator],
    p?.problems > 0 && ['Platby k prověření', fmt.n(p.problems) + ' za posledních 24 hodin', '#/orders'],
    t?.blocked > 0 && ['Položky pozastavené před tiskem', fmt.n(t.blocked) + ' ve výrobě', '#/orders'],
    m?.problems > 0 && ['E-maily k prověření', fmt.n(m.problems) + ' za posledních 24 hodin', '#/analytics/emailing'],
  ].filter(Boolean);
  const copy = async () => {
    const details = issues.map(([title, text, href]) => title + ' · ' + text + ' · ' + new URL(href, location.href).href);
    try {
      await navigator.clipboard.writeText(['..flow · ' + time(data.checked_at), ...details,
        'Prověř příčinu v dostupných záznamech. Navrhni ověření, vratný postup a konkrétní změnu ke schválení.'].join('\n'));
      toast('Podklady zkopírovány.');
    } catch { toast('Prohlížeč nepovolil kopírování.', 'warn'); }
  };
  return html`<section class="flow-panel" aria-labelledby="flow-incidents">
    <div class="flow-section-head"><h2 id="flow-incidents">K prověření</h2>
      ${issues.length > 0 && html`<button type="button" class="btn sm" onClick=${copy}>Kopírovat pro asistenta</button>`}</div>
    ${issues.length ? html`<ul class="flow-issues">${issues.map(([title, detail, href]) =>
      html`<li key=${title}><${FlowLink} href=${href}><span><b>${title}</b><small>${detail}</small></span><${Icon} n="chevr" s="16"/></${FlowLink}></li>`)}</ul>`
      : html`<p class="flow-muted">${data ? 'Sledované fronty nehlásí položky k prověření.' : 'Čekám na stav front.'}</p>`}
  </section>`;
}

export function FlowHome() {
  const [range, setRange] = useState(7);
  const health = useLoad(() => rpc('admin_flow_health'));
  const finance = useLoad(async () => ({ ...await rpc('admin_finance_summary'), checked: Date.now() }));
  const workspace = useLoad(() => rpc('admin_flow_workspace'));
  const refresh = () => { health.reload(true); finance.reload(true); workspace.reload(true); };
  usePoll(() => health.reload(true), 30000);
  usePoll(() => finance.reload(true), 120000);
  usePoll(() => workspace.reload(true), 120000);

  const today = finance.data?.today, f = finance.data;
  const firstDay = today && new Date(Date.parse(today) - (range - 1) * 86400000).toISOString().slice(0, 10);
  const rows = (f?.days || []).filter(row => row.day >= firstDay && row.day <= today).sort((a, b) => a.day.localeCompare(b.day));
  const total = key => rows.length ? rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0) : null;
  const spend = total('ads'), revenue = total('revenue'), profit = total('profit');
  const state = health.data;
  const controls = [
    ['analytics/emailing', 'chart', 'E-mailing', 'Odeslané zprávy, čekání a chyby'],
    ['overview/napady', 'users', 'Týmová nástěnka', 'Poznámky, přiřazení a čerpání'],
    ['overview/sluzby', 'cog', 'Služby a náklady', 'Účty, výdaje a termín výplaty'],
  ];
  const showError = health.error || finance.error || workspace.error;
  return html`<div class="page flow-page" lang="cs">
    <header class="flow-hero">
      <div><div class="flow-wordmark">..flow</div><h1>Provozní přehled</h1></div>
      <button class="btn flow-refresh" type="button" onClick=${refresh}><${Icon} n="refresh" s="15"/>Obnovit data</button>
    </header>
    ${showError && html`<p class="flow-notice" role="status">${[
      health.error && 'Provozní stav', finance.error && 'Finance', workspace.error && 'Služby',
    ].filter(Boolean).join(', ')} · aktualizace se nepodařila. Pokud je poslední odečet dostupný, zůstává zobrazený.</p>`}
    <div class="flow-section-head flow-finance-head"><h2>Finance</h2><div class="flow-range" role="group" aria-label="Období financí">
      ${[[1, 'Dnes'], [7, '7 dní'], [30, '30 dní']].map(([n, text]) => html`<button type="button" aria-pressed=${range === n}
        onClick=${() => setRange(n)}>${text}</button>`)}</div></div>
    <div class="flow-metrics">
      <${Metric} label="Tržby" value=${fmt.czk(revenue)} detail=${total('orders') == null ? 'Čekám na údaje' : fmt.n(total('orders')) + ' zaplacených objednávek'} href="#/system"/>
      <${Metric} label="Útrata za reklamu" value=${fmt.czk(spend)}
        detail=${state?.ads_synced_at ? 'Poslední import reklam ' + time(state.ads_synced_at) : 'Dle finanční evidence'} href="#/system"/>
      <${Metric} label="Odhad příspěvku na zisk" value=${fmt.czk(profit)} detail="Dle evidovaných tržeb a nákladů" warn=${profit < 0} href="#/system"/>
      <${Payout} payout=${workspace.data?.payout} ready=${!!workspace.data}/>
    </div>
    ${f && html`<p class="flow-source">Finanční přehled ${finance.error ? 'naposledy ' : 'načten '} ${time(f.checked)}.</p>`}
    <${FlowMap} data=${state} stale=${!!health.error}/>
    <div class="flow-bottom"><${Incidents} data=${state}/>
      <section class="flow-panel" aria-labelledby="flow-tools-title"><div class="flow-section-head"><h2 id="flow-tools-title">Pracovní prostor</h2></div>
        <ul class="flow-tools">${controls.map(([href, icon, title, detail]) => html`<li key=${href}>
          <a href=${'#/' + href}><span class="flow-node-icon"><${Icon} n=${icon}/></span><span><b>${title}</b><small>${detail}</small></span><${Icon} n="chevr" s="16"/></a>
        </li>`)}</ul>
      </section>
    </div>
    <a class="flow-link flow-widgets" href="#/overview/widgety">Otevřít původní přehled <span aria-hidden="true">↗</span></a>
  </div>`;
}

export const serviceCatalog = [
  { id: 'shop', label: 'Obchod a pokladna', vendor: 'Shopify', href: shopAdmin },
  { id: 'db', label: 'Databáze a soubory', vendor: 'Supabase', href: dbAdmin },
  { id: 'server', label: 'Server', vendor: 'Provoz serveru' },
  { id: 'worker', label: 'Generátor a automatizace', vendor: 'n8n', href: generator },
  { id: 'model', label: 'Model pro portréty', vendor: 'OpenAI', href: 'https://platform.openai.com/usage' },
  { id: 'ads', label: 'Reklama', vendor: 'Meta', href: 'https://adsmanager.facebook.com/' },
  { id: 'mail', label: 'E-mailing', vendor: 'Fronta zpráv', href: '#/orders' },
  { id: 'print', label: 'Tisk a expedice', vendor: 'KvikTisk', href: '#/orders' },
  { id: 'other', label: 'Další výdaje', vendor: 'Ruční evidence' },
];
export const payoutSettingsUrl = payments;
