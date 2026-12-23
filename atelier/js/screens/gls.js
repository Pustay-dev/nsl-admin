// GLS (Jakub 15. 12.): stav každé objednávky předané KvikTisku podle GLS čísla. Zdroj = RPC admin_gls_board:
// naše data (předáno, GLS číslo z mailů KvikTisku) + stav zásilky, který Shopify sám stahuje od GLS
// (Edge gls-status-sync á 10 min přes n8n). Nic se neodhaduje: když Shopify od GLS nic nemá, píšeme to tak.
import { ui, set, empty, toast, confirm } from '../ui.js';
import { esc, num, dateShort, ago, count, daysAgo, NB } from '../format.js';
import { osoba } from '../ucet.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';
import { sendUrgent } from './tisk.js';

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

// ---------- Urgentní objednávky (Jakub 17. 12.): Jakub a Vojta si píšou číslo, poznámku a odškrtnou hotové. ----------
const who = e => osoba(e); // profilovka místo jména
const normName = s => { const t = String(s || '').replace(/\s+/g, ''); return /^\d+$/.test(t) ? '#' + t : t; };

// Fulfilment 2.0 (18. 12.): urgentní objednávku jde rovnou poslat nové tiskárně přes API, s aktuálním obrazem a adresou.
const MGE_LABEL = { queued: 'Čeká na odeslání', sending: 'Odesílá se', validated: 'Zkontrolováno nanečisto', submitted: 'U nové tiskárny', needs_review: 'Tisk: ke kontrole' };
function printCell(u, ready, mge, on) {
  const key = normName(u.order_name).toLowerCase(), m = mge?.get(key), r = ready?.get(key);
  if (m) return `<span class="badge ${m.status === 'needs_review' ? 'bad' : 'info'}" title="${esc(m.error || '')}">${esc(m.shipped_at ? 'Předáno GLS' : MGE_LABEL[m.status] || m.status)}</span>`;
  if (!r || u.done) return '';
  const hardR = (r.reasons || []).filter(x => !(r.soft || []).includes(x)), blocked = r.unsupported || hardR.length;
  // Odesílá se jen jako várka ve Fulfilment 2.0 (Jakub 18. 12.); objednávky z tohoto seznamu jsou tam nahoře jako urgentní.
  return blocked ? `<a class="badge bad tisk-link" href="#/tisk" title="${esc(r.unsupported ? 'Rozměr 90×135 nová tiskárna nemá' : hardR.join(', '))}">${icon('printer', 14)}Nejde do tisku</a>`
    : `<a class="badge info tisk-link" href="#/tisk" title="Odešle se ve várce ve Fulfilment 2.0 (urgentní nahoře, expres)">${icon('printer', 14)}Ve várce · urgentní</a>`;
}

function urgentRow(u, byName, ready, mge, on) {
  const o = byName.get(normName(u.order_name).toLowerCase()), b = o && bucket(o);
  const meta = [`přidal ${who(u.created_by)} ${dateShort(Date.parse(u.created_at))}`]
    .concat(u.done && u.done_by ? [`hotovo ${who(u.done_by)} ${dateShort(Date.parse(u.done_at))}`] : [])
    .concat(u.updated_by !== u.created_by || u.updated_at !== u.created_at ? [`naposledy ${who(u.updated_by)} ${esc(ago(Date.parse(u.updated_at)))}`] : []);
  return `<li class="urg ${u.done ? 'is-done' : ''}" data-el="urgent-${u.id}">
    <label class="check" title="${u.done ? 'Vrátit mezi nehotové' : 'Označit jako hotové'}"><input type="checkbox" data-change="urg-done" data-arg="${u.id}" data-k="urg-done-${u.id}" ${u.done ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span class="sr">Hotovo</span></label>
    <span class="urg-order">${o ? `<a href="#/objednavky/${esc(o.id)}"><b>${esc(u.order_name)}</b></a>` : `<b>${esc(u.order_name)}</b>`}
      ${o ? `<span class="urg-st">${statusCell(o, b)}</span>` : ''}${o?.customer ? `<span class="muted small trunc">${esc(o.customer)}</span>` : ''}</span>
    <span class="urg-note"><textarea class="input" rows="1" data-change="urg-note" data-arg="${u.id}" data-k="urg-note-${u.id}" maxlength="2000" placeholder="Poznámka…" aria-label="Poznámka k ${esc(u.order_name)}">${esc(u.note)}</textarea>
      <span class="muted tiny">${meta.join(' · ')}</span></span>
    <span class="urg-print">${printCell(u, ready, mge, on)}</span>
    <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="urg-del" data-arg="${u.id}" data-name="${esc(u.order_name)}" aria-label="Smazat ${esc(u.order_name)}" title="Smazat">${icon('trash', 16)}</button>
  </li>`;
}

// Maily, u kterých Tužka napsala HOŘÍ (23. 12.). Zmizí samy, jakmile je někdo vyřídí v Inboxu.
const urgentMails = () => (data.urgentMails ? use('gls-mails', () => data.urgentMails()).data : null) || [];
function mailsCard() {
  const rows = urgentMails();
  if (!rows.length) return '';
  return `<section class="card" data-el="urgentni-maily"><h2>Z mailů</h2><ul class="urg-mails">${rows.map(m => `<li data-el="urgent-mail-${esc(m.id)}"><a href="#/inbox/${esc(m.id)}">
      <b>${esc(m.todo)}</b><span class="muted small">${[m.order_name, m.name || m.email, ago(Date.parse(m.at))].filter(Boolean).map(esc).join(' · ')}</span></a></li>`).join('')}</ul></section>`;
}

function urgentPage(head) {
  const r = use('gls-urgent', () => data.urgentList());
  const board = data.glsBoard ? use('gls', () => data.glsBoard()).data : null;
  const byName = new Map((board?.rows || []).map(x => [String(x.name || '').toLowerCase(), x]));
  const rd = data.mgeReady ? use('mge-ready', () => data.mgeReady()).data : null, ov = data.mgeOverview ? use('mge-overview', () => data.mgeOverview(21)).data : null;
  const ready = rd ? new Map(rd.map(x => [String(x.name || '').toLowerCase(), x])) : null;
  const on = !!ov?.config?.enabled;
  const mge = ov ? new Map((ov.orders || []).filter(x => x.status !== 'cancelled').map(x => [String(x.name || '').toLowerCase(), x])) : null;
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page gls">${head(r.status === 'error' ? (off ? 'Urgentní objednávky ještě nejsou zapnuté v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  }
  const all = r.data, open = all.filter(u => !u.done), done = all.filter(u => u.done), f = st();
  const lede = open.length ? `<b>${count(open.length, 'urgentní objednávka čeká', 'urgentní objednávky čekají', 'urgentních objednávek čeká')}</b>${done.length ? ` · ${num(done.length)} hotovo` : ''}. <span class="muted">Sdílené pro celý tým.</span>` : 'Žádná urgentní objednávka nečeká.';
  const mn = urgentMails().length;
  return `<div class="page gls">${head(mn ? `<b>Z mailů hoří ${num(mn)}</b>. ${lede}` : lede)}
    ${mailsCard()}
    <section class="card" data-el="urgentni">
      <form class="urg-new" data-submit="urg-add" data-el="urgent-novy">
        <input class="input urg-in-order" name="order" data-k="urg-new-order" value="${esc(f.uo || '')}" placeholder="Číslo, např. 1234" aria-label="Číslo objednávky" autocomplete="off" maxlength="40" ${f.busy ? 'disabled' : ''}>
        <input class="input grow" name="note" data-k="urg-new-note" value="${esc(f.un || '')}" placeholder="Poznámka (co je potřeba, komu volat…)" aria-label="Poznámka" autocomplete="off" maxlength="2000" ${f.busy ? 'disabled' : ''}>
        <button class="btn btn-primary" ${f.busy ? 'disabled' : ''}>${icon('plus', 18)}Přidat</button>
      </form>
      ${open.length ? `<ul class="urg-list">${open.map(u => urgentRow(u, byName, ready, mge, on)).join('')}</ul>` : `<p class="muted gls-none">Nic urgentního. Přidejte číslo objednávky nahoře.</p>`}
      ${done.length ? `<details class="done-list"${f.uOpen ? ' open' : ''}><summary data-act="urg-done-toggle">${icon('chevR', 16)}Hotové (${done.length})</summary><ul class="urg-list">${done.map(u => urgentRow(u, byName, ready, mge, on)).join('')}</ul></details>` : ''}
      <p class="muted small gls-foot">Poznámka se uloží, když kliknete mimo pole. Stav u GLS se doplní sám, pokud objednávka už byla předaná do tisku.</p>
    </section></div>`;
}

async function urgSave(args, ok) {
  try { await data.urgentSave(...args); if (ok) toast(ok); }
  catch (e) { toast(e?.message || 'Uložení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
  reload('gls-urgent');
}

function render() {
  const f0 = st(), un = (peek('gls-urgent') || []).filter(u => !u.done).length + urgentMails().length;
  const head = lede => `<header class="page-head"><div class="titles"><h1>GLS</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Zobrazení">${[['zasilky', 'Zásilky'], ['urgent', 'Urgentní']].map(([k, l]) => `<button type="button" aria-pressed="${f0.v === k}" data-act="gls-v" data-arg="${k}" data-el="gls-${k}">${l}${k === 'urgent' && un ? ` <span class="badge bad">${un}</span>` : ''}</button>`).join('')}</div>
    <button type="button" class="btn" data-act="gls-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  if (f0.v === 'urgent' && data.urgentList) return urgentPage(head);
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

export default {
  title: () => 'GLS',
  render,
  input: { 'gls-q': el => { st().q = el.value; set({}); } },
  act: {
    'gls-reload': () => { reload('gls'); reload('gls-urgent'); reload('gls-mails'); },
    'gls-open': el => { openGls(el.dataset.arg, el.dataset.n, !!el.dataset.alt); },
    'gls-b': el => { st().b = el.dataset.arg; set({}); },
    'gls-v': el => { st().v = el.dataset.arg; set({}); },
    'urg-add': async form => {
      const f = st(), order = form.order.value.trim(), note = form.note.value.trim();
      if (!order) { form.order.focus(); return toast('Doplňte číslo objednávky.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
      f.busy = true; f.uo = order; f.un = note; set({});
      try { await data.urgentSave(null, order, note, false); f.uo = ''; f.un = ''; toast('Přidáno mezi urgentní'); }
      catch (e) { toast(e?.message || 'Uložení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
      f.busy = false; reload('gls-urgent');
      queueMicrotask(() => document.querySelector('[data-k="urg-new-order"]')?.focus());
    },
    'urg-print': async el => {
      if (!await confirm({ title: `Odeslat ${el.dataset.name} do tisku?`, body: 'Pošle se nové tiskárně přes API s aktuálním obrazem a adresou (domluvené změny už musí být hotové). Potom už nejde nic změnit, jen zrušit, dokud to tiskárna dovolí.', ok: 'Odeslat do tisku' })) return;
      sendUrgent(el.dataset.arg, el.dataset.name);
    },
    'urg-done-toggle': () => { const f = st(); f.uOpen = !f.uOpen; set({}); },
    'urg-done': el => urgSave([el.dataset.arg, null, null, el.checked], el.checked ? 'Označeno jako hotové' : 'Vráceno mezi nehotové'),
    'urg-note': el => urgSave([el.dataset.arg, null, el.value, null], 'Poznámka uložena'),
    'urg-del': async el => {
      if (!await confirm({ title: `Smazat ${el.dataset.name} z urgentních?`, body: 'Řádek zmizí pro celý tým. Pokud je jen vyřízený, stačí ho odškrtnout.', ok: 'Smazat', tone: 'danger' })) return;
      urgSave([el.dataset.arg, null, null, null, true], `Smazáno: ${el.dataset.name}`);
    },
  },
};
