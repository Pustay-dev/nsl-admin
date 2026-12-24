// Fulfilment 2.0 (Jakub 18. 12.): tisk přes API nové tiskárny (MGE). Jednoduchý náhled: co je připravené,
// co je u tiskárny (stav + GLS z jejich API) a co potřebuje člověka. Nic se neodešle bez kliknutí.
// Zdroje: RPC admin_mge_ready / admin_mge_overview, akce přes Edge mge-handoff (check, run, sync, cancel).
import { ui, set, empty, toast, confirm } from '../ui.js';
import { esc, num, dateShort, time, ago, count } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';

// Uzávěrky pro doručení do Vánoc (Jakub 17. 12.): SK do 21. 12., CZ do 22. 12. 7:59.
const CUTOFF = { SK: Date.parse('2026-12-21T23:59:00+01:00'), CZ: Date.parse('2026-12-22T07:59:00+01:00') };
const SIZE = { '20x30': '20×30', '30x20': '20×30', '60x40': '40×60', '40x60': '40×60', '60x90': '60×90', '90x60': '60×90', '90x135': '90×135', '135x90': '90×135' };
const ST = {
  queued: ['Čeká na odeslání', 'neutral'], sending: ['Odesílá se', 'info'], validated: ['Zkontrolováno nanečisto', 'info'],
  submitted: ['U tiskárny', 'info'], needs_review: ['Ke kontrole', 'bad'], cancelled: ['Zrušeno', 'neutral'],
};
const st = () => (ui.f.tisk ||= { v: 'ready', sel: {}, checks: {}, busy: false, q: '', add: '', sort: 'added', dir: 1 });
const glsUrl = (n, country) => (country === 'SK' ? 'https://gls-group.com/SK/sk/sledovanie-zasielok?match=' : 'https://gls-group.com/CZ/cs/sledovani-zasilek?match=') + encodeURIComponent(n);
const sizes = x => (x.sizes || []).map(s => `${s.qty > 1 ? s.qty + '× ' : ''}${SIZE[s.size] || s.size}`).join(', ');
// Adresa jen s číslem (#1697) nebo adresa, kterou nepotvrdil Google: hromadný výběr ji vynechá, člověk ji po ověření zaškrtne sám.
const isAddr = r => /^(chybí ulice|adresa k ověření)/.test(r);
const noStreet = x => (x.reasons || []).concat(x.soft || []).some(isAddr);
const hard = x => (x.reasons || []).filter(r => !(x.soft || []).includes(r));

function cutoffLine() {
  const now = Date.now();
  const part = c => {
    const left = CUTOFF[c] - now;
    if (left <= 0) return `<span class="badge bad">${c} po uzávěrce</span>`;
    const h = Math.floor(left / 3.6e6);
    return `<span class="badge ${h < 12 ? 'warn' : 'neutral'}">${c} do ${c === 'SK' ? '21. 12.' : '22. 12. 7:59'} · zbývá ${h >= 48 ? count(Math.floor(h / 24), 'den', 'dny', 'dní') : count(h, 'hodina', 'hodiny', 'hodin')}</span>`;
  };
  return `<span class="tisk-cutoff">${part('SK')} ${part('CZ')}</span>`;
}

// Štítek důvodu jako odkaz: psal -> Inbox s poslední zprávou, úprava/obraz -> Kontrola várky s objednávkou.
function reasonBadge(x, r, tone) {
  const label = r === 'zákazník psal mail' ? 'Zákazník čeká na odpověď' : r;
  const href = /psal mail/.test(r) && x.mail_msg ? '#/inbox/' + x.mail_msg
    : /úprava od zákazníka|tiskový soubor|AI oprava|automat ručně|stav /.test(r) ? '#/varka?o=' + x.id
    : /adres|telefon|číslo domu|chybí ulice|hold|podržená/.test(r) ? '#/tisk?o=' + x.id : '';
  const title = href.startsWith('#/inbox') ? 'Otevřít poslední zprávu v Inboxu' : href.startsWith('#/varka') ? 'Otevřít v Kontrole várky' : href ? 'Otevřít objednávku' : '';
  return href ? `<a class="badge ${tone} tisk-link" href="${esc(href)}" title="${esc(title)}">${esc(label)}</a>` : `<span class="badge ${tone}">${esc(label)}</span>`;
}

function readyRow(x, f) {
  const h = hard(x), blocked = x.unsupported || h.length > 0, sel = !!f.sel[x.id], chk = f.checks[x.id];
  const why = x.unsupported ? 'Rozměr 90×135 tiskárna nemá (max 80×120)' : h.join(', ');
  return `<tr data-el="tisk-pripraveno">
    <td><label class="check" title="${blocked ? esc(why) : 'Vybrat'}"><input type="checkbox" data-change="tisk-sel" data-arg="${esc(x.id)}" ${sel ? 'checked' : ''} ${blocked ? 'disabled' : ''}><span class="box">${icon('check', 14)}</span><span class="sr">Vybrat ${esc(x.name)}</span></label></td>
    <td><a href="#/tisk?o=${esc(x.id)}"><b>${esc(x.name)}</b></a>${x.picked ? '<div class="muted tiny">přidáno ručně</div>' : ''}</td>
    <td><label class="check tisk-urg" title="Urgentní: nahoru a expresní výroba"><input type="checkbox" data-change="tisk-urg" data-arg="${esc(x.id)}" ${x.urgent ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span class="tisk-urg-l" aria-hidden="true">Expres</span><span class="sr">Urgentní ${esc(x.name)}</span></label></td>
    <td class="gls-cust"><span class="trunc">${esc(x.customer || '')}</span><span class="muted small">${esc([x.city, x.country].filter(Boolean).join(', '))}</span></td>
    <td>${esc(sizes(x))}</td>
    <td>${blocked ? (x.unsupported ? '<span class="badge bad" title="Rozměr 90×135 tiskárna nemá (max 80×120)">90×135 nemají</span>' : h.map(r => reasonBadge(x, r, 'bad')).join(' '))
      : (x.soft || []).length ? (x.soft || []).map(r => reasonBadge(x, r, 'warn')).join(' ') : '<span class="badge ok">Připraveno</span>'}
      ${x.mail === 'answered' && x.mail_msg ? `<div class="small"><a class="muted tisk-link" href="#/inbox/${esc(x.mail_msg)}" title="Zákazník psal, konverzace je vyřízená. Otevřít v Inboxu">Psal, vyřešeno</a></div>` : ''}
      ${chk ? `<div class="small ${chk.ok ? 'muted' : 'tisk-err'}">${esc(chk.text)}</div>` : ''}</td>
    <td class="muted small" title="${x.picked ? 'Přidáno ručně' : 'Zaplaceno'}">${esc(dateShort(addedTs(x)))} <span class="tnum">${esc(time(addedTs(x)))}</span></td>
    <td class="tisk-acts"><button type="button" class="btn btn-sm" data-act="tisk-check" data-arg="${esc(x.id)}" ${blocked || f.busy ? 'disabled' : ''} title="Zkontroluje u tiskárny nanečisto, nic se nevytiskne">Nanečisto</button>${x.picked ? `<button type="button" class="btn btn-sm btn-quiet" data-act="tisk-unpick" data-arg="${esc(x.id)}" data-name="${esc(x.name)}" title="Odebrat ze seznamu">Odebrat</button>` : ''}</td>
  </tr>`;
}

function queueRow(x) {
  const [lab, tone] = x.delivered_at ? ['Doručeno', 'ok'] : x.shipped_at ? ['Předáno GLS', 'ok'] : ST[x.status] || [x.status, 'neutral'];
  const country = (peek('mge-ready') || []).find(r => r.id === x.order)?.country;
  return `<tr data-el="tisk-radek">
    <td><a href="#/tisk?o=${esc(x.order)}"><b>${esc(x.name)}</b></a></td>
    <td><span class="badge ${tone}">${esc(lab)}</span>${x.mge_status && x.status === 'submitted' && !x.shipped_at ? ` <span class="muted small">${esc(x.mge_status)}</span>` : ''}
      ${x.error ? `<div class="small tisk-err">${esc(x.error)}</div>` : ''}</td>
    <td>${x.tracking_number ? `<a class="gls-num tnum" href="${esc(x.tracking_url || glsUrl(x.tracking_number, country))}" target="_blank" rel="noopener">${esc(x.tracking_number)}</a>` : '<span class="muted">—</span>'}</td>
    <td class="muted small">${x.submitted_at ? esc(dateShort(Date.parse(x.submitted_at))) : esc(ago(Date.parse(x.created_at)))}</td>
    <td class="tisk-acts">${x.status === 'needs_review' ? `<button type="button" class="btn btn-sm" data-act="tisk-requeue" data-arg="${esc(x.id)}" data-name="${esc(x.name)}" title="Pošle úplně stejnou objednávku znovu. Tiskárna ji podruhé nevytvoří.">Zkusit znovu</button>
        ${x.mge_order_id ? '' : `<button type="button" class="btn btn-sm btn-quiet" data-act="tisk-drop" data-arg="${esc(x.id)}" data-name="${esc(x.name)}">Vrátit mezi připravené</button>`}`
      : x.status === 'submitted' && x.can_cancel && !x.shipped_at ? `<button type="button" class="btn btn-sm btn-quiet" data-act="tisk-cancel" data-arg="${esc(x.id)}" data-name="${esc(x.name)}" title="Zruší objednávku u tiskárny. Pak jde opravit a poslat znovu.">Zrušit u tiskárny</button>`
      : x.status === 'validated' ? `<button type="button" class="btn btn-sm btn-quiet" data-act="tisk-drop" data-arg="${esc(x.id)}" data-name="${esc(x.name)}">Vrátit mezi připravené</button>` : ''}</td>
  </tr>`;
}

// Odesílání je zamčené, dokud tiskárna není v databázi zapnutá (klíč + ranní test).
export const mgeOn = () => !!peek('mge-overview')?.config?.enabled;
const OFF_TIP = 'Zapne se po ranním testu s tiskárnou';
const offGuard = () => { if (mgeOn()) return false; toast('Odesílání se zapne po ranním testu s tiskárnou.', { tone: 'warn', ico: 'alert' }); return true; };

function groups(rows, f) {
  const urg = rows.filter(x => x.urgent), rest = rows.filter(x => !x.urgent);
  const sep = (t, n) => `<tr class="tisk-sep"><td colspan="8"><span>${t} <span class="muted">${num(n)}</span></span></td></tr>`;
  return (urg.length ? sep('Urgentní · expres', urg.length) + urg.map(x => readyRow(x, f)).join('') + (rest.length ? sep('Ostatní', rest.length) : '') : '')
    + rest.map(x => readyRow(x, f)).join('');
}

// Řazení (Jakub 19. 12.): podle čísla objednávky nebo času přidání do várky, šipka v hlavičce mění směr. Urgentní zůstávají nahoře.
const addedTs = x => Date.parse(x.added_at || x.paid_at) || 0;
const sortRows = (rows, f) => [...rows].sort((a, b) => f.dir * (f.sort === 'num' ? (a.num || 0) - (b.num || 0) || addedTs(a) - addedTs(b) : addedTs(a) - addedTs(b) || (a.num || 0) - (b.num || 0)));
const sortBtn = (f, k, label) => {
  const on = f.sort === k;
  return `<button type="button" class="th-sort${on ? ' is-on' : ''}" data-act="tisk-sort" data-arg="${k}" title="${on ? `Řazeno ${f.dir > 0 ? 'vzestupně' : 'sestupně'}, kliknutím otočit` : `Seřadit podle: ${label.toLowerCase()}`}">${label}<span class="th-arrow" aria-hidden="true">${icon(on ? (f.dir > 0 ? 'arrowU' : 'arrowD') : 'arrowUD', 14)}</span></button>`;
};
const sortTh = (f, k, label) => `<th aria-sort="${f.sort === k ? (f.dir > 0 ? 'ascending' : 'descending') : 'none'}">${sortBtn(f, k, label)}</th>`;

const matches = (x, q) => !q || `${x.name} ${x.customer} ${x.city}`.toLowerCase().includes(q);

function render() {
  const f = st();
  const live = !!(data.mgeOverview && data.mgeReady);
  const ov = live ? use('mge-overview', () => data.mgeOverview(21)) : {}, rd = live ? use('mge-ready', () => data.mgeReady()) : {};
  const cfg = ov.data?.config, rows = ov.data?.orders || [], ready = rd.data || [];
  const mode = !cfg ? '' : !cfg.enabled ? '<span class="badge neutral">Vypnuto</span>' : cfg.dry_run ? '<span class="badge warn">Jen kontrola nanečisto</span>' : '<span class="badge ok">Ostrý provoz</span>';
  const review = rows.filter(x => x.status === 'needs_review'), atMge = rows.filter(x => x.status !== 'needs_review' && x.status !== 'cancelled');
  const head = lede => `<header class="page-head"><div class="titles"><h1>Tisk</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Zobrazení">${[['ready', 'Připraveno', ready.length], ['tisk', 'U tiskárny', atMge.length], ['kontrola', 'Ke kontrole', review.length]]
      .map(([k, l, n]) => `<button type="button" aria-pressed="${f.v === k}" data-act="tisk-v" data-arg="${k}">${l} ${k === 'kontrola' && n ? `<span class="badge bad">${n}</span>` : `<span class="muted">${num(n)}</span>`}</button>`).join('')}</div>
      <button type="button" class="btn" data-act="tisk-sync" ${f.busy ? 'disabled' : ''} title="Stáhne stav a GLS čísla od tiskárny" aria-label="Obnovit stav">${icon('refresh', 18)}<span class="m-hide">Obnovit stav</span></button></div></header>`;
  if (!live) return `<div class="page">${head('Tisk přes API tiskárny.')}${empty({ title: 'Jen v živých datech', text: 'Otevřete admin na admin.pustay.cz/atelier/ a přihlaste se.' })}</div>`;
  if (!ov.data || !rd.data) {
    const e = ov.error || rd.error, off = /PGRST202|Could not find/.test(String(e?.message) + e?.code);
    return `<div class="page">${head(ov.status === 'error' || rd.status === 'error' ? (off ? 'Napojení na tiskárnu ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}<section class="card">${e ? `<p class="muted">${esc(e.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  }
  const lede = `${mode} ${cutoffLine()}`;
  const explain = `<details class="vysv"><summary>Jak to funguje</summary><p>Tiskárna tiskne, lepí svůj štítek GLS a stav i GLS číslo se sem stahují samy. Po odeslání nejde měnit adresu ani obraz, jen zrušit, dokud to tiskárna dovolí.</p></details>`;

  if (f.v === 'tisk' || f.v === 'kontrola') {
    const list = f.v === 'kontrola' ? review : atMge;
    return `<div class="page gls tisk">${head(lede)}${explain}<section class="card">
      ${list.length ? `<div class="table-wrap"><table class="table gls-table"><thead><tr><th>Objednávka</th><th>Stav</th><th>GLS</th><th>Odesláno</th><th></th></tr></thead>
        <tbody>${list.map(queueRow).join('')}</tbody></table></div>` : `<p class="muted gls-none">${f.v === 'kontrola' ? 'Nic nečeká na kontrolu.' : 'Zatím nic neodešlo.'}</p>`}
      <p class="muted small gls-foot">${f.v === 'kontrola' ? '„Zkusit znovu“ pošle úplně stejná data se stejným klíčem, takže tiskárna objednávku podruhé nevytvoří. „Vrátit mezi připravené“ jen tehdy, když u tiskárny objednávka opravdu není.' : 'Stav se obnovuje sám každých ~15 minut, tlačítkem hned. Předané GLS se samo označí v Shopify jako odeslané.'}</p>
    </section></div>`;
  }

  const q = f.q.trim().toLowerCase();
  const shown = sortRows(ready.filter(x => matches(x, q)), f);
  const selected = ready.filter(x => f.sel[x.id]);
  const okAll = shown.filter(x => !x.unsupported && !hard(x).length && !noStreet(x));
  return `<div class="page gls tisk">${head(lede)}${explain}<section class="card" data-el="tisk-pripraveno">
    <div class="gls-tools">
      <button type="button" class="btn" data-act="tisk-all" ${okAll.length ? '' : 'disabled'}>${okAll.every(x => f.sel[x.id]) && okAll.length ? 'Odznačit vše' : `Vybrat vše<span class="m-hide"> připravené (${okAll.length})</span>`}</button>
      <form class="tisk-add" data-submit="tisk-add"><input class="input" data-input="tisk-addq" data-k="tisk-addq" value="${esc(f.add)}" placeholder="Číslo objednávky" inputmode="numeric" autocomplete="off" aria-label="Přidat objednávku číslem"><button type="button" class="btn" data-act="tisk-add" ${f.busy ? 'disabled' : ''}>${icon('plus', 18)}Přidat</button></form>
      <label class="search"><span class="sr">Hledat</span>${icon('search', 18)}<input class="input" data-input="tisk-q" data-k="tisk-q" value="${esc(f.q)}" placeholder="Hledat nebo číslo" autocomplete="off"></label>
      <button type="button" class="btn btn-primary tisk-send${selected.length ? ' is-on' : ''}" data-act="tisk-send" ${selected.length && !f.busy && cfg?.enabled ? '' : 'disabled'} ${cfg?.enabled ? '' : `title="${OFF_TIP}"`} data-el="tisk-odeslat">${icon('send', 18)}Odeslat várku${selected.length ? ` (${selected.length})` : ''}</button>
    </div>
    ${shown.length ? `<div class="tisk-sort-m" role="group" aria-label="Řazení"><span class="muted small">Řadit:</span>${sortBtn(f, 'num', 'Objednávka')}${sortBtn(f, 'added', 'Přidáno')}</div><div class="table-wrap"><table class="table gls-table"><thead><tr><th></th>${sortTh(f, 'num', 'Objednávka')}<th title="Urgentní">Urg.</th><th>Zákazník</th><th>Plátna</th><th>Stav</th>${sortTh(f, 'added', 'Přidáno')}<th></th></tr></thead>
      <tbody>${groups(shown, f)}</tbody></table></div>` : `<p class="muted gls-none">${ready.length ? 'Nic neodpovídá hledání.' : 'Všechno je odeslané.'}</p>`}
    ${/^#?\d{3,6}$/.test(q) && !shown.some(x => x.name.replace(/\D/g, '') === q.replace(/\D/g, '')) ? `<p class="tisk-addq"><button type="button" class="btn" data-act="tisk-add-q" data-arg="${esc(q.replace(/\D/g, ''))}" ${f.busy ? 'disabled' : ''}>${icon('plus', 18)}Přidat objednávku #${esc(q.replace(/\D/g, ''))}</button></p>` : ''}
    <p class="muted small gls-foot tisk-explain">Urgentní jsou nahoře a jdou v expresní výrobě. Řazení měníte kliknutím na Objednávka nebo Přidáno, šipka otočí směr. Odesílá se vždy celá vybraná várka najednou. Štítky jdou rozkliknout: zpráva zákazníka otevře Inbox, úprava Kontrolu várky. Žlutý štítek = zákazník psal nebo se obraz měnil: odešle se aktuální obraz a adresa, tak jak jsou teď v adminu. „Chybí ulice“ a „adresa k ověření“ = zkontrolujte adresu, a když je správně, zaškrtněte ji ručně. Červený = nejde odeslat, nejdřív vyřešit. „Nanečisto“ ověří u tiskárny adresu, rozměr a soubor a ukáže cenu, nic se nevytiskne.</p>
  </section></div>`;
}

const priceText = r => {
  const d = r?.result, items = Array.isArray(d?.line_items) ? d.line_items : Array.isArray(d?.items) ? d.items : [];
  const total = d?.total_price ?? d?.total ?? items.reduce((s, i) => s + (Number(i.unit_price ?? i.price ?? 0) * Number(i.quantity || 1)), 0);
  return total ? `OK u tiskárny · ${num(Math.round(Number(total)))} ${esc(d?.currency || '')}`.trim() : 'OK u tiskárny';
};
const errText = r => {
  if (r?.error) return { MGE_SIZE_UNSUPPORTED_90x135: 'Rozměr 90×135 nemají.', MGE_PHONE_MISSING: 'Chybí telefon.', MGE_ADDRESS_INCOMPLETE: 'Neúplná adresa.', MGE_IMAGE_RATIO_NOT_2_3: 'Obraz nemá poměr 2:3.', MGE_CONFIG_BRAND_MISSING: 'Tiskárna ještě není nastavená.' }[r.error] || r.error;
  const d = r?.result; const msgs = [];
  const walk = v => { if (!v) return; if (typeof v === 'string') msgs.push(v); else if (Array.isArray(v)) v.forEach(walk); else if (typeof v === 'object') Object.values(v).forEach(walk); };
  walk(d?.errors || d?.detail || d?.error || d);
  return msgs.slice(0, 3).join(' · ') || 'Tiskárna objednávku nepřijala (HTTP ' + r?.http + ').';
};

// Odesílání běží na pozadí (Jakub 19. 12.): po kliknutí se objednávky hned přesunou do „U tiskárny“
// se stavem „Čeká na odeslání / Odesílá se“ a dá se pracovat dál. Server (n8n á 1 min) frontu dokončí,
// i když se admin zavře. Dvojí odeslání hlídá databáze (jedna živá MGE objednávka na číslo, zápůjčky).
let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  let sent = 0, rev = 0;
  try {
    for (let round = 0; round < 40; round++) {
      const r = await data.mgeAction('run');
      if (r.enabled === false || !(r.results || []).length) break;
      sent += r.results.filter(x => x.result === 'submitted').length;
      rev += r.results.filter(x => x.result === 'needs_review').length;
      reload('mge-');
      if (r.dry_run) break;
    }
  } catch { /* dokončí server */ }
  pumping = false;
  reload('mge-'); reload('gls');
  if (sent || rev) toast(`U tiskárny: ${sent}${rev ? ` · ke kontrole: ${rev}` : ''}`, { ico: rev ? 'alert' : 'check', tone: rev ? 'warn' : undefined, ms: rev ? 9000 : 5000 });
}

async function send(orders, label) {
  const f = st(); f.busy = true; set({});
  try {
    const soft = (peek('mge-ready') || []).filter(x => orders.includes(x.id) && (x.soft || []).length).map(x => x.id);
    const e = await data.mgeEnqueue(orders, label, soft);
    const bad = (e.orders || []).filter(o => o.status !== 'queued');
    for (const id of orders) delete f.sel[id];
    if (e.queued) f.v = 'tisk';
    toast(`Odesílá se ${e.queued} z ${orders.length}` + (bad.length ? ` · nešlo: ${bad.map(b => b.name + (b.error ? ' (' + b.error + ')' : b.reasons ? ' (' + b.reasons.join(', ') + ')' : '')).join(', ')}` : ''), { ico: bad.length ? 'alert' : 'send', tone: bad.length ? 'warn' : undefined, ms: bad.length ? 12000 : 5000 });
    if (e.queued) pump();
  } catch (err) { toast(err?.message || 'Odeslání se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
  f.busy = false; reload('mge-'); set({});
}

export const sendUrgent = (id, name) => offGuard() ? null : send([String(id)], 'Urgentní ' + name);

const mod = {
  title: () => 'Tisk',
  render,
  input: { 'tisk-q': el => { st().q = el.value; set({}); }, 'tisk-addq': el => { st().add = el.value; } },
  act: {
    'tisk-sort': el => { const f = st(), k = el.dataset.arg; if (f.sort === k) f.dir = -f.dir; else { f.sort = k; f.dir = 1; } set({}); },
    'tisk-v': el => { st().v = el.dataset.arg; set({}); },
    'tisk-sel': el => { st().sel[el.dataset.arg] = el.checked; set({}); },
    'tisk-urg': async el => {
      try { await data.mgeSetUrgent(el.dataset.arg, el.checked); }
      catch (err) { toast(err?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert' }); }
      reload('mge-ready');
    },
    'tisk-add-q': el => { st().add = el.dataset.arg; st().q = ''; return mod.act['tisk-add'](); },
    'tisk-add': async () => {
      const f = st(), n = f.add.replace(/\D/g, '');
      if (!n) return;
      f.busy = true; set({});
      try {
        let r = await data.mgePick(n);
        if (r.needs_confirm) {
          if (await confirm({ title: `${r.name} už byla v tisku`, body: `Stav: ${r.printed}. Když ji přidáte, tiskárna ji vytiskne a pošle ZNOVU (dotisk). Stav objednávky ani Shopify se nezmění. Přidat jako dotisk?`, ok: 'Přidat jako dotisk', tone: 'danger' })) r = await data.mgePick(n, null, true);
          else r = null;
        }
        if (r?.ok) { toast(`${r.name} přidána${r.printed ? ' jako dotisk' : ''}`, { ico: 'check' }); f.add = ''; }
        else if (r) toast(r.error || 'Nepovedlo se přidat.', { tone: 'warn', ico: 'alert', ms: 8000 });
      } catch (err) { toast(err?.message || 'Nepovedlo se přidat.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
      f.busy = false; reload('mge-ready');
    },
    'tisk-unpick': async el => {
      try { await data.mgeUnpick(el.dataset.arg); toast(`${el.dataset.name} odebrána`); }
      catch (err) { toast(err?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert' }); }
      delete st().sel[el.dataset.arg]; reload('mge-ready');
    },
    'tisk-all': () => {
      const f = st(), q = f.q.trim().toLowerCase(), ok = (peek('mge-ready') || []).filter(x => matches(x, q) && !x.unsupported && !hard(x).length && !noStreet(x)), all = ok.every(x => f.sel[x.id]);
      ok.forEach(x => { f.sel[x.id] = !all; }); set({});
    },
    'tisk-check': async el => {
      const f = st(), id = el.dataset.arg; f.checks[id] = { ok: true, text: 'Kontroluji…' }; set({});
      try { const r = await data.mgeAction('check', { order: id }); f.checks[id] = r.ok ? { ok: true, text: priceText(r) } : { ok: false, text: errText(r) }; }
      catch (err) { f.checks[id] = { ok: false, text: err?.message || 'Kontrola se nepovedla.' }; }
      set({});
    },
    'tisk-send': async () => {
      if (offGuard()) return;
      const f = st(), sel = (peek('mge-ready') || []).filter(x => f.sel[x.id]);
      if (!sel.length) return;
      const soft = sel.filter(x => !x.printed && (x.soft || []).some(r => !isAddr(r))), street = sel.filter(noStreet), urg = sel.filter(x => x.urgent), rep = sel.filter(x => x.printed);
      if (!await confirm({ title: `Odeslat várku: ${count(sel.length, 'objednávka', 'objednávky', 'objednávek')}?`,
        body: `Tiskárna je hned začne zpracovávat. Potom už nejde změnit adresu ani obraz.${urg.length ? ` Urgentní v expresu: ${urg.length}.` : ''}${soft.length ? ` ${soft.length}× se zákazník ozval nebo se obraz měnil: odejde aktuální stav z adminu.` : ''}${street.length ? ` POZOR, adresa k ověření: ${street.map(x => x.name).join(', ')}. Pošlete, jen když je adresa správně.` : ''}${rep.length ? ` POZOR, dotisk (už jednou v tisku): ${rep.map(x => x.name).join(', ')}.` : ''}`, ok: 'Odeslat várku', tone: rep.length ? 'danger' : undefined })) return;
      send(sel.map(x => x.id), 'Fulfilment 2.0');
    },
    'tisk-sync': async () => {
      const f = st(); f.busy = true; set({});
      try { const r = await data.mgeAction('sync'); toast(`Stav obnoven: ${r.updated} z ${r.checked}`, { ico: 'refresh' }); }
      catch (err) { toast(err?.message || 'Obnovení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
      f.busy = false; reload('mge-');
    },
    'tisk-requeue': async el => {
      if (offGuard()) return;
      if (!await confirm({ title: `Zkusit ${el.dataset.name} znovu?`, body: 'Pošle se úplně stejná objednávka se stejným klíčem. Pokud ji tiskárna už má, nevytvoří druhou.', ok: 'Zkusit znovu' })) return;
      try { await data.mgeResolve(el.dataset.arg, 'requeue'); toast('Odesílá se znovu', { ico: 'send' }); pump(); }
      catch (err) { toast(err?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
      reload('mge-');
    },
    'tisk-drop': async el => {
      if (offGuard()) return;
      if (!await confirm({ title: `Vrátit ${el.dataset.name} mezi připravené?`, body: 'Jen když u tiskárny opravdu není. Objednávka se pak dá opravit a odeslat znovu.', ok: 'Vrátit', tone: 'danger' })) return;
      try { await data.mgeResolve(el.dataset.arg, 'drop'); toast('Vráceno mezi připravené'); }
      catch (err) { toast(err?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
      reload('mge-');
    },
    'tisk-cancel': async el => {
      if (offGuard()) return;
      if (!await confirm({ title: `Zrušit ${el.dataset.name} u tiskárny?`, body: 'Tiskárna objednávku zruší, pokud ji ještě nezačala tisknout. Pak ji můžete opravit a poslat znovu. Zákazníkovi se nic neposílá a v Shopify se nic nemění.', ok: 'Zrušit u tiskárny', tone: 'danger' })) return;
      try { await data.mgeAction('cancel', { id: el.dataset.arg }); toast('Zrušeno u tiskárny'); }
      catch (err) { toast(err?.message || 'Zrušení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
      reload('mge-');
    },
  },
};
export default mod;
