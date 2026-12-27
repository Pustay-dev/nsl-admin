// Fulfilment 2.0 (Jakub 18. 12.): tisk přes API nové tiskárny (MGE). Jednoduchý náhled: co je připravené,
// co je u tiskárny (stav + GLS z jejich API) a co potřebuje člověka. Nic se neodešle bez kliknutí.
// Zdroje: RPC admin_mge_ready / admin_mge_overview, akce přes Edge mge-handoff (check, run, sync, cancel).
// Pravidlo celé stránky: nic se neposílá dvakrát. Před odesláním se stav načte znovu, člověk potvrdí přesný seznam
// a po nejasné odpovědi se nejdřív ověřuje, co ve frontě opravdu je. Samo se neopakuje nic.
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
const SEL = 'atelier.tisk.vyber'; // výběr přežije i znovunačtení stránky (iPhone aplikaci na pozadí zavírá)
const nacti = () => { try { return JSON.parse(sessionStorage.getItem(SEL)) || {}; } catch { return {}; } };
const st = () => (ui.f.tisk ||= { v: 'ready', sel: nacti(), checks: {}, urg: {}, akce: {}, busy: '', q: '', qt: '', add: '', sort: 'added', dir: 1, kolik: 100, vysledek: null });
const vyber = (id, on) => { const f = st(); if (on) { f.sel[id] = true; if (f.vysledek?.tone === 'ok') f.vysledek = null; } else delete f.sel[id]; try { sessionStorage.setItem(SEL, JSON.stringify(f.sel)); } catch { /* soukromé okno */ } };
const MAX = 80; // víc jich databáze v jedné várce nevezme (MGE_TOO_MANY)
const rozmer = s => SIZE[s] || String(s || '?').replace('x', '×');
const glsUrl = (n, country) => (country === 'SK' ? 'https://gls-group.com/SK/sk/sledovanie-zasielok?match=' : 'https://gls-group.com/CZ/cs/sledovani-zasilek?match=') + encodeURIComponent(n);
const sizes = x => (x.sizes || []).map(s => `${s.qty > 1 ? s.qty + '× ' : ''}${rozmer(s.size)}`).join(', ');
const kusu = x => (x.sizes || []).reduce((n, s) => n + (Number(s.qty) || 1), 0);
// Přesný součet: kolik objednávek a obrazů a jakých rozměrů.
function soucet(rows) {
  const m = new Map(); for (const x of rows) for (const s of x.sizes || []) m.set(rozmer(s.size), (m.get(rozmer(s.size)) || 0) + (Number(s.qty) || 1));
  return { obrazy: rows.reduce((n, x) => n + kusu(x), 0), rozmery: [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n}× ${k}`).join(', '), expres: rows.filter(x => x.urgent).length };
}
const objednavek = n => count(n, 'objednávku', 'objednávky', 'objednávek'), obrazu = n => count(n, 'obraz', 'obrazy', 'obrazů');
// Adresa jen s číslem (#1697) nebo adresa, kterou nepotvrdil Google: hromadný výběr ji vynechá, člověk ji po ověření zaškrtne sám.
const isAddr = r => /^(chybí ulice|adresa k ověření)/.test(r);
const noStreet = x => (x.reasons || []).concat(x.soft || []).some(isAddr);
const hard = x => (x.reasons || []).filter(r => !(x.soft || []).includes(r));
const nejde = x => (x.unsupported ? 'rozměr 90×135 tiskárna nemá (max 80×120)' : hard(x).join(', ')); // prázdné = jde odeslat
// Expres hned po kliknutí: dokud se ukládá, platí to, co člověk zaškrtl.
const pripravene = () => { const f = st(); return (peek('mge-ready') || []).map(x => (x.id in f.urg ? { ...x, urgent: f.urg[x.id] } : x)); };
const vybrane = rows => { const f = st(); return rows.filter(x => f.sel[x.id] && !nejde(x)); };

// ---------- srozumitelné chyby ----------
const CHYBY = {
  MGE_EMPTY: 'Nic není vybrané.', MGE_TOO_MANY: `Najednou jde poslat nejvýš ${MAX} objednávek.`, MGE_ROW_MISSING: 'Tenhle řádek už neexistuje, seznam se právě obnovil.',
  MGE_SEND_IN_PROGRESS_WAIT: 'Právě se odesílá. Počkejte deset minut a podívejte se znovu.', MGE_HAS_ORDER_USE_CANCEL: 'Tiskárna už ji má, vrátit ji nejde. Musí se zrušit u tiskárny.',
  MGE_NOT_CANCELLABLE: 'Zrušit už nejde, objednávka je dál, než ukazoval seznam.',
};
const NEJISTE = /^(UNSURE|TIMEOUT|OFFLINE|SERVER_DOWN)$/; // výpadek spojení (kódy z api.js), ne odpověď serveru
const nejiste = e => !e?.code || NEJISTE.test(e.code); // bez kódu = spadlo něco u nás, ani tehdy nevíme
const naTisku = () => /^#\/tisk([/?]|$)/.test(location.hash);
const hlaska = (e, jinak) => {
  const k = String(e?.code || ''), m = String(e?.message || '');
  if (k === 'UNSURE') return 'Spojení vypadlo, nevíme, jestli se to provedlo. Než to zkusíte znovu, podívejte se na stav v seznamu.';
  if (/^MGE_STATUS_/.test(k)) return 'Mezitím se to změnilo (někdo to vyřídil, nebo se to právě odesílá). Seznam se obnovil.';
  if (/^Server to odmítl a neřekl/.test(m)) return `Server to odmítl, napište Jakubovi (${k}).`;
  return CHYBY[k] || m || jinak;
};
const chyba = (e, jinak) => toast(hlaska(e, jinak), { tone: 'warn', ico: 'alert', ms: 9000 });

// Co znamená řádek ke kontrole a co s ním. Známe jen důvody z databáze (mge_item_ready, mge_claim); všechno ostatní bereme jako nejasné.
const PRED = /^(položka neexistuje|položka zrušena|tiskový soubor se změnil|nezaplaceno|podržená|chybí tiskový soubor|neschválená kontrola|běží AI oprava|neúplná adresa|objednávka má novou položku|dotisk:)/;
const KOD = { MGE_SIZE_UNSUPPORTED_90x135: 'rozměr 90×135 tiskárna nemá', MGE_PHONE_MISSING: 'chybí telefon', MGE_ADDRESS_INCOMPLETE: 'neúplná adresa', MGE_IMAGE_RATIO_NOT_2_3: 'obraz nemá poměr stran 2:3', MGE_CONFIG_BRAND_MISSING: 'tiskárna ještě není nastavená' };
function rozbor(x) {
  const e = String(x.error || '');
  if (x.status !== 'needs_review') {
    const nejde = 'Znovu ji neposílejte. Zrušit už nejde, ozvěte se tiskárně a domluvte se, co s ní.';
    if (/^KONFLIKT/.test(e)) return { druh: 'konflikt', co: 'Tiskárna ji má, ale u nás se mezitím změnil obraz, kontrola nebo přišlo storno.', delat: x.can_cancel ? 'Zrušte ji u tiskárny. Pokud nejde o storno, opravte ji a pošlete znovu.' : nejde };
    if (/^GLS se nepropsalo/.test(e)) return { druh: 'gls', co: 'Balík je na cestě, jen se číslo GLS nezapsalo do Shopify.', delat: 'Netiskněte ji znovu. Napište Jakubovi, ať se číslo do Shopify doplní.' };
    return { druh: 'tiskarna', co: 'Tiskárna hlásí problém.', delat: x.can_cancel ? 'Podívejte se, co hlásí. Když je chyba u nás, zrušte ji u tiskárny, opravte a teprve pak pošlete znovu.' : nejde };
  }
  if (x.mge_order_id) return { druh: 'ma', co: `Tiskárna ji má pod číslem ${x.mge_order_id}, odpověď ale nebyla v pořádku.`, delat: 'Neposílejte ji jako novou. „Zkusit znovu“ pošle tu samou, druhá nevznikne.' };
  if (/^(už předáno tiskárně|existuje mail KvikTisku)/.test(e)) return { druh: 'uz', co: 'Zastaveno: podle našich záznamů už do tisku jednou šla.', delat: 'Neposílejte ji znovu, dokud neověříte, že ji nikdo netiskne.' };
  if (KOD[e] || PRED.test(e)) return { druh: 'pred', co: `Zastaveno před odesláním: ${KOD[e] || e}.`, delat: 'Tiskárna ji při tomhle pokusu nedostala. Otevřete objednávku, opravte ji a vraťte mezi připravené.' };
  return { druh: 'nejasne', co: 'Tiskárna neodpověděla jasně. Může ji mít, i když to tu nevidíme.', delat: '1. Klepněte na „Zkusit znovu“: pošle se ta samá objednávka, druhá u tiskárny nevznikne. 2. Když to nepomůže, ověřte u tiskárny, jestli ji má. Vraťte ji mezi připravené, jen když tam opravdu není.' };
}
export const keKontrole = x => x.status === 'needs_review' || (x.action_required && x.status !== 'cancelled' && !x.delivered_at);

// Pro Práci: co s objednávkou, na které se tisk zastavil. Tlačítka jsou stejná jako v seznamu, první je to doporučené.
export function kReseni(x) {
  const a = rozbor(x), znovu = ['tisk-requeue', 'Zkusit znovu'], vratit = ['tisk-drop', 'Vrátit mezi připravené'];
  return { ...a, deje: st().akce[x.id] || '', kroky: x.status === 'needs_review' ? (x.mge_order_id ? [znovu] : a.druh === 'pred' ? [vratit, znovu] : [znovu, vratit]) : x.status === 'submitted' && x.can_cancel && !x.shipped_at ? [['tisk-cancel', 'Zrušit u tiskárny']] : [] };
}

// ---------- vlastní okno: tlačítko začne platit až po chvilce, aby dvojklik nebo držený Enter nic neodeslal ----------
const okno = o => new Promise(ok => { const m = { ...o, od: Date.now(), jo: !o.overit, hotovo: ok }; st().okno = m; set({ modal: { type: 'custom', html: () => oknoHtml(m) } }); });
const oknoHtml = m => `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog tisk-okno" role="dialog" aria-modal="true" aria-labelledby="tisk-okno-t" data-layer tabindex="-1" data-autofocus data-el="${esc(m.el || 'tisk-okno')}">
    <h2 id="tisk-okno-t">${esc(m.title)}</h2><div class="body">${m.html}
    ${m.overit ? `<label class="check tisk-overit"><input type="checkbox" data-change="tisk-overeno" data-k="tisk-overeno" ${m.jo ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span>${esc(m.overit)}</span></label>` : ''}</div>
    <div class="foot"><button type="button" class="btn" data-act="modal-cancel">Zpět</button><button type="button" class="btn ${m.tone === 'danger' ? 'btn-danger' : 'btn-primary'}" data-act="tisk-ano" data-k="tisk-ano" ${m.jo ? '' : 'disabled'}>${esc(m.ok)}</button></div>
  </div>`;

function cutoffLine() {
  const now = Date.now();
  if (now > CUTOFF.CZ + 2 * 864e5) return ''; // po Vánocích už uzávěrky nic neříkají
  const part = c => {
    const left = CUTOFF[c] - now;
    if (left <= 0) return `<span class="badge bad">${c} po uzávěrce</span>`;
    const h = Math.floor(left / 3.6e6);
    return `<span class="badge ${h < 12 ? 'warn' : 'neutral'}">${c} do ${c === 'SK' ? '21. 12.' : '22. 12. 7:59'} · zbývá ${h >= 48 ? count(Math.floor(h / 24), 'den', 'dny', 'dní') : count(h, 'hodina', 'hodiny', 'hodin')}</span>`;
  };
  return `<span class="tisk-cutoff">${part('SK')} ${part('CZ')}</span>`;
}

// Štítek důvodu jako odkaz: psal -> Zprávy s poslední zprávou, úprava/obraz -> Kontrola várky s objednávkou.
function reasonBadge(x, r, tone) {
  const label = r === 'zákazník psal mail' ? 'Zákazník čeká na odpověď' : r;
  const href = /psal mail/.test(r) && x.mail_msg ? '#/inbox/' + x.mail_msg
    : /úprava od zákazníka|tiskový soubor|AI oprava|automat ručně|stav /.test(r) ? '#/varka?o=' + x.id
    : /adres|telefon|číslo domu|chybí ulice|hold|podržená/.test(r) ? '#/tisk?o=' + x.id : '';
  const title = href.startsWith('#/inbox') ? 'Otevřít poslední zprávu ve Zprávách' : href.startsWith('#/varka') ? 'Otevřít v Kontrole várky' : href ? 'Otevřít objednávku' : '';
  return href ? `<a class="badge ${tone} tisk-link" href="${esc(href)}" title="${esc(title)}">${esc(label)}</a>` : `<span class="badge ${tone}">${esc(label)}</span>`;
}

function readyRow(x, f) {
  const h = hard(x), blocked = !!nejde(x), sel = !!f.sel[x.id], chk = f.checks[x.id], id = esc(x.id), deje = f.akce[x.id];
  // Vybraná objednávka, která mezitím přestala jít odeslat, jde pořád odškrtnout.
  const tap = blocked ? '' : ` data-act="tisk-radek" data-arg="${id}"`;
  return `<tr data-el="tisk-pripraveno" class="${sel && !blocked ? 'is-sel' : ''}${x.picked ? ' is-picked' : ''}">
    <td><label class="check" title="${blocked ? esc(nejde(x)) : 'Vybrat'}"><input type="checkbox" data-change="tisk-sel" data-arg="${id}" data-k="tisk-sel-${id}" ${sel ? 'checked' : ''} ${blocked && !sel ? 'disabled' : ''}><span class="box">${icon('check', 14)}</span><span class="sr">Vybrat ${esc(x.name)}${blocked ? ', nejde odeslat: ' + esc(nejde(x)) : ''}</span></label></td>
    <td><a href="#/tisk?o=${id}" data-k="tisk-o-${id}"><b>${esc(x.name)}</b></a>${x.picked ? '<div class="muted tiny">přidáno ručně</div>' : ''}</td>
    <td><label class="check tisk-urg" title="Urgentní: nahoru a expresní výroba"><input type="checkbox" data-change="tisk-urg" data-arg="${id}" data-k="tisk-urg-${id}" ${x.urgent ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span class="tisk-urg-l" aria-hidden="true">Expres</span><span class="sr">Urgentní ${esc(x.name)}</span></label></td>
    <td class="gls-cust"${tap}><span class="trunc">${esc(x.customer || '')}</span><span class="muted small">${esc([x.city, x.country].filter(Boolean).join(', '))}</span></td>
    <td class="tisk-roz"${tap}>${esc(sizes(x))}</td>
    <td class="tisk-stav">${blocked ? (x.unsupported ? '<span class="badge bad" title="Rozměr 90×135 tiskárna nemá (max 80×120)">90×135 nemají</span> ' : '') + h.map(r => reasonBadge(x, r, 'bad')).join(' ')
      : (x.soft || []).length ? (x.soft || []).map(r => reasonBadge(x, r, 'warn')).join(' ') : '<span class="badge ok">Připraveno</span>'}
      ${x.mail === 'answered' && x.mail_msg ? `<div class="small"><a class="muted tisk-link" href="#/inbox/${esc(x.mail_msg)}" title="Zákazník psal, konverzace je vyřízená. Otevřít ve Zprávách">Psal, vyřešeno</a></div>` : ''}
      ${chk ? `<div class="small ${chk.ok ? 'muted' : 'tisk-err'}" role="status">${esc(chk.text)}</div>` : ''}</td>
    <td class="muted small" title="${x.picked ? 'Přidáno ručně' : 'Zaplaceno'}">${esc(dateShort(addedTs(x)))} <span class="tnum">${esc(time(addedTs(x)))}</span></td>
    <td class="tisk-acts"><button type="button" class="btn btn-sm tisk-nanecisto" data-act="tisk-check" data-arg="${id}" data-k="tisk-check-${id}" ${blocked || f.busy || chk?.bezi ? 'disabled' : ''} title="Zkontroluje u tiskárny nanečisto, nic se nevytiskne">Nanečisto</button>${x.picked ? `<button type="button" class="btn btn-sm btn-quiet" data-act="tisk-unpick" data-arg="${id}" data-name="${esc(x.name)}" ${deje ? 'disabled' : ''} title="Odebrat ze seznamu">${deje ? 'Odebírám…' : 'Odebrat'}</button>` : ''}</td>
  </tr>`;
}

const vazneFronta = x => x.status === 'queued' && Date.now() - Date.parse(x.created_at) > 15 * 6e4;
function queueRow(x) {
  const [lab, tone] = x.delivered_at ? ['Doručeno', 'ok'] : x.shipped_at ? ['Předáno GLS', 'ok'] : ST[x.status] || [x.status, 'neutral'];
  const country = (peek('mge-ready') || []).find(r => r.id === x.order)?.country;
  const kon = keKontrole(x), a = kon ? rozbor(x) : null, id = esc(x.id), deje = st().akce[x.id], n = `data-arg="${id}" data-name="${esc(x.name)}" ${deje ? 'disabled' : ''}`;
  const znovu = `<button type="button" class="btn btn-sm" data-act="tisk-requeue" data-k="tisk-requeue-${id}" ${n} title="Pošle úplně stejnou objednávku znovu. Tiskárna ji podruhé nevytvoří.">Zkusit znovu</button>`;
  const vratit = (cls = ' btn-quiet') => `<button type="button" class="btn btn-sm${cls}" data-act="tisk-drop" data-k="tisk-drop-${id}" ${n}>Vrátit mezi připravené</button>`;
  const zrusit = `<button type="button" class="btn btn-sm${kon ? '' : ' btn-quiet'}" data-act="tisk-cancel" data-k="tisk-cancel-${id}" ${n} title="Zruší objednávku u tiskárny. Pak jde opravit a poslat znovu.">Zrušit u tiskárny</button>`;
  return `<tr data-el="tisk-radek"${kon ? ' class="is-kon"' : ''}>
    <td><a href="#/tisk?o=${esc(x.order)}" data-k="tisk-o-${id}"><b>${esc(x.name)}</b></a>${x.reprint ? '<div class="muted tiny">dotisk</div>' : ''}</td>
    <td class="tisk-stav"><span class="badge ${kon ? 'bad' : tone}">${esc(kon && x.status !== 'needs_review' ? 'Vyřešit' : lab)}</span>${x.mge_status && x.status === 'submitted' && !x.shipped_at ? ` <span class="muted small">${esc(x.mge_status)}</span>` : ''}
      ${a ? `<p class="tisk-co">${esc(a.co)}</p><p class="tisk-delat">${esc(a.delat)}</p>${x.error && !a.co.includes(x.error) ? `<p class="muted small tisk-kod">Záznam: ${esc(x.error)}</p>` : ''}`
      : vazneFronta(x) ? `<div class="small tisk-err">Zařazená ${esc(ago(Date.parse(x.created_at)))} a pořád neodešla. Znovu ji nepřidávejte. Když se do hodiny nehne, napište Jakubovi.${x.error ? ' Poslední odpověď: ' + esc(x.error) : ''}</div>`
      : x.error ? `<div class="small tisk-err">${esc(x.error)}</div>` : ''}</td>
    <td>${x.tracking_number ? `<a class="gls-num tnum" href="${esc(x.tracking_url || glsUrl(x.tracking_number, country))}" target="_blank" rel="noopener">${esc(x.tracking_number)}</a>` : '<span class="muted dash">—</span>'}</td>
    <td class="muted small">${x.submitted_at ? esc(dateShort(Date.parse(x.submitted_at))) : esc(ago(Date.parse(x.created_at)))}</td>
    <td class="tisk-acts">${deje ? `<span class="muted small" role="status">${esc(deje)}</span>` : ''}${x.status === 'needs_review' ? (x.mge_order_id ? znovu : a.druh === 'pred' ? vratit('') + znovu : znovu + vratit())
      : x.status === 'submitted' && x.can_cancel && !x.shipped_at ? zrusit
      : x.status === 'validated' ? vratit() : ''}</td>
  </tr>`;
}

// Odesílání je zamčené, dokud tiskárna není v databázi zapnutá (klíč + ranní test).
const mgeOn = () => !!peek('mge-overview')?.config?.enabled;
const OFF_TIP = 'Odesílání do tiskárny je teď vypnuté';
const offGuard = () => { if (mgeOn()) return false; toast(OFF_TIP + '.', { tone: 'warn', ico: 'alert' }); return true; };

function groups(rows, f) {
  const urg = rows.filter(x => x.urgent), rest = rows.filter(x => !x.urgent);
  const sep = (t, n) => `<tr class="tisk-sep"><td colspan="8"><span>${t} <span class="muted">${num(n)}</span></span></td></tr>`;
  return (urg.length ? sep('Urgentní · expres', urg.length) + urg.map(x => readyRow(x, f)).join('') + (rest.length ? sep('Ostatní', rest.length) : '') : '')
    + rest.map(x => readyRow(x, f)).join('');
}

// Řazení (Jakub 19. 12.): podle čísla objednávky nebo času přidání do várky, šipka v hlavičce mění směr. Urgentní zůstávají nahoře.
const addedTs = x => Date.parse(x.added_at || x.paid_at) || 0;
const sortRows = (rows, f) => [...rows].sort((a, b) => f.dir * (f.sort === 'num' ? (a.num || 0) - (b.num || 0) || addedTs(a) - addedTs(b) : addedTs(a) - addedTs(b) || (a.num || 0) - (b.num || 0)));
const sortBtn = (f, k, label, m = '') => {
  const on = f.sort === k;
  return `<button type="button" class="th-sort${on ? ' is-on' : ''}" data-act="tisk-sort" data-arg="${k}" data-k="tisk-sort${m}-${k}" title="${on ? `Řazeno ${f.dir > 0 ? 'vzestupně' : 'sestupně'}, kliknutím otočit` : `Seřadit podle: ${label.toLowerCase()}`}">${label}<span class="th-arrow" aria-hidden="true">${icon(on ? (f.dir > 0 ? 'arrowU' : 'arrowD') : 'arrowUD', 14)}</span></button>`;
};
const sortTh = (f, k, label) => `<th aria-sort="${f.sort === k ? (f.dir > 0 ? 'ascending' : 'descending') : 'none'}">${sortBtn(f, k, label)}</th>`;

const matches = (x, q) => !q || `${x.name} ${x.customer} ${x.city}`.toLowerCase().includes(q);
const kVyberu = f => pripravene().filter(x => matches(x, f.q.trim().toLowerCase()) && !nejde(x) && !noStreet(x));

// Řádek nad seznamem: přesně to, co odejde. Počítá i vybrané, které zrovna schovává hledání.
function souhrn(f, ready, shown) {
  const vse = ready.filter(x => f.sel[x.id]), sel = vybrane(ready), ven = vse.filter(x => nejde(x)), mimo = sel.filter(x => !shown.includes(x)).length;
  if (!vse.length) return '';
  const s = soucet(sel);
  return `<div class="tisk-sum" data-el="tisk-soucet" role="status"><p>${sel.length ? `Vybráno: <b>${count(sel.length, 'objednávka', 'objednávky', 'objednávek')}</b>, <b>${obrazu(s.obrazy)}</b> (${esc(s.rozmery)})${s.expres ? ` · <b>${s.expres}×</b> expres` : ''}` : 'Z vybraných teď nejde odeslat nic.'}${mimo ? ` · <span class="tisk-warn">${mimo} z nich schovává hledání</span>` : ''}
    ${ven.length ? `<br><span class="tisk-warn">Nepošle se ${ven.map(x => `${esc(x.name)} (${esc(nejde(x))})`).join(', ')}</span>` : ''}</p>
    <button type="button" class="btn btn-sm btn-quiet" data-act="tisk-nic">Zrušit výběr</button></div>`;
}

// Výsledek posledního odeslání zůstává, dokud ho člověk nezavře: co neodešlo a proč, nesmí zmizet s hláškou.
function vysledek(f) {
  const v = f.vysledek; if (!v) return '';
  return `<section class="tisk-vysl is-${v.tone}" data-el="tisk-vysledek" role="status">${icon(v.tone === 'ok' ? 'check' : 'alert', 20)}<div><p><b>${esc(v.title)}</b></p>${v.text ? `<p>${esc(v.text)}</p>` : ''}
    ${v.neslo?.length ? `<ul>${v.neslo.map(b => `<li><b>${esc(b.name)}</b> ${esc(b.proc)}</li>`).join('')}</ul>` : ''}
    ${v.nejasne ? `<button type="button" class="btn btn-sm" data-act="tisk-overit" ${f.busy ? 'disabled' : ''}>${f.busy === 'zjistuji' ? DELA.zjistuji : 'Ověřit, co odešlo'}</button>${v.nejasne.pokus > 1 ? ` <button type="button" class="btn btn-sm btn-quiet" data-act="tisk-odemknout" data-k="tisk-odemknout" ${f.busy ? 'disabled' : ''}>Odemknout odesílání</button>` : ''}` : ''}</div>
    ${v.nejasne ? '' : `<button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="tisk-vysl-x" aria-label="Zavřít výsledek">${icon('x', 16)}</button>`}</section>`;
}

const DELA = { overuji: 'Ověřuji stav…', posilam: 'Odesílám…', zjistuji: 'Zjišťuji, co odešlo…' };

function render() {
  const f = st();
  if (ui.f.tiskOtevri) { f.v = ui.f.tiskOtevri; ui.f.tiskOtevri = null; } // Dnes otevře rovnou správnou záložku
  const live = !!(data.mgeOverview && data.mgeReady);
  const ov = live ? use('mge-overview', () => data.mgeOverview(21)) : {}, rd = live ? use('mge-ready', () => data.mgeReady()) : {};
  const cfg = ov.data?.config, rows = ov.data?.orders || [], ready = pripravene();
  // Co z připravených zmizelo (poslal to kolega), nesmí zůstat potichu vybrané, kdyby se objednávka někdy vrátila.
  if (rd.data && rd.at && !rd.error && !rd.busy) for (const id of Object.keys(f.sel)) if (!rd.data.some(x => x.id === id)) vyber(id, false);
  const mode = !cfg ? '' : !cfg.enabled ? '<span class="badge neutral">Vypnuto</span>' : cfg.dry_run ? '<span class="badge warn">Jen kontrola nanečisto</span>' : '<span class="badge ok">Ostrý provoz</span>';
  const review = rows.filter(keKontrole), atMge = rows.filter(x => !keKontrole(x) && x.status !== 'cancelled');
  const head = lede => `<header class="page-head"><div class="titles"><h1>Tisk</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Zobrazení">${[['ready', 'Připraveno', rd.data && ready.length], ['tisk', 'U tiskárny', ov.data && atMge.length], ['kontrola', 'Ke kontrole', ov.data && review.length]]
      .map(([k, l, n]) => `<button type="button" aria-pressed="${f.v === k}" data-act="tisk-v" data-arg="${k}" data-k="tisk-v-${k}">${l} ${k === 'kontrola' && n ? `<span class="badge bad">${n}</span>` : n == null ? '' : `<span class="muted">${num(n)}</span>`}</button>`).join('')}</div>
      <button type="button" class="btn" data-act="tisk-sync" data-k="tisk-sync" ${f.busy ? 'disabled' : ''} title="Stáhne stav a GLS čísla od tiskárny" aria-label="Obnovit stav">${icon('refresh', 18)}<span class="m-hide">${f.busy === 'sync' ? 'Obnovuji…' : 'Obnovit stav'}</span></button></div></header>`;
  if (!live) return `<div class="page">${head('Tisk přes API tiskárny.')}${empty({ title: 'Jen v živých datech', text: 'Otevřete admin na admin.pustay.cz/atelier/ a přihlaste se.' })}</div>`;
  if (!ov.data || (f.v === 'ready' && !rd.data)) { // co je u tiskárny, jde vidět i bez seznamu připravených
    const e = ov.error || rd.error, off = /PGRST202|Could not find|NOT_DEPLOYED/.test(String(e?.message) + e?.code), spadlo = ov.status === 'error' || rd.status === 'error';
    return `<div class="page tisk">${head(spadlo ? (off ? 'Napojení na tiskárnu ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}${vysledek(f)}<section class="card">${spadlo ? `<p class="muted">${esc(hlaska(e, 'Server vrátil chybu'))} </p><p class="tisk-znovu"><button type="button" class="btn" data-act="tisk-znovu">${icon('refresh', 18)}Načíst znovu</button></p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  }
  const lede = `${mode} ${cutoffLine()}`;
  const explain = `<details class="vysv"><summary>Jak to funguje</summary><p>Tiskárna tiskne, lepí svůj štítek GLS a stav i GLS číslo se sem stahují samy. Po odeslání nejde měnit adresu ani obraz, jen zrušit, dokud to tiskárna dovolí.</p><p class="m-hide">Klávesy: / hledat, V vybrat všechny připravené, O odeslat vybrané (nejdřív ukáže seznam).</p></details>`;
  const top = `${head(lede)}${explain}${vysledek(f)}`;

  if (f.v === 'tisk' || f.v === 'kontrola') {
    const kon = f.v === 'kontrola', q = f.qt.trim().toLowerCase(), all = kon ? review : atMge;
    const list = !kon && q ? all.filter(x => `${x.name} ${x.tracking_number || ''} ${x.mge_order_id || ''}`.toLowerCase().includes(q)) : all, cast = list.slice(0, f.kolik);
    return `<div class="page gls tisk">${top}<section class="card">
      ${kon || all.length < 8 ? '' : `<div class="gls-tools"><label class="search"><span class="sr">Hledat u tiskárny</span>${icon('search', 18)}<input class="input" data-search data-input="tisk-qt" data-k="tisk-qt" value="${esc(f.qt)}" placeholder="Objednávka nebo GLS číslo" autocomplete="off"></label></div>`}
      ${list.length ? `<div class="table-wrap"><table class="table gls-table"><thead><tr><th>Objednávka</th><th>${kon ? 'Co se stalo a co s tím' : 'Stav'}</th><th>GLS</th><th>Odesláno</th><th><span class="sr">Akce</span></th></tr></thead>
        <tbody>${cast.map(queueRow).join('')}</tbody></table></div>${list.length > cast.length ? `<p class="tisk-dalsi"><button type="button" class="btn" data-act="tisk-dalsi">Zobrazit dalších ${num(Math.min(100, list.length - cast.length))} z ${num(list.length - cast.length)}</button></p>` : ''}` : `<p class="muted gls-none">${kon ? 'Nic nečeká na kontrolu.' : q ? 'Nic neodpovídá hledání. Zobrazuje se posledních 21 dní.' : 'Zatím nic neodešlo.'}</p>`}
      <p class="muted small gls-foot">${kon ? '„Zkusit znovu“ pošle tu samou objednávku, druhá nevznikne. „Vrátit mezi připravené“ použijte, jen když ji tiskárna opravdu nemá. Jinak se vytiskne dvakrát.' : 'Stav se obnovuje sám každých ~15 minut, tlačítkem hned. Předané GLS se samo označí v Shopify jako odeslané.'}</p>
    </section></div>`;
  }

  const q = f.q.trim().toLowerCase(), cislo = q.replace(/\D/g, '');
  const shown = sortRows(ready.filter(x => matches(x, q)), f);
  const selected = vybrane(ready), s = soucet(selected), okAll = kVyberu(f), vseOn = okAll.length > 0 && okAll.every(x => f.sel[x.id]);
  const zamceno = f.busy || f.vysledek?.nejasne;
  return `<div class="page gls tisk">${top}<section class="card" data-el="tisk-pripraveno">
    <div class="gls-tools${selected.length ? ' is-on' : ''}">
      <button type="button" class="btn" data-act="tisk-all" data-k="tisk-all" ${okAll.length ? '' : 'disabled'}>${vseOn ? 'Odznačit vše' : `Vybrat vše<span class="m-hide"> připravené (${okAll.length})</span>`}</button>
      <form class="tisk-add" data-submit="tisk-add"><input class="input" data-input="tisk-addq" data-k="tisk-addq" value="${esc(f.add)}" placeholder="Číslo objednávky" inputmode="numeric" autocomplete="off" aria-label="Přidat objednávku číslem"><button class="btn" ${f.busy ? 'disabled' : ''}>${icon('plus', 18)}${f.busy === 'pridavam' ? 'Přidávám…' : 'Přidat'}</button></form>
      <label class="search"><span class="sr">Hledat</span>${icon('search', 18)}<input class="input" data-search data-input="tisk-q" data-k="tisk-q" value="${esc(f.q)}" placeholder="Hledat nebo číslo" autocomplete="off"></label>
      <button type="button" class="btn btn-primary tisk-send${selected.length && !f.vysledek?.nejasne ? ' is-on' : ''}" data-act="tisk-send" data-k="tisk-send" ${selected.length && !zamceno && cfg?.enabled ? '' : 'disabled'} ${cfg?.enabled ? '' : `title="${OFF_TIP}"`} data-el="tisk-odeslat">${icon('send', 18)}${DELA[f.busy] || (selected.length ? `Odeslat ${objednavek(selected.length)}<span class="tisk-send-m"> · ${obrazu(s.obrazy)}</span>` : 'Odeslat várku')}</button>
    </div>
    ${souhrn(f, ready, shown)}
    ${shown.length ? `<div class="tisk-sort-m" role="group" aria-label="Řazení"><span class="muted small">Řadit:</span>${sortBtn(f, 'num', 'Objednávka', '-m')}${sortBtn(f, 'added', 'Přidáno', '-m')}</div><div class="table-wrap"><table class="table gls-table"><thead><tr><th><span class="sr">Výběr</span></th>${sortTh(f, 'num', 'Objednávka')}<th title="Urgentní">Urg.</th><th>Zákazník</th><th>Obrazy</th><th>Stav</th>${sortTh(f, 'added', 'Přidáno')}<th><span class="sr">Akce</span></th></tr></thead>
      <tbody>${groups(shown, f)}</tbody></table></div>` : `<p class="muted gls-none">${ready.length ? 'Nic neodpovídá hledání.' : 'Všechno je odeslané.'}</p>`}
    ${/^#?\d{3,6}$/.test(q) && !shown.some(x => x.name.replace(/\D/g, '') === cislo) ? `<p class="tisk-addq"><button type="button" class="btn" data-act="tisk-add-q" data-arg="${esc(cislo)}" ${f.busy ? 'disabled' : ''}>${icon('plus', 18)}Přidat objednávku #${esc(cislo)}</button></p>` : ''}
    <details class="vysv tisk-explain"><summary>Co znamenají štítky a tlačítka</summary><p class="muted small">Urgentní jsou nahoře a jdou v expresní výrobě. Řazení měníte kliknutím na Objednávka nebo Přidáno, šipka otočí směr. Štítky jdou rozkliknout: zpráva zákazníka otevře Zprávy, úprava Kontrolu várky. Žlutý štítek = zákazník psal nebo se obraz měnil: odešle se aktuální obraz a adresa, tak jak jsou teď v adminu. „Chybí ulice“ a „adresa k ověření“ = zkontrolujte adresu, a když je správně, zaškrtněte ji ručně. Červený = nejde odeslat, nejdřív vyřešit. „Nanečisto“ ověří u tiskárny adresu, rozměr a soubor a ukáže cenu, nic se nevytiskne.</p></details>
  </section></div>`;
}

const priceText = r => {
  const d = r?.result, items = Array.isArray(d?.line_items) ? d.line_items : Array.isArray(d?.items) ? d.items : [];
  const total = d?.total_price ?? d?.total ?? items.reduce((s, i) => s + (Number(i.unit_price ?? i.price ?? 0) * Number(i.quantity || 1)), 0);
  return total ? `OK u tiskárny · ${num(Math.round(Number(total)))} ${d?.currency || ''}`.trim() : 'OK u tiskárny';
};
const errText = r => {
  if (r?.error) return KOD[r.error] ? KOD[r.error][0].toUpperCase() + KOD[r.error].slice(1) + '.' : r.error;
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
      if (r?.enabled === false || !(r?.results || []).length) break;
      sent += r.results.filter(x => x.result === 'submitted').length;
      rev += r.results.filter(x => x.result === 'needs_review').length;
      reload('mge-');
      if (r.dry_run) break;
    }
  } catch { /* dokončí server */ }
  pumping = false;
  reload('mge-'); reload('gls');
  const v = st().vysledek;
  if ((sent || rev) && v?.fronta) { v.text = `Tiskárna převzala ${sent}${rev ? `. Ke kontrole: ${rev}, otevřete záložku Ke kontrole` : ''}.${v.neslo?.length ? ' Neodešly:' : ''}`; if (rev) v.tone = 'warn'; ukazVysledek(false); }
  else if (sent || rev) toast(`U tiskárny: ${sent}${rev ? ` · ke kontrole: ${rev}` : ''}`, { ico: rev ? 'alert' : 'check', tone: rev ? 'warn' : undefined, ms: rev ? 9000 : 5000 });
}

const proc = b => (b.error === 'už je v MGE' ? 'u tiskárny už je, podruhé se neposlala' : (/^[A-Z][A-Z0-9_]{5,}/.test(b.error || '') ? `server ji odmítl, napište Jakubovi (${b.error})` : b.error) || (b.reasons || []).join(', ') || 'server ji nevzal a neřekl proč, napište Jakubovi');

// Výsledek musí člověk vidět, ať je kdekoli. Hned po odeslání k němu stránka dojede; když dorazí až při další práci
// (dokončená fronta), pod rukama neskáče a řekne to hláška. Hláška i tehdy, když je člověk jinde nebo má něco otevřené.
function ukazVysledek(dojed = true) {
  const v = st().vysledek; if (!v) return;
  set({});
  const najdi = () => document.querySelector('[data-el="tisk-vysledek"]');
  const rekni = () => toast(`Tisk: ${v.title}.${v.fronta && v.text && !v.neslo?.length && !dojed ? ' ' + v.text : ''}${v.tone === 'ok' ? '' : ' Podrobnosti jsou na stránce Tisk nahoře.'}`, { tone: v.tone === 'ok' ? '' : 'warn', ico: v.tone === 'ok' ? 'check' : 'alert', ms: v.tone === 'ok' ? 5200 : 9000 });
  if (!naTisku() || ui.modal || /[?&]o=/.test(location.hash)) return void rekni();
  setTimeout(() => { // až po překreslení
    const el = najdi(); if (!el || !naTisku()) return void rekni();
    if (dojed) return el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect(); if (r.bottom < 80 || r.top > innerHeight - 80) rekni();
  }, 80);
}

async function send(sel, bylo) {
  const f = st(), orders = sel.map(x => x.id); f.busy = 'posilam'; f.vysledek = null; set({});
  // Vynutit jen to, co člověk viděl a potvrdil. Co přibylo mezitím, databáze odmítne a řádek se vrátí s důvodem.
  const soft = sel.filter(x => (x.soft || []).length).map(x => x.id), jmena = Object.fromEntries(sel.map(x => [x.id, x.name]));
  try {
    const e = await data.mgeEnqueue(orders, 'Fulfilment 2.0', soft);
    const bad = (e.orders || []).filter(o => o.status !== 'queued');
    orders.forEach(id => vyber(id, false));
    if (e.queued) f.v = 'tisk';
    f.vysledek = { fronta: !!e.queued, tone: bad.length ? 'warn' : 'ok', title: `Ve frontě tiskárny: ${e.queued} z ${orders.length}`, text: bad.length ? 'Neodešly:' : 'Můžete pracovat dál, odesílání doběhne samo.', neslo: bad.map(b => ({ name: b.name || jmena[b.order] || '', proc: proc(b) })) };
    if (e.queued) pump();
  } catch (err) {
    if (nejiste(err)) await zjisti({ orders, jmena, bylo, pokus: 0 });
    else f.vysledek = { tone: 'warn', title: 'Neodešlo nic', text: `${hlaska(err, 'Server to odmítl.')} Výběr zůstal.` }; // jasné „ne“ se neověřuje ani nezamyká
  }
  f.busy = ''; reload('mge-'); ukazVysledek();
}

// Server neodpověděl: objednávky ve frontě být můžou i nemusí. Místo opakování se podíváme, co tam opravdu přibylo.
// bylo = řádky fronty před odesláním: dotisk tam může mít starý řádek a ten o tomhle odeslání nic neříká.
async function zjisti(n) {
  const f = st(), { orders, jmena, bylo } = n; f.busy = 'zjistuji'; set({});
  try {
    const tam = async () => { const o = await data.mgeOverview(21), z = new Set((o.orders || []).filter(x => x.status !== 'cancelled' && !bylo.includes(x.id)).map(x => x.order)); return orders.filter(id => z.has(id)); };
    let ano = await tam();
    if (!ano.length) { await new Promise(z => setTimeout(z, 4000)); ano = await tam(); } // server mohl ještě pracovat
    const ne = orders.filter(id => !ano.includes(id));
    ano.forEach(id => vyber(id, false));
    f.vysledek = !ano.length ? { tone: 'warn', title: 'Neodešlo nic', text: `Spojení vypadlo. Ověřeno: ve frontě tiskárny žádná z ${orders.length} vybraných nepřibyla. Výběr zůstal, můžete je poslat znovu.` }
      : { tone: ne.length ? 'warn' : 'ok', title: `Odpověď se ztratila, ale ve frontě tiskárny je ${ano.length} z ${orders.length}`, text: ne.length ? 'Tyhle tam nejsou a zůstaly vybrané:' : 'Znovu je neposílejte.', neslo: ne.map(id => ({ name: jmena[id] || id, proc: '' })) };
    if (ano.length) pump();
  } catch {
    f.vysledek = { tone: 'bad', nejasne: { ...n, pokus: n.pokus + 1 }, title: 'Nevíme, jestli objednávky odešly', text: n.pokus ? 'Ověřit se to zase nepovedlo. Zkuste to za chvíli znovu, odesílání je do té doby zamčené.' : 'Spojení vypadlo při odesílání. Neposílejte je znovu, dokud se neověří, co ve frontě opravdu je. Odesílání je do té doby zamčené.' };
  }
}

// Zápis u jednoho řádku: tlačítka se zamknou, dokud neskončí, aby druhý klik nespustil totéž podruhé.
async function uRadku(id, popis, run, ok, jinak) {
  const f = st(); if (f.akce[id]) return;
  f.akce[id] = popis; set({});
  try { await run(); toast(ok); return true; } catch (e) { chyba(e, jinak); return false; }
  finally { delete f.akce[id]; reload('mge-'); }
}

const urgBezi = new Map(); // rozdělané zápisy Expres: odeslání na ně počká, jinak by várka odešla bez expresu

// Objednávky, kde portrét ještě nikdo neschválil (null = nepodařilo se zjistit). Odeslání je na serveru rovnou schválí.
async function nezkontrolovane() {
  try {
    const all = await Promise.race([data.items(true), new Promise((_, ne) => setTimeout(ne, 8000))]); // kvůli upozornění se na odeslání nečeká věčně
    return new Set(all.filter(i => i.production === 'awaiting_qc' && i.qc === 'pending').map(i => String(i.shopify_order_id)));
  } catch { return null; }
}
function oknoVarky(sel, pryc, nove) {
  const s = soucet(sel), nekon = sel.filter(x => nove?.has(x.id)), dal = sel.filter(x => !nekon.includes(x)), var_ = dal.filter(x => x.printed || (x.soft || []).length), zbytek = dal.filter(x => !var_.includes(x));
  const radek = x => `<li><span class="tisk-v-n"><b>${esc(x.name)}</b>${x.urgent ? ' <span class="badge info">Expres</span>' : ''}</span><span>${esc(x.customer || '')}, ${esc(x.country || '')}</span><span class="tisk-v-r">${esc(sizes(x))}</span>${(x.soft || []).length ? `<span class="tisk-v-w">${(x.soft || []).map(r => esc(r === 'zákazník psal mail' ? 'zákazník čeká na odpověď' : r)).join(' · ')}</span>` : ''}</li>`;
  const dotisk = sel.filter(x => x.printed).length, adresa = sel.filter(noStreet).length;
  return { title: `Odeslat ${objednavek(sel.length)}?`, ok: `Odeslat ${objednavek(sel.length)}`, tone: dotisk ? 'danger' : undefined, el: 'tisk-potvrzeni',
    html: `<p class="tisk-v-sum"><b>${obrazu(s.obrazy)}</b>: ${esc(s.rozmery)}${s.expres ? ` · <b>${s.expres}×</b> expres` : ''}</p>
    ${pryc.length ? `<p class="tisk-warn">Mezitím se změnilo a nepošle se: ${pryc.map(p => `${esc(p.name)} (${esc(p.proc)})`).join(', ')}.</p>` : ''}
    ${dotisk ? `<p class="tisk-err"><b>Pozor, ${dotisk}× dotisk:</b> už jednou v tisku byly a vytisknou se znovu.</p>` : ''}
    ${adresa ? `<p class="tisk-warn"><b>${adresa}× adresa k ověření.</b> Pošlete, jen když je správně.</p>` : ''}
    ${nekon.length ? `<p class="tisk-warn"><b>${objednavek(nekon.length)} ještě nikdo nezkontroloval.</b> Odesláním se portréty schválí tak, jak jsou.</p>` : ''}
    ${nove ? '' : '<p class="tisk-warn">Nepodařilo se zjistit, jestli portréty už někdo zkontroloval.</p>'}
    ${nekon.length ? `<div data-el="tisk-nezkontrolovane"><p class="section-title">Nikdo nezkontroloval (${nekon.length})</p><ul class="tisk-v-l">${nekon.map(radek).join('')}</ul></div>` : ''}
    ${var_.length ? `<div><p class="section-title">Zkontrolujte (${var_.length})</p><ul class="tisk-v-l">${var_.map(radek).join('')}</ul></div>` : ''}
    ${zbytek.length ? `<div><p class="section-title">${var_.length || nekon.length ? 'Bez upozornění' : 'Objednávky'} (${zbytek.length})</p><ul class="tisk-v-l">${zbytek.map(radek).join('')}</ul></div>` : ''}
    <p class="muted small">Tiskárna je hned začne zpracovávat. Potom už nejde změnit adresu ani obraz.</p>` };
}

const mod = {
  title: () => 'Tisk',
  render,
  input: { 'tisk-q': el => { st().q = el.value; set({}); }, 'tisk-qt': el => { const f = st(); f.qt = el.value; f.kolik = 100; set({}); }, 'tisk-addq': el => { st().add = el.value; } },
  keys: e => {
    if (st().v !== 'ready' || e.repeat) return;
    const k = e.key.toLowerCase(), b = k === 'v' ? 'tisk-all' : k === 'o' ? 'tisk-send' : '';
    const el = b && document.querySelector(`.tisk [data-act="${b}"]:not([disabled])`);
    if (el) { e.preventDefault(); mod.act[b](); }
  },
  act: {
    'tisk-sort': el => { const f = st(), k = el.dataset.arg; if (f.sort === k) f.dir = -f.dir; else { f.sort = k; f.dir = 1; } set({}); },
    'tisk-v': el => { const f = st(); f.v = el.dataset.arg; f.kolik = 100; set({}); },
    'tisk-dalsi': () => { st().kolik += 100; set({}); },
    'tisk-znovu': () => reload('mge-'),
    'tisk-vysl-x': () => { st().vysledek = null; set({}); },
    'tisk-sel': el => { vyber(el.dataset.arg, el.checked); set({}); },
    'tisk-radek': el => { const id = el.dataset.arg; vyber(id, !st().sel[id]); set({}); },
    'tisk-nic': () => { for (const id of Object.keys(st().sel)) vyber(id, false); set({}); },
    'tisk-urg': el => {
      const f = st(), id = el.dataset.arg, val = el.checked, pred = urgBezi.get(id) || Promise.resolve();
      f.urg[id] = val; set({});
      const p = pred.then(() => data.mgeSetUrgent(id, val)).then(() => { const x = (peek('mge-ready') || []).find(r => r.id === id); if (x) x.urgent = val; },
        e => { chyba(e, 'Expres se nepodařilo změnit.'); }).finally(() => { if (urgBezi.get(id) === p) { urgBezi.delete(id); delete f.urg[id]; reload('mge-ready'); } });
      urgBezi.set(id, p); return p;
    },
    'tisk-add-q': el => { st().add = el.dataset.arg; st().q = ''; return mod.act['tisk-add'](); },
    'tisk-add': async () => {
      const f = st(), n = f.add.replace(/\D/g, '');
      if (f.busy) return;
      if (!n) return void toast('Napište číslo objednávky.', { tone: 'warn', ico: 'alert' });
      f.busy = 'pridavam'; set({});
      try {
        let r = await data.mgePick(n);
        if (r.needs_confirm) {
          if (await confirm({ title: `${r.name} už byla v tisku`, body: `Stav: ${esc(r.printed)}. Když ji přidáte, tiskárna ji vytiskne a pošle ZNOVU (dotisk). Stav objednávky ani Shopify se nezmění. Přidat jako dotisk?`, ok: 'Přidat jako dotisk', tone: 'danger' })) r = await data.mgePick(n, null, true);
          else r = null;
        }
        if (r?.ok) { toast(`${r.name} je mezi připravenými${r.printed ? ' jako dotisk' : ''}`, { ico: 'check' }); if (f.add.replace(/\D/g, '') === n) f.add = ''; }
        else if (r) toast(r.error || 'Nepovedlo se přidat.', { tone: 'warn', ico: 'alert', ms: 8000 });
      } catch (err) { chyba(err, 'Nepovedlo se přidat.'); }
      f.busy = ''; reload('mge-ready');
    },
    'tisk-unpick': async el => { const id = el.dataset.arg, n = el.dataset.name; if (await uRadku(id, 'Odebírám…', () => data.mgeUnpick(id), `${n} odebrána`, 'Odebrat se nepovedlo.')) vyber(id, false); },
    'tisk-all': () => {
      const f = st(), ok = sortRows(kVyberu(f), f), all = ok.every(x => f.sel[x.id]);
      if (all) ok.forEach(x => vyber(x.id, false));
      else {
        let volno = MAX - vybrane(pripravene()).length, nad = 0;
        for (const x of [...ok.filter(x => x.urgent), ...ok.filter(x => !x.urgent)]) if (!f.sel[x.id]) { if (volno > 0) { vyber(x.id, true); volno--; } else nad++; }
        if (nad) toast(`Vybráno ${MAX}, víc jich najednou nejde. Zbylých ${nad} pošlete v další várce.`, { ico: 'alert', ms: 8000 });
      }
      set({});
    },
    'tisk-check': async el => {
      const f = st(), id = el.dataset.arg; if (f.checks[id]?.bezi) return;
      f.checks[id] = { ok: true, bezi: true, text: 'Kontroluji…' }; set({});
      try { const r = await data.mgeAction('check', { order: id }); f.checks[id] = r?.ok ? { ok: true, text: priceText(r) } : { ok: false, text: errText(r) }; }
      catch (err) { f.checks[id] = { ok: false, text: hlaska(err, 'Kontrola se nepovedla.') }; }
      set({});
    },
    'tisk-send': async () => {
      const f = st();
      if (f.busy || f.vysledek?.nejasne || offGuard()) return;
      const moc = n => n > MAX && (toast(`Najednou jde poslat nejvýš ${MAX} objednávek, vybráno je ${n}. Část odškrtněte.`, { tone: 'warn', ico: 'alert', ms: 9000 }), true);
      const pred = vybrane(pripravene()); if (!pred.length || moc(pred.length)) return;
      // Seznam může být minutu starý (kolega ji poslal, zákazník napsal): okno ukazuje stav načtený právě teď.
      f.busy = 'overuji'; set({});
      let ted, fronta, nove;
      try { await Promise.all(urgBezi.values()); [ted, fronta, nove] = await Promise.all([data.mgeReady(), data.mgeOverview(21).catch(() => peek('mge-overview')), nezkontrolovane()]); }
      catch (e) { f.busy = ''; set({}); return void toast('Nic se neodeslalo. ' + hlaska(e, 'Nepodařilo se ověřit aktuální stav.') + ' Zkuste to za chvíli.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
      f.busy = ''; reload('mge-');
      if (!naTisku() || ui.modal) return void toast('Nic se neodeslalo. Výběr zůstal na stránce Tisk.', { tone: 'warn', ico: 'alert' }); // člověk mezitím odešel jinam
      // Co člověk během načítání odškrtl, neodejde; co přidal, v okně je.
      const by = new Map(ted.map(x => [x.id, x])), chtel = [...new Map([...pred, ...vybrane(pripravene())].map(x => [x.id, x])).values()].filter(x => f.sel[x.id] || !by.has(x.id));
      const sel = chtel.map(x => by.get(x.id)).filter(x => x && !nejde(x));
      const pryc = chtel.filter(x => !by.get(x.id) || nejde(by.get(x.id))).map(x => ({ name: x.name, proc: by.get(x.id) ? nejde(by.get(x.id)) : 'už není mezi připravenými, asi ji někdo poslal' }));
      if (!sel.length) return void toast(pryc.length ? 'Není co poslat: ' + pryc.map(p => `${p.name} (${p.proc})`).join(', ') : 'Nic není vybrané, nic se neodeslalo.', { tone: 'warn', ico: 'alert', ms: 12000 });
      if (moc(sel.length)) return;
      if (await okno(oknoVarky(sel, pryc, nove))) send(sel, (fronta?.orders || []).map(x => x.id));
    },
    'tisk-overeno': el => { const m = st().okno; if (m) { m.jo = el.checked; set({}); } },
    'tisk-ano': () => {
      const m = st().okno; if (!m?.jo || ui.modal?.type !== 'custom') return;
      if (Date.now() - m.od < 500) { m.od = Date.now(); return; } // dvojklik nebo držený Enter z předchozího tlačítka
      st().okno = null; set({ modal: null }); m.hotovo(true);
    },
    'tisk-overit': async () => { const f = st(), n = f.vysledek?.nejasne; if (!n || f.busy) return; await zjisti(n); f.busy = ''; reload('mge-'); ukazVysledek(); },
    'tisk-odemknout': async () => {
      const f = st(), n = f.vysledek?.nejasne; if (!n || f.busy) return;
      if (!await okno({ title: 'Odemknout odesílání?', tone: 'danger', ok: 'Odemknout', html: `<p>Pořád nevíme, jestli ${n.orders.length === 1 ? 'tahle objednávka odešla' : 'tyhle objednávky odešly'}: <b>${esc(n.orders.map(id => n.jmena[id] || id).join(', '))}</b>.</p><p>Můžou už být u tiskárny. Server má druhé odeslání odmítnout, ale kdyby prošlo, vytisknou se a přijdou zákazníkovi dvakrát. Než je pošlete znovu, najděte je v záložce „U tiskárny“ nebo se zeptejte tiskárny.</p>` })) return;
      if (f.vysledek?.nejasne === n) f.vysledek = null; set({});
    },
    'tisk-sync': async () => {
      const f = st(); if (f.busy) return; f.busy = 'sync'; set({});
      let stazeno = false;
      try { const r = await data.mgeAction('sync'); stazeno = true; toast(r?.checked == null ? 'Stav obnoven' : `Stav obnoven: ${r.updated ?? 0} z ${r.checked}`, { ico: 'refresh' }); }
      catch (err) { chyba(err, 'Obnovení se nepovedlo.'); }
      f.busy = ''; reload('mge-');
      if (stazeno && f.vysledek?.nejasne) return mod.act['tisk-overit'](); // spojení zase jde: rovnou zjistit, co odešlo
    },
    'tisk-requeue': async el => {
      if (offGuard()) return;
      const { arg: id, name } = el.dataset;
      if (!await okno({ title: `Zkusit ${name} znovu?`, html: '<p>Pošle se ta samá objednávka. Když ji tiskárna už má, druhá nevznikne.</p>', ok: 'Zkusit znovu' })) return;
      if (await uRadku(id, 'Odesílá se…', () => data.mgeResolve(id, 'requeue'), 'Odesílá se znovu', 'Nepovedlo se.')) pump();
    },
    'tisk-drop': async el => {
      if (offGuard()) return;
      const { arg: id, name } = el.dataset, x = (peek('mge-overview')?.orders || []).find(o => o.id === id); if (!x) return;
      const jiste = x.status === 'validated' || rozbor(x).druh === 'pred';
      if (!await okno({ title: `Vrátit ${name} mezi připravené?`, tone: 'danger', ok: 'Vrátit mezi připravené',
        html: jiste ? '<p>Objednávku pak půjde opravit a odeslat znovu jako novou.</p>' : `<p>Další odeslání už bude pro tiskárnu <b>nová objednávka</b>. Pokud tu původní má, vytiskne a pošle ${esc(name)} dvakrát.</p>`,
        overit: jiste ? '' : `U tiskárny je ověřeno, že tam ${name} není` })) return;
      uRadku(id, 'Vracím…', () => data.mgeResolve(id, 'drop'), `${name} je zpátky mezi připravenými`, 'Vrátit se nepovedlo.');
    },
    'tisk-cancel': async el => {
      if (offGuard()) return;
      const { arg: id, name } = el.dataset;
      if (!await okno({ title: `Zrušit ${name} u tiskárny?`, html: '<p>Tiskárna objednávku zruší, pokud ji ještě nezačala tisknout. Pak ji můžete opravit a poslat znovu. Zákazníkovi se nic neposílá a v Shopify se nic nemění.</p>', ok: 'Zrušit u tiskárny', tone: 'danger' })) return;
      uRadku(id, 'Ruším…', () => data.mgeAction('cancel', { id }), `${name} zrušena u tiskárny`, 'Zrušit se nepovedlo. Zkontrolujte stav přes Obnovit stav.');
    },
  },
};
export default mod;
