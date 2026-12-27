// Remote resources (data layer results) with stale-while-revalidate. Screens call use(key, loader) during render:
// it returns { status: 'loading'|'ok'|'error', data, error, at } and re-renders through ui.refresh when the state changes.
import { refresh } from './ui.js';

const cache = new Map();

// Data stay on the device (Jakub 18. 12.): the last results are kept in IndexedDB per signed-in account, so the admin opens
// instantly with what was on screen last time and refreshes in the background. Signing out wipes them.
// Own store since version 11: the older admin runs on the same address and must not read data in the newer shape.
const DB = 'atelier-cache-11', OLD_DB = 'atelier-cache', ST = 'r', MAX_CHARS = 8_000_000; // the order list grows: over the old, smaller limit it silently stopped being saved
const LINKS = /^(sig|sigA|sbimg):/; // signed picture addresses die after an hour: saving them only brought broken pictures back
const DETAIL = /^(message|cust|order|hori-order|sess|gal|pmgal|refs|smail|ship|fail|kukatko):/; // one customer, one order: kept for a day, the rest for a week
const nobody = () => { try { return localStorage.getItem('nsl-admin-auth') === null; } catch { return false; } }; // really signed out, not just offline
const owner = () => { try { return String(JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.email || '').toLowerCase(); } catch { return ''; } };
let dbp = null;
const db = () => dbp || (dbp = new Promise((ok, no) => { try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } }));
const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(ST, mode); const r = fn(t.objectStore(ST)); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); }); };
const dirty = new Set(); let saveT = null;
function persist(key) {
  if (LINKS.test(key)) return;
  dirty.add(key); clearTimeout(saveT);
  saveT = setTimeout(() => {
    const who = owner(); if (!who) return;
    const keys = [...dirty]; dirty.clear();
    tx('readwrite', s => { for (const k of keys) { const r = cache.get(k); if (!r || r.status !== 'ok') continue; let j; try { j = JSON.stringify(r.data); } catch { continue; } r.keptAt = r.okAt; if (j.length < MAX_CHARS) s.put({ who, at: r.okAt, j }, k); else s.delete(k); /* too big: better nothing than a copy from last week */ } }).catch(() => {});
  }, 1200);
}
// Before the first render: put the saved results back as stale data (shown at once, refreshed right away).
export async function hydrate() {
  if (typeof indexedDB === 'undefined') return 0;
  const who = owner(); if (!who) { if (nobody()) clear(); return 0; } // signed out elsewhere (older admin, another tab): customers' data must not stay on the device
  try {
    let vals, keys;
    const saved = tx('readonly', s => { vals = s.getAll(); keys = s.getAllKeys(); }).then(() => { // cleaning runs even when the race below is lost, otherwise a big store would stay big and lose every time
      const rows = keys.result.map((k, i) => ({ k, v: vals.result[i] })), good = ({ k, v }) => v && !LINKS.test(k) && Date.now() - v.at < (DETAIL.test(k) ? 1 : 7) * 864e5;
      const old = rows.filter(x => !good(x)); if (old.length) tx('readwrite', s => old.forEach(x => s.delete(x.k))).catch(() => {});
      return rows.filter(good);
    });
    const rows = await Promise.race([saved, new Promise(r => setTimeout(() => r(null), 800))]);
    if (!rows) return 0;
    let n = 0;
    for (const { k, v } of rows) { if (v.who !== who || cache.has(k)) continue; try { cache.set(k, { key: k, status: 'ok', data: JSON.parse(v.j), error: null, at: 0, okAt: v.at, keptAt: v.at, saved: true, busy: false }); n++; } catch { /* broken entry */ } }
    return n;
  } catch { return 0; }
}
const MAX_AGE = 60_000, RETRY = 30_000; // RETRY: a failed load is tried again after this (screen open or reopened)
// Numbers that sit in the menu or on the profit pill of every screen do not need a fresh answer each minute; on their own page they do.
const at = re => re.test(location.hash);
const maxAge = r => (r.data == null && LINKS.test(r.key) ? RETRY : /^(finance|payouts|capital)$/.test(r.key) && !at(/^#\/finance/) ? 5 * 60_000 : r.key === 'web-proposals' && !at(/^#\/navrhy/) ? 10 * 60_000
  : /^(team$|styles)/.test(r.key) ? 10 * 60_000 : LINKS.test(r.key) ? 4 * 60_000 : MAX_AGE); // signed links live 60 min, api.js keeps them 55
const due = r => !r.busy && (r.status === 'loading' || Date.now() - r.at > (r.status === 'error' || r.error ? RETRY : maxAge(r)));
// Render epoch: main.js bumps it before every full render, use() stamps each resource with it. The resources stamped with
// the current epoch are exactly what is on screen now, even if nothing re-rendered for a long time (unchanged data).
let epoch = 0;
export const beginRender = () => { epoch++; };

export function use(key, loader) {
  let r = cache.get(key);
  if (!r) { r = { status: 'loading', data: null, error: null, at: 0, okAt: 0, busy: false }; cache.set(key, r); }
  r.key = key;
  r.loader = loader; r.epoch = epoch;
  if (due(r)) run(r);
  return r;
}
function run(r) {
  r.busy = true; r.stale = false; r.began = Date.now();
  let p, changed = false;
  try { p = Promise.resolve(r.loader()); } catch (e) { p = Promise.reject(e); }
  p.then(d => {
    // Something was saved while this answer was on its way: it shows the state before that. Drop it and ask again (once, then take what comes).
    if (r.stale && r.data != null && !r.again) { r.again = true; return; }
    changed = !!r.error || !(r.status === 'ok' && same(r.data, d));
    r.data = d; r.status = 'ok'; r.error = null; r.again = r.saved = false; r.at = r.okAt = Date.now();
    if (changed || r.okAt - (r.keptAt || 0) > 10 * 60_000) persist(r.key); // unchanged data are still confirmed as of now
  }, e => { // keep cached data and say so (r.error, strip below), next try after RETRY (no hot loop)
    changed = !r.error || (r.data == null && r.status !== 'error'); /* a retry that failed too must take „Načítám“ away */ r.error = e; r.again = false; r.at = Date.now(); if (r.data == null) r.status = 'error';
  }).finally(() => {
    r.busy = false;
    if (r.stale) { r.at = 0; if (r.epoch === epoch) run(r); }
    if (changed && !(r.error && r.data != null && typing())) refresh(); // unchanged data = no re-render (open details, scroll stay)
    strip();
  });
}
// A request already on its way started before the change, so its answer does not count (r.stale).
const expire = r => { r.at = 0; if (r.busy) r.stale = true; if (r.status === 'error') r.status = 'loading'; };
export function reload(prefix = '') { for (const [k, r] of cache) if (k.startsWith(prefix)) expire(r); refresh(); }
export function clear(wipe = true) { cache.clear(); dirty.clear(); clearTimeout(saveT); if (wipe) { tx('readwrite', s => s.clear()).catch(() => {}); try { indexedDB.deleteDatabase(OLD_DB); } catch { /* nothing saved there */ } } }
export const peek = key => cache.get(key)?.data || null;
// The shared item list came back fresh in the background: re-run the screens built from it (they read the fresh copy).
addEventListener('nk:items-fresh', () => { for (const [k, r] of cache) if (/^(orders|order:|overview|cust:)/.test(k) && r.status === 'ok') expire(r); refresh(); });

const same = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };
// Someone is typing: a re-render would wipe what they typed, so background updates wait.
export const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/.test(a.type))); };
// Background revalidation: what is on screen (used in the latest render) refreshes once a minute even when nobody clicks,
// so changes made by teammates (focus, kapitál, objednávky) show up. Re-renders only when the data really changed.
function tick() {
  if (document.visibilityState !== 'visible' || typing()) return;
  for (const r of cache.values()) if (r.loader && r.epoch === epoch && r.status !== 'loading' && due(r)) run(r);
}
setInterval(tick, 15_000);
const wake = age => { const t = Date.now(); for (const r of cache.values()) if (r.error || t - r.at > age) r.at = Math.min(r.at, t - 11 * 60_000); tick(); };
let hiddenAt = 0;
addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') { hiddenAt = Date.now(); return; } if (Date.now() - hiddenAt > 15_000) wake(20_000); else tick(); }); // a glance at another app is no reason to load everything again

// Old data must look old: when a refresh fails (or drags on after opening the app with saved data), a strip above the page says from when they are.
const SIDE = /^(sig|sigA|sbimg|chat-unread|web-proposals|team|finance|payouts|capital|hori-tags|order-notes)\b/; // menu numbers and pictures; on their own page they count
const OWN = /^(overview|orders)$/; // Dnes a Objednávky mají vlastní upozornění „Obnovení se nepovedlo“
const clock = t => { const d = new Date(t), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1); const h = d.toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === n.toDateString() ? h : d.toDateString() === y.toDateString() ? 'včera ' + h : `${d.getDate()}. ${d.getMonth() + 1}. ${h}`; };
let bar = null;
function strip() {
  const t = Date.now(), on = [...cache.values()].filter(r => r.epoch === epoch && r.data != null && r.okAt && t - r.okAt > MAX_AGE && (!SIDE.test(r.key) || (at(/^#\/finance/) && /^(finance|payouts|capital)/.test(r.key)) || (at(/^#\/navrhy/) && r.key === 'web-proposals')));
  const bad = on.filter(r => r.error?.code && !OWN.test(r.key)), slow = bad.length ? [] : on.filter(r => r.saved && r.busy && t - r.began > 5_000 && t - r.okAt > 5 * 60_000), old = bad.length ? bad : slow;
  const from = old.length && clock(Math.min(...old.map(r => r.okAt)));
  const text = !old.length || !navigator.onLine ? '' /* main.js shows its own strip */ : slow.length ? `Zatím stav z ${from}, načítám nový.` : `Stav z ${from}, nové údaje se nenačetly.`;
  if (!text) { if (bar) { bar.remove(); bar = null; document.body.classList.remove('ma-pruh'); } return; }
  if (!bar) {
    bar = document.createElement('div'); bar.className = 'data-pruh'; bar.setAttribute('role', 'status'); bar.dataset.el = 'stara-data';
    bar.innerHTML = '<span></span><button type="button" aria-label="Zkusit načíst znovu">Znovu</button>';
    bar.lastChild.addEventListener('click', () => { for (const r of cache.values()) if (r.epoch === epoch && r.error && r.loader && !r.busy) run(r); strip(); });
    document.body.prepend(bar); document.body.classList.add('ma-pruh');
  }
  const busy = old.some(r => r.busy);
  if (bar.firstChild.textContent !== text) bar.firstChild.textContent = text;
  bar.lastChild.hidden = !!slow.length; bar.lastChild.disabled = busy; bar.lastChild.textContent = busy ? 'Zkouším' : 'Znovu';
}
setInterval(strip, 3_000);
if (!document.querySelector('link[href*="v11-data.css"]')) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'css/v11-data.css' })); // now, not when the connection is already gone
