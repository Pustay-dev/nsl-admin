// Sign-in gate for api mode: e-mail + password, then the 6-digit code from the authenticator app.
// Accounts, allowlist and TOTP enrolment are managed in the current admin; this screen only signs in.
import { auth } from '../auth.js';
import { esc } from '../format.js';
import { logo } from '../art.js';
import { OLD_ADMIN_URL } from '../config.js';

const err = () => (auth.error ? `<p class="gate-err" role="alert">${esc(auth.error)}</p>` : '');
const STEPS = {
  checking: () => `<p class="muted">Ověřuji přihlášení…</p>`,
  login: () => `<form class="gate-form" data-submit="auth-login">
      <div class="field"><label for="g-email">E-mail</label><input class="input" id="g-email" name="email" type="email" data-k="g-email" autocomplete="username" required></div>
      <div class="field"><label for="g-pw">Heslo</label><input class="input" id="g-pw" name="password" type="password" data-k="g-pw" autocomplete="current-password" required></div>
      ${err()}<button class="btn btn-primary" ${auth.busy ? 'disabled' : ''}>Přihlásit se</button>
      <p class="muted small">Nemáte ještě účet? <a class="link" href="${OLD_ADMIN_URL}" rel="noopener">Vytvořte si ho v současném adminu</a> (Create account), potvrďte e-mail a nastavte ověřovací aplikaci. Pak se přihlaste tady.</p></form>`,
  challenge: () => `<form class="gate-form" data-submit="auth-totp">
      <div class="field"><label for="g-code">Kód z ověřovací aplikace</label><input class="input gate-code" id="g-code" name="code" data-k="g-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></div>
      ${err()}<button class="btn btn-primary" ${auth.busy ? 'disabled' : ''}>Ověřit</button>
      <button type="button" class="link" data-act="auth-out">Přihlásit se jiným účtem</button></form>`,
  enroll: () => `<p>Tento účet ještě nemá nastavenou ověřovací aplikaci. Nastavte ji jednou v <a class="link" href="${OLD_ADMIN_URL}" rel="noopener">současném adminu</a> a pak se vraťte.</p>
      <button type="button" class="link" data-act="auth-out">Přihlásit se jiným účtem</button>`,
  denied: () => `<p>Účet ${esc(auth.who?.email || '')} nemá přístup do adminu. O přidání požádejte Jakuba.</p>
      <button type="button" class="link" data-act="auth-out">Přihlásit se jiným účtem</button>`,
};
export const gateHtml = () => `<main class="gate" data-el="prihlaseni"><div class="card gate-card">
    <div class="gate-brand">${logo()}<span class="brand-name">nechsenakreslit.cz</span></div>
    <h1>Přihlášení do Ateliéru</h1>${(STEPS[auth.step] || STEPS.login)()}
    <p class="muted tiny">Živá data. Stejný účet a druhý faktor jako v současném adminu.</p>
  </div></main>`;
