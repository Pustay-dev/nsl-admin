import { html, Icon, useLoad, usePoll, useState } from '../ui.js';
import { fmt, rpc } from '../api.js';
import { FUNCTIONS, SHOP_URL } from '../config.js';
import { toast } from '../store.js';
import { financePeriod, formatMetaSpend, formatShopifyRevenue, metaCoverage, recentCompleteProfit, shopifyPaymentSync, upcomingPayouts } from './finance-model.js';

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

function Payout({ payouts }) {
  const next = upcomingPayouts(payouts);
  return html`<${Metric} label=${next.label || 'Výplata Shopify'} value=${next.value || '—'}
    detail=${next.day ? new Intl.DateTimeFormat('cs-CZ',{dateStyle:'medium',timeZone:'Europe/Prague'}).format(new Date(next.day)) + ' · termín u Shopify' : next.state === 'error' ? 'Shopify výplaty jsou nedostupné' : 'Čekám na termín výplaty'}
    href="#/analytics/finance"/>`;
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
  const finance = useLoad(() => rpc('admin_finance_summary_v2'));
  const payouts = useLoad(() => rpc('admin_finance_shopify_payouts'));
  const refresh = () => { health.reload(true); finance.reload(true); payouts.reload(true); };
  usePoll(() => health.reload(true), 30000);
  usePoll(() => finance.reload(true), 30000);
  usePoll(() => payouts.reload(true), 120000);

  const f = finance.data;
  const totals = financePeriod(f, range);
  const recent = recentCompleteProfit(f, totals);
  const revenue = totals?.salesRevenue;
  const paymentSync = shopifyPaymentSync(f);
  const profit = totals?.profit ?? recent?.profit;
  const state = health.data;
  const controls = [
    ['analytics/emailing', 'chart', 'E-mailing', 'Odeslané zprávy, čekání a chyby'],
    ['overview/napady', 'users', 'Týmová nástěnka', 'Poznámky, přiřazení a čerpání'],
    ['overview/sluzby', 'cog', 'Služby a náklady', 'Účty, výdaje a termín výplaty'],
  ];
  const showError = health.error || finance.error || payouts.error;
  return html`<div class="page flow-page" lang="cs">
    <header class="flow-hero">
      <div><div class="flow-wordmark">..flow</div><h1>Provozní přehled</h1></div>
      <button class="btn flow-refresh" type="button" onClick=${refresh}><${Icon} n="refresh" s="15"/>Obnovit data</button>
    </header>
    ${showError && html`<p class="flow-notice" role="status">${[
      health.error && 'Provozní stav', finance.error && 'Finance', payouts.error && 'Výplaty',
    ].filter(Boolean).join(', ')} · aktualizace se nepodařila. Pokud je poslední odečet dostupný, zůstává zobrazený.</p>`}
    <div class="flow-section-head flow-finance-head"><h2>Finance</h2><div class="flow-range" role="group" aria-label="Období financí">
      ${[[1, 'Dnes'], [7, '7 dní'], [30, '30 dní']].map(([n, text]) => html`<button type="button" aria-pressed=${range === n}
        onClick=${() => setRange(n)}>${text}</button>`)}</div></div>
    <div class="flow-metrics">
      <${Metric} label="Tržby po vratkách" value=${formatShopifyRevenue(revenue)}
        detail=${revenue == null ? 'Čekám na ověřené platby' : fmt.n(totals.salesOrders) + ' zaplacených objednávek'
          + (totals.provisionalPaidOrders ? ' · ' + fmt.n(totals.provisionalPaidOrders) + ' před ověřením' : '')}
        href="#/analytics/finance"/>
      <${Metric} label=${totals?.metaComplete ? 'Útrata za reklamu' : 'Načtená útrata Meta'} value=${formatMetaSpend(totals?.metaKnownSpend)}
        detail=${totals?.metaComplete && f?.meta_synced_at ? 'Poslední import reklam ' + time(f.meta_synced_at) : metaCoverage(totals)} href="#/analytics/meta"/>
      <${Metric} label=${recent?.profit != null ? `Zisk · ${recent.periodDays} dní` : 'Zisk'} value=${fmt.czk(profit)}
        detail=${recent?.profit != null ? recent.from + ' až ' + recent.to : profit == null ? 'Chybí finanční údaje'
          : totals.provisionalPaidOrders ? 'Z ověřených plateb' : 'Čistý zisk ' + fmt.czk(totals.cleanProfit)}
        warn=${profit < 0} href="#/analytics/finance"/>
      <${Payout} payouts=${payouts.data}/>
    </div>
    ${f && html`<p class=${'flow-source' + (paymentSync.delayed ? ' amber' : '')} role="status">${paymentSync.label}</p>`}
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
