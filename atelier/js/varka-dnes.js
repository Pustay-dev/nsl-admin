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
import { KROK } from './screens/tuzka.js';

const SOFT = r => r === 'zákazník psal mail' || r === 'úprava od zákazníka' || r.startsWith('tiskový soubor byl měněn');
const D = (ui.f.vd ||= { st: 'idle', d: null, err: '', off: {}, force: {}, open: null, th: {}, paths: null, tz: {}, busy: false, at: 0 });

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
  try {
    const [d, all, sel] = await Promise.all([data.batchToday(), D.paths ? null : data.items().catch(() => []),
      !D.selLoaded && data.prefGet ? data.prefGet(SEL_KEY).catch(() => null) : null]);
    if (all) { D.paths = Object.fromEntries(all.map(i => [i.id, i.thumb])); D.codes = Object.fromEntries(all.map(i => [i.id, i.code])); }
    // New portraits entered the batch after the first load (or the first items() failed): refresh paths, retry their thumbnails.
    const miss = (d?.orders || []).flatMap(o => o.items || []).map(i => i.id).filter(id => !(id in (D.paths || {})));
    if (miss.length && !all) { const fresh = await data.items(true).catch(() => null); if (fresh) { D.paths = { ...D.paths, ...Object.fromEntries(fresh.map(i => [i.id, i.thumb])) }; D.codes = { ...D.codes, ...Object.fromEntries(fresh.map(i => [i.id, i.code])) }; miss.forEach(id => { if (D.th[id] === null) delete D.th[id]; }); } }
    if (!D.selLoaded) { D.selLoaded = true; if (sel && typeof sel === 'object') { D.force = { ...pick(sel.force), ...pick(D.force) }; D.off = { ...pick(sel.off), ...pick(D.off) }; } }
    const ids = new Set((d?.orders || []).map(o => o.order)), before = JSON.stringify([pick(D.force), pick(D.off)]);
    D.force = Object.fromEntries(Object.entries(pick(D.force)).filter(([k]) => ids.has(k)));
    D.off = Object.fromEntries(Object.entries(pick(D.off)).filter(([k]) => ids.has(k)));
    if (JSON.stringify([D.force, D.off]) !== before) saveSel();
    D.d = d; D.st = 'ok'; D.err = ''; D.at = D.okAt = Date.now();
  } catch (e) { D.st = 'error'; D.err = e.message || 'Nepodařilo se načíst.'; D.at = Date.now(); } // keeps cached data; stale() retries in 30 s
  set({});
}
function thumb(id) {
  if (id in D.th) return D.th[id];
  D.th[id] = null; const p = D.paths?.[id];
  if (p) data.signed(p).then(u => { D.th[id] = u; set({}); }).catch(() => {});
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
  if (h) return ['Podrženo', 'warn', h.toLowerCase().replace(/_/g, ' ').slice(0, 24)];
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
      <div class="muted">${c.n ? `${count(c.n, 'objednávka', 'objednávky', 'objednávek')} · ${count(c.items, 'portrét', 'portréty', 'portrétů')} · asi ${Math.max(1, c.n * 3)}${NB}min` : 'Všechno čisté už odešlo.'}</div></div>
    ${c.n ? `<button type="button" class="vd-send" data-act="vd-send" ${D.busy ? 'disabled aria-busy="true"' : ''}>${icon('send', 20)}${D.busy ? 'Odesílám…' : 'Odeslat várku'}</button>` : ''}</section>`;
}

function cards(ex) {
  if (!ex.length) return '';
  return `<p class="vd-sec">Tužka navrhuje · ${ex.length}</p><div class="vd-cards">${ex.map(o => { const [t, tone, pill] = label(o), on = D.force[o.order], first = (o.items || [])[0];
    return `<article class="vd-card ${D.open === o.order ? 'is-open' : ''} ${on ? 'is-in' : ''}">
      <button type="button" class="vd-card-top" data-act="vd-open" data-arg="${esc(o.order)}">${first ? img(first.id, 'vd-th') : '<span class="vd-th vd-ph"></span>'}
        <span class="grow"><b>${esc(t)}</b><span class="muted tiny">${esc(o.name)}${(o.items || []).length > 1 ? ' · ' + o.items.length + NB + 'ks' : ''}</span></span></button>
      <span class="vd-pill ${on ? 'ok' : tone}" title="${esc(canAdd(o) ? (dropTxt(o) ? 'Vynechá se ' + dropTxt(o) : '') : (o.plan?.blockers || []).join(', '))}">${esc(on ? (dropTxt(o) ? 'Ve várce bez ' + dropTxt(o) : 'Ve várce') : pill)}</span>
      <div class="vd-acts">${canAdd(o) ? `<button type="button" class="vd-r ${on ? '' : 'go'}" data-act="vd-force" data-arg="${esc(o.order)}">${on ? 'Vyřadit' : 'Přidat do várky'}</button>` : ''}
        <button type="button" class="vd-r" data-act="vd-open" data-arg="${esc(o.order)}">${D.open === o.order ? 'Zavřít' : 'Detail'}</button></div></article>`; }).join('')}</div>`;
}

function detail(o) {
  if (!o) return '';
  const t = (D.tz[o.order] ||= { note: '', busy: false, kroky: [], text: '' }), m = (o.mails || []).slice(-1)[0];
  return `<section class="vd-detail" data-el="varka-detail">
    <div class="vd-imgs">${(o.items || []).slice(0, 4).map(i => `<figure>${img(i.id, 'vd-big-th')}<figcaption>${esc(String(i.size || '').replace('x', '×'))} ${pcode(D.codes?.[i.id])}</figcaption></figure>`).join('')}</div>
    <div class="vd-side">
      ${m ? `<a class="vd-quote" href="#/inbox/${esc(m.id)}">${icon('chat', 16)}<span>„${esc((m.snippet || m.subject || '').slice(0, 220))}“</span></a>` : ''}
      ${t.text ? `<p class="vd-tz">${icon('spark', 16)}<span>${esc(t.text)}</span></p>` : ''}
      ${t.kroky.length ? `<ul class="vd-steps">${t.kroky.map((p, k) => `<li><span class="grow"><b>${esc(KROK[p.typ] || p.typ)}</b>${p.popis ? `<span class="muted tiny"> ${esc(p.popis)}</span>` : ''}</span>
        ${p.state === 'done' ? '<span class="vd-pill ok">Hotovo</span>' : `<button type="button" class="vd-r go" data-act="vd-step" data-arg="${esc(o.order)}:${k}" ${p.state === 'busy' ? 'disabled' : ''}>Provést</button>`}
        ${p.error ? `<span class="tiny txt-bad">${esc(p.error)}</span>` : ''}</li>`).join('')}</ul>` : ''}
      <textarea class="vd-note" rows="1" data-input="vd-note" data-arg="${esc(o.order)}" data-k="vd-note-${esc(o.order)}" maxlength="600" placeholder="Poznámka pro Tužku…">${esc(t.note)}</textarea>
      <div class="vd-acts"><button type="button" class="vd-r go" data-act="vd-tz" data-arg="${esc(o.order)}" ${t.busy ? 'disabled aria-busy="true"' : ''}>${icon('spark', 16)}${t.busy ? 'Tužka přemýšlí…' : t.kroky.length || t.text ? 'Přepracovat' : 'Co s tím?'}</button>
        ${m ? `<a class="vd-r" href="#/inbox/${esc(m.id)}">${icon('mail', 16)}Odpověď</a>` : ''}
        <a class="vd-r" href="#/objednavky/${esc(String(o.name || '').replace('#', ''))}">${icon('box', 16)}Objednávka</a></div>
    </div></section>`;
}

function grid(clean) {
  if (!clean.length) return '';
  const on = clean.filter(o => !D.off[o.order]).length;
  return `<p class="vd-sec">Bez problému · ${on}${on < clean.length ? ` z${NB}${clean.length}` : ''}</p>
    <div class="vd-grid">${clean.map(o => `<button type="button" class="vd-o ${D.off[o.order] ? 'is-off' : ''}" data-act="vd-off" data-arg="${esc(o.order)}" title="${esc(o.name)}${o.customer ? ' · ' + esc(o.customer) : ''}" aria-pressed="${!D.off[o.order]}">
      ${(o.items || []).map(i => img(i.id, 'vd-mini')).join('')}<span class="vd-n">${esc(String(o.name).replace('#', ''))}</span></button>`).join('')}</div>`;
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
  return `<div class="vd" data-el="varka-dnesni">${warn}${hero()}${cards(ex)}${detail(ex.find(o => o.order === D.open))}${grid(clean)}</div>`;
}

export const act = {
  'vd-reload': () => load(),
  'vd-off': el => { const k = el.dataset.arg; D.off[k] = !D.off[k]; saveSel(); set({}); },
  'vd-force': el => { const k = el.dataset.arg; D.force[k] = !D.force[k]; saveSel(); set({}); },
  'vd-open': el => { D.open = D.open === el.dataset.arg ? null : el.dataset.arg; set({}); },
  'vd-tz': async el => {
    const o = (D.d?.orders || []).find(x => x.order === el.dataset.arg); if (!o) return;
    const t = D.tz[o.order]; if (t.busy) return; t.busy = true; set({});
    const mails = (o.mails || []).map(m => `„${(m.snippet || m.subject || '').slice(0, 300)}“ (${m.status})`).join(' ');
    const ask = `Večerní várka: objednávka ${o.name} (shopify id ${o.order}) nejde automaticky do tisku. Důvody: ${(o.reasons || []).join(', ')}${o.hold ? '; hold ' + o.hold : ''}.`
      + (mails ? ` Zákazník psal: ${mails}.` : '') + ' Podívej se na objednávku a navrhni nejmenší kroky, aby šla správně do tisku (nebo proč ne). Odpověz dvěma větami.'
      + (t.note.trim() ? ` Poznámka od Jakuba, drž se jí: ${t.note.trim()}` : '');
    try { const r = await data.askServer([{ role: 'user', content: ask }]);
      t.text = String(r?.text || '').replace(/Návrh kroku:[\s\S]*/i, '').trim().slice(0, 400);
      t.kroky = (r?.proposals || []).filter(p => p.typ !== 'support_approve').map(p => ({ ...p, state: '' })); }
    catch (e) { toast(e.message || 'Tužka teď neodpověděla.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
    finally { t.busy = false; set({}); }
  },
  'vd-step': async el => {
    const [k, n] = el.dataset.arg.split(':'), p = D.tz[k]?.kroky[Number(n)]; if (!p || p.state) return;
    if (!(await confirm({ title: `${KROK[p.typ] || p.typ}?`, ok: 'Provést', el: 'potvrdit-krok', body: p.popis ? `<p>${esc(p.popis)}</p>` : '' }))) return;
    p.state = 'busy'; p.error = ''; set({});
    try { await data.runStep(p); p.state = 'done'; toast('Hotovo', { ico: 'check' }); D.th = {}; load(); }
    catch (e) { p.state = ''; p.error = e.message || 'Nepovedlo se.'; }
    set({});
  },
  'vd-send': async () => {
    const c = chosen(); if (!c.n || D.busy) return;
    if (!(await confirm({ title: `Odeslat ${count(c.n, 'objednávku', 'objednávky', 'objednávek')}?`, ok: 'Odeslat várku', el: 'potvrdit-varku',
      body: `<p>${count(c.items, 'portrét', 'portréty', 'portrétů')} → KvikTisk, po jedné objednávce každé 3${NB}min (asi ${c.n * 3}${NB}min). Nejde vrátit.</p>`
        + c.os.filter(o => !o.clean && D.force[o.order] && dropTxt(o)).map(o => `<p class="muted">${esc(o.name)}: vynechá se ${esc(dropTxt(o))}</p>`).join('') }))) return;
    D.busy = true; set({});
    try {
      const r = await data.batchSend(c.os.map(o => o.order), c.os.filter(o => !o.clean).map(o => o.order));
      const skipped = (r.orders || []).filter(x => x.status === 'skipped' || x.status === 'error');
      D.sent0 = c.items; D.off = {}; D.force = {}; saveSel();
      toast(`${count(r.queued, 'objednávka odchází', 'objednávky odcházejí', 'objednávek odchází')}${skipped.length ? `, ${skipped.length} vynecháno (${skipped.map(x => x.name).join(', ')})` : ''}`, { ico: 'send', tone: 'ok', ms: 8000 });
    } catch (e) { toast(e.message || 'Várku se nepodařilo odeslat.', { tone: 'warn', ico: 'alert', ms: 10000 }); }
    finally { D.busy = false; load(); }
  },
};
export const input = { 'vd-note': el => { const t = D.tz[el.dataset.arg]; if (t) t.note = el.value; } };
