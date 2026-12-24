// Dnes: what to do now, on live data. The hero is the control queue, next to it the team focus board,
// then everything else that needs a person (each row can be discussed with Tužka), three numbers and the latest work.
import * as store from '../store.js';
import { ui, set, toast, empty, confirm } from '../ui.js';
import { esc, num, count, pct, ago, weekday, dateLong, NB } from '../format.js';
import { osoba } from '../ucet.js';
import { icon } from '../icons.js';
import { artPrinted, artDone, artSearch } from '../art.js';
import { data, mode } from '../data/index.js';
import { use, reload } from '../remote.js';
import { LIVE, OLD_ADMIN_URL, WRITES } from '../config.js';
import { attention, tShort, dShort, age, hoursBetween, CO } from '../live.js';
import { discuss } from '../tuzka.js';
import { capitalCard, capitalAct } from './capital.js';
// Half-typed task title survives re-renders (assignee click, data refresh).
document.addEventListener('input', e => { if (e.target.matches?.('.task-new [name=title]')) ui.f.taskNew = e.target.value; });
import { projectCard, payoutsCard, payoutAct } from './project.js';
import { profitChart, profitAct } from './zisk-graf.js';
import { lightbox } from './objednavky.js';
import { printCell, OUTCOME } from './gls.js';
import { adresaDnes, adresaAct } from '../adresa-stav.js';
import { waitingCount } from './inbox.js';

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
  const fail = why => { delete busy()[key]; toast('Claude se nespustil (' + why + ')', { tone: 'warn', ico: 'alert', ms: 7000 }); set({}); };
  try {
    const cur = (await data.horiTags())[key]?.who || [];
    if (!cur.includes(CLAUDE)) { await data.horiTag(key, [...cur, CLAUDE]); reload('hori-tags'); }
    const r = await data.horiRun(key);
    // NOTHING_TO_DO = už běží z dřívějška, jen počkáme na výsledek.
    if (!r?.started && r?.reason !== 'NOTHING_TO_DO') return fail(r?.reason || 'chyba');
  } catch (e) { fail(e?.message || 'chyba'); }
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
// Jedna položka = jeden řádek; po ťuknutí se rozbalí.
function horiRow({ key, check, title, meta, summary, link, mailId, order, edit }, tags, team) {
  const t = tags[key] || {}, open = ui.f.horiRow === key, c = t.reply ? claudeParts(t.reply) : null, forClaude = (t.who || []).includes(CLAUDE);
  const at = !c && busy()[key], canAsk = !c && !at && WRITES && !!data.horiRun;
  const state = c ? '<span class="hori-state is-ready">Návrh</span>' : forClaude && !canAsk && !at ? '<span class="hori-state">Čeká</span>' : '';
  return `<li>${check}<button type="button" class="hori-main" data-act="hori-row" data-arg="${esc(key)}" aria-expanded="${open}">
      <span class="hori-text"><b>${esc(title)}</b><span class="muted small">${meta.filter(Boolean).map(esc).join(' · ')}</span></span>${state}<span class="hori-chev">${icon('chevR', 16)}</span></button>
    ${canAsk ? `<button type="button" class="hori-ask" data-act="hori-ask" data-arg="${esc(key)}" aria-label="Zadat Claudovi: ${esc(title)}">${icon('spark', 14)}Claude</button>` : ''}
    ${at ? `<div class="hori-run" role="status"><span class="small muted">Claude píše návrh…</span><span class="hori-bar"><i data-busy="${esc(key)}"></i></span></div>` : ''}
    ${open ? `<div class="hori-body">
      ${c ? `<div class="hori-claude"><b>${esc(c.todo)}</b>${c.why ? `<p>${esc(c.why)}</p>` : ''}${c.reply ? `<p class="hori-quote">${esc(c.reply)}</p>` : ''}
          ${c.reply && mailId && WRITES ? `<button type="button" class="btn btn-primary" data-act="hori-use" data-arg="${esc(mailId)}" data-key="${esc(key)}">Použít odpověď${icon('arrowR', 16)}</button>` : ''}</div>`
        : summary && !edit ? `<p class="hori-sum">${esc(summary)}</p>` : ''}
      ${edit || ''}
      ${horiMedia(mailId, order)}
      ${tagger(key, t, team)}
      ${link ? `<a class="btn btn-sm btn-quiet hori-link" href="${link.href}">${esc(link.label)}${icon('arrowR', 16)}</a>` : ''}
    </div>` : ''}</li>`;
}
function urgentCard() {
  const tags = (data.horiTags ? use('hori-tags', () => data.horiTags()).data : null) || {};
  const team = ((data.profileGet ? use('team', () => data.profileGet()).data : null)?.team || []).map(m => ({ email: m.email, name: m.email === CLAUDE ? 'Claude' : String(m.name || m.email).split(' ')[0] }));
  const mails = (data.urgentMails ? use('gls-mails', () => data.urgentMails()).data : null) || [];
  const every = (data.urgentList ? use('gls-urgent', () => data.urgentList()).data : null) || [];
  const list = every.filter(u => !u.done), done = every.filter(u => u.done);
  if (!data.urgentList && !mails.length) return '';
  const n = mails.length + list.length;
  const box = (change, arg, k) => `<label class="check" title="Vyřešeno"><input type="checkbox" data-change="${change}" data-arg="${esc(arg)}" data-k="${k}-${esc(arg)}"><span class="box">${icon('check', 14)}</span><span class="sr">Vyřešeno</span></label>`;
  const mail = m => horiRow({ key: 'm:' + m.id, check: box('hori-mail-done', m.id, 'horim'), title: m.todo, meta: [m.order_name, m.name || m.email, ago(Date.parse(m.at))], summary: m.summary, mailId: m.id, order: m.order_name, link: { href: '#/inbox/' + esc(m.id), label: 'Otevřít mail' } }, tags, team);
  // Poznámka, stav tisku a smazání (dřív GLS → Urgentní).
  const edit = u => WRITES && data.urgentSave ? `<textarea class="input hori-note" rows="2" data-change="hori-note" data-arg="${u.id}" data-k="hori-note-${u.id}" maxlength="2000" aria-label="Poznámka">${esc(u.note)}</textarea>
    <div class="hori-tools">${printCell(u)}<button type="button" class="btn btn-sm btn-quiet" data-act="hori-del" data-arg="${u.id}" data-name="${esc(u.order_name)}">${icon('trash', 16)}Smazat</button></div>` : '';
  const item = u => horiRow({ key: 'u:' + u.id, check: box('hori-done', u.id, 'hori'), title: u.note || 'Urgentní objednávka', meta: [u.order_name.startsWith('GLS') ? '' : u.order_name, u.gls_number && 'GLS ' + u.gls_number, OUTCOME[u.outcome]], summary: u.note, order: u.order_name.startsWith('GLS') ? '' : u.order_name, edit: edit(u) }, tags, team);
  const doneList = done.length ? `<details class="done-list"${ui.f.horiDoneOpen ? ' open' : ''}><summary data-act="hori-done-toggle">${icon('chevR', 16)}Hotové (${done.length})</summary><ul class="hori-old">${done.map(u => `<li><label class="check"><input type="checkbox" checked data-change="hori-undo" data-arg="${u.id}" data-k="hori-undo-${u.id}"><span class="box">${icon('check', 14)}</span><span class="trunc">${esc(u.order_name)} · ${esc(u.note)}</span></label></li>`).join('')}</ul></details>` : '';
  return `<section class="card a-hori ${n ? 'is-hot' : ''}" data-el="hori" aria-labelledby="h-hori">
    <div class="card-head"><h2 id="h-hori">Hoří</h2><span class="meta">${n ? count(n, 'věc', 'věci', 'věcí') : 'nic nehoří'}</span></div>
    ${n ? `<ul class="hori">${mails.map(mail).join('')}${list.map(item).join('')}</ul>` : ''}
    ${doneList}
    <div class="hori-foot">${WRITES && data.urgentSave ? `<form class="hori-new" data-submit="hori-add">
      <input class="input hori-num" name="order" data-k="hori-order" value="${esc(ui.f.horiOrder || '')}" placeholder="Číslo" aria-label="Číslo objednávky" autocomplete="off" maxlength="40">
      <input class="input grow" name="note" data-k="hori-note" value="${esc(ui.f.horiNote || '')}" placeholder="Co je potřeba" aria-label="Co je potřeba" autocomplete="off" maxlength="2000">
      <button class="btn btn-icon btn-soft" aria-label="Přidat do Hoří">${icon('plus', 18)}</button></form>` : ''}
      <a class="btn btn-sm btn-quiet" href="#/gls" data-act="hori-all">Zásilky${icon('arrowR', 16)}</a></div>
  </section>`;
}
document.addEventListener('input', e => { if (e.target.matches?.('.hori-new [name=order]')) ui.f.horiOrder = e.target.value; if (e.target.matches?.('.hori-new [name=note]')) ui.f.horiNote = e.target.value; });

async function horiSave(args, ok) {
  try { await data.urgentSave(...args); toast(ok); reload('gls-urgent'); return true; }
  catch (e) { toast(e?.message || 'Uložení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); reload('gls-urgent'); return false; }
}

const greet = h => (h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer');

function heroCard(o) {
  const n = o.vyroba?.awaiting_qc || 0, days = o.qc_po_dnech || [], max = Math.max(1, ...days.map(d => d.n));
  if (!n) return `<section class="card hero is-calm a-batch" data-el="fronta-kontroly" aria-labelledby="h-batch">
      <div class="hero-copy">
        <h2 id="h-batch">Nic nečeká na kontrolu</h2>
        <p class="hero-sub">Poslední předání tiskárně ${tShort(o.posledni_predani)}. Nové objednávky se tu objeví po přípravě tiskového souboru.</p>
        <div class="hero-actions"><a class="btn btn-lg btn-soft" href="#/objednavky/s/submitted">${icon('printer', 18)}Zobrazit v${NB}tiskárně</a></div></div>
      <div class="hero-art">${artDone()}</div></section>`;
  const late = hoursBetween(o.qc_nejstarsi, o.at) > 48;
  return `<section class="card hero a-batch" data-el="fronta-kontroly" aria-labelledby="h-batch">
    <div class="hero-copy">
      <h2 id="h-batch">${count(n, 'portrét čeká', 'portréty čekají', 'portrétů čeká')} na kontrolu</h2>
      <p class="hero-sub">Nejstarší čeká od ${tShort(o.qc_nejstarsi)}${late ? `, už ${age(o.qc_nejstarsi, o.at)}` : ''}. ${o.posledni_predani ? `Poslední předání tiskárně ${tShort(o.posledni_predani)}.` : ''}</p>
      <div class="hero-actions">
        ${WRITES ? `<a class="btn btn-lg btn-primary" href="#/varka" data-el="zkontrolovat" data-k="cta-batch">Zkontrolovat várku${icon('arrowR', 18)}</a>
          <a class="btn btn-lg btn-soft" href="#/objednavky/s/awaiting_qc">Zobrazit v${NB}objednávkách</a>`
        : `<a class="btn btn-lg btn-primary" href="#/objednavky/s/awaiting_qc" data-el="zobrazit-frontu" data-k="cta-batch">Zobrazit frontu${icon('arrowR', 18)}</a>
          <a class="btn btn-lg btn-soft" href="${OLD_ADMIN_URL}/#/orders" target="_blank" rel="noopener">Schvalovat v současném adminu</a>`}
      </div>
    </div>
    <div class="qc-days" role="img" aria-label="Čekající portréty podle dne objednání" data-el="fronta-po-dnech">${days.map(d => `<span class="qc-day"><b>${num(d.n)}</b><i data-css="height:${Math.max(4, Math.round(d.n / max * 72))}px"></i><small>${dShort(d.den + 'T12:00:00Z')}</small></span>`).join('')}</div>
  </section>`;
}

// "Skrýt" per person (admin_user_prefs atelier.dnes.ignored = { kind: title }): the row stays hidden while its text
// (with the count) is the same; when the count changes it comes back. Jakub 10. 12.
const IGN_KEY = 'atelier.dnes.ignored';
let ignored = null, ignWho = null; // ignWho = account the cache belongs to
const who = () => { try { return JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.id || ''; } catch { return ''; } };
addEventListener('nk:signout', () => { ignored = null; ignWho = null; });
const ignKind = it => it.href + '|' + it.ico + '|' + (it.href.includes('blocked') ? it.sub : '');
function loadIgnored() { const me = who(); if (ignored && ignWho === me) return; ignored = {}; ignWho = me; const mine = ignored; if (data.prefGet) data.prefGet(IGN_KEY).then(v => { if (ignored === mine && ignWho === who() && v && typeof v === 'object') { ignored = v; set({}); } }).catch(() => {}); }
function saveIgnored() { if (data.prefSet && WRITES && ignWho && ignWho === who()) data.prefSet(IGN_KEY, ignored).catch(() => toast('Skrytí se neuložilo.', { tone: 'warn', ico: 'alert' })); }

function todoCard(o) {
  loadIgnored();
  const all = attention(o).filter(a => !a.href.endsWith('awaiting_qc')), items = all.filter(it => ignored[ignKind(it)] !== it.title), hidden = all.length - items.length;
  return `<section class="card a-todo" data-el="k-vyrizeni" aria-labelledby="h-todo">
    <div class="card-head"><h2 id="h-todo">K vyřízení</h2><span class="meta">${items.length ? count(items.length, 'věc', 'věci', 'věcí') : 'nic nečeká'}</span></div>
    ${items.length ? `<ol class="flow">${items.map((it, i) => `<li class="flow-li"><a class="flow-row" href="${it.href}" data-el="ukol-${i}">
        <span class="flow-ico ${it.sev}">${icon(it.ico, 18)}</span>
        <span class="grow"><span class="flow-title">${esc(it.title)}</span>${/^[A-Z0-9_]+$/.test(it.sub || '') ? '' : `<span class="flow-meta">${esc(it.sub)}</span>`}</span></a>
        ${it.ask ? `<button type="button" class="btn btn-sm btn-soft" data-act="discuss" data-arg="${esc(it.ask)}" title="Probrat s Tužkou">${icon('spark', 16)}Probrat</button>` : ''}
        <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="todo-ignore" data-arg="${esc(ignKind(it))}" data-title="${esc(it.title)}" title="Skrýt, dokud se počet nezmění" aria-label="Skrýt: ${esc(it.title)}">${icon('x', 14)}</button></li>`).join('')}</ol>`
      : `<div class="empty compact">${artDone()}<h3>Hotovo</h3><p>Výroba i podpora běží bez zásahu.</p></div>`}
    ${hidden ? `<button type="button" class="btn btn-sm btn-quiet todo-unhide" data-act="todo-unhide">${icon('eye', 14)}Zobrazit skryté (${hidden})</button>` : ''}
    ${refunds(o)}
  </section>`;
}

// Orders held because of a Shopify refund or cancel: decide each one here (Jakub 8. 12.).
function refunds(o) {
  const list = o.refundy || []; if (!list.length || !WRITES || !data.refundResolve) return '';
  return `<div class="refunds" data-el="vraceni-penez"><p class="label">Vrácené peníze: rozhodněte</p><ul class="refund-list">${list.map(r => `<li class="refund-row">
      <span class="grow"><b>${esc(r.cislo || '#' + r.id)}</b> <span class="muted small">${r.storno ? 'stornováno v Shopify' : 'vráceny peníze'} · ${count(r.n, 'portrét', 'portréty', 'portrétů')}</span></span>
      <button type="button" class="btn btn-sm" data-act="refund-cancel" data-arg="${esc(r.id)}" data-name="${esc(r.cislo || '')}">${icon('x', 16)}Stornovat</button>
      ${r.storno ? '' : `<button type="button" class="btn btn-sm btn-quiet" data-act="refund-continue" data-arg="${esc(r.id)}" data-name="${esc(r.cislo || '')}">Pokračovat ve výrobě</button>`}</li>`).join('')}</ul></div>`;
}

function focusCard() {
  const s = store.get(), tasks = s.tasks;
  const open = tasks.filter(t => !t.done), done = tasks.filter(t => t.done);
  const ordered = [...open.filter(t => t.pinned), ...open.filter(t => !t.pinned)];
  const nf = ui.f.dnesNew || [store.ME];
  const row = t => `<li class="task ${t.done ? 'is-done' : ''} ${t.pinned ? 'is-pinned' : ''}" data-drag="${t.id}" draggable="${!t.done}" data-el="ukol-${t.id}">
      ${t.done ? '<span class="grip-sp"></span>' : `<button type="button" class="grip" data-act="noop" data-k="grip-${t.id}" data-grip="${t.id}" aria-label="Přesunout úkol ${esc(t.title)} (šipky nahoru a dolů)" title="Přetáhněte nebo použijte šipky">${icon('grip', 16)}</button>`}
      <label class="check"><input type="checkbox" data-change="task-toggle" data-arg="${t.id}" data-k="task-${t.id}" ${t.done ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span class="task-title">${t.pinned && !t.done ? icon('pin', 14) + '<span class="sr">Připnuto: </span>' : ''}${esc(t.title)}</span></label>
      <span class="avs">${t.who.map(w => { const m = store.member(w); return `<span class="av ${m.tone}" title="${esc(m.name)}">${m.name[0]}</span>`; }).join('')}</span>
      <span class="task-tools">
        ${t.done ? '' : `<button type="button" class="btn btn-icon btn-sm btn-quiet pin" data-act="task-pin" data-arg="${t.id}" aria-pressed="${t.pinned}" aria-label="${t.pinned ? 'Odepnout' : 'Připnout nahoru'}" title="${t.pinned ? 'Odepnout' : 'Připnout nahoru'}">${icon('pin', 16)}</button>`}
        <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="task-remove" data-arg="${t.id}" aria-label="Smazat úkol" title="Smazat">${icon('trash', 16)}</button>
      </span>
    </li>`;
  return `<section class="card a-focus" data-el="focus-board" aria-labelledby="h-focus">
    <div class="card-head"><h2 id="h-focus">Týmový focus</h2><span class="meta">${done.length} z${NB}${tasks.length} hotovo</span></div>
    <div class="progress thin" aria-hidden="true"><span data-css="width:${tasks.length ? (done.length / tasks.length) * 100 : 0}%"></span></div>
    <ul class="tasks" aria-label="Úkoly týmu">${ordered.map(row).join('')}</ul>
    ${!open.length ? '<p class="muted small focus-empty">Všechno odškrtnuté. Pěkná práce, týme.</p>' : ''}
    <form class="task-new" data-submit="task-add" data-el="novy-ukol">
      <input class="input" data-k="task-new" name="title" value="${esc(ui.f.taskNew || '')}" placeholder="Přidat úkol…" aria-label="Nový úkol" autocomplete="off" maxlength="80">
      <div class="who" role="group" aria-label="Kdo na úkolu dělá">${store.TEAM.map(m => `<button type="button" class="av-toggle" data-act="task-who" data-arg="${m.id}" aria-pressed="${nf.includes(m.id)}" title="${esc(m.name)}"><span class="av ${m.tone}">${m.name[0]}</span></button>`).join('')}</div>
      <button class="btn btn-icon btn-soft" aria-label="Přidat úkol">${icon('plus', 18)}</button>
    </form>
    ${LIVE && !WRITES ? '<p class="muted tiny">Úkoly se ukládají jen v tomto prohlížeči.</p>' : ''}
    ${done.length ? `<details class="done-list"><summary>${icon('chevR', 16)}Hotové (${done.length})</summary><ul class="tasks">${done.map(row).join('')}</ul></details>` : ''}
  </section>`;
}


function kpiCards(o) {
  const d = o.dnes || {}, g = d.gen_24h || {}, noGen = !d.gen_24h, all = (g.hotovo || 0) + (g.selhalo || 0), ok = all ? g.hotovo / all * 100 : null;
  return `<a class="card card-link kpi a-kpi" href="#/objednavky" data-el="kpi-objednavky">
      <span class="kpi-top"><span class="kpi-ico">${icon('bag')}</span><span class="kpi-label">Zaplacené objednávky dnes</span></span>
      <span class="kpi-value">${num(d.objednavek || 0)}</span><span class="kpi-sub">včera celkem ${num(d.objednavek_vcera || 0)}</span></a>
    <a class="card card-link kpi a-kpi" href="#/styly" data-el="kpi-portrety">
      <span class="kpi-top"><span class="kpi-ico peach">${icon('spark')}</span><span class="kpi-label">Vygenerované portréty dnes</span></span>
      <span class="kpi-value">${d.portretu == null ? '—' : num(d.portretu)}</span><span class="kpi-sub">${d.portretu == null ? 'po přihlášení zatím nedostupné' : 'včera celkem ' + num(d.portretu_vcera || 0)}</span></a>
    <div class="card kpi a-kpi" data-el="kpi-uspesnost">
      <span class="kpi-top"><span class="kpi-ico mint">${icon('pulse')}</span><span class="kpi-label">Úspěšnost generování, 24 h</span></span>
      <span class="kpi-value">${ok == null ? '—' : pct(ok)}</span><span class="kpi-sub">${noGen ? 'po přihlášení zatím nedostupné' : `${num(g.selhalo || 0)} selhalo z${NB}${num(all)} · cíl 99,5${NB}%`}</span></div>`;
}

function workCard(o) {
  const w = o.aktivita || [];
  return `<section class="card a-ops" data-el="posledni-prace" aria-labelledby="h-work">
    <details class="done-list"${ui.f.workOpen ? ' open' : ''}><summary data-act="work-toggle">${icon('chevR', 16)}<h2 id="h-work">Poslední práce</h2></summary>
    ${w.length ? `<ul class="work">${w.map(a => `<li><span class="muted tiny tnum">${tShort(a.kdy)}</span><span class="grow"><span>${num(a.n)}× ${esc((CO[a.co] || a.co).toLowerCase())}</span><span class="muted tiny"> · </span>${osoba(a.kdo)}</span><span class="badge ${a.typ === 'podpora' ? 'lilac' : 'neutral'}">${a.typ === 'podpora' ? 'Podpora' : 'Výroba'}</span></li>`).join('')}</ul>`
      : `<p class="muted small">${o.approx ? 'Historie práce zatím jde vidět jen v artifactu Ateliér.' : 'Za poslední 4 dny žádná zaznamenaná práce.'}</p>`}
    </details></section>`;
}

async function refundAct(el, outcome) {
  const name = el.dataset.name || 'Objednávka';
  const ok = await confirm(outcome === 'cancel'
    ? { title: `Stornovat ${name}?`, ok: 'Stornovat', tone: 'danger', el: 'potvrdit-storno', body: '<p>Peníze jsou vrácené, portréty se tisknout nebudou. Položky, které ještě nejsou v tiskárně, se zruší a zmizí z front. Nic se neposílá zákazníkovi ani KvikTisku.</p>' }
    : { title: `Pokračovat ve výrobě ${name}?`, ok: 'Pokračovat', el: 'potvrdit-pokracovat', body: '<p>Použijte při částečném vrácení peněz. Pozastavení se zruší a portréty se vrátí do kontroly nebo přípravy.</p>' });
  if (!ok) return;
  try { const r = await data.refundResolve(el.dataset.arg, outcome);
    toast(outcome === 'cancel' ? `${name}: stornováno${r?.already_at_supplier ? `, ale ${r.already_at_supplier} už je v tiskárně` : ''}` : `${name}: pokračuje ve výrobě`, { ico: 'check', ms: 5000 });
    reload('overview'); reload('orders'); }
  catch (e) { toast(e.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
}

export default {
  title: () => 'Dnes',
  render() {
    const res = use('overview', data.overview), o = res.data, n = Date.now();
    const head = lede => `<header class="page-head" data-el="hlavicka-dnes"><div class="titles"><h1>Dnes</h1><p class="lede">${lede}</p></div>
      <div class="actions">${o ? `<span class="muted small stamp">${esc(weekday(n))} ${dateLong(n)} · ${LIVE ? 'data z' : 'ukázková data z'} ${tShort(o.at)}</span>` : ''}<button type="button" class="btn" data-act="dnes-reload" ${res.busy ? 'disabled' : ''}>${icon('refresh', 18)}Obnovit</button></div></header>`;
    if (!o) return `<div class="page dnes">${head(res.status === 'error' ? 'Data se nepodařilo načíst.' : 'Načítám stav výroby a podpory…')}
      ${res.status === 'error' ? `<section class="card">${empty({ art: artSearch(), title: 'Data nejsou k dispozici', text: res.error?.message || '', action: '<button type="button" class="btn" data-act="dnes-reload">Zkusit znovu</button>' })}</section>` : ''}</div>`;
    // The control queue count lives in the hero card right below, so the lede only says what the hero doesn't (Impeccable: no duplicated numbers).
    const q = o.vyroba?.awaiting_qc || 0, msgs = waitingCount() ?? ((o.podpora?.awaiting_approval || 0) + (o.podpora?.needs_review || 0));
    const late = o.bez_gls?.starsi_5_dni || 0;
    const lede = `${greet(new Date(n).getHours())}. ${msgs ? `<b>${count(msgs, 'konverzace čeká', 'konverzace čekají', 'konverzací čeká')}</b> v${NB}podpoře.` : q ? '' : 'Všechno je vyřízené.'}${late ? ` <span class="lede-warn">${icon('alert', 16)}${count(late, 'objednávka', 'objednávky', 'objednávek')} bez čísla GLS déle než ${o.approx ? 'týden' : '5' + NB + 'dní'}.</span>` : ''}`;
    return `<div class="page dnes">${head(lede)}
      ${res.error ? `<div class="note warn">${icon('alert', 18)}<p><b>Obnovení se nepovedlo:</b> ${esc(res.error.message)} Zobrazuji poslední načtený stav.</p></div>` : ''}
      <div class="dnes-grid"><div class="a-hori a-top">${urgentCard()}${adresaDnes()}</div>${heroCard(o)}${todoCard(o)}<div class="a-side">${focusCard()}${projectCard()}${capitalCard()}${payoutsCard()}</div>${kpiCards(o)}${profitChart()}${workCard(o)}</div>
    </div>`;
  },
  act: {
    ...adresaAct,
    'dnes-reload': () => { reload('overview'); reload('addr-todos'); reload('gls-mails'); reload('gls-urgent'); reload('hori-tags'); },
    'hori-row': el => { ui.f.horiRow = ui.f.horiRow === el.dataset.arg ? null : el.dataset.arg; ui.f.horiTag = null; set({}); },
    'hori-use': async el => {
      // Text od Claude se jen předvyplní do odpovědi v Inboxu; odešle ho až člověk tlačítkem „Schválit a odeslat“.
      const id = el.dataset.arg, reply = claudeParts((await data.horiTags())[el.dataset.key]?.reply).reply;
      const msg = await data.message(id), draft = (msg?.koncepty || []).find(k => k.stav === 'pending' && k.id);
      if (!draft) return toast('K mailu není koncept k odeslání. Otevřete mail a napište odpověď.', { tone: 'warn', ico: 'alert', ms: 7000 });
      try { localStorage.setItem('atelier.inbox.edit:' + draft.id, JSON.stringify({ body: reply, at: Date.now() })); } catch { return toast('Text se nepodařilo předvyplnit.', { tone: 'warn', ico: 'alert' }); }
      delete ui.f.inEdit?.[draft.id];
      location.hash = '#/inbox/' + id;
    },
    'hori-zoom': el => lightbox(el.dataset.url, el.dataset.label),
    'hori-open': el => { ui.f.horiTag = ui.f.horiTag === el.dataset.arg ? null : el.dataset.arg; set({}); },
    'hori-ask': el => askClaude(el.dataset.arg),
    'hori-who': async el => {
      if (!WRITES || !data.horiTag) return;
      const key = el.dataset.arg, id = el.dataset.who;
      const cur = (await data.horiTags())[key]?.who || [];
      if (id === CLAUDE && !cur.includes(id) && data.horiRun) return askClaude(key);
      try { await data.horiTag(key, cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]); }
      catch (e) { toast(e?.message || 'Uložení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
      reload('hori-tags');
    },
    'work-toggle': () => { ui.f.workOpen = !ui.f.workOpen; set({}); },
    'hori-mail-done': async el => {
      if (!WRITES || !data.horiDone) return;
      try { await data.horiDone('m:' + el.dataset.arg); toast('Vyřešeno', { ico: 'check' }); }
      catch (e) { toast(e?.message || 'Uložení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
      reload('gls-mails');
    },
    'hori-done': el => horiSave([el.dataset.arg, null, null, true], 'Hotovo'),
    'hori-add': async form => {
      const order = form.order.value.trim(), note = form.note.value.trim();
      if (!order) { form.order.focus(); return toast('Doplňte číslo objednávky.', { tone: 'warn', ico: 'alert' }); }
      if (await horiSave([null, order, note, null], 'Přidáno')) { ui.f.horiOrder = ui.f.horiNote = ''; set({}); }
    },
    'hori-all': () => { (ui.f.gls ||= { b: 'all', q: '', v: 'zasilky' }).v = 'zasilky'; location.hash = '#/gls'; },
    'hori-note': el => horiSave([el.dataset.arg, null, el.value, null], 'Uloženo'),
    'hori-undo': el => horiSave([el.dataset.arg, null, null, false], 'Vráceno do Hoří'),
    'hori-done-toggle': () => { ui.f.horiDoneOpen = !ui.f.horiDoneOpen; set({}); },
    'hori-del': async el => {
      if (!await confirm({ title: `Smazat ${el.dataset.name}?`, body: 'Zmizí pro celý tým. Pokud je jen vyřízené, stačí odškrtnout.', ok: 'Smazat', tone: 'danger' })) return;
      horiSave([el.dataset.arg, null, null, null, true], 'Smazáno');
    },
    discuss: el => discuss(el.dataset.arg),
    'task-pin': el => { const t = store.get().tasks.find(x => x.id === el.dataset.arg); store.actions.pinTask(t.id); toast(t.pinned ? 'Úkol připnut nahoru' : 'Úkol odepnut', { undo: true, ico: 'pin', ms: 3500 }); },
    'task-remove': el => { store.actions.removeTask(el.dataset.arg); toast('Úkol smazán', { undo: true, ico: 'trash' }); },
    'task-who': el => { const cur = ui.f.dnesNew || [store.ME], id = el.dataset.arg; const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]; ui.f.dnesNew = next.length ? next : cur; set({}); },
    'task-add': form => {
      const v = form.title.value.trim(); if (!v) { form.title.focus(); return; }
      ui.f.taskNew = ''; form.title.value = '';
      store.actions.addTask(v, ui.f.dnesNew || [store.ME]); toast('Úkol přidán do focusu', { undo: true, ico: 'plus', ms: 3500 });
    },
    'task-toggle': el => { const t = store.get().tasks.find(x => x.id === el.dataset.arg); store.actions.toggleTask(t.id); if (!t.done) return; toast('Hotovo: ' + t.title, { undo: true }); },
    ...capitalAct,
    ...payoutAct,
    ...profitAct,
    'todo-ignore': el => { ignored[el.dataset.arg] = el.dataset.title; saveIgnored(); set({}); toast('Skryto, dokud se počet nezmění', { undo: false, ico: 'eye' }); },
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
