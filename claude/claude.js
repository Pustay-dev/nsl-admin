// Stránka „Claude“: stažení DBA OS a povolení, aby Claude směl číst e-shop. Přihlášení je stejné jako do adminu.
import { html, render, useEffect, useState } from '../src/ui.js';
import { sb, rpc } from '../src/api.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../src/config.js';
import { Gate, resolveSession } from '../src/auth.js';

const SOUBOR = 'dba-os.zip';
const zadost = new URLSearchParams(location.search).get('authorization_id');

async function auth(telo) {
  const { data: { session } } = await sb().auth.getSession();
  const r = await fetch(SUPABASE_URL + '/auth/v1/oauth/authorizations/' + encodeURIComponent(zadost) + (telo ? '/consent' : ''), {
    method: telo ? 'POST' : 'GET', body: telo && JSON.stringify(telo),
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Žádost už neplatí. Vrať se do Clauda a připoj E-shop znovu.');
  return data;
}

// Odejít smíme jen zpátky do Clauda, nikam jinam.
function odejit(url) {
  const u = new URL(url);
  const claude = u.protocol === 'https:' && /^claude\.(ai|com)$/.test(u.hostname);
  const pocitac = u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
  if (!claude && !pocitac) throw new Error('Tahle žádost nejde z Clauda. Nic jsem nepovolil.');
  location.assign(url);
}

const Ram = ({ children, chyba }) => html`<div class="gate"><div class="box"><div class="col">${children}</div><div class="err-line" role="alert">${chyba}</div></div></div>`;

function Povoleni({ kdo }) {
  const [z, setZ] = useState(null);
  const [chyba, setChyba] = useState('');
  const [bezi, setBezi] = useState(false);
  useEffect(() => { auth().then(setZ).catch(e => setChyba(e.message)); }, []);
  const povolit = async () => {
    setBezi(true); setChyba('');
    try {
      await rpc('claude_povolit', { p_zadost: zadost });
      // U opakovaného připojení posílá Supabase adresu zpět rovnou (redirect_url).
      odejit(z.redirect_url || (await auth({ action: 'approve' })).redirect_url);
    } catch (e) { setChyba(/CLAUDE_CLIENT_REFUSED/.test(e.message) ? 'Tahle žádost nejde z Clauda. Nic jsem nepovolil.' : e.message); setBezi(false); }
  };
  const odmitnout = async () => {
    setBezi(true);
    try { odejit(z.redirect_url ? 'https://claude.ai/' : (await auth({ action: 'deny' })).redirect_url); }
    catch (e) { setChyba(e.message); setBezi(false); }
  };
  return html`<${Ram} chyba=${chyba}>
    <h1>Povolit Claudovi číst e‑shop?</h1>
    <div class="muted small">Jsi přihlášený účet <b>${kdo}</b>. Claude uvidí data podle tvého účtu. Nic nezmění, neodešle ani nesmaže. Povolení platí 90 dní.</div>
    <div class="muted small">Pokračuj jen tehdy, když jsi připojení před chvílí spustil(a) v Claudovi ty.</div>
    <button class="btn primary" style="justify-content:center" disabled=${!z || bezi} onClick=${povolit}>${bezi ? 'Povoluju…' : 'Povolit'}</button>
    <button class="btn ghost" style="justify-content:center" disabled=${!z || bezi} onClick=${odmitnout}>Nepovolit</button>
  <//>`;
}

function Stazeni({ kdo, vlastnik }) {
  const [chyba, setChyba] = useState('');
  const [bezi, setBezi] = useState(false);
  const stahnout = async () => {
    setBezi(true); setChyba('');
    const { data, error } = await sb().storage.from('claude-soubory').download(SOUBOR);
    setBezi(false);
    if (error) return setChyba('Soubor se nepodařilo stáhnout. Zkus to za chvíli znovu.');
    const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = SOUBOR; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  // Novou verzi nahrává jen vlastník; hlídá to i databáze.
  const nahrat = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setChyba('Nahrávám…');
    const { error } = await sb().storage.from('claude-soubory').upload(SOUBOR, f, { upsert: true, contentType: 'application/zip' });
    setChyba(error ? 'Nahrát se nepodařilo: ' + error.message : 'Hotovo, tým si stáhne novou verzi.');
  };
  return html`<${Ram} chyba=${chyba}>
    <h1>Claude a e-shop</h1>
    <div class="muted small">Jsi přihlášený účet <b>${kdo}</b>. Udělej to na počítači, stačí jednou.</div>
    <div class="small">1. Stáhni si DBA OS. E-shop už je v něm nastavený.</div>
    <button class="btn primary" style="justify-content:center" disabled=${bezi} onClick=${stahnout}>${bezi ? 'Stahuju…' : 'Stáhnout DBA OS'}</button>
    <div class="small">2. V Claudovi otevři pluginy, klikni na Add, pak na Upload plugin a nahraj stažený soubor.</div>
    <a class="btn" style="justify-content:center" href="https://claude.ai/customize/plugins" target="_blank" rel="noopener">Otevřít pluginy v Claudovi</a>
    <div class="small">3. V nahraném DBA OS otevři záložku Connectors, u E-shopu klikni na Connect a tady ho povol. Pak se Clauda zeptej třeba: Kolik objednávek čeká na tisk?</div>
    ${vlastnik && html`<label class="f">Jen pro tebe: nahrát novou verzi DBA OS<input class="in" type="file" accept=".zip,application/zip" onChange=${nahrat}/></label>`}
  <//>`;
}

function Stranka() {
  const [stav, setStav] = useState(null);
  useEffect(() => { resolveSession().then(setStav).catch(() => setStav({ step: 'login' })); }, []);
  if (!stav) return html`<${Ram}><span class="dim">…</span><//>`;
  if (stav.step !== 'ok') return html`<${Gate} initial=${stav} onReady=${who => setStav({ step: 'ok', who })}/>`;
  const kdo = stav.who.email;
  return zadost ? html`<${Povoleni} kdo=${kdo}/>` : html`<${Stazeni} kdo=${kdo} vlastnik=${stav.who.role === 'owner'}/>`;
}

render(html`<${Stranka}/>`, document.getElementById('app'));
