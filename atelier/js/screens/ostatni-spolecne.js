// Společné pro Provoz, Styly, Recenze, Videa, Návrhy webu a Zálohy: chyby česky, zámek proti dvojí akci, seznam po částech.
import { set, toast } from '../ui.js';
import { esc, num } from '../format.js';
import { icon } from '../icons.js';
import { peek, reload } from '../remote.js';
import { DATA } from '../config.js';
import { auth } from '../auth.js';

export const jeVlastnik = () => DATA === 'mock' || auth.who?.role === 'owner';
export const jeSit = e => /^(UNSURE|TIMEOUT|OFFLINE|SERVER_DOWN)$/.test(e?.code || '') || /Failed to fetch|NetworkError|Load failed|network|aborted|NEODPOVIDA|HTTP_5\d\d|HTTP 5\d\d|\(síť\)/i.test(String(e?.message || e || ''));
// Kódy, které api.js nepřekládá. Zápis, u kterého spadlo spojení, mohl projít: nikdy neradíme „zkuste to znovu“ naslepo.
const KODY = {
  ADMIN_ROLE_INSUFFICIENT: 'Tohle může jen vlastník nebo editor. Vaše role na to nestačí.', QR_VIDEO_NOT_PENDING: 'Video už mezitím někdo vyřídil.', QR_VIDEO_NOT_REJECTED: 'Video už mezitím někdo vrátil.',
  WEB_PROPOSAL_ALREADY_LIVE: 'Tenhle návrh už je na webu, výběr změnit nejde.', WEB_PROPOSAL_NOT_FOUND: 'Návrh už neexistuje.', WEB_PROPOSAL_BAD_CHOICE: 'Tahle varianta už v návrhu není.',
  THEME_RESTORE_RUNNING: 'Jedna obnova už běží. Počkejte, až doběhne.', THEME_SNAPSHOT_NOT_FOUND: 'Tahle verze už neexistuje.', FEEDBACK_NOT_FOUND: 'Recenze už neexistuje.', DIRECTOR_VERSION_MISMATCH: 'Návrh se mezitím změnil.',
};
export function chybaText(e, zapis = false) {
  if (e?.code === 'OFFLINE') return zapis ? 'Nejde se připojit k serveru, nic se neuložilo. Zkontrolujte internet a zkuste to znovu.' : e.message;
  if (jeSit(e)) return zapis ? 'Vypadlo spojení a nevíme, jestli se to provedlo. Načítáme aktuální stav, podívejte se na něj, než to zkusíte znovu.' : 'Nejde se připojit k serveru. Zkontrolujte internet a zkuste to znovu.';
  return KODY[e?.code] || KODY[e?.message] || e?.message || 'Nepovedlo se.';
}
export const chybaToast = (e, zapis = true) => toast(chybaText(e, zapis), { tone: 'warn', ico: 'alert', ms: 9000 });
export const doCasu = (p, ms = 50_000) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('NEODPOVIDA')), ms); })]).finally(() => clearTimeout(t)); };

// Zámek: tlačítko zůstane zamčené, dokud nepřijdou nová data (jinak by šlo kliknout podruhé na starý stav). Pojistka po 20 s.
const zamky = new Map();
export function zamceno(k) {
  const z = zamky.get(k); if (!z) return false;
  if (z.od && (peek(z.zdroj) !== z.bylo || Date.now() - z.od > 20_000)) { zamky.delete(k); return false; }
  return true;
}
export async function akce(k, zdroj, fn, ms) {
  if (zamceno(k)) return false;
  zamky.set(k, {}); set({});
  let ok = false;
  try { await doCasu(fn(), ms); ok = true; } catch (e) { chybaToast(e); if (!jeSit(e)) zamky.delete(k); }
  if (zamky.has(k)) { zamky.set(k, { zdroj, bylo: peek(zdroj), od: Date.now() }); const hlidej = setInterval(() => { if (!zamky.has(k)) clearInterval(hlidej); else if (!zamceno(k)) { clearInterval(hlidej); set({}); } }, 400); }
  reload(zdroj);
  return ok;
}

export const chybaKarta = (r, act, co = 'Data se nepodařilo načíst') => `<section class="card os-chyba" role="alert"><h2>${esc(co)}</h2><p class="ink2">${esc(chybaText(r.error))}</p>
  <button type="button" class="btn btn-primary" data-act="${act}">${icon('refresh', 18)}Zkusit znovu</button></section>`;
// Stará data po výpadku hlásí pruh v remote.js; tohle jen pro chyby bez kódu, které pruh nevidí.
export const stareData = r => (r.error && !r.error.code && r.data ? `<p class="os-stare small" role="status">${icon('alert', 16)}<span>Čerstvá data se teď nepodařilo načíst, vidíte poslední uložená. ${esc(chybaText(r.error))}</span></p>` : '');
export const dalsi = (videt, celkem, act, krok) => (celkem > videt ? `<div class="os-dalsi"><button type="button" class="btn" data-act="${act}" data-k="${act}">Zobrazit dalších ${num(Math.min(krok, celkem - videt))}</button><span class="muted small">${num(videt)} z ${num(celkem)}</span></div>` : '');

// Rozbalené <details> přežije překreslení obrazovky (jinak se člověku zavře pod rukama, když přijdou nová data).
const stavDet = {};
export const otevreno = (k, def = false) => stavDet[k] ?? def;
export const det = (k, def = false) => `data-det="${esc(k)}" data-detd="${def ? 1 : 0}" ${otevreno(k, def) ? 'open' : ''}`;
document.addEventListener('toggle', e => {
  const d = e.target, k = d.dataset?.det; if (!k || !d.isConnected) return;
  if (otevreno(k, d.dataset.detd === '1') === d.open) return;
  stavDet[k] = d.open; set({});
}, true);
export const naTelefonu = () => matchMedia('(max-width: 640px)').matches;
