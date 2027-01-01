// Studio app: hash router, shell, one render loop, event delegation, keyboard, command palette.
import * as store from './store.js';
import { ui, set, onUi, toast, undoToast, dismiss, settle, confirmHtml, renderToasts } from './ui.js';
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
import pozadavky, { waiting as devWaiting, isOwner } from './screens/pozadavky.js';
import { maybeAsk as pushAsk, initPush } from './push.js';
import { tabbarHtml, moreHtml as moreSheet, menuScreen, act as mobileAct } from './mobile.js';
import { gateHtml, act as gateAct } from './screens/prihlaseni.js';
import { auth, init as authInit, signIn, verifyTotp, signOut } from './auth.js';
import { mode, data } from './data/index.js';
import { CONNECTED, LIVE } from './config.js';
import { peek, use, beginRender, hydrate } from './remote.js';
import { syncFlaps } from './flap.js';
import { act as rtAct, caretGet, caretSet } from './richtext.js';
import { available as tuzkaOn } from './tuzka.js';
import { profitPill } from './profit-pill.js';
import { startTasksSync } from './tasks-sync.js';
import './tray.js';
import './pull.js'; // spodní panely na telefonu jako v iOS
import { load as loadCountries, flags as countryFlags } from './zeme.js';
import { settled as usageSettled, track as trackUse, button as napadBtn, act as usageAct, PREVIEW } from './usage.js';

const SCREENS = { dnes, varka: data.items ? varkaLive : varka, objednavky, inbox, zakaznici: data.sessions ? zakazniciLive : zakaznici, finance: data.finance ? financeLive : finance, provoz: data.health ? provozLive : provoz, styly, tuzka, zed, 'zpetna-vazba': zpetnaVazba, kukatko, gls, tisk, chat, mini, videa: videaQr, zalohy, navrhy, kalendar, pozadavky };
// In live modes the counts come from the live overview; sample counts would lie.
const liveInbox = () => { const n = waitingCount(); if (n != null) return n; const p = peek('overview')?.podpora; return p ? (p.awaiting_approval || 0) + (p.needs_review || 0) + (p.new || 0) : 0; };
// Fulfilment (Jakub 18. 12.): sekce výroby a odbavení v jedné rozbalovací skupině, nově s Fulfilment 2.0 (tisk přes API).
// Menu (Jakub 18. 12.): Dnes jen jako homepage pod logem, Tužka samostatně, všechny skupiny rozbalovací.
const HOME = { id: 'dnes', label: 'Dnes', icon: 'sun', key: 'd' };
// Menu podle skutečného používání (23. 12., měřeno z volání serveru za 2 dny): nahoře jen stránky, které tým otevírá denně.
// Zbytek je pod „Další“ (sbalené). Pořadí hlídá denní úloha z tabulky private.admin_usage.
// Menu 24. 12. (Jakub): krátké české názvy, pořadí podle práce (zpráva → kontrola → tisk → zásilka), skupiny vždy otevřené, jen málo používané pod „Další“.
// Menu 1. 1. 2027 (Jakub: admin jednodušší, věci sloučit): 16 položek → 10. Co se používá spolu, je jedna položka se záložkami
// (Objednávky a Zákazníci, Výroba s kalendářem, Ohlasy s Mini zdarma, Web a provoz). Žádná stránka nezmizela, adresy platí dál.
const NAV = [
  { group: 'Denně', items: [
    { id: 'inbox', label: 'Zprávy', icon: 'mail', key: 'i', count: () => (LIVE ? liveInbox() : store.unreadCount()) },
    { id: 'varka', label: 'Výroba', icon: 'printer', tabs: [
      { id: 'varka', label: 'Kontrola', icon: 'check', key: 'v', count: () => (LIVE ? (peek('overview')?.vyroba?.awaiting_qc || 0) : data.items ? 0 : store.batchQueue().length) },
      { id: 'tisk', label: 'Tisk', icon: 'printer', key: 'u', count: () => (LIVE ? (peek('mge-overview')?.counts?.needs_review || 0) : 0) },
      { id: 'gls', label: 'Zásilky', icon: 'truck', key: 'l' },
      { id: 'kalendar', label: 'Kalendář', icon: 'calendar', key: 'j' },
    ] },
    { id: 'objednavky', label: 'Objednávky', icon: 'box', tabs: [
      { id: 'objednavky', label: 'Objednávky', icon: 'box', key: 'o' },
      { id: 'zakaznici', label: 'Zákazníci', icon: 'people', key: 'z' },
    ] },
    { id: 'zed', label: 'Zeď', icon: 'grid', key: 'w' }, // vlastní položka (Jakub 25. 12.: „ztratila se nám wall“, byla schovaná v Další → Ohlasy)
  ] },
  { group: 'Tým', items: [
    { id: 'chat', label: 'Chat', icon: 'chat', key: 'c' },
    { id: 'tuzka', label: 'Tužka', icon: 'pencil', key: 't' },
    { id: 'navrhy', label: 'Návrhy', icon: 'image', tabs: [
      { id: 'navrhy', label: 'Návrhy webu', icon: 'image', key: 'n', count: () => (LIVE && data.webProposals ? use('web-proposals', () => data.webProposals()).data?.pending || 0 : 0) },
      { id: 'pozadavky', label: 'Požadavky', icon: 'spark', key: 'e', get hidden() { return !isOwner(); }, count: devWaiting },
    ] },
  ] },
  { group: 'Firma', items: [
    { id: 'finance', label: 'Peníze', icon: 'coins', key: 'f' },
    { id: 'zpetna-vazba', label: 'Ohlasy', icon: 'star', tabs: [
      { id: 'zpetna-vazba', label: 'Recenze', icon: 'star', key: 'r', count: () => (LIVE ? peek('feedback')?.counts?.pending || 0 : 0) },
      { id: 'videa', label: 'Videa', icon: 'play', key: 'q', count: () => (LIVE ? peek('qr-videos')?.counts?.pending || 0 : 0) },
      { id: 'mini', label: 'Mini zdarma', icon: 'heart', key: 'm' },
    ] },
    { id: 'provoz', label: 'Web a provoz', icon: 'pulse', tabs: [
      { id: 'provoz', label: 'Provoz', icon: 'pulse', key: 'p', dot: () => (data.health ? healthBad() : !LIVE && store.get().services.some(s => s.status !== 'ok')) },
      { id: 'styly', label: 'Styly', icon: 'palette', key: 's' },
      { id: 'kukatko', label: 'Kukátko', icon: 'search', key: 'k' },
      { id: 'zalohy', label: 'Zálohy webu', icon: 'undo', key: 'b' },
    ] },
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
const flat = n => n.tabs?.filter(t => !t.hidden) || [n];
const tabsOf = id => NAV.flatMap(g => g.items).find(n => n.tabs?.some(t => t.id === id))?.tabs.filter(t => !t.hidden) || null;
const tabStrip = id => { const ts = tabsOf(id); return ts?.length > 1 ? `<nav class="page-tabs${ts.length > 3 ? ' is-4' : ''}" aria-label="Části stránky" data-el="zalozky">${ts.map(t => { const c = t.count?.() || 0; return `<a href="#/${t.id}" ${t.id === id ? 'aria-current="page"' : ''}>${icon(t.icon, 16)}<span>${esc(t.label)}</span>${c ? `<b>${c}</b>` : ''}</a>`; }).join('')}</nav>` : ''; };
const ALL = [HOME, ...NAV.flatMap(g => g.items.flatMap(flat))]; // HOME is not in the menu (logo opens it), but stays a screen + g d shortcut

const route = () => routeOf(SCREENS);

const navItem = (n, cur) => {
  if (n.hidden) return '';
  const c = n.tabs ? n.tabs.reduce((x, t) => x + (t.count?.() || 0), 0) : n.count?.() || 0, dot = n.dot?.() || n.tabs?.some(t => t.dot?.()), on = cur === n.id || !!n.tabs?.some(t => t.id === cur);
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

function shell(r, body) {
  const me = store.member(store.ME);
  return `<div class="shell">
    <nav class="rail" aria-label="Hlavní navigace" data-el="navigace" data-scroll="rail">
      ${brand()}
      <div class="rail-top" data-el="ucet-a-hledani">
        ${account(me)}
        <button type="button" class="search-btn" data-act="palette" data-el="hledat" title="Hledat a příkazy (Ctrl K)">${icon('search', 18)}<span>Hledat</span><kbd>Ctrl K</kbd></button>
      </div>
      ${NAV.map(g => navGroup(g, r.id)).join('')}
      <div class="nav-group nav-bare nav-foot">${napadBtn()}</div>
    </nav>
    <header class="topbar">${brand('top')}
      <button type="button" class="btn btn-icon btn-quiet" data-act="palette" aria-label="Hledat a příkazy">${icon('search')}</button>
      ${accountIcon()}
      <button type="button" class="btn btn-icon btn-quiet" data-act="help" aria-label="Klávesové zkratky">${icon('keyboard')}</button></header>
    <main class="main" id="main" data-el="obsah">${PREVIEW ? `<div class="nahled-pruh" data-el="zkusebni-verze">${icon('eye', 16)}<span><b>Zkušební verze.</b> Data jsou živá, změny se ukládají doopravdy.</span><a class="link" href="${location.pathname.includes('/pozadavek/') ? '../' : ''}../atelier/">Zpět do běžného adminu</a></div>` : ''}${LIVE && !CONNECTED.includes(r.id) ? `<div class="demo-banner" data-el="ukazkova-data">${icon('eye', 18)}<span>Tahle obrazovka zatím ukazuje <b>ukázková data</b>. Na živá data je napojeno: ${ALL.filter(n => CONNECTED.includes(n.id)).map(n => esc(n.label)).join(', ')}.</span></div>` : ''}${tabStrip(r.id)}${body}</main>
    ${tabbarHtml(r, ALL)}
  </div>`;
}

// ---------- palette ----------
function commands() {
  const s = store.get(), cmd = [];
  ALL.forEach(n => cmd.push({ g: 'Přejít', label: n.label, ico: n.icon, hint: 'g ' + n.key, run: () => go(n.id) }));
  cmd.push(
    { g: 'Akce', label: 'Zeptat se Tužky', ico: 'spark', run: () => { go('tuzka'); setTimeout(() => document.querySelector('[data-k="tz-q"]')?.focus(), 30); } },
    { g: 'Akce', label: 'Zkontrolovat várku', ico: 'stack', hint: LIVE ? String(peek('overview')?.vyroba?.awaiting_qc ?? '') : store.batchQueue().length + ' čeká', run: () => go('varka') },
    { g: 'Akce', label: 'Přidat úkol do týmového focusu', ico: 'plus', run: () => { go('dnes'); setTimeout(() => document.querySelector('[data-k="task-new"]')?.focus(), 30); } },
    { g: 'Akce', label: 'Zkontrolovat všechny služby', ico: 'refresh', run: () => { go('provoz'); SCREENS.provoz.act['run-checks'](); } },
    { g: 'Akce', label: 'Stáhnout finance jako CSV', ico: 'download', run: () => { go('finance'); SCREENS.finance.act.csv(); } },
    { g: 'Akce', label: 'Klávesové zkratky', ico: 'keyboard', hint: '?', run: () => set({ modal: { type: 'help' } }) },
  );
  if (!LIVE) cmd.push({ g: 'Akce', label: 'Obnovit ukázková data', ico: 'refresh', run: () => { store.resetDemo(); toast('Ukázková data obnovena', { ico: 'refresh' }); go('dnes'); } });
  if (LIVE) {
    (peek('orders') || []).forEach(o => cmd.push({ g: 'Objednávky', label: (o.cislo || '#' + o.id) + (o.jmeno ? ' · ' + o.jmeno : ''), sub: [o.emaily, o.telefon].filter(Boolean).join(' '), ico: 'box', hint: '', run: () => openOrder(o.id) }));
    (peek('inbox') || []).forEach(m => cmd.push({ g: 'Zprávy', label: (m.predmet || '(bez předmětu)') + ' · ' + (m.od || ''), ico: 'chat', hint: '', run: () => go('inbox/' + m.id) }));
    return cmd;
  }
  s.orders.forEach(o => { const c = store.customer(o.customerId); cmd.push({ g: 'Objednávky', label: o.id + ' · ' + c.name, sub: o.subject.label, ico: 'box', hint: store.STATUS[o.status].label, run: () => go('objednavky/' + o.id) }); });
  s.customers.forEach(c => cmd.push({ g: 'Zákazníci', label: c.name, sub: c.email + ' ' + c.city, ico: 'people', hint: c.city, run: () => go('zakaznici/' + c.id) }));
  s.threads.forEach(t => { const c = store.customer(t.customerId); cmd.push({ g: 'Zprávy', label: t.subject + ' · ' + c.name, ico: 'chat', hint: store.THREAD_STATUS[t.status], run: () => go('inbox/' + t.id) }); });
  return cmd;
}
function paletteResults() {
  const q = norm(ui.modal.q || '');
  const all = commands().filter(c => !q || norm(c.label + ' ' + (c.sub || '')).includes(q));
  const out = [];
  for (const g of ['Přejít', 'Akce', 'Objednávky', 'Zákazníci', 'Zprávy']) {
    const items = all.filter(c => c.g === g);
    if (!q && (g === 'Objednávky' || g === 'Zákazníci' || g === 'Zprávy')) continue;
    out.push(...items.slice(0, q ? 6 : 12));
  }
  return out;
}
function paletteHtml() {
  const res = paletteResults(), sel = Math.min(ui.modal.sel || 0, Math.max(0, res.length - 1));
  let last = '';
  const list = res.map((c, i) => { const head = c.g !== last ? `<div class="pal-group" role="presentation">${c.g}</div>` : ''; last = c.g;
    return head + `<button type="button" class="pal-item" role="option" id="pal-${i}" aria-selected="${i === sel}" data-act="pal-run" data-arg="${i}">${icon(c.ico, 18)}<span class="trunc">${esc(c.label)}</span><span class="hint">${esc(c.hint || '')}</span></button>`; }).join('');
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="palette" role="dialog" aria-modal="true" aria-label="Hledat a příkazy" data-el="prikazova-paleta" data-layer>
    <div class="pal-in">${icon('search')}<input data-k="pal-q" data-input="pal-q" data-autofocus value="${esc(ui.modal.q || '')}" placeholder="Hledat objednávku, zákazníka nebo příkaz…" aria-label="Hledat" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-activedescendant="pal-${sel}" autocomplete="off"></div>
    <div class="pal-list" id="pal-list" role="listbox">${list || '<div class="empty"><h3>Nic jsme nenašli</h3><p>Zkuste číslo objednávky nebo jméno zákazníka.</p></div>'}</div>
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
      <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Kontrola: předchozí / další</dd></div>
      <div><dt><kbd>Ctrl</kbd> <kbd>Enter</kbd></dt><dd>Tužka: odeslat dotaz</dd></div>
      <div><dt><kbd>Esc</kbd></dt><dd>Zavřít detail nebo okno</dd></div>
    </dl></div>
    <div class="foot"><button type="button" class="btn btn-primary" data-act="modal-cancel" data-autofocus>Rozumím</button></div>
  </div>`;

const moreHtml = () => moreSheet(NAV, navItem, route().id);
SCREENS.menu = menuScreen(NAV, navItem); // Menu z kolečka = normální stránka (Jakub 18. 12.)

// ---------- render ----------
const app = document.getElementById('app'), layer = document.getElementById('layer');
let lastLayerKey = '', lastBaseKey = '', returnFocus = null, lastRoute = '';
const SCROLLS = {}; // inner scroll positions survive a panel hidden under a picture or re-rendered

// Rozepsané datum (Peníze): Chrome hlásí change po každé platné číslici a nové innerHTML by pole zničilo (fokus pryč,
// kalendář se zavře). Vymění se proto všechno okolo, živé pole a jeho rodiče zůstanou na místě. false = nejde to.
function patchAround(root, html, live) {
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  const found = [...tpl.content.querySelectorAll('input[type=date][data-change]')].filter(x => x.dataset.change === live.dataset.change);
  if (found.length !== 1) return false;
  const pairs = [], was = live.getAttribute('value');
  let o = live, n = found[0];
  for (; o !== root && n !== tpl.content; o = o.parentNode, n = n.parentNode) { if (o.nodeName !== n.nodeName) return false; pairs.push([o, n]); }
  if (o !== root || n !== tpl.content) return false;
  for (const [o, n] of pairs) {
    const p = o.parentNode;
    while (o.previousSibling) o.previousSibling.remove();
    while (o.nextSibling) o.nextSibling.remove();
    while (n.previousSibling) p.insertBefore(n.previousSibling, p.firstChild);
    while (n.nextSibling) p.appendChild(n.nextSibling);
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
  }
  const now = live.getAttribute('value'); // hodnotu v poli přepsat, jen když ji změnila aplikace
  if (now !== was && live.value !== now) live.value = now;
  return true;
}

function render() {
  if (auth.step !== 'ok') { // api mode, not signed in yet
    const a = document.activeElement, fk = a?.dataset?.k, val = a && 'value' in a ? a.value : null;
    const keep = Object.fromEntries([...app.querySelectorAll('.gate input[type=email]')].map(i => [i.dataset.k, i.value]));
    app.className = ''; app.innerHTML = gateHtml(); layer.innerHTML = ''; app._html = layer._html = null; lastLayerKey = lastBaseKey = ''; /* the gate replaced both: next real render must rebuild them */ document.body.style.overflow = ''; document.title = 'Přihlášení · nechsenakreslit.cz admin';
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
  const a = document.activeElement, fk = a?.dataset?.k, sel = a && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  const ce = a?.dataset?.rtEd != null ? caretGet(a) : null; // caret in a formatted mail editor
  document.querySelectorAll('[data-scroll]').forEach(el => { SCROLLS[el.dataset.scroll] = el.scrollTop; });

  app.className = '';
  beginRender(); // what this render uses = what background refresh keeps fresh
  // Same markup as last time (e.g. only a dialog or the fullscreen picture closed): keep the DOM, no image reloads, no lag.
  const appHtml = shell(r, scr.render(ctx)) + profitPill(), appSame = app._html === appHtml;
  // iPhone (Jakub 23. 12.): po ťuknutí stránka skákala nahoru. Během výměny obsahu drží výška a pozice se vrátí;
  // při přechodu na jinou obrazovku se dál začíná nahoře.
  const keepY = !appSame && r.id === lastRoute ? window.scrollY : 0;
  if (keepY) app.style.minHeight = app.offsetHeight + 'px';
  if (!appSame) {
    const dateLive = r.id === lastRoute && a && app.contains(a) && a.matches('input[type=date][data-change]');
    if (!(dateLive && patchAround(app, appHtml, a))) app.innerHTML = appHtml;
    app._html = appHtml;
  }
  const m = ui.modal;
  const base = !m || m.over ? (r.o && r.id !== 'objednavky' ? orderDetail(r.o, '#/' + r.path) : scr.layer?.(ctx) || '') : '';
  const baseKey = base ? 'd:' + r.id + '/' + r.params.join('/') + (r.o ? '?o=' + r.o : '') : '';
  const layerHtml = base + (m ? (m.type === 'confirm' ? confirmHtml(m) : m.type === 'palette' ? paletteHtml() : m.type === 'help' ? helpHtml() : m.type === 'more' ? moreHtml() : m.html?.() || '') : '');
  // Same panel re-rendered (data arrived, a picture got signed): no slide-in replay, and no DOM swap if nothing changed.
  const nextKey = m ? 'm:' + m.type : baseKey;
  if (layer._html !== layerHtml) { layer.classList.toggle('calm', !!baseKey && baseKey === lastBaseKey); layer.classList.toggle('calm-m', !!m && nextKey === lastLayerKey); layer.innerHTML = layerHtml; layer._html = layerHtml; closeX(layer); }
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
    // Na telefonu se textové pole samo neotevírá (klávesnice by zakryla půl obrazovky, Jakub 18. 12.): fokus dostane dialog.
    let af = [...layer.querySelectorAll('[data-autofocus]')].pop() || layer.querySelector('button,a,input,textarea'); // topmost layer wins
    if (af && matchMedia('(pointer: coarse)').matches && af.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea,select,[contenteditable]')) { af = [...layer.querySelectorAll('[data-layer]')].pop() || null; af?.setAttribute('tabindex', '-1'); }
    af?.focus({ preventScroll: true });
  } else if (fk) {
    const el = document.querySelector(`[data-k="${CSS.escape(fk)}"]`);
    if (el) { el.focus({ preventScroll: true }); if (sel && 'setSelectionRange' in el) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text input */ } }
    if (el && ce != null) caretSet(el, ce);
  }
  if (!layerKey && lastLayerKey && returnFocus) { document.querySelector(`[data-k="${CSS.escape(returnFocus)}"]`)?.focus({ preventScroll: true }); returnFocus = null; }
  lastLayerKey = layerKey;
  const rk = r.id;
  if (rk !== lastRoute) { if (lastRoute) { app.style.minHeight = ''; window.scrollTo(0, 0); } lastRoute = rk; }
  scr.after?.(ctx);
}

let queued = false;
const schedule = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; render(); }); } };
store.subscribe(schedule);
store.subscribe(renderToasts); // a later change hides a stale "Zpět"
onUi(schedule);
addEventListener('hashchange', () => { if (ui.modal && ui.modal.type !== 'confirm') ui.modal = null; schedule(); });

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
  'modal-ok': () => settle(true),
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
  'pal-run': el => { const c = paletteResults()[Number(el.dataset.arg)]; set({ modal: null }); c?.run(); },
};
// Order panel over any screen: its buttons and forms come from Objednávky.
const ORDER_ACT = /^(o-print|o-addr|o-cancel|o-inv|sm-|discuss$)/;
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
  if (fn) { fn(el, e); return true; }
  return false;
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.matches('input[type=checkbox]')) return;
  if (el.tagName === 'A' && !el.dataset.act) return;
  if (dispatch(el.dataset.act, el, e)) e.preventDefault();
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]'); if (!el) return;
  // U data Chrome hlásí change uprostřed přeskoku na další část (fokus chvíli nikde): překreslit až po něm.
  if (el.matches('input[type=date]')) setTimeout(() => dispatch(el.dataset.change, el, e)); else dispatch(el.dataset.change, el, e);
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-input]'); if (!el) return;
  if (el.dataset.input === 'pal-q') { ui.modal.q = el.value; ui.modal.sel = 0; schedule(); return; }
  const r = route(), scr = SCREENS[r.id]; (scr.input?.[el.dataset.input] || (r.o ? objednavky.input[el.dataset.input] : null))?.(el, e);
});
document.addEventListener('submit', e => { const f = e.target.closest('[data-submit]'); if (f) { e.preventDefault(); dispatch(f.dataset.submit, f, e); } });

// drag & drop (focus board)
document.addEventListener('dragstart', e => { const el = e.target.closest?.('[data-drag]'); if (!el) return; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.dataset.drag); el.classList.add('dragging'); });
document.addEventListener('dragend', e => { e.target.closest?.('[data-drag]')?.classList.remove('dragging'); document.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
document.addEventListener('dragover', e => {
  const el = e.target.closest('[data-drag]'); if (!el) return; e.preventDefault();
  const r = el.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
  document.querySelectorAll('.drop-before,.drop-after').forEach(x => x !== el && x.classList.remove('drop-before', 'drop-after'));
  el.classList.toggle('drop-after', after); el.classList.toggle('drop-before', !after);
});
document.addEventListener('drop', e => {
  const el = e.target.closest('[data-drag]'); if (!el) return; e.preventDefault();
  const id = e.dataTransfer.getData('text/plain'); if (!id || id === el.dataset.drag) return;
  const tasks = store.get().tasks, to = tasks.findIndex(t => t.id === el.dataset.drag), from = tasks.findIndex(t => t.id === id);
  let idx = to + (el.classList.contains('drop-after') ? 1 : 0); if (from < idx) idx--;
  store.actions.moveTask(id, idx); toast('Pořadí úkolů změněno', { undo: true, ico: 'grip', ms: 3500 });
});

// keyboard
let chord = null, chordT;
document.addEventListener('keydown', e => {
  if (auth.step !== 'ok') return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ui.modal?.type === 'palette' ? set({ modal: null }) : GLOBAL.palette(); return; }
  if (ui.modal?.type === 'palette') {
    const n = paletteResults().length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ui.modal.sel = ((ui.modal.sel || 0) + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(n, 1); schedule(); queueMicrotask(() => document.getElementById('pal-' + ui.modal?.sel)?.scrollIntoView({ block: 'nearest' })); return; }
    if (e.key === 'Enter') { e.preventDefault(); const c = paletteResults()[Math.min(ui.modal.sel || 0, n - 1)]; set({ modal: null }); c?.run(); return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && document.activeElement?.hasAttribute('data-ctrl-enter')) { e.preventDefault(); document.activeElement.closest('form')?.requestSubmit(); return; }
  if (e.key === 'Escape') {
    if (ui.modal) { e.preventDefault(); GLOBAL['modal-cancel'](); return; }
    const r = route(), scr = SCREENS[r.id];
    if (r.o && r.id !== 'objednavky') { e.preventDefault(); location.hash = '#/' + r.path; return; }
    if (scr.escape?.(r)) { e.preventDefault(); return; }
    if (r.params.length && scr.layer) { e.preventDefault(); go(r.id); return; }
  }
  if (e.key === 'Tab' && layer.firstElementChild) { // keep focus inside the open layer
    const f = [...layer.querySelectorAll('a[href],button:not([disabled]),input,textarea,select,[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
    if (f.length) { const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === f.length - 1 || i === -1)) { e.preventDefault(); f[0].focus(); } }
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || ui.modal) return;
  if (layer.firstElementChild && !SCREENS[route().id].keysInLayer) return;
  if (chord === 'g') { const n = ALL.find(x => x.key === e.key); chord = null; if (n) { e.preventDefault(); go(n.id); } return; }
  if (e.key === 'g') { chord = 'g'; clearTimeout(chordT); chordT = setTimeout(() => (chord = null), 1000); return; }
  if (e.key === '/') { const s = document.querySelector('[data-search]'); if (s) { e.preventDefault(); s.focus(); s.select?.(); } return; }
  if (e.key === '?') { e.preventDefault(); GLOBAL.help(); return; }
  SCREENS[route().id].keys?.(e);
});

// a style image that fails to load leaves the plain tile behind it
document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement) e.target.classList.add('img-failed'); }, true);

// Starý cachovací service worker (sw.js) je vypnutý (iPhone 18. 12.): kdo ho má, ten se ho zbaví.
// push-sw.js (jen notifikace, bez cache) zůstává.
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => { const u = (r.active || r.waiting || r.installing)?.scriptURL || ''; if (!/push-sw\.js/.test(u)) r.unregister(); })).catch(() => {});
await hydrate(); // saved data from last time: first screen shows at once, then refreshes
authInit();
startTasksSync();
render();
initPush();
onUi(pushAsk); pushAsk();
renderToasts();
