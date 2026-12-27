// Sign-in state for api mode (mock mode is always 'ok'). Steps: checking | login | challenge | enroll | denied | ok.
import { data, mode } from './data/index.js';
import { refresh } from './ui.js';
import { clear, reload } from './remote.js';
import { forget as forgetTuzka } from './tuzka.js';

// Instant start (Jakub 18. 12.): the account verified last time on this browser opens at once with saved data, the server
// check runs behind it and signs out if it fails. Every RPC is still guarded server-side, so nothing new is exposed.
const LAST = 'atelier.who', OWNER = 'atelier.person', KEY = 'nsl-admin-auth';
const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const mail = () => String(read(KEY)?.user?.email || '').toLowerCase();
const last = () => { const w = read(LAST); return w?.email && w.email === mail() ? w : null; };
const seen = mode === 'api' ? last() : null;
export const auth = { step: mode === 'api' ? (seen ? 'ok' : 'checking') : 'ok', who: seen, error: '', busy: false };
const keep = (k, v) => { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* private mode */ } };

// Whose drafts and data this browser holds. After an expired sign-in they wait for the same person; for anybody else they go away.
let person = mode === 'api' ? read(OWNER) || read(LAST)?.email || '' : '';
function wipe() { forgetTuzka(); keep(LAST); keep(OWNER); dispatchEvent(new Event('nk:signout')); clear(); person = ''; }

let turn = 0; // two checks can overlap (another tab, ten failed calls): only the newest one counts
async function resolve() {
  const n = ++turn, m = mail();
  if (m) { if (person && person !== m) wipe(); person = m; keep(OWNER, m); }
  try {
    const r = await Promise.race([data.session(), new Promise((_, rej) => setTimeout(() => rej(new Error('AUTH_TIMEOUT')), 15000))]);
    if (n !== turn) return;
    const back = r.step === 'ok' && auth.step !== 'ok';
    auth.step = r.step; auth.who = r.who || null; auth.error = '';
    keep(LAST, r.step === 'ok' && r.who?.email ? { email: String(r.who.email).toLowerCase(), role: r.who.role || null } : null);
    if (r.step !== 'ok') clear();
    if (back) reload(); // what failed behind the sign-in screen is asked for again now, not in half a minute
  }
  catch (e) { if (n !== turn) return;
    if (auth.step === 'ok' && auth.who && e.code !== 'ADMIN_SIGN_IN_REQUIRED') { refresh(); return; } // offline or slow check: keep the saved session, data calls retry on their own
    auth.step = 'login'; auth.error = e.message === 'LIB_LOAD_FAILED' ? 'Nepodařilo se načíst přihlašovací knihovnu.' : e.message === 'AUTH_TIMEOUT' ? 'Ověření přihlášení trvá moc dlouho. Zavřete ostatní karty adminu a obnovte stránku.' : 'Nepodařilo se ověřit přihlášení. Zkuste to znovu.'; }
  refresh();
}
async function run(fn) {
  if (auth.busy) return;
  auth.busy = true; auth.error = ''; refresh();
  try { await fn(); await resolve(); } catch (e) { auth.error = e.message || 'Něco se nepovedlo.'; }
  auth.busy = false; refresh();
}
export const init = () => { if (mode === 'api') resolve(); };
export const signIn = (email, password) => run(() => data.signIn(email, password));
export const verifyTotp = code => run(() => data.verifyTotp(code));
export async function signOut() {
  let all; await run(async () => { all = await data.signOut(); wipe(); });
  if (all === false && auth.step === 'login') { auth.error = 'Odhlášeno jen v tomhle zařízení, server neodpověděl.'; refresh(); }
}
if (mode === 'api') {
  addEventListener('nk:reauth', () => { clear(false); resolve(); });
  // Signed out, in, or as somebody else in another tab (the older admin shares the sign-in): this tab must follow at once.
  addEventListener('storage', e => { if ((!e.key || e.key === KEY) && !auth.busy && mail() !== (auth.step === 'ok' ? person : '')) dispatchEvent(new CustomEvent('nk:reauth')); });
}
