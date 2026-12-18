// Značka a účet (Jakub 18. 12.): skutečné logo nechsenakreslit.cz, klik na logo = úvod (Dnes).
// Spodní panel menu = účet: vlastní jméno, profilovka (sdílené s týmem přes admin_profile_*), změna hesla.
import { ui, set, toast } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { mode, data } from './data/index.js';
import { auth, signOut } from './auth.js';

export const brand = (where = 'rail') => `<a class="brand brand-${where}" href="#/dnes" aria-label="nechsenakreslit.cz admin, úvod" data-el="logo">
  <img class="logo-img logo-l" src="img/logo.webp" alt="" width="560" height="123"><img class="logo-img logo-d" src="img/logo-dark.webp" alt="" width="560" height="123"><img class="logo-fav" src="favicon.svg" alt="" width="32" height="32">${where === 'rail' ? '<span class="brand-tag">admin</span>' : ''}</a>`;

// ---------- profil ----------
const st = { p: null, loading: null };
const email = () => auth.who?.email || '';
const meRow = () => st.p?.team?.find(t => t.email === st.p.me) || null;
function load(force = false) {
  if (mode !== 'api' || !data.profileGet || !email()) return;
  if (st.loading || (st.p && !force)) return;
  st.loading = data.profileGet().then(p => { st.p = p; }, () => { st.p = st.p || { me: email(), team: [] }; }).finally(() => { st.loading = null; set({}); });
}
addEventListener('nk:signout', () => { st.p = null; });
/** { jmeno, foto, email } přihlášeného člověka (pro chat a jiné obrazovky). */
export function profil() {
  load(); const r = meRow();
  return { jmeno: r?.name || email().split('@')[0] || '', foto: r?.avatar || '', email: email() };
}
/** Profil kohokoli z týmu podle e-mailu. */
export const clen = mail => { load(); const r = st.p?.team?.find(t => t.email === mail); return r ? { jmeno: r.name || mail.split('@')[0], foto: r.avatar || '' } : { jmeno: (mail || '?').split('@')[0], foto: '' }; };

const avatar = (name, foto, cls = '') => foto ? `<img class="av av-img ${cls}" src="${esc(foto)}" alt="">` : `<span class="av lilac ${cls}">${esc((name || '?')[0].toUpperCase())}</span>`;

export function account(me) {
  if (mode === 'artifact') return '<div class="me" data-el="uzivatel"><span class="av lilac">Ž</span><span><b>Živá data</b><small>jen čtení</small></span></div>';
  if (mode !== 'api') return `<div class="me" data-el="uzivatel"><span class="av ${me.tone}">${me.name[0]}</span><span><b>${esc(me.name)}</b><small>${esc(me.role)}</small></span></div>`;
  const p = profil();
  return `<button type="button" class="me me-btn" data-act="ucet" data-el="uzivatel" title="Účet a nastavení">${avatar(p.jmeno, p.foto)}<span class="me-txt"><b class="trunc">${esc(p.jmeno)}</b><small class="trunc">${esc(p.email)}</small></span>${icon('chevR', 16)}</button>`;
}

// ---------- dialog Účet ----------
const draft = { foto: undefined, err: '', busy: false };
function dialog() {
  const p = profil(), foto = draft.foto !== undefined ? draft.foto : p.foto;
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog ucet" role="dialog" aria-modal="true" aria-labelledby="ucet-t" data-el="ucet" data-layer>
    <h2 id="ucet-t">Můj účet</h2>
    <div class="body">
      <form class="ucet-profil" data-submit="ucet-ulozit">
        <div class="ucet-foto">${avatar(p.jmeno, foto, 'av-xl')}
          <div class="ucet-foto-akce"><label class="btn btn-sm">${icon('upload', 16)}Nahrát fotku<input type="file" accept="image/*" data-change="ucet-foto" hidden></label>
          ${foto ? '<button type="button" class="btn btn-sm btn-quiet" data-act="ucet-foto-pryc">Odebrat</button>' : ''}</div></div>
        <div class="field"><label for="ucet-jmeno">Jméno, které uvidí tým</label><input class="input" id="ucet-jmeno" name="jmeno" maxlength="40" value="${esc(p.jmeno)}" autocomplete="nickname" data-autofocus></div>
        <div class="field"><label>Přihlašovací e-mail</label><div class="ucet-mail">${esc(p.email)}</div></div>
        <div class="ucet-row"><button class="btn btn-primary" ${draft.busy ? 'disabled' : ''}>Uložit profil</button></div>
      </form>
      <form class="ucet-heslo" data-submit="ucet-heslo" autocomplete="on">
        <h3>Změnit heslo</h3>
        <input type="email" name="username" value="${esc(p.email)}" autocomplete="username" hidden>
        <div class="field"><label for="ucet-h1">Nové heslo</label><input class="input" id="ucet-h1" name="h1" type="password" minlength="12" autocomplete="new-password" required></div>
        <div class="field"><label for="ucet-h2">Nové heslo znovu</label><input class="input" id="ucet-h2" name="h2" type="password" minlength="12" autocomplete="new-password" required></div>
        <p class="muted small">Aspoň 12 znaků. Dvoufázové ověření (kód z aplikace) zůstává.</p>
        <div class="ucet-row"><button class="btn" ${draft.busy ? 'disabled' : ''}>Změnit heslo</button></div>
      </form>
      ${draft.err ? `<p class="bad-t small" role="alert">${esc(draft.err)}</p>` : ''}
    </div>
    <div class="foot"><button type="button" class="btn btn-quiet" data-act="auth-out">${icon('logout', 16)}Odhlásit</button><span class="grow"></span><button type="button" class="btn" data-act="modal-cancel">Zavřít</button></div>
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

export const act = {
  ucet: () => { draft.foto = undefined; draft.err = ''; draft.busy = false; load(true); set({ modal: { type: 'ucet', html: dialog } }); },
  'ucet-foto': async el => { const f = el.files?.[0]; if (!f) return; try { draft.foto = await shrink(f); draft.err = ''; } catch (e) { draft.err = e.message; } refresh(); },
  'ucet-foto-pryc': () => { draft.foto = ''; refresh(); },
  'ucet-ulozit': async form => {
    const jmeno = form.jmeno.value.trim(); if (!jmeno) { draft.err = 'Vyplňte jméno.'; return refresh(); }
    draft.busy = true; draft.err = ''; refresh();
    try { st.p = await data.profileSave(jmeno, draft.foto === undefined ? null : draft.foto); draft.foto = undefined; toast('Profil uložen', { ico: 'check', ms: 2500 }); set({ modal: null }); }
    catch (e) { draft.err = /AVATAR/.test(e.message) ? 'Fotka je moc velká.' : e.message; refresh(); }
    finally { draft.busy = false; }
  },
  'ucet-heslo': async form => {
    const a = form.h1.value, b = form.h2.value;
    if (a.length < 12) { draft.err = 'Heslo musí mít aspoň 12 znaků.'; return refresh(); }
    if (a !== b) { draft.err = 'Hesla se neshodují.'; return refresh(); }
    draft.busy = true; draft.err = ''; refresh();
    try { await data.changePassword(a); form.reset(); toast('Heslo změněno', { ico: 'check', ms: 3000 }); set({ modal: null }); }
    catch (e) { draft.err = e.message; refresh(); }
    finally { draft.busy = false; }
  },
};
export { signOut };
