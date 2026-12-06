// Zákazníci: who buys, how often and how much. Search, segments, sort, detail drawer with orders and messages.
import * as store from '../store.js';
import { ui, set, drawer, empty, toast } from '../ui.js';
import { esc, kc, num, count, when, norm, initials, dateLong, daysAgo, NB } from '../format.js';
import { icon } from '../icons.js';
import { portrait, artSearch } from '../art.js';
import { go } from '../router.js';

const SEG = [['all', 'Všichni'], ['repeat', 'Vracejí se'], ['waiting', 'Čekají na odpověď'], ['new', 'Noví za 7 dní']];
const SORT = [['last', 'Poslední nákup'], ['spent', 'Útrata']];
const f = () => (ui.f.cust ||= { seg: 'all', sort: 'last' });

function rows() {
  const s = store.get(), n = store.now(), waiting = new Set(store.needsReply().map(t => t.customerId));
  return s.customers.map(c => { const st = store.customerStats(c.id); return { c, ...st, waiting: waiting.has(c.id), isNew: daysAgo(c.since, n) < 7 }; });
}

function detail(id) {
  const c = store.customer(id); if (!c) return '';
  const st = store.customerStats(id), n = store.now();
  const body = `
    <div class="cust-hero"><span class="av lg cust">${esc(initials(c.name))}</span><div class="grow"><p class="ink2">${esc(c.email)}</p><p class="muted small">${esc(c.city)} · zákazníkem od ${dateLong(c.since)}</p></div></div>
    <div class="mini-stats"><div><span class="mini-v">${num(st.count)}</span><span class="muted small">${st.count === 1 ? 'objednávka' : st.count < 5 ? 'objednávky' : 'objednávek'}</span></div>
      <div><span class="mini-v">${kc(st.total)}</span><span class="muted small">celkem</span></div>
      <div><span class="mini-v">${kc(st.total / st.count)}</span><span class="muted small">průměr</span></div></div>
    <div><p class="section-title">Objednávky</p><div class="list">${st.orders.map(o => `<a class="list-row" href="#/objednavky/${o.id}" data-el="zakaznik-objednavka-${o.id}"><span class="thumb sm">${portrait(o.subject, o.style)}</span>
      <span class="grow"><b>${esc(o.id)}</b> <span class="muted small">· ${esc(o.subject.label)}</span><span class="muted tiny" data-css="display:block">${when(o.paidAt, n)} · ${esc(store.product(o.productId).name)}</span></span>
      <span class="stack-r"><span class="tnum">${kc(o.total)}</span><span class="badge ${store.STATUS[o.status].tone}">${esc(store.STATUS[o.status].label)}</span></span></a>`).join('')}</div></div>
    <div><p class="section-title">Zprávy</p>${st.threads.length ? `<div class="list">${st.threads.map(t => `<a class="list-row" href="#/inbox/${t.id}">${icon('chat', 18)}<span class="grow trunc">${esc(t.subject)}</span><span class="badge ${t.status === 'nove' ? 'lilac' : 'neutral'}">${esc(store.THREAD_STATUS[t.status])}</span></a>`).join('')}</div>` : '<p class="muted small">Zatím nám nepsal(a).</p>'}</div>`;
  const th = st.threads[0];
  const foot = `<a class="btn" href="mailto:${esc(c.email)}">${icon('mail', 18)}E-mail</a><button type="button" class="btn btn-primary" data-act="c-message" data-arg="${c.id}" data-k="c-msg">${icon('chat', 18)}${th ? 'Otevřít konverzaci' : 'Napsat zprávu'}</button>`;
  return drawer({ el: 'detail-zakaznika', label: c.name, title: `<h2>${esc(c.name)}</h2>`, body, foot, close: '#/zakaznici' });
}

export default {
  title: () => 'Zákazníci',
  render() {
    const fl = f(), q = norm(ui.q.cust || ''), all = rows(), limit = ui.f.custLimit || 30;
    const segOf = { all: () => true, repeat: x => x.count > 1, waiting: x => x.waiting, new: x => x.isNew };
    let rs = all.filter(segOf[fl.seg]);
    if (q) rs = rs.filter(x => norm(x.c.name + ' ' + x.c.email + ' ' + x.c.city).includes(q));
    rs.sort(fl.sort === 'spent' ? (a, b) => b.total - a.total : (a, b) => b.last - a.last);
    const repeat = all.filter(x => x.count > 1).length, waiting = all.filter(x => x.waiting).length;
    return `<div class="page customers">
      <header class="page-head"><div class="titles"><h1>Zákazníci</h1><p class="lede">${count(all.length, 'zákazník', 'zákazníci', 'zákazníků')} · ${count(repeat, 'se vrátil', 'se vrátili', 'se vrátilo')} pro další portrét</p></div>
        <div class="actions">${waiting ? `<a class="btn btn-primary" href="#/inbox" data-el="akce-odpovedet">${icon('chat', 18)}Odpovědět čekajícím (${waiting})</a>` : `<button type="button" class="btn btn-primary" data-act="cust-csv" data-el="akce-export">${icon('download', 18)}Stáhnout seznam</button>`}</div></header>
      <section class="card" data-el="seznam-zakazniku">
        <div class="toolbar">
          <label class="search"><span class="sr">Hledat zákazníky</span>${icon('search', 18)}<input class="input" data-search data-input="q" data-k="cust-q" value="${esc(ui.q.cust || '')}" placeholder="Jméno, e-mail, město…" autocomplete="off"><kbd>/</kbd></label>
          <div class="seg" role="group" aria-label="Řadit podle">${SORT.map(([k, l]) => `<button type="button" aria-pressed="${fl.sort === k}" data-act="sort" data-arg="${k}">${l}</button>`).join('')}</div>
        </div>
        <div class="chips status-chips" role="group" aria-label="Skupina" data-el="filtr-zakaznici">${SEG.map(([k, l]) => `<button type="button" class="chip" aria-pressed="${fl.seg === k}" data-act="seg" data-arg="${k}">${l}<span class="n">${num(all.filter(segOf[k]).length)}</span></button>`).join('')}</div>
        ${rs.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Zákazník</th><th class="hide-md">Město</th><th class="r">Objednávky</th><th class="r">Útrata</th><th class="hide-sm">Poslední nákup</th></tr></thead><tbody>
          ${rs.slice(0, limit).map(x => `<tr class="click" data-act="nav" data-arg="#/zakaznici/${x.c.id}" data-el="zakaznik-${x.c.id}"><td><div class="row"><span class="av cust">${esc(initials(x.c.name))}</span><span class="cell-2"><a class="row-link trunc" href="#/zakaznici/${x.c.id}" data-k="cl-${x.c.id}"><b>${esc(x.c.name)}</b></a><span class="muted tiny trunc">${esc(x.c.email)}</span></span>${x.waiting ? '<span class="badge lilac">čeká</span>' : ''}</div></td>
            <td class="hide-md">${esc(x.c.city)}</td><td class="r">${num(x.count)}</td><td class="r">${kc(x.total)}</td><td class="hide-sm">${when(x.last, store.now())}</td></tr>`).join('')}</tbody></table></div>
          ${rs.length > limit ? `<div class="more-row"><button type="button" class="btn" data-act="more">Zobrazit dalších ${Math.min(30, rs.length - limit)} z${NB}${rs.length - limit}</button></div>` : ''}`
          : empty({ art: artSearch(), title: 'Nikdo takový', text: 'Zkuste jiné jméno nebo skupinu.', action: '<button type="button" class="btn" data-act="reset">Zrušit filtry</button>' })}
      </section>
    </div>`;
  },
  layer: ({ r }) => (r.params[0] ? detail(r.params[0]) : ''),
  act: {
    seg: el => { f().seg = el.dataset.arg; ui.f.custLimit = 30; set({}); },
    sort: el => { f().sort = el.dataset.arg; set({}); },
    more: () => { ui.f.custLimit = (ui.f.custLimit || 30) + 30; set({}); },
    reset: () => { ui.f.cust = { seg: 'all', sort: 'last' }; ui.q.cust = ''; set({}); },
    'cust-csv': () => {
      const csv = ['jmeno;email;mesto;objednavky;utrata', ...rows().map(x => [x.c.name, x.c.email, x.c.city, x.count, x.total].join(';'))].join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'zakaznici.csv'; document.body.appendChild(a); a.click(); a.remove(); toast('Seznam zákazníků stažen', { ico: 'download' });
    },
    'c-message': el => { const st = store.customerStats(el.dataset.arg); go('inbox/' + (st.threads[0]?.id || store.actions.newThread(el.dataset.arg, st.orders[0]?.id))); },
  },
  input: { q: el => { ui.q.cust = el.value; ui.f.custLimit = 30; set({}); } },
};
