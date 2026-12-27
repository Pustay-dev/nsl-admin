// Dnes: co mám teď udělat. Nahoře Hoří (naléhavé), pak kontrola portrétů, ostatní k vyřízení a úkoly týmu;
// peníze a grafy až pod prací (na telefonu sbalené). Každé číslo = počet, který člověk uvidí po kliknutí.
import * as store from '../store.js';
import { ui, set, refresh, toast, empty, confirm } from '../ui.js';
import { esc, num, count, plural, pct, ago, weekday, dateLong, NB } from '../format.js';
import { osoba } from '../ucet.js';
import { icon } from '../icons.js';
import { artPrinted, artDone, artSearch } from '../art.js';
import { data, mode } from '../data/index.js';
import { use, reload, peek, typing } from '../remote.js';
import { LIVE, OLD_ADMIN_URL, WRITES } from '../config.js';
import { attention, tShort, dShort, age, hoursBetween, CO } from '../live.js';
import { tasksState } from '../tasks-sync.js';
import { discuss } from '../tuzka.js';
import { capitalCard, capitalAct } from './capital.js';
// Half-typed task title survives re-renders (assignee click, data refresh).
document.addEventListener('input', e => { if (e.target.matches?.('.task-new [name=title]')) ui.f.taskNew = e.target.value; });
import { projectCard, payoutsCard, payoutAct } from './project.js';
import { profitChart, profitAct } from './zisk-graf.js';
import { lightbox } from './objednavky.js';
import { printCell, OUTCOME } from './gls.js';
import { adresaDnes, adresaAct } from '../adresa-stav.js';
import { waitingCount, conversations } from './inbox.js';
import { kept, keep } from '../zpravy-data.js';
import { keKontrole } from './tisk.js';

// Telefon: méně řádků najednou, peníze a formulář sbalené. Otočení nebo jiná šířka stránku překreslí.
const tel = matchMedia('(max-width: 640px)');
tel.addEventListener?.('change', refresh);
// Kliknutí na číslo musí ukázat přesně to, co číslo říká: zbylé hledání nebo filtr z minula by seznam změnily.
document.addEventListener('click', e => {
  const a = e.target.closest?.('.dnes a[href^="#/"]'); if (!a) return;
  const h = a.getAttribute('href');
  if (/^#\/objednavky(\/s\/|$)/.test(h)) { ui.q.orders = ''; if (h === '#/objednavky') ui.f.ordStav = 'all'; }
  if (h === '#/inbox') { ui.f.inbox = 'open'; ui.q.inbox = ''; }
  if (h === '#/gls') ui.f.gls = { kolik: 60, ...(ui.f.gls || {}), q: '', v: 'zasilky', b: a.dataset.el === 'ukol-gls' ? 'bez' : '' };
  if (a.dataset.otevri && ui.f.vd && !ui.f.vd.ret) { ui.f.vd.open = a.dataset.otevri; ui.f.vd.pick = null; } // Kontrola se otevře na schválené objednávce, rozepsané vrácení nechá být
  if (h === '#/tisk') { const v = a.dataset.el === 'ukol-tisk-chyby' ? 'kontrola' : 'ready'; if (ui.f.tisk) ui.f.tisk.v = v; else ui.f.tiskOtevri = v; }
}, true);
// Rozbalené seznamy zůstanou rozbalené i po překreslení, když se v nich změní počet.
document.addEventListener('toggle', e => { const k = e.target.dataset?.otevreno; if (k) ui.f[k] = e.target.open; }, true);
// Chyba česky a bez kódů: co se stalo a co dělat.
const duvod = (e, jinak = 'Zkuste to za chvíli znovu.') => { const m = String(e?.message || ''); return /fetch|network|load failed/i.test(m) ? 'Není spojení. Zkuste to znovu.' : !m || /^[A-Z][A-Z0-9_]{5,}$/.test(m) ? jinak : m; };
const chyba = (co, e) => toast(`${co} ${duvod(e)}`, { tone: 'warn', ico: 'alert', ms: 7000 });

// Hoří (Jakub 23. 12.): urgentní maily od Tužky a ručně zapsané urgentní objednávky, hned nahoře na Dnes.
const CLAUDE = 'pustay.claude@gmail.com';
// Claudova odpověď: 1. řádek = co udělat, pak proč, za „ODPOVĚĎ:“ text pro zákazníka.
function claudeParts(text) {
  const [head, reply] = String(text || '').split(/\n\s*ODPOVĚĎ:\s*/);
  const [todo, ...why] = head.trim().split('\n');
  return { todo: todo || '', why: why.join('\n').trim(), reply: (reply || '').trim() };
}
// Claude na jedno ťuknutí: označí, spustí a ukazuje průběh, dokud se návrh nevrátí.
// Skutečný postup běhu neznáme, proužek je odhad podle času a do 100 % nedojede sám.
const busy = () => (ui.f.horiBusy ||= {});
const progress = at => (0.04 + 0.88 * (1 - Math.exp(-(Date.now() - at) / 15000))).toFixed(3);
let ticker = null;
// Šířka se nastavuje přes JS: CSP stránky zakazuje atribut style.
const paint = () => { for (const el of document.querySelectorAll('[data-busy]')) { const at = busy()[el.dataset.busy]; if (at) el.style.transform = `scaleX(${progress(at)})`; } };
function watch() {
  requestAnimationFrame(paint);
  if (ticker) return;
  let i = 0;
  ticker = setInterval(async () => {
    paint();
    if (++i % 3 === 0) {
      const tags = await data.horiTags().catch(() => null);
      for (const [key, at] of Object.entries(busy())) {
        if (tags?.[key]?.reply) { delete busy()[key]; toast('Návrh je hotový', { ico: 'check' }); reload('hori-tags'); }
        else if (Date.now() - at > 180000) { delete busy()[key]; toast('Claude zatím neodpověděl. Zkuste to za chvíli znovu.', { tone: 'warn', ico: 'alert', ms: 7000 }); set({}); }
      }
    }
    if (!Object.keys(busy()).length) { clearInterval(ticker); ticker = null; }
  }, 1000);
}
async function askClaude(key) {
  if (busy()[key]) return;
  busy()[key] = Date.now(); set({}); watch();
  const fail = e => { delete busy()[key]; chyba('Claude se nespustil.', e); set({}); };
  try {
    const cur = (await data.horiTags())[key]?.who || [];
    if (!cur.includes(CLAUDE)) { await data.horiTag(key, [...cur, CLAUDE]); reload('hori-tags'); }
    const r = await data.horiRun(key);
    // NOTHING_TO_DO = už běží z dřívějška, jen počkáme na výsledek.
    if (!r?.started && r?.reason !== 'NOTHING_TO_DO') return fail({ message: r?.reason });
  } catch (e) { fail(e); }
}
function tagger(key, t, team) {
  const who = t.who || [], open = ui.f.horiTag === key;
  const chip = m => `<button type="button" class="hori-chip" data-act="hori-who" data-arg="${esc(key)}" data-who="${esc(m.email)}" aria-pressed="${who.includes(m.email)}">${m.email === CLAUDE ? icon('spark', 14) : ''}${esc(m.name)}</button>`;
  return `<div class="hori-tag">${(open ? team : team.filter(m => who.includes(m.email))).map(chip).join('')}
    ${WRITES && data.horiTag ? `<button type="button" class="hori-chip is-add" data-act="hori-open" data-arg="${esc(key)}" aria-expanded="${open}">${open ? 'Zavřít' : icon('plus', 14) + 'Označit'}</button>` : ''}</div>`;
}
// Obrázky u rozbalené položky: co poslal zákazník a které portréty jsou v objednávce (jen zobrazení).
const horiThumb = (url, label, note) => `<button type="button" class="hori-pic" data-act="hori-zoom" data-url="${esc(url)}" data-label="${esc(label)}">
  <img src="${esc(url)}" alt="" width="96" height="96" loading="lazy"><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</button>`;
function horiMedia(mailId, order) {
  const num = String(order || '').replace(/[^0-9]/g, '');
  const msg = mailId && data.message ? use('message:' + mailId, () => data.message(mailId)) : null;
  const ord = num && data.order ? use('hori-order:' + num, () => data.order(num)) : null;
  const atts = msg?.data?.prilohy || [], items = ord?.data?.polozky || [];
  const pics = atts.filter(a => a.url && (a.mime || '').startsWith('image/'));
  const others = atts.filter(a => a.url && !(a.mime || '').startsWith('image/'));
  const portraits = items.map(p => {
    const url = p.thumb ? use('sig:previews:' + p.thumb, () => data.signed(p.thumb, 'previews')).data : null;
    if (!url) return '';
    const sent = p.predano_tiskarne || ['submitted', 'fulfilled'].includes(p.stav);
    return horiThumb(url, [p.kod && '#' + p.kod, p.rozmer_cm && p.rozmer_cm.replace('x', '×')].filter(Boolean).join(' · ') || 'Portrét', p.stav === 'fulfilled' ? 'vytištěno' : sent ? 'v tisku' : 'před tiskem');
  }).join('');
  const strip = (title, html) => html ? `<div class="hori-media"><span class="muted small">${title}</span><div class="hori-pics">${html}</div></div>` : '';
  const html = strip('Od zákazníka', pics.map(a => horiThumb(a.url, a.filename || 'Obrázek')).join('') + others.map(a => `<a class="btn btn-sm btn-quiet" href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.filename || 'Soubor')}</a>`).join(''))
    + strip('V objednávce', portraits);
  const failed = [msg, ord].some(r => r?.status === 'error'), loading = [msg, ord].some(r => r?.status === 'loading');
  return html + (failed ? '<p class="small muted">Obrázky se nepodařilo načíst.</p>' : loading ? '<p class="small muted">Načítám obrázky…</p>' : '');
}
let pouziva = null; // klíč položky, jejíž odpověď se právě přenáší do Inboxu
// Jedna položka = jeden řádek; po ťuknutí se rozbalí.
function horiRow({ key, check, title, meta, summary, link, mailId, order, edit }, tags, team) {
  const t = tags?.[key] || {}, open = ui.f.horiRow === key, c = t.reply ? claudeParts(t.reply) : null, forClaude = (t.who || []).includes(CLAUDE);
  const at = !c && busy()[key], canAsk = !c && !at && WRITES && !!data.horiRun && tags !== null;
  const state = c ? '<span class="hori-state is-ready">Návrh</span>' : forClaude && !canAsk && !at ? '<span class="hori-state">Čeká</span>' : '';
  return `<li>${check}<button type="button" class="hori-main" data-act="hori-row" data-arg="${esc(key)}" aria-expanded="${open}">
      <span class="hori-text"><b>${esc(title)}</b><span class="muted small">${meta.filter(Boolean).map(esc).join(' · ')}</span></span>${state}<span class="hori-chev">${icon('chevR', 16)}</span></button>
    ${canAsk ? `<button type="button" class="hori-ask" data-act="hori-ask" data-arg="${esc(key)}" aria-label="Zadat Claudovi: ${esc(title)}" title="Claude navrhne řešení">${icon('spark', 14)}<span>Claude</span></button>` : ''}
    ${at ? `<div class="hori-run" role="status"><span class="small muted">Claude píše návrh…</span><span class="hori-bar"><i data-busy="${esc(key)}"></i></span></div>` : ''}
    ${open ? `<div class="hori-body">
      ${title.length > 40 && !edit ? `<p><b>${esc(title)}</b></p>` : ''}
      ${c ? `<div class="hori-claude"><span class="small muted">Návrh od Clauda</span><b>${esc(c.todo)}</b>${c.why ? `<p>${esc(c.why)}</p>` : ''}${c.reply ? `<p class="hori-quote">${esc(c.reply)}</p>` : ''}
          ${c.reply && mailId && WRITES ? `<button type="button" class="btn btn-primary" data-act="hori-use" data-arg="${esc(mailId)}" data-key="${esc(key)}" ${pouziva === key ? 'disabled aria-busy="true"' : ''}>Použít odpověď${icon('arrowR', 16)}</button>` : ''}</div>`
        : summary && !edit ? `<p class="hori-sum">${esc(summary)}</p>` : ''}
      ${edit || ''}
      ${horiMedia(mailId, order)}
      ${tagger(key, t, team)}
      ${link ? `<a class="btn btn-sm btn-quiet hori-link" href="${link.href}">${esc(link.label)}${icon('arrowR', 16)}</a>` : ''}
    </div>` : ''}</li>`;
}
// Co člověk právě odškrtl: zmizí hned, ne až po odpovědi serveru. Při chybě se vrátí.
const skryte = new Set();
const hotoveMaily = () => (ui.f.horiMailDone ||= []); // odškrtnuté maily z této návštěvy, ať jde omyl vrátit
const nacti = (key, fn) => (data[fn] ? use(key, () => data[fn]()) : null);
function horiData() {
  const m = nacti('gls-mails', 'urgentMails'), u = nacti('gls-urgent', 'urgentList'), mails = m?.data || [], every = u?.data || [];
  const otevrene = new Set([...mails.map(x => 'm:' + x.id), ...every.filter(x => !x.done).map(x => 'u:' + x.id)]);
  for (const k of skryte) if (!otevrene.has(k)) skryte.delete(k); // server už to ví
  // Ručně zapsané nahoru a nejnovější první, ať je hned vidět, co někdo právě zapsal; pak maily od nejdéle čekajících. U čeho už víme, jak dopadne, až na konec.
  const rows = [...mails.map(x => ({ key: 'm:' + x.id, at: Date.parse(x.at) || 0, mail: x })), ...every.filter(x => !x.done).map(x => ({ key: 'u:' + x.id, at: Date.parse(x.created_at) || 0, urg: x, konec: ['dorazi', 'vraceni'].includes(x.outcome) }))]
    .filter(x => !skryte.has(x.key)).sort((a, b) => !!a.konec - !!b.konec || !!b.urg - !!a.urg || (a.urg ? b.at - a.at || b.urg.id - a.urg.id : a.at - b.at));
  const rs = [m, u].filter(Boolean);
  return { rows, done: every.filter(x => x.done), zapnuto: !!data.urgentList || mails.length > 0, nacitam: rs.some(x => x.status === 'loading'), selhalo: rs.find(x => x.error)?.error || null };
}
const horiNote = () => (ui.f.horiNotes ||= {}); // rozepsané poznámky, přežijí překreslení i nepovedené uložení
let pridavam = false;
function urgentCard(h) {
  if (!h.zapnuto) return '';
  const tagsR = nacti('hori-tags', 'horiTags'), tags = tagsR ? tagsR.data : {};
  const team = (nacti('team', 'profileGet')?.data?.team || []).map(m => ({ email: m.email, name: m.email === CLAUDE ? 'Claude' : String(m.name || m.email).split(' ')[0] }));
  const n = h.rows.length, max = tel.matches ? 3 : 5, vse = ui.f.horiAll || n <= max + 1, vidim = vse ? h.rows : h.rows.slice(0, max);
  const box = (change, arg, k, co) => `<label class="check" title="Vyřešeno"><input type="checkbox" data-change="${change}" data-arg="${esc(arg)}" data-k="${k}-${esc(arg)}" ${WRITES ? '' : 'disabled'}><span class="box">${icon('check', 14)}</span><span class="sr">Vyřešeno: ${esc(co)}</span></label>`;
  const mail = m => horiRow({ key: 'm:' + m.id, check: box('hori-mail-done', m.id, 'horim', m.todo), title: m.todo, meta: [m.order_name, m.name || m.email, ago(Date.parse(m.at))], summary: m.summary, mailId: m.id, order: m.order_name, link: { href: '#/inbox/' + esc(m.id), label: 'Otevřít mail' } }, tags, team);
  // Poznámka, stav tisku a smazání (dřív GLS → Urgentní).
  const edit = u => WRITES && data.urgentSave ? `<textarea class="input hori-note" rows="2" data-change="hori-note" data-arg="${u.id}" data-k="hori-note-${u.id}" maxlength="2000" aria-label="Poznámka">${esc(horiNote()[u.id] ?? u.note)}</textarea>
    <div class="hori-tools">${printCell(u)}<button type="button" class="btn btn-sm btn-quiet" data-act="hori-del" data-arg="${u.id}" data-name="${esc(u.order_name)}">${icon('trash', 16)}Smazat</button></div>` : '';
  const item = u => { const gls = u.order_name.startsWith('GLS'), cislo = gls ? '' : u.order_name;
    return horiRow({ key: 'u:' + u.id, check: box('hori-done', u.id, 'hori', u.note || u.order_name), title: u.note || 'Urgentní objednávka', meta: [cislo, u.gls_number && 'GLS ' + u.gls_number, OUTCOME[u.outcome]], summary: u.note, order: cislo, edit: edit(u),
      link: cislo.replace(/[^0-9]/g, '') ? { href: '#/objednavky/' + cislo.replace(/[^0-9]/g, ''), label: 'Otevřít objednávku' } : null }, tags, team); };
  const vraceni = [...hotoveMaily().map(m => [m.todo, m.order_name || m.name || m.email, 'hori-mail-undo', m.id]), ...h.done.map(u => [u.note, u.order_name, 'hori-undo', u.id])];
  const doneList = vraceni.length ? `<details class="done-list" data-otevreno="horiDoneOpen"${ui.f.horiDoneOpen ? ' open' : ''}><summary>${icon('chevR', 16)}Hotové (${vraceni.length})</summary><ul class="hori-old">${vraceni.map(([co, kdo, act, id]) => `<li><label class="check"><input type="checkbox" checked data-change="${act}" data-arg="${esc(id)}" data-k="${act}-${esc(id)}"><span class="box">${icon('check', 14)}</span><span class="trunc">${esc([kdo, co].filter(Boolean).join(' · '))}</span></label></li>`).join('')}</ul></details>` : '';
  const form = WRITES && data.urgentSave, formOpen = !tel.matches || ui.f.horiNew || ui.f.horiOrder || ui.f.horiNote;
  return `<section class="card a-hori ${n ? 'is-hot' : ''}" data-el="hori" aria-labelledby="h-hori">
    <div class="card-head"><h2 id="h-hori">Hoří</h2><span class="meta">${n ? count(n, 'věc', 'věci', 'věcí') : h.selhalo ? '' : h.nacitam ? 'načítám…' : 'nic nehoří'}</span></div>
    ${h.selhalo ? `<div class="note warn" role="alert">${icon('alert', 18)}<p><b>Naléhavé věci se nepodařilo načíst.</b> ${esc(duvod(h.selhalo, ''))} ${n ? 'Vidíte poslední známý stav.' : 'Seznam může být neúplný.'}</p><button type="button" class="btn btn-sm" data-act="dnes-reload">Zkusit znovu</button></div>` : ''}
    ${n ? `<ul class="hori">${vidim.map(x => (x.mail ? mail(x.mail) : item(x.urg))).join('')}</ul>` : ''}
    ${n > max + 1 ? `<button type="button" class="btn btn-sm btn-quiet hori-vic" data-act="hori-vse" data-k="hori-vse" aria-expanded="${!!vse}">${icon('chevD', 16)}${vse ? 'Zobrazit méně' : `Zobrazit další ${num(n - max)}`}</button>` : ''}
    ${doneList}
    <div class="hori-foot">${form && formOpen ? `<form class="hori-new" data-submit="hori-add">
      <input class="input hori-num" name="order" data-k="hori-order" value="${esc(ui.f.horiOrder || '')}" placeholder="Číslo" aria-label="Číslo objednávky" autocomplete="off" maxlength="40">
      <input class="input grow" name="note" data-k="hori-note" value="${esc(ui.f.horiNote || '')}" placeholder="Co je potřeba" aria-label="Co je potřeba" autocomplete="off" maxlength="2000">
      <button class="btn btn-icon btn-soft" aria-label="Přidat do Hoří" ${pridavam ? 'disabled aria-busy="true"' : ''}>${icon('plus', 18)}</button></form>`
    : form ? `<button type="button" class="btn btn-sm btn-quiet" data-act="hori-new" data-k="hori-new" aria-label="Přidat objednávku do Hoří">${icon('plus', 16)}Přidat</button>` : ''}
      <a class="btn btn-sm btn-quiet" href="#/gls">Zásilky${icon('arrowR', 16)}</a></div>
  </section>`;
}
document.addEventListener('input', e => { if (e.target.matches?.('.hori-new [name=order]')) ui.f.horiOrder = e.target.value; if (e.target.matches?.('.hori-new [name=note]')) ui.f.horiNote = e.target.value; if (e.target.matches?.('.hori-note')) horiNote()[e.target.dataset.arg] = e.target.value; });

async function horiSave(args, ok) {
  try { const r = await data.urgentSave(...args); if (ok) toast(ok); reload('gls-urgent'); return r || true; }
  catch (e) { chyba('Uložení se nepovedlo.', e); reload('gls-urgent'); return false; }
}
// Nově zapsaný řádek přijde až s dalším načtením seznamu: počkat na něj a ukázat ho, i když je stránka odrolovaná.
function ukaz(id, zbyva = 40) {
  const li = document.querySelector(`.hori-main[data-arg="u:${CSS.escape(String(id))}"]`)?.closest('li');
  if (li) li.scrollIntoView({ block: 'nearest' }); else if (zbyva && document.querySelector('.dnes')) setTimeout(() => ukaz(id, zbyva - 1), 150);
}
// Odškrtnutí řádku v Hoří: hned zmizí, fokus jde na další řádek, při chybě se řádek vrátí.
async function odskrtni(el, key, uloz) {
  if (!WRITES || skryte.has(key)) return;
  const dalsi = (el.closest('li')?.nextElementSibling || el.closest('li')?.previousElementSibling)?.querySelector('.check input')?.dataset.k;
  skryte.add(key); set({});
  if (dalsi) requestAnimationFrame(() => { if (document.activeElement === document.body) document.querySelector(`[data-k="${CSS.escape(dalsi)}"]`)?.focus({ preventScroll: true }); });
  if (await uloz()) return;
  skryte.delete(key); set({});
}

const greet = h => (h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer');

// Kolik objednávek čeká na rozhodnutí: stejná data a stejné rozdělení jako stránka Kontrola (varka-dnes.js: decidable, inBatch), hlídá to zkouška.
function varka() {
  if (!WRITES || !data.batchToday) return null;
  const r = use('varka-dnes', data.batchToday), D = ui.f.vd || {}, d = D.d && (D.okAt || 0) > r.okAt ? D.d : r.data; if (!d?.orders) return null;
  const mge = d.auto?.enabled && !(d.auto.slots || []).length;
  const velka = o => mge && (o.items || []).some(i => !(i.reasons || []).includes('už předáno tiskárně') && /^(90x135|135x90)$/.test(i.size || ''));
  const cista = o => o.clean && !velka(o), jde = o => !o.clean && !velka(o) && !!o.plan?.forceable, znacka = o => (D.ov?.[o.order] ? D.ov[o.order].mark : o.mark);
  const ve = o => (cista(o) ? znacka(o) !== 'out' : znacka(o) === 'in' && jde(o));
  const ceka = d.orders.filter(o => jde(o) && !(o.plan.drop || []).some(x => x.size) && !ve(o)), samy = d.orders.filter(ve).length;
  return { ceka: ceka.length, samy, zatim: d.orders.length - samy - ceka.length, auto: !!d.auto?.enabled, od: ceka.map(o => o.paid_at).filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b))[0] || null };
}
function heroCard(o, v) {
  const n = o.vyroba?.awaiting_qc || 0, days = o.qc_po_dnech || [], max = Math.max(1, ...days.map(d => d.n));
  // V Objednávkách se počítají objednávky, tady portréty: obě čísla vedle sebe, ať si neodporují.
  const obj = mode === 'api' ? (use('orders', data.orders).data || []).filter(x => (x.stavy || []).includes('awaiting_qc')).length : 0;
  if (!n && !v?.ceka) return `<section class="card hero is-calm a-batch" data-el="fronta-kontroly" aria-labelledby="h-batch">
      <div class="hero-copy">
        <h2 id="h-batch">Nic nečeká na kontrolu</h2>
        <p class="hero-sub">${o.posledni_predani ? `Poslední předání tiskárně ${tShort(o.posledni_predani)}. ` : ''}Nové portréty se tu objeví, až bude hotový jejich tiskový soubor.</p>
        <div class="hero-actions"><a class="btn btn-lg btn-soft" href="#/objednavky/s/submitted">${icon('printer', 18)}Zobrazit v${NB}tiskárně</a></div></div>
      <div class="hero-art">${artDone()}</div></section>`;
  const od = v ? v.od : o.qc_nejstarsi, late = hoursBetween(od, o.at) > 48;
  const zbytek = v && [v.samy && `${num(v.samy)} ${v.auto ? plural(v.samy, 'odejde sama', 'odejdou samy', 'odejde samo') : plural(v.samy, 'je připravená', 'jsou připravené', 'je připravených') + ' k odeslání'}`, v.zatim && `${num(v.zatim)} zatím ${plural(v.zatim, 'nejde', 'nejdou', 'nejde')} pustit`].filter(Boolean).join(', ');
  return `<section class="card hero a-batch" data-el="fronta-kontroly" aria-labelledby="h-batch">
    <div class="hero-copy">
      <h2 id="h-batch">${!v ? `${count(n, 'portrét čeká', 'portréty čekají', 'portrétů čeká')} na kontrolu` : v.ceka ? `${count(v.ceka, 'objednávka čeká', 'objednávky čekají', 'objednávek čeká')} na vás` : 'Nic nečeká na vás'}</h2>
      <p class="hero-sub">${v ? `${zbytek ? zbytek + '. ' : ''}${n ? `Celkem ${count(n, 'portrét', 'portréty', 'portrétů')}. ` : ''}` : obj ? `Z${NB}${count(obj, 'objednávky', 'objednávek', 'objednávek')}. ` : ''}${od ? `Nejstarší čeká od ${tShort(od)}${late ? `, už ${age(od, o.at)}` : ''}. ` : ''}${o.posledni_predani ? `Poslední předání tiskárně ${tShort(o.posledni_predani)}.` : ''}</p>
      <div class="hero-actions">
        ${WRITES ? `<a class="btn btn-lg btn-primary" href="#/varka" data-el="zkontrolovat" data-k="cta-batch">Zkontrolovat${icon('arrowR', 18)}</a>
          <a class="btn btn-lg btn-soft" href="#/objednavky/s/awaiting_qc">Zobrazit v${NB}objednávkách</a>`
        : `<a class="btn btn-lg btn-primary" href="#/objednavky/s/awaiting_qc" data-el="zobrazit-frontu" data-k="cta-batch">Zobrazit frontu${icon('arrowR', 18)}</a>
          <a class="btn btn-lg btn-soft" href="${OLD_ADMIN_URL}/#/orders" target="_blank" rel="noopener">Schvalovat v současném adminu</a>`}
      </div>
    </div>
    <div class="qc-days" role="img" aria-label="Čekající portréty podle dne objednání" data-el="fronta-po-dnech">${days.map(d => `<span class="qc-day"><b>${num(d.n)}</b><i data-css="height:${Math.max(4, Math.round(d.n / max * 72))}px"></i><small>${dShort(d.den + 'T12:00:00Z')}</small></span>`).join('')}</div>
  </section>`;
}

// „Skrýt“ pro jednoho člověka (admin_user_prefs atelier.dnes.ignored = { klíč řádku: počet }): řádek je schovaný, dokud se
// počet nezmění, pak se vrátí. Jakub 10. 12.
const IGN_KEY = 'atelier.dnes.ignored';
let ignored = null, ignWho = null; // ignWho = account the cache belongs to
const who = () => { try { return JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.id || ''; } catch { return ''; } };
addEventListener('nk:signout', () => { ignored = null; ignWho = null; });
function loadIgnored() { const me = who(); if (ignored && ignWho === me) return; ignored = {}; ignWho = me; const mine = ignored; if (data.prefGet) data.prefGet(IGN_KEY).then(v => { if (ignored === mine && ignWho === who() && v && typeof v === 'object') { ignored = v; set({}); } }).catch(() => {}); }
function saveIgnored() { if (data.prefSet && WRITES && ignWho && ignWho === who()) data.prefSet(IGN_KEY, ignored).catch(() => toast('Skrytí se neuložilo.', { tone: 'warn', ico: 'alert' })); }

// Podpora podle Inboxu (stejná data jako stránka Zprávy a číslo v menu). Selhané kroky mimo otevřené konverzace zná jen server.
let kroky = 0;
function podpora(o, at) {
  if (!data.inbox) return { konv: null };
  const r = use('inbox', data.inbox), all = r.data; if (!Array.isArray(all)) return { konv: null };
  const cs = conversations(all).filter(c => c.open.length), je = (c, f) => c.open.some(m => f(m.koncept?.stav, m.stav));
  const selhalo = cs.filter(c => je(c, k => k === 'failed' || k === 'needs_review')), zbytek = cs.filter(c => !selhalo.includes(c)), koncept = zbytek.filter(c => je(c, k => k === 'pending'));
  // Jen když jsou obě odpovědi ze stejné chvíle, jinak by čerstvě vyřízená zpráva vypadala jako selhaný krok.
  if (Math.abs(at - r.at) < 5000) kroky = Math.max(0, (o.podpora?.needs_review || 0) - all.filter(m => m.stav === 'needs_review').length - all.filter(m => ['failed', 'needs_review'].includes(m.koncept?.stav)).length);
  return { konv: { n: waitingCount(), selhalo: selhalo.length, koncept: koncept.length, rucne: zbytek.length - koncept.length }, kroky };
}

const vyrizeno = new Set(); // vrácené peníze, o kterých se právě rozhodlo
const refundy = o => (WRITES && data.refundResolve ? (o.refundy || []).filter(r => !vyrizeno.has(String(r.id))) : []);
const nevime = o => o.gls_k_parovani === null || o.shopify_sync_chyby === null; // nezjištěno není nula
function todoCard(o, all) {
  loadIgnored();
  const items = all.filter(it => ignored[it.key] !== it.sig), hidden = all.length - items.length, penize = refundy(o), n = items.length + penize.length;
  const row = it => { const tlac = it.act ? `<button type="button" class="flow-row" data-act="${it.act}" data-arg="${esc(it.ask)}" data-el="ukol-${it.key}">` : `<a class="flow-row" href="${esc(it.href)}" data-el="ukol-${it.key}">`, open = ui.f.todoOpen === it.key;
    return `<li class="flow-li ${open ? 'is-open' : ''}">${tlac}
        <span class="flow-ico ${it.sev}">${icon(it.ico, 18)}</span>
        <span class="grow"><span class="flow-title">${esc(it.title)}</span>${it.sub ? `<span class="flow-meta">${esc(it.sub)}</span>` : ''}</span></${it.act ? 'button' : 'a'}>
        ${it.go ? `<a class="btn btn-sm btn-soft flow-go" href="${it.go[0]}"${it.go[2] ? ` data-otevri="${esc(it.go[2])}"` : ''}>${esc(it.go[1])}</a>` : ''}
        <button type="button" class="btn btn-icon btn-sm btn-quiet m-only flow-vic" data-act="todo-vic" data-arg="${it.key}" data-k="vic-${it.key}" aria-expanded="${open}" aria-label="Další možnosti: ${esc(it.title)}">${icon('more', 18)}</button>
        <span class="flow-tools">${it.ask && !it.act ? `<button type="button" class="btn btn-sm btn-soft" data-act="discuss" data-arg="${esc(it.ask)}" title="Probrat s Tužkou">${icon('spark', 16)}Probrat</button>` : ''}
        <button type="button" class="btn btn-sm btn-quiet flow-skryt" data-act="todo-ignore" data-arg="${it.key}" data-sig="${esc(it.sig)}" title="Skrýt, dokud se počet nezmění" aria-label="Skrýt: ${esc(it.title)}">${icon('x', 14)}<span class="m-only">Skrýt</span></button></span></li>`; };
  return `<section class="card a-todo" data-el="k-vyrizeni" aria-labelledby="h-todo">
    <div class="card-head"><h2 id="h-todo">K vyřízení</h2><span class="meta">${n ? count(n, 'věc', 'věci', 'věcí') : 'nic nečeká'}</span></div>
    ${items.length ? `<ol class="flow">${items.map(row).join('')}</ol>`
      : n || hidden || nevime(o) ? '' : `<div class="empty compact">${artDone()}<h3>Hotovo</h3><p>Výroba i podpora běží bez zásahu.</p></div>`}
    ${nevime(o) ? '<p class="muted small todo-nevime">Párování zásilek a zápisy do Shopify se teď nepodařilo ověřit. Zkusím to znovu.</p>' : ''}
    ${hidden ? `<button type="button" class="btn btn-sm btn-quiet todo-unhide" data-act="todo-unhide">${icon('eye', 14)}Zobrazit skryté (${hidden})</button>` : ''}
    ${refunds(penize)}
  </section>`;
}

// Orders held because of a Shopify refund or cancel: decide each one here (Jakub 8. 12.).
function refunds(list) {
  if (!list.length) return '';
  return `<div class="refunds" data-el="vraceni-penez"><p class="label">Vrácené peníze: rozhodněte</p><ul class="refund-list">${list.map(r => `<li class="refund-row">
      <span class="grow"><b>${esc(r.cislo || '#' + r.id)}</b> <span class="muted small">${r.storno ? 'stornováno v Shopify' : 'vráceny peníze'} · ${count(r.n, 'portrét', 'portréty', 'portrétů')}</span></span>
      <button type="button" class="btn btn-sm" data-act="refund-cancel" data-arg="${esc(r.id)}" data-name="${esc(r.cislo || '')}">${icon('x', 16)}Stornovat</button>
      ${r.storno ? '' : `<button type="button" class="btn btn-sm btn-quiet" data-act="refund-continue" data-arg="${esc(r.id)}" data-name="${esc(r.cislo || '')}">Pokračovat ve výrobě</button>`}</li>`).join('')}</ul></div>`;
}

function focusCard() {
  const s = store.get(), tasks = s.tasks, stav = tasksState();
  const open = tasks.filter(t => !t.done), done = tasks.filter(t => t.done);
  const ordered = [...open.filter(t => t.pinned), ...open.filter(t => !t.pinned)];
  const nf = ui.f.dnesNew || [store.ME];
  const row = t => `<li class="task ${t.done ? 'is-done' : ''} ${t.pinned ? 'is-pinned' : ''} ${ui.f.taskOpen === t.id ? 'is-open' : ''}" data-drag="${t.id}" draggable="${!t.done}" data-el="ukol-${t.id}">
      ${t.done ? '<span class="grip-sp"></span>' : `<button type="button" class="grip" data-act="noop" data-k="grip-${t.id}" data-grip="${t.id}" aria-label="Přesunout úkol ${esc(t.title)} (šipky nahoru a dolů)" title="Přetáhněte nebo použijte šipky">${icon('grip', 16)}</button>`}
      <label class="check"><input type="checkbox" data-change="task-toggle" data-arg="${t.id}" data-k="task-${t.id}" ${t.done ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span class="task-title">${t.pinned && !t.done ? icon('pin', 14) + '<span class="sr">Připnuto: </span>' : ''}${esc(t.title)}</span></label>
      <span class="avs">${t.who.map(w => { const m = store.member(w); return `<span class="av ${m.tone}" title="${esc(m.name)}">${m.name[0]}</span>`; }).join('')}</span>
      <button type="button" class="btn btn-icon btn-sm btn-quiet m-only task-vic" data-act="task-vic" data-arg="${t.id}" data-k="task-vic-${t.id}" aria-expanded="${ui.f.taskOpen === t.id}" aria-label="Další možnosti: ${esc(t.title)}">${icon('more', 18)}</button>
      <span class="task-tools">
        ${t.done ? '' : `<button type="button" class="btn btn-icon btn-sm btn-quiet pin" data-act="task-pin" data-arg="${t.id}" aria-pressed="${t.pinned}" aria-label="${t.pinned ? 'Odepnout' : 'Připnout nahoru'}" title="${t.pinned ? 'Odepnout' : 'Připnout nahoru'}">${icon('pin', 16)}<span class="m-only">${t.pinned ? 'Odepnout' : 'Připnout'}</span></button>`}
        <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="task-remove" data-arg="${t.id}" aria-label="Smazat úkol" title="Smazat">${icon('trash', 16)}<span class="m-only">Smazat</span></button>
      </span>
    </li>`;
  return `<section class="card a-focus" data-el="focus-board" aria-labelledby="h-focus">
    <div class="card-head"><h2 id="h-focus">Týmový focus</h2><span class="meta">${stav === 'nacitam' && !tasks.length ? 'načítám…' : tasks.length ? `${done.length} z${NB}${tasks.length} hotovo` : ''}</span></div>
    ${stav === 'neulozeno' || stav === 'chyba' ? `<div class="note warn" role="status">${icon('alert', 18)}<p>${stav === 'chyba' ? '<b>Úkoly týmu se nepodařilo načíst.</b> Vidíte poslední známý stav, zkouším to znovu.' : '<b>Poslední změna ještě není uložená pro ostatní.</b> Zkouším to znovu, stránku zatím nezavírejte.'}</p></div>` : ''}
    ${tasks.length ? `<div class="progress thin" aria-hidden="true"><span data-css="width:${(done.length / tasks.length) * 100}%"></span></div>` : ''}
    <ul class="tasks" aria-label="Úkoly týmu">${ordered.map(row).join('')}</ul>
    ${open.length || stav === 'nacitam' || stav === 'chyba' ? '' : `<p class="muted small focus-empty">${done.length ? 'Všechno odškrtnuté. Pěkná práce, týme.' : 'Žádný úkol. První přidáte dole.'}</p>`}
    <form class="task-new" data-submit="task-add" data-el="novy-ukol">
      <input class="input" data-k="task-new" name="title" value="${esc(ui.f.taskNew || '')}" placeholder="Přidat úkol…" aria-label="Nový úkol" autocomplete="off" maxlength="80">
      <div class="who" role="group" aria-label="Kdo na úkolu dělá">${store.TEAM.map(m => `<button type="button" class="av-toggle" data-act="task-who" data-arg="${m.id}" aria-pressed="${nf.includes(m.id)}" title="${esc(m.name)}"><span class="av ${m.tone}">${m.name[0]}</span></button>`).join('')}</div>
      <button class="btn btn-icon btn-soft" aria-label="Přidat úkol">${icon('plus', 18)}</button>
    </form>
    ${LIVE && !WRITES ? '<p class="muted tiny">Úkoly se ukládají jen v tomto prohlížeči.</p>' : ''}
    ${done.length ? `<details class="done-list" data-otevreno="taskDoneOpen"${ui.f.taskDoneOpen ? ' open' : ''}><summary>${icon('chevR', 16)}Hotové (${done.length})</summary><ul class="tasks">${done.map(row).join('')}</ul></details>` : ''}
  </section>`;
}


// Karty bez čísla (živý režim je zatím nemá odkud vzít) se neukazují, zbylá jde přes celou šířku.
function kpiCards(o) {
  const d = o.dnes || {}, g = d.gen_24h, all = g ? (g.hotovo || 0) + (g.selhalo || 0) : 0, sama = d.portretu == null && !g;
  return `<a class="card card-link kpi a-kpi ${sama ? 'is-sama' : ''}" href="#/objednavky" data-el="kpi-objednavky">
      <span class="kpi-top"><span class="kpi-ico">${icon('bag')}</span><span class="kpi-label">Zaplacené objednávky dnes</span></span>
      <span class="kpi-value">${num(d.objednavek || 0)}</span><span class="kpi-sub">včera celkem ${num(d.objednavek_vcera || 0)}</span></a>
    ${d.portretu == null ? '' : `<a class="card card-link kpi a-kpi" href="#/styly" data-el="kpi-portrety">
      <span class="kpi-top"><span class="kpi-ico peach">${icon('spark')}</span><span class="kpi-label">Vygenerované portréty dnes</span></span>
      <span class="kpi-value">${num(d.portretu)}</span><span class="kpi-sub">včera celkem ${num(d.portretu_vcera || 0)}</span></a>`}
    ${g ? `<div class="card kpi a-kpi" data-el="kpi-uspesnost">
      <span class="kpi-top"><span class="kpi-ico mint">${icon('pulse')}</span><span class="kpi-label">Úspěšnost generování, 24 h</span></span>
      <span class="kpi-value">${all ? pct(g.hotovo / all * 100) : '—'}</span><span class="kpi-sub">${num(g.selhalo || 0)} selhalo z${NB}${num(all)} · cíl 99,5${NB}%</span></div>` : ''}`;
}

function workCard(o) {
  const w = o.aktivita || []; if (!w.length && o.approx) return ''; // živý režim historii nemá odkud vzít
  return `<section class="card a-ops" data-el="posledni-prace" aria-labelledby="h-work">
    <details class="done-list" data-otevreno="workOpen"${ui.f.workOpen ? ' open' : ''}><summary>${icon('chevR', 16)}<h2 id="h-work">Poslední práce</h2></summary>
    ${w.length ? `<ul class="work">${w.map(a => `<li><span class="muted tiny tnum">${tShort(a.kdy)}</span><span class="grow"><span>${num(a.n)}× ${esc((CO[a.co] || a.co).toLowerCase())}</span><span class="muted tiny"> · </span>${osoba(a.kdo)}</span><span class="badge ${a.typ === 'podpora' ? 'lilac' : 'neutral'}">${a.typ === 'podpora' ? 'Podpora' : 'Výroba'}</span></li>`).join('')}</ul>`
      : '<p class="muted small">Za poslední 4 dny žádná zaznamenaná práce.</p>'}
    </details></section>`;
}

async function refundAct(el, outcome) {
  const name = el.dataset.name || 'Objednávka';
  const ok = await confirm(outcome === 'cancel'
    ? { title: `Stornovat ${name}?`, ok: 'Stornovat', tone: 'danger', el: 'potvrdit-storno', body: '<p>Peníze jsou vrácené, portréty se tisknout nebudou. Položky, které ještě nejsou v tiskárně, se zruší a zmizí z front. Nic se neposílá zákazníkovi ani KvikTisku.</p>' }
    : { title: `Pokračovat ve výrobě ${name}?`, ok: 'Pokračovat', el: 'potvrdit-pokracovat', body: '<p>Použijte při částečném vrácení peněz. Pozastavení se zruší a portréty se vrátí do kontroly nebo přípravy.</p>' });
  if (!ok) return;
  const id = String(el.dataset.arg); vyrizeno.add(id); set({}); // řádek hned zmizí, podruhé na něj nejde ťuknout
  try { const r = await data.refundResolve(id, outcome);
    toast(outcome === 'cancel' ? `${name}: stornováno${r?.already_at_supplier ? `, ale ${r.already_at_supplier} už je v tiskárně` : ''}` : `${name}: pokračuje ve výrobě`, { ico: 'check', ms: 5000 });
  } catch (e) { vyrizeno.delete(id); chyba('Nepovedlo se.', e); }
  reload('overview'); reload('orders'); reload('varka-dnes');
}

// Peníze a grafy: na telefonu sbalené (nenačítají se), volba se pamatuje v zařízení.
const PENIZE = 'atelier.dnes.penize';
// Staré nebo neobnovené číslo musí samo říct, z kdy je (společný pruh nahoře peníze mimo jejich stránku nehlídá).
let stavy = [];
const stavZ = rs => { const t = rs.filter(r => r.data != null && r.okAt && (r.error || Date.now() - r.okAt > 10 * 60e3)).map(r => r.okAt); if (!t.length) return '';
  const od = Math.min(...t); return 'stav z ' + (dShort(od) === dShort(Date.now()) ? new Date(od).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague', hour: 'numeric', minute: '2-digit' }) : tShort(od)); };
function seStavem(html, ...zdroje) {
  const rs = html ? zdroje.map(([k, fn]) => nacti(k, fn)).filter(Boolean) : []; if (rs[0]?.data == null) return html;
  const txt = stavZ(rs); stavy.push({ rs, txt });
  return txt ? html.replace('<span class="meta">', `<span class="stav-z">${esc(txt)}</span>$&`) : html;
}
const FIN = ['finance', 'finance'], KAP = ['capital', 'capitalEntries'], VYP = ['payouts', 'teamPayouts'];
const graf = () => seStavem(profitChart(), FIN);
// Obnova beze změny čísel stránku nepřekreslí, údaj „stav z“ by tak zůstal viset (nebo se neobjevil).
setInterval(() => { if (document.querySelector('.dnes') && !typing() && stavy.some(x => stavZ(x.rs) !== x.txt)) set({}); }, 5000);
const penizeOpen = () => { try { return localStorage.getItem(PENIZE) === '1'; } catch { return !!ui.f.dnesPenize; } };
function penizeCards(cards) {
  if (!tel.matches) return cards();
  const open = penizeOpen(), html = `<button type="button" class="btn btn-soft dnes-penize" data-act="dnes-penize" data-k="dnes-penize" aria-expanded="${open}">${icon('coins', 18)}Peníze a grafy<span class="cap-chev ${open ? 'is-open' : ''}">${icon('chevR', 16)}</span></button>`;
  return html + (open ? cards() + graf() : '');
}

// Pro obrazovku Práce a Firma: stejná data, stejné pojistky, jen jiné zobrazení.
export const skryto = () => { loadIgnored(); return ignored; };
export const horiBezi = busy;
export { horiData, horiMedia, claudeParts, refundy, podpora, focusCard, greet, watch as horiHlidej };

export default {
  title: () => 'Přehled dne',
  render() {
    const res = use('overview', data.overview), o = res.data, n = Date.now(), h = horiData();
    const head = (lede, cls = '') => `<header class="page-head" data-el="hlavicka-dnes"><div class="titles"><h1>Přehled dne</h1><p class="lede ${cls}">${lede}</p></div>
      <div class="actions">${o ? `<span class="muted small stamp">${esc(weekday(n))} ${dateLong(n)} · ${LIVE ? 'data z' : 'ukázková data z'} ${tShort(o.at)}</span>` : ''}<button type="button" class="btn" data-act="dnes-reload" ${res.busy ? 'disabled' : ''}>${icon('refresh', 18)}Obnovit</button></div></header>`;
    // Hoří a úkoly mají vlastní data: ukážou se, i když stav výroby ještě není nebo se nenačetl.
    if (!o) return `<div class="page dnes">${head(res.status === 'error' ? 'Stav výroby se nepodařilo načíst.' : 'Načítám stav výroby a podpory…')}
      <div class="dnes-grid"><div class="a-hori a-top">${urgentCard(h)}${adresaDnes()}</div><div class="a-prace">${res.status === 'error' ? `<section class="card">${empty({ art: artSearch(), title: 'Výroba a podpora nejdou načíst', text: duvod(res.error), action: '<button type="button" class="btn" data-act="dnes-reload">Zkusit znovu</button>' })}</section>` : '<div class="skeleton sk-block" aria-hidden="true"></div>'}</div><div class="a-side">${focusCard()}</div></div></div>`;
    for (const id of vyrizeno) if (!(o.refundy || []).some(r => String(r.id) === id)) vyrizeno.delete(id);
    stavy = [];
    const q = o.vyroba?.awaiting_qc || 0, v = varka(), sup = { ...podpora(o, res.at), tiskChyby: data.mgeOverview ? (use('mge-overview', () => data.mgeOverview(21)).data?.orders || []).filter(keKontrole).length : 0 }, todo = attention(o, sup).filter(a => a.key !== 'kontrola'), adr = adresaDnes();
    const msgs = todo.find(t => t.key === 'zpravy')?.sig || 0, tisk = todo.find(t => t.key === 'tisk')?.sig || 0;
    const klid = !q && !v?.ceka && !todo.length && !nevime(o) && !h.rows.length && !refundy(o).length && !adr && !h.nacitam && !h.selhalo;
    // Telefon: co čeká, na jeden pohled a jedno ťuknutí. Na počítači jsou stejná čísla v levém menu.
    const pocty = [['#/varka', 'Kontrola', q], ['#/inbox', 'Zprávy', msgs], ['#/objednavky/s/ready_to_print', 'K tisku', tisk]].filter(x => x[2]);
    const lede = `${greet(new Date(n).getHours())}. ${msgs ? `<b>${count(msgs, 'konverzace čeká', 'konverzace čekají', 'konverzací čeká')}</b> na odpověď.` : klid ? 'Všechno je vyřízené.' : ''}`;
    return `<div class="page dnes">${head(lede, pocty.length ? 'm-hide' : '')}
      ${pocty.length ? `<nav class="dnes-pocty m-only" aria-label="Co čeká">${pocty.map(([href, l, c]) => `<a class="chip" href="${href}"><span>${l}</span><b class="tnum">${num(c)}</b></a>`).join('')}</nav>` : ''}
      ${res.error ? `<div class="note warn" role="alert">${icon('alert', 18)}<p><b>Obnovení se nepovedlo.</b> ${esc(duvod(res.error))} Zobrazuji stav z ${tShort(o.at)}.</p></div>` : ''}
      <div class="dnes-grid"><div class="a-hori a-top">${urgentCard(h)}${adr}</div>
        <div class="a-prace">${heroCard(o, v)}${todoCard(o, todo)}${kpiCards(o)}</div>
        <div class="a-side">${focusCard()}${penizeCards(() => seStavem(projectCard(), FIN, KAP) + seStavem(capitalCard(), KAP) + seStavem(payoutsCard(), VYP))}</div>${tel.matches ? '' : graf()}${workCard(o)}</div>
    </div>`;
  },
  act: {
    ...adresaAct,
    'dnes-reload': () => { for (const k of ['overview', 'varka-dnes', 'orders', 'inbox', 'mge-overview', 'addr-todos', 'gls-mails', 'gls-urgent', 'hori-tags', ...(stavy.some(x => x.txt) ? ['finance', 'capital', 'payouts'] : [])]) reload(k); },
    'dnes-penize': () => { const o = !penizeOpen(); ui.f.dnesPenize = o; try { localStorage.setItem(PENIZE, o ? '1' : '0'); } catch { /* soukromý režim: jen do zavření */ } set({}); },
    'hori-vse': () => { ui.f.horiAll = !ui.f.horiAll; set({}); },
    'hori-new': () => { ui.f.horiNew = true; set({}); setTimeout(() => document.querySelector('.hori-new [name=order]')?.focus(), 30); },
    'todo-vic': el => { ui.f.todoOpen = ui.f.todoOpen === el.dataset.arg ? null : el.dataset.arg; set({}); },
    'task-vic': el => { ui.f.taskOpen = ui.f.taskOpen === el.dataset.arg ? null : el.dataset.arg; set({}); },
    'hori-row': el => { ui.f.horiRow = ui.f.horiRow === el.dataset.arg ? null : el.dataset.arg; ui.f.horiTag = null; set({}); },
    'hori-use': async el => {
      // Text od Claude se jen předvyplní do odpovědi ve Zprávách; odešle ho až člověk tlačítkem „Schválit a odeslat“.
      const id = el.dataset.arg, key = el.dataset.key; if (pouziva) return;
      pouziva = key; set({});
      try {
        const reply = claudeParts((await data.horiTags())[key]?.reply).reply;
        const msg = await data.message(id), draft = (msg?.koncepty || []).find(k => k.stav === 'pending' && k.id);
        if (!draft || !reply) return toast('K mailu není koncept k odeslání. Otevřete mail a napište odpověď.', { tone: 'warn', ico: 'alert', ms: 7000 });
        const psano = kept(draft.id), mam = psano?.body || '';
        if (mam.trim() && mam.trim() !== reply && !await confirm({ title: 'Přepsat rozepsanou odpověď?', body: '<p>Ve Zprávách už máte k tomuhle mailu rozepsaný vlastní text. Návrh od Clauda ho nahradí.</p>', ok: 'Přepsat', el: 'prepsat-odpoved' })) return;
        keep(draft.id, { subject: psano?.subject, body: reply, files: psano?.files || draft.soubory_odpovedi }, id);
        delete ui.f.inEdit?.[draft.id];
        location.hash = '#/inbox/' + id;
      } catch (e) { chyba('Odpověď se nepodařilo připravit.', e); }
      finally { pouziva = null; set({}); }
    },
    'hori-zoom': el => lightbox(el.dataset.url, el.dataset.label),
    'hori-open': el => { ui.f.horiTag = ui.f.horiTag === el.dataset.arg ? null : el.dataset.arg; set({}); },
    'hori-ask': el => askClaude(el.dataset.arg),
    'hori-who': async el => {
      if (!WRITES || !data.horiTag) return;
      const key = el.dataset.arg, id = el.dataset.who;
      try {
        const cur = (await data.horiTags())[key]?.who || [];
        if (id === CLAUDE && !cur.includes(id) && data.horiRun) return askClaude(key);
        await data.horiTag(key, cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]);
      } catch (e) { chyba('Označení se neuložilo.', e); }
      reload('hori-tags');
    },
    'hori-mail-done': el => { const id = el.dataset.arg, m = (peek('gls-mails') || []).find(x => String(x.id) === id); if (!data.horiDone) return;
      return odskrtni(el, 'm:' + id, async () => {
        try { await data.horiDone('m:' + id); if (m) hotoveMaily().push(m); toast('Vyřešeno. Vrátit to jde v Hoří pod „Hotové“.', { ico: 'check' }); reload('gls-mails'); return true; }
        catch (e) { chyba('Odškrtnutí se neuložilo.', e); return false; } }); },
    'hori-mail-undo': async el => { const id = el.dataset.arg;
      try { await data.horiDone('m:' + id, false); ui.f.horiMailDone = hotoveMaily().filter(m => String(m.id) !== id); skryte.delete('m:' + id); toast('Vráceno do Hoří'); }
      catch (e) { el.checked = true; chyba('Vrácení se neuložilo.', e); }
      reload('gls-mails'); },
    'hori-done': el => odskrtni(el, 'u:' + el.dataset.arg, () => horiSave([el.dataset.arg, null, null, true], 'Vyřešeno. Vrátit to jde v Hoří pod „Hotové“.')),
    'hori-add': async form => {
      const order = form.order.value.trim(), note = form.note.value.trim();
      if (!order) { form.order.focus(); return toast('Doplňte číslo objednávky.', { tone: 'warn', ico: 'alert' }); }
      if (pridavam) return; // dvojklik nesmí zapsat dva řádky
      pridavam = true; set({});
      const ok = await horiSave([null, order, note, null], 'Přidáno');
      pridavam = false; if (ok) { ui.f.horiOrder = ui.f.horiNote = ''; ui.f.horiNew = false; } set({}); if (ok?.id) ukaz(ok.id);
    },
    'hori-note': async el => { const id = el.dataset.arg, text = el.value;
      if (await horiSave([id, null, text, null], 'Poznámka uložena')) { if (horiNote()[id] === text) delete horiNote()[id]; }
      else { horiNote()[id] = text; set({}); } }, // text zůstane v poli, jde uložit znovu
    'hori-undo': async el => { if (await horiSave([el.dataset.arg, null, null, false], 'Vráceno do Hoří')) skryte.delete('u:' + el.dataset.arg); else el.checked = true; },
    'hori-del': async el => {
      if (!await confirm({ title: `Smazat ${el.dataset.name}?`, body: 'Zmizí pro celý tým. Pokud je jen vyřízené, stačí odškrtnout.', ok: 'Smazat', tone: 'danger' })) return;
      horiSave([el.dataset.arg, null, null, null, true], 'Smazáno');
    },
    discuss: el => discuss(el.dataset.arg),
    'task-pin': el => { const t = store.get().tasks.find(x => x.id === el.dataset.arg); if (!t) return; ui.f.taskOpen = null; store.actions.pinTask(t.id); toast(t.pinned ? 'Úkol připnut nahoru' : 'Úkol odepnut', { undo: true, ico: 'pin', ms: 3500 }); },
    'task-remove': el => { store.actions.removeTask(el.dataset.arg); toast('Úkol smazán', { undo: true, ico: 'trash' }); },
    'task-who': el => { const cur = ui.f.dnesNew || [store.ME], id = el.dataset.arg; const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]; ui.f.dnesNew = next.length ? next : cur; set({}); },
    'task-add': form => {
      const v = form.title.value.trim(); if (!v) { form.title.focus(); return; }
      ui.f.taskNew = ''; form.title.value = '';
      store.actions.addTask(v, ui.f.dnesNew || [store.ME]); toast('Úkol přidán do focusu', { undo: true, ico: 'plus', ms: 3500 });
    },
    'task-toggle': el => { const t = store.get().tasks.find(x => x.id === el.dataset.arg); if (!t) return; store.actions.toggleTask(t.id); if (!t.done) return; toast('Hotovo: ' + t.title, { undo: true }); },
    ...capitalAct,
    ...payoutAct,
    ...profitAct,
    'todo-ignore': el => { const sig = el.dataset.sig; ignored[el.dataset.arg] = /^\d+$/.test(sig) ? Number(sig) : sig; ui.f.todoOpen = null; saveIgnored(); set({}); toast('Skryto, dokud se počet nezmění', { undo: false, ico: 'eye' }); },
    'todo-unhide': () => { ignored = {}; saveIgnored(); set({}); },
    noop: () => {},
    'refund-cancel': el => refundAct(el, 'cancel'),
    'refund-continue': el => refundAct(el, 'continue'),
  },
  shared: ['discuss'],
  keys(e) {
    const g = e.target.closest?.('[data-grip]');
    if (g && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const tasks = store.get().tasks, open = tasks.filter(t => !t.done), view = [...open.filter(t => t.pinned), ...open.filter(t => !t.pinned)];
      const i = view.findIndex(t => t.id === g.dataset.grip), j = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (j < 0 || j >= view.length || view[j].pinned !== view[i].pinned) return;
      store.actions.moveTask(view[i].id, tasks.indexOf(view[j]));
    }
  },
};
