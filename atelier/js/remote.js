// Remote resources (data layer results) with stale-while-revalidate. Screens call use(key, loader) during render:
// it returns { status: 'loading'|'ok'|'error', data, error, at } and re-renders through ui.refresh when the state changes.
import { refresh } from './ui.js';

const cache = new Map();

// Data stay on the device (Jakub 18. 12.): the last results are kept in IndexedDB per signed-in account, so the admin opens
// instantly with what was on screen last time and refreshes in the background. Signing out wipes them.
const DB = 'atelier-cache', ST = 'r', MAX_BYTES = 1_500_000;
const owner = () => { try { return String(JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.email || '').toLowerCase(); } catch { return ''; } };
let dbp = null;
const db = () => dbp || (dbp = new Promise((ok, no) => { try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } }));
const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(ST, mode); const r = fn(t.objectStore(ST)); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); }); };
const dirty = new Set(); let saveT = null;
function persist(key) {
  dirty.add(key); clearTimeout(saveT);
  saveT = setTimeout(() => {
    const who = owner(); if (!who) return;
    const keys = [...dirty]; dirty.clear();
    tx('readwrite', s => { for (const k of keys) { const r = cache.get(k); if (!r || r.status !== 'ok') continue; let j; try { j = JSON.stringify(r.data); } catch { continue; } if (j.length < MAX_BYTES) s.put({ who, at: r.at, j }, k); } }).catch(() => {});
  }, 1200);
}
// Before the first render: put the saved results back as stale data (shown at once, refreshed right away).
export async function hydrate() {
  const who = owner(); if (!who || typeof indexedDB === 'undefined') return 0;
  try {
    const rows = await Promise.race([tx('readonly', s => s.getAll()).then(async vals => ({ vals, keys: await tx('readonly', s => s.getAllKeys()) })), new Promise(r => setTimeout(() => r(null), 400))]);
    if (!rows) return 0;
    let n = 0;
    rows.keys.forEach((k, i) => { const v = rows.vals[i]; if (!v || v.who !== who || cache.has(k)) return; try { cache.set(k, { status: 'ok', data: JSON.parse(v.j), error: null, at: 0, savedAt: v.at, busy: false }); n++; } catch { /* broken entry */ } });
    return n;
  } catch { return 0; }
}
const MAX_AGE = 60_000, RETRY = 30_000; // RETRY: a failed first load is tried again after this (screen open or reopened)
// Render epoch: main.js bumps it before every full render, use() stamps each resource with it. The resources stamped with
// the current epoch are exactly what is on screen now, even if nothing re-rendered for a long time (unchanged data).
let epoch = 0;
export const beginRender = () => { epoch++; };

export function use(key, loader) {
  let r = cache.get(key);
  if (!r) { r = { status: 'loading', data: null, error: null, at: 0, busy: false }; cache.set(key, r); }
  r.key = key;
  r.loader = loader; r.usedAt = Date.now(); r.epoch = epoch;
  if (!r.busy && (r.status === 'loading' || (r.status === 'ok' && Date.now() - r.at > MAX_AGE) || (r.status === 'error' && Date.now() - r.at > RETRY))) run(r, loader);
  return r;
}
function run(r, loader) {
  r.busy = true;
  let changed = true;
  loader().then(d => { changed = !(r.status === 'ok' && same(r.data, d)); r.data = d; r.status = 'ok'; r.error = null; r.at = Date.now(); if (changed) persist(r.key); },
    e => { r.error = e; if (!r.data) { r.status = 'error'; r.at = Date.now(); } else { r.at = Date.now(); changed = false; } }) // keep cached data, retry after MAX_AGE (no hot loop)
    .finally(() => { r.busy = false; if (changed) refresh(); }); // unchanged data = no re-render (open details, scroll stay)
}
export function reload(prefix = '') { for (const [k, r] of cache) if (k.startsWith(prefix)) { r.at = 0; if (r.status === 'error') r.status = 'loading'; } refresh(); }
export function clear(wipe = true) { cache.clear(); dirty.clear(); clearTimeout(saveT); if (wipe) tx('readwrite', s => s.clear()).catch(() => {}); }
export const peek = key => cache.get(key)?.data || null;
// The shared item list came back fresh in the background: re-run the screens built from it (they read the fresh copy).
addEventListener('nk:items-fresh', () => { for (const [k, r] of cache) if (/^(orders|order:|overview|cust:)/.test(k) && r.status === 'ok') r.at = 0; refresh(); });

const same = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };
// Someone is typing: a re-render would wipe what they typed, so background updates wait.
export const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/.test(a.type))); };
// Background revalidation: what is on screen (used in the latest render) refreshes once a minute even when nobody clicks,
// so changes made by teammates (focus, kapitál, objednávky) show up. Re-renders only when the data really changed.
function tick() {
  if (document.visibilityState !== 'visible' || typing()) return;
  const t = Date.now();
  for (const r of cache.values()) if (!r.busy && r.loader && r.epoch === epoch && ((r.status === 'ok' && t - r.at > MAX_AGE) || (r.status === 'error' && t - r.at > RETRY))) run(r, r.loader);
}
setInterval(tick, 15_000);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') for (const r of cache.values()) r.at = Math.min(r.at, Date.now() - MAX_AGE - 1); tick(); });
