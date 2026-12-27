// Notifikace a instalace jako aplikace (Jakub 18. 12. 2026).
// Výchozí: nové zprávy v Chatu. V Můj účet jde přidat Zprávy (nové maily zákazníků).
// Service worker push-sw.js se registruje AŽ když člověk notifikace zapne, a nic necachuje (iPhone 18. 12.).
// Odesílá Supabase: admin_push_* RPC → private.push_outbox → Edge funkce atelier-push.
import { ui, set, toast } from './ui.js';
import { icon } from './icons.js';
import { esc } from './format.js';
import { mode, data } from './data/index.js';
import { auth } from './auth.js';
import { typing } from './remote.js';
import { PREVIEW } from './usage.js';

const LS_LATER = 'atelier.push.later', LS_ON = 'atelier.push.on', LS_SYNC = 'atelier.push.sync';
const ua = navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const hasPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } return null; };

// ---------- stav ----------
const st = { notify: { chat: true, inbox: false, self: false, muted: [] }, threads: null, devices: 0, key: null, busy: false, err: '', install: null, loaded: false };
/** on | off | denied | ios-install | unsupported */
export function state() {
  if (isIOS && !isStandalone() && !hasPush()) return 'ios-install';
  if (!hasPush()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && ls(LS_ON) === '1' ? 'on' : 'off';
}
const live = () => mode === 'api' && !!data.pushKey;

async function loadPrefs() {
  if (!live()) { if (data.chatThreads) st.threads = await data.chatThreads().catch(() => null); st.loaded = true; return; }
  try { const r = await data.pushKey(); st.key = r?.key || null; st.devices = r?.devices || 0; st.notify = { chat: r?.notify?.chat !== false, inbox: r?.notify?.inbox === true, self: r?.notify?.self === true, muted: Array.isArray(r?.notify?.muted) ? r.notify.muted : [] };
    if (data.chatThreads) st.threads = await data.chatThreads().catch(() => st.threads); }
  catch { /* offline: necháme výchozí */ }
  st.loaded = true;
}

const b64ToBytes = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const reg = () => navigator.serviceWorker.register('push-sw.js', { scope: './', updateViaCache: 'none' });

async function subscribe() {
  if (!live()) { await new Promise(r => setTimeout(r, 400)); ls(LS_ON, '1'); return; } // ukázková data: jen předvést
  if (!st.key) await loadPrefs();
  if (!st.key) throw new Error('Server ještě nemá klíč pro notifikace. Zkuste to za minutu.');
  const r = await reg(); await navigator.serviceWorker.ready;
  let sub = await r.pushManager.getSubscription();
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(st.key) });
  const j = sub.toJSON();
  const res = await data.pushSubscribe(j.endpoint, j.keys.p256dh, j.keys.auth, ua.slice(0, 300));
  st.devices = res?.devices || st.devices; ls(LS_ON, '1'); ls(LS_SYNC, String(Date.now()));
}

/** Zapnout na tomto zařízení (musí být z kliknutí: iPhone jinak okno nepovolí). */
export async function enable() {
  if (PREVIEW) { toast('Upozornění zapněte v běžném adminu, zkušební verze je neposílá.', { ms: 4000 }); return false; }
  st.busy = true; st.err = ''; set({});
  try {
    const p = await Notification.requestPermission();
    if (p !== 'granted') { st.err = p === 'denied' ? '' : 'Bez povolení to nepůjde. Můžete to zkusit znovu.'; return false; }
    await subscribe();
    toast('Upozornění zapnutá', { ico: 'check', ms: 2500 });
    return true;
  } catch (e) { console.warn(e); st.err = /[ěščřžýáíéůú]/i.test(e.message || '') ? e.message : 'Zapnout se to nepovedlo. Zkuste to za chvíli znovu, případně v jiném prohlížeči.'; return false; }
  finally { st.busy = false; set({}); }
}

export async function disable() {
  st.busy = true; set({});
  try {
    const r = await navigator.serviceWorker.getRegistration('./');
    const sub = await r?.pushManager.getSubscription();
    if (sub && live()) await data.pushUnsubscribe(sub.endpoint).catch(() => {});
    await sub?.unsubscribe().catch(() => {});
    ls(LS_ON, null); toast('Upozornění na tomto zařízení vypnutá', { ico: 'check', ms: 2500 });
  } finally { st.busy = false; set({}); }
}

async function savePrefs(patch) {
  const bylo = st.notify; st.notify = { ...bylo, ...patch }; set({});
  if (live() && data.profileSave) { try { await data.profileSave(null, null, { notify: st.notify }); } catch { st.notify = bylo; set({}); toast('Nastavení upozornění se neuložilo, zůstává původní. Zkuste to znovu.', { tone: 'bad', ico: 'alert' }); } }
}

// Po startu: kdo má zapnuto, tomu se odběr jednou za den obnoví (nový endpoint, jiný účet na zařízení).
async function keepAlive() {
  if (state() !== 'on' || !live()) return;
  if (Date.now() - Number(ls(LS_SYNC) || 0) < 864e5) { reg().catch(() => {}); return; }
  try { await subscribe(); } catch { /* příště */ }
}

// Klik na notifikaci, když je admin otevřený: jen přepnout obrazovku, žádné obnovení stránky.
navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'nk-open' && typeof e.data.hash === 'string' && e.data.hash.startsWith('#/')) location.hash = e.data.hash; });

// Android a počítač (Chrome, Edge): vlastní tlačítko „Nainstalovat“.
addEventListener('beforeinstallprompt', e => { e.preventDefault(); st.install = e; set({}); });
addEventListener('appinstalled', () => { st.install = null; set({}); });
export async function install() { const e = st.install; if (!e) return; st.install = null; e.prompt(); try { await e.userChoice; } catch { /* */ } set({}); }

// ---------- průvodce (jednou po přihlášení, „Teď ne“ = zeptá se za 7 dní) ----------
let asked = false, klepl = 0;
addEventListener('pointerdown', () => { klepl = Date.now(); }, { capture: true, passive: true });
export function maybeAsk() {
  if (PREVIEW || asked || ui.modal || auth.step !== 'ok') return; // zkušební verze: upozornění patří jen běžnému adminu, jinak by chodila dvakrát
  const q = new URLSearchParams(location.search);
  if (q.has('nopush') || (mode !== 'api' && !q.has('push')) || navigator.webdriver && !q.has('push')) return; // ukázková data a automatické testy: neotravovat
  const s = state();
  if (s !== 'off' && s !== 'ios-install') return;
  if (!q.has('push') && Date.now() - Number(ls(LS_LATER) || 0) < 7 * 864e5) return;
  asked = true;
  // Nabídka nesmí vyskočit člověku pod prst: jen když nepíše, nic nemá otevřené a pár vteřin na nic neklepl.
  setTimeout(() => { if (ui.modal || auth.step !== 'ok' || typing() || document.getElementById('layer')?.firstElementChild || Date.now() - klepl < 4000) { asked = false; return; } open('auto'); }, 1800);
}
export function open(from = 'manual') { st.err = ''; loadPrefs().then(() => set({})); set({ modal: { type: 'push', from, html: wizard } }); }

const preview = () => `<div class="pz-prev" aria-hidden="true">
  <img src="img/app-192.png" alt="" width="38" height="38">
  <div class="pz-prev-t"><div class="pz-prev-h"><b>Vojta · Fulfilment</b><span>teď</span></div><p>Várka odešla, kouknete prosím na GLS?</p></div></div>`;

const step = (n, ico, html) => `<li><span class="pz-n">${n}</span><span class="pz-ico">${icon(ico, 18)}</span><span>${html}</span></li>`;

function wizard() {
  const s = state(), m = ui.modal || {};
  let h = '', body = '', foot = '';
  if (s === 'ios-install') {
    h = 'Admin jako aplikace';
    body = `<p>Na iPhonu chodí upozornění jen z aplikace na ploše. Trvá to 10 vteřin:</p>
      <ol class="pz-steps">${step(1, 'share', 'Dole v Safari klepněte na <b>Sdílet</b>')}${step(2, 'addHome', 'Vyberte <b>Přidat na plochu</b>')}${step(3, 'bell', 'Otevřete admin z plochy a zapněte upozornění')}</ol>`;
    foot = `<button type="button" class="btn btn-primary" data-act="push-ok">Rozumím</button>`;
  } else if (s === 'denied') {
    h = 'Upozornění jsou zablokovaná';
    body = isIOS ? '<p>Povolte je v <b>Nastavení → Oznámení → NSL admin</b>. Pak se sem vraťte.</p>'
      : '<p>Klikněte na zámek vlevo od adresy, u <b>Oznámení</b> zvolte <b>Povolit</b> a stránku obnovte.</p>';
    foot = `<button type="button" class="btn btn-primary" data-act="push-ok">Rozumím</button>`;
  } else if (s === 'on') {
    h = 'Upozornění jsou zapnutá';
    body = `${preview()}<p>Nastavit, co vám chodí, můžete v <b>Můj účet</b>.</p>`;
    foot = `<button type="button" class="btn btn-primary" data-act="push-ok">Hotovo</button>`;
  } else if (s === 'unsupported') {
    h = 'Tady upozornění nejdou';
    body = '<p>Tenhle prohlížeč je neumí. Na počítači použijte Chrome, Edge nebo Safari, na iPhonu admin z plochy.</p>';
    foot = `<button type="button" class="btn btn-primary" data-act="push-ok">Rozumím</button>`;
  } else {
    h = 'Zapnout upozornění?';
    body = `${preview()}<p>Dáme vám vědět, když vám někdo napíše do Chatu. Další věci si nastavíte v Můj účet.</p>`;
    foot = `<button type="button" class="btn btn-quiet" data-act="push-later">Teď ne</button>
      <button type="button" class="btn btn-primary" data-act="push-on" ${st.busy ? 'disabled' : ''}>${icon('bell', 18)}${st.busy ? 'Zapínám…' : 'Zapnout'}</button>`;
  }
  const inst = st.install && s !== 'ios-install' ? `<button type="button" class="btn btn-sm pz-inst" data-act="push-install">${icon('addHome', 16)}Přidat admin na plochu jako aplikaci</button>` : '';
  return `<div class="layer-back" data-act="push-later"></div>
  <div class="dialog pz" role="dialog" aria-modal="true" aria-labelledby="pz-t" data-el="notifikace-pruvodce" data-layer>
    <button type="button" class="dlg-x" data-act="push-later" aria-label="Zavřít">${icon('x', 20)}</button>
    <div class="pz-app"><img src="img/app-192.png" alt="" width="64" height="64"></div>
    <h2 id="pz-t">${h}</h2>
    <div class="body">${body}${inst}${st.err ? `<p class="bad-t small" role="alert">${esc(st.err)}</p>` : ''}</div>
    <div class="foot">${foot}</div>
  </div>`;
}

// ---------- po konverzacích (Jakub 18. 12.: z jakého chatu notifikace chodí) ----------
/** true = z této konverzace Chatu nechodí upozornění. */
export const chatMuted = id => st.notify.muted.includes(id);
/** Tlačítko zvonku pro hlavičku konverzace (chat.js): data-act="push-mute" data-arg="<id>". */
export const muteButton = id => `<button type="button" class="btn btn-icon btn-quiet pz-mute" data-act="push-mute" data-arg="${id}" aria-pressed="${!chatMuted(id)}" aria-label="${chatMuted(id) ? 'Zapnout upozornění z této konverzace' : 'Ztlumit upozornění z této konverzace'}" title="${chatMuted(id) ? 'Ztlumeno' : 'Upozornění zapnutá'}">${icon(chatMuted(id) ? 'bellOff' : 'bell', 20)}</button>`;
export function toggleMute(id) {
  const m = new Set(st.notify.muted); m.has(id) ? m.delete(id) : m.add(id);
  savePrefs({ muted: [...m] });
  toast(m.has(id) ? 'Z této konverzace nic chodit nebude' : 'Upozornění z této konverzace zapnutá', { ico: m.has(id) ? 'bellOff' : 'bell', ms: 2200 });
}

// ---------- sekce v Můj účet ----------
const sw = (key, label, sub) => `<label class="pz-sw"><span><b>${label}</b><small>${sub}</small></span>
  <input type="checkbox" role="switch" data-change="push-pref" data-arg="${key}" ${st.notify[key] ? 'checked' : ''} ${state() !== 'on' ? 'disabled' : ''}><span class="pz-sw-ui" aria-hidden="true"></span></label>`;
export function accountSection() {
  if (!st.loaded) loadPrefs().then(() => set({}));
  const s = state();
  const status = { on: 'Zapnuto na tomto zařízení', off: 'Na tomto zařízení vypnuto', denied: 'Zablokováno v prohlížeči', 'ios-install': 'Nejdřív přidejte admin na plochu', unsupported: 'Tento prohlížeč je neumí' }[s];
  const btn = s === 'on' ? `<button type="button" class="btn btn-sm" data-act="push-test">Poslat zkušební</button><button type="button" class="btn btn-sm btn-quiet" data-act="push-off" ${st.busy ? 'disabled' : ''}>Vypnout</button>`
    : s === 'off' ? `<button type="button" class="btn btn-sm btn-primary" data-act="push-on" ${st.busy ? 'disabled' : ''}>${icon('bell', 16)}Zapnout</button>`
    : `<button type="button" class="btn btn-sm" data-act="push-open">Jak na to</button>`;
  return `<section class="ucet-push" aria-labelledby="ucet-push-t">
    <h3 id="ucet-push-t">Upozornění</h3>
    <div class="pz-stav"><span class="pz-dot is-${s}"></span><span class="grow">${status}</span></div>
    <div class="pz-akce">${btn}</div>
    ${sw('chat', 'Chat', 'Nové zprávy od týmu')}
    ${st.notify.chat && st.threads?.length ? `<div class="pz-vlakna" role="group" aria-label="Konverzace v Chatu">${st.threads.filter(t => !t.archived).map(t => `<button type="button" class="pz-vl" data-act="push-mute" data-arg="${t.id}" aria-pressed="${!chatMuted(t.id)}" ${state() !== 'on' ? 'disabled' : ''}>${icon(chatMuted(t.id) ? 'bellOff' : 'bell', 14)}<span class="trunc">${esc(t.title || 'Konverzace')}</span></button>`).join('')}</div>` : ''}
    ${sw('inbox', 'Zprávy', 'Nové maily od zákazníků')}
    ${sw('self', 'Moje zprávy', 'Upozornit i na to, co napíšu z jiného zařízení')}
    ${st.install ? `<button type="button" class="btn btn-sm pz-inst" data-act="push-install">${icon('addHome', 16)}Přidat admin na plochu jako aplikaci</button>` : ''}
  </section>`;
}

export const act = {
  'push-on': async () => { const ok = await enable(); if (ok && ui.modal?.type === 'push') set({ modal: { ...ui.modal } }); },
  'push-off': () => disable(),
  'push-later': () => { if (ui.modal?.type === 'push' && state() !== 'on') ls(LS_LATER, String(Date.now())); set({ modal: null }); },
  'push-ok': () => { set({ modal: null }); },
  'push-open': () => open(),
  'push-install': () => install(),
  'push-mute': el => toggleMute(el.dataset.arg),
  'push-pref': el => savePrefs({ [el.dataset.arg]: el.checked }),
  'push-test': async () => {
    if (!live()) { toast('Zkušební upozornění odesláno', { ico: 'check', ms: 2500 }); return; }
    try { const r = await data.pushTest(); toast(r?.queued ? 'Za pár vteřin přijde zkušební upozornění' : 'Tohle zařízení není přihlášené k odběru. Vypněte a zapněte.', { ico: 'bell', ms: 4000 }); }
    catch (e) { toast(e.message, { tone: 'bad' }); }
  },
};

export function initPush() { if (!PREVIEW) keepAlive(); }
