// Provoz (live): service health, "what fails and why" and the secret inventory, all from the Edge function atelier-health.
// The browser never sees a secret value: the server returns names, whether each is set and whether its test passed.
// Data refreshes every minute (cheap read); "Zkontrolovat vše" runs the external tests now (free endpoints) and stores them.
// A cron runs the same check every 15 minutes, which feeds the 30-day bars.
import { set, toast, drawer } from '../ui.js';
import { esc, num, when, ago, dateShort, NB, plural, count } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';

const LEVEL = { ok: 'V pořádku', warn: 'Pozor', bad: 'Výpadek' };
const SEV = { bad: ['bad', 'Hoří'], warn: ['warn', 'Pozor'], info: ['neutral', 'Info'] };
const ICO = { supabase: 'db', generovani: 'spark', openai: 'cpu', n8n: 'refresh', shopify: 'bag', platby: 'card', tisk: 'printer', gls: 'truck', podpora: 'mail', claude: 'chat', meta: 'megaphone' };
const lat = ms => (!ms ? '—' : ms >= 1000 ? String(Math.round(ms / 100) / 10).replace('.', ',') + NB + 's' : num(ms) + NB + 'ms');
const T = iso => (iso ? Date.parse(iso) : 0);
const dkey = t => new Date(t).toLocaleDateString('sv-SE'); // YYYY-MM-DD in the viewer's (Prague) time
let checking = false;

export const health = () => use('health', () => data.health('read'));
export const healthBad = () => (peek('health')?.services || []).some(s => s.status === 'bad');

function days(h, id) {
  const rows = new Map((h?.history?.days || []).filter(d => d.service === id).map(d => [d.day, d]));
  const today = new Date(); today.setHours(12, 0, 0, 0);
  return Array.from({ length: 30 }, (_, i) => {
    const t = today.getTime() - (29 - i) * 864e5, d = rows.get(dkey(t));
    return { lvl: d ? d.level : 'none', tip: `${dateShort(t)}: ${d ? (d.level === 'ok' ? 'bez potíží' : LEVEL[d.level]) + ` (${d.runs}${NB}kontrol)` : 'bez dat'}` };
  });
}
const bars = (h, id) => `<span class="uptime" aria-hidden="true">${days(h, id).map(d => `<i class="${d.lvl}" title="${esc(d.tip)}"></i>`).join('')}</span>`;

function detail(h, id) {
  const sv = (h?.services || []).find(s => s.service === id); if (!sv) return '';
  const ch = (h.history?.changes || []).filter(c => c.service === id);
  const body = `
    <div class="row"><span class="dot ${sv.status === 'ok' ? '' : sv.status} halo"></span><b>${LEVEL[sv.status]}</b><span class="muted small">· ${sv.fresh ? 'právě zkontrolováno' : 'kontrola ' + ago(T(sv.checked_at))}</span></div>
    <p class="ink2">${esc(sv.note)}</p>
    <div class="mini-stats"><div><span class="mini-v">${lat(sv.latency_ms)}</span><span class="muted small">odezva</span></div><div><span class="mini-v">${ch.length}</span><span class="muted small">${plural(ch.length, 'změna stavu', 'změny stavu', 'změn stavu')} / 30 dní</span></div></div>
    <div><p class="section-title">Posledních 30 dní</p>${bars(h, id)}<div class="uptime-axis muted tiny"><span>před 30 dny</span><span>dnes</span></div></div>
    <div><p class="section-title">Změny stavu</p>${ch.length ? `<ol class="timeline">${ch.map(c => `<li class="tl ${c.status === 'ok' ? 'k-done' : 'k-return'}"><div class="t">${when(T(c.checked_at))} · ${LEVEL[c.status]}</div><p class="muted small">${esc(c.note || '')}</p></li>`).join('')}</ol>` : '<p class="muted small">Za posledních 30 dní beze změny (historie se sbírá od 8. 12.).</p>'}</div>`;
  return drawer({ el: 'detail-sluzby', label: sv.name, title: `<div class="row">${icon(ICO[id] || 'pulse', 22)}<h2>${esc(sv.name)}</h2></div>`, body, close: '#/provoz' });
}

function failRow(f) {
  const [cls, label] = SEV[f.severity] || SEV.warn;
  const ext = f.link && /^https?:/.test(f.link);
  const link = f.link ? `<a class="btn btn-sm" href="${esc(f.link)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${icon(ext ? 'link' : 'arrowR', 16)}${ext ? 'Otevřít' : 'Přejít'}</a>` : '';
  return `<li class="list-row fail-row" data-el="chyba-${esc(f.source)}">
    <span class="grow svc-main"><span class="row"><span class="badge ${cls}">${label}</span><b>${esc(f.title)}</b></span>
      ${f.fix ? `<span class="muted small">${esc(f.fix)}</span>` : ''}
      <span class="muted tiny">${count(f.count, 'výskyt', 'výskyty', 'výskytů')}${f.source === 'paid' || f.source === 'supplier_mail' ? '' : ' za 24 h'}${f.hour ? `, ${f.hour}${NB}za hodinu` : ''} · naposledy ${ago(T(f.last_at))} · ${esc(f.code)}</span></span>
    ${link}</li>`;
}

function secretsCard(h) {
  const s = h.secrets || {};
  const works = x => !x.set ? `<span class="badge ${x.optional ? 'neutral' : 'bad'}">Chybí</span>` : x.works === 'ok' ? '<span class="badge ok">Funguje</span>' : x.works === 'bad' ? '<span class="badge bad">Nefunguje</span>' : x.works === 'warn' ? '<span class="badge warn">Pozor</span>' : '<span class="badge neutral">Nastaveno</span>';
  const rows = (s.supabase || []).filter(x => !x.builtin).map(x => `<li><span class="grow"><b class="mono small">${esc(x.name)}</b><span class="muted tiny block">${esc(x.use)}${x.test ? ` · test: ${esc(x.test)}` : ''}</span></span>${works(x)}</li>`).join('');
  const n8n = s.n8n ? `<details class="bot-old"><summary class="small">n8n credentials (${s.n8n.length})</summary><ul class="checklog sec-list">${s.n8n.map(c => `<li><span class="grow"><b class="small">${esc(c.name)}</b><span class="muted tiny block">${esc(c.type)} · ${c.active ? `${c.active}${NB}aktivních workflow` : 'v žádném aktivním workflow'}${c.workflows.length ? ': ' + esc(c.workflows.slice(0, 4).join(', ')) + (c.workflows.length > 4 ? '…' : '') : ''}</span></span></li>`).join('')}</ul></details>` : `<p class="muted small">${esc(s.n8n_note || '')}</p>`;
  return `<section class="card" aria-labelledby="h-sec" data-el="secrety"><div class="card-head"><h2 id="h-sec">Klíče a secrety</h2><span class="meta">jen názvy, hodnoty nikdy</span></div>
    <ul class="checklog sec-list">${rows}</ul>
    ${s.other?.length ? `<p class="muted tiny">Další nastavené v Supabase: ${esc(s.other.join(', '))}</p>` : ''}
    ${n8n}
    <p class="section-title">Kde se mění</p><ul class="checklog sec-list">${(s.where || []).map(w => `<li><span class="grow"><b class="small">${esc(w.name)}</b><span class="muted tiny block">${esc(w.what)}</span></span>${w.link ? `<a class="btn btn-sm" href="${esc(w.link)}" target="_blank" rel="noopener">${icon('link', 16)}Otevřít</a>` : ''}</li>`).join('')}</ul></section>`;
}

export default {
  title: () => 'Provoz',
  render() {
    const r = health();
    const head = lede => `<header class="page-head"><div class="titles"><h1>Provoz</h1><p class="lede">${lede}</p></div>
      <div class="actions"><button type="button" class="btn btn-primary" data-act="run-checks" data-el="zkontrolovat-vse" ${checking ? 'disabled aria-busy="true"' : ''}>${icon('refresh', 18, checking ? 'spin' : '')}${checking ? 'Kontroluji…' : 'Zkontrolovat vše'}</button></div></header>`;
    if (r.status === 'loading') return `<div class="page ops">${head('Načítám stav služeb…')}</div>`;
    if (r.status === 'error') return `<div class="page ops">${head(esc(r.error?.message || 'Stav se nepodařilo načíst.'))}</div>`;
    const h = r.data, sv = h.services || [], bad = sv.filter(x => x.status === 'bad'), warn = sv.filter(x => x.status === 'warn');
    const fails = h.failures || [], hot = fails.filter(f => f.severity !== 'info'), info = fails.filter(f => f.severity === 'info');
    const lastRun = h.history?.runs?.[0];
    const lede = `${bad.length ? `<b>${esc(bad.map(x => x.name).join(', '))}</b>: výpadek. ` : ''}${warn.length ? `${esc(warn.map(x => x.name).join(', '))}: pozor. ` : ''}${!bad.length && !warn.length ? 'Všechno běží. ' : ''}${lastRun ? `Poslední kontrola ${ago(T(lastRun.at))}${lastRun.by === 'auto' ? ' (automaticky)' : ''}.` : 'Kontrola ještě neproběhla.'}`;
    return `<div class="page ops">${head(lede)}
      <section class="card" aria-labelledby="h-fail" data-el="co-failuje"><div class="card-head"><h2 id="h-fail">Co failuje a proč</h2><span class="meta">${hot.length ? count(hot.length, 'problém', 'problémy', 'problémů') : 'nic k řešení'}</span></div>
        ${hot.length ? `<ul class="list">${hot.map(failRow).join('')}</ul>` : '<p class="muted small">Žádná chyba, kterou by bylo potřeba řešit.</p>'}
        ${info.length ? `<details class="bot-old"><summary class="small">Běžné a informační (${info.length})</summary><ul class="list">${info.map(failRow).join('')}</ul></details>` : ''}</section>
      <section class="card" aria-labelledby="h-svc" data-el="sluzby"><div class="card-head"><h2 id="h-svc">Služby</h2><span class="meta">${sv.length - bad.length - warn.length} z${NB}${sv.length} v${NB}pořádku</span></div>
        <div class="list svc-list">${sv.map(x => `<a class="list-row svc-line" href="#/provoz/${esc(x.service)}" data-el="sluzba-${esc(x.service)}" data-k="svl-${esc(x.service)}">
          <span class="svc-ico ${x.status}">${icon(ICO[x.service] || 'pulse', 20)}</span>
          <span class="grow svc-main"><b>${esc(x.name)}</b><span class="muted small trunc">${esc(x.note)}</span></span>
          <span class="svc-up hide-md">${bars(h, x.service)}</span>
          <span class="svc-lat muted small tnum hide-sm">${lat(x.latency_ms)}</span>
          <span class="badge ${x.status}">${LEVEL[x.status]}</span></a>`).join('')}</div></section>
      <div class="ops-cols">
        ${secretsCard(h)}
        <section class="card" aria-labelledby="h-log" data-el="kontroly"><div class="card-head"><h2 id="h-log">Kontroly</h2><span class="meta">automaticky každých 15 min</span></div>
          ${(h.history?.runs || []).length ? `<ul class="checklog">${h.history.runs.slice(0, 10).map(c => `<li><span class="muted small tnum">${when(T(c.at))}</span><span class="grow">${c.ok}${NB}v pořádku${c.warn ? `, <span class="warn-t">${c.warn}${NB}pozor</span>` : ''}${c.bad ? `, <span class="bad-t">${c.bad}${NB}výpadek</span>` : ''}</span><span class="muted tiny">${c.by === 'auto' ? 'automaticky' : esc(String(c.by).split('@')[0])}</span></li>`).join('')}</ul>` : '<p class="muted small">Zatím žádná uložená kontrola.</p>'}
          ${(h.history?.changes || []).length ? `<p class="section-title">Změny stavu</p><ol class="timeline">${h.history.changes.slice(0, 8).map(c => `<li class="tl ${c.status === 'ok' ? 'k-done' : 'k-return'}"><div class="t">${when(T(c.checked_at))} · ${esc((sv.find(s => s.service === c.service) || {}).name || c.service)}</div><div class="x"><b>${LEVEL[c.status]}</b></div><p class="muted small">${esc(c.note || '')}</p></li>`).join('')}</ol>` : ''}</section>
      </div>
    </div>`;
  },
  layer: ({ r }) => (r.params[0] ? detail(peek('health'), r.params[0]) : ''),
  act: {
    'run-checks': async () => {
      if (checking) return;
      checking = true; set({});
      try {
        const d = await data.health('check');
        reload('health');
        const b = (d.services || []).filter(x => x.status !== 'ok').length;
        toast(b ? `Hotovo: ${b} ${plural(b, 'služba hlásí', 'služby hlásí', 'služeb hlásí')} potíž` : 'Hotovo: všechno běží', { ico: 'pulse' });
      } catch (e) { toast(e.message || 'Kontrola se nepovedla.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
      finally { checking = false; set({}); }
    },
  },
};
