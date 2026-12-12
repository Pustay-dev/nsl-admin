// Sign-in state for api mode (mock mode is always 'ok'). Steps: checking | login | challenge | enroll | denied | ok.
import { data, mode } from './data/index.js';
import { refresh } from './ui.js';
import { clear } from './remote.js';
import { forget as forgetTuzka } from './tuzka.js';

export const auth = { step: mode === 'api' ? 'checking' : 'ok', who: null, error: '', busy: false };

async function resolve() {
  try {
    const r = await Promise.race([data.session(), new Promise((_, rej) => setTimeout(() => rej(new Error('AUTH_TIMEOUT')), 15000))]);
    auth.step = r.step; auth.who = r.who || null;
  }
  catch (e) { auth.step = 'login'; auth.error = e.message === 'LIB_LOAD_FAILED' ? 'Nepodařilo se načíst přihlašovací knihovnu.' : e.message === 'AUTH_TIMEOUT' ? 'Ověření přihlášení trvá moc dlouho. Zavřete ostatní karty adminu a obnovte stránku.' : 'Nepodařilo se ověřit přihlášení. Zkuste to znovu.'; }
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
export const signOut = () => run(async () => { await data.signOut(); forgetTuzka(); dispatchEvent(new Event('nk:signout')); clear(); });
if (mode === 'api') addEventListener('nk:reauth', () => { clear(); resolve(); });
