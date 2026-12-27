// Studio app: hash router, shell, one render loop, event delegation, keyboard, command palette.
import * as store from './store.js';
import { ui, set, onUi, toast, undoToast, dismiss, settle, confirmHtml, renderToasts, ukvapene } from './ui.js';
import { esc, czTypo, norm } from './format.js';
import { icon } from './icons.js';
import { brand, account, accountIcon, setLook, act as ucetAct } from './ucet.js';
import { route as routeOf, go, openOrder } from './router.js';
import dnes from './screens/dnes.js';
import varka from './screens/varka.js';
import varkaLive from './screens/varka-live.js';
import objednavky, { detail as orderDetail } from './screens/objednavky.js';
import inbox, { waitingCount } from './screens/inbox.js';
import zakaznici from './screens/zakaznici.js';
import zakazniciLive from './screens/zakaznici-live.js';
import finance from './screens/finance.js';
import financeLive from './screens/finance-live.js';
import provoz from './screens/provoz.js';
import provozLive, { healthBad } from './screens/provoz-live.js';
import styly from './screens/styly.js';
import tuzka from './screens/tuzka.js';
import zed from './screens/zed.js';
import kukatko from './screens/kukatko.js';
import zpetnaVazba from './screens/zpetna-vazba.js';
import gls from './screens/gls.js';
import tisk from './screens/tisk.js';
import chat from './screens/chat.js';
import mini from './screens/mini.js';
import videaQr from './screens/videa-qr.js';
import zalohy from './screens/zalohy.js';
import navrhy from './screens/navrhy.js';
import kalendar from './screens/kalendar.js';
import { maybeAsk as pushAsk, initPush } from './push.js';
import { tabbarHtml, moreHtml as moreSheet, menuScreen, act as mobileAct } from './mobile.js';
import { gateHtml, act as gateAct } from './screens/prihlaseni.js';
import { auth, init as authInit, signIn, verifyTotp, signOut } from './auth.js';
import { mode, data } from './data/index.js';
import { CONNECTED, LIVE } from './config.js';
import { peek, use, reload, clear as clearSaved, beginRender, hydrate } from './remote.js';
import { vymen, klic, zapomen, zapamatuj } from './kresleni.js';
import { STAV, mainState } from './live.js';
import { syncFlaps } from './flap.js';
import { act as rtAct, caretGet, caretSet } from './richtext.js';
import { available as tuzkaOn } from './tuzka.js';
import { profitPill } from './profit-pill.js';
import { startTasksSync } from './tasks-sync.js';
import './tray.js';
import './pull.js'; // spodní panely na telefonu jako v iOS
import { load as loadCountries, flags as countryFlags } from './zeme.js';
import { settled as usageSettled, track as trackUse, chyba as zapisChybu, button as napadBtn, act as usageAct, PREVIEW } from './usage.js';

const SCREENS = { dnes, varka: data.items ? varkaLive : varka, objednavky, inbox, zakaznici: data.sessions ? zakazniciLive : zakaznici, finance: data.finance ? financeLive : finance, provoz: data.health ? provozLive : provoz, styly, tuzka, zed, 'zpetna-vazba': zpetnaVazba, kukatko, gls, tisk, chat, mini, videa: videaQr, zalohy, navrhy, kalendar };
// In live modes the counts come from the live overview; sample counts would lie.
const liveInbox = () => { const n = waitingCount(); if (n != null) return n; const p = peek('overview')?.podpora; return p ? (p.awaiting_approval || 0) + (p.needs_review || 0) + (p.new || 0) : 0; };
// Fulfilment (Jakub 18. 12.): sekce výroby a odbavení v jedné rozbalovací skupině, nově s Fulfilment 2.0 (tisk přes API).
// Menu (Jakub 18. 12.): Dnes jen jako homepage pod logem, Tužka samostatně, všechny skupiny rozbalovací.
const HOME = { id: 'dnes', label: 'Dnes', icon: 'sun', key: 'd' };
// Menu podle skutečného používání (23. 12., měřeno z volání serveru za 2 dny): nahoře jen stránky, které tým otevírá denně.
// Zbytek je pod „Další“ (sbalené). Pořadí hlídá denní úloha z tabulky private.admin_usage.
// Menu 24. 12. (Jakub): krátké české názvy, pořadí podle práce (zpráva → kontrola → tisk → zásilka), skupiny vždy otevřené, jen málo používané pod „Další“.
const NAV = [
  { group: 'Denně', items: [
    { id: 'inbox', label: 'Zprávy', icon: 'mail', key: 'i', count: () => (LIVE ? liveInbox() : store.unreadCount()) },
    { id: 'varka', label: 'Výroba', icon: 'printer', tabs: [
      { id: 'varka', label: 'Kontrola', icon: 'check', key: 'v', count: () => (LIVE ? (peek('overview')?.vyroba?.awaiting_qc || 0) : data.items ? 0 : store.batchQueue().length) },
      { id: 'tisk', label: 'Tisk', icon: 'printer', key: 'u', count: () => (LIVE ? (peek('mge-overview')?.orders || []).filter(x => x.status === 'needs_review' || (x.action_required && x.status !== 'cancelled' && !x.delivered_at)).length : 0) } /* stejný počet jako záložka „Ke kontrole“ v Tisku */,
      { id: 'gls', label: 'Zásilky', icon: 'truck', key: 'l' },
    ] },
    { id: 'objednavky', label: 'Objednávky', icon: 'box', key: 'o' },
    { id: 'zakaznici', label: 'Zákazníci', icon: 'people', key: 'z' }, // z Další sem 26. 12.: za 24 h 14 otevření, víc jen Zprávy
    { id: 'zed', label: 'Zeď', icon: 'grid', key: 'w' }, // vlastní položka (Jakub 25. 12.: „ztratila se nám wall“, byla schovaná v Další → Ohlasy)
  ] },
  { group: 'Tým', items: [
    { id: 'chat', label: 'Chat', icon: 'chat', key: 'c' },
    { id: 'tuzka', label: 'Tužka', icon: 'pencil', key: 't' },
    { id: 'navrhy', label: 'Návrhy webu', icon: 'image', key: 'n', count: () => (LIVE && data.webProposals ? use('web-proposals', () => data.webProposals()).data?.pending || 0 : 0) },
  ] },
  { group: 'Firma', items: [
    { id: 'finance', label: 'Peníze', icon: 'coins', key: 'f' },
    { id: 'kalendar', label: 'Kalendář', icon: 'calendar', key: 'j' },
  ] },
  { group: 'Další', fold: true, closed: true, cls: 'nav-more', items: [
    { id: 'zpetna-vazba', label: 'Ohlasy', icon: 'star', tabs: [
      { id: 'zpetna-vazba', label: 'Recenze', icon: 'star', key: 'r', count: () => (LIVE ? peek('feedback')?.counts?.pending || 0 : 0) },
      { id: 'videa', label: 'Videa', icon: 'play', key: 'q', count: () => (LIVE ? peek('qr-videos')?.counts?.pending || 0 : 0) },
    ] },
    { id: 'mini', label: 'Mini zdarma', icon: 'heart', key: 'm' },
    { id: 'provoz', label: 'Provoz', icon: 'pulse', key: 'p', dot: () => (data.health ? healthBad() : !LIVE && store.get().services.some(s => s.status !== 'ok')) },
    { id: 'styly', label: 'Styly', icon: 'palette', key: 's' },
    { id: 'kukatko', label: 'Kukátko', icon: 'search', key: 'k' },
    { id: 'zalohy', label: 'Zálohy webu', icon: 'undo', key: 'b' },
  ] },
];
const foldKey = g => 'atelier.nav.' + g.group;
const folded = g => { try { const v = localStorage.getItem(foldKey(g)); return v ? v === 'closed' : !!g.closed; } catch { return !!g.closed; } };
const navGroup = (g, cur) => {
  if (g.bare) return `<div class="nav-group nav-bare">${g.items.map(n => navItem(n, cur)).join('')}</div>`;
  if (!g.fold) return `<div class="nav-group"><div class="nav-label">${g.group}</div>${g.items.map(n => navItem(n, cur)).join('')}</div>`;
  const inside = g.items.some(n => flat(n).some(t => t.id === cur)), open = inside || !folded(g);
  const sum = g.items.reduce((s, n) => s + (n.count?.() || 0), 0);
  return `<div class="nav-group nav-fold${g.cls ? ' ' + g.cls : ''}${open ? ' is-open' : ''}"><button type="button" class="nav-label nav-fold-btn" data-act="nav-fold" data-arg="${esc(g.group)}" aria-expanded="${open}" ${inside ? 'aria-disabled="true" title="Otevřená sekce je uvnitř"' : ''}>${icon('chevR', 14)}<span>${g.group}</span>${!open && sum ? `<span class="nav-count">${sum}</span>` : ''}</button>${g.items.map(n => navItem(n, cur)).join('')}</div>`;
};
// Sloučené stránky (24. 12.): jedna položka menu, nahoře na stránce záložky. Adresy stránek zůstávají stejné.
const flat = n => n.tabs || [n];
const tabsOf = id => NAV.flatMap(g => g.items).find(n => n.tabs?.some(t => t.id === id))?.tabs || null;
const tabStrip = id => { const ts = tabsOf(id); return ts ? `<nav class="page-tabs" aria-label="Části stránky" data-el="zalozky">${ts.map(t => { const c = t.count?.() || 0; return `<a href="#/${t.id}" ${t.id === id ? 'aria-current="page"' : ''}>${icon(t.icon, 16)}<span>${esc(t.label)}</span>${c ? `<b>${c}</b>` : ''}</a>`; }).join('')}</nav>` : ''; };
const ALL = [HOME, ...NAV.flatMap(g => g.items.flatMap(flat))]; // HOME is not in the menu (logo opens it), but stays a screen + g d shortcut

const route = () => routeOf(SCREENS);

const navItem = (n, cur) => {
  if (n.hidden) return '';
  const c = n.tabs ? n.tabs.reduce((x, t) => x + (t.count?.() || 0), 0) : n.count?.() || 0, dot = n.dot?.(), on = cur === n.id || !!n.tabs?.some(t => t.id === cur);
  return `<a class="nav-item" href="#/${n.id}" data-el="nav-${n.id}" title="${esc(n.label)}" ${on ? 'aria-current="page"' : ''}>${icon(n.icon)}<span>${esc(n.label)}</span>${c ? `<span class="nav-count" aria-label="${c} čeká">${c}</span>` : dot ? '<span class="nav-dot" aria-label="Pozor"></span>' : ''}</a>`;
};

const dark = () => document.documentElement.dataset.theme === 'dark';


// Každý pop-up má vpravo nahoře jednoduchý křížek (Jakub 18. 12.); dialog bez vlastního ho dostane automaticky.
function closeX(layer) {
  for (const d of layer.querySelectorAll('.dialog[data-layer]')) {
    if (d.querySelector('[aria-label^="Zavřít"]')) continue;
    d.insertAdjacentHTML('afterbegin', `<button type="button" class="dlg-x" data-act="modal-cancel" aria-label="Zavřít">${icon('x', 20)}</button>`);
    d.classList.add('has-x');
  }
}

// Čtyři samostatné části: když se změní jen počet u Zpráv, překreslí se menu a rozdělaná práce na stránce zůstane, jak je.
const KOSTRA = `<button type="button" class="skip" data-act="na-obsah">Přejít na obsah</button><div class="shell">
    <nav class="rail" aria-label="Hlavní navigace" data-el="navigace" data-scroll="rail"></nav>
    <header class="topbar"></header>
    <main class="main" id="main" data-el="obsah" tabindex="-1"></main>
  </div><div data-cast="podil"></div>`;
const KDE = { rail: '.shell > .rail', top: '.shell > .topbar', main: '#main', podil: '[data-cast="podil"]' };
function casti(r, body) {
  const me = store.member(store.ME);
  tabbarHtml(r, ALL); // kolečko na telefonu se kreslí samo mimo stránku
  return {
    rail: `${brand()}
      <div class="rail-top" data-el="ucet-a-hledani">
        ${account(me)}
        <button type="button" class="search-btn" data-act="palette" data-el="hledat" title="Hledat a příkazy (Ctrl K)">${icon('search', 18)}<span>Hledat</span><kbd>Ctrl K</kbd></button>
      </div>
      ${NAV.map(g => navGroup(g, r.id)).join('')}
      <div class="nav-group nav-bare nav-foot">${napadBtn()}</div>`,
    top: `${brand('top')}
      <button type="button" class="btn btn-icon btn-quiet" data-act="palette" aria-label="Hledat a příkazy">${icon('search')}</button>
      ${accountIcon()}
      <button type="button" class="btn btn-icon btn-quiet" data-act="help" aria-label="Klávesové zkratky">${icon('keyboard')}</button>`,
    main: `${PREVIEW ? `<div class="nahled-pruh" data-el="zkusebni-verze">${icon('eye', 16)}<span><b>Zkušební verze</b><span class="m-hide">. Data jsou živá, změny se ukládají doopravdy.</span><span class="m-only">, živá data</span></span><a class="link" href="../atelier/">Běžný admin</a></div>` : ''}${LIVE && !CONNECTED.includes(r.id) ? `<div class="demo-banner" data-el="ukazkova-data">${icon('eye', 18)}<span>Tahle obrazovka zatím ukazuje <b>ukázková data</b>. Na živá data je napojeno: ${ALL.filter(n => CONNECTED.includes(n.id)).map(n => esc(n.label)).join(', ')}.</span></div>` : ''}${tabStrip(r.id)}${body}`,
    podil: profitPill(),
  };
}

// ---------- palette ----------
function commands() {
  const s = store.get(), cmd = [];
  ALL.forEach(n => cmd.push({ g: 'Přejít', label: n.label, ico: n.icon, hint: 'g ' + n.key, run: () => go(n.id) }));
  cmd.push(
    { g: 'Akce', label: 'Zeptat se Tužky', ico: 'spark', run: () => { go('tuzka'); setTimeout(() => document.querySelector('[data-k="tz-q"]')?.focus(), 30); } },
    { g: 'Akce', label: 'Zkontrolovat várku', ico: 'stack', hint: LIVE ? String(peek('overview')?.vyroba?.awaiting_qc ?? '') : store.batchQueue().length + ' čeká', run: () => go('varka') },
    { g: 'Akce', label: 'Přidat úkol do týmového focusu', ico: 'plus', run: () => { go('dnes'); setTimeout(() => document.querySelector('[data-k="task-new"]')?.focus(), 30); } },
    { g: 'Akce', label: 'Zkontrolovat všechny služby', ico: 'refresh', run: () => { go('provoz'); return SCREENS.provoz.act['run-checks'](); } },
    { g: 'Akce', label: 'Klávesové zkratky', ico: 'keyboard', hint: '?', run: () => set({ modal: { type: 'help' } }) },
    { g: 'Akce', label: 'Stáhnout finance jako CSV', ico: 'download', run: () => { go('finance'); return SCREENS.finance.act.csv(); } },
  );
  if (LIVE) return cmd; // objednávky a zprávy hledá hledat()
  cmd.push(
    { g: 'Akce', label: 'Obnovit ukázková data', ico: 'refresh', run: () => { store.resetDemo(); toast('Ukázková data obnovena', { ico: 'refresh' }); go('dnes'); } },
  );
  s.orders.forEach(o => { const c = store.customer(o.customerId); cmd.push({ g: 'Objednávky', label: o.id + ' · ' + c.name, sub: o.subject.label, ico: 'box', hint: store.STATUS[o.status].label, run: () => go('objednavky/' + o.id) }); });
  s.customers.forEach(c => cmd.push({ g: 'Zákazníci', label: c.name, sub: c.email + ' ' + c.city, ico: 'people', hint: c.city, run: () => go('zakaznici/' + c.id) }));
  s.threads.forEach(t => { const c = store.customer(t.customerId); cmd.push({ g: 'Zprávy', label: t.subject + ' · ' + c.name, ico: 'chat', hint: store.THREAD_STATUS[t.status], run: () => go('inbox/' + t.id) }); });
  return cmd;
}
// Živé hledání: objednávka podle čísla (s # i bez), jména bez diakritiky, e-mailu, telefonu i kódu portrétu, a zprávy.
// Seznamy se při otevření hledání samy načtou; dokud nejsou, hledání to řekne místo „nic jsme nenašli“.
const ZDROJE = [['orders', 'objednávky', () => data.orders()], ['inbox', 'zprávy', () => data.inbox()]].filter(z => data[z[0]]);
const zdroj = ([k, , f]) => { const v = use(k, f); return v; };
const kody = { mapa: null, od: null };
function kodyPortretu() { // kód portrétu seznam objednávek nenese, bere se ze stejných (už načtených) položek
  const o = peek('orders'); if (!data.items || !o || kody.od === o) return kody.mapa;
  kody.od = o; data.items().then(its => { kody.mapa = new Map(); for (const i of its || []) if (i.code) kody.mapa.set(String(i.code), String(i.shopify_order_id)); if (ui.modal?.type === 'palette') schedule(); }, () => { kody.od = null; });
  return kody.mapa;
}
const cislice = v => String(v || '').replace(/\D/g, '');
function hledat(raw) {
  const q = norm(raw).trim().replace(/^#\s*/, ''), slova = q.split(/\s+/).filter(Boolean), num = /^[+\d\s]+$/.test(q) ? cislice(q) : '', out = [];
  const ma = text => { const t = norm(text); return slova.every(w => t.includes(w)); };
  const kod = num.length >= 5 ? kodyPortretu()?.get(num) : (kodyPortretu(), null);
  const obj = [];
  for (const o of peek('orders') || []) {
    const c = cislice(o.cislo || o.id), tel = cislice(o.telefon);
    const vaha = kod === String(o.id) ? 0 : num && c === num ? 1 : num && c.startsWith(num) ? 3 : num.length >= 6 && tel.endsWith(num.replace(/^(00)?420/, '')) ? 2 : ma([o.jmeno, o.emaily, o.telefon, o.cislo].join(' ')) ? 4 : num.length >= 4 && tel.includes(num) ? 5 : 9;
    if (vaha < 9) obj.push([vaha, o]);
  }
  obj.sort((a, b) => a[0] - b[0] || String(b[1].vytvoreno).localeCompare(String(a[1].vytvoreno)));
  for (const [v, o] of obj.slice(0, 8)) out.push({ g: 'Objednávky', label: (o.cislo || '#' + o.id) + (o.jmeno ? ' · ' + o.jmeno : '') + (v === 0 ? ' · portrét ' + num : ''), ico: 'box', hint: (STAV[mainState(o.stavy)] || [''])[0], run: () => openOrder(o.id) });
  if (obj.length > 8) out.push({ g: 'Objednávky', label: `Ukázat všech ${obj.length} v Objednávkách`, ico: 'chevR', run: () => { ui.q.orders = raw.trim(); ui.f.ordStav = 'all'; ui.f.ordersLimit = 40; go('objednavky'); set({}); } });
  const zpr = (peek('inbox') || []).filter(m => (num && cislice(m.objednavka) === num) || ma([m.predmet, m.od, m.email, m.objednavka, m.uryvek].join(' ')));
  for (const m of zpr.slice(0, 6)) out.push({ g: 'Zprávy', label: (m.od || m.email || '') + ' · ' + (m.predmet || '(bez předmětu)'), ico: 'chat', hint: m.objednavka || '', run: () => go('inbox/' + m.id) });
  if (zpr.length > 6) out.push({ g: 'Zprávy', label: `Ukázat všech ${zpr.length} ve Zprávách`, ico: 'chevR', run: () => { ui.q.inbox = raw.trim(); go('inbox'); set({}); } });
  return out;
}
// Co hledání ještě nemá nebo se nenačetlo: [věta, jde zkusit znovu]
function hledaniStav() {
  const st = ZDROJE.map(z => [z[1], zdroj(z)]), ceka = st.filter(x => x[1].status === 'loading').map(x => x[0]), pad = st.filter(x => x[1].status === 'error').map(x => x[0]);
  return ceka.length ? ['Načítám ' + ceka.join(' a ') + '…', false] : pad.length ? ['Nepodařilo se načíst ' + pad.join(' a ') + '.', true] : null;
}
function paletteResults() {
  const q = norm(ui.modal.q || '').trim();
  const all = commands().filter(c => !q || norm(c.label + ' ' + (c.sub || '')).includes(q));
  if (LIVE && q) all.push(...hledat(ui.modal.q));
  const out = [];
  if (LIVE && /\d{3}/.test(q)) return [...all.filter(c => c.g === 'Objednávky'), ...all.filter(c => c.g === 'Zprávy'), ...all.filter(c => c.g === 'Přejít' || c.g === 'Akce')];
  for (const g of ['Přejít', 'Akce', 'Objednávky', 'Zákazníci', 'Zprávy']) {
    const items = all.filter(c => c.g === g);
    if (!q && (g === 'Objednávky' || g === 'Zákazníci' || g === 'Zprávy')) continue;
    out.push(...items.slice(0, q ? 9 : 12));
  }
  return out;
}
function paletteHtml() {
  const stav = LIVE ? hledaniStav() : null, q = (ui.modal.q || '').trim();
  const stavHtml = stav && (q || stav[1]) ? `<div class="pal-stav" role="status">${stav[1] ? icon('alert', 16) : '<i class="pal-toci" aria-hidden="true"></i>'}<span>${esc(stav[0])}</span>${stav[1] ? '<button type="button" class="btn btn-sm" data-act="pal-znovu">Zkusit znovu</button>' : ''}</div>` : '';
  const res = paletteResults(), sel = Math.min(ui.modal.sel || 0, Math.max(0, res.length - 1));
  let last = '';
  const list = res.map((c, i) => { const head = c.g !== last ? `<div class="pal-group" role="presentation">${c.g}</div>` : ''; last = c.g;
    return head + `<button type="button" class="pal-item" role="option" id="pal-${i}" aria-selected="${i === sel}" data-act="pal-run" data-arg="${i}">${icon(c.ico, 18)}<span class="trunc">${esc(c.label)}</span><span class="hint${c.g === 'Přejít' ? ' m-hide' : ''}">${esc(c.hint || '')}</span></button>`; }).join('');
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="palette" role="dialog" aria-modal="true" aria-label="Hledat a příkazy" data-el="prikazova-paleta" data-layer>
    <div class="pal-in">${icon('search')}<input data-k="pal-q" data-input="pal-q" data-autofocus value="${esc(ui.modal.q || '')}" placeholder="Číslo, jméno, telefon, kód…" aria-label="Hledat objednávku, zákazníka, zprávu nebo stránku" enterkeyhint="go" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-activedescendant="pal-${sel}" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="btn btn-icon btn-quiet pal-x" data-act="modal-cancel" aria-label="Zavřít hledání">${icon('x', 20)}</button></div>
    ${stavHtml}<div class="pal-list" id="pal-list" role="listbox">${list || (stav ? '' : '<div class="empty"><h3>Nic jsme nenašli</h3><p>Zkuste číslo objednávky, jméno, e-mail, telefon nebo kód portrétu.</p></div>')}</div>
    <div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> výběr</span><span><kbd>Enter</kbd> otevřít</span><span><kbd>Esc</kbd> zavřít</span></div>
  </div>`;
}

const helpHtml = () => `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog help" role="dialog" aria-modal="true" aria-labelledby="help-t" data-el="klavesove-zkratky" data-layer>
    <h2 id="help-t">Klávesové zkratky</h2>
    <div class="body"><dl class="keys">
      <div><dt><kbd>Ctrl</kbd> <kbd>K</kbd></dt><dd>Hledat a příkazy</dd></div>
      <div><dt><kbd>/</kbd></dt><dd>Hledat na obrazovce</dd></div>
      ${ALL.map(n => `<div><dt><kbd>g</kbd> <kbd>${n.key}</kbd></dt><dd>${esc(n.label)}</dd></div>`).join('')}
      <div><dt><kbd>A</kbd></dt><dd>Kontrola: schválit</dd></div>
      <div><dt><kbd>R</kbd></dt><dd>Kontrola: vrátit k úpravě</dd></div>
      <div><dt><kbd>1</kbd> až <kbd>5</kbd></dt><dd>Kontrola: důvod vrácení podle pořadí</dd></div>
      <div><dt><kbd>Z</kbd></dt><dd>Kontrola: vzít schválení zpět</dd></div>
      <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Kontrola, Zákazníci, Zeď: předchozí / další</dd></div>
      <div><dt><kbd>J</kbd> <kbd>K</kbd></dt><dd>Zprávy: další / předchozí konverzace</dd></div>
      <div><dt><kbd>R</kbd></dt><dd>Zprávy: psát odpověď</dd></div>
      <div><dt><kbd>Enter</kbd></dt><dd>Chat a Tužka: odeslat</dd></div>
      <div><dt><kbd>Ctrl</kbd> <kbd>Enter</kbd></dt><dd>Zprávy a Tužka: odeslat</dd></div>
      <div><dt><kbd>Esc</kbd></dt><dd>Zavřít detail nebo okno</dd></div>
    </dl></div>
    <div class="foot"><button type="button" class="btn btn-primary" data-act="modal-cancel" data-autofocus>Rozumím</button></div>
  </div>`;

const moreHtml = () => moreSheet(NAV, navItem, route().id);
SCREENS.menu = menuScreen(NAV, navItem); // Menu z kolečka = normální stránka (Jakub 18. 12.)

// ---------- render ----------
const app = document.getElementById('app'), layer = document.getElementById('layer');
let lastLayerKey = '', lastBaseKey = '', returnFocus = null, lastRoute = '', lastHash = '';
const SCROLLS = {}; // inner scroll positions survive a panel hidden under a picture or re-rendered

// Pád jedné obrazovky nesmí vzít s sebou menu ani ostatní stránky.
const spadla = e => { nepovedlo(e, true); return `<div class="page" data-el="stranka-spadla"><div class="card"><div class="empty"><h3>Tuhle stránku se nepodařilo zobrazit</h3><p>Ostatní stránky fungují. Zkuste ji načíst znovu, a když to nepomůže, napište to přes „Něco tu vadí?“.</p><button type="button" class="btn btn-primary" data-act="obnovit">Načíst znovu</button></div></div></div>`; };
const detailSpadl = e => { nepovedlo(e, true); return `<div class="layer-back" data-act="zavrit-detail"></div><div class="dialog" role="dialog" aria-modal="true" aria-label="Detail se nepodařilo zobrazit" data-layer><h2>Detail se nepodařilo zobrazit</h2><div class="body">Zavřete ho a otevřete znovu. Když to nepomůže, načtěte stránku znovu.</div><div class="foot"><button type="button" class="btn btn-primary" data-act="zavrit-detail" data-autofocus>Zavřít</button></div></div>`; };
const zkus = (fn, jinak) => { try { return fn(); } catch (e) { return jinak(e); } };

function render() {
  if (auth.step !== 'ok') { // api mode, not signed in yet
    const a = document.activeElement, fk = a?.dataset?.k, val = a && 'value' in a ? a.value : null;
    const keep = Object.fromEntries([...app.querySelectorAll('.gate input[type=email]')].map(i => [i.dataset.k, i.value]));
    app.className = ''; app.innerHTML = gateHtml(); layer.innerHTML = ''; app._casti = layer._html = null; lastLayerKey = lastBaseKey = ''; /* the gate replaced both: next real render must rebuild them */ document.body.style.overflow = ''; document.title = 'Přihlášení · nechsenakreslit.cz admin';
    for (const [k, v] of Object.entries(keep)) { const i = app.querySelector(`[data-k="${k}"]`); if (i) i.value = v; }
    const el = (fk && app.querySelector(`[data-k="${CSS.escape(fk)}"]`)) || app.querySelector('.gate input');
    if (el) { if (fk && el.dataset.k === fk && val != null && el.type !== 'password' && !el.value) el.value = val; /* jen stejné pole: dřív se e-mail přepsal do pole na kód */ if (!matchMedia('(pointer: coarse)').matches || el.dataset.k === fk) el.focus({ preventScroll: true }); }
    return;
  }
  const r = route(), scr = SCREENS[r.id];
  trackUse(r.id);
  queueMicrotask(() => usageSettled(r.id)); // až po vykreslení
  const ctx = { s: store.get(), r, ui, go };
  // remember focus + inner scroll
  const a = document.activeElement, fk = klic(a), klavesou = fk && zkus(() => a.matches(':focus-visible'), () => false), sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  if (lastHash !== location.hash) { zapomen(); lastHash = location.hash; } // rozepsaný text patří ke stránce, kde vznikl
  const ce = a?.dataset?.rtEd != null ? caretGet(a) : null; // caret in a formatted mail editor
  document.querySelectorAll('[data-scroll]').forEach(el => { SCROLLS[el.dataset.scroll] = el.scrollTop; });

  app.className = '';
  beginRender(); // what this render uses = what background refresh keeps fresh
  // Same markup as last time (e.g. only a dialog or the fullscreen picture closed): keep the DOM, no image reloads, no lag.
  const cast = casti(r, zkus(() => scr.render(ctx), spadla)), nova = !app._casti;
  if (nova) { app.innerHTML = KOSTRA; app._casti = {}; }
  const appSame = app._casti.main === cast.main, tataz = !nova && r.id === lastRoute;
  // iPhone (Jakub 23. 12.): po ťuknutí stránka skákala nahoru. Během výměny obsahu drží výška a pozice se vrátí;
  // při přechodu na jinou obrazovku se dál začíná nahoře.
  const keepY = !appSame && tataz ? window.scrollY : 0;
  if (keepY) app.style.minHeight = app.offsetHeight + 'px';
  for (const [k, kde] of Object.entries(KDE)) {
    if (app._casti[k] === cast[k]) continue;
    const el = app.querySelector(kde), vrat = k === 'main' && tataz ? zapamatuj(el) : null;
    vymen(el, cast[k]); app._casti[k] = cast[k]; vrat?.();
  }
  const m = ui.modal;
  const base = !m || m.over ? (r.o && r.id !== 'objednavky' ? zkus(() => orderDetail(r.o, '#/' + r.path), detailSpadl) : zkus(() => scr.layer?.(ctx) || '', detailSpadl)) : '';
  const baseKey = base ? 'd:' + r.id + '/' + r.params.join('/') + (r.o ? '?o=' + r.o : '') : '';
  const layerHtml = base + (m ? (m.type === 'confirm' ? confirmHtml(m) : m.type === 'palette' ? paletteHtml() : m.type === 'help' ? helpHtml() : m.type === 'more' ? moreHtml() : m.html?.() || '') : '');
  // Same panel re-rendered (data arrived, a picture got signed): no slide-in replay, and no DOM swap if nothing changed.
  const nextKey = m ? 'm:' + m.type : baseKey;
  if (layer._html !== layerHtml) { layer.classList.toggle('calm', !!baseKey && baseKey === lastBaseKey); layer.classList.toggle('calm-m', !!m && nextKey === lastLayerKey); const vrat = nextKey && nextKey === lastLayerKey ? zapamatuj(layer) : null; vymen(layer, layerHtml); layer._html = layerHtml; closeX(layer); vrat?.(); }
  lastBaseKey = baseKey;
  syncFlaps(); // split-flap amounts: flip only what changed since the last render
  document.body.style.overflow = layerHtml ? 'hidden' : '';
  for (const el of document.querySelectorAll('[data-css]')) for (const decl of el.dataset.css.split(';')) { const i = decl.indexOf(':'); if (i > 0) el.style.setProperty(decl.slice(0, i).trim(), decl.slice(i + 1).trim()); } // CSP-safe inline styles
  if (!appSame) czTypo(app); czTypo(layer);
  if (keepY) {
    if (window.scrollY !== keepY) window.scrollTo(0, keepY);
    clearTimeout(app._hold); app._hold = setTimeout(() => { app.style.minHeight = ''; }, 600); // než se vrátí obrázky
  }
  countryFlags(app); countryFlags(layer); loadCountries(schedule); // 🇸🇰 před číslem objednávky
  document.title = (scr.title?.(ctx) || 'Studio') + ' · nechsenakreslit.cz admin';

  document.querySelectorAll('[data-scroll]').forEach(el => { const v = SCROLLS[el.dataset.scroll]; if (v != null && el.scrollTop !== v) el.scrollTop = v; });
  const layerKey = m ? 'm:' + m.type : layerHtml ? 'd:' + r.id + '/' + r.params.join('/') + (r.o ? '?o=' + r.o : '') : '';
  if (layerKey && layerKey !== lastLayerKey) {
    if (!lastLayerKey) returnFocus = fk || returnFocus;
    if (lastLayerKey === 'm:palette') returnFocus = null; // z hledání se jde jinam
    // Na telefonu se textové pole samo neotevírá (klávesnice by zakryla půl obrazovky, Jakub 18. 12.): fokus dostane dialog.
    let af = [...layer.querySelectorAll('[data-autofocus]')].pop() || layer.querySelector('button,a,input,textarea'); // topmost layer wins
    if (af && matchMedia('(pointer: coarse)').matches && af.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,select,[contenteditable]')) { af = [...layer.querySelectorAll('[data-layer]')].pop() || null; af?.setAttribute('tabindex', '-1'); }
    af?.focus({ preventScroll: true });
  } else if (fk) {
    const el = document.querySelector(fk);
    // Pole drží kurzor vždy, tlačítko a odkaz jen při ovládání klávesnicí. Pole, které zůstalo na místě, se nechá být.
    if (el && el !== document.activeElement && (klavesou || layer.contains(el) || !el.matches('a,button'))) { el.focus({ preventScroll: true }); if (sel && 'setSelectionRange' in el) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text input */ } }
    if (el && ce != null) caretSet(el, ce);
  }
  if (!layerKey && lastLayerKey && returnFocus) { const el = document.querySelector(returnFocus); if (el && !(matchMedia('(pointer: coarse)').matches && el.matches('input,textarea'))) el.focus({ preventScroll: true }); returnFocus = null; }
  lastLayerKey = layerKey;
  const rk = r.id;
  if (rk !== lastRoute) { if (lastRoute) { app.style.minHeight = ''; window.scrollTo(0, 0); } lastRoute = rk; }
  zkus(() => scr.after?.(ctx), e => nepovedlo(e, true));
}

let queued = false; // překreslení je jen jedno za krok
const schedule = () => { if (stisk) { dluh = true; return; } if (!queued) { queued = true; queueMicrotask(() => { queued = false; render(); }); } };
store.subscribe(schedule);
store.subscribe(renderToasts); // a later change hides a stale "Zpět"
// Mezi stiskem a puštěním tlačítka se nekreslí: překreslení na pozadí by stisknuté tlačítko vyměnilo a klepnutí by propadlo
// nebo trafilo jinou položku. Nejdéle 0,4 s, dlouhá podržení (hlasovka) nečekají.
let stisk = false, stiskT, dluh = false;
const pust = () => { clearTimeout(stiskT); if (!stisk) return; stisk = false; if (dluh) { dluh = false; schedule(); } };
addEventListener('pointerdown', e => { if (e.isPrimary && !e.button && e.target.closest?.('#app a, #app button, #app [data-act], #app label, #app summary, #layer a, #layer button, #layer [data-act], #layer label')) { stisk = true; clearTimeout(stiskT); stiskT = setTimeout(pust, 400); } }, { capture: true, passive: true });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { if (stisk) { clearTimeout(stiskT); stiskT = setTimeout(pust, 30); } }, { capture: true, passive: true }); // klik přijde hned po puštění
addEventListener('click', () => { if (!stisk) return; clearTimeout(stiskT); stisk = false; if (dluh) { dluh = false; setTimeout(schedule, 0); } }, true); // dluh až po obsluze kliknutí, ta počítá s původní stránkou
onUi(schedule);
addEventListener('hashchange', () => {
  if (ui.modal?.type === 'confirm') { if (Date.now() - (ui.modal.od || 0) > 500) settle(false); } // tlačítko Zpět: potvrzení nesmí zůstat viset nad jinou stránkou
  else if (ui.modal) ui.modal = null;
  schedule();
});

// ---------- events ----------
const GLOBAL = {
  nav: el => { const m = el.dataset.arg.match(/^#\/objednavky\/#?([0-9]{1,20})$/); if (m && route().id !== 'objednavky') return openOrder(m[1]); go(el.dataset.arg.replace(/^#\//, '')); },
  palette: () => set({ modal: { type: 'palette', q: '', sel: 0 } }),
  help: () => set({ modal: { type: 'help' } }),
  napad: el => usageAct.napad(el, { screen: route().id }),
  'napad-send': () => usageAct['napad-send'](),
  theme: () => { setLook({ theme: dark() ? 'light' : 'dark' }); set({}); },
  more: () => set({ modal: { type: 'more' } }),
  'nav-fold': el => { const g = NAV.find(x => x.group === el.dataset.arg); if (!g || el.getAttribute('aria-disabled') === 'true') return; try { localStorage.setItem(foldKey(g), folded(g) ? 'open' : 'closed'); } catch { /* private mode */ } set({}); },
  'modal-cancel': () => (ui.modal?.type === 'confirm' ? settle(false) : set({ modal: null })),
  'modal-ok': (el, e) => { if (!ukvapene(e)) settle(true); },
  'toast-undo': el => undoToast(el.dataset.arg),
  'toast-close': el => dismiss(Number(el.dataset.arg)),
  'auth-login': form => signIn(form.email.value, form.password.value),
  'auth-totp': form => verifyTotp(form.code.value.replace(/\D/g, '')),
  ...gateAct,
  'auth-out': () => signOut(),
  ...rtAct,
  ...mobileAct,
  ...ucetAct,
  pcode: el => { const c = el.dataset.arg; (navigator.clipboard?.writeText(c) || Promise.reject()).then(() => toast('Kód ' + c + ' zkopírován', { ico: 'check', ms: 2000 }), () => toast('Kód portrétu: ' + c, { ms: 4000 })); },
  'pal-run': el => { const c = paletteResults()[Number(el.dataset.arg)]; set({ modal: null }); return c?.run(); },
  'pal-znovu': () => { reload('orders'); reload('inbox'); },
  'na-obsah': () => document.getElementById('main')?.focus({ preventScroll: true }),
  obnovit: async () => { clearSaved(); await new Promise(z => setTimeout(z, 250)); location.reload(); }, // uložená kopie dat může být ten důvod, proč stránka padá
  'zavrit-detail': () => { const r = route(); location.hash = '#/' + (r.o && r.id !== 'objednavky' ? r.path : r.id); },
};
// Akce, která spadne nebo jejíž čekání selže, nesmí skončit tichem. Neříká „zkuste znovu“: tisk nebo mail už mohl odejít.
function nepovedlo(e, tise = false) {
  if (e?.name === 'AbortError') return; // člověk sám zrušil sdílení nebo výběr souboru
  console.error(e); zapisChybu(e);
  if (tise) return;
  const m = String(e?.message || ''), sit = /failed to fetch|networkerror|load failed|network connection/i.test(m) || !navigator.onLine;
  const proc = sit ? 'Vypadlo připojení.' : / /.test(m) && /[ěščřžýáíéúůňťď]/i.test(m) ? m.replace(/[.\s]*$/, '.') : ''; // jen české hlášky, žádné vnitřní kódy
  toast(`Akce se nedokončila. ${proc ? proc + ' ' : ''}Než ji zopakujete, podívejte se, jestli už neproběhla.`, { tone: 'bad', ico: 'alert', ms: 9000 });
}
const hlidej = fn => { try { const p = fn(); if (typeof p?.then === 'function') p.then(null, nepovedlo); return p; } catch (e) { nepovedlo(e); } };
// Order panel over any screen: its buttons and forms come from Objednávky.
const ORDER_ACT = /^(o-print|o-addr|o-cancel|o-inv|sm-|discuss$)/;
// Druhé ťuknutí dvojkliku, pod kterým mezitím zmizelo okno nebo se stránka změnila, by spustilo něco úplně jiného.
let minule = { el: null, act: '', at: 0, x: 0, y: 0 };
document.addEventListener('click', e => {
  const p = minule; if (!p.el || p.el.isConnected || !e.clientX || performance.now() - p.at > 350 || Math.abs(e.clientX - p.x) > 24 || Math.abs(e.clientY - p.y) > 24) return;
  const el = e.target.closest?.('[data-act],a[href],button,input,label,summary');
  if (el && el.dataset.act !== p.act) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
// Any link to an order detail opens the panel over the current screen instead of switching to Objednávky.
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#/objednavky/"]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  const m = a.getAttribute('href').match(/^#\/objednavky\/#?([0-9]{1,20})$/); if (!m || route().id === 'objednavky') return;
  e.preventDefault(); e.stopImmediatePropagation(); openOrder(m[1]);
}, true);
function dispatch(name, el, e) {
  const scr = SCREENS[route().id];
  const fn = GLOBAL[name] || scr.act?.[name] || Object.values(SCREENS).find(x => x.act?.[name] && x.shared?.includes(name))?.act[name]
    || (route().o && ORDER_ACT.test(name) ? objednavky.act[name] : null);
  if (fn) { hlidej(() => fn(el, e)); return true; }
  return false;
}
document.addEventListener('click', e => {
  const el = e.target.closest?.('[data-act]');
  if (!el || el.matches('input[type=checkbox]')) return;
  minule = { el, act: el.dataset.act, at: performance.now(), x: e.clientX, y: e.clientY };
  zapomen();
  if (el.tagName === 'A' && !el.dataset.act) return;
  if (dispatch(el.dataset.act, el, e)) e.preventDefault();
});
document.addEventListener('change', e => { const el = e.target.closest?.('[data-change]'); if (el) dispatch(el.dataset.change, el, e); });
document.addEventListener('input', e => {
  const el = e.target.closest?.('[data-input]'); if (!el) return;
  if (el.dataset.input === 'pal-q') { if (ui.modal?.type !== 'palette') return; ui.modal.q = el.value; ui.modal.sel = 0; schedule(); return; }
  const r = route(), scr = SCREENS[r.id]; const fn = scr.input?.[el.dataset.input] || (r.o ? objednavky.input[el.dataset.input] : null); if (fn) hlidej(() => fn(el, e));
});
document.addEventListener('submit', e => { const f = e.target.closest('[data-submit]'); if (f) { e.preventDefault(); zapomen(); dispatch(f.dataset.submit, f, e); } });

// drag & drop (focus board)
document.addEventListener('dragstart', e => { const el = e.target.closest?.('[data-drag]'); if (!el) return; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.dataset.drag); el.classList.add('dragging'); });
document.addEventListener('dragend', e => { e.target.closest?.('[data-drag]')?.classList.remove('dragging'); document.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
document.addEventListener('dragover', e => {
  const el = e.target.closest?.('[data-drag]'); if (!el) return; e.preventDefault();
  const r = el.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
  document.querySelectorAll('.drop-before,.drop-after').forEach(x => x !== el && x.classList.remove('drop-before', 'drop-after'));
  el.classList.toggle('drop-after', after); el.classList.toggle('drop-before', !after);
});
document.addEventListener('drop', e => {
  const el = e.target.closest?.('[data-drag]'); if (!el) return; e.preventDefault();
  const id = e.dataTransfer.getData('text/plain'); if (!id || id === el.dataset.drag) return;
  const tasks = store.get().tasks, to = tasks.findIndex(t => t.id === el.dataset.drag), from = tasks.findIndex(t => t.id === id);
  let idx = to + (el.classList.contains('drop-after') ? 1 : 0); if (from < idx) idx--;
  store.actions.moveTask(id, idx); toast('Pořadí úkolů změněno', { undo: true, ico: 'grip', ms: 3500 });
});

// keyboard
let chord = null, chordT;
document.addEventListener('keydown', e => {
  if (auth.step !== 'ok') return;
  const akt = document.activeElement, typing = akt?.matches('input:not([type=checkbox]):not([type=radio]),textarea,select') || akt?.isContentEditable; // zaškrtávátko není psaní
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ui.modal?.type === 'palette' ? set({ modal: null }) : GLOBAL.palette(); return; }
  if (ui.modal?.type === 'palette') {
    const n = paletteResults().length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ui.modal.sel = ((ui.modal.sel || 0) + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(n, 1); schedule(); queueMicrotask(() => document.getElementById('pal-' + ui.modal?.sel)?.scrollIntoView({ block: 'nearest' })); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (e.isComposing) return; const c = paletteResults()[Math.min(ui.modal.sel || 0, n - 1)]; if (!c) return; set({ modal: null }); hlidej(() => c.run()); return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && document.activeElement?.hasAttribute('data-ctrl-enter')) { e.preventDefault(); document.activeElement.closest('form')?.requestSubmit(); return; }
  if (e.key === 'Escape') {
    if (ui.modal) { e.preventDefault(); GLOBAL['modal-cancel'](); return; }
    const r = route(), scr = SCREENS[r.id];
    if (r.o && r.id !== 'objednavky') { e.preventDefault(); location.hash = '#/' + r.path; return; }
    if (scr.escape?.(r)) { e.preventDefault(); return; }
    if (r.params.length && scr.layer) { e.preventDefault(); go(r.id); return; }
  }
  if (e.key === 'Tab' && layer.firstElementChild) { // keep focus inside the topmost open layer (zvětšená fotka leží nad detailem)
    const f = [...([...layer.querySelectorAll('[data-layer]')].pop() || layer).querySelectorAll('a[href],button:not([disabled]),input,textarea,select,[tabindex]:not([tabindex="-1"])')].filter(x => x.getClientRects().length); // offsetParent je u position: fixed vždy null
    if (f.length) { const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === f.length - 1 || i === -1)) { e.preventDefault(); f[0].focus(); } }
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || ui.modal) return;
  if (layer.firstElementChild && !SCREENS[route().id].keysInLayer) return;
  if (chord === 'g') { const n = ALL.find(x => x.key === e.key); chord = null; if (n) { e.preventDefault(); go(n.id); } return; }
  if (e.key === 'g') { chord = 'g'; clearTimeout(chordT); chordT = setTimeout(() => (chord = null), 1000); return; }
  if (e.key === '/') { const s = document.querySelector('[data-search]'); if (s) { e.preventDefault(); s.focus(); s.select?.(); } return; }
  if (e.key === '?') { e.preventDefault(); GLOBAL.help(); return; }
  if (e.repeat && !e.key.startsWith('Arrow')) return; // přidržené A nesmí schválit celou řadu portrétů
  hlidej(() => SCREENS[route().id].keys?.(e));
});

// a style image that fails to load leaves the plain tile behind it
document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement) e.target.classList.add('img-failed'); }, true);

// Starý cachovací service worker (sw.js) je vypnutý (iPhone 18. 12.): kdo ho má, ten se ho zbaví.
// push-sw.js (jen notifikace, bez cache) zůstává.
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => { const u = (r.active || r.waiting || r.installing)?.scriptURL || ''; if (!/push-sw\.js/.test(u)) r.unregister(); })).catch(() => {});
// Bez připojení: jasný proužek nahoře místo ticha. Po návratu se data sama načtou znovu.
const sit = document.createElement('div'); sit.id = 'sit'; sit.setAttribute('role', 'status'); document.body.prepend(sit);
let sitT;
function pripojeni(e) {
  clearTimeout(sitT); const pryc = !navigator.onLine;
  if (!pryc && !e) return;
  document.body.classList.toggle('bez-site', pryc || !!e);
  sit.className = pryc ? 'je-pryc' : 'je-zpet'; sit.textContent = pryc ? 'Bez připojení. Vidíte poslední načtená data, změny se teď neuloží.' : 'Připojení je zpět, načítám čerstvá data.';
  if (!pryc) { reload(); sitT = setTimeout(() => { document.body.classList.remove('bez-site'); sit.textContent = ''; }, 2500); }
}
addEventListener('offline', pripojeni); addEventListener('online', pripojeni); pripojeni();

await hydrate(); // saved data from last time: first screen shows at once, then refreshes
authInit();
startTasksSync();
render();
initPush();
onUi(pushAsk); pushAsk();
renderToasts();
