// Remote resources (data layer results) with stale-while-revalidate. Screens call use(key, loader) during render:
// it returns { status: 'loading'|'ok'|'error', data, error, at } and re-renders through ui.refresh when the state changes.
import { refresh } from './ui.js';

const cache = new Map();
const MAX_AGE = 60_000;

export function use(key, loader) {
  let r = cache.get(key);
  if (!r) { r = { status: 'loading', data: null, error: null, at: 0, busy: false }; cache.set(key, r); }
  if (!r.busy && (r.status === 'loading' || (r.status === 'ok' && Date.now() - r.at > MAX_AGE))) run(r, loader);
  return r;
}
function run(r, loader) {
  r.busy = true;
  loader().then(d => { r.data = d; r.status = 'ok'; r.error = null; r.at = Date.now(); },
    e => { r.error = e; if (!r.data) r.status = 'error'; else r.at = Date.now(); }) // keep cached data, retry after MAX_AGE (no hot loop)
    .finally(() => { r.busy = false; refresh(); });
}
export function reload(prefix = '') { for (const [k, r] of cache) if (k.startsWith(prefix)) { r.at = 0; if (r.status === 'error') r.status = 'loading'; } refresh(); }
export function clear() { cache.clear(); }
export const peek = key => cache.get(key)?.data || null;
// The shared item list came back fresh in the background: re-run the screens built from it (they read the fresh copy).
addEventListener('nk:items-fresh', () => { for (const [k, r] of cache) if (/^(orders|order:|overview|cust:)/.test(k) && r.status === 'ok') r.at = 0; refresh(); });
