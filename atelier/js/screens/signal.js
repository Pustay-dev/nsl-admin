// Shrnutí ze Signalu (Jakub 18. 12.): Tužka je členem týmové skupiny na Signalu, jen čte. Každý den ve 21:00 udělá
// seznam „Udělat / Vyřešeno“ + popisky souborů. Tady: stav propojení (schválení serveru, QR pro telefon Tužky),
// shrnutí po dnech (odškrtnout, poslat do Focusu), zprávy dne a soubory (popisek, ponechat natrvalo).
// Nic se odsud do Signalu neposílá.
import { set, toast, confirm, ui } from '../ui.js';
import { esc, ago, count, time, dateLong, weekday, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { WRITES } from '../config.js';
import * as store from '../store.js';

const st = () => (ui.f.sig ||= { day: null, edit: null, busy: false, tab: 'shrnuti' });
const pragueDay = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(t);
const dayLabel = d => { const t = Date.parse(d + 'T12:00:00'); const today = pragueDay(), y = pragueDay(Date.now() - 864e5);
  return d === today ? 'Dnes' : d === y ? 'Včera' : weekday(t).replace(/^./, c => c.toUpperCase()) + ' ' + dateLong(t); };
const isImg = t => /^image\//.test(t || ''), isAudio = t => /^audio\//.test(t || ''), isVideo = t => /^video\//.test(t || '');
const fname = f => f.caption || f.name || (isImg(f.type) ? 'Obrázek' : isAudio(f.type) ? 'Hlasovka' : isVideo(f.type) ? 'Video' : 'Soubor');
const ERR = { ADMIN_ROLE_INSUFFICIENT: 'Na tohle je potřeba vyšší role.', SIGNAL_UNKNOWN_ITEM: 'Bod se mezitím změnil. Obnovte stránku.' };
const errMsg = e => ERR[e?.code] || e?.message || 'Nepovedlo se.';

// ── propojení ──
function setup(d) {
  const bridges = d.bridges || [], ok = bridges.find(b => b.status === 'approved'), pending = bridges.filter(b => b.status === 'pending');
  const owner = d.role === 'owner';
  const fresh = b => b && Date.now() - Date.parse(b.last_seen_at) < 5 * 60000;
  if (ok && ok.link_state === 'linked' && fresh(ok) && !pending.length) return '';
  const steps = [];
  if (!bridges.length) steps.push(`<li class="sig-step is-now"><b>Server ještě neběží</b><span class="small muted">Jakmile se nový server spustí, objeví se tady a vlastník ho schválí.</span></li>`);
  pending.forEach(b => steps.push(`<li class="sig-step is-now"><b>Nový server se hlásí</b>
    <span class="small muted">${esc(b.hostname || 'server')} · ${esc(b.ip || '?')} · ${esc(ago(Date.parse(b.created_at)))}. Schvalte jen, pokud jste ho právě zakládali.</span>
    ${owner && WRITES ? `<div class="sig-btns"><button type="button" class="btn btn-sm btn-primary" data-act="sig-bridge" data-arg="${esc(b.id)}:approved">${icon('check', 15)}Schválit</button>
      <button type="button" class="btn btn-sm btn-quiet" data-act="sig-bridge" data-arg="${esc(b.id)}:revoked">${icon('x', 15)}Odmítnout</button></div>` : '<span class="small muted">Schválit může vlastník.</span>'}</li>`));
  if (ok) {
    if (!fresh(ok)) steps.push(`<li class="sig-step is-bad"><b>Server se neozval ${esc(ago(Date.parse(ok.last_seen_at)))}</b><span class="small muted">Zprávy se nečtou. Zkontrolujte, že server na Hetzneru běží.</span></li>`);
    else if (ok.link_state === 'linking' && ok.link_qr) steps.push(`<li class="sig-step is-now"><b>Naskenujte QR telefonem Tužky</b>
      <span class="small muted">Na telefonu s číslem Tužky: Signal → Nastavení → Propojená zařízení → + → namiřte na kód. Kód se po chvíli sám obnoví.</span>
      <img class="sig-qr" src="${esc(ok.link_qr)}" alt="QR kód pro propojení Signalu" width="240" height="240"></li>`);
    else if (ok.link_state === 'error') steps.push(`<li class="sig-step is-bad"><b>Propojení s telefonem se přerušilo</b><span class="small muted">${esc(ok.error || '')} Telefon Tužky asi zařízení odpojil.</span></li>`);
    else if (ok.link_state !== 'linked') steps.push(`<li class="sig-step is-now"><b>Připravuji QR kód…</b><span class="small muted">${esc(ok.error || 'Za chvíli se tu objeví.')}</span></li>`);
  }
  return steps.length ? `<section class="card sig-setup" data-el="signal-propojeni"><h2 class="h3">Propojení Tužky se Signalem</h2><ol class="sig-steps">${steps.join('')}</ol></section>` : '';
}

// ── shrnutí ──
function item(s, it, i, files) {
  const done = !!it.done, f = (it.file_ids || []).map(id => files.get(id)).filter(Boolean);
  const chips = f.map(x => `<a class="sig-chip" href="${esc(x.url || '#')}" target="_blank" rel="noopener">${icon(isImg(x.type) ? 'image' : isAudio(x.type) ? 'mic' : 'link', 13)}${esc(fname(x))}</a>`).join('');
  if (it.kind !== 'todo') return `<li class="sig-res">${icon('check', 14)}<span>${esc(it.text)}${it.who ? ` <span class="muted small">· ${esc(it.who)}</span>` : ''}${chips ? `<span class="sig-chips">${chips}</span>` : ''}</span></li>`;
  return `<li class="sig-todo${done ? ' is-done' : ''}">
    <label><input type="checkbox" ${done ? 'checked' : ''} ${WRITES ? '' : 'disabled'} data-change="sig-done" data-arg="${s.id}:${i}"><span>${esc(it.text)}${it.who ? ` <span class="muted small">· ${esc(it.who)}</span>` : ''}</span></label>
    ${chips ? `<span class="sig-chips">${chips}</span>` : ''}
    ${WRITES && !done ? (it.task_id ? `<span class="badge neutral">Ve Focusu</span>` : `<button type="button" class="btn btn-sm btn-quiet" data-act="sig-focus" data-arg="${s.id}:${i}" title="Přidat do týmového Focusu na stránce Dnes">${icon('plus', 14)}Do Focusu</button>`) : ''}
  </li>`;
}
function summaryCard(s, files) {
  const todo = s.items.map((it, i) => [it, i]).filter(([it]) => it.kind === 'todo'), res = s.items.map((it, i) => [it, i]).filter(([it]) => it.kind !== 'todo');
  const open = todo.filter(([it]) => !it.done).length;
  return `<article class="card sig-sum" data-el="shrnuti-${s.id}">
    <header class="sig-sum-head"><b>${esc(s.chat_name || 'Skupina')}</b><span class="muted small">${count(s.message_count, 'zpráva', 'zprávy', 'zpráv')}${open ? ' · ' + count(open, 'úkol', 'úkoly', 'úkolů') + ' otevřeno' : ''}</span></header>
    ${s.headline ? `<p class="sig-head">${esc(s.headline)}</p>` : ''}
    ${todo.length ? `<h3 class="sig-h">Udělat</h3><ul class="sig-list">${todo.map(([it, i]) => item(s, it, i, files)).join('')}</ul>` : ''}
    ${res.length ? `<h3 class="sig-h">Vyřešeno</h3><ul class="sig-list">${res.map(([it, i]) => item(s, it, i, files)).join('')}</ul>` : ''}
  </article>`;
}

function dayMessages(day) {
  const r = use('signal-day:' + day, () => data.signalDay(day));
  if (!r.data) return `<p class="muted small">${r.status === 'error' ? 'Zprávy se nepodařilo načíst.' : 'Načítám zprávy…'}</p>`;
  if (!r.data.length) return '<p class="muted small">Ten den žádné zprávy.</p>';
  let last = '';
  return `<ol class="sig-msgs">${r.data.map(m => {
    const head = m.chat_name !== last ? `<li class="sig-chat">${esc((last = m.chat_name))}</li>` : '';
    return head + `<li class="sig-msg"><span class="sig-time">${esc(time(Date.parse(m.sent_at)))}</span><b>${esc(m.who)}</b>
      <span class="sig-body">${esc(m.body || '')}${m.edited ? ' <span class="muted small">(upraveno)</span>' : ''}${(m.files || []).map(f => `<a class="sig-chip" href="${esc(f.url || '#')}" target="_blank" rel="noopener">${icon(isImg(f.type) ? 'image' : isAudio(f.type) ? 'mic' : 'link', 13)}${esc(fname(f))}</a>${f.transcript ? `<span class="sig-tr">„${esc(f.transcript)}“</span>` : ''}`).join('')}</span></li>`;
  }).join('')}</ol>`;
}

// ── soubory ──
function fileCard(f) {
  const s = st(), editing = s.edit === f.id;
  const media = !f.url ? `<div class="sig-ph">${icon('clock', 22)}<span class="small">${f.status === 'pending' ? 'Nahrává se' : f.status === 'skipped' ? 'Příliš velký' : 'Nedostupný'}</span></div>`
    : isImg(f.type) ? `<a href="${esc(f.url)}" target="_blank" rel="noopener"><img src="${esc(f.url)}" alt="${esc(fname(f))}" loading="lazy"></a>`
    : isAudio(f.type) ? `<div class="sig-ph">${icon('mic', 22)}<audio controls preload="none" src="${esc(f.url)}"></audio></div>`
    : isVideo(f.type) ? `<video controls preload="metadata" src="${esc(f.url)}"></video>`
    : `<a class="sig-ph" href="${esc(f.url)}" target="_blank" rel="noopener">${icon('download', 22)}<span class="small trunc">${esc(f.name || 'Stáhnout')}</span></a>`;
  const cap = editing ? `<form class="sig-cap-form" data-submit="sig-cap-save" data-arg="${f.id}"><input name="c" value="${esc(f.caption || '')}" maxlength="300" placeholder="Krátký popisek" data-autofocus aria-label="Popisek souboru"><button class="btn btn-sm btn-primary" type="submit">Uložit</button><button class="btn btn-sm btn-quiet" type="button" data-act="sig-cap" data-arg="">Zrušit</button></form>`
    : `<p class="sig-cap">${esc(f.caption || f.name || 'Bez popisku')}${WRITES ? ` <button type="button" class="btn-link" data-act="sig-cap" data-arg="${f.id}" aria-label="Upravit popisek">${icon('pencil', 13)}</button>` : ''}</p>`;
  return `<figure class="card sig-file${f.kept ? ' is-kept' : ''}" data-el="soubor-${f.id}">${media}<figcaption>${cap}
    ${f.transcript ? `<p class="sig-tr small">„${esc(f.transcript.slice(0, 280))}${f.transcript.length > 280 ? '…' : ''}“</p>` : ''}
    <p class="muted small">${esc(f.who || '')} · ${esc(f.chat_name)} · ${esc(ago(Date.parse(f.sent_at)))}</p>
    ${WRITES ? `<button type="button" class="btn btn-sm ${f.kept ? 'btn-soft' : 'btn-quiet'}" data-act="sig-keep" data-arg="${f.id}" title="Ponechané soubory se nemažou ani po 90 dnech">${icon('pin', 14)}${f.kept ? 'Ponecháno' : 'Ponechat'}</button>` : ''}
  </figcaption></figure>`;
}

function render() {
  const s = st();
  const head = (lede, extra = '') => `<header class="page-head"><div class="titles"><h1>Shrnutí ze Signalu</h1><p class="lede">${lede}</p></div>
    <div class="actions">${extra}<button type="button" class="btn btn-icon" data-act="sig-reload" aria-label="Obnovit" title="Obnovit">${icon('refresh', 18)}</button></div></header>`;
  if (!data.signalOverview) return `<div class="page">${head('Jen v živém adminu.')}</div>`;
  const r = use('signal', () => data.signalOverview());
  if (!r.data) return `<div class="page">${head(r.status === 'error' ? 'Nepodařilo se načíst.' : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  const d = r.data, st_ = d.stats || {}, ok = (d.bridges || []).find(b => b.status === 'approved');
  const groups = ok?.groups || [];
  const lede = ok?.link_state === 'linked'
    ? `Tužka čte ${groups.length ? groups.map(g => '<b>' + esc(g.name) + '</b>').join(', ') : 'Signal'} · dnes ${count(st_.today || 0, 'zpráva', 'zprávy', 'zpráv')}${st_.last_message_at ? ' · poslední ' + esc(ago(Date.parse(st_.last_message_at))) : ''}`
    : 'Tužka jen čte týmovou skupinu a každý večer ve 21:00 udělá seznam, co se řešilo a co udělat.';
  const canSum = WRITES && ['owner', 'editor'].includes(d.role) && st_.total > 0;
  const sumBtn = canSum ? `<button type="button" class="btn btn-sm" data-act="sig-sum" ${s.busy ? 'disabled' : ''}>${icon('spark', 15)}${s.busy ? 'Shrnuji…' : 'Shrnout dnešek'}</button>` : '';

  const files = new Map((d.files || []).map(f => [f.id, f]));
  const days = [...new Set((d.summaries || []).map(x => x.day))];
  const tabs = `<div class="seg sig-tabs" >${[['shrnuti', 'Shrnutí'], ['soubory', 'Soubory' + (d.files?.length ? NB + '(' + d.files.length + ')' : '')]].map(([k, l]) =>
    `<button type="button" aria-pressed="${s.tab === k}" data-act="sig-tab" data-arg="${k}">${l}</button>`).join('')}</div>`;

  const res = d.last_result?.errors?.length ? `<p class="small zal-warn">${icon('alert', 14)}Poslední shrnutí: ${esc(d.last_result.errors[0])}</p>` : '';
  const body = s.tab === 'soubory'
    ? (d.files?.length ? `<div class="sig-files">${d.files.map(fileCard).join('')}</div>` : `<section class="card"><p class="muted">Zatím žádné soubory.</p></section>`)
    : days.length ? (st_.total && !days.includes(pragueDay()) ? `<section class="sig-day"><h2 class="h3">${esc(dayLabel(pragueDay()))}</h2>
        <p class="small muted">Shrnutí vznikne ve 21:00.</p>
        <button type="button" class="btn btn-sm btn-quiet" data-act="sig-day" data-arg="${esc(pragueDay())}" aria-expanded="${s.day === pragueDay()}">${icon(s.day === pragueDay() ? 'chevD' : 'chevR', 15)}Zprávy dne</button>
        ${s.day === pragueDay() ? dayMessages(pragueDay()) : ''}</section>` : '') + days.map(day => `<section class="sig-day"><h2 class="h3">${esc(dayLabel(day))}</h2>
        ${(d.summaries || []).filter(x => x.day === day).map(x => summaryCard(x, files)).join('')}
        <button type="button" class="btn btn-sm btn-quiet" data-act="sig-day" data-arg="${esc(day)}" aria-expanded="${s.day === day}">${icon(s.day === day ? 'chevD' : 'chevR', 15)}Zprávy dne</button>
        ${s.day === day ? dayMessages(day) : ''}</section>`).join('')
    : `<section class="card"><p class="muted">${st_.total ? 'První shrnutí vznikne dnes ve 21:00. Můžete ho udělat i hned tlačítkem nahoře.' : 'Zatím žádné zprávy. Jakmile Tužku přidáte do skupiny, začne číst.'}</p>
        ${st_.total ? `<button type="button" class="btn btn-sm btn-quiet" data-act="sig-day" data-arg="${esc(pragueDay())}">${icon('chevR', 15)}Dnešní zprávy</button>${s.day ? dayMessages(s.day) : ''}` : ''}</section>`;

  return `<div class="page sig">${head(lede, sumBtn)}${setup(d)}${res}${tabs}${body}
    <p class="small muted zal-foot">Tužka v Signalu nic nepíše. Zprávy se po 90 dnech mažou, shrnutí a ponechané soubory zůstávají.${d.role === 'owner' && WRITES ? ` <button type="button" class="btn-link" data-act="sig-pause">${d.enabled ? 'Pozastavit čtení' : 'Znovu zapnout čtení'}</button>` : ''}</p></div>`;
}

const focusing = new Set(); // položky, které se právě propojují s Focusem
const findItem = arg => { const [sid, i] = arg.split(':').map(Number); const s = (use('signal', () => data.signalOverview()).data?.summaries || []).find(x => x.id === sid); return { sid, i, s, it: s?.items?.[i] }; };

export default {
  title: () => 'Shrnutí ze Signalu',
  render,
  act: {
    'sig-reload': () => reload('signal'),
    'sig-tab': el => { st().tab = el.dataset.arg; set({}); },
    'sig-day': el => { const s = st(); s.day = s.day === el.dataset.arg ? null : el.dataset.arg; set({}); },
    'sig-cap': el => { st().edit = el.dataset.arg ? Number(el.dataset.arg) : null; set({}); },
    'sig-cap-save': async f => {
      const id = Number(f.dataset.arg), v = f.querySelector('input').value;
      try { await data.signalFileSet(id, v, null); st().edit = null; toast('Popisek uložen'); reload('signal'); } catch (e) { toast(errMsg(e), { tone: 'warn', ico: 'alert' }); }
    },
    'sig-keep': async el => {
      const f = (use('signal', () => data.signalOverview()).data?.files || []).find(x => x.id === Number(el.dataset.arg)); if (!f) return;
      try { await data.signalFileSet(f.id, null, !f.kept); toast(f.kept ? 'Soubor se po 90 dnech smaže' : 'Soubor zůstane natrvalo'); reload('signal'); } catch (e) { toast(errMsg(e), { tone: 'warn', ico: 'alert' }); }
    },
    'sig-done': async el => {
      const { sid, i } = findItem(el.dataset.arg);
      try { await data.signalItemSet(sid, i, el.checked, null); reload('signal'); } catch (e) { el.checked = !el.checked; toast(errMsg(e), { tone: 'warn', ico: 'alert' }); }
    },
    'sig-focus': async el => {
      const { sid, i, it } = findItem(el.dataset.arg); if (!it || it.task_id || focusing.has(el.dataset.arg)) return;
      focusing.add(el.dataset.arg); el.disabled = true; // propojený stav po reloadu tlačítko skryje
      const title = it.text + (it.who ? ' (' + it.who + ')' : '');
      store.actions.addTask(title);
      const t = [...store.get().tasks].reverse().find(x => x.title === title);
      try { await data.signalItemSet(sid, i, null, t?.id || 'focus'); toast('Přidáno do Focusu na stránce Dnes'); reload('signal'); } catch (e) { if (t) store.actions.removeTask(t.id); focusing.delete(el.dataset.arg); el.disabled = false; toast(errMsg(e), { tone: 'warn', ico: 'alert' }); }
    },
    'sig-bridge': async el => {
      const [id, status] = el.dataset.arg.split(':');
      if (status === 'approved' && !(await confirm({ title: 'Schválit server?', body: 'Server pak bude číst zprávy ze Signalu skupin, kam Tužku přidáte, a ukládat je do adminu. Schvalte jen server, který jste právě zakládali.', ok: 'Schválit', el: 'sig-potvrdit' }))) return;
      try { await data.signalBridgeSet(id, status); toast(status === 'approved' ? 'Server schválen, za chvíli se ukáže QR kód' : 'Server odmítnut'); reload('signal'); } catch (e) { toast(errMsg(e), { tone: 'warn', ico: 'alert' }); }
    },
    'sig-sum': async () => {
      const s = st(); if (s.busy) return; s.busy = true; set({});
      try { const d = await data.signalSummarize(pragueDay()); toast(d.chats?.length ? 'Shrnutí hotové' : 'Dnes zatím nic ke shrnutí'); } catch (e) { toast(errMsg(e), { tone: 'warn', ico: 'alert', ms: 9000 }); }
      s.busy = false; reload('signal');
    },
    'sig-pause': async () => {
      const d = use('signal', () => data.signalOverview()).data; if (!d) return;
      try { await data.signalPause(!d.enabled); toast(d.enabled ? 'Čtení pozastaveno' : 'Čtení zapnuto'); reload('signal'); } catch (e) { toast(errMsg(e), { tone: 'warn', ico: 'alert' }); }
    },
  },
};
