// Dnes: what to do now, on live data. The hero is the control queue, next to it the team focus board,
// then everything else that needs a person (each row can be discussed with Tužka), three numbers and the latest work.
import * as store from '../store.js';
import { ui, set, toast, empty, confirm } from '../ui.js';
import { esc, num, count, pct, weekday, dateLong, NB } from '../format.js';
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

const greet = h => (h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer');

function heroCard(o) {
  const n = o.vyroba?.awaiting_qc || 0, days = o.qc_po_dnech || [], max = Math.max(1, ...days.map(d => d.n));
  if (!n) return `<section class="card hero is-calm a-batch" data-el="fronta-kontroly" aria-labelledby="h-batch">
      <div class="hero-copy"><span class="hero-kicker">${icon('check', 16)}Kontrola je prázdná</span>
        <h2 id="h-batch">Nic nečeká na kontrolu</h2>
        <p class="hero-sub">Poslední předání tiskárně ${tShort(o.posledni_predani)}. Nové objednávky se tu objeví po přípravě tiskového souboru.</p>
        <div class="hero-actions"><a class="btn btn-lg btn-soft" href="#/objednavky/s/submitted">${icon('printer', 18)}Zobrazit v${NB}tiskárně</a></div></div>
      <div class="hero-art">${artDone()}</div></section>`;
  const late = hoursBetween(o.qc_nejstarsi, o.at) > 48;
  return `<section class="card hero a-batch" data-el="fronta-kontroly" aria-labelledby="h-batch">
    <div class="hero-copy">
      <span class="hero-kicker">${icon('stack', 16)}Kontrola před tiskem</span>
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
        <span class="grow"><span class="flow-title">${esc(it.title)}</span><span class="flow-meta">${esc(it.sub)}</span></span></a>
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
    <div class="card-head"><h2 id="h-work">Poslední práce</h2><span class="meta">po hodinách, 4 dny</span></div>
    ${w.length ? `<ul class="work">${w.map(a => `<li><span class="muted tiny tnum">${tShort(a.kdy)}</span><span class="grow"><span>${num(a.n)}× ${esc((CO[a.co] || a.co).toLowerCase())}</span><span class="muted tiny"> · </span>${osoba(a.kdo)}</span><span class="badge ${a.typ === 'podpora' ? 'lilac' : 'neutral'}">${a.typ === 'podpora' ? 'Podpora' : 'Výroba'}</span></li>`).join('')}</ul>`
      : `<p class="muted small">${o.approx ? 'Historie práce zatím jde vidět jen v artifactu Ateliér.' : 'Za poslední 4 dny žádná zaznamenaná práce.'}</p>`}
  </section>`;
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
    const head = lede => `<header class="page-head" data-el="hlavicka-dnes"><div class="titles"><p class="eyebrow">${esc(weekday(n))} ${dateLong(n)}</p><h1>Dnes</h1><p class="lede">${lede}</p></div>
      <div class="actions">${o ? `<span class="muted small">${LIVE ? 'Živá data z' : 'Ukázková data z'} ${tShort(o.at)}</span>` : ''}<button type="button" class="btn" data-act="dnes-reload" ${res.busy ? 'disabled' : ''}>${icon('refresh', 18)}Obnovit</button></div></header>`;
    if (!o) return `<div class="page dnes">${head(res.status === 'error' ? 'Data se nepodařilo načíst.' : 'Načítám stav výroby a podpory…')}
      ${res.status === 'error' ? `<section class="card">${empty({ art: artSearch(), title: 'Data nejsou k dispozici', text: res.error?.message || '', action: '<button type="button" class="btn" data-act="dnes-reload">Zkusit znovu</button>' })}</section>` : ''}</div>`;
    const q = o.vyroba?.awaiting_qc || 0, msgs = (o.podpora?.awaiting_approval || 0) + (o.podpora?.needs_review || 0), bits = [];
    if (q) bits.push(`<b>${count(q, 'portrét', 'portréty', 'portrétů')}</b> čeká na kontrolu`);
    if (msgs) bits.push(`<b>${count(msgs, 'zpráva', 'zprávy', 'zpráv')}</b> čeká na vás v${NB}podpoře`);
    const late = o.bez_gls?.starsi_5_dni || 0;
    const lede = `${greet(new Date(n).getHours())}. ${bits.length ? bits.join(' a ') + '.' : 'Všechno je vyřízené.'}${late ? ` <span class="lede-warn">${icon('alert', 16)}${count(late, 'objednávka', 'objednávky', 'objednávek')} bez čísla GLS déle než ${o.approx ? 'týden' : '5' + NB + 'dní'}.</span>` : ''}`;
    return `<div class="page dnes">${head(lede)}
      ${res.error ? `<div class="note warn">${icon('alert', 18)}<p><b>Obnovení se nepovedlo:</b> ${esc(res.error.message)} Zobrazuji poslední načtený stav.</p></div>` : ''}
      <div class="dnes-grid">${heroCard(o)}${todoCard(o)}<div class="a-side">${focusCard()}${projectCard()}${capitalCard()}${payoutsCard()}</div>${kpiCards(o)}${profitChart()}${workCard(o)}</div>
    </div>`;
  },
  act: {
    'dnes-reload': () => reload('overview'),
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
