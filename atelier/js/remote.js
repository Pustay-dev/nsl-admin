// Remote resources (data layer results) with stale-while-revalidate. Screens call use(key, loader) during render:
// it returns { status: 'loading'|'ok'|'error', data, error, at } and re-renders through ui.refresh when the state changes.
import { refresh } from './ui.js';

const cache = new Map();
const MAX_AGE = 60_000;

export function use(key, loader) {
  let r = cache.get(key);
  if (!r) { r = { status: 'loading', data: null, error: null, at: 0, busy: false }; cache.set(key, r); }
  r.loader = loader; r.usedAt = Date.now();
  if (!r.busy && (r.status === 'loading' || (r.status === 'ok' && Date.now() - r.at > MAX_AGE))) run(r, loader);
  return r;
}
function run(r, loader) {
  r.busy = true;
  let changed = true;
  loader().then(d => { changed = !(r.status === 'ok' && same(r.data, d)); r.data = d; r.status = 'ok'; r.error = null; r.at = Date.now(); },
    e => { r.error = e; if (!r.data) r.status = 'error'; else { r.at = Date.now(); changed = false; } }) // keep cached data, retry after MAX_AGE (no hot loop)
    .finally(() => { r.busy = false; if (changed) refresh(); }); // unchanged data = no re-render (open details, scroll stay)
}
export function reload(prefix = '') { for (const [k, r] of cache) if (k.startsWith(prefix)) { r.at = 0; if (r.status === 'error') r.status = 'loading'; } refresh(); }
export function clear() { cache.clear(); }
export const peek = key => cache.get(key)?.data || null;
// The shared item list came back fresh in the background: re-run the screens built from it (they read the fresh copy).
addEventListener('nk:items-fresh', () => { for (const [k, r] of cache) if (/^(orders|order:|overview|cust:)/.test(k) && r.status === 'ok') r.at = 0; refresh(); });

const same = (a, b) => { try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; } };
// Someone is typing: a re-render would wipe what they typed, so background updates wait.
export const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/.test(a.type))); };
// Background revalidation: what is on screen (used in the last 2 min) refreshes once a minute even when nobody clicks,
// so changes made by teammates (focus, kapitál, objednávky) show up. Re-renders only when the data really changed.
function tick() {
  if (document.visibilityState !== 'visible' || typing()) return;
  const t = Date.now();
  for (const r of cache.values()) if (!r.busy && r.loader && r.status === 'ok' && t - r.usedAt < 120_000 && t - r.at > MAX_AGE) run(r, r.loader);
}
setInterval(tick, 15_000);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') for (const r of cache.values()) r.at = Math.min(r.at, Date.now() - MAX_AGE - 1); tick(); });
