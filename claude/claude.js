// Stránka „Claude“: povolení číst e-shop, zapnutí změn a potvrzení změn, které Claude nesmí udělat sám. Přihlášení je stejné jako do adminu.
import { html, render, useEffect, useState } from '../src/ui.js';
import { sb, rpc } from '../src/api.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../src/config.js';
import { Gate, resolveSession } from '../src/auth.js';

const adresa = new URLSearchParams(location.search);
const zadost = adresa.get('authorization_id'), zmena = adresa.get('zmena');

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
  // Plný přístup má jen aplikace pro týmového Clauda. Každá jiná (Claude ve Slacku) vidí jen to, co celý tým, hlídá to claude_brana.
  const spolecny = z && z.client && z.client.id !== '6bf24059-6121-4105-9fd3-92c56300f40b';
  return html`<${Ram} chyba=${chyba}>
    <h1>${spolecny ? 'Povolit Claudovi ve Slacku číst e‑shop?' : 'Povolit Claudovi číst e‑shop?'}</h1>
    <div class="muted small">Jsi přihlášený účet <b>${kdo}</b>. ${spolecny ? 'Každý ve Slacku se přes něj dostane k výrobě, stylům, reklamám, produktům a automatizacím. Zákazníky ani peníze neuvidí a nic nezmění.' : 'Claude uvidí data podle tvého účtu. Tímhle nic nezmění, změny se zapínají zvlášť.'} Povolení platí 90 dní.</div>
    <div class="muted small">Pokračuj jen tehdy, když jsi připojení před chvílí spustil(a) v Claudovi ty.</div>
    <button class="btn primary" style="justify-content:center" disabled=${!z || bezi} onClick=${povolit}>${bezi ? 'Povoluju…' : 'Povolit'}</button>
    <button class="btn ghost" style="justify-content:center" disabled=${!z || bezi} onClick=${odmitnout}>Nepovolit</button>
  <//>`;
}

// Co je teď a co bude, lidsky. Technická čísla nikomu nepomůžou, ukazujeme jen to, co se mění.
const NAZVY = { p_order_name: 'objednávka', order: 'objednávka', p_order: 'objednávka', p_orders: 'objednávky', objednavka: 'objednávka', p_note: 'poznámka', note: 'poznámka', notes: 'poznámka', p_done: 'vyřešeno', name: 'jméno', company: 'firma',
  address1: 'ulice', address2: 'doplněk', city: 'město', zip: 'PSČ', country_code: 'země', phone: 'telefon', velikost: 'velikost', p_size: 'velikost', vyroba: 'výroba', kontrola: 'kontrola', platba: 'platba', reason: 'důvod', refund: 'vrátit peníze',
  p_subject: 'předmět', predmet: 'předmět', p_body: 'text', text: 'text', komu: 'komu', stav: 'stav', p_status: 'stav', p_severity: 'závažnost', zavaznost: 'závažnost', p_action: 'rozhodnutí', p_outcome: 'rozhodnutí', kind: 'druh', label: 'název', p_text: 'text', p_delete: 'smazat',
  kdo: 'kdo', zeme: 'země', datum_od: 'od', datum_do: 'do', dny: 'dny', poznamka: 'poznámka', zdroj: 'zdroj', p_key: 'část webu', koncept: 'nový text', na_webu: 'na webu', zastaveno: 'zastaveno', duvod: 'důvod', zruseno: 'zrušeno', vratka: 'vratka', portret: 'portrét', portrety: 'portréty', p_image: 'nový portrét' };
const SKRYT = new Set(['id', 'p_id', 'p_item', 'p_revision', 'revize', 'updated_at', 'p_draft_id', 'p_message_id', 'zdroj_url', 'overeno']);
const SLOVA = { awaiting_qc: 'čeká na kontrolu', queued: 've frontě', preparing: 'připravuje se', ready_for_print: 'připraveno k tisku', blocked: 'zastaveno', fulfilled: 'předáno dopravci', cancelled: 'zrušeno', paid: 'zaplaceno', refunded: 'vráceno', pending: 'čeká', approved: 'schváleno', approve: 'schválit', reject: 'vrátit', rejected: 'zamítnuto', cancel: 'nevyrábět', continue: 'vyrobit' };
const hodnota = v => typeof v === 'string' && SLOVA[v] ? SLOVA[v] : v === true ? 'ano' : v === false ? 'ne' : v == null || v === '' ? 'prázdné' : Array.isArray(v) ? v.map(x => typeof x === 'object' ? radky(x).map(r => r.join(' ')).join(', ') : x).join('\n') : typeof v === 'object' ? radky(v).map(r => r.join(': ')).join('\n') : String(v);
function radky(o) {
  return Object.entries(o || {}).flatMap(([k, v]) => SKRYT.has(k) || v == null ? [] : ['p', 'address', 'p_patch'].includes(k) && typeof v === 'object' ? radky(v) : [[NAZVY[k] || k, hodnota(v)]]);
}
const Udaje = ({ nadpis, r }) => r.length > 0 && html`<section class="cl-udaje"><h2>${nadpis}</h2><dl>${r.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></section>`;

const CHYBY = { UZ_VYRIZENO: 'Tahle změna už je vyřízená.', NAVRH_VYPRSEL: 'Návrh platil 15 minut a vypršel. Řekni Claudovi, ať ho připraví znovu.', MEZITIM_ZMENENO: 'Mezitím to změnil někdo jiný. Řekni Claudovi, ať změnu připraví znovu.', NAVRH_NENALEZEN: 'Tenhle návrh tu není, nebo ho připravil Claude někoho jiného.', ADMIN_ROLE_INSUFFICIENT: 'Na tohle nemáš v adminu práva.', CLAUDE_NEPRIPOJEN: 'Nejdřív připoj E‑shop v Claudovi.' };
const hlaska = e => { const k = Object.keys(CHYBY).find(x => (e.code + ' ' + e.message).includes(x)); return k ? CHYBY[k] : 'Nepovedlo se to a nic se nezměnilo: ' + e.message; };

function Zmena({ id }) {
  const [z, setZ] = useState(null);
  const [chyba, setChyba] = useState('');
  const [bezi, setBezi] = useState(false);
  const [hotovo, setHotovo] = useState('');
  useEffect(() => { rpc('claude_zmena', { p_id: id }).then(setZ).catch(e => setChyba(hlaska(e))); }, []);
  const rozhodni = async ano => {
    setBezi(true); setChyba('');
    try {
      const r = await rpc('claude_zmena_potvrdit', { p_id: id, p_ano: ano });
      if (!ano) return setHotovo('Zahozeno, nic se nezměnilo.');
      if (r.edge) {
        // Tyhle změny jdou i do Shopify, proto je dělá stejná serverová funkce jako tlačítko v adminu.
        let d, ok = false;
        try {
          const { data: { session } } = await sb().auth.getSession();
          const o = await fetch(SUPABASE_URL + '/functions/v1/' + r.edge, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify(r.parametry) });
          d = await o.json().catch(() => ({ error: 'HTTP ' + o.status })); ok = o.ok;
        } catch { setZ({ ...z, stav: 'vyrizeno' }); return setChyba('Spojení spadlo. Nevím, jestli se změna provedla, podívej se na objednávku v adminu. Znovu ji neposílej.'); }
        await rpc('claude_zmena_potvrdit', { p_id: id, p_ano: ok, p_vysledek: d });
        setZ({ ...z, stav: 'vyrizeno' });
        if (!ok) return setChyba('Neprovedlo se to: ' + (d?.error || 'neznámá chyba'));
        if (d?.shopify?.status === 'failed') return setChyba('V databázi hotovo, ale Shopify to odmítl: ' + d.shopify.error);
      }
      setHotovo('Hotovo. Můžeš se vrátit do Clauda.');
    } catch (e) { setChyba(hlaska(e)); } finally { setBezi(false); }
  };
  if (hotovo) return html`<${Ram}><h1>${hotovo}</h1><//>`;
  if (!z) return html`<${Ram} chyba=${chyba}>${!chyba && html`<span class="dim">…</span>`}<//>`;
  const konec = z.stav !== 'navrh' ? CHYBY.UZ_VYRIZENO : z.vyprselo ? CHYBY.NAVRH_VYPRSEL : '';
  const nebezpecne = z.akce.includes('smazat') || z.akce === 'objednavku_zrusit';
  return html`<${Ram} chyba=${chyba || konec}>
    <h1>${z.popis}?</h1>
    <div class="muted small">Připravil Claude: ${z.duvod}</div>
    <${Udaje} nadpis="Teď" r=${radky(Array.isArray(z.pred) ? { portrety: z.pred } : z.pred)}/>
    ${!z.akce.includes('smazat') && html`<${Udaje} nadpis="Bude" r=${radky(z.parametry)}/>`}
    ${!konec && html`<div class="cl-akce"><button class=${'btn lg ' + (nebezpecne ? 'danger' : 'primary')} disabled=${bezi} onClick=${() => rozhodni(true)}>${bezi ? 'Provádím…' : z.akce.includes('smazat') ? 'Smazat do koše' : z.parametry.refund === true ? 'Zrušit a vrátit peníze' : z.akce === 'objednavku_zrusit' ? 'Zrušit objednávku' : 'Potvrdit'}</button>
      <button class="btn lg ghost" disabled=${bezi} onClick=${() => rozhodni(false)}>Zahodit</button></div>`}
  <//>`;
}

function Prehled({ kdo }) {
  const [zapis, setZapis] = useState(undefined); // undefined = nevíme nebo na ně nemá práva
  const [chyba, setChyba] = useState('');
  const [bezi, setBezi] = useState(false);
  useEffect(() => { rpc('claude_zapis', { p_ano: null }).then(v => setZapis(v)).catch(e => { if (!/INSUFFICIENT/.test(e.code + e.message)) setChyba(hlaska(e)); }); }, []);
  const prepni = async ano => { setBezi(true); setChyba(''); try { setZapis(await rpc('claude_zapis', { p_ano: ano })); } catch (e) { setChyba(hlaska(e)); } finally { setBezi(false); } };
  return html`<${Ram} chyba=${chyba}>
    <h1>Claude a e‑shop</h1>
    <div class="muted small">Jsi přihlášený účet <b>${kdo}</b>.</div>
    ${zapis === undefined ? html`<div class="small">E‑shop připojíš v Claudovi: Customize, Connectors, E‑shop, Connect.</div>` : zapis ? html`
      <div class="small"><b>Změny jsou zapnuté</b> do ${new Date(zapis).toLocaleDateString('cs-CZ')}.</div>
      <button class="btn lg" disabled=${bezi} onClick=${() => prepni(false)}>Vypnout změny</button>` : html`
      <div class="small">Claude teď jen čte. Když změny zapneš:</div>
      <ul class="cl-seznam small"><li>Vratné věci udělá po tvém „ano“ v chatu.</li><li>Peníze, adresu, tisk, mazání a maily zákazníkům potvrdíš kliknutím tady.</li><li>Všechno se zapíše. Vratné změny i smazané věci jdou obnovit.</li></ul>
      <button class="btn lg primary" disabled=${bezi} onClick=${() => prepni(true)}>${bezi ? 'Zapínám…' : 'Zapnout změny'}</button>`}
  <//>`;
}

function Stranka() {
  const [stav, setStav] = useState(null);
  useEffect(() => { resolveSession().then(setStav).catch(() => setStav({ step: 'login' })); }, []);
  if (!stav) return html`<${Ram}><span class="dim">…</span><//>`;
  if (stav.step !== 'ok') return html`<${Gate} initial=${stav} onReady=${who => setStav({ step: 'ok', who })}/>`;
  const kdo = stav.who.email;
  return zadost ? html`<${Povoleni} kdo=${kdo}/>` : zmena ? html`<${Zmena} id=${zmena}/>` : html`<${Prehled} kdo=${kdo}/>`;
}

render(html`<${Stranka}/>`, document.getElementById('app'));
