// Přihlášení a registrace (api režim), celý tok jako ve starém adminu (Jakub 18. 12.):
// přihlášení | vytvoření účtu → potvrzení e-mailu → nastavení ověřovací aplikace (QR + klíč) → kód → žádost o přístup.
// Každé další přihlášení: e-mail + heslo, pak 6místný kód z aplikace. Průvodce „Jak na to“ u každého kroku.
import { auth } from '../auth.js';
import { esc } from '../format.js';
import { brand } from '../ucet.js';
import { icon } from '../icons.js';
import { refresh, toast } from '../ui.js';
import { data } from '../data/index.js';

const g = { tab: 'login', confirm: '', enroll: null, enrolling: false, err: '', busy: false, asked: false };
addEventListener('nk:signout', () => Object.assign(g, { tab: 'login', confirm: '', enroll: null, err: '', asked: false }));

const err = () => { const e = g.err || auth.error; return e ? `<p class="gate-err" role="alert">${esc(e)}</p>` : ''; };
const busy = () => g.busy || auth.busy;
const out = () => `<button type="button" class="link gate-out" data-act="auth-out">Přihlásit se jiným účtem</button>`;
// Jedno pole na 6 číslic (vložení i automatické doplnění kódu fungují), vizuálně 6 políček. Vedle skryté jméno účtu,
// aby správce hesel nepovažoval pole na kód za e-mail.
const otp = (submit, label) => `<form class="gate-form" data-submit="${submit}" autocomplete="off">
    <input type="email" name="username" value="${esc(auth.who?.email || g.confirm || '')}" autocomplete="username" hidden tabindex="-1">
    <div class="field"><label for="g-code">${label}</label>
      <div class="otp"><span></span><span></span><span></span><span></span><span></span><span></span>
      <input class="otp-in" id="g-code" name="code" data-k="g-code" data-otp="${submit}" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" enterkeyhint="done" spellcheck="false" aria-describedby="g-code-h" required ${busy() ? 'disabled' : ''}></div>
    </div>
    ${err()}<button class="btn btn-primary btn-lg" ${busy() ? 'disabled' : ''}>${busy() ? 'Ověřuji…' : 'Ověřit'}</button></form>`;
const howApp = `<ol class="gate-steps">
    <li>Do telefonu si nainstalujte ověřovací aplikaci, třeba <b>Google Authenticator</b> nebo <b>Microsoft Authenticator</b> (zdarma v App Store i Google Play). Hodí se i 1Password.</li>
    <li>V aplikaci klepněte na <b>+</b> a <b>naskenujte QR kód</b> níže. Když admin máte otevřený přímo v telefonu, zkopírujte <b>klíč</b> a v aplikaci zvolte „Zadat klíč ručně“.</li>
    <li>Aplikace začne ukazovat <b>6 číslic</b>, které se mění každých 30 sekund. Opište je do pole dole.</li></ol>`;
const howCode = `<details class="gate-help"><summary>${icon('alert', 16)}Kde kód najdu?</summary>
    <ol class="gate-steps">
      <li>Otevřete v telefonu ověřovací aplikaci (Google nebo Microsoft Authenticator, 1Password…).</li>
      <li>Najděte řádek <b>nechsenakreslit</b> / <b>nsl-admin</b> se svým e-mailem.</li>
      <li>Opište 6 číslic. Kód platí 30 sekund. Když nesedí, počkejte na nový a zkuste znovu.</li></ol>
    <p class="muted small">Ztratili jste telefon nebo aplikaci? Napište Jakubovi, ověření vám zruší a nastavíte si nové.</p></details>`;

const STEPS = {
  checking: () => `<p class="muted">Ověřuji přihlášení…</p>`,
  login: () => {
    if (g.confirm) return `<h1>Zkontrolujte e-mail</h1>
      <p>Na <b>${esc(g.confirm)}</b> jsme poslali odkaz pro potvrzení účtu. Otevřete ho a pak se tady přihlaste. Když vás odkaz zavede na jinou stránku, nevadí, účet je potvrzený.</p>
      <p class="muted small">E-mail nepřišel? Podívejte se do spamu, nebo počkejte pár minut.</p>
      <button type="button" class="btn btn-primary btn-lg" data-act="gate-tab" data-arg="login">Potvrdil(a) jsem, přihlásit se</button>`;
    const up = g.tab === 'signup';
    return `<h1>${up ? 'Nový účet' : 'Přihlášení'}</h1>
    <div class="seg gate-tabs" role="tablist"><button type="button" role="tab" aria-selected="${!up}" aria-pressed="${!up}" data-act="gate-tab" data-arg="login">Přihlásit se</button><button type="button" role="tab" aria-selected="${up}" aria-pressed="${up}" data-act="gate-tab" data-arg="signup">Vytvořit účet</button></div>
    <form class="gate-form" data-submit="${up ? 'gate-signup' : 'auth-login'}" autocomplete="on">
      <div class="field"><label for="g-email">E-mail</label><input class="input" id="g-email" name="email" type="email" data-k="g-email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" required></div>
      <div class="field"><label for="g-pw">${up ? 'Zvolte heslo' : 'Heslo'}</label><input class="input" id="g-pw" name="password" type="password" data-k="g-pw" autocomplete="${up ? 'new-password' : 'current-password'}" ${up ? 'minlength="12"' : ''} required></div>
      ${up ? '<p class="muted small">Aspoň 12 znaků, nejsnáz celá věta. Potom potvrdíte e-mail, nastavíte si ověřovací aplikaci v telefonu a Jakub vám pustí přístup.</p>' : ''}
      ${err()}<button class="btn btn-primary btn-lg" ${busy() ? 'disabled' : ''}>${up ? (busy() ? 'Vytvářím…' : 'Vytvořit účet') : (busy() ? 'Přihlašuji…' : 'Přihlásit se')}</button>
    </form>
    ${up ? '' : '<p class="muted small">Po hesle vás požádáme o 6místný kód z ověřovací aplikace v telefonu.</p>'}`;
  },
  challenge: () => `<h1>Kód z aplikace</h1>
    <p class="muted" id="g-code-h">Otevřete v telefonu ověřovací aplikaci a opište 6 číslic u nechsenakreslit.</p>
    ${otp('auth-totp', 'Kód (6 číslic)')}${howCode}${out()}`,
  enroll: () => {
    if (!g.enroll && !g.enrolling && !g.err) startEnroll();
    const e = g.enroll;
    return `<h1>Zabezpečení účtu</h1>
    <p class="muted" id="g-code-h">Jednou si nastavíte ověřovací aplikaci. Pak ji admin chce při každém přihlášení.</p>
    ${howApp}
    ${e ? `<div class="gate-qr"><img src="${esc(e.qr)}" alt="QR kód pro ověřovací aplikaci" width="184" height="184"></div>
      <div class="gate-key"><span class="muted small">Klíč pro ruční zadání</span><code>${esc(e.secret.replace(/(.{4})/g, '$1 ').trim())}</code>
        <div class="gate-key-akce"><button type="button" class="btn btn-sm" data-act="gate-copy">${icon('check', 16)}Zkopírovat klíč</button>${e.uri ? `<a class="btn btn-sm btn-quiet gate-uri" href="${esc(e.uri)}">Otevřít v aplikaci</a>` : ''}</div></div>`
      : g.err ? '<button type="button" class="btn" data-act="gate-enroll-retry">Zkusit znovu připravit QR kód</button>' : '<div class="gate-qr is-loading" aria-label="Připravuji QR kód"></div>'}
    ${otp('gate-enroll', 'Kód z aplikace (6 číslic)')}${out()}`;
  },
  denied: () => g.asked
    ? `<h1>Žádost odeslána</h1><p>Jakub ji uvidí v adminu (Můj účet → Přístupy) a jedním klepnutím vás pustí. Pak se sem vraťte a obnovte stránku.</p>${out()}`
    : `<h1>Požádat o přístup</h1><p>Jste přihlášen(a) jako <b>${esc(auth.who?.email || '')}</b>, ale do adminu zatím nemáte přístup. Pošlete žádost, Jakub ji schválí.</p>
    <form class="gate-form" data-submit="gate-ask"><div class="field"><label for="g-note">Poznámka (nepovinné)</label><input class="input" id="g-note" name="note" data-k="g-note" maxlength="300" placeholder="např. Vojta, podpora"></div>
      ${err()}<button class="btn btn-primary btn-lg" ${busy() ? 'disabled' : ''}>${busy() ? 'Posílám…' : 'Poslat žádost'}</button></form>${out()}`,
};
export const gateHtml = () => `<main class="gate" data-el="prihlaseni"><div class="card gate-card">
    <div class="gate-brand">${brand('gate')}</div>
    ${(STEPS[auth.step] || STEPS.login)()}
  </div></main>`;

async function startEnroll() {
  g.enrolling = true;
  try { g.enroll = await data.mfaEnrollStart(); g.err = ''; } catch (e) { g.err = e.message; }
  g.enrolling = false; refresh();
}
async function step(fn) {
  if (busy()) return;
  g.busy = true; g.err = ''; auth.error = ''; refresh();
  try { await fn(); } catch (e) { g.err = e.message || 'Něco se nepovedlo.'; }
  g.busy = false; refresh();
}
const reauth = () => dispatchEvent(new CustomEvent('nk:reauth'));

export const act = {
  'gate-enroll-retry': () => { g.err = ''; refresh(); },
  'gate-tab': el => { g.tab = el.dataset.arg; g.confirm = ''; g.err = ''; auth.error = ''; refresh(); },
  'gate-signup': form => step(async () => {
    const email = form.email.value.trim();
    if (form.password.value.length < 12) throw new Error('Heslo musí mít aspoň 12 znaků.');
    const r = await data.signUp(email, form.password.value);
    if (r.session) reauth(); else { g.confirm = email; g.tab = 'login'; } // stejná obrazovka, ať účet existoval nebo ne
  }),
  'gate-enroll': form => step(async () => {
    const code = form.code.value.replace(/\D/g, ''); if (code.length !== 6) throw new Error('Kód má 6 číslic.');
    if (!g.enroll) throw new Error('QR kód se ještě připravuje.');
    await data.mfaEnrollVerify(g.enroll.id, code); g.enroll = null; toast('Ověřovací aplikace nastavena', { ico: 'check' }); reauth();
  }),
  'gate-ask': form => step(async () => {
    try { await data.requestAccess(form.note.value.trim()); g.asked = true; }
    catch (e) { throw new Error(/REQUESTS_FULL/.test(e.code || e.message) ? 'Čeká moc žádostí. Napište Jakubovi napřímo.' : e.message); }
  }),
  'gate-copy': () => { const s = g.enroll?.secret || ''; (navigator.clipboard?.writeText(s) || Promise.reject()).then(() => toast('Klíč zkopírován', { ico: 'check', ms: 2000 }), () => toast('Klíč: ' + s, { ms: 8000 })); },
};

// Kód: jen číslice; po 6. číslici se formulář odešle sám (i při vložení nebo automatickém doplnění).
document.addEventListener('input', e => {
  const el = e.target.closest?.('[data-otp]'); if (!el) return;
  const v = el.value.replace(/\D/g, '').slice(0, 6); if (v !== el.value) el.value = v;
  if (v.length === 6 && !busy()) el.form?.requestSubmit();
});
