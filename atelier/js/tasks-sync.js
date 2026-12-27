// Týmový focus sdílený přes DB (admin_team_tasks_get/save, jeden dokument s revizí). Dřív jen localStorage v jednom prohlížeči.
// Lokální store zůstává (okamžitá odezva, Zpět); změny se po 0,4 s uloží na server, změny ostatních se stáhnou á 20 s.
// Souběh (TASKS_CHANGED): sloučí se po úkolech: co jsem změnil já, vyhrává moje, jinak verze ze serveru.
import * as store from './store.js';
import { data } from './data/index.js';
import { WRITES } from './config.js';
import { auth } from './auth.js';
import { toast, refresh } from './ui.js';
import { typing } from './remote.js';

const J = x => JSON.stringify(x);
// Kurzor v prázdném poli (po přidání úkolu tam zůstává) není psaní: synchronizace by kvůli němu stála.
const pise = () => typing() && !!String(document.activeElement.value ?? document.activeElement.textContent ?? '').trim();
const clean = ts => (Array.isArray(ts) ? ts : []).map(t => ({ id: String(t.id), title: String(t.title || ''), who: Array.isArray(t.who) ? t.who : [], pinned: !!t.pinned, done: !!t.done }));
const DONE_KEY = 'nk-studio:tasks-shared';
// Last list known to be on the server: after a reload, a local list that differs from it holds unsent edits (merged, not dropped).
const BASE_KEY = 'nk-studio:tasks-synced';
const saveBase = () => { try { localStorage.setItem(BASE_KEY, base); } catch { /* private mode */ } };
const lastBase = () => { try { return localStorage.getItem(BASE_KEY); } catch { return null; } };
let boot = null; // local list as it was before the first server answer: edits made while loading are merged, not dropped
let base = null, rev = null, busy = false, applying = false, timer = 0, failed = false, offline = false, naposledy = 0;
// Pro kartu na Dnes: 'nacitam' (ze serveru ještě nic), 'chyba' (nejde načíst), 'neulozeno' (změna je jen v tomhle zařízení), 'ok'.
export const tasksState = () => (!WRITES || !data.tasksGet ? 'ok' : failed ? 'neulozeno' : base !== null ? 'ok' : offline ? 'chyba' : 'nacitam');

function merge(b, l, s) {
  const bm = new Map(b.map(t => [t.id, J(t)])), lm = new Map(l.map(t => [t.id, t])), sm = new Map(s.map(t => [t.id, t]));
  const pick = id => { const L = lm.get(id); const mine = bm.has(id) ? (!L || J(L) !== bm.get(id)) : !!L; return mine ? L || null : sm.get(id) || null; };
  const out = [], seen = new Set();
  // If I reordered (local id order differs from base), my order wins; otherwise the server's order (teammate may have reordered).
  const ids = xs => J(xs.map(t => t.id)), reordered = ids(l.filter(t => bm.has(t.id))) !== ids(b.filter(t => lm.has(t.id)));
  for (const t of reordered ? [...l, ...s] : [...s, ...l]) { if (seen.has(t.id)) continue; seen.add(t.id); const v = pick(t.id); if (v) out.push(v); }
  return out;
}
function apply(list) { if (J(clean(store.get().tasks)) === J(list)) return; applying = true; try { store.actions.replaceTasks(list); } finally { applying = false; } }
const later = ms => { clearTimeout(timer); timer = setTimeout(push, ms); };

async function pull(vzdy = false) { // vzdy: server naši verzi odmítl, sloučit se musí hned (rozepsaný úkol drží ui.f.taskNew)
  if (busy || auth.step !== 'ok' || document.visibilityState !== 'visible') return;
  busy = true;
  try {
    const r = await data.tasksGet(), s = clean(r.tasks), local = clean(store.get().tasks);
    const poprve = base === null; offline = false; naposledy = Date.now();
    if (poprve) refresh();
    if (base === null) { // page load: server wins; only the very first time in this browser are its local-only tasks added once
      const synced = lastBase(); base = J(s); rev = r.revision;
      let once = false; try { once = !localStorage.getItem(DONE_KEY); localStorage.setItem(DONE_KEY, '1'); } catch { /* private mode */ }
      const merged = once && local.length ? merge([], local, s) : boot !== null && J(local) !== boot ? merge(JSON.parse(boot), local, s)
        : synced && J(local) !== synced ? merge(JSON.parse(synced), local, s) : s;
      saveBase(); apply(merged); if (J(merged) !== base) later(0);
      return;
    }
    if (r.revision === rev) { if (J(local) !== base) later(0); return; }
    if (!vzdy && pise()) return; // don't wipe a half-typed task, next round
    const merged = J(local) === base ? s : merge(JSON.parse(base), local, s);
    base = J(s); rev = r.revision; saveBase(); apply(merged);
    if (J(merged) !== base) later(0);
  } catch { if (base === null && !offline) { offline = true; refresh(); } /* offline / signed out: next round */ } finally { busy = false; }
}

async function push() {
  if (base === null) return;
  if (busy) { later(300); return; }
  const local = clean(store.get().tasks); if (J(local) === base) return;
  busy = true;
  try { const r = await data.tasksSave(local, rev); rev = r.revision; base = J(local); saveBase(); if (failed) { failed = false; refresh(); } }
  catch (e) {
    if (/TASKS_CHANGED/.test(String(e?.code || e?.message))) { busy = false; await pull(true); return; }
    if (!failed) toast(/TASKS_INVALID/.test(String(e?.code || e?.message)) ? 'Seznam úkolů je plný. Smažte prosím hotové úkoly, nové se zatím neukládají.' : 'Úkol se nepodařilo uložit pro tým. Zkusím to znovu.', { tone: 'warn', ico: 'alert', ms: 7000 });
    if (!failed) { failed = true; refresh(); }
  } finally { busy = false; }
}

export function startTasksSync() {
  if (!WRITES || !data.tasksGet) return;
  boot = J(clean(store.get().tasks));
  store.subscribe(() => { if (!applying && base !== null && J(clean(store.get().tasks)) !== base) later(400); });
  // Úkoly jsou vidět jen na Dnes: jinde stačí jednou za 5 minut, neuložená změna se ale zkouší pořád á 20 s.
  const naDnes = () => /^(#\/(dnes)?)?$/.test(location.hash);
  setInterval(() => { if (naDnes() || base === null || Date.now() - naposledy > 5 * 60_000 || J(clean(store.get().tasks)) !== base) pull(); }, 20_000);
  addEventListener('visibilitychange', () => pull());
  addEventListener('hashchange', () => { if (naDnes()) pull(); });
  const first = setInterval(() => { if (auth.step === 'ok') { clearInterval(first); pull(); } }, 500);
}
