// Provoz: services, 30-day availability, incidents and the check log. Main action: check everything now.
import * as store from '../store.js';
import { ui, set, toast, drawer } from '../ui.js';
import { esc, num, count, when, ago, dayKey, startOfDay, DAY, dateShort, NB, plural } from '../format.js';
import { icon } from '../icons.js';

const LEVEL = { ok: 'V pořádku', warn: 'Zdržení', bad: 'Výpadek' };
const lat = ms => (!ms ? '—' : ms >= 1000 ? String(Math.round(ms / 100) / 10).replace('.', ',') + NB + 's' : num(ms) + NB + 'ms');

function days(svcId) {
  const t0 = startOfDay(store.now()), inc = store.get().incidents.filter(i => i.service === svcId);
  return Array.from({ length: 30 }, (_, i) => {
    const t = t0 - (29 - i) * DAY, k = dayKey(t), hit = inc.filter(x => dayKey(x.started) === k);
    const lvl = hit.some(x => x.level === 'bad') ? 'bad' : hit.length ? 'warn' : 'ok';
    return { t, lvl, tip: `${dateShort(t)}: ${hit.length ? hit.map(x => x.title).join(', ') : 'bez potíží'}` };
  });
}
const uptime = svcId => { const d = days(svcId); return d.filter(x => x.lvl === 'ok').length / d.length * 100; };
const bars = svcId => `<span class="uptime" aria-hidden="true">${days(svcId).map(d => `<i class="${d.lvl}" title="${esc(d.tip)}"></i>`).join('')}</span>`;

function detail(id) {
  const sv = store.service(id); if (!sv) return '';
  const s = store.get(), inc = s.incidents.filter(i => i.service === id).sort((a, b) => b.started - a.started), n = store.now();
  const body = `
    <div class="row"><span class="dot ${sv.status === 'ok' ? '' : sv.status} halo"></span><b>${LEVEL[sv.status]}</b><span class="muted small">· kontrola ${ago(sv.lastCheck, n)}</span></div>
    <p class="ink2">${esc(sv.note)}</p>
    <div class="mini-stats"><div><span class="mini-v">${String(Math.round(uptime(id) * 10) / 10).replace('.', ',')}${NB}%</span><span class="muted small">dní bez potíží</span></div><div><span class="mini-v">${lat(sv.latency)}</span><span class="muted small">odezva</span></div><div><span class="mini-v">${inc.length}</span><span class="muted small">${plural(inc.length, 'incident', 'incidenty', 'incidentů')} / 30 dní</span></div></div>
    <div><p class="section-title">Posledních 30 dní</p>${bars(id)}<div class="uptime-axis muted tiny"><span>před 30 dny</span><span>dnes</span></div></div>
    <div><p class="section-title">Historie</p>${inc.length ? `<ol class="timeline">${inc.map(i => `<li class="krok ${i.resolved ? 'k-done' : 'k-return'}"><div class="t">${when(i.started, n)}${i.resolved ? ' · vyřešeno za ' + Math.round((i.resolved - i.started) / 6e4) + NB + 'min' : ' · trvá'}</div><div class="x"><b>${esc(i.title)}</b></div><p class="muted small">${esc(i.text)}</p></li>`).join('')}</ol>` : '<p class="muted small">Žádné potíže za posledních 30 dní.</p>'}</div>`;
  const open = inc.find(i => !i.resolved);
  return drawer({ el: 'detail-sluzby', label: sv.name, title: `<div class="row">${icon(sv.icon, 22)}<h2>${esc(sv.name)}</h2></div>`, body, close: '#/provoz',
    foot: open ? `<button type="button" class="btn btn-primary" data-act="resolve-inc" data-arg="${open.id}">${icon('check', 18)}Označit jako vyřešené</button>` : '' });
}

export default {
  title: () => 'Provoz',
  render() {
    const s = store.get(), sv = s.services, n = store.now(), bad = sv.filter(x => x.status !== 'ok'), checking = ui.f.checking, last = s.checks[0];
    const open = s.incidents.filter(i => !i.resolved), past = s.incidents.filter(i => i.resolved).sort((a, b) => b.started - a.started);
    return `<div class="page ops">
      <header class="page-head"><div class="titles"><h1>Provoz</h1><p class="lede">${bad.length ? `<b>${esc(bad.map(x => x.name).join(', '))}</b> ${plural(bad.length, 'hlásí', 'hlásí', 'hlásí')} potíže, ostatní běží.` : 'Všechny služby běží.'} Poslední kontrola ${ago(last.t, n)}.</p></div>
        <div class="actions"><button type="button" class="btn btn-primary" data-act="run-checks" data-el="zkontrolovat-vse" ${checking ? 'disabled aria-busy="true"' : ''}>${icon('refresh', 18, checking ? 'spin' : '')}${checking ? 'Kontroluji…' : 'Zkontrolovat vše'}</button></div></header>
      <section class="card" aria-labelledby="h-svc" data-el="sluzby"><div class="card-head"><h2 id="h-svc">Služby</h2><span class="meta">${sv.length - bad.length} z${NB}${sv.length} v${NB}pořádku</span></div>
        <div class="list svc-list">${sv.map(x => `<a class="list-row svc-line" href="#/provoz/${x.id}" data-el="sluzba-${x.id}" data-k="svl-${x.id}">
          <span class="svc-ico ${x.status}">${icon(x.icon, 20)}</span>
          <span class="grow svc-main"><b>${esc(x.name)}</b><span class="muted small trunc">${esc(x.note)}</span></span>
          <span class="svc-up hide-md">${bars(x.id)}</span>
          <span class="svc-lat muted small tnum hide-sm">${lat(x.latency)}</span>
          <span class="badge ${x.status === 'ok' ? 'ok' : x.status}">${LEVEL[x.status]}</span></a>`).join('')}</div></section>
      <div class="ops-cols">
        <section class="card" aria-labelledby="h-inc" data-el="incidenty"><div class="card-head"><h2 id="h-inc">Incidenty</h2><span class="meta">${open.length ? count(open.length, 'otevřený', 'otevřené', 'otevřených') : 'nic otevřeného'}</span></div>
          <ol class="timeline">${[...open, ...past].map(i => `<li class="krok ${i.resolved ? 'k-done' : 'k-return'}"><div class="t">${when(i.started, n)} · ${esc(store.service(i.service).name)}${i.resolved ? '' : ' · <b class="warn-t">trvá</b>'}</div>
            <div class="x"><b>${esc(i.title)}</b></div><p class="muted small">${esc(i.text)}</p>
            ${i.resolved ? '' : `<button type="button" class="btn btn-sm inc-btn" data-act="resolve-inc" data-arg="${i.id}">${icon('check', 16)}Vyřešeno</button>`}</li>`).join('')}</ol></section>
        <section class="card" aria-labelledby="h-log" data-el="kontroly"><div class="card-head"><h2 id="h-log">Kontroly</h2><span class="meta">automaticky každých 15 min</span></div>
          <ul class="checklog">${s.checks.slice(0, 8).map(c => `<li><span class="muted small tnum">${when(c.t, n)}</span><span class="grow">${c.ok}${NB}v pořádku${c.warn ? `, <span class="warn-t">${c.warn}${NB}zdržení</span>` : ''}${c.bad ? `, <span class="bad-t">${c.bad}${NB}výpadek</span>` : ''}</span><span class="muted tiny">${c.by === 'auto' ? 'automaticky' : esc(store.member(c.by).name)}</span></li>`).join('')}</ul></section>
      </div>
    </div>`;
  },
  layer: ({ r }) => (r.params[0] ? detail(r.params[0]) : ''),
  act: {
    'run-checks': () => {
      if (ui.f.checking) return;
      ui.f.checking = true; set({});
      setTimeout(() => { store.actions.runChecks(); ui.f.checking = false; set({}); const b = store.get().services.filter(x => x.status !== 'ok').length; toast(b ? `Hotovo: ${b} ${plural(b, 'služba hlásí', 'služby hlásí', 'služeb hlásí')} potíž` : 'Hotovo: všechno běží', { ico: 'pulse' }); }, 1100);
    },
    'resolve-inc': el => { store.actions.resolveIncident(el.dataset.arg); toast('Incident uzavřen', { undo: true }); },
  },
};
