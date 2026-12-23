// GLS (Jakub 15. 12.): stav každé objednávky předané KvikTisku podle GLS čísla. Zdroj = RPC admin_gls_board:
// naše data (předáno, GLS číslo z mailů KvikTisku) + stav zásilky, který Shopify sám stahuje od GLS
// (Edge gls-status-sync á 10 min přes n8n). Nic se neodhaduje: když Shopify od GLS nic nemá, píšeme to tak.
import { ui, set, empty, toast, confirm } from '../ui.js';
import { esc, num, dateShort, ago, count, daysAgo, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';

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
const st = () => (ui.f.gls ||= { b: 'all', q: '', v: 'zasilky' });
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

// ---------- Problémy se zásilkou (Jakub 23. 12.): nahradily Urgentní. Stejná tabulka jako Hoří, takže zápis je hned i tam. ----------
export const OUTCOME = { resime: 'Řešíme', dorazi: 'Dorazí později', vraceni: 'Vracíme peníze' };
const normName = s => { const t = String(s || '').replace(/\s+/g, ''); return /^\d+$/.test(t) ? '#' + t : t; };

// Stav ručního odeslání do tiskárny u položky v Hoří.
const MGE_LABEL = { queued: 'Čeká na odeslání', sending: 'Odesílá se', validated: 'Zkontrolováno nanečisto', submitted: 'U nové tiskárny', needs_review: 'Tisk: ke kontrole' };
export function printCell(u) {
  const rd = data.mgeReady ? use('mge-ready', () => data.mgeReady()).data : null, ov = data.mgeOverview ? use('mge-overview', () => data.mgeOverview(21)).data : null;
  const key = normName(u.order_name).toLowerCase(), same = x => String(x.name || '').toLowerCase() === key;
  const m = ov?.orders?.find(x => x.status !== 'cancelled' && same(x)), r = rd?.find(same);
  if (m) return `<span class="badge ${m.status === 'needs_review' ? 'bad' : 'info'}" title="${esc(m.error || '')}">${esc(m.shipped_at ? 'Předáno GLS' : MGE_LABEL[m.status] || m.status)}</span>`;
  if (!r || u.done) return '';
  const hardR = (r.reasons || []).filter(x => !(r.soft || []).includes(x));
  // Odesílá se jen jako várka ve Fulfilment 2.0 (Jakub 18. 12.).
  return r.unsupported || hardR.length ? `<a class="badge bad tisk-link" href="#/tisk" title="${esc(r.unsupported ? 'Rozměr 90×135 nová tiskárna nemá' : hardR.join(', '))}">${icon('printer', 14)}Nejde do tisku</a>`
    : `<a class="badge info tisk-link" href="#/tisk" title="Odešle se ve várce ve Fulfilment 2.0">${icon('printer', 14)}Ve várce · urgentní</a>`;
}

const isProblem = u => !!(u.outcome || u.gls_number);
const outcomeSelect = (attrs, val) => `<select class="input urg-out" ${attrs} aria-label="Jak to dopadne">${Object.entries(OUTCOME).map(([k, l]) => `<option value="${k}" ${k === (val || 'resime') ? 'selected' : ''}>${l}</option>`).join('')}</select>`;

function problemRow(u, byName) {
  const o = byName.get(normName(u.order_name).toLowerCase()), nums = u.gls_number ? [u.gls_number] : o?.numbers || [];
  const label = u.order_name.startsWith('GLS') ? 'Bez objednávky' : u.order_name;
  return `<li class="urg ${u.done ? 'is-done' : ''}">
    <label class="check" title="Vyřešeno"><input type="checkbox" data-change="urg-done" data-arg="${u.id}" data-k="urg-done-${u.id}" ${u.done ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span class="sr">Vyřešeno</span></label>
    <span class="urg-order">${o ? `<a href="#/objednavky/${esc(o.id)}"><b>${esc(label)}</b></a>` : `<b>${esc(label)}</b>`}
      ${nums.map(n => `<a class="gls-num tnum" href="${esc(glsUrl([n], o?.country, cleanZip(o?.zip)))}" target="_blank" rel="noopener">${esc(n)}</a>`).join(' ')}
      ${o ? `<span class="urg-st">${statusCell(o, bucket(o))}</span>` : ''}</span>
    <span class="urg-note"><textarea class="input" rows="1" data-change="urg-note" data-arg="${u.id}" data-k="urg-note-${u.id}" maxlength="2000" aria-label="Problém">${esc(u.note)}</textarea></span>
    <span class="urg-print">${outcomeSelect(`data-change="urg-out" data-arg="${u.id}" data-k="urg-out-${u.id}"`, u.outcome)}</span>
    <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="urg-del" data-arg="${u.id}" data-name="${esc(label)}" aria-label="Smazat ${esc(label)}">${icon('trash', 16)}</button>
  </li>`;
}

const RULE = [
  'Garance platí pro objednávky zaplacené před 16. 12. (doručení do 24. 12.).',
  'Ozvěte se zákazníkovi první, ještě ten den. Nečekejte na reklamaci.',
  'Dejte na výběr: balík dorazí po svátcích, nebo vrátíme peníze. Digitální portrét mu zůstává.',
  'Konkrétní den doručení neslibujte, pokud ho GLS neukazuje.',
  'Zapište sem objednávku, číslo GLS a výsledek. Vrácení peněz potvrzuje Vojta.',
  'Ke každé vrácené částce uplatněte reklamaci u MGE / GLS.',
];

function problemPage(head) {
  const r = use('gls-urgent', () => data.urgentList());
  if (!r.data) return `<div class="page gls">${head(r.status === 'error' ? 'Nepodařilo se načíst.' : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  const board = data.glsBoard ? use('gls', () => data.glsBoard()).data : null;
  const byName = new Map((board?.rows || []).map(x => [String(x.name || '').toLowerCase(), x]));
  const all = r.data.filter(isProblem), open = all.filter(u => !u.done), done = all.filter(u => u.done), f = st();
  const known = new Set(r.data.map(u => normName(u.order_name).toLowerCase()));
  const hints = (board?.rows || []).filter(x => !known.has(String(x.name || '').toLowerCase())
    && (bucket(x) === 'problem' || (bucket(x) === 'bez' && x.submitted_at && daysAgo(Date.parse(x.submitted_at)) >= 5)));
  const lede = open.length ? `<b>${count(open.length, 'zásilka', 'zásilky', 'zásilek')}</b> s problémem.` : 'Žádný zapsaný problém.';
  return `<div class="page gls">${head(lede)}
    <section class="card" data-el="problemy">
      <form class="urg-new" data-submit="urg-add">
        <input class="input urg-in-order" name="order" data-k="urg-new-order" value="${esc(f.uo || '')}" placeholder="Objednávka" aria-label="Číslo objednávky" autocomplete="off" maxlength="40">
        <input class="input urg-in-order" name="gls" data-k="urg-new-gls" value="${esc(f.ug || '')}" placeholder="Číslo GLS" aria-label="Číslo GLS" autocomplete="off" maxlength="40" inputmode="numeric">
        <input class="input grow" name="note" data-k="urg-new-note" value="${esc(f.un || '')}" placeholder="Co se stalo" aria-label="Problém" autocomplete="off" maxlength="2000">
        ${outcomeSelect('name="outcome" data-k="urg-new-out"', f.ux)}
        <button class="btn btn-primary" ${f.busy ? 'disabled' : ''}>${icon('plus', 18)}Zapsat</button>
      </form>
      ${open.length ? `<ul class="urg-list">${open.map(u => problemRow(u, byName)).join('')}</ul>` : ''}
      ${hints.length ? `<details class="done-list"${f.hOpen ? ' open' : ''}><summary data-act="urg-toggle" data-arg="hOpen">${icon('chevR', 16)}Možné problémy podle dat (${hints.length})</summary><ul class="urg-list">${hints.map(x => `<li class="urg-hint"><a href="#/objednavky/${esc(x.id)}"><b>${esc(x.name)}</b></a> <span class="muted small trunc">${esc(x.customer || '')}</span> ${statusCell(x, bucket(x))}<button type="button" class="btn btn-sm" data-act="urg-hint" data-arg="${esc(x.name)}">Zapsat</button></li>`).join('')}</ul></details>` : ''}
      ${done.length ? `<details class="done-list"${f.uOpen ? ' open' : ''}><summary data-act="urg-toggle" data-arg="uOpen">${icon('chevR', 16)}Vyřešené (${done.length})</summary><ul class="urg-list">${done.map(u => problemRow(u, byName)).join('')}</ul></details>` : ''}
      <details class="done-list"${f.rOpen ? ' open' : ''}><summary data-act="urg-toggle" data-arg="rOpen">${icon('chevR', 16)}Pravidlo: balík nedorazil</summary><ol class="urg-rule">${RULE.map(x => `<li>${x}</li>`).join('')}</ol></details>
    </section></div>`;
}

async function urgSave(run, ok) {
  try { await run(); if (ok) toast(ok); }
  catch (e) { toast(e?.message || 'Uložení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
  reload('gls-urgent');
}

function render() {
  const f0 = st(), un = (peek('gls-urgent') || []).filter(u => !u.done && isProblem(u)).length;
  const head = lede => `<header class="page-head"><div class="titles"><h1>GLS</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Zobrazení">${[['zasilky', 'Zásilky'], ['problemy', 'Problémy']].map(([k, l]) => `<button type="button" aria-pressed="${f0.v === k}" data-act="gls-v" data-arg="${k}" data-el="gls-${k}">${l}${k === 'problemy' && un ? ` <span class="badge bad">${un}</span>` : ''}</button>`).join('')}</div>
    <button type="button" class="btn" data-act="gls-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  if (f0.v === 'problemy' && data.urgentList) return problemPage(head);
  if (!data.glsBoard) return `<div class="page">${head('Stav zásilek podle GLS čísel.')}${empty({ title: 'GLS ukazuje jen živá data', text: 'Otevřete admin na admin.pustay.cz/atelier/ a přihlaste se.' })}</div>`;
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

// Rozepsaný formulář přežije překreslení.
document.addEventListener('input', e => { const k = { 'urg-new-order': 'uo', 'urg-new-gls': 'ug', 'urg-new-note': 'un', 'urg-new-out': 'ux' }[e.target.dataset?.k]; if (k) st()[k] = e.target.value; });

export default {
  title: () => 'GLS',
  render,
  input: { 'gls-q': el => { st().q = el.value; set({}); } },
  act: {
    'gls-reload': () => { reload('gls'); reload('gls-urgent'); },
    'gls-open': el => { openGls(el.dataset.arg, el.dataset.n, !!el.dataset.alt); },
    'gls-b': el => { st().b = el.dataset.arg; set({}); },
    'gls-v': el => { st().v = el.dataset.arg; set({}); },
    'urg-add': async form => {
      const f = st(), note = form.note.value.trim(), outcome = form.outcome.value;
      let order = normName(form.order.value), gls = form.gls.value.replace(/\s+/g, '');
      if (!order && !gls) { form.order.focus(); return toast('Doplňte číslo objednávky nebo GLS.', { tone: 'warn', ico: 'alert' }); }
      // Druhé číslo doplníme z GLS přehledu, když ho známe.
      const rows = peek('gls')?.rows || [];
      if (!order) order = rows.find(x => (x.numbers || []).includes(gls))?.name || 'GLS' + gls;
      if (!gls) gls = rows.find(x => x.name === order)?.numbers?.[0] || '';
      f.busy = true; set({});
      await urgSave(async () => { const r = await data.urgentSave(null, order, note, false); await data.urgentShip(r.id, gls, outcome); f.uo = f.ug = f.un = f.ux = ''; }, 'Zapsáno, je i v Hoří');
      f.busy = false; set({});
    },
    'urg-hint': el => { const f = st(), x = (peek('gls')?.rows || []).find(r => r.name === el.dataset.arg); f.uo = el.dataset.arg; f.ug = x?.numbers?.[0] || ''; set({}); queueMicrotask(() => { const i = document.querySelector('[data-k="urg-new-note"]'); i?.scrollIntoView({ block: 'center' }); i?.focus(); }); },
    'urg-toggle': el => { st()[el.dataset.arg] = !st()[el.dataset.arg]; set({}); },
    'urg-done': el => urgSave(() => data.urgentSave(el.dataset.arg, null, null, el.checked), el.checked ? 'Vyřešeno' : 'Vráceno mezi otevřené'),
    'urg-note': el => urgSave(() => data.urgentSave(el.dataset.arg, null, el.value, null), 'Uloženo'),
    'urg-out': el => urgSave(() => data.urgentShip(el.dataset.arg, null, el.value), 'Uloženo'),
    'urg-del': async el => {
      if (!await confirm({ title: `Smazat ${el.dataset.name}?`, body: 'Zmizí i z Hoří, pro celý tým. Pokud je jen vyřízené, stačí odškrtnout.', ok: 'Smazat', tone: 'danger' })) return;
      urgSave(() => data.urgentSave(el.dataset.arg, null, null, null, true), 'Smazáno');
    },
  },
};
