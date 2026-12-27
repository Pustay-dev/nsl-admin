// Public values only. The publishable key is designed to ship to browsers; every admin capability is
// enforced server-side (allowlist + TOTP/aal2 + role) by private.admin_guard(). Same backend as the current admin.
export const SUPABASE_URL = 'https://nfurbsycuufhfgfnaiej.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_RB9ObHXkF_4p4Kc8VMGhhw_wg-nvzyW';
export const OLD_ADMIN_URL = 'https://admin.pustay.cz';

// Data source:
//   'mock'      sample data in the browser (default on localhost)
//   'api' is the default anywhere else (admin.pustay.cz/atelier/)
//   'api'       live Supabase with sign-in, the same guarded admin_* RPCs as the current admin
//   'artifact'  live Supabase through the viewer's claude.ai connector (read-only SQL), when the app runs as a Claude artifact
// Switch with ?data=api or ?data=mock in the URL (remembered for this tab only).
function pick() {
  // the artifact build marks <html data-host="artifact">; the runtime object alone may arrive after the first script
  if (typeof document !== 'undefined' && document.documentElement.dataset.host === 'artifact') return 'artifact';
  if (typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function') return 'artifact';
  try {
    const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname) || location.protocol === 'file:';
    if (!local) { sessionStorage.removeItem('nk-studio:data'); return 'api'; } // deployed = always live with sign-in (Jakub 10. 12.: no sample data there)
    const q = new URLSearchParams(location.search).get('data');
    if (q === 'api' || q === 'mock') sessionStorage.setItem('nk-studio:data', q);
    const s = sessionStorage.getItem('nk-studio:data');
    if (s === 'api' || s === 'mock') return s;
    return 'mock';
  } catch { return 'mock'; }
}
export const DATA = pick();

// Screens wired to live data in each mode. Everything else still shows sample data from seed.js and says so.
export const CONNECTED = {
  mock: [],
  api: ['prace', 'firma', 'dnes', 'varka', 'objednavky', 'inbox', 'styly', 'tuzka', 'provoz', 'finance', 'zakaznici', 'zed', 'zpetna-vazba', 'kukatko', 'gls', 'tisk', 'chat', 'mini', 'videa', 'zalohy', 'navrhy', 'kalendar', 'menu'],
  artifact: ['dnes', 'objednavky', 'inbox', 'styly', 'tuzka'],
}[DATA];
export const LIVE = DATA !== 'mock';
// Writes: Jakub approved QC approval and reply approval through Ateliér on 6. 12. Nothing else writes.
export const WRITES = DATA === 'api'; // only signed-in mode writes, through the guarded RPCs
export const SUPABASE_PROJECT = 'nfurbsycuufhfgfnaiej';
