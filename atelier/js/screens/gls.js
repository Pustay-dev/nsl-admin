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
  ['vazne', 'Vázne'], ['all', 'Vše'], ['bez', 'Bez GLS čísla'], ['ceka', 'GLS zatím nehlásí'], ['cesta', 'Na cestě'], ['problem', 'Problém'], ['doruceno', 'Doručeno'],
];
const bucket = x => {
  if (!x.numbers?.length) return 'bez';
  if (x.status === 'DELIVERED' || x.delivered_at) return 'doruceno';
  if (TROUBLE.has(x.status)) return 'problem';
  if (MOVING.has(x.status) || x.in_transit_at) return 'cesta';
  return 'ceka';
};
// Proč zásilka vázne, česky a s počtem dní. Prázdné = všechno běží. Počty dní jsou odhad, mění se tady.
// Déle než `stare` dní bez čísla = nejspíš dávno dorazily, jen k nim číslo nikdy nepřišlo: zůstávají v seznamu, ale až na konci.
const DNI = { bez: 5, ceka: 4, cesta: 4, stare: 21 };
const dnu = t => (t ? Math.max(0, daysAgo(Date.parse(t))) : 0), dny = n => count(n, 'den', 'dny', 'dní');
const PROC = { ATTEMPTED_DELIVERY: 'Kurýr nikoho nezastihl', DELAYED: 'GLS hlásí zpoždění', FAILURE: 'GLS balík nedokázalo doručit', NOT_DELIVERED: 'Nedoručeno', CANCELED: 'Zásilka je u GLS zrušená', LABEL_VOIDED: 'Štítek GLS byl zrušen' };
const vazne = x => { const p = proc(x); return p && !p.slabe ? p : null; };
function proc(x) {
  const b = bucket(x), kdy = x.event_at ? ' ' + dateShort(Date.parse(x.event_at)) : '';
  if (b === 'problem') return { v: 0, proc: (PROC[x.status] || 'Problém') + kdy, delat: 'Podívejte se na stav u GLS a ozvěte se zákazníkovi.' };
  if (b === 'doruceno') return x.items_no_gls && dnu(x.gls_at) >= DNI.bez ? { v: 2, proc: `Doručeno, ale ${x.items_no_gls} ks nemá číslo GLS`, delat: 'Zeptejte se tiskárny na zbytek objednávky.' } : null;
  if (x.hold) return { v: 1, proc: 'Objednávka je pozastavená', delat: 'Zjistěte proč, než balík odejde nebo se vrátí.' };
  if (b === 'bez') { const d = dnu(x.submitted_at); return d >= DNI.bez ? { v: d > DNI.stare ? 4 : 1, proc: `${dny(d)} od předání do tisku a pořád bez čísla GLS`, delat: 'Zeptejte se tiskárny, jestli balík odešel.' } : null; }
  if (b === 'cesta') { const d = dnu(x.event_at || x.in_transit_at); return d >= DNI.cesta ? { v: 1, proc: `${dny(d)} bez pohybu`, delat: 'Ověřte stav přímo u GLS, klikněte na číslo.' } : null; }
  const d = dnu(x.gls_at || x.submitted_at); // u českých zásilek Shopify často nedostane nic, i když balík dorazil: ukázat ano, ale mezi váznoucí nepočítat
  return d >= DNI.ceka ? { v: 3, slabe: true, proc: `Číslo má ${dny(d)}, ale GLS o balíku nic nehlásí`, delat: 'Ověřte stav přímo u GLS, klikněte na číslo.' } : null;
}
// Pro Práci: balíky, které opravdu váznou (ne ty dávno staré bez čísla) a nikdo je ještě nezapsal do Hoří.
export function kReseni(rows, zapsane) {
  const zna = new Set((zapsane || []).map(u => normName(u.order_name).toLowerCase()));
  return (rows || []).filter(x => x.name && !zna.has(String(x.name).toLowerCase())).map(x => ({ x, p: vazne(x) })).filter(y => y.p && y.p.v <= 1).sort((a, b) => a.p.v - b.p.v);
}
export const sledovani = x => (x.numbers?.length ? glsUrl(x.numbers, x.country, cleanZip(x.zip_now || x.zip)) : '');
const TONE = { bez: 'warn', ceka: 'neutral', cesta: 'info', problem: 'bad', doruceno: 'ok' };
const st = () => (ui.f.gls ||= { b: '', q: '', v: 'zasilky', kolik: 60 });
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
  const b = bucket(x), d = x.submitted_at ? daysAgo(Date.parse(x.submitted_at)) : null, pr = proc(x);
  const late = b === 'bez' && d >= DNI.bez;
  const zip = cleanZip(x.zip), zipNow = cleanZip(x.zip_now);
  const nums = (x.numbers || []).map(n => `<a class="gls-num tnum" href="${esc(glsUrl([n], x.country, zip))}" target="_blank" rel="noopener" data-act="gls-open" data-arg="${esc(x.id)}" data-n="${esc(n)}" title="Živý stav u GLS${zip ? ' (PSČ ' + esc(zip) + ')' : ''}">${esc(n)}</a>`).join(' ')
    + (zip && zipNow && zip !== zipNow ? ` <a class="muted small" href="${esc(glsUrl(x.numbers, x.country, zipNow))}" target="_blank" rel="noopener" data-act="gls-open" data-arg="${esc(x.id)}" data-alt="1" title="Adresa se měnila: původní PSČ ${esc(zip)}, nové ${esc(zipNow)}">nové PSČ</a>` : '');
  const odhad = b !== 'doruceno' && x.estimated_at ? `<span class="muted small gls-when">doručení asi ${esc(dateShort(Date.parse(x.estimated_at)))}</span>` : '';
  return `<tr data-el="gls-radek"${x.numbers?.length ? ` class="click" data-act="gls-open" data-arg="${esc(x.id)}" title="Otevřít živý stav u GLS"` : ''}>
    <td><a href="#/objednavky/${esc(x.id)}" data-k="gls-o-${esc(x.id)}"><b>${esc(x.name || 'bez čísla')}</b></a>${x.hold ? ' <span class="badge bad" title="Objednávka je pozastavená">Pozastaveno</span>' : ''}</td>
    <td class="gls-stav">${statusCell(x, b)}${odhad}${pr ? `<div class="gls-proc"><b>${esc(pr.proc)}</b><span class="muted small">${esc(pr.delat)}</span>${b === 'problem' && x.message ? `<span class="muted small">GLS: ${esc(x.message)}</span>` : ''}</div>` : ''}</td>
    <td class="gls-cisla">${nums || '<span class="muted dash">—</span>'}${x.numbers?.length && x.items_no_gls ? `<span class="muted small" title="Část kusů ještě nemá GLS číslo"> + ${x.items_no_gls}${NB}ks bez čísla</span>` : ''}</td>
    <td class="gls-cust"><span class="trunc">${esc(x.customer || '')}</span><span class="muted small">${esc([x.city, x.country].filter(Boolean).join(', '))}</span></td>
    <td>${x.submitted_at ? `${esc(dateShort(Date.parse(x.submitted_at)))} <span class="muted small ${late ? 'gls-late' : ''}">${d === 0 ? 'dnes' : d === 1 ? 'včera' : 'před ' + count(d, 'dnem', 'dny', 'dny')}</span>` : '<span class="muted dash">—</span>'}</td>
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
    : `<a class="badge info tisk-link" href="#/tisk" title="Odešle se ve várce v Tisku">${icon('printer', 14)}Ve várce · urgentní</a>`;
}

const isProblem = u => !!(u.outcome || u.gls_number);
const outcomeSelect = (attrs, val) => `<select class="input urg-out" ${attrs} aria-label="Jak to dopadne">${Object.entries(OUTCOME).map(([k, l]) => `<option value="${k}" ${k === (val || 'resime') ? 'selected' : ''}>${l}</option>`).join('')}</select>`;

function problemRow(u, byName) {
  const f = st(), o = byName.get(normName(u.order_name).toLowerCase()), nums = u.gls_number ? [u.gls_number] : o?.numbers || [];
  const label = u.order_name.startsWith('GLS') ? 'Bez objednávky' : u.order_name;
  return `<li class="urg ${u.done ? 'is-done' : ''}">
    <label class="check" title="Vyřešeno"><input type="checkbox" data-change="urg-done" data-arg="${u.id}" data-k="urg-done-${u.id}" ${u.done ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span class="sr">Vyřešeno</span></label>
    <span class="urg-order">${o ? `<a href="#/objednavky/${esc(o.id)}"><b>${esc(label)}</b></a>` : `<b>${esc(label)}</b>`}
      ${nums.map(n => `<a class="gls-num tnum" href="${esc(glsUrl([n], o?.country, cleanZip(o?.zip)))}" target="_blank" rel="noopener">${esc(n)}</a>`).join(' ')}
      ${o ? `<span class="urg-st">${statusCell(o, bucket(o))}</span>` : ''}</span>
    <span class="urg-note"><textarea class="input" rows="${Math.min(8, Math.max(1, Math.ceil(String(f.nd?.[u.id] ?? u.note ?? '').length / 38)))}" data-change="urg-note" data-input="urg-pise" data-arg="${u.id}" data-k="urg-note-${u.id}" maxlength="2000" aria-label="Problém ${esc(label)}">${esc(f.nd?.[u.id] ?? u.note)}</textarea>${f.nerr?.[u.id] ? `<span class="small gls-neulozeno">Neuloženo. <button type="button" class="btn btn-sm" data-act="urg-note-znovu" data-arg="${u.id}">Uložit znovu</button></span>` : ''}</span>
    <span class="urg-print">${outcomeSelect(`data-change="urg-out" data-arg="${u.id}" data-k="urg-out-${u.id}"`, u.outcome)}</span>
    <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="urg-del" data-arg="${u.id}" data-name="${esc(label)}" aria-label="Smazat ${esc(label)}">${icon('trash', 16)}</button>
  </li>`;
}

const sit = e => (e?.code === 'UNSURE' ? 'Spojení vypadlo, nevíme, jestli se to uložilo. Podívejte se na řádek.' : 'Neuloženo. ' + (e?.message || 'Server vrátil chybu.'));
const nacteni = r => `<p class="muted">${esc(r.error?.message || 'Server vrátil chybu.')}</p><p class="gls-dalsi is-l"><button type="button" class="btn" data-act="gls-reload">${icon('refresh', 18)}Načíst znovu</button></p>`;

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
  if (!r.data) return `<div class="page gls">${head(r.status === 'error' ? 'Nepodařilo se načíst.' : 'Načítám…')}<section class="card">${r.status === 'error' ? nacteni(r) : '<div class="skeleton sk-block"></div>'}</section></div>`;
  const board = data.glsBoard ? use('gls', () => data.glsBoard()).data : null;
  const byName = new Map((board?.rows || []).map(x => [String(x.name || '').toLowerCase(), x]));
  const all = r.data.filter(isProblem), open = all.filter(u => !u.done), done = all.filter(u => u.done), f = st();
  const known = new Set(r.data.map(u => normName(u.order_name).toLowerCase()));
  const hints = (board?.rows || []).filter(x => x.name && !known.has(String(x.name || '').toLowerCase())
    && vazne(x)).sort((a, b) => vazne(a).v - vazne(b).v);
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
      ${hints.length ? `<details class="done-list"${f.hOpen ? ' open' : ''}><summary data-act="urg-toggle" data-arg="hOpen">${icon('chevR', 16)}Možné problémy podle dat (${hints.length})</summary><ul class="urg-list">${hints.map(x => `<li class="urg-hint"><a href="#/objednavky/${esc(x.id)}"><b>${esc(x.name)}</b></a> <span class="muted small trunc">${esc(x.customer || '')}</span> <span class="gls-hint-p">${esc(vazne(x).proc)}</span><button type="button" class="btn btn-sm" data-act="urg-hint" data-arg="${esc(x.name)}">Zapsat</button></li>`).join('')}</ul></details>` : ''}
      ${done.length ? `<details class="done-list"${f.uOpen ? ' open' : ''}><summary data-act="urg-toggle" data-arg="uOpen">${icon('chevR', 16)}Vyřešené (${done.length})</summary><ul class="urg-list">${done.map(u => problemRow(u, byName)).join('')}</ul></details>` : ''}
      <details class="done-list"${f.rOpen ? ' open' : ''}><summary data-act="urg-toggle" data-arg="rOpen">${icon('chevR', 16)}Pravidlo: balík nedorazil</summary><ol class="urg-rule">${RULE.map(x => `<li>${x}</li>`).join('')}</ol></details>
    </section></div>`;
}

async function urgSave(run, ok, zpet) {
  let dobre = false;
  try { await run(); dobre = true; if (ok) toast(ok); }
  catch (e) { zpet?.(); toast(sit(e), { tone: 'warn', ico: 'alert', ms: 7000 }); }
  reload('gls-urgent');
  return dobre;
}
// Rozepsaná poznámka se drží zvlášť, dokud ji server nepotvrdí: výpadek ani obnovení dat ji nesmí smazat.
async function ulozPozn(id) {
  const f = st(), text = f.nd?.[id]; if (text == null) return;
  const ok = await urgSave(() => data.urgentSave(id, null, text, null), 'Uloženo');
  (f.nerr ||= {})[id] = !ok;
  if (ok) { const u = (peek('gls-urgent') || []).find(x => String(x.id) === String(id)); if (u) u.note = text; if (f.nd[id] === text) delete f.nd[id]; }
  set({});
}

function render() {
  const f0 = st(), un = (peek('gls-urgent') || []).filter(u => !u.done && isProblem(u)).length;
  const head = lede => `<header class="page-head"><div class="titles"><h1>Zásilky</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Zobrazení">${[['zasilky', 'Zásilky'], ['problemy', 'Problémy']].map(([k, l]) => `<button type="button" aria-pressed="${f0.v === k}" data-act="gls-v" data-arg="${k}" data-el="gls-${k}">${l}${k === 'problemy' && un ? ` <span class="badge bad">${un}</span>` : ''}</button>`).join('')}</div>
    <button type="button" class="btn" data-act="gls-reload" data-k="gls-reload" ${f0.nacita ? 'disabled' : ''}>${icon('refresh', 18)}${f0.nacita ? 'Obnovuji…' : 'Obnovit'}</button></div></header>`;
  if (f0.v === 'problemy' && data.urgentList) return problemPage(head);
  if (!data.glsBoard) return `<div class="page">${head('Stav zásilek podle GLS čísel.')}${empty({ title: 'GLS ukazuje jen živá data', text: 'Otevřete admin na admin.pustay.cz/atelier/ a přihlaste se.' })}</div>`;
  const r = use('gls', () => data.glsBoard());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page gls">${head(r.status === 'error' ? (off ? 'Ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}<section class="card">${r.status === 'error' ? nacteni(r) : '<div class="skeleton sk-block"></div>'}</section></div>`;
  }
  const all = r.data.rows || [], f = st();
  byId = new Map(all.map(x => [String(x.id), x]));
  const q = f.q.trim().toLowerCase();
  const n = Object.fromEntries(BUCKETS.map(([k]) => [k, 0]));
  for (const x of all) { n[bucket(x)]++; n.all++; }
  n.vazne = all.filter(vazne).length;
  // Otevře se rovnou to, co vázne; hledání prochází všechno, ať se nestane „nenašlo se“ kvůli filtru.
  const vb = f.b || (n.vazne ? 'vazne' : 'all'), hleda = x => `${x.name} ${x.customer} ${x.city} ${(x.numbers || []).join(' ')}`.toLowerCase().includes(q);
  let rows = all.filter(x => (q || vb === 'all' || (vb === 'vazne' ? vazne(x) : bucket(x) === vb)) && (!q || hleda(x)));
  if (vb === 'vazne' && !q) rows = rows.sort((a, b) => vazne(a).v - vazne(b).v || Date.parse(a.submitted_at || 0) - Date.parse(b.submitted_at || 0));
  const cast = rows.slice(0, f.kolik);
  const checked = r.data.checked_at ? `Stav od GLS ${esc(ago(Date.parse(r.data.checked_at)))}.` : 'Stav od GLS se ještě nenačetl.';
  const lede = `${n.vazne ? `<b>${count(n.vazne, 'zásilka vázne', 'zásilky váznou', 'zásilek vázne')}</b>` : 'Nic nevázne'} z ${num(n.all)} předaných, <b>${num(n.doruceno)}</b> doručeno. <span class="muted">${checked}</span>`;
  return `<div class="page gls">${head(lede)}
    <section class="card" data-el="gls-seznam">
      <div class="gls-tools">
        <div class="seg" role="group" aria-label="Stav zásilky">${BUCKETS.map(([k, l]) => `<button type="button" aria-pressed="${!q && vb === k}" data-act="gls-b" data-arg="${k}" data-k="gls-b-${k}">${l} ${k === 'vazne' && n[k] ? `<span class="badge bad">${num(n[k])}</span>` : `<span class="muted">${num(n[k])}</span>`}</button>`).join('')}</div>
        <label class="search"><span class="sr">Hledat</span>${icon('search', 18)}<input class="input" data-search data-input="gls-q" data-k="gls-q" value="${esc(f.q)}" placeholder="Objednávka, jméno, město, GLS číslo…" autocomplete="off"></label>
      </div>
      ${rows.length ? `<div class="table-wrap"><table class="table gls-table">
        <thead><tr><th>Objednávka</th><th>Stav a proč</th><th>GLS číslo</th><th>Zákazník</th><th>Předáno do tisku</th></tr></thead>
        <tbody>${cast.map(row).join('')}</tbody></table></div>${rows.length > cast.length ? `<p class="gls-dalsi"><button type="button" class="btn" data-act="gls-dalsi">Zobrazit dalších ${num(Math.min(100, rows.length - cast.length))} z ${num(rows.length - cast.length)}</button></p>` : ''}` : `<p class="muted gls-none">${!all.length ? 'Zatím tu nic není.' : q ? 'Nic takového mezi předanými zásilkami není. Zobrazuje se posledních 60 dní.' : vb === 'vazne' ? 'Nic nevázne.' : 'V tomhle stavu teď nic není.'}</p>`}
      <details class="vysv gls-vysv"><summary>Co znamená vázne</summary><p>GLS hlásí potíž, ${dny(DNI.bez)} od předání chybí číslo GLS, ${dny(DNI.cesta)} se balík nehnul, objednávka je pozastavená nebo kus nemá číslo.</p><p>„GLS zatím nehlásí“: číslo máme, ale zprávu od GLS ještě ne. U českých zásilek je to běžné, skutečný stav ukáže klik na číslo.</p></details>
    </section></div>`;
}

// Rozepsaný formulář přežije překreslení.
document.addEventListener('input', e => { const k = { 'urg-new-order': 'uo', 'urg-new-gls': 'ug', 'urg-new-note': 'un', 'urg-new-out': 'ux' }[e.target.dataset?.k]; if (k) st()[k] = e.target.value; });

export default {
  title: () => 'Zásilky',
  render,
  input: { 'gls-q': el => { const f = st(); f.q = el.value; f.kolik = 60; set({}); }, 'urg-pise': el => { (st().nd ||= {})[el.dataset.arg] = el.value; } },
  act: {
    'gls-reload': async () => {
      const f = st(); if (f.nacita) return;
      f.nacita = true; reload('gls');
      const r = use('gls', () => data.glsBoard());
      for (let i = 0; r.busy && i < 300; i++) await new Promise(z => setTimeout(z, 100));
      f.nacita = false; set({});
      if (r.busy || r.error) toast('Obnovit se nepovedlo. ' + (r.error?.message || 'Server neodpověděl.'), { tone: 'warn', ico: 'alert', ms: 7000 }); else toast('Stav obnoven', { ico: 'refresh', ms: 2200 });
    },
    'gls-dalsi': () => { st().kolik += 100; set({}); },
    'gls-open': el => { openGls(el.dataset.arg, el.dataset.n, !!el.dataset.alt); },
    'gls-b': el => { const f = st(); f.b = el.dataset.arg; f.q = ''; f.kolik = 60; set({}); },
    'gls-v': el => { st().v = el.dataset.arg; set({}); },
    'urg-add': async form => {
      const f = st(), note = form.note.value.trim(), outcome = form.outcome.value;
      if (f.busy) return;
      let order = normName(form.order.value), gls = form.gls.value.replace(/\s+/g, '');
      if (!order && !gls) { form.order.focus(); return toast('Doplňte číslo objednávky nebo GLS.', { tone: 'warn', ico: 'alert' }); }
      // Druhé číslo doplníme z GLS přehledu, když ho známe.
      const rows = peek('gls')?.rows || [];
      if (!order) order = rows.find(x => (x.numbers || []).includes(gls))?.name || 'GLS' + gls;
      if (!gls) gls = rows.find(x => x.name === order)?.numbers?.[0] || '';
      f.busy = true; set({});
      // Zápis má dva kroky. Když něco spadne, další pokus dopíše ten samý řádek (f.uid), nezaloží druhý.
      await urgSave(async () => {
        if (f.uid?.order !== order) f.uid = null;
        try { if (!f.uid) f.uid = { order, id: (await data.urgentSave(null, order, note, false)).id }; else await data.urgentSave(f.uid.id, order, note, false); }
        catch (e) { if (e?.code === 'UNSURE' && !f.uid) { const x = (await data.urgentList().catch(() => [])).find(u => !u.done && u.order_name === order && u.note === note && !isProblem(u)); if (x) f.uid = { order, id: x.id }; } throw e; }
        await data.urgentShip(f.uid.id, gls, outcome); f.uid = null; f.uo = f.ug = f.un = f.ux = '';
      }, 'Zapsáno, je i v Hoří');
      f.busy = false; set({});
    },
    'urg-hint': el => { const f = st(), x = (peek('gls')?.rows || []).find(r => r.name === el.dataset.arg); f.uo = el.dataset.arg; f.ug = x?.numbers?.[0] || ''; set({}); queueMicrotask(() => { const i = document.querySelector('[data-k="urg-new-note"]'); i?.scrollIntoView({ block: 'center' }); i?.focus(); }); },
    'urg-toggle': el => { st()[el.dataset.arg] = !st()[el.dataset.arg]; set({}); },
    'urg-done': el => { const on = el.checked; return urgSave(() => data.urgentSave(el.dataset.arg, null, null, on), on ? 'Vyřešeno' : 'Vráceno mezi otevřené', () => { el.checked = !on; }); },
    'urg-note': el => { (st().nd ||= {})[el.dataset.arg] = el.value; return ulozPozn(el.dataset.arg); },
    'urg-note-znovu': el => ulozPozn(el.dataset.arg),
    'urg-out': el => { const id = el.dataset.arg, bylo = (peek('gls-urgent') || []).find(u => String(u.id) === id)?.outcome || 'resime'; return urgSave(() => data.urgentShip(id, null, el.value), 'Uloženo', () => { el.value = bylo; }); },
    'urg-del': async el => {
      if (!await confirm({ title: `Smazat ${el.dataset.name}?`, body: 'Zmizí i z Hoří, pro celý tým. Pokud je jen vyřízené, stačí odškrtnout.', ok: 'Smazat', tone: 'danger' })) return;
      urgSave(() => data.urgentSave(el.dataset.arg, null, null, null, true), 'Smazáno');
    },
  },
};
