// Značka a účet (Jakub 18. 12.): skutečné logo nechsenakreslit.cz, klik na logo = úvod (Dnes).
// Spodní panel menu = účet: vlastní jméno, profilovka (sdílené s týmem přes admin_profile_*), změna hesla.
import { ui, set, toast } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { mode, data } from './data/index.js';
import { auth, signOut } from './auth.js';
import { accountSection as pushSection, act as pushAct } from './push.js';

export const brand = (where = 'rail') => `<a class="brand brand-${where}" href="#/dnes" aria-label="nechsenakreslit.cz admin, úvod" data-el="logo">
  <img class="logo-img logo-l" src="img/logo.webp" alt="" width="720" height="212"><img class="logo-img logo-d" src="img/logo-dark.webp" alt="" width="720" height="212"><img class="logo-fav" src="favicon.svg" alt="" width="32" height="32">${where === 'rail' ? '<span class="brand-tag">admin</span>' : ''}</a>`;


// ---------- vzhled (Jakub 18. 12.: tmavý režim a úpravy vzhledu jen v účtu) ----------
export const ACCENTS = { oranzova: ['Oranžová', '#EA653F'], malinova: ['Malinová', '#D6336C'], modra: ['Modrá', '#2F6FDB'], zelena: ['Zelená', '#1F9D6B'], fialova: ['Fialová', '#6A4BE0'], grafit: ['Grafit', '#4E4541'] };
const LOOK0 = { theme: 'light', accent: 'oranzova', density: 'normal', font: 'm' };
export function look() {
  let l = {}; try { l = JSON.parse(localStorage.getItem('atelier.look') || '{}') || {}; if (!l.theme) l.theme = localStorage.getItem('atelier.theme') || 'light'; } catch { /* private mode */ }
  return { ...LOOK0, ...l };
}
const mq = matchMedia('(prefers-color-scheme: dark)');
function applyLook(l = look()) {
  const h = document.documentElement, dark = l.theme === 'dark' || (l.theme === 'auto' && mq.matches);
  if (dark) h.dataset.theme = 'dark'; else delete h.dataset.theme;
  if (l.accent && l.accent !== 'oranzova') h.dataset.accent = l.accent; else delete h.dataset.accent;
  if (l.density === 'compact') h.dataset.density = 'compact'; else delete h.dataset.density;
  if (l.font === 's' || l.font === 'l') h.dataset.font = l.font; else delete h.dataset.font;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111113' : '#FFFDFB');
}
mq.addEventListener?.('change', () => { if (look().theme === 'auto') { applyLook(); set({}); } });
let lookTimer = null;
/** Změní vzhled, uloží v prohlížeči a (přihlášeně) do profilu, ať platí i na dalších zařízeních. */
export function setLook(patch, sync = true) {
  const l = { ...look(), ...patch };
  try { localStorage.setItem('atelier.look', JSON.stringify(l)); localStorage.setItem('atelier.theme', l.theme === 'dark' ? 'dark' : 'light'); } catch { /* private mode */ }
  applyLook(l);
  if (sync && mode === 'api' && data.profileSave) { clearTimeout(lookTimer); lookTimer = setTimeout(() => data.profileSave(null, null, { vzhled: l }).catch(() => {}), 800); }
}
applyLook();

// ---------- profil ----------
const st = { p: null, loading: null };
const email = () => auth.who?.email || '';
const meRow = () => st.p?.team?.find(t => t.email === st.p.me) || null;
function load(force = false) {
  if (mode !== 'api' || !data.profileGet || !email()) return;
  if (st.loading || (st.p && !force)) return;
  st.loading = data.profileGet().then(p => { st.p = p; const v = p?.team?.find(t => t.email === p.me)?.prefs?.vzhled; if (v && JSON.stringify({ ...LOOK0, ...v }) !== JSON.stringify(look())) setLook(v, false); }, () => { st.p = st.p || { me: email(), team: [] }; }).finally(() => { st.loading = null; set({}); });
}
addEventListener('nk:signout', () => { st.p = null; });
/** { jmeno, foto, email } přihlášeného člověka (pro chat a jiné obrazovky). */
export function profil() {
  load(); const r = meRow();
  return { jmeno: r?.name || email().split('@')[0] || '', foto: r?.avatar || '', email: email() };
}
/** Profil kohokoli z týmu podle e-mailu. */
export const clen = mail => { load(); const r = st.p?.team?.find(t => t.email === mail); return r ? { jmeno: r.name || mail.split('@')[0], foto: r.avatar || '' } : { jmeno: (mail || '?').split('@')[0], foto: '' }; };

/** Člen týmu jako profilovka (Jakub 18. 12.: místo jmen všude naše ikony). Pozná e-mail, začátek e-mailu i jméno.
 *  Neznámého (třeba „Tužka“) nechá jako text, ať se informace neztratí. */
export function osoba(kdo, cls = '') {
  const k = String(kdo || '').trim(); if (!k) return '';
  load();
  const low = k.toLowerCase(), pre = low.split('@')[0];
  const r = st.p?.team?.find(t => t.email?.toLowerCase() === low || t.email?.toLowerCase().split('@')[0] === pre || (t.name || '').toLowerCase() === low || (t.name || '').toLowerCase().split(' ')[0] === low);
  if (!r && !/@|\./.test(k) && k.length > 12) return esc(k);
  if (!r && /^(tužka|tuzka|systém|system|automat|n8n)$/i.test(k)) return `<span class="osoba-t">${esc(k)}</span>`;
  const jmeno = r?.name || (pre[0] || '?').toUpperCase() + pre.slice(1);
  return `<span class="osoba ${cls}" role="img" aria-label="${esc(jmeno)}" title="${esc(jmeno)}">${r?.avatar ? `<img src="${esc(r.avatar)}" alt="">` : esc(jmeno[0].toUpperCase())}</span>`;
}

const avatar = (name, foto, cls = '') => foto ? `<img class="av av-img ${cls}" src="${esc(foto)}" alt="">` : `<span class="av lilac ${cls}">${esc((name || '?')[0].toUpperCase())}</span>`;

export function account(me) {
  const btn = (av, b, sm) => `<button type="button" class="me me-btn" data-act="ucet" data-el="uzivatel" title="Účet a vzhled">${av}<span class="me-txt"><b class="trunc">${b}</b><small class="trunc">${sm}</small></span>${icon('chevR', 16)}</button>`;
  if (mode === 'artifact') return btn('<span class="av lilac">Ž</span>', 'Živá data', 'jen čtení');
  if (mode !== 'api') return btn(`<span class="av ${me.tone}">${esc(me.name[0])}</span>`, esc(me.name), esc(me.role));
  const p = profil();
  return `<button type="button" class="me me-btn" data-act="ucet" data-el="uzivatel" title="Účet a nastavení">${avatar(p.jmeno, p.foto)}<span class="me-txt"><b class="trunc">${esc(p.jmeno)}</b><small class="trunc">${esc(p.email)}</small></span>${icon('chevR', 16)}</button>`;
}

/** Malá profilovka do horní lišty na telefonu: otevře Můj účet (vzhled, heslo, odhlášení). */
export function accountIcon() {
  const p = mode === 'api' ? profil() : { jmeno: mode === 'artifact' ? 'Ž' : '?', foto: '' };
  return `<button type="button" class="btn btn-icon btn-quiet top-ucet" data-act="ucet" aria-label="Můj účet a vzhled">${avatar(p.jmeno, p.foto)}</button>`;
}

// ---------- žádosti o přístup (jen vlastník) ----------
const acc = { list: null, busy: '' };
function loadAccess() {
  if (mode !== 'api' || auth.who?.role !== 'owner' || !data.accessRequests) return;
  data.accessRequests().then(l => { acc.list = l || []; refresh(); }, () => { acc.list = []; });
}
const accessHtml = () => !acc.list?.length ? '' : `<section class="ucet-pristupy" aria-label="Žádosti o přístup"><h3>Žádosti o přístup</h3>
  ${acc.list.map(r => `<div class="ucet-req"><span class="grow trunc"><b>${esc(r.email)}</b>${r.note ? `<small class="muted">${esc(r.note)}</small>` : ''}</span>
    <button type="button" class="btn btn-sm btn-primary" data-act="ucet-pustit" data-arg="${esc(r.user_id)}" ${acc.busy ? 'disabled' : ''}>Pustit</button>
    <button type="button" class="btn btn-sm btn-quiet" data-act="ucet-nepustit" data-arg="${esc(r.user_id)}" ${acc.busy ? 'disabled' : ''}>Ne</button></div>`).join('')}</section>`;

// ---------- dialog Účet ----------
const draft = { foto: undefined, jmeno: null, err: '', busy: false };
const segs = (label, key, opts) => { const L = look(); return `<div class="field"><span class="label">${label}</span><div class="seg" role="group" aria-label="${label}">${opts.map(([v, t]) => `<button type="button" data-act="ucet-look" data-arg="${key}:${v}" aria-pressed="${L[key] === v}">${t}</button>`).join('')}</div></div>`; };
function dialog() {
  const L = look(), p = profil(), foto = draft.foto !== undefined ? draft.foto : p.foto;
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog ucet" role="dialog" aria-modal="true" aria-labelledby="ucet-t" data-el="ucet" data-layer>
    <h2 id="ucet-t">${mode === 'api' ? 'Můj účet' : 'Vzhled'}</h2>
    <div class="body">
      ${mode === 'api' ? `<form class="ucet-profil" data-submit="ucet-ulozit">
        <div class="ucet-foto">${avatar(p.jmeno, foto, 'av-xl')}
          <div class="ucet-foto-akce"><label class="btn btn-sm">${icon('upload', 16)}Nahrát fotku<input type="file" accept="image/*" data-change="ucet-foto" hidden></label>
          ${foto ? '<button type="button" class="btn btn-sm btn-quiet" data-act="ucet-foto-pryc">Odebrat</button>' : ''}</div></div>
        <div class="field"><label for="ucet-jmeno">Jméno, které uvidí tým</label><input class="input" id="ucet-jmeno" name="jmeno" maxlength="40" value="${esc(draft.jmeno ?? p.jmeno)}" autocomplete="nickname"></div>
        <div class="field"><label>Přihlašovací e-mail</label><div class="ucet-mail">${esc(p.email)}</div></div>
        <div class="ucet-row"><button class="btn btn-primary" ${draft.busy ? 'disabled' : ''}>Uložit profil</button></div>
      </form>` : ''}
      ${pushSection()}
      <section class="ucet-vzhled" aria-label="Vzhled">
        ${mode === 'api' ? '<h3 id="ucet-vz-t">Vzhled</h3>' : ''}
        ${segs('Režim', 'theme', [['light', 'Světlý'], ['dark', 'Tmavý'], ['auto', 'Podle systému']])}
        <div class="field"><span class="label">Barva</span><div class="ucet-barvy" role="group" aria-label="Barva">${Object.entries(ACCENTS).map(([k, [n, c]]) => `<button type="button" class="ucet-barva" data-act="ucet-look" data-arg="accent:${k}" aria-pressed="${L.accent === k}" title="${n}" aria-label="${n}" data-css="--sw:${c}"></button>`).join('')}</div></div>
        ${segs('Hustota', 'density', [['normal', 'Běžná'], ['compact', 'Kompaktní']])}
        ${segs('Písmo', 'font', [['s', 'Menší'], ['m', 'Běžné'], ['l', 'Větší']])}
      </section>
      ${accessHtml()}
      ${mode === 'api' ? `<form class="ucet-heslo" data-submit="ucet-heslo" autocomplete="on">
        <h3>Změnit heslo</h3>
        <input type="email" name="username" value="${esc(p.email)}" autocomplete="username" hidden>
        <div class="field"><label for="ucet-h1">Nové heslo</label><input class="input" id="ucet-h1" name="h1" type="password" minlength="12" autocomplete="new-password" required></div>
        <div class="field"><label for="ucet-h2">Nové heslo znovu</label><input class="input" id="ucet-h2" name="h2" type="password" minlength="12" autocomplete="new-password" required></div>
        <p class="muted small">Aspoň 12 znaků. Dvoufázové ověření (kód z aplikace) zůstává.</p>
        <div class="ucet-row"><button class="btn" ${draft.busy ? 'disabled' : ''}>Změnit heslo</button></div>
      </form>` : ''}
      ${draft.err ? `<p class="bad-t small" role="alert">${esc(draft.err)}</p>` : ''}
    </div>
    <div class="foot">${mode === 'api' ? `<button type="button" class="btn btn-quiet" data-act="auth-out">${icon('logout', 16)}Odhlásit</button>` : ''}</div>
  </div>`;
}
const refresh = () => set({ modal: ui.modal?.type === 'ucet' ? { ...ui.modal } : ui.modal });

// Fotka se zmenší na 160×160 (čtverec ze středu), JPEG, aby se vešla do profilu (≤ 60 kB).
function shrink(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const s = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 160;
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 160, 160); URL.revokeObjectURL(url);
      let q = .85, out = c.toDataURL('image/jpeg', q); while (out.length > 55000 && q > .4) { q -= .1; out = c.toDataURL('image/jpeg', q); } ok(out); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('Tenhle soubor nejde otevřít jako obrázek.')); };
    img.src = url;
  });
}

async function resolveAccess(id, role) {
  acc.busy = id; refresh();
  try { await data.accessResolve(id, role); acc.list = acc.list.filter(r => r.user_id !== id); toast(role ? 'Přístup povolen' : 'Žádost zamítnuta', { ico: 'check', ms: 2500 }); }
  catch (e) { toast(e.message, { tone: 'bad', ico: 'alert' }); }
  acc.busy = ''; refresh();
}
export const act = {
  ...pushAct,
  'ucet-look': el => { draft.jmeno = document.getElementById('ucet-jmeno')?.value ?? null; /* rozepsané jméno přežije změnu vzhledu */ const [k, v] = el.dataset.arg.split(':'); setLook({ [k]: v }); refresh(); },
  ucet: () => { draft.foto = undefined; draft.jmeno = null; draft.err = ''; draft.busy = false; load(true); loadAccess(); set({ modal: { type: 'ucet', html: dialog } }); },
  'ucet-pustit': el => resolveAccess(el.dataset.arg, 'editor'),
  'ucet-nepustit': el => resolveAccess(el.dataset.arg, null),
  'ucet-foto': async el => { const f = el.files?.[0]; if (!f) return; try { draft.foto = await shrink(f); draft.err = ''; } catch (e) { draft.err = e.message; } refresh(); },
  'ucet-foto-pryc': () => { draft.jmeno = document.getElementById('ucet-jmeno')?.value ?? null; draft.foto = ''; refresh(); },
  'ucet-ulozit': async form => {
    if (draft.busy) return; const jmeno = form.jmeno.value.trim(); draft.jmeno = form.jmeno.value; if (!jmeno) { draft.err = 'Vyplňte jméno.'; return refresh(); }
    draft.busy = true; draft.err = ''; refresh();
    try { st.p = await data.profileSave(jmeno, draft.foto === undefined ? null : draft.foto); draft.foto = undefined; draft.jmeno = null; toast('Profil uložen', { ico: 'check', ms: 2500 }); set({ modal: null }); }
    catch (e) { draft.err = /AVATAR/.test(e.message) ? 'Fotka je moc velká.' : e.message; refresh(); }
    finally { draft.busy = false; }
  },
  'ucet-heslo': async form => {
    if (draft.busy) return; const a = form.h1.value, b = form.h2.value;
    if (a.length < 12) { draft.err = 'Heslo musí mít aspoň 12 znaků.'; return refresh(); }
    if (a !== b) { draft.err = 'Hesla se neshodují.'; return refresh(); }
    draft.busy = true; draft.err = ''; refresh();
    try { await data.changePassword(a); form.reset(); toast('Heslo změněno', { ico: 'check', ms: 3000 }); set({ modal: null }); }
    catch (e) { draft.err = e.message; refresh(); }
    finally { draft.busy = false; }
  },
};
export { signOut };
