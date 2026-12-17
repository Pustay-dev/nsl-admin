// GLS (Jakub 15. 12.): stav každé objednávky předané KvikTisku podle GLS čísla. Zdroj = RPC admin_gls_board:
// naše data (předáno, GLS číslo z mailů KvikTisku) + stav zásilky, který Shopify sám stahuje od GLS
// (Edge gls-status-sync á 10 min přes n8n). Nic se neodhaduje: když Shopify od GLS nic nemá, píšeme to tak.
import { ui, set, empty } from '../ui.js';
import { esc, num, dateShort, ago, count, daysAgo, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const MOVING = new Set(['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'PICKED_UP', 'READY_FOR_PICKUP']);
const TROUBLE = new Set(['ATTEMPTED_DELIVERY', 'DELAYED', 'FAILURE', 'NOT_DELIVERED', 'CANCELED', 'LABEL_VOIDED']);
const LABEL = {
  DELIVERED: 'Doručeno', IN_TRANSIT: 'Na cestě', OUT_FOR_DELIVERY: 'Kurýr veze', PICKED_UP: 'Vyzvednuto',
  READY_FOR_PICKUP: 'Čeká na výdejním místě', ATTEMPTED_DELIVERY: 'Nezastihli', DELAYED: 'Zpožděno', FAILURE: 'Chyba doručení',
  NOT_DELIVERED: 'Nedoručeno', CANCELED: 'Zrušeno', LABEL_VOIDED: 'Štítek zrušen', CONFIRMED: 'Štítek vytvořen',
  LABEL_PRINTED: 'Štítek vytištěn', LABEL_PURCHASED: 'Štítek vytvořen',
};
const BUCKETS = [
  ['all', 'Vše'], ['bez', 'Bez GLS čísla'], ['ceka', 'GLS zatím nehlásí'], ['cesta', 'Na cestě'], ['problem', 'Problém'], ['doruceno', 'Doručeno'],
];
const bucket = x => {
  if (!x.numbers?.length) return 'bez';
  if (x.status === 'DELIVERED' || x.delivered_at) return 'doruceno';
  if (TROUBLE.has(x.status)) return 'problem';
  if (MOVING.has(x.status) || x.in_transit_at) return 'cesta';
  return 'ceka';
};
const TONE = { bez: 'warn', ceka: 'neutral', cesta: 'info', problem: 'bad', doruceno: 'ok' };
const st = () => (ui.f.gls ||= { b: 'all', q: '' });
// Živý stav u GLS: číslo + PSČ bez mezery (Jakub 17. 12.) = GLS rovnou ukáže podrobnou historii přepravy.
// PSČ: původní (před změnou adresy, z admin_gls_board), jinak aktuální z admin_order_recipient.
const glsUrl = (nums, country, zip) => (country === 'SK'
  ? 'https://gls-group.com/SK/sk/sledovanie-zasielok?match=' : 'https://gls-group.com/CZ/cs/sledovani-zasilek?match=')
  + nums.map(encodeURIComponent).join(',') + (zip ? '&postalCode=' + encodeURIComponent(zip) : '');
const cleanZip = z => String(z || '').replace(/\s+/g, '') || null;
let byId = new Map();

async function openGls(id, n, alt) {
  const x = byId.get(id); if (!x?.numbers?.length) return;
  const nums = n ? [n] : x.numbers;
  if (alt) return void window.open(glsUrl(nums, x.country, cleanZip(x.zip_now)), '_blank', 'noopener');
  if ('zip' in x) return void window.open(glsUrl(nums, x.country, cleanZip(x.zip)), '_blank', 'noopener');
  const w = window.open('about:blank', '_blank'); // otevřít hned (jinak to prohlížeč po čekání zablokuje), adresu doplnit po načtení PSČ
  let zip = null;
  try { zip = cleanZip((await data.orderRecipient?.(id))?.zip); x.zip = zip; } catch { /* bez PSČ GLS ukáže aspoň přehled */ }
  const url = glsUrl(nums, x.country, zip);
  if (w) { w.opener = null; w.location.href = url; } else window.open(url, '_blank', 'noopener');
}

function statusCell(x, b) {
  if (b === 'bez') return `<span class="badge warn">Bez GLS</span>`;
  const lab = b === 'doruceno' ? 'Doručeno' : LABEL[x.status] || (x.checked_at ? 'GLS zatím nic nehlásí' : 'Ještě nekontrolováno');
  const when = b === 'doruceno' ? x.delivered_at : x.event_at;
  return `<span class="badge ${TONE[b]}">${esc(lab)}</span>${when ? `<span class="muted small gls-when" title="${esc(new Date(when).toLocaleString('cs-CZ'))}">${esc(dateShort(Date.parse(when)))}</span>` : ''}`;
}

function row(x) {
  const b = bucket(x), d = x.submitted_at ? daysAgo(Date.parse(x.submitted_at)) : null;
  const late = b === 'bez' && d >= 5;
  const zip = cleanZip(x.zip), zipNow = cleanZip(x.zip_now);
  const nums = (x.numbers || []).map(n => `<a class="gls-num tnum" href="${esc(glsUrl([n], x.country, zip))}" target="_blank" rel="noopener" data-act="gls-open" data-arg="${esc(x.id)}" data-n="${esc(n)}" title="Živý stav u GLS${zip ? ' (PSČ ' + esc(zip) + ')' : ''}">${esc(n)}</a>`).join(' ')
    + (zip && zipNow && zip !== zipNow ? ` <a class="muted small" href="${esc(glsUrl(x.numbers, x.country, zipNow))}" target="_blank" rel="noopener" data-act="gls-open" data-arg="${esc(x.id)}" data-alt="1" title="Adresa se měnila: původní PSČ ${esc(zip)}, nové ${esc(zipNow)}">nové PSČ</a>` : '');
  return `<tr data-el="gls-radek"${x.numbers?.length ? ` class="click" data-act="gls-open" data-arg="${esc(x.id)}" title="Otevřít živý stav u GLS"` : ''}>
    <td><a href="#/objednavky/${esc(x.id)}"><b>${esc(x.name || '#' + x.id)}</b></a>${x.hold ? ' <span class="badge bad" title="Objednávka je pozastavená">Pozastaveno</span>' : ''}</td>
    <td class="gls-cust"><span class="trunc">${esc(x.customer || '')}</span><span class="muted small">${esc([x.city, x.country].filter(Boolean).join(', '))}</span></td>
    <td>${x.submitted_at ? `${esc(dateShort(Date.parse(x.submitted_at)))} <span class="muted small ${late ? 'gls-late' : ''}">${d === 0 ? 'dnes' : 'před ' + count(d, 'dnem', 'dny', 'dny')}</span>` : '<span class="muted">—</span>'}</td>
    <td>${nums || '<span class="muted">—</span>'}${x.numbers?.length && x.items_no_gls ? `<span class="muted small" title="Část kusů ještě nemá GLS číslo"> + ${x.items_no_gls}${NB}ks bez čísla</span>` : ''}</td>
    <td>${statusCell(x, b)}</td>
    <td class="muted small">${b === 'doruceno' ? '' : x.estimated_at ? 'odhad ' + esc(dateShort(Date.parse(x.estimated_at))) : ''}</td>
  </tr>`;
}

function render() {
  const head = lede => `<header class="page-head"><div class="titles"><h1>GLS</h1><p class="lede">${lede}</p></div>
    <div class="actions"><button type="button" class="btn" data-act="gls-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  if (!data.glsBoard) return `<div class="page">${head('Stav zásilek podle GLS čísel.')}${empty({ title: 'GLS ukazuje jen živá data', text: 'Otevřete Ateliér na admin.pustay.cz/atelier/ a přihlaste se.' })}</div>`;
  const r = use('gls', () => data.glsBoard());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page">${head(r.status === 'error' ? (off ? 'Ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  }
  const all = r.data.rows || [], f = st();
  byId = new Map(all.map(x => [String(x.id), x]));
  const q = f.q.trim().toLowerCase();
  const n = Object.fromEntries(BUCKETS.map(([k]) => [k, 0]));
  for (const x of all) { n[bucket(x)]++; n.all++; }
  const rows = all.filter(x => (f.b === 'all' || bucket(x) === f.b)
    && (!q || `${x.name} ${x.customer} ${x.city} ${(x.numbers || []).join(' ')}`.toLowerCase().includes(q)));
  const checked = r.data.checked_at ? `Stav od GLS přes Shopify, naposledy ${esc(ago(Date.parse(r.data.checked_at)))}.` : 'Stav od GLS se ještě nenačetl.';
  const lede = `<b>${num(n.all)}</b> ${n.all === 1 ? 'objednávka předaná' : 'objednávek předaných'} KvikTisku · <b>${num(n.doruceno)}</b> doručeno · <b>${num(n.bez)}</b> bez GLS čísla${n.problem ? ` · <b>${n.problem}</b> s problémem` : ''}. <span class="muted">${checked}</span>`;
  return `<div class="page gls">${head(lede)}
    <section class="card" data-el="gls-seznam">
      <div class="gls-tools">
        <div class="seg" role="group" aria-label="Stav zásilky">${BUCKETS.map(([k, l]) => `<button type="button" aria-pressed="${f.b === k}" data-act="gls-b" data-arg="${k}">${l} <span class="muted">${num(n[k])}</span></button>`).join('')}</div>
        <label class="search"><span class="sr">Hledat</span>${icon('search', 18)}<input class="input" data-input="gls-q" data-k="gls-q" value="${esc(f.q)}" placeholder="Objednávka, jméno, město, GLS číslo…" autocomplete="off"></label>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="table gls-table">
        <thead><tr><th>Objednávka</th><th>Zákazník</th><th>Předáno do tisku</th><th>GLS číslo</th><th>Stav</th><th></th></tr></thead>
        <tbody>${rows.map(row).join('')}</tbody></table></div>` : `<p class="muted gls-none">${all.length ? 'Nic neodpovídá filtru.' : 'Zatím tu nic není.'}</p>`}
      <p class="muted small gls-foot">„GLS zatím nehlásí“ = číslo máme, ale Shopify od GLS ještě nedostal žádnou událost (u českých zásilek častý případ). Klik na řádek nebo číslo otevře živý stav u GLS i s PSČ (původním, pokud se adresa měnila).</p>
    </section></div>`;
}

export default {
  title: () => 'GLS',
  render,
  input: { 'gls-q': el => { st().q = el.value; set({}); } },
  act: {
    'gls-reload': () => reload('gls'),
    'gls-open': el => { openGls(el.dataset.arg, el.dataset.n, !!el.dataset.alt); },
    'gls-b': el => { st().b = el.dataset.arg; set({}); },
  },
};
