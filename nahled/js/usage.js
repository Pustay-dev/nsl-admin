// Měření používání a schránka připomínek (23. 12.). Admin se má zlepšovat podle toho, co lidé opravdu otevírají:
// každé otevření stránky se zapíše (private.admin_usage), připomínka z okna „Něco tu vadí?“ jde do private.admin_feedback.
// Obojí čte denní úloha, která z toho skládá návrh změn na zkušební adrese.
import { data } from './data/index.js';
import { WRITES } from './config.js';
import { set, toast } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';

export const PREVIEW = /\/(nahled|pozadavek)\//.test(location.pathname);
const device = () => (matchMedia('(max-width: 640px)').matches ? 'telefon' : matchMedia('(max-width: 1024px)').matches ? 'tablet' : 'pc');
let last = '', lastAt = 0;

export function track(screen) {
  if (!WRITES || !data.usageLog || !screen) return;
  seen(screen);
  const now = Date.now();
  if (screen === last && now - lastAt < 10 * 60e3) return; // stejná stránka se počítá jednou za 10 minut
  last = screen; lastAt = now;
  data.usageLog(screen, device(), PREVIEW).catch(() => { /* měření nesmí nikdy rozbít práci v adminu */ });
  wait = { screen, t0: performance.now() };
}

// Jak dlouho člověk čekal, než stránka ukázala data (zmizely šedé zástupné bloky). Jednou na návštěvu stránky.
let wait = null;
document.addEventListener('visibilitychange', () => { if (document.hidden) wait = null; }); // schovaná karta se nevykresluje, naměřila by se doba na pozadí (28. 12.: 52 s)
export function settled(screen) {
  if (!wait || wait.screen !== screen || !data.usageTiming) return;
  requestAnimationFrame(() => {
    if (!wait || wait.screen !== screen || document.querySelector('#app .skeleton')) return;
    const ms = Math.round(performance.now() - wait.t0); wait = null;
    data.usageTiming(screen, ms, device(), PREVIEW).catch(() => {});
  });
}

const m = { text: '', busy: false, screen: '' };
const html = () => `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog napad" role="dialog" aria-modal="true" aria-labelledby="napad-t" data-el="pripominka" data-layer>
    <h2 id="napad-t">Něco tu vadí?</h2>
    <div class="body"><p class="muted small">Napište, co vás tu zdržuje nebo co chybí. Stačí jedna věta. Přečteme to každý den.</p>
      <textarea class="input napad-text" rows="4" data-k="napad" placeholder="Třeba: v Inboxu nevidím číslo objednávky" aria-label="Připomínka">${esc(m.text)}</textarea></div>
    <div class="foot"><button type="button" class="btn btn-primary" data-act="napad-send" ${m.busy ? 'aria-busy="true" disabled' : ''}>${icon('send', 16)}Odeslat</button></div>
  </div>`;

export const button = () => `<button type="button" class="nav-item nav-napad" data-act="napad" data-el="pripominka-tlacitko">${icon('question')}<span>Něco tu vadí?</span></button>`;

export const act = {
  napad: (el, ctx) => { m.text = ''; m.busy = false; m.screen = ctx?.screen || ''; set({ modal: { type: 'napad', html } }); },
  'napad-send': async () => {
    const t = (document.querySelector('.napad-text')?.value || '').trim(); m.text = t;
    if (t.length < 3) return toast('Napište aspoň pár slov.', { ms: 2500 });
    if (!WRITES || !data.feedbackAdd) { set({ modal: null }); return toast('V ukázce se připomínky neukládají.', { ms: 3000 }); }
    m.busy = true; set({});
    try { await data.feedbackAdd(t, m.screen, device()); m.text = ''; set({ modal: null }); toast('Díky, máme to.', { ico: 'check', ms: 2500 }); }
    catch (e) { m.busy = false; set({}); toast('Připomínku se nepodařilo uložit: ' + (e?.message || e), { ms: 5000 }); }
  },
};

// ---------- záznam kliků a přechodů (24. 12.) ----------
// Jen názvy stránek a prvků (data-el / data-act), nikdy text ani to, co kdo píše. Z toho denní úloha pozná
// přeskakování mezi stránkami, čas do prvního kliku, mrtvé a zuřivé kliky, nepoužívaná tlačítka a opuštěná okna.
const Q = [];
let cur = '', navAt = 0, firstClick = false, clicks = [];
const clean = v => String(v || '').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 60);
const push = (k, el, ms) => { if (cur && Q.length < 60) Q.push({ s: cur, k, el: clean(el), ms: ms == null ? undefined : Math.max(0, Math.round(ms)), t: Date.now() }); };
function seen(screen) {
  if (screen === cur) return;
  const now = performance.now(), prev = cur;
  cur = screen; push('nav', prev, prev ? now - navAt : undefined);
  navAt = now; firstClick = false;
}
function flush() {
  if (!Q.length || !WRITES || !data.eventsLog) return;
  const now = Date.now(), batch = Q.splice(0).map(({ t, ...e }) => ({ ...e, ago: Math.min(600, Math.round((now - t) / 1000)) }));
  data.eventsLog(batch, device(), PREVIEW).catch(() => {});
}
// Kde chyba vznikla: jen soubor:řádek nebo název chyby (TypeError), nikdy text hlášky (může v něm být osobní údaj).
// cizi.TypeError = skript bez souboru (rozšíření nebo prohlížeč, ne admin), slib.TypeError = nezachycený příslib bez místa (třeba výpadek sítě).
const at = (file, line) => { const f = String(file || '').split(/[?#]/)[0].split('/').pop(); return f ? f + ':' + (line || 0) : ''; };
const fromStack = r => { const m = String(r?.stack || '').replace(String(r?.message || ''), '').match(/\/([\w.-]+\.m?js)(?:\?[^\s:)]*)?:(\d+):\d+/); return m ? at(m[1], m[2]) : ''; };
const errName = r => (r && typeof r === 'object' && r.name) || 'js';
if (WRITES && data.eventsLog) {
  addEventListener('click', e => {
    const t = e.target instanceof Element ? e.target : null; if (!t || !cur) return;
    if (t.matches('img.zoomable.is-zoomed') || (e.defaultPrevented && t.matches('img.zoomable'))) return; // přiblížená fotka (nebo konec tažení, zoom.js): klik nic nezavírá
    const now = performance.now();
    clicks = [...clicks.filter(c => now - c.at < 700), { at: now, x: e.clientX, y: e.clientY }];
    const actEl = t.closest('[data-act]'), name = actEl?.dataset.act || t.closest('[data-el]')?.dataset.el || '';
    if (clicks.length >= 3 && !/^(lb-nav|zl-step)$/.test(name) && clicks.every(c => Math.abs(c.x - e.clientX) < 30 && Math.abs(c.y - e.clientY) < 30)) { push('rage', name); clicks = []; return; }
    if (actEl?.dataset.act === 'modal-cancel') return push('close', [...document.querySelectorAll('#layer [data-layer]')].pop()?.dataset.el || ''); // zavírá se vrchní okno
    if (t.closest('a,button,input,select,textarea,label,summary,[data-act],[role=button],[contenteditable]')) { push('click', name, firstClick ? undefined : now - navAt); firstClick = true; return; }
    if (getComputedStyle(t).cursor === 'pointer') push('dead', name); // vypadá klikatelně, ale nic nedělá
  }, { capture: true, passive: true });
  addEventListener('error', e => push('error', at(e.filename, e.lineno) || 'cizi.' + errName(e.error)));
  addEventListener('unhandledrejection', e => push('error', (String(e.reason?.code || e.reason?.message || '').match(/[A-Z][A-Z0-9_]{5,}/) || [fromStack(e.reason) || 'slib.' + errName(e.reason)])[0]));
  setInterval(flush, 20000);
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
}
