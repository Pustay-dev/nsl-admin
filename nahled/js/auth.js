// Sign-in state for api mode (mock mode is always 'ok'). Steps: checking | login | challenge | enroll | denied | ok.
import { data, mode } from './data/index.js';
import { refresh } from './ui.js';
import { clear } from './remote.js';
import { forget as forgetTuzka } from './tuzka.js';

// Instant start (Jakub 18. 12.): the account verified last time on this browser opens at once with saved data, the server
// check runs behind it and signs out if it fails. Every RPC is still guarded server-side, so nothing new is exposed.
const LAST = 'atelier.who';
const last = () => { try { const w = JSON.parse(localStorage.getItem(LAST) || 'null'); const s = JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null'); return w && s?.user?.email && w.email === s.user.email.toLowerCase() ? w : null; } catch { return null; } };
const seen = mode === 'api' ? last() : null;
export const auth = { step: mode === 'api' ? (seen ? 'ok' : 'checking') : 'ok', who: seen, error: '', busy: false };

async function resolve() {
  try {
    const r = await Promise.race([data.session(), new Promise((_, rej) => setTimeout(() => rej(new Error('AUTH_TIMEOUT')), 15000))]);
    auth.step = r.step; auth.who = r.who || null;
    try { if (r.step === 'ok' && r.who?.email) localStorage.setItem(LAST, JSON.stringify({ email: String(r.who.email).toLowerCase(), role: r.who.role || null })); else localStorage.removeItem(LAST); } catch { /* private mode */ }
    if (r.step !== 'ok' && seen) clear();
  }
  catch (e) { if (seen && auth.step === 'ok') { refresh(); return; } // offline or slow check: keep the saved session, data calls retry on their own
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
export const signOut = () => run(async () => { await data.signOut(); forgetTuzka(); try { localStorage.removeItem(LAST); } catch { /* */ } dispatchEvent(new Event('nk:signout')); clear(); });
if (mode === 'api') addEventListener('nk:reauth', () => { clear(false); resolve(); });
