// Várka: dnešní balíček (Jakub 8. 12. 2026: „hravě, zaobleně, žádný zbytečný text, nahoru do Várky“).
// Hero s kroužkem a jedním tlačítkem, kartičky „Tužka navrhuje“ pro výjimky, mřížka čistých objednávek.
// Data: RPC admin_batch_today (nad private.batch_order_clean). Odeslání: admin_batch_send(orders, force)
// = stejné schválení jako ruční kontrola, ZIP jednou na objednávku, odchody po 3 min (limit Seznamu,
// po chybě 450 se n8n samo vrátí za 15 min).
import { ui, set, toast, confirm } from './ui.js';
import { esc, count, NB, pcode } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { WRITES } from './config.js';
import { KROK, rich } from './screens/tuzka.js';
import { lightbox } from './screens/objednavky.js';

const SOFT = r => r === 'zákazník psal mail' || r === 'úprava od zákazníka' || r.startsWith('tiskový soubor byl měněn');
const D = (ui.f.vd ||= { st: 'idle', d: null, err: '', off: {}, force: {}, open: null, th: {}, paths: null, tz: {}, busy: false, at: 0 });

// Už odeslané kusy (u tiskárny nebo dopravce) se jen ukážou, řeší se ty zbylé.
const isSent = i => (i.reasons || []).includes('už předáno tiskárně');
const split = o => (o.items || []).some(isSent) && waiting(o).length > 0; // část odešla, zbytek patří do nové objednávky
const waiting = o => (o.items || []).filter(i => !isSent(i));
const shown = o => [...waiting(o), ...(o.items || []).filter(isSent)]; // pořadí na obrazovce: čekající, pak odeslané
// Důvody lidsky. Co už říká štítek nebo zpráva zákazníka, se neopakuje.
const WHY = [[/^podržená/, ''], [/^už předáno/, ''], [/^zákazník psal/, ''], [/^mail tiskárně/, ''], [/^stav (submitted|fulfilled)/, ''],
  [/^stav blocked/, 'Portrét je zablokovaný a čeká na opravu'], [/^stav queued/, 'Tiskový soubor se ještě připravuje'], [/^běží AI oprava/, 'Portrét se právě opravuje'],
  [/^automat ručně/, 'Sama neodejde, do várky ji přidáváte ručně'], [/^tiskový soubor byl měněn/, 'Portrét byl po objednání upravený'], [/^úprava od/, 'Zákazník chtěl úpravu'],
  [/^chybí tiskový/, 'Chybí tiskový soubor'], [/^neúplná/, 'Adresa není úplná'], [/^adresa k ověření/, 'Adresu je potřeba ověřit']];
const why = o => [...new Set(waiting(o).flatMap(i => i.reasons || []).concat(waiting(o).length ? [] : o.reasons || []).map(x => { const w = WHY.find(([re]) => re.test(x)); return w ? w[1] : x[0].toUpperCase() + x.slice(1); }).filter(Boolean))];
const holdTxt = h => { const t = /^[A-Z_, ]+$/.test(h) ? h.toLowerCase() : h; return (t[0].toUpperCase() + t.slice(1)).replace(/_/g, ' '); };
// Celá zpráva zákazníka (seznam várky posílá jen začátek). Starší citovaná pošta pod ní se vynechá, celá je v Inboxu.
const unquote = x => { const t = String(x || '').trim(), i = t.search(/(^|\n)\s*(>|-{2,}\s*(Původní|Original|Pôvodná)|(Dne|Dňa|On|Od:)\s[^\n]{0,160}(napsal|napísal|wrote|uživatel|používateľ|:\s*$|@))/im); return (i > 0 ? t.slice(0, i) : t).trim() || t; };
function mail(m) {
  const c = (D.mail ||= {});
  if (!(m.id in c)) { c[m.id] = null; if (data.message) data.message(m.id).then(r => { c[m.id] = unquote(r?.text_zakaznika); set({}); }, () => {}); }
  return c[m.id] || m.snippet || m.subject || '';
}

export const available = () => WRITES && !!data.batchToday;

// Výběr (Přidat do várky / vyřadit čistou) se ukládá do admin_user_prefs, ať přežije refresh i odchod ze stránky (Jakub 10. 12.).
const SEL_KEY = 'atelier.varka.vyber';
const pick = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v === true));
function saveSel() {
  if (!data.prefSet || !WRITES) return;
  clearTimeout(D.selT);
  D.selT = setTimeout(() => data.prefSet(SEL_KEY, { force: pick(D.force), off: pick(D.off) }).catch(() => toast('Výběr várky se neuložil.', { tone: 'warn', ico: 'alert' })), 300);
}

async function load() {
  D.st = D.d ? 'refresh' : 'loading';
  if (Date.now() - (D.thAt || 0) > 50 * 60e3) { // signed thumbnails live 1 h: drop the signer's cache too, so the next sign is really new
    if (data.forget) Object.keys(D.th).forEach(id => { const p = D.paths?.[id]; if (p) data.forget(p); });
    D.th = {}; D.thFail = {}; D.thAt = Date.now(); }
  try {
    const [d, all, sel] = await Promise.all([data.batchToday(), data.items().catch(() => D.paths ? null : []), // every load (cached, stale-while-revalidate): a repaired portrait gets a new thumbnail path
      !D.selLoaded && data.prefGet ? data.prefGet(SEL_KEY).catch(() => null) : null]);
    if (all) { const old = D.paths || {}; for (const i of all) if (i.id in old && old[i.id] !== i.thumb) { delete D.th[i.id]; if (D.thFail) delete D.thFail[i.id]; } // path changed: show the new picture
      D.paths = Object.fromEntries(all.map(i => [i.id, i.thumb])); D.codes = Object.fromEntries(all.map(i => [i.id, i.code])); }
    // New portraits entered the batch after the first load (or the first items() failed): refresh paths, retry their thumbnails.
    const miss = (d?.orders || []).flatMap(o => o.items || []).map(i => i.id).filter(id => !(id in (D.paths || {})));
    if (miss.length && Date.now() - (D.missAt || 0) > 5 * 60e3) { D.missAt = Date.now(); const fresh = await data.items(true).catch(() => null); if (fresh) { D.paths = { ...D.paths, ...Object.fromEntries(fresh.map(i => [i.id, i.thumb])) }; D.codes = { ...D.codes, ...Object.fromEntries(fresh.map(i => [i.id, i.code])) }; miss.forEach(id => { if (D.th[id] === null) delete D.th[id]; }); } }
    D.marks = !!(d?.auto && data.batchMark);
    if (D.marks) {
      D.force = Object.fromEntries((d.orders || []).filter(o => o.mark === 'in').map(o => [o.order, true]));
      D.off = Object.fromEntries((d.orders || []).filter(o => o.mark === 'out').map(o => [o.order, true]));
      D.selLoaded = true;
    }
    if (!D.selLoaded) { D.selLoaded = true; if (sel && typeof sel === 'object') { D.force = { ...pick(sel.force), ...pick(D.force) }; D.off = { ...pick(sel.off), ...pick(D.off) }; } }
    const ids = new Set((d?.orders || []).map(o => o.order)), before = JSON.stringify([pick(D.force), pick(D.off)]);
    D.force = Object.fromEntries(Object.entries(pick(D.force)).filter(([k]) => ids.has(k)));
    D.off = Object.fromEntries(Object.entries(pick(D.off)).filter(([k]) => ids.has(k)));
    if (!D.marks && JSON.stringify([D.force, D.off]) !== before) saveSel();
    D.d = d; D.st = 'ok'; D.err = ''; D.at = D.okAt = Date.now();
  } catch (e) { D.st = 'error'; D.err = e.message || 'Nepodařilo se načíst.'; D.at = Date.now(); } // keeps cached data; stale() retries in 30 s
  set({});
}
function thumb(id) {
  if (id in D.th) return D.th[id];
  D.th[id] = null; const p = D.paths?.[id];
  if (p) data.signed(p).then(u => u, () => null).then(u => {
    if (D.paths?.[id] !== p || D.th[id] !== null) return; // superseded: the path changed (or the cache was reset) meanwhile
    if (u) { D.th[id] = u; set({}); return; }
    // Signing failed (null or error): retry after 30 s, at most 3 times; meanwhile D.th[id] stays null (= placeholder, no duplicate request).
    const f = (D.thFail ||= {}); f[id] = (f[id] || 0) + 1;
    if (f[id] <= 3) setTimeout(() => { if (D.th[id] === null) { delete D.th[id]; set({}); } }, 30e3);
  });
  return null;
}
// Ring without inline styles (CSP style-src 'self'): SVG attributes only.
const ring = (pct, n) => { const c = 2 * Math.PI * 36, on = Math.max(0, Math.min(100, pct)) / 100 * c;
  return `<span class="vd-ring"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="36" class="vd-ring-bg"/><circle cx="42" cy="42" r="36" class="vd-ring-on" stroke-dasharray="${on.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/></svg><span>${n}</span></span>`; };
const img = (id, cls) => { const u = thumb(id); return u ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy">` : `<span class="${cls} vd-ph"></span>`; };

// Two words + a pill for each exception.
function label(o) {
  const r = o.reasons || [], h = o.hold || '', answered = (o.mails || []).length && o.mails.every(m => m.status === 'answered');
  if (/CANCEL/.test(h)) return ['Chce zrušit', 'bad', 'Podrženo'];
  if (/SIZE/.test(h)) return ['Jiný rozměr', 'warn', 'Čeká na doplatek'];
  const street = r.find(x => x.startsWith('chybí ulice'));
  if (street) return ['Chybí ulice', 'warn', 'Ověřit ' + street.slice(12).replace(/^\(|\)$/g, '')];
  const addr = r.find(x => x.startsWith('adresa k ověření'));
  if (addr) return ['Ověřit adresu', 'warn', addr.slice(16).replace(/^\s*\(|\)$/g, '')];
  if (h) return ['Podrženo', 'warn', holdTxt(h)];
  if (o.plan?.forceable && o.plan.drop?.length) return ['Zrušený kus', 'lilac', 'Bez ' + dropTxt(o)];
  if (r.some(x => x.startsWith('stav blocked') || x.startsWith('stav queued') || x.includes('AI oprava'))) return ['Portrét v úpravě', 'lilac', 'Čeká na nový soubor'];
  if (r.includes('neúplná adresa')) return ['Chybí adresa', 'warn', 'Doplnit'];
  if (r.includes('chybí telefon')) return ['Chybí telefon', 'warn', 'Doplnit'];
  if (r.includes('chybí tiskový soubor')) return ['Bez souboru', 'bad', 'Nejde tisknout'];
  if (r.some(x => x.startsWith('rozměr'))) return ['Ruční tisk', 'warn', 'Mimo ZIP'];
  if (r.includes('úprava od zákazníka') || r.some(x => x.startsWith('tiskový soubor byl měněn'))) return ['Upravený portrét', 'lilac', 'Zkontrolovat'];
  if (r.includes('zákazník psal mail')) return answered ? ['Zákazník psal', 'ok', 'Odpovězeno'] : ['Zákazník psal', 'warn', 'Bez odpovědi'];
  return ['Výjimka', 'warn', r[0] || ''];
}
// Ruční přidání (Jakub 10. 12.): server vrací plan {forceable, blockers, drop}; drop = kusy, které se vynechají.
const canAdd = o => !o.clean && (o.plan ? o.plan.forceable : (o.reasons || []).every(SOFT));
const dropIds = o => new Set((o.plan?.drop || []).map(d => d.id));
const dropTxt = o => (o.plan?.drop || []).map(d => String(d.size || '').replace('x', '×')).join(', ');

// Kdy objednávka odejde sama (server auto_at = kdy je na řadě; 19–7 h Praha → 7:00, expres hned).
function autoTxt(o) {
  if (!o.auto_at || !inBatch(o)) return '';
  const t = new Date(Math.max(Date.parse(o.auto_at), Date.now()));
  const h = Number(new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Prague' }).format(t));
  if (!o.express && (h >= 19 || h < 7)) return 'samo v 7:00';
  if (t.getTime() - Date.now() < 6e4) return o.express ? 'expres, hned' : 'samo hned';
  return 'samo v ' + new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Prague' }).format(t);
}
const inTxt = o => { const a = autoTxt(o); return (dropTxt(o) && !o.clean ? 'Ve várce bez ' + dropTxt(o) : 'Ve várce') + (a ? ' · ' + a : ''); };

async function mark(k, m, prev) {
  try { await data.batchMark(k, m); load(); }
  catch (e) { prev(); set({}); toast(e.message || 'Značku se nepodařilo uložit.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
}

function chosen() {
  const os = (D.d?.orders || []).filter(o => (o.clean && !D.off[o.order]) || (D.force[o.order] && canAdd(o)));
  return { os, n: os.length, items: os.reduce((a, o) => { const dr = o.clean ? new Set() : dropIds(o); return a + (o.items || []).filter(i => !dr.has(i.id)).length; }, 0) };
}

function hero() {
  const s = D.d.sending || {}, left = (s.queued || 0) + (s.leased || 0), c = chosen();
  if (left) {
    const pct = D.sent0 ? Math.max(4, Math.round(100 * (1 - left / D.sent0))) : 50;
    return `<section class="vd-hero is-going" data-el="varka-odchazi">${ring(pct, left)}
      <div class="grow"><div class="vd-big">Várka odchází</div><div class="muted">${count(left, 'portrét zbývá', 'portréty zbývají', 'portrétů zbývá')} · po${NB}3${NB}min</div></div>
      <span class="vd-dot" aria-hidden="true"></span></section>`;
  }
  return `<section class="vd-hero" data-el="varka-dnes">${ring(c.n ? 100 : 0, c.n)}
    <div class="grow"><div class="vd-big">${c.n ? 'Dnešní várka je připravená' : 'Nic k odeslání'}</div>
      <div class="muted">${c.n ? `${count(c.n, 'objednávka', 'objednávky', 'objednávek')} · ${count(c.items, 'portrét', 'portréty', 'portrétů')}` : 'Všechno čisté už odešlo.'}</div></div>
    ${c.n ? `<button type="button" class="vd-send" data-act="vd-send" ${D.busy ? 'disabled aria-busy="true"' : ''}>${icon('send', 20)}${D.busy ? 'Odesílám…' : 'Odeslat várku'}</button>` : ''}</section>`;
}

// Rozložení (Jakub 11. 12.): vlevo co čeká na rozhodnutí, vpravo velký náhled právě řešeného portrétu s Tužkou,
// pod tím galerie čistých objednávek: klik do objednávky ji zařadí/vyřadí celou, klik na portrét ho otevře vpravo.
const inBatch = o => (o.clean ? !D.off[o.order] : !!D.force[o.order] && canAdd(o));
const toggleBtn = o => (o.clean
  ? `<button type="button" class="vd-r ${D.off[o.order] ? 'go' : ''}" data-act="vd-off" data-arg="${esc(o.order)}">${D.off[o.order] ? 'Vrátit do várky' : 'Vyřadit'}</button>`
  : canAdd(o) ? `<button type="button" class="vd-r ${D.force[o.order] ? '' : 'go'}" data-act="vd-force" data-arg="${esc(o.order)}">${D.force[o.order] ? 'Vyřadit' : 'Přidat do várky'}</button>` : '');

function list(ex, cur) {
  if (!ex.length) return `<div class="vd-list"><p class="vd-sec">Ke schválení</p><p class="vd-empty muted small">${icon('check', 16)} Nic nečeká, všechno je čisté.</p></div>`;
  return `<div class="vd-list" data-el="ke-schvaleni"><p class="vd-sec">Ke schválení · ${ex.length}</p><ul class="vd-rows">${ex.map(o => { const [t, tone, pill] = label(o), on = D.force[o.order] && canAdd(o), first = waiting(o)[0] || (o.items || [])[0];
    return `<li class="vd-row ${cur?.order === o.order ? 'is-open' : ''} ${on ? 'is-in' : ''}">
      <button type="button" class="vd-row-main" data-act="vd-open" data-arg="${esc(o.order)}" ${cur?.order === o.order ? 'aria-current="true"' : ''}>${first ? img(first.id, 'vd-th') : '<span class="vd-th vd-ph"></span>'}
        <span class="grow"><b>${esc(t)}</b><span class="muted tiny">${esc(o.name)}${(o.items || []).length > 1 ? ' · ' + o.items.length + NB + 'ks' : ''}</span>
        <span class="vd-pill ${on ? 'ok' : tone}" title="${esc(canAdd(o) ? (dropTxt(o) ? 'Vynechá se ' + dropTxt(o) : '') : (o.plan?.blockers || []).join(', '))}">${esc(on ? inTxt(o) : pill)}</span></span></button>
      <div class="vd-row-acts">${toggleBtn(o)}<button type="button" class="vd-r" data-act="vd-open" data-arg="${esc(o.order)}">Detail</button></div></li>`; }).join('')}</ul></div>`;
}

function focus(o) {
  if (!o) return '<section class="vd-focus vd-focus-empty muted">Vyberte objednávku.</section>';
  const its = o.items || [], it = its.find(i => i.id === D.pick) || waiting(o)[0] || its[0];
  const t = (D.tz[o.order] ||= { note: '', busy: false, kroky: [], text: '' }), m = (o.mails || []).slice(-1)[0];
  const [lt, tone] = split(o) ? ['Zbytek čeká', 'warn'] : o.clean ? ['Bez problému', 'ok'] : label(o), on = inBatch(o), u = it ? thumb(it.id) : null;
  return `<section class="vd-focus" data-el="varka-detail" id="vd-focus">
    <div class="vd-f-head"><div class="grow"><h2>${esc(o.name)}</h2><span class="muted small">${esc(o.customer || '')}</span></div>
      <span class="vd-pill ${on ? 'ok' : tone}">${esc(on ? inTxt(o) : lt)}</span>${toggleBtn(o)}</div>
    <div class="vd-f-body">
      <div class="vd-f-stage">
        <button type="button" class="vd-f-img" data-act="vd-zoom" data-arg="${esc(it?.id || '')}" title="Otevřít tiskový soubor na celou obrazovku" ${it ? '' : 'disabled'}>${u ? `<img src="${esc(u)}" alt="Portrét ${esc(o.name)}">` : '<span class="vd-ph"></span>'}<span class="vd-f-zoom">${icon('search', 16)}</span></button>
        ${it ? `<div class="vd-f-cap">${esc(String(it.size || '').replace('x', ' × '))}${it.size ? NB + 'cm' : ''} ${pcode(D.codes?.[it.id])}${isSent(it) ? '<span class="vd-pill">Už odesláno</span>' : ''}</div>` : ''}
        ${its.length > 1 ? `<div class="vd-f-strip">${shown(o).map(i => `<button type="button" class="vd-f-th ${i.id === it?.id ? 'is-on' : ''} ${isSent(i) ? 'is-sent' : ''}" ${isSent(i) ? 'title="Už odesláno"' : ''} data-act="vd-pick" data-order="${esc(o.order)}" data-arg="${esc(i.id)}" aria-label="Portrét ${esc(D.codes?.[i.id] || '')} ${esc(i.size || '')}">${img(i.id, 'vd-mini')}</button>`).join('')}</div>` : ''}
      </div>
      <div class="vd-side" data-el="tuzka-varka">
        ${why(o).length && !o.clean ? `<ul class="vd-why">${why(o).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${split(o) ? `<section class="vd-new"><p><b>Původní portréty už odešly.</b> ${count(waiting(o).length, 'zbylý portrét potřebuje', 'zbylé portréty potřebují', 'zbylých portrétů potřebuje')} vlastní objednávku.</p>
          <button type="button" class="vd-r go" data-act="vd-new" data-arg="${esc(o.order)}" ${D.newBusy ? 'disabled aria-busy="true"' : ''}>${icon('plus', 16)}${D.newBusy ? 'Zakládám…' : 'Založit novou objednávku'}</button></section>` : ''}
        ${m ? `<section class="vd-box"><h3>${icon('chat', 16)}Zákazník píše</h3><div class="vd-text" tabindex="0" data-scroll="vd-m-${esc(o.order)}">${rich(mail(m))}</div></section>` : ''}
        ${t.text || t.busy ? `<section class="vd-box is-tz" aria-live="polite"><h3>${icon('spark', 16)}Tužka</h3>${t.busy ? '<p class="muted small vd-think">Dívá se na objednávku…</p>' : `<div class="vd-text" tabindex="0" data-scroll="vd-t-${esc(o.order)}-${t.text.length}">${rich(t.text)}</div>`}</section>` : ''}
        ${t.kroky.length ? `<ul class="vd-steps">${t.kroky.map((p, k) => `<li><div class="grow"><b>${esc(KROK[p.typ] || p.typ)}</b>${p.popis ? `<div class="vd-text small muted" data-scroll="vd-s-${esc(o.order)}-${k}">${rich(p.popis)}</div>` : ''}${p.error ? `<p class="small txt-bad">${esc(p.error)}</p>` : ''}</div>
          ${p.state === 'done' ? `<span class="vd-pill ok">${p.beze_zmeny ? 'Už bylo hotové' : 'Hotovo'}</span>` : `<button type="button" class="vd-r go" data-act="vd-step" data-arg="${esc(o.order)}:${k}" ${p.state === 'busy' ? 'disabled aria-busy="true"' : ''}>${p.state === 'busy' ? 'Provádím…' : 'Provést'}</button>`}</li>`).join('')}</ul>` : ''}
        <div class="vd-ask"><textarea class="vd-note" rows="2" data-input="vd-note" data-arg="${esc(o.order)}" data-k="vd-note-${esc(o.order)}" maxlength="600" aria-label="Napište Tužce" placeholder="Napište Tužce, co s objednávkou…">${esc(t.note)}</textarea>
          <button type="button" class="vd-r ${split(o) || canAdd(o) || t.kroky.some(p => p.state !== 'done') ? '' : 'go'}" data-act="vd-tz" data-arg="${esc(o.order)}" ${t.busy ? 'disabled aria-busy="true"' : ''}>${icon('spark', 16)}${t.busy ? 'Přemýšlí…' : t.kroky.length || t.text ? 'Zeptat se znovu' : 'Zeptat se Tužky'}</button></div>
        <nav class="vd-links">${m ? `<a href="#/inbox/${esc(m.id)}">${icon('mail', 16)}Odpovědět zákazníkovi</a>` : ''}
          <a href="#/objednavky/${esc(String(o.name || '').replace('#', ''))}">${icon('box', 16)}Otevřít objednávku</a></nav>
      </div>
    </div></section>`;
}

function grid(clean, cur) {
  if (!clean.length) return '';
  const on = clean.filter(o => !D.off[o.order]).length;
  return `<p class="vd-sec">Bez problému · ${on}${on < clean.length ? ` z${NB}${clean.length}` : ''}<span class="vd-hint vd-hint-wide">klik do objednávky ji zařadí nebo vyřadí, klik na portrét ho otevře</span><span class="vd-hint vd-hint-narrow">klepnutí zařadí nebo vyřadí, podržení portrét zvětší</span></p>
    <div class="vd-grid" data-el="galerie-varky">${clean.map(o => `<div class="vd-o ${D.off[o.order] ? 'is-off' : ''} ${cur?.order === o.order ? 'is-focus' : ''}" role="button" tabindex="0" data-act="vd-off" data-arg="${esc(o.order)}" title="${esc(o.name)}${o.customer ? ' · ' + esc(o.customer) : ''}${autoTxt(o) ? ' · ' + esc(autoTxt(o)) : ''}${o.express ? ' · expres' : ''}" aria-pressed="${!D.off[o.order]}" aria-label="${esc(o.name)}: ${D.off[o.order] ? 'vyřazeno' : 've várce'}">
      <span class="vd-o-head"><span class="vd-n">${esc(String(o.name).replace('#', ''))}</span><span class="vd-tick" aria-hidden="true">${icon(D.off[o.order] ? 'x' : 'check', 12)}</span></span>
      <span class="vd-o-imgs">${(o.items || []).map(i => `<button type="button" class="vd-o-pic" data-act="vd-pick" data-order="${esc(o.order)}" data-arg="${esc(i.id)}" title="Otevřít portrét ${esc(D.codes?.[i.id] || '')}">${img(i.id, 'vd-mini')}</button>`).join('')}</span></div>`).join('')}</div>`;
}

// Fullscreen like everywhere else (wheel or pinch zoom, Esc): preview at once, then the print file.
// Šipky vedou přes všechny portréty v pořadí na obrazovce (26. 12.: tým otevíral portréty po jednom). Jde se podle id, seznam se mezitím může obnovit.
const portraits = () => { const os = D.d?.orders || []; return [...os.filter(o => !o.clean), ...os.filter(o => o.clean)].flatMap(o => shown(o).map(it => ({ o, it, id: it.id }))); };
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
  const show = (u, note) => { if (step) { D.open = o.order; D.pick = id; } zoomNav = nav; lightbox(u, alt, `${alt} · ${note}`, nav); }; // po zavření je v panelu naposledy prohlížený
  if (thumb(id)) show(thumb(id), 'Načítám tiskový soubor…');
  else if (step) { Object.assign(zoomNav, nav, { busy: true }); set({}); } // bez náhledu: starý portrét ztmavne, než přijde nový
  const was = ui.modal, u = data.printUrl ? await data.printUrl(id).catch(() => null) : null;
  if (me !== zoomReq || ui.modal !== was) return; // closed or replaced meanwhile (another portrait, invoice…)
  if (u) show(u, `Tiskový soubor${it.size ? ` · ${String(it.size).replace('x', `${NB}×${NB}`)}${NB}cm` : ''}`);
  else if (thumb(id) || step) show(thumb(id) || '', thumb(id) ? 'Tiskový soubor se nepodařilo načíst, je to náhled.' : 'Portrét se nepodařilo otevřít.');
  else toast('Portrét se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' });
}

const stale = () => D.st === 'error' && D.d ? Date.now() - D.at > 30_000 // refresh failed: keep showing cached data, retry in 30 s
  : D.st === 'ok' && Date.now() - D.at > ((D.d?.sending?.queued || D.d?.sending?.leased) ? 20_000 : 60_000);
// Idle screen: unchanged data elsewhere means no re-render, so poll on a timer while the batch is on screen and the tab is visible.
setInterval(() => { if (stale() && document.visibilityState === 'visible' && document.querySelector('[data-el="varka-dnesni"]')) { D.at = Date.now(); load(); } }, 5_000);

export function render() {
  if (!available()) return '';
  if (D.st === 'idle') queueMicrotask(load);
  else if (stale()) { D.at = Date.now(); queueMicrotask(load); }
  if (!D.d) return D.st === 'error' ? `<section class="vd-hero"><div class="grow muted">${esc(D.err)}</div><button type="button" class="vd-r" data-act="vd-reload">Zkusit znovu</button></section>` : '<section class="vd-hero"><div class="skeleton sk-block"></div></section>';
  const os = D.d.orders || [], clean = os.filter(o => o.clean), ex = os.filter(o => !o.clean);
  const warn = D.st === 'error' ? `<p class="warn-t small vd-stale">${icon('alert', 14)} Obnova se nepovedla (${esc(D.err)}), ukazuji data z ${new Date(D.okAt || D.at).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}. Zkusím to znovu za chvíli.</p>` : '';
  const cur = os.find(o => o.order === D.open) || ex[0] || clean[0];
  return `<div class="vd" data-el="varka-dnesni">${warn}${hero()}<div class="vd-split">${list(ex, cur)}${focus(cur)}</div>${grid(clean, cur)}</div>`;
}

// Nová objednávka je založená: ukázat ji místo původní.
async function followed(r) { if (r?.beze_zmeny) { toast('Tahle objednávka už je založená, nic se nezměnilo.', { tone: 'warn', ico: 'alert', ms: 8000 }); await load(); return; } D.open = r?.order || null; D.pick = null; toast(`Založeno jako ${r?.name || 'nová objednávka'}. Do tisku ji pošlete z várky.`, { ico: 'check', ms: 8000 }); await load(); }

export const act = {
  'vd-reload': () => load(),
  'vd-off': el => { const k = el.dataset.arg, was = !!D.off[k]; D.off[k] = !was; set({});
    if (D.marks) mark(k, was ? null : 'out', () => { D.off[k] = was; }); else saveSel(); },
  'vd-force': el => { const k = el.dataset.arg, was = !!D.force[k]; D.force[k] = !was; set({});
    if (D.marks) mark(k, was ? null : 'in', () => { D.force[k] = was; }); else saveSel(); },
  'vd-open': el => { D.open = el.dataset.arg; D.pick = null; set({}); reveal(); },
  'vd-pick': el => {
    // Telefon (jeden sloupec): klepnutí na portrét v mřížce = vyřadit/zařadit, stránka zůstane, kde je (Jakub 19. 12.). Podržení = zvětšit.
    const tile = el.closest('.vd-grid .vd-o');
    if (tile && narrow()) return act['vd-off'](tile);
    D.open = el.dataset.order; D.pick = el.dataset.arg; set({}); reveal();
  },
  'vd-zoom': el => zoom(el.dataset.arg),
  'vd-tz': async el => {
    const FORM = 'Odpověz pro telefon: první řádek je výsledek (nejvýš 12 slov), pak nejvýš 3 krátké odrážky začínající „- “. Bez interních kódů, stavů a bez opakování toho, co je v kroku.';
    const o = (D.d?.orders || []).find(x => x.order === el.dataset.arg); if (!o) return;
    const t = D.tz[o.order]; if (t.busy) return; t.busy = true; set({});
    const mails = (o.mails || []).map(m => `„${D.mail?.[m.id] || m.snippet || m.subject || ''}“ (${m.status})`).join(' ');
    const it = (o.items || []).find(i => i.id === D.pick) || waiting(o)[0] || (o.items || [])[0], code = it && D.codes?.[it.id];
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
    if (!(await confirm({ title: `Odeslat ${count(c.n, 'objednávku', 'objednávky', 'objednávek')}?`, ok: 'Odeslat várku', el: 'potvrdit-varku',
      body: `<p>${count(c.items, 'portrét', 'portréty', 'portrétů')} půjde do tisku v MGE. Nejde vrátit.</p>`
        + c.os.filter(o => !o.clean && D.force[o.order] && dropTxt(o)).map(o => `<p class="muted">${esc(o.name)}: vynechá se ${esc(dropTxt(o))}</p>`).join('') }))) return;
    D.busy = true; set({});
    try {
      const r = await data.batchSend(c.os.map(o => o.order), c.os.filter(o => !o.clean).map(o => o.order));
      const skipped = (r.orders || []).filter(x => x.status === 'skipped' || x.status === 'error');
      D.sent0 = c.items; if (!D.marks) { D.off = {}; D.force = {}; saveSel(); }
      toast(`${count(r.queued, 'objednávka odchází', 'objednávky odcházejí', 'objednávek odchází')}${skipped.length ? `, ${skipped.length} vynecháno (${skipped.map(x => x.name).join(', ')})` : ''}`, { ico: 'send', tone: 'ok', ms: 8000 });
    } catch (e) { toast(e.message || 'Várku se nepodařilo odeslat.', { tone: 'warn', ico: 'alert', ms: 10000 }); }
    finally { D.busy = false; load(); }
  },
};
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
function reveal() { if (!narrow()) return; setTimeout(() => document.getElementById('vd-focus')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); }
// The order cards are div[role=button] (they hold portrait buttons): Enter / Space toggles like a click.
document.addEventListener('keydown', e => { const el = e.target; if ((e.key === 'Enter' || e.key === ' ') && el.matches?.('.vd-o[role="button"]')) { e.preventDefault(); el.click(); } });
export const input = { 'vd-note': el => { const t = D.tz[el.dataset.arg]; if (t) t.note = el.value; } };
