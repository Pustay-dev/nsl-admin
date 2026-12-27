// Várka: dnešní balíček (Jakub 8. 12. 2026: „hravě, zaobleně, žádný zbytečný text, nahoru do Várky“).
// Hero s kroužkem a jedním tlačítkem, kartičky „Tužka navrhuje“ pro výjimky, mřížka čistých objednávek.
// Data: RPC admin_batch_today (nad private.batch_order_clean). Odeslání: admin_batch_send(orders, force)
// = stejné schválení jako ruční kontrola, ZIP jednou na objednávku, odchody po 3 min (limit Seznamu,
// po chybě 450 se n8n samo vrátí za 15 min).
// Rozhodování (27. 12.): vedle velkého obrazu jsou dvě tlačítka (A = pustit do tisku, R = vrátit k úpravě) a po rozhodnutí se ukáže
// další objednávka. Pustit jde jen to, co je právě vidět a načtené; těsně před zápisem se porovná s čerstvým stavem ze serveru.
import { ui, set, toast, confirm } from './ui.js';
import { esc, count, NB, pcode } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { WRITES } from './config.js';
import { KROK, rich } from './screens/tuzka.js';
import { DUVOD, tShort } from './live.js';
import { reload, use } from './remote.js';
import { lightbox } from './screens/objednavky.js';

const SOFT = r => r === 'zákazník psal mail' || r === 'úprava od zákazníka' || r.startsWith('tiskový soubor byl měněn');
const D = (ui.f.vd ||= { st: 'idle', d: null, err: '', off: {}, force: {}, open: null, th: {}, paths: null, tz: {}, busy: false, at: 0 });
D.ov ||= {}; D.fail ||= {}; D.seen ||= new Set(); D.info ||= {}; D.tap ||= {};

// Už odeslané kusy (u tiskárny nebo dopravce) se jen ukážou, řeší se ty zbylé.
const isSent = i => (i.reasons || []).includes('už předáno tiskárně');
const split = o => (o.items || []).some(isSent) && waiting(o).length > 0; // část odešla, zbytek patří do nové objednávky
const waiting = o => (o.items || []).filter(i => !isSent(i));
const shown = o => [...waiting(o), ...(o.items || []).filter(isSent)]; // pořadí na obrazovce: čekající, pak odeslané
// Důvody lidsky. Co už říká štítek nebo zpráva zákazníka, se neopakuje.
const WHY = [[/^podržená/, ''], [/^už předáno/, ''], [/^zákazník psal/, 'Zákazník po objednání psal'], [/^mail tiskárně/, 'Zadání tiskárně už jednou odešlo'], [/^stav (submitted|fulfilled)/, ''],
  [/^stav blocked/, 'Portrét je vrácený a čeká na opravu'], [/^stav queued|^stav preparing/, 'Tiskový soubor se ještě připravuje'], [/^běží AI oprava/, 'Portrét se právě opravuje'],
  [/^automat ručně/, 'Někdo ji zastavil, aby neodešla sama'], [/^tiskový soubor byl měněn/, 'Portrét se po objednání změnil'], [/^úprava od/, 'Zákazník chtěl úpravu'],
  [/^chybí tiskový/, 'Chybí tiskový soubor'], [/^neúplná/, 'Adresa není úplná'], [/^adresa k ověření/, 'Adresu je potřeba ověřit'], [/^žádný kus/, 'Není v ní žádný portrét, který by šel vytisknout'],
  [/^rozměr (\S+) mimo ZIP/, m => `Rozměr nebo materiál (${m[1].replace('x', ' × ')}) do várky ručně přidat nejde`]];
const lidsky = x => { for (const [re, w] of WHY) { const m = x.match(re); if (m) return typeof w === 'function' ? w(m) : w; } return x[0].toUpperCase() + x.slice(1); };
const why = o => [...new Set([...(o.hold ? ['Je podržená: ' + holdTxt(o.hold)] : (o.reasons || []).some(x => /^podržená/.test(x)) ? ['Je podržená (storno nebo vrácení peněz)'] : []),
  ...(tooBig(o) ? ['Tiskárna rozměr 90 × 135 cm nemá, automat ji nepošle'] : []),
  ...(waiting(o).flatMap(i => i.reasons || []).concat(waiting(o).length ? [] : o.reasons || [])).filter(x => !/^úprava od/.test(x)).map(lidsky)].filter(Boolean))];
const HOLD = { ...DUVOD, CUSTOMER_CANCEL_REQUEST: 'zákazník chce zrušit', CUSTOMER_CHANGE_REQUEST: 'zákazník chce změnu', CUSTOMER_SIZE_CHANGE: 'zákazník chce jiný rozměr' };
const holdTxt = h => String(h).split(', ').map(x => HOLD[x] || (/^[A-Z0-9_]+$/.test(x) ? (/CANCEL/.test(x) ? 'zákazník chce zrušit' : /SIZE/.test(x) ? 'zákazník chce jiný rozměr' : /REFUND/.test(x) ? 'řeší se vrácení peněz' : /ADDRESS/.test(x) ? 'řeší se adresa' : 'čeká na rozhodnutí') : x)).join(', ');
// Tisk běží přes MGE (automat bez pevných časů) a MGE nemá 90 × 135: taková objednávka by jinak tvrdila „samo hned“ a nikdy neodešla.
const mge = () => !!D.d?.auto?.enabled && !(D.d.auto.slots || []).length;
const tooBig = o => mge() && waiting(o).some(i => /^(90x135|135x90)$/.test(i.size || ''));
const isClean = o => o.clean && !tooBig(o);
// Celá zpráva zákazníka (seznam várky posílá jen začátek). Starší citovaná pošta pod ní se vynechá, celá je ve Zprávách.
const unquote = x => { const t = String(x || '').trim(), i = t.search(/(^|\n)\s*(>|-{2,}\s*(Původní|Original|Pôvodná)|(Dne|Dňa|On|Od:)\s[^\n]{0,160}(napsal|napísal|wrote|uživatel|používateľ|:\s*$|@))/im); return (i > 0 ? t.slice(0, i) : t).trim() || t; };
// Začátek dopisu se nikdy netváří jako celý: v tom zbytku může být „netiskněte to“.
function mail(m) {
  const c = (D.mail ||= {}), kus = m.snippet || m.subject || '';
  if (!data.message) return { st: 'ok', text: kus };
  if (!c[m.id]) { const v = c[m.id] = { st: 'load', text: kus };
    data.message(m.id).then(r => { const cely = unquote(r?.text_zakaznika); if (!r || (!cely && m.snippet)) throw new Error('bez dopisu'); v.text = cely || kus; v.st = 'ok'; }).catch(() => { v.st = 'err'; }).finally(soon); }
  return c[m.id];
}
const dopisy = o => (o.mails || []).every(m => mail(m).st === 'ok');
const txt = t => esc(t).replace(/\n/g, '<br>'); // text od zákazníka: žádné formátování, odkaz schovaný pod slovem by vedl na cizí web

// Schválená objednávka, ze které se vrátí jeden portrét, by odešla bez něj a server by ho zrušil: nejdřív vzít zpět schválení.
export const marked = k => available() && !!D.force[String(k)];
export const available = () => WRITES && !!data.batchToday;

// Výběr (Přidat do várky / vyřadit čistou) se ukládá do admin_user_prefs, ať přežije refresh i odchod ze stránky (Jakub 10. 12.).
const SEL_KEY = 'atelier.varka.vyber';
const pick = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v === true));
function saveSel() {
  if (!data.prefSet || !WRITES) return;
  clearTimeout(D.selT);
  D.selT = setTimeout(() => data.prefSet(SEL_KEY, { force: pick(D.force), off: pick(D.off) }).catch(() => toast('Výběr várky se neuložil.', { tone: 'warn', ico: 'alert' })), 300);
}

// Vlastní rozhodnutí drží, dokud je server nepotvrdí: obnova spuštěná před zápisem by ho na chvíli vrátila zpátky.
function apply() {
  if (!D.marks) return;
  const mk = o => (D.ov[o.order] ? D.ov[o.order].mark : o.mark), os = D.d?.orders || [];
  D.force = Object.fromEntries(os.filter(o => mk(o) === 'in').map(o => [o.order, true]));
  D.off = Object.fromEntries(os.filter(o => mk(o) === 'out').map(o => [o.order, true]));
}
const soon = () => { clearTimeout(D.soonT); D.soonT = setTimeout(() => set({}), 40); };
function take(d) { // nový stav várky; otevřená objednávka zůstane otevřená, i když se seznam změní
  D.marks = !!(d?.auto && data.batchMark);
  const old = D.d?.orders || [], i = old.findIndex(o => o.order === D.open), had = D.open && old[i];
  D.d = d; if (D.marks) { apply(); D.selLoaded = true; }
  if (!had || find(D.open)) return;
  const n = [...old.slice(i + 1), ...old.slice(0, i)].map(o => find(o.order)).find(o => o && !isClean(o) && decidable(o));
  D.gone = D.ov[D.open] || D.old ? null : { name: had.name, at: Date.now() }; D.open = n?.order || null; D.pick = null; D.ret = null;
}
const infoOf = all => { D.paths = Object.fromEntries(all.map(i => [i.id, i.thumb])); D.codes = Object.fromEntries(all.map(i => [i.id, i.code])); D.info = Object.fromEntries(all.map(i => [i.id, { rev: i.revision, note: i.edit_note || '', style: i.style || '' }])); };
async function items(force) {
  const all = await data.items(force).catch(() => null); if (!all) return D.paths ? null : [];
  const old = D.paths || {}; for (const i of all) if (i.id in old && old[i.id] !== i.thumb) { delete D.th[i.id]; if (D.thFail) delete D.thFail[i.id]; } // path changed: show the new picture
  infoOf(all); return all;
}
const load = () => (D.loading = nacti());
async function nacti() {
  const seq = D.seq = (D.seq || 0) + 1, start = Date.now();
  D.st = D.d ? 'refresh' : 'loading';
  if (Date.now() - (D.thAt || 0) > 50 * 60e3) { // signed thumbnails live 1 h: drop the signer's cache too, so the next sign is really new
    if (data.forget) Object.keys(D.th).forEach(id => { const p = D.paths?.[id]; if (p) data.forget(p); });
    D.th = {}; D.thFail = {}; D.thAt = Date.now(); }
  // Seznam portrétů (náhledy, kódy) je velký a pomalejší: várka se ukáže hned, jak přijde, náhledy doskočí.
  const list = items(false).then(all => { if (all) soon(); });
  // Minule uložený stav: stránka se ukáže hned a obnoví se na pozadí. Stejné volání slouží i pro tohle první načtení.
  let first = null;
  if (!D.d) { const r = use('varka-dnes', () => (first = data.batchToday())); r.loader = null; if (r.data) { D.old = true; take(r.data); D.okAt = r.okAt || r.at || start; set({}); } }
  try {
    const [d, sel] = await Promise.all([first || data.batchToday(), !D.selLoaded && data.prefGet ? data.prefGet(SEL_KEY).catch(() => null) : null]);
    if (seq !== D.seq) return D.loading; // mezitím běží novější obnova: počkat na ni, volající chce čerstvý stav
    for (const [k, v] of Object.entries(D.ov)) if (!v.pending && v.done <= start) delete D.ov[k];
    take(d); D.old = false;
    if (!D.selLoaded) { D.selLoaded = true; if (sel && typeof sel === 'object') { D.force = { ...pick(sel.force), ...pick(D.force) }; D.off = { ...pick(sel.off), ...pick(D.off) }; } }
    const ids = new Set((d?.orders || []).map(o => o.order)), before = JSON.stringify([pick(D.force), pick(D.off)]);
    D.force = Object.fromEntries(Object.entries(pick(D.force)).filter(([k]) => ids.has(k)));
    D.off = Object.fromEntries(Object.entries(pick(D.off)).filter(([k]) => ids.has(k)));
    D.fail = Object.fromEntries(Object.entries(D.fail).filter(([k]) => ids.has(k) && !D.force[k]));
    if (!D.marks && JSON.stringify([D.force, D.off]) !== before) saveSel();
    D.st = 'ok'; D.err = ''; D.at = D.okAt = Date.now();
    if (D.note?.k && D.force[D.note.k]) D.note = null;
    for (const k of Object.keys(otisky())) if (!D.force[k] && !D.ov[k]?.pending) otisk(k, null); // už není schválená, otisk by mátl u dalšího schválení
    list.then(() => doplnit(d)).catch(() => {});
  } catch (e) { if (seq !== D.seq) return D.loading; D.st = 'error'; D.err = chyba(e); D.at = Date.now(); } // keeps cached data; stale() retries in 30 s
  set({});
}
// Nový nebo mezitím změněný portrét: seznam portrétů je starší než várka, načíst ho čerstvý.
async function doplnit(d, pokus = 0) {
  const vse = (d?.orders || []).flatMap(o => o.items || []).filter(i => !(i.id in (D.paths || {})) || (i.revision != null && D.info[i.id] && D.info[i.id].rev !== i.revision)), miss = vse.map(i => i.id), co = vse.map(keyOf).join(), nove = co !== D.missCo;
  if (!miss.length || (!pokus && !nove && Date.now() - (D.missAt || 0) < 60e3)) return; // totéž nejvýš jednou za minutu, nová revize hned
  D.missCo = co; D.missAt = Date.now(); if (await items(true)) { miss.forEach(id => { if (D.th[id] === null) delete D.th[id]; }); soon(); }
  if ((nove || pokus) && pokus < 3) setTimeout(() => doplnit(D.d, pokus + 1), 4000 * (pokus + 1)); // čerstvý seznam mohl být pár vteřin starý a novou revizi ještě neznat
}
// Hláška z prohlížeče při výpadku sítě je anglicky a nic neříká.
const kdy = t => { const d = new Date(t); return d.toLocaleString('cs-CZ', { ...(d.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'numeric' }), hour: '2-digit', minute: '2-digit' }); };
const chyba = e => (/fetch|network|load failed|timeout|abort/i.test(e?.message || '') ? 'Vypadlo spojení.' : e?.message || 'Nepodařilo se načíst.');
function thumb(id) {
  if (id in D.th) return D.th[id];
  const p = D.paths?.[id]; if (!p) return null; // seznam portrétů ještě nedorazil: nic si nepamatovat, jinak by náhled zůstal prázdný
  D.th[id] = null;
  data.signed(p).then(u => u, () => null).then(u => {
    if (D.paths?.[id] !== p || D.th[id] !== null) return; // superseded: the path changed (or the cache was reset) meanwhile
    if (u) { D.th[id] = u; soon(); return; }
    // Signing failed (null or error): retry after 30 s, at most 3 times; meanwhile D.th[id] stays null (= placeholder, no duplicate request).
    const f = (D.thFail ||= {}); f[id] = (f[id] || 0) + 1;
    if (f[id] <= 3) setTimeout(() => { if (D.th[id] === null) { delete D.th[id]; set({}); } }, 30e3);
  });
  return null;
}
// Ring without inline styles (CSP style-src 'self'): SVG attributes only.
const ring = (pct, n) => { const c = 2 * Math.PI * 36, on = Math.max(0, Math.min(100, pct)) / 100 * c;
  return `<span class="vd-ring"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="36" class="vd-ring-bg"/><circle cx="42" cy="42" r="36" class="vd-ring-on" stroke-dasharray="${on.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/></svg><span>${n}</span></span>`; };
const img = (id, cls) => { const u = thumb(id); return u ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy" draggable="false">` : `<span class="${cls} vd-ph"></span>`; };

// ---------- velký obraz ----------
// Ukazuje se to, co půjde do tisku (tiskový soubor), ne náhled. Obrázek se drží v paměti jako prvek, takže překreslení stránky nebliká
// a další portrét je stažený předem. Klíč je položka A revize: vyměněný soubor nikdy neukáže starý obraz.
const PIC = new Map(), TH = new Set();
export const keyOf = i => i.id + ':' + (i.revision ?? 0);
export function pic(it, retry = false) {
  const k = keyOf(it), was = PIC.get(k);
  if (was && !retry && !(was.st !== 'load' && Date.now() - was.at > (was.st === 'err' ? 30e3 : 50 * 60e3))) return was;
  const p = { st: 'load', at: Date.now(), url: null, im: null }; PIC.delete(k); PIC.set(k, p);
  for (const old of PIC.keys()) { if (PIC.size <= 6) break; if (old !== k && old !== D.vis) PIC.delete(old); }
  p.done = data.printUrl(it.id, retry || !!was).then(u => new Promise((res, rej) => {
    if (!u) return rej(new Error('bez souboru'));
    const im = new Image(); im.draggable = false; im.decoding = 'async'; im.onload = () => { p.st = 'ok'; p.im = im; p.url = u; res(u); soon(); }; im.onerror = rej; im.src = u;
  }));
  // Soubor, který se zasekne, po 25 s nabídne „Zkusit znovu“. Když přesto dorazí, ukáže se.
  p.done = Promise.race([p.done, new Promise((_, rej) => setTimeout(rej, 25e3))]).catch(() => { if (p.st !== 'ok') { p.st = 'err'; p.at = Date.now(); } return p.url; }).finally(soon);
  return p;
}
document.addEventListener('load', e => { const k = e.target?.dataset?.vdTh; if (k && !TH.has(k)) { TH.add(k); soon(); } }, true);
const noteOf = it => (D.info[it?.id]?.note || '').trim();
const has = (it, re) => (it.reasons || []).some(r => re.test(r));
const noFile = it => has(it, /^chybí tiskový|^stav queued|^stav preparing/);
// U upraveného portrétu je náhled zákazníka PŘED úpravou, proto musí být vidět samotný tiskový soubor. Jinde stačí i náhled.
const must = it => it.revision > 1 || !!noteOf(it) || has(it, /^úprava od|^tiskový soubor byl měněn/);
const chce = it => has(it, /^úprava od/) && (!D.info[it.id] || (it.revision != null && D.info[it.id].rev !== it.revision)); // zákazník něco chtěl, ale text přání k téhle revizi ještě nedorazil
export const seenOk = it => !chce(it) && (PIC.get(keyOf(it))?.st === 'ok' || (!must(it) && TH.has(keyOf(it))));
// Druhý klik dvojkliku, držená klávesa nebo výměna obrazu pod prstem nesmí rozhodnout o něčem, co člověk ještě neviděl.
export const armed = k => D.vis === k && Date.now() - D.visAt > 600;
export function shown_(k) { if (D.vis !== k) { D.vis = k; D.visAt = Date.now(); } }
export function after() {
  for (const slot of document.querySelectorAll('[data-vd-slot]')) { const p = PIC.get(slot.dataset.vdSlot); if (p?.im && !slot.firstChild) { p.im.alt = slot.dataset.alt || ''; slot.append(p.im); } }
  const big = document.querySelector('[data-vd-big]'); if (!big) { D.vis = null; return; }
  shown_(big.dataset.vdBig); if (D.hint && D.hint !== D.vis) D.hint = null; vyska(); sleduj(divam);
  if (!D.vstup) { D.vstup = true; const c = D.cur && find(D.cur.order); if (narrow() && scrollY < 20 && c && decidable(c)) document.querySelector('#vd-focus')?.scrollIntoView({ block: 'start' }); } // telefon: hned po otevření celý portrét, ne jeho půlka
  // Předem: další portréty téže objednávky a první portrét další objednávky, až když je hotový ten na obrazovce.
  if (PIC.get(D.vis)?.st === 'load' || !D.cur || navigator.connection?.saveData) return;
  const o = find(D.cur.order); if (!o) return;
  [...need(o).filter(i => keyOf(i) !== D.vis && !D.seen.has(keyOf(i))).slice(0, 1), ...[nextTodo(o.order)].filter(Boolean).flatMap(n => need(n).slice(0, 1)), ...(isClean(o) ? wishes().filter(n => n.order !== o.order).slice(0, 1).flatMap(n => waiting(n).filter(wish).slice(0, 1)) : [])].filter(i => !noFile(i)).forEach(i => pic(i));
}
const stage = (it, alt, empty) => { const p = noFile(it) ? { st: 'none' } : pic(it), t = thumb(it.id), k = keyOf(it);
  return { p, html: p.st === 'ok' ? `<span class="vd-f-slot" data-vd-slot="${esc(k)}" data-alt="${esc(alt)}"></span>` : t ? `<img src="${esc(t)}" alt="${esc(alt)}" data-vd-th="${esc(k)}" draggable="false">` : `<span class="vd-ph">${empty || ''}</span>` }; };

// Two words + a pill for each exception.
function label(o) {
  const r = o.reasons || [], h = o.hold || '', answered = (o.mails || []).length && o.mails.every(m => m.status === 'answered');
  if (D.fail[o.order]) return ['Neuloženo', 'bad', 'Rozhodnout znovu'];
  if (tooBig(o)) return ['Velký formát', 'bad', 'Sama neodejde'];
  if (/CANCEL/.test(h)) return ['Chce zrušit', 'bad', 'Podrženo'];
  if (/SIZE/.test(h)) return ['Jiný rozměr', 'warn', 'Čeká na doplatek'];
  const street = r.find(x => x.startsWith('chybí ulice'));
  if (street) return ['Chybí ulice', 'warn', 'Ověřit ' + street.slice(12).replace(/^\(|\)$/g, '')];
  const addr = r.find(x => x.startsWith('adresa k ověření'));
  if (addr) return ['Ověřit adresu', 'warn', addr.slice(16).replace(/^\s*\(|\)$/g, '')];
  if (h) return ['Podrženo', 'warn', holdTxt(h)];
  if (o.plan?.forceable && o.plan.drop?.length) return ['Vrácený portrét', 'warn', 'Čeká na opravu ' + dropTxt(o)];
  if (r.some(x => x.startsWith('stav blocked') || x.startsWith('stav queued') || x.includes('AI oprava'))) return ['Portrét v úpravě', 'lilac', 'Čeká na nový soubor'];
  if (r.includes('neúplná adresa')) return ['Chybí adresa', 'warn', 'Doplnit'];
  if (r.includes('chybí telefon')) return ['Chybí telefon', 'warn', 'Doplnit'];
  if (r.includes('chybí tiskový soubor')) return ['Bez souboru', 'bad', 'Nejde tisknout'];
  if (r.some(x => x.startsWith('rozměr'))) return ['Jiný materiál', 'warn', 'Mimo várku'];
  if (r.includes('úprava od zákazníka') || r.some(x => x.startsWith('tiskový soubor byl měněn'))) return ['Upravený portrét', 'lilac', 'Zkontrolovat'];
  if (r.includes('zákazník psal mail')) return answered ? ['Zákazník psal', 'ok', 'Odpovězeno'] : ['Zákazník psal', 'warn', 'Bez odpovědi'];
  return ['Výjimka', 'warn', r[0] ? lidsky(r[0]) : ''];
}
// Ruční přidání (Jakub 10. 12.): server vrací plan {forceable, blockers, drop}; drop = kusy, které se vynechají.
const canAdd = o => !o.clean && !tooBig(o) && (o.plan ? o.plan.forceable : (o.reasons || []).every(SOFT));
const dropIds = o => new Set((o.plan?.drop || []).map(d => d.id));
const dropTxt = o => (o.plan?.drop || []).map(d => String(d.size || '').replace('x', '×')).join(', ');

// Kdy objednávka odejde sama (server auto_at = kdy je na řadě; 19–7 h Praha → 7:00, expres hned).
function autoTxt(o) {
  if (!o.auto_at || !inBatch(o) || tooBig(o)) return '';
  const t = new Date(Math.max(Date.parse(o.auto_at), Date.now()));
  const h = Number(new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Prague' }).format(t));
  if (!o.express && (h >= 19 || h < 7)) return 'samo v 7:00';
  if (t.getTime() - Date.now() < 6e4) return o.express ? 'expres, hned' : 'samo hned';
  return 'samo v ' + new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' }).format(t);
}
const sama = o => autoTxt(o).replace(/^samo/, 'sama');
const inTxt = o => { if (o.error) return 'Neodešla, zkusí se znovu'; const a = autoTxt(o); return (dropTxt(o) && !o.clean ? 'Do tisku bez ' + dropTxt(o) : 'Do tisku') + (a ? ' · ' + a : ''); };

// ---------- rozhodnutí ----------
const find = k => (D.d?.orders || []).find(o => o.order === k);
const need = o => { const dr = o.clean ? new Set() : dropIds(o); return waiting(o).filter(i => !dr.has(i.id)); }; // portréty, které by po schválení šly do tisku
const decidable = o => canAdd(o) && !dropTxt(o) && !inBatch(o);
// Další na rozhodnutí: po směru seznamu, na konci zase od začátku.
function nextTodo(k) { const ex = (D.d?.orders || []).filter(o => !isClean(o)), i = ex.findIndex(o => o.order === k); return [...ex.slice(i + 1), ...ex.slice(0, Math.max(i, 0))].find(decidable) || null; }
// Otisk toho, na co se člověk díval. Liší-li se od čerstvého stavu ze serveru, rozhodnutí se neuloží.
const sig = o => JSON.stringify([waiting(o).map(i => [i.id, i.revision, noFile(i)]), [...dropIds(o)], o.hold || '', (o.mails || []).map(m => m.id), canAdd(o)]);
// Značka schválení na serveru nenese revizi. Otisk schválených portrétů drží tenhle prohlížeč, přežije i obnovení stránky.
const OT = 'atelier.varka.otisk';
const otisky = () => { try { return D.ot ||= JSON.parse(localStorage.getItem(OT)) || {}; } catch { return D.ot = {}; } };
function otisk(k, v) { const o = otisky(); if (v) o[k] = v; else delete o[k]; const ids = new Set((D.d?.orders || []).map(x => x.order)); D.ot = Object.fromEntries(Object.entries(o).filter(([x]) => x === String(k) || ids.has(x))); try { localStorage.setItem(OT, JSON.stringify(D.ot)); } catch { /* plné úložiště: platí jen do obnovení stránky */ } }
const sedi = o => { const s = !isClean(o) && otisky()[o.order]; return !s || waiting(o).every(i => s.includes(keyOf(i))); };
const CH = {}; // zápisy jedné objednávky jdou po sobě, nikdy se nepředběhnou
export const pending = () => Object.values(D.ov).some(v => v.pending);
addEventListener('beforeunload', e => { if (pending()) e.preventDefault(); });
async function write(k, name, m, check) {
  delete D.fail[k]; if (D.note?.k === k) D.note = null; const v = D.ov[k] = { mark: m, pending: true }; apply(); set({});
  const run = async () => { if (check) await check(); await data.batchMark(k, m); };
  const p = CH[k] = (CH[k] || Promise.resolve()).catch(() => {}).then(run);
  let err = null; try { await p; } catch (e) { err = e; } finally { if (CH[k] === p) delete CH[k]; }
  if (D.ov[k] !== v) return !err; // mezitím padlo novější rozhodnutí
  v.pending = false; v.done = Date.now(); if (err) { delete D.ov[k]; apply(); } // výpadek: platí poslední známý stav ze serveru, ne naše přání
  await load();
  const o = find(k), jiste = D.st === 'ok';
  if (err && !(jiste && o && (o.mark || null) === m)) { // odpověď se mohla ztratit, i když se zápis povedl: rozhoduje čerstvý stav
    const t = err.vlastni ? err.message : jiste ? `${chyba(err)} Rozhodnutí se neuložilo.` : `${chyba(err)} Nevíme, jestli se rozhodnutí uložilo. Až se stránka obnoví, zkontrolujte ji.`;
    if (o) D.fail[k] = t; if (D.last?.order === k) D.last = null; warn(name, t, o ? k : null); return false;
  }
  return true;
}
// Varování patří do panelu, ne do oznámení dole: to na telefonu překrývalo tlačítka a schválení „nereagovalo“. Zůstane, dokud ho člověk nezavře.
function warn(name, text, k = null) { D.note = { name, text, k }; set({}); }
const stop = t => Object.assign(new Error(t), { vlastni: true });
function release(o, s) {
  const k = o.order, n = nextTodo(k); otisk(k, waiting(o).map(keyOf)); D.said = null; D.last = { order: k, name: o.name, prev: o.mark || null, at: Date.now() }; D.gone = null; D.ret = null;
  D.open = n?.order || null; D.pick = null; D.done = !n;
  setTimeout(() => { if (narrow() || (n && !inView())) reveal(true); }, 60); // na telefonu vždy: nahoře je „Vzít zpět“
  if (!D.marks) { D.force[k] = true; saveSel(); set({}); return; }
  write(k, o.name, 'in', async () => { // zápis nenese číslo revize, proto se těsně před ním porovná, že je na serveru pořád to, co bylo vidět
    const x = ((await data.batchToday())?.orders || []).find(y => y.order === k);
    if (!x) throw stop('Mezitím odešla nebo ji vyřídil někdo jiný. Nic se neuložilo.');
    if (sig(x) !== s) throw stop('Mezitím se změnila, podívejte se na ni znovu. Nic se neuložilo.');
  });
}
async function undo(k) {
  const o = find(k), l = D.last?.order === k ? D.last : null, name = o?.name || l?.name; if (!name || Date.now() - (D.tap['u' + k] || 0) < 800) return; D.tap['u' + k] = Date.now();
  D.last = null; D.said = null; D.done = false; D.open = k; D.pick = null; need(o || {}).forEach(i => D.seen.delete(keyOf(i)));
  if (!D.marks) { delete D.force[k]; saveSel(); set({}); return; }
  if (!(await write(k, name, l ? l.prev : null))) return;
  if (find(k)) { otisk(k, null); D.said = { name, text: 'schválení vzato zpět.', at: Date.now(), ico: 'undo' }; set({}); return; }
  warn(name, 'Už mezitím odešla do tisku, vrátit ji odtud nejde. Zrušení řešte hned na stránce Tisk.');
}
function chosen() {
  const os = (D.d?.orders || []).filter(o => (isClean(o) && !D.off[o.order]) || (D.force[o.order] && canAdd(o)));
  return { os, n: os.length, items: os.reduce((a, o) => { const dr = o.clean ? new Set() : dropIds(o); return a + (o.items || []).filter(i => !dr.has(i.id)).length; }, 0) };
}

const autoOn = () => !!D.d?.auto?.enabled;
function hero() {
  const s = D.d.sending || {}, left = (s.queued || 0) + (s.leased || 0), c = chosen();
  if (left) {
    const pct = D.sent0 ? Math.max(4, Math.round(100 * (1 - left / D.sent0))) : 50;
    return `<section class="vd-hero is-going" data-el="varka-odchazi">${ring(pct, left)}
      <div class="grow"><div class="vd-big">Várka odchází</div><div class="muted">${count(left, 'portrét zbývá', 'portréty zbývají', 'portrétů zbývá')} · po${NB}3${NB}min</div></div>
      <span class="vd-dot" aria-hidden="true"></span></section>`;
  }
  return `<section class="vd-hero" data-el="varka-dnes">${ring(c.n ? 100 : 0, c.n)}
    <div class="grow"><div class="vd-big">${c.n ? (autoOn() ? 'Odejde do tisku' : 'Dnešní várka je připravená') : 'Nic k odeslání'}</div>
      <div class="muted">${c.n ? `${count(c.n, 'objednávka', 'objednávky', 'objednávek')} · ${count(c.items, 'portrét', 'portréty', 'portrétů')}${autoOn() ? ' · odejdou i samy, tlačítko je pošle hned' : ''}` : 'Všechno čisté už odešlo.'}</div></div>
    ${c.n ? `<button type="button" class="vd-send" data-act="vd-send" ${D.busy ? 'disabled aria-busy="true"' : ''}>${icon('send', 20)}${D.busy ? 'Odesílám…' : autoOn() ? 'Odeslat hned' : 'Odeslat várku'}</button>` : ''}</section>`;
}

// Rozložení (Jakub 11. 12.): vlevo co čeká na rozhodnutí, vpravo velký náhled právě řešeného portrétu s Tužkou,
// pod tím galerie čistých objednávek: klik do objednávky ji zařadí/vyřadí celou, klik na portrét ho otevře vpravo.
const inBatch = o => (isClean(o) ? !D.off[o.order] : !!D.force[o.order] && canAdd(o));
const lock = o => (D.ov[o.order]?.pending ? 'disabled aria-busy="true"' : '');
const code = it => D.codes?.[it?.id] || '';
const size = it => (it?.size ? String(it.size).replace('x', NB + '×' + NB) + NB + 'cm' : '');

function row(o, cur) {
  const [t, tone, pill] = label(o), on = inBatch(o), first = waiting(o)[0] || (o.items || [])[0], its = (o.items || []).length, me = cur?.order === o.order;
  return `<li class="vd-row ${me ? 'is-open' : ''} ${on ? 'is-in' : ''}"><button type="button" class="vd-row-main" data-act="vd-open" data-arg="${esc(o.order)}" data-k="vd-row-${esc(o.order)}" ${me ? 'aria-current="true"' : ''}>${first ? img(first.id, 'vd-th') : '<span class="vd-th vd-ph"></span>'}
    <span class="grow"><b>${esc(o.name)}</b><span class="muted tiny">${esc(t)}${its > 1 ? ' · ' + its + NB + 'ks' : ''}</span>
    <span class="vd-pill ${on ? (o.error || !sedi(o) ? 'bad' : 'ok') : tone}">${esc(on ? (sedi(o) ? inTxt(o) : 'Změnila se po schválení') : pill)}</span></span></button></li>`;
}
function list(ex, cur) {
  const todo = ex.filter(decidable), inn = ex.filter(inBatch), rest = ex.filter(o => !decidable(o) && !inBatch(o));
  const sec = (t, os) => (os.length ? `<p class="vd-sec">${t} · ${os.length}</p><ul class="vd-rows">${os.map(o => row(o, cur)).join('')}</ul>` : '');
  if (!ex.length) return `<div class="vd-list" data-el="ke-schvaleni"><p class="vd-sec">Ke schválení</p><p class="vd-empty muted small">${icon('check', 16)} Nic nečeká, všechno je čisté.</p></div>`;
  return `<div class="vd-list" data-el="ke-schvaleni">${sec('Ke schválení', todo)}${sec('Ještě nejde pustit', rest)}${sec('Schválené', inn)}</div>`;
}

const REASONS = ['Obličej neodpovídá fotce', 'Chyba v rukou, očích nebo prstech', 'Neodpovídá zvolenému stylu', 'Nízká kvalita pro tisk', 'Nesplňuje přání zákazníka'];
const canReturn = (o, it) => !!it && !!data.qcDecide && !isSent(it) && !noFile(it) && !has(it, /^stav |^běží AI/) && !(D.force[o.order] && !isClean(o));
function returnForm(o, it) {
  const r = D.ret;
  return `<form class="rv-return vd-ret" data-submit="vd-ret-ok" data-el="duvod-vraceni"><p class="label" id="vd-ret-t">Proč portrét${code(it) ? ' ' + code(it) : ''} vracíte?</p>
    <div class="chips" role="radiogroup" aria-labelledby="vd-ret-t">${REASONS.map((x, k) => `<button type="button" class="chip" role="radio" aria-checked="${r.reason === x}" data-act="vd-ret-why" data-arg="${k}" data-k="vd-why-${k}"><kbd>${k + 1}</kbd>${esc(x)}</button>`).join('')}</div>
    <textarea class="textarea" data-input="vd-ret-text" data-k="vd-ret-text" data-ctrl-enter rows="2" maxlength="1800" aria-label="Co přesně opravit" placeholder="Co přesně opravit (nepovinné)">${esc(r.text)}</textarea>
    ${r.err ? `<p class="small txt-bad" role="alert">${esc(r.err)}</p>` : `<p class="muted small">Objednávka počká na opravu. Zákazníkovi nic neodejde.</p>`}
    <div class="row"><button type="button" class="btn btn-quiet" data-act="vd-ret-x">Zrušit</button><span class="grow"></span><button class="btn btn-primary" data-k="vd-ret-ok" ${r.reason && !r.busy ? '' : 'disabled'} ${r.busy ? 'aria-busy="true"' : ''}>${icon('return', 18)}${r.busy ? 'Vracím…' : 'Vrátit k úpravě'}</button></div></form>`;
}
// Dvě tlačítka pod sebou na telefonu drží u palce, na počítači A a R.
function decision(o, it) {
  const k = keyOf(it), on = inBatch(o), all = need(o), back = canReturn(o, it);
  if (D.ret?.id === it.id) return returnForm(o, it);
  const ret = back ? `<button type="button" class="btn btn-lg" data-act="vd-back" data-arg="${esc(k)}" data-k="vd-back" data-el="vratit" title="Vrátit k úpravě" aria-label="Vrátit k úpravě">${icon('return', 18)}<span>Vrátit</span><kbd>R</kbd></button>` : '';
  if (on && isClean(o) && wish(it) && !D.seen.has(k)) return `<div class="vd-decide is-on" data-el="rozhodnuti"><div class="vd-acts2"><button type="button" class="btn btn-lg btn-primary" data-act="vd-ok" data-arg="${esc(k)}" data-k="vd-ok" ${seenOk(it) ? '' : 'disabled'}>${icon('check', 18)}<span>${seenOk(it) ? 'V' + NB + 'pořádku' : 'Načítám portrét…'}</span><kbd>A</kbd></button>${ret}</div>
    <p class="muted small">Úpravu možná ještě nikdo neviděl. Objednávka odejde ${esc(sama(o) || 's várkou')}. <button type="button" class="vd-r" data-act="vd-off" data-arg="${esc(o.order)}" data-k="vd-off" ${lock(o)}>Zastavit, nepouštět</button></p></div>`;
  if (on) return `<div class="vd-decide is-on" data-el="rozhodnuti"><div class="vd-acts2">${isClean(o)
    ? `<button type="button" class="btn btn-lg" data-act="vd-off" data-arg="${esc(o.order)}" data-k="vd-off" ${lock(o)}>${icon('pause', 18)}Zastavit, nepouštět</button>${ret}`
    : `<button type="button" class="btn btn-lg" data-act="vd-undo" data-arg="${esc(o.order)}" data-k="vd-undo" ${lock(o)}>${icon('undo', 18)}Vzít schválení zpět</button>`}</div>
    <p class="muted small">${sedi(o) ? '' : '<b class="txt-bad">Změnila se po schválení, podívejte se znovu.</b> '}${o.error ? `<span class="txt-bad">Poslední pokus o odeslání se nepovedl: ${esc(o.error)}.</span> Automat to zkusí znovu.` : isClean(o) ? `Nic jí nebrání${sama(o) ? ', odejde ' + esc(sama(o)) : ', odejde s várkou'}.` : `Schváleno, odejde ${autoOn() ? 'sama' : 's várkou'}. Do té doby jde schválení vzít zpět.`}</p></div>`;
  if (isClean(o)) return `<div class="vd-decide" data-el="rozhodnuti"><div class="vd-acts2"><button type="button" class="btn btn-lg btn-primary" data-act="vd-off" data-arg="${esc(o.order)}" data-k="vd-off" ${lock(o)}>${icon('check', 18)}Znovu pustit</button>${ret}</div><p class="muted small">Zastavená, sama teď neodejde.</p></div>`;
  if (!canAdd(o)) return `<div class="vd-decide" data-el="rozhodnuti">${ret ? `<div class="vd-acts2">${ret}</div>` : ''}<p class="small"><b>Do tisku zatím nejde.</b> ${esc(coDelat(o))}</p></div>`;
  const left = all.filter(i => i.id !== it.id && !D.seen.has(keyOf(i))), okNow = seenOk(it) && !lock(o), dr = dropTxt(o), at = all.findIndex(i => i.id === it.id), p = PIC.get(k);
  if (at < 0) return `<div class="vd-decide" data-el="rozhodnuti"><p class="small"><b>Tenhle portrét ${isSent(it) ? 'už odešel do tisku' : 'je vrácený a čeká na opravu'}.</b></p></div>`;
  return `<div class="vd-decide" data-el="rozhodnuti"><div class="vd-acts2"><button type="button" class="btn btn-lg btn-primary" data-act="vd-ok" data-arg="${esc(k)}" data-k="vd-ok" data-el="schvalit" ${okNow ? '' : 'disabled'}>${icon('check', 18)}<span>${!okNow ? (p?.st === 'err' ? 'Nejde ověřit' : 'Načítám portrét…') : left.length ? `V${NB}pořádku, další portrét` : dr ? `Pustit bez${NB}vráceného` : `Pustit do${NB}tisku`}</span><kbd>A</kbd></button>${ret}</div>
    <p class="muted small">${all.length > 1 ? `Portrét ${at + 1} z${NB}${all.length}${left.length ? ', objednávka odejde až po kontrole všech' : ', ostatní jste viděli'}. ` : ''}${dr ? `<span class="txt-bad">Vrácený portrét ${esc(dr)} se zruší a nevytiskne.</span> ` : ''}${left.length ? '' : autoOn() ? 'Po schválení odejde sama.' : 'Po schválení počká na tlačítko Odeslat várku.'}</p></div>`;
}
const coDelat = o => { const b = [...(o.plan?.blockers || []), ...(o.reasons || [])], is = re => b.some(x => re.test(x));
  return tooBig(o) ? 'Tiskárna tenhle rozměr nemá: domluvte se zákazníkem jiný, nebo ho zadejte jinde ručně.' : is(/^podržená/) ? 'Rozhodněte o ní v objednávce, pak se uvolní.' : is(/^neúplná|^chybí telefon|^chybí číslo/) ? 'Doplňte údaje v objednávce.' : is(/^běží AI|^stav queued|^stav preparing|^chybí tiskový/) ? 'Nový soubor se připravuje, objeví se tu sám.'
    : is(/^stav blocked|^žádný kus/) ? 'Napište Tužce, co na portrétu opravit.' : is(/^rozměr/) ? (mge() ? 'Pokud jí nebrání nic dalšího, pošle ji automat sám.' : 'Řeší se ručně mimo várku.') : 'Otevřete objednávku a vyřešte důvod nahoře.'; };

const strip = () => noteStrip() + lastStrip();
const noteStrip = () => (D.note ? `<div class="vd-strip is-warn" role="alert" data-el="varka-varovani">${icon('alert', 16)}<span class="grow"><b>${esc(D.note.name)}</b> ${esc(D.note.text)}</span>${D.note.k && D.note.k !== D.open && find(D.note.k) ? `<button type="button" class="vd-r" data-act="vd-open" data-arg="${esc(D.note.k)}">Ukázat</button>` : ''}<button type="button" class="vd-r vd-x" data-act="vd-note-x" aria-label="Zavřít varování">${icon('x', 16)}</button></div>` : '');
function lastStrip() { // co se právě stalo a jak to vzít zpět
  if (D.last && Date.now() - D.last.at < 5 * 60e3) { const o = find(D.last.order), wait = D.ov[D.last.order]?.pending;
    return `<div class="vd-strip" role="status">${icon('check', 16)}<span class="grow"><b>${esc(D.last.name)}</b> ${wait ? 'schvaluji…' : 'schválená'}</span>${o ? `<button type="button" class="vd-r" data-act="vd-undo" data-arg="${esc(D.last.order)}" data-k="vd-undo-s">${icon('undo', 16)}Vzít zpět<kbd>Z</kbd></button>` : ''}</div>`; }
  if (D.said && Date.now() - D.said.at < 60e3) return `<div class="vd-strip" role="status">${icon(D.said.ico || 'return', 16)}<span class="grow"><b>${esc(D.said.name)}</b> ${esc(D.said.text)}</span></div>`;
  if (D.gone && Date.now() - D.gone.at < 60e3) return `<div class="vd-strip is-warn" role="status">${icon('alert', 16)}<span class="grow"><b>${esc(D.gone.name)}</b> mezitím odešla nebo ji vyřídil někdo jiný. Tohle je další.</span></div>`;
  return '';
}
// Úprava od zákazníka automat nezastaví (batch_auto_ok), takže výsledek AI úpravy by jinak nikdo neviděl: dá se projít stejně jako schvalování.
const wish = i => !!noteOf(i) || has(i, /^úprava od/);
const wishes = () => (D.d?.orders || []).filter(o => isClean(o) && inBatch(o) && waiting(o).some(i => wish(i) && !D.seen.has(keyOf(i))));
function curItem(o) { const its = o?.items || []; return its.find(i => i.id === D.pick) || (isClean(o) && need(o).find(i => wish(i) && !D.seen.has(keyOf(i)))) || need(o).find(i => !D.seen.has(keyOf(i))) || need(o)[0] || waiting(o)[0] || its[0]; }

function mails(o) {
  const ms = [...(o.mails || [])].reverse(); if (!ms.length) return '';
  return `<section class="vd-box" data-el="zprava-zakaznika"><h3>${icon('chat', 16)}Zákazník píše${ms.length > 1 ? ` (${ms.length})` : ''}</h3><div class="vd-text" tabindex="0" data-scroll="vd-m-${esc(o.order)}">${ms.map(m => { const v = mail(m); return `<p class="tiny muted">${esc(tShort(m.at))} · ${m.status === 'answered' ? 'odpovězeno' : '<b class="txt-warn">bez odpovědi</b>'}</p><p>${txt(v.text)}</p>${v.st === 'ok' ? '' : `<p class="small" role="status"><b class="txt-warn">Tohle je jen začátek dopisu.</b> ${v.st === 'err' ? '<button type="button" class="vd-r" data-act="vd-mail">Zkusit znovu</button>' : 'Zbytek se načítá…'}</p>`}`; }).join('')}</div></section>`;
}

// Tužka, kroky a odkazy k objednávce: stejné v Kontrole i v Práci po jedné.
const vice = (o, ms = o.mails || [], t = (D.tz[o.order] ||= { note: '', busy: false, kroky: [], text: '' })) => `<div class="vd-more">
        ${t.text || t.busy ? `<section class="vd-box is-tz" aria-live="polite"><h3>${icon('spark', 16)}Tužka</h3>${t.busy ? '<p class="muted small vd-think">Dívá se na objednávku…</p>' : `<div class="vd-text" tabindex="0" data-scroll="vd-t-${esc(o.order)}-${t.text.length}">${rich(t.text)}</div>`}</section>` : ''}
        ${t.kroky.length ? `<ul class="vd-steps">${t.kroky.map((p, k) => `<li><div class="grow"><b>${esc(KROK[p.typ] || p.typ)}</b>${p.popis ? `<div class="vd-text small muted" data-scroll="vd-s-${esc(o.order)}-${k}">${rich(p.popis)}</div>` : ''}${p.error ? `<p class="small txt-bad">${esc(p.error)}</p>` : ''}</div>
          ${p.state === 'done' ? `<span class="vd-pill ok">${p.beze_zmeny ? 'Už bylo hotové' : 'Hotovo'}</span>` : `<button type="button" class="vd-r go" data-act="vd-step" data-arg="${esc(o.order)}:${k}" ${p.state === 'busy' ? 'disabled aria-busy="true"' : ''}>${p.state === 'busy' ? 'Provádím…' : 'Provést'}</button>`}</li>`).join('')}</ul>` : ''}
        <div class="vd-ask"><textarea class="vd-note" rows="2" data-input="vd-note" data-arg="${esc(o.order)}" data-k="vd-note-${esc(o.order)}" maxlength="600" aria-label="Napište Tužce" placeholder="Napište Tužce, co s objednávkou…">${esc(t.note)}</textarea>
          <button type="button" class="vd-r" data-act="vd-tz" data-arg="${esc(o.order)}" ${t.busy ? 'disabled aria-busy="true"' : ''}>${icon('spark', 16)}${t.busy ? 'Přemýšlí…' : t.kroky.length || t.text ? 'Zeptat se znovu' : 'Zeptat se Tužky'}</button></div>
        <nav class="vd-links">${ms.length ? `<a href="#/inbox/${esc(ms[ms.length - 1].id)}">${icon('mail', 16)}Odpovědět zákazníkovi</a>` : ''}
          <a href="#/objednavky/${esc(String(o.name || '').replace('#', ''))}">${icon('box', 16)}Otevřít objednávku</a></nav></div>`;

function focus(o) {
  D.cur = null;
  if (!o) { const w = (D.d.orders || []).filter(x => !isClean(x) && !inBatch(x)).length;
    return `<section class="vd-focus vd-focus-empty" id="vd-focus" data-el="varka-hotovo">${strip()}<div class="empty">${icon('check', 28)}<h3>Všechno je rozhodnuté</h3><p class="muted">${w ? `${count(w, 'objednávka čeká', 'objednávky čekají', 'objednávek čeká')} na něco jiného (adresa, soubor, zákazník).` : 'Nové portréty se tu objeví samy.'}</p></div></section>`; }
  const its = o.items || [], it = curItem(o); if (D.ret && !D.ret.busy && D.ret.id !== it?.id) D.ret = null; // vracený portrét zmizel: formulář nesmí mlčky blokovat jiný
  const t = (D.tz[o.order] ||= { note: '', busy: false, kroky: [], text: '' });
  if (it) D.cur = { order: o.order, key: keyOf(it) };
  const [lt, tone] = split(o) ? ['Zbytek čeká', 'warn'] : isClean(o) ? ['Bez problému', 'ok'] : label(o), on = inBatch(o);
  const alt = `Portrét ${o.name}`, s = it ? stage(it, alt) : null, note = it && chce(it) ? '' : noteOf(it), W = why(o), ms = o.mails || [];
  const hint = it && D.hint === keyOf(it) ? 'Prohlédněte si celý portrét a klepněte znovu.' : '';
  const msg = !s ? '' : s.p.st === 'none' ? 'Tiskový soubor ještě není, tohle je náhled zákazníka.' : s.p.st === 'err' ? 'Tiskový soubor se nepodařilo načíst, tohle je náhled zákazníka.' : s.p.st === 'load' ? 'Načítám tiskový soubor…' : hint;
  return `<section class="vd-focus" data-el="varka-detail" id="vd-focus">${strip()}
    <div class="vd-f-head"><div class="grow"><h2>${esc(o.name)}</h2><span class="muted small">${esc(o.customer || '')}</span></div>
      <span class="vd-pill ${on ? (o.error ? 'bad' : 'ok') : tone}">${esc(on ? inTxt(o) : lt)}</span></div>
    <div class="vd-f-body">
      <div class="vd-f-stage">
        ${its.length > 1 ? `<div class="vd-f-strip">${shown(o).map(i => `<button type="button" class="vd-f-th ${i.id === it?.id ? 'is-on' : ''} ${isSent(i) ? 'is-sent' : ''} ${D.seen.has(keyOf(i)) ? 'is-seen' : ''}" data-act="vd-pick" data-order="${esc(o.order)}" data-arg="${esc(i.id)}" data-k="vd-p-${esc(i.id)}" ${i.id === it?.id ? 'aria-current="true"' : ''} title="${esc([code(i), size(i), isSent(i) ? 'už odesláno' : noteOf(i) ? 'úprava od zákazníka' : ''].filter(Boolean).join(' · '))}" aria-label="Portrét ${esc(code(i))} ${esc(size(i))}${D.seen.has(keyOf(i)) ? ', zkontrolovaný' : ''}">${img(i.id, 'vd-mini')}${noteOf(i) ? '<span class="vd-dotn" aria-hidden="true"></span>' : ''}</button>`).join('')}</div>` : ''}
        <button type="button" class="vd-f-img" data-act="vd-zoom" data-arg="${esc(it?.id || '')}" data-k="vd-img" ${it ? `data-vd-big="${esc(keyOf(it))}"` : 'disabled'} title="Otevřít tiskový soubor na celou obrazovku" aria-label="${esc(alt)}, zvětšit">${s ? s.html : '<span class="vd-ph"></span>'}<span class="vd-f-zoom">${icon('search', 16)}</span></button>
        ${msg ? `<p class="vd-f-msg small ${s.p.st === 'err' ? 'txt-bad' : 'muted'}" role="status">${msg}${hint && hint !== msg ? ' ' + hint : ''}${s.p.st === 'err' ? ` <button type="button" class="vd-r" data-act="vd-retry">Zkusit znovu</button>` : ''}</p>` : ''}
        ${it ? `<div class="vd-f-cap">${esc(size(it))} ${pcode(code(it))}${isSent(it) ? '<span class="vd-pill">Už odesláno</span>' : ''}${note && s.p.st === 'ok' && thumb(it.id) ? `<button type="button" class="vd-r" data-act="vd-before" data-arg="${esc(it.id)}">${icon('eye', 16)}Před úpravou</button>` : ''}</div>` : ''}
      </div>
      <div class="vd-side" data-el="tuzka-varka">
        ${D.fail[o.order] ? `<p class="vd-new" role="alert"><b>${esc(D.fail[o.order])}</b></p>` : ''}
        ${it && chce(it) ? '<section class="vd-box is-wish"><p class="muted small">Načítám přání zákazníka… <button type="button" class="vd-r" data-act="vd-wish">Zkusit znovu</button></p></section>' : ''}${note ? `<section class="vd-box is-wish" data-el="uprava-zakaznika"><h3>${icon('pencil', 16)}Zákazník si přál upravit</h3><div class="vd-text" tabindex="0" data-scroll="vd-w-${esc(it.id)}">${txt(note)}</div></section>` : ''}
        ${mails(o)}
        ${W.length && !isClean(o) ? `<div class="vd-whys" data-el="proc-neodejde"><b class="small">Proč neodejde sama</b><ul class="vd-why">${W.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        ${split(o) ? `<section class="vd-new"><p><b>Původní portréty už odešly.</b> ${count(waiting(o).length, 'zbylý portrét potřebuje', 'zbylé portréty potřebují', 'zbylých portrétů potřebuje')} vlastní objednávku.</p>
          <button type="button" class="vd-r go" data-act="vd-new" data-arg="${esc(o.order)}" ${D.newBusy ? 'disabled aria-busy="true"' : ''}>${icon('plus', 16)}${D.newBusy ? 'Zakládám…' : 'Založit novou objednávku'}</button></section>` : ''}
        ${it ? decision(o, it) : ''}
        ${vice(o, ms, t)}
      </div>
    </div></section>`;
}

function grid(clean, cur) {
  if (!clean.length) return '';
  const on = clean.filter(o => !D.off[o.order]).length;
  return `<p class="vd-sec">Bez problému · ${on}${on < clean.length ? ` z${NB}${clean.length}` : ''}<span class="vd-hint vd-hint-wide">klik do objednávky ji zařadí nebo vyřadí, klik na portrét ho otevře</span><span class="vd-hint vd-hint-narrow">klepnutí zařadí nebo vyřadí, podržení portrét zvětší</span></p>
    ${wishes().length ? `<div class="vd-legend small"><span class="vd-dotn" aria-hidden="true"></span><span class="grow">Úprava od zákazníka, kterou ještě nikdo neprohlédl: ${count(wishes().length, 'objednávka', 'objednávky', 'objednávek')}.</span><button type="button" class="vd-r" data-act="vd-open" data-arg="${esc(wishes()[0].order)}" data-k="vd-wish">${icon('eye', 16)}Prohlédnout úpravy</button></div>` : ''}
    <div class="vd-grid" data-el="galerie-varky">${clean.map(o => `<div class="vd-o ${D.off[o.order] ? 'is-off' : ''} ${cur?.order === o.order ? 'is-focus' : ''}" role="button" tabindex="0" data-act="vd-off" data-arg="${esc(o.order)}" title="${esc(o.name)}${o.customer ? ' · ' + esc(o.customer) : ''}${autoTxt(o) ? ' · ' + esc(autoTxt(o)) : ''}${o.express ? ' · expres' : ''}" aria-pressed="${!D.off[o.order]}" aria-label="${esc(o.name)}: ${D.off[o.order] ? 'vyřazeno' : 've várce'}">
      <span class="vd-o-head"><span class="vd-n">${esc(String(o.name).replace('#', ''))}</span>${(o.items || []).some(wish) ? '<span class="vd-dotn" title="Zákazník si přál úpravu"></span>' : ''}<span class="vd-tick" aria-hidden="true">${icon(D.off[o.order] ? 'x' : 'check', 12)}</span></span>
      <span class="vd-o-imgs">${(o.items || []).map(i => `<button type="button" class="vd-o-pic" data-act="vd-pick" data-order="${esc(o.order)}" data-arg="${esc(i.id)}" title="Otevřít portrét ${esc(D.codes?.[i.id] || '')}">${img(i.id, 'vd-mini')}</button>`).join('')}</span></div>`).join('')}</div>`;
}

// Fullscreen like everywhere else (wheel or pinch zoom, Esc): preview at once, then the print file.
// Šipky vedou přes všechny portréty v pořadí na obrazovce (26. 12.: tým otevíral portréty po jednom). Jde se podle id, seznam se mezitím může obnovit.
const portraits = () => { const os = D.d?.orders || []; return [...os.filter(o => !isClean(o)), ...os.filter(isClean)].flatMap(o => shown(o).map(it => ({ o, it, id: it.id }))); };
const fileNote = it => `Tiskový soubor${it.size ? ' · ' + size(it) : ''}`;
let zoomReq = 0, zoomNav = null; // zoomNav = šipky právě otevřeného okna
async function zoom(id, step = false) {
  const list = portraits(), k = list.findIndex(x => x.id === id); if (k < 0) return;
  const { o, it } = list[k], alt = [o.name, D.codes?.[id]].filter(Boolean).join(' · '), me = ++zoomReq;
  const go = dir => {
    const now = portraits().map(x => x.id), at = now.indexOf(id);
    const to = at >= 0 ? now[at + dir] : (dir > 0 ? list.slice(k + 1) : list.slice(0, k).reverse()).find(x => now.includes(x.id))?.id; // portrét mezitím odešel: nejbližší další
    if (to) zoom(to, true);
  };
  const nav = list.length > 1 || step ? { i: k, n: list.length, busy: false, go } : null;
  const show = (u, note) => { if (step && !D.ret) { D.open = o.order; D.pick = id; } zoomNav = nav; lightbox(u, alt, `${alt} · ${note}`, nav); }; // po zavření je v panelu naposledy prohlížený
  const hot = PIC.get(keyOf(it))?.url;
  if (hot) { show(hot, fileNote(it)); return; }
  if (thumb(id)) show(thumb(id), 'Načítám tiskový soubor…');
  else if (step) { Object.assign(zoomNav, nav, { busy: true }); set({}); } // bez náhledu: starý portrét ztmavne, než přijde nový
  const was = ui.modal, u = noFile(it) ? null : await (PIC.get(keyOf(it))?.st === 'err' ? pic(it, true) : pic(it)).done;
  if (me !== zoomReq || ui.modal !== was) return; // closed or replaced meanwhile (another portrait, invoice…)
  if (u) show(u, fileNote(it));
  else if (thumb(id) || step) show(thumb(id) || '', thumb(id) ? 'Tiskový soubor se nepodařilo načíst, je to náhled.' : 'Portrét se nepodařilo otevřít.');
  else toast('Portrét se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' });
}

const stale = () => D.st === 'error' ? Date.now() - D.at > 30_000 // refresh failed: keep showing cached data, retry in 30 s
  : D.st === 'ok' && Date.now() - D.at > ((D.d?.sending?.queued || D.d?.sending?.leased) ? 20_000 : 60_000);
// Idle screen: unchanged data elsewhere means no re-render, so poll on a timer while the batch is on screen and the tab is visible.
setInterval(() => { if (stale() && document.visibilityState === 'visible' && document.querySelector('.vd-hero,.ukol,.uk-start')) { D.at = Date.now(); load(); } }, 5_000);

const ozij = () => { if (D.st === 'idle') queueMicrotask(load); else if (stale()) { D.at = Date.now(); queueMicrotask(load); } };

// ---------- jeden portrét jako úkol v Práci (js/screens/prace.js) ----------
// Stejná data, tlačítka a pojistky jako v Kontrole, jen na celou obrazovku a bez seznamu.
export function fronta(zive = true) { // objednávky, o kterých jde rozhodnout; pak úpravy, které odejdou samy a nikdo je ještě neviděl
  if (!available()) return null;
  if (zive) ozij();
  return D.d ? [...(D.d.orders || []).filter(decidable), ...wishes()].map(o => ({ order: o.order, name: o.name })) : { nacitam: D.st !== 'error', chyba: D.err };
}
export const obnovChyba = () => (D.d && D.st === 'error' ? D.err : '');
export const otevrena = () => D.open;
export const stavVarky = () => { const os = D.d?.orders || []; return { auto: autoOn(), samy: os.filter(inBatch).length, chybi: os.filter(o => !isClean(o) && !decidable(o) && !inBatch(o)).length, vydano: D.last }; };
export const obrazky = (n = 6) => { const os = D.d?.orders || []; return [...os.filter(decidable), ...os.filter(o => !decidable(o))].flatMap(o => waiting(o).slice(0, 1)).slice(0, n + 4).map(i => thumb(i.id)).filter(Boolean).slice(0, n); };
export function ukol(k, jinak) {
  const o = find(k); if (!o) return null;
  if (D.open !== k) { D.open = k; D.pick = null; D.ret = null; }
  const it = curItem(o); if (!it) return null;
  if (D.ret && !D.ret.busy && D.ret.id !== it.id) D.ret = null;
  D.done = false; D.cur = { order: o.order, key: keyOf(it) };
  const all = need(o), at = all.findIndex(i => i.id === it.id), alt = `Portrét ${o.name}`, s = stage(it, alt), note = chce(it) ? '' : noteOf(it), W = isClean(o) ? [] : why(o);
  const hint = D.hint === keyOf(it) ? 'Prohlédni si celý portrét a ťukni znovu.' : '';
  const msg = s.p.st === 'none' ? 'Tiskový soubor ještě není, tohle je náhled zákazníka.' : s.p.st === 'err' ? 'Tiskový soubor se nenačetl, tohle je náhled zákazníka.' : s.p.st === 'load' ? 'Načítám tiskový soubor…' : hint;
  return { order: o.order, name: o.name, html: `<div class="ram vlevo"><button type="button" class="vd-f-img" data-act="vd-zoom" data-arg="${esc(it.id)}" data-k="vd-img" data-vd-big="${esc(keyOf(it))}" title="Otevřít přes celou obrazovku" aria-label="${esc(alt)}, zvětšit">${s.html}</button>
      ${msg ? `<p class="uk-msg small" role="status">${msg}${s.p.st === 'err' ? ' <button type="button" class="link" data-act="vd-retry">Zkusit znovu</button>' : ''}</p>` : ''}</div>
    <div class="vec">${strip()}
      <div><h2>${isClean(o) ? 'Sedí úprava podle přání?' : all.length > 1 ? `Portrét ${at + 1} z${NB}${all.length}. Pustit do tisku?` : 'Pustit do tisku?'}</h2><p class="slabe">${[esc(o.customer || ''), `<a class="link" href="#/objednavky/${esc(String(o.name || '').replace('#', ''))}">${esc(o.name)}</a>`, esc(size(it)), code(it) ? 'kód ' + esc(code(it)) : ''].filter(Boolean).join(', ')}</p></div>
      ${all.length > 1 ? `<div class="vd-f-strip">${all.map(i => `<button type="button" class="vd-f-th ${i.id === it.id ? 'is-on' : ''} ${D.seen.has(keyOf(i)) ? 'is-seen' : ''}" data-act="vd-pick" data-order="${esc(o.order)}" data-arg="${esc(i.id)}" data-k="vd-p-${esc(i.id)}" ${i.id === it.id ? 'aria-current="true"' : ''} aria-label="Portrét ${esc(code(i))}">${img(i.id, 'vd-mini')}</button>`).join('')}</div>` : ''}
      ${D.fail[o.order] ? `<p class="uk-pozor" role="alert">${icon('alert', 20)}<span>${esc(D.fail[o.order])}</span></p>` : ''}
      ${chce(it) ? '<p class="uk-pozor">Načítám přání zákazníka… <button type="button" class="link" data-act="vd-wish">Zkusit znovu</button></p>' : ''}
      ${note ? `<div class="prani" data-el="uprava-zakaznika"><small>Zákazník si přál</small><div class="vd-text" tabindex="0" data-scroll="vd-w-${esc(it.id)}">${txt(note)}</div>${s.p.st === 'ok' && thumb(it.id) ? `<button type="button" class="link" data-act="vd-before" data-arg="${esc(it.id)}">Ukázat, jak vypadal předtím</button>` : ''}</div>` : ''}
      ${mails(o)}
      ${W.length ? `<ul class="uk-proc" data-el="proc-neodejde" aria-label="Proč neodejde sama">${W.map(x => `<li>${icon('alert', 18)}<span>${esc(x)}</span></li>`).join('')}</ul>` : ''}
      <p><button type="button" class="link" data-act="pr-jinak" data-k="pr-vic" aria-expanded="${!!jinak}">${jinak ? 'Míň možností' : 'Zeptat se Tužky a další možnosti'}</button></p>
      ${jinak ? vice(o) : ''}</div>
    <div class="akce vpravo">${decision(o, it).replace('<kbd>A</kbd>', '<kbd>2</kbd>').replace('<kbd>R</kbd>', '<kbd>1</kbd>')}</div>` };
}
export const vraci = () => !!D.ret;

export function render() {
  if (!available()) return '';
  ozij();
  if (!D.d) return D.st === 'error' ? `<section class="vd-hero"><div class="grow muted">${esc(D.err)}</div><button type="button" class="vd-r" data-act="vd-reload">Zkusit znovu</button></section>` : '<section class="vd-hero"><div class="skeleton sk-block"></div></section>';
  const os = D.d.orders || [], clean = os.filter(isClean), ex = os.filter(o => !isClean(o));
  const warn = D.st === 'error' ? `<p class="warn-t small vd-stale">${icon('alert', 14)} Obnova se nepovedla (${esc(D.err)}), ukazuji data z ${kdy(D.okAt || D.at)}. Zkusím to znovu za chvíli.</p>` : '';
  const cur = find(D.open) || (D.done && !ex.some(decidable) ? null : ex.find(decidable) || ex.find(o => !inBatch(o)) || ex[0] || clean[0]);
  if (cur) { D.open = cur.order; D.done = false; } // připnout: obnova na pozadí nesmí vyměnit objednávku pod rukama
  return `<div class="vd ${cur && !inBatch(cur) ? 'has-todo' : ''}" data-el="varka-dnesni">${warn}${hero()}${result()}<div class="vd-split">${list(ex, cur)}${focus(cur)}</div>${grid(clean, cur)}</div>`;
}

// Nová objednávka je založená: ukázat ji místo původní.
async function followed(r) { if (r?.beze_zmeny) { toast('Tahle objednávka už je založená, nic se nezměnilo.', { tone: 'warn', ico: 'alert', ms: 8000 }); await load(); return; } D.open = r?.order || null; D.pick = null; toast(`Založeno jako ${r?.name || 'nová objednávka'}. Do tisku ji pošlete z várky.`, { ico: 'check', ms: 8000 }); await load(); }

export const act = {
  'vd-reload': () => load(),
  'vd-off': el => { const k = el.dataset.arg, was = !!D.off[k], o = find(k); if (!o || D.ov[k]?.pending || Date.now() - (D.tap[k] || 0) < 500) return; // dvojklik by zařazení hned zase vrátil
    D.tap[k] = Date.now();
    if (!D.marks) { D.off[k] = !was; set({}); saveSel(); return; }
    write(k, o.name, was ? null : 'out').then(ok => { if (ok && !was && !find(k)) warn(o.name, 'Už mezitím odešla do tisku, zastavit ji odtud nejde. Zrušení řešte hned na stránce Tisk.'); }); },
  // Schválit přesně to, co je na obrazovce. U víc portrétů se nejdřív projdou všechny, teprve poslední pustí objednávku.
  'vd-ok': async el => {
    const c = D.cur, o = c && find(c.order), it = o && (o.items || []).find(i => keyOf(i) === c.key); if (!it || D.ret) return;
    if ((el?.dataset?.arg && el.dataset.arg !== c.key) || !armed(c.key)) return;
    const jenVidet = isClean(o) && inBatch(o) && wish(it); // odejde sama, tady se jen potvrdí, že úprava sedí (nikam se nezapisuje)
    if (!jenVidet && (inBatch(o) || !canAdd(o) || D.ov[o.order]?.pending)) return;
    if (!need(o).some(i => i.id === it.id)) return;
    if (!seenOk(it)) { toast(PIC.get(c.key)?.st === 'err' ? 'Tiskový soubor se nepodařilo načíst. Zkuste to znovu pod obrazem.' : 'Portrét se ještě načítá.', { tone: 'warn', ico: 'alert', ms: 3000 }); return; }
    if (!videl(c.key, inView())) { D.hint = c.key; D.visAt = Date.now(); set({}); reveal(true, '[data-vd-big]'); return; } // obraz je odrolovaný: nejdřív ho ukázat, další klepnutí schválí
    if (!jenVidet && PIC.get(c.key)?.st === 'err' && !(await confirm({ title: 'Schválit podle náhledu?', ok: 'Schválit podle náhledu', el: 'potvrdit-bez-souboru', body: '<p>Tiskový soubor se nenačetl. Vidíte náhled, který viděl zákazník. Portrét je bez úprav, takže má být stejný.</p>' }))) return;
    D.seen.add(c.key);
    if (jenVidet) { const w = waiting(o).find(i => wish(i) && !D.seen.has(keyOf(i))), n = w ? o : wishes()[0] || nextTodo(o.order); D.open = n?.order || null; D.pick = w?.id || null; D.done = !n; set({}); reveal(); return; }
    const next = need(o).find(i => !D.seen.has(keyOf(i)));
    if (next) { D.pick = next.id; set({}); reveal(); return; }
    const s = sig(o), dr = dropTxt(o);
    if (dr && !(await confirm({ title: `Pustit ${o.name} bez vráceného portrétu?`, ok: 'Pustit bez vráceného', tone: 'danger', el: 'potvrdit-bez-portretu', body: `<p>Vrácený portrét ${esc(dr)} se tím zruší a nevytiskne, i když ho zákazník zaplatil. Zbytek objednávky půjde do tisku.</p>` }))) return;
    if (!dopisy(o) && !(await confirm({ title: 'Dopis se nenačetl celý. Pustit i tak?', ok: 'Pustit i tak', tone: 'danger', el: 'potvrdit-bez-dopisu', body: '<p>Vidíte jen začátek toho, co zákazník napsal. Ve zbytku může být změna nebo zrušení objednávky.</p>' }))) return;
    if (find(o.order) && !inBatch(find(o.order))) release(o, s);
  },
  'vd-undo': el => undo(el?.dataset?.arg || D.last?.order),
  'vd-back': el => { const c = D.cur, o = c && find(c.order), it = o && (o.items || []).find(i => keyOf(i) === c.key);
    if (!it || D.ret || !canReturn(o, it) || (el?.dataset?.arg && el.dataset.arg !== c.key) || !armed(c.key)) return;
    D.ret = { order: o.order, name: o.name, id: it.id, rev: it.revision, reason: '', text: '', busy: false, err: '' }; D.pick = it.id; set({});
    setTimeout(() => { document.querySelector('[data-k="vd-why-0"]')?.focus({ preventScroll: true }); document.querySelector('.vd-ret')?.scrollIntoView({ block: narrow() ? 'end' : 'nearest' }); }, 0); },
  'vd-ret-x': () => { escape(); },
  'vd-ret-why': el => { if (!D.ret || D.ret.busy) return; D.ret.reason = REASONS[Number(el.dataset.arg)]; set({}); },
  'vd-ret-ok': async () => {
    const r = D.ret; if (!r || r.busy) return; if (!r.reason) { r.err = 'Vyberte důvod.'; set({}); return; }
    r.busy = true; r.err = ''; set({});
    try { await data.qcDecide(r.id, r.rev, 'reject', r.reason + (r.text.trim() ? ' – ' + r.text.trim() : '')); }
    catch (e) { r.busy = false; r.err = `${chyba(e)} Portrét se nevrátil.`; set({});
      if (e.code !== 'STALE_PRINT_REVISION' && e.code !== 'INVALID_PRODUCTION_STAGE') return;
      await load(); const n = find(r.order)?.items.find(i => i.id === r.id); // napsaný důvod zůstane, jen se převezme nový obraz
      if (D.ret === r && n && n.revision !== r.rev) { r.rev = n.revision; r.err = 'Portrét se mezitím změnil, tohle je nový obraz. Podívejte se na něj a vraťte ho znovu, jestli je to pořád potřeba.'; set({}); }
      return; }
    D.last = null; D.said = { name: r.name, text: 'vrácená k úpravě.', at: Date.now() }; otisk(r.order, null);
    if (D.ret === r) { D.ret = null; const o = find(r.order), left = o && need(o).find(i => i.id !== r.id && !D.seen.has(keyOf(i))); // ostatní portréty objednávky ještě zkontrolovat
      if (left) D.pick = left.id; else { const n = nextTodo(r.order); D.open = n?.order || null; D.pick = null; D.done = !n; } reveal(); }
    reload('overview'); reload('orders'); set({}); load();
  },
  'vd-retry': () => { const c = D.cur, o = c && find(c.order), it = o?.items.find(i => keyOf(i) === c.key); if (it) { pic(it, true); set({}); } },
  'vd-mail': () => { for (const [k, v] of Object.entries(D.mail || {})) if (v.st === 'err') delete D.mail[k]; set({}); },
  'vd-wish': () => { D.missAt = Date.now(); items(true).then(() => soon()); },
  'vd-before': el => { const u = thumb(el.dataset.arg); if (u) lightbox(u, 'Před úpravou', 'Před úpravou: takhle portrét viděl zákazník'); },
  'vd-note-x': () => { D.note = null; set({}); },
  'vd-res-x': () => { D.res = null; set({}); },
  'vd-open': el => { D.open = el.dataset.arg; D.pick = null; D.ret = null; D.gone = null; if (D.note?.k === D.open) D.note = null; set({}); reveal(); },
  'vd-pick': el => {
    // Telefon (jeden sloupec): klepnutí na portrét v mřížce = vyřadit/zařadit, stránka zůstane, kde je (Jakub 19. 12.). Podržení = zvětšit.
    const tile = el.closest('.vd-grid .vd-o');
    if (tile && narrow()) return act['vd-off'](tile);
    D.open = el.dataset.order; D.pick = el.dataset.arg; D.ret = null; set({}); if (!el.closest('.vd-f-strip')) reveal(); // v proužku je obraz hned pod prstem, stránka neskáče
  },
  'vd-zoom': el => zoom(el.dataset.arg),
  'vd-tz': async el => {
    const FORM = 'Odpověz pro telefon: první řádek je výsledek (nejvýš 12 slov), pak nejvýš 3 krátké odrážky začínající „- “. Bez interních kódů, stavů a bez opakování toho, co je v kroku.';
    const o = (D.d?.orders || []).find(x => x.order === el.dataset.arg); if (!o) return;
    const t = D.tz[o.order]; if (t.busy) return; t.busy = true; set({});
    const mails = (o.mails || []).map(m => `„${mail(m).text}“ (${m.status})`).join(' ');
    const it = curItem(o), code = it && D.codes?.[it.id];
    const ask = (o.clean ? `Večerní várka: objednávka ${o.name} (shopify id ${o.order}) je čistá a jde do tisku.` : `Večerní várka: objednávka ${o.name} (shopify id ${o.order}) nejde automaticky do tisku. Důvody: ${(o.reasons || []).join(', ')}${o.hold ? '; hold ' + o.hold : ''}.`)
      + (it ? ` Právě se díváme na portrét ${code ? 'kód ' + code + ', ' : ''}položka ${it.id}, ${it.size || ''}.` : '')
      + (mails ? ` Zákazník psal: ${mails}.` : '') + (o.clean ? ' Odpověz na poznámku a navrhni kroky, pokud je potřeba něco změnit. ' + FORM + '' : ' Podívej se na objednávku a navrhni nejmenší kroky, aby šla správně do tisku (nebo proč ne). ' + FORM + '')
      + (t.note.trim() ? ` Poznámka od Jakuba, drž se jí: ${t.note.trim()}` : '');
    try { const r = await data.askServer([{ role: 'user', content: ask }]);
      t.text = String(r?.text || '').replace(/Návrh kroku:[\s\S]*/i, '').trim();
      t.kroky = (r?.proposals || []).filter(p => p.typ !== 'support_approve').map(p => ({ ...p, state: '' })); }
    catch (e) { toast(e.message || 'Tužka teď neodpověděla.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
    finally { t.busy = false; set({}); }
  },
  'vd-new': async el => {
    const o = (D.d?.orders || []).find(x => x.order === el.dataset.arg); if (!o || D.newBusy) return;
    const its = waiting(o), codes = its.map(i => D.codes?.[i.id]); if (codes.some(c => !c)) { toast('Portréty se ještě načítají, zkuste to za chvíli.', { tone: 'warn', ico: 'alert' }); return; }
    if (!(await confirm({ title: 'Založit novou objednávku?', ok: 'Založit', el: 'potvrdit-novou',
      body: `<p>${its.map(i => `${esc(D.codes[i.id])} (${esc(String(i.size || '').replace('x', ' × '))}${NB}cm)`).join(', ')}</p><p class="muted">Dostane vlastní číslo a stejnou adresu. ${esc(o.name)} odtud zmizí, její zásilka se nemění. Do tisku se nic neposílá.</p>` }))) return;
    D.newBusy = true; set({});
    try { const r = await data.runStep({ typ: 'nova_objednavka', cislo: o.name, portrety: codes, popis: 'Zbylé portréty z ' + o.name + ' jako samostatná objednávka' });
      await followed(r); }
    catch (e) { toast(e.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
    finally { D.newBusy = false; set({}); }
  },
  'vd-step': async el => {
    const [k, n] = el.dataset.arg.split(':'), p = D.tz[k]?.kroky[Number(n)]; if (!p || p.state) return;
    if (!(await confirm({ title: `${KROK[p.typ] || p.typ}?`, ok: 'Provést', el: 'potvrdit-krok', body: p.popis ? `<p>${esc(p.popis)}</p>` : '' }))) return;
    p.state = 'busy'; p.error = ''; set({});
    try { const r = await data.runStep(p); p.state = 'done'; p.beze_zmeny = !!r?.beze_zmeny; if (p.typ === 'nova_objednavka') await followed(r); else { toast('Hotovo', { ico: 'check' }); D.th = {}; load(); } }
    catch (e) { p.state = ''; p.error = e.message || 'Nepovedlo se.'; }
    set({});
  },
  'vd-send': async () => {
    const c = chosen(); if (!c.n || D.busy) return;
    if (pending()) { toast('Ještě ukládám poslední rozhodnutí, zkuste to za chvíli.', { ms: 3000 }); return; }
    const sigs = new Map(c.os.map(o => [o.order, sig(o)]));
    if (!(await confirm({ title: `Odeslat ${count(c.n, 'objednávku', 'objednávky', 'objednávek')}?`, ok: 'Odeslat', el: 'potvrdit-varku',
      body: `<p>${count(c.items, 'portrét půjde', 'portréty půjdou', 'portrétů půjde')} hned do tisku. Nejde vrátit.</p>`
        + c.os.filter(o => !o.clean && D.force[o.order] && dropTxt(o)).map(o => `<p class="muted">${esc(o.name)}: vrácený portrét ${esc(dropTxt(o))} se zruší a nevytiskne</p>`).join('') }))) return;
    if (D.busy) return; D.busy = true; D.res = null; set({});
    let asked = false;
    try {
      // Seznam v potvrzení mohl zestárnout: pošle se jen to, co je na serveru pořád stejné jako na obrazovce.
      const live = new Map(((await data.batchToday())?.orders || []).map(o => [o.order, o])), same = c.os.filter(o => live.has(o.order) && sig(live.get(o.order)) === sigs.get(o.order) && live.get(o.order).mark !== 'out' && sedi(live.get(o.order)));
      const out = c.os.filter(o => !same.includes(o)).map(o => ({ name: o.name, why: !live.has(o.order) ? 'mezitím už odešla' : sedi(live.get(o.order)) ? 'mezitím se změnila, podívejte se na ni' : 'změnila se po schválení, podívejte se znovu' }));
      if (same.length) {
        asked = true;
        const r = await data.batchSend(same.map(o => o.order), same.filter(o => !o.clean).map(o => o.order));
        out.push(...(r.orders || []).filter(x => x.status !== 'queued').map(x => ({ name: x.name || '#' + x.order, why: x.error || (x.reasons || []).map(lidsky).filter(Boolean).join(', ') || 'neodešla' })));
        D.sent0 = c.items; if (!D.marks) { D.off = {}; D.force = {}; saveSel(); }
        if (r.queued) toast(`${count(r.queued, 'objednávka odchází', 'objednávky odcházejí', 'objednávek odchází')} do tisku.`, { ico: 'send', tone: 'ok', ms: 8000 });
      }
      if (out.length) D.res = out;
    } catch (e) { D.res = asked ? 'Nevíme, jestli odešlo všechno. Co odešlo, už ve várce není. Zkontrolujte zbytek a teprve pak ho pošlete.' : `${chyba(e)} Nic se neodeslalo.`; }
    finally { D.busy = false; load(); }
  },
};
// Neodeslané objednávky zůstanou vypsané, dokud je člověk nezavře (dřív jen pár vteřin v oznámení).
const result = () => (D.res ? `<div class="vd-strip is-warn" role="alert" data-el="varka-neodeslano">${icon('alert', 16)}<div class="grow">${typeof D.res === 'string' ? `<b>${esc(D.res)}</b>` : `<b>Neodešlo:</b> ${D.res.map(x => `${esc(x.name)} (${esc(x.why)})`).join('; ')}`}</div><button type="button" class="vd-r" data-act="vd-res-x">Rozumím</button></div>` : '');

export function keys(e) {
  if (e.repeat) { if (/^[arz]$/i.test(e.key)) e.preventDefault(); return; }
  const k = e.key.toLowerCase();
  if (D.ret) { const n = Number(k); if (n >= 1 && n <= REASONS.length) { e.preventDefault(); act['vd-ret-why']({ dataset: { arg: n - 1 } }); } return; }
  if (k === 'a') { e.preventDefault(); act['vd-ok'](); }
  else if (k === 'r') { e.preventDefault(); act['vd-back'](); }
  else if (k === 'z' && D.last) { e.preventDefault(); undo(D.last.order); }
  else if (k === 'arrowright' || k === 'arrowleft') { const l = portraits(), i = l.findIndex(x => keyOf(x.it) === D.cur?.key), n = l[i + (k === 'arrowright' ? 1 : -1)]; if (n) { e.preventDefault(); D.open = n.o.order; D.pick = n.id; set({}); } }
}
export function escape() { if (!D.ret || D.ret.busy) return false; D.ret = null; set({}); setTimeout(() => document.querySelector('[data-k="vd-back"]')?.focus({ preventScroll: true }), 0); return true; }
export const summary = () => { if (!D.d) return D.st === 'error' ? 'Várku se nepodařilo načíst, za chvíli to zkusím znovu.' : ''; const ex = D.d.orders.filter(o => !isClean(o)), n = ex.filter(decidable).length, rest = ex.filter(o => !decidable(o) && !inBatch(o)).length;
  return `${n ? `<b>${count(n, 'objednávka čeká', 'objednávky čekají', 'objednávek čeká')} na schválení</b>` : '<b>Nic nečeká na schválení</b>'}${rest ? `, ${count(rest, 'další ještě nejde', 'další ještě nejdou', 'dalších ještě nejde')} pustit` : ''}.`; };
// On a narrow screen the panel is below the list: bring it into view after a pick.
function narrow() { const s = document.querySelector('.vd-split'); return !!s && getComputedStyle(s).gridTemplateColumns.split(' ').length < 2; }
// Podržení portrétu v mřížce na dotyku = zvětšit (klepnutí ho vyřazuje). Po zvětšení se klik spolkne, ať nezavře náhled.
const lp = { t: 0, fired: false };
document.addEventListener('touchstart', e => {
  lp.fired = false; clearTimeout(lp.t);
  const p = e.touches.length === 1 && e.target.closest?.('.vd-grid .vd-o-pic'); if (!p || !narrow()) return;
  const id = p.dataset.arg;
  lp.t = setTimeout(() => { lp.fired = true; navigator.vibrate?.(8); zoom(id); }, 450);
}, { passive: true });
document.addEventListener('touchmove', () => clearTimeout(lp.t), { passive: true });
document.addEventListener('touchcancel', () => clearTimeout(lp.t), { passive: true });
document.addEventListener('touchend', e => { clearTimeout(lp.t); if (lp.fired && e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('click', e => { if (lp.fired && e.target.closest?.('.vd-grid')) { lp.fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
function reveal(always, what = '#vd-focus') { if (!always && !narrow()) return; setTimeout(() => document.querySelector(what)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 30); }
// Vidí člověk aspoň většinu obrazu? Na telefonu ho zespodu kryjí tlačítka a lišta.
const lista = () => (innerWidth <= 640 && !document.querySelector('.ukol') ? 56 : 0); // horní lišta je jen na úzkém telefonu, na šířku je menu vlevo
const okno = () => ({ top: lista(), bar: Math.min(innerHeight, narrow() ? document.querySelector('.vd-acts2')?.getBoundingClientRect().top ?? innerHeight : innerHeight) });
function inView() {
  const r = document.querySelector('[data-vd-big]')?.getBoundingClientRect(); if (!r) return false;
  let { top, bar } = okno(); if (r.top >= bar) bar = innerHeight;
  return Math.min(r.bottom, bar) - Math.max(r.top, top) >= Math.min(r.height, bar - top) * 0.6;
}
// Co z obrazu už bylo vidět, po dvacetinách výšky: na malém displeji se portrét prohlíží po částech a znovu se ukazovat nemusí.
const VID = new Map();
export function videt(k, el, top, bar) { if (!el) return; const r = el.getBoundingClientRect(), s = VID.get(k) || new Set(); VID.set(k, s);
  for (let i = 0; i < 20; i++) { const y = r.top + (i + 0.5) * r.height / 20; if (y > top && y < bar) s.add(i); }
  if (VID.size > 60) VID.delete(VID.keys().next().value); }
// `ted` = většina je vidět právě teď. Jakmile byl obraz jednou ukázaný celý, další klepnutí platí.
export const videl = (k, ted) => { if (ted) VID.set(k, new Set(Array(20).keys())); return (VID.get(k)?.size || 0) >= 18; };
let vidT = 0;
export const sleduj = f => { if (!vidT) vidT = setTimeout(() => { vidT = 0; f(); }, 120); };
function divam() { const c = D.cur, it = c && find(c.order)?.items?.find(i => keyOf(i) === c.key), el = document.querySelector('[data-vd-big]'); if (!it || !el || ui.modal || document.hidden || !seenOk(it)) return; const { top, bar } = okno(); videt(c.key, el, top, bar); }
addEventListener('scroll', () => sleduj(divam), { passive: true, capture: true });
// Telefon: celý portrét se vejde nad tlačítka i s hlavičkou karty, na kterou stránka po rozhodnutí skočí.
function vyska() {
  const el = document.querySelector('[data-vd-big]'), f = el?.closest('.vd-focus'); if (!f) return;
  if (!narrow()) { if (el.style.height) el.style.height = ''; return; }
  const acts = document.querySelector('.vd-acts2'), spod = acts ? parseFloat(getComputedStyle(acts).bottom) + acts.offsetHeight : lista() ? 88 : 0, e = el.getBoundingClientRect();
  const volne = innerHeight - spod - 8, odKarty = volne - lista() - 8 - (e.top - f.getBoundingClientRect().top), odZacatku = volne - (e.top + scrollY);
  const h = Math.round(Math.max(130, odZacatku, Math.min(odKarty, 300))) + 'px'; if (el.style.height !== h) el.style.height = h;
}
addEventListener('resize', () => { if (document.querySelector('.vd-focus')) vyska(); });
addEventListener('hashchange', () => { D.vstup = false; });
document.addEventListener('keydown', e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-act="vd-ok"],[data-act="vl-approve"]')) e.preventDefault(); }, true); // držený Enter není série schválení
// The order cards are div[role=button] (they hold portrait buttons): Enter / Space toggles like a click.
document.addEventListener('keydown', e => { const el = e.target; if ((e.key === 'Enter' || e.key === ' ') && el.matches?.('.vd-o[role="button"]')) { e.preventDefault(); el.click(); } });
export const input = { 'vd-ret-text': el => { if (D.ret) D.ret.text = el.value; }, 'vd-note': el => { const t = D.tz[el.dataset.arg]; if (t) t.note = el.value; } };
