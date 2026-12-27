// Zprávy: načítání bez zbytečných volání a rozepsané texty, které se neztratí. Společné pro konverzaci, hromadnou kontrolu a menu portrétu.
import { data } from './data/index.js';
import { use, reload, peek } from './remote.js';

// ---------- jedna zpráva ----------
// Vyřízená zpráva se už nemění, přesto se každou minutu četla znovu (3 volání na zprávu). Teď se čte znovu,
// jen když se u ní něco změnilo v seznamu, končí platnost odkazu na přílohu, nebo o to někdo řekne (obnov).
const cteno = new Map(), chci = new Map(); let chciVse = 0;
const HOTOVE = ['answered', 'ignored', 'spam', 'system'], DVE_H = 72e5;
const plati = url => { try { return JSON.parse(atob(new URL(url).searchParams.get('token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 - Date.now() > 24e4; } catch { return false; } };
function beze(id) {
  const d = peek('message:' + id), r = (peek('inbox') || []).find(m => m.id === id);
  if (!d || !r || d.prilohy_chyba || (cteno.get(id) || 0) < Math.max(chciVse, chci.get(id) || 0)) return false;
  const k = d.koncepty?.[0]?.stav || null;
  if (!HOTOVE.includes(r.stav) || r.odesila || d.stav !== r.stav || k !== (r.koncept?.stav || null) || (k && k !== 'sent')) return false;
  if (!(Date.now() - Date.parse(r.kdy) > DVE_H)) return false; // přílohy chodí ze schránky se zpožděním
  return [...(d.prilohy || []), ...(d.koncepty?.[0]?.soubory_odpovedi || [])].every(a => plati(a.url));
}
export const nacti = id => { if (beze(id)) return Promise.resolve(peek('message:' + id)); const t = Date.now(); return data.message(id).then(d => { cteno.set(id, t); return d; }); };
export const zprava = id => use('message:' + id, () => nacti(id));
export function obnov(ids) { const t = Date.now(); if (ids) for (const id of ids) { chci.set(id, t); reload('message:' + id); } else { chciVse = t; reload('message:'); } }

// ---------- rozepsané texty ----------
// Drží se v zařízení, dokud neodejdou: 'atelier.inbox.edit:'<koncept> = úprava odpovědi, 'atelier.inbox.new:'<zpráva> = vlastní zpráva.
const EDIT = 'atelier.inbox.edit:', NOVA = 'atelier.inbox.new:', MESIC = 30 * 864e5;
// Dnešní admin běží vedle na stejné adrese a texty sdílí, proto se čtou z prohlížeče pokaždé znovu. V paměti je jen to, co se tam nevešlo.
// Text patří přihlášenému účtu: cizí se neukazuje ani nemaže (odkládá se pod klíč '…@účet'). Bez účtu (z dnešního adminu) ho vidí každý.
const nevesloSe = new Map();
const ucet = () => { try { return JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.id || ''; } catch { return ''; } };
const cti = raw => { try { return JSON.parse(raw || 'null'); } catch { return null; } };
const cizi = v => !!v?.kdo && v.kdo !== ucet();
function texty() {
  const out = new Map();
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(EDIT) && !key.startsWith(NOVA)) continue;
      const v = cti(localStorage.getItem(key)), k = key.split('@')[0];
      if (!v || Date.now() - (v.at || 0) >= MESIC) localStorage.removeItem(key); // poškozený zápis nebo starý text
      else if (!cizi(v) && !(out.get(k)?.at > v.at)) out.set(k, v);
    }
  } catch { /* soukromý režim */ }
  for (const [k, v] of nevesloSe) if (!cizi(v)) out.set(k, v);
  return out;
}
function uloz(key, v) {
  const kdo = ucet(); if (kdo) v.kdo = kdo;
  try {
    const raw = localStorage.getItem(key), byl = cti(raw); if (cizi(byl)) localStorage.setItem(key + '@' + byl.kdo, raw);
    localStorage.setItem(key, JSON.stringify(v)); nevesloSe.delete(key);
  } catch { nevesloSe.set(key, v); /* plno nebo soukromý režim, text zůstává aspoň v okně */ }
  return v.at;
}
function smaz(key) { nevesloSe.delete(key); try { if (!cizi(cti(localStorage.getItem(key)))) localStorage.removeItem(key); localStorage.removeItem(key + '@' + ucet()); } catch { /* nic */ } }
// `at` v rozepsaném textu = kdy se naposled uložil; podle něj se pozná, že ho mezitím přepsalo jiné okno.
export const kept = id => texty().get(EDIT + id) || null;
export const keep = (id, e, msg) => { e.at = uloz(EDIT + id, { subject: e.subject, body: e.body, files: (e.files || []).map(({ path, filename, mime }) => ({ path, filename, mime })), msg: msg || kept(id)?.msg || e.msg || null, nejiste: e.nejiste?.koncept ? e.nejiste : null, at: Date.now() }); };
export const unkeep = id => smaz(EDIT + id);
export const keptNew = id => texty().get(NOVA + id) || null;
export const keepNew = (id, f) => { if (f.body.trim()) f.at = uloz(NOVA + id, { subject: f.subject, body: f.body, nejiste: f.nejiste || null, msg: id, at: Date.now() }); else { f.at = Date.now(); smaz(NOVA + id); } };
export const unkeepNew = id => smaz(NOVA + id);
// Stejný text bez ohledu na mezery; texty, které z konverzace už odešly nebo odcházejí, se nesmějí nabídnout podruhé.
export const stejny = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();
export const odeslane = ids => ids.flatMap(i => peek('message:' + i)?.koncepty || []).filter(k => ['approved', 'sending', 'sent'].includes(k.stav));
// Text, který člověk v téhle konverzaci napsal, ale na obrazovce už není: mezitím přišla nová zpráva, Tužka napsala jiný koncept nebo odpověděl kolega.
export function zbytek(ids, krome = []) {
  const pryc = odeslane(ids);
  return [...texty()].filter(([key, v]) => ids.includes(v.msg) && v.body?.trim() && !krome.includes(key.slice(key.indexOf(':') + 1)) && !pryc.some(k => stejny(k.text, v.body))).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.at - a.at)[0] || null;
}
export const zahodZbytek = key => smaz(key);
export const textKlic = key => texty().get(key) || null;

// ---------- odeslání ----------
const SIT = /failed to fetch|networkerror|load failed|^timeout$|aborted/i;
export const vypadek = err => ['UNSURE', 'OFFLINE', 'TIMEOUT', 'SERVER_DOWN'].includes(err?.code) || SIT.test(String(err?.message || ''));
export const hlaska = (err, jinak) => (SIT.test(String(err?.message || '')) ? 'Spojení vypadlo. Zkontrolujte internet a zkuste to znovu.' : err?.message || jinak);
export const vcas = (p, ms = 50000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
// Po chybě při odesílání se jen přečte, co se opravdu stalo: ztracená odpověď serveru nesmí vést k druhému mailu.
// true = mail je na cestě, false = neodešel, null = nejde zjistit.
export async function odeslo(msg, koncept) {
  try { const k = (await vcas(data.message(msg), 15000)).koncepty?.[0]; return !!k && k.id === koncept && ['approved', 'sending', 'sent'].includes(k.stav); } catch { return null; }
}

// Vyřízené právě teď tady: do nejbližšího načtení seznamu se počítají jako hotové, ať se nenabídnou podruhé.
const vyrizeno = new Map(), koncepty = new Set();
const podpis = m => m.stav + '|' + (m.koncept?.stav || '');
export function oznacVyrizene(ids, koncept) { for (const m of peek('inbox') || []) if (ids.includes(m.id)) vyrizeno.set(m.id, { at: Date.now(), p: podpis(m) }); if (koncept) koncepty.add(koncept); }
export const jeVyrizene = m => { const v = vyrizeno.get(m.id); return !!v && v.p === podpis(m) && Date.now() - v.at < 18e4; };
export const konceptOdeslan = id => koncepty.has(id);
