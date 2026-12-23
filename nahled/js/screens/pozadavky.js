// Požadavky (Jakub 24. 12.: „nadiktuju, co chci, a jedním klikem schválím“): formulář → Stavitel → nezávislý Kontrolor → náhled → Nasadit.
// Vše řídí Edge admin-vyvoj a tabulka private.dev_requests; rozhoduje jen vlastník. Tenhle soubor agenti měnit nesmí.
import { ui, set, toast, confirm, refresh } from '../ui.js';
import { esc, ago, count } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { DATA } from '../config.js';
import { auth } from '../auth.js';

const KEY = 'dev-requests', DRAFT = 'atelier.pozadavek';
const st = () => (ui.f.poz ||= { draft: readDraft(), note: {}, edit: null, busy: {}, sending: false });
const readDraft = () => { try { return localStorage.getItem(DRAFT) || ''; } catch { return ''; } };
const saveDraft = t => { st().draft = t; try { t ? localStorage.setItem(DRAFT, t) : localStorage.removeItem(DRAFT); } catch { /* soukromé okno */ } };
export const isOwner = () => DATA === 'mock' || auth.who?.role === 'owner';
export const load = () => (data.devRequests && isOwner() ? use(KEY, () => data.devRequests()) : null);
const rows = () => load()?.data?.rows || [];
export const waiting = () => rows().filter(r => MINE.includes(r.status) || stuck(r)).length;

// stav → [barva, název, co se děje]
const STAV = {
  new: ['neutral', 'Ve frontě', 'Čeká, až na něj přijde řada.'],
  building: ['info', 'Staví se', 'Claude píše změnu a zkouší ji.'],
  reviewing: ['info', 'Kontroluje se', 'Druhý, nezávislý Claude hledá chyby a rizika.'],
  ready: ['warn', 'Čeká na vás', ''],
  deploying: ['info', 'Nasazuje se', 'Změna jde do adminu.'],
  live: ['ok', 'V adminu', 'Do deseti minut ji uvidí všichni.'],
  reverted: ['neutral', 'Vráceno', 'Admin je na tomhle místě jako předtím.'],
  blocked: ['bad', 'Zastaveno', ''],
  failed: ['bad', 'Nepovedlo se', ''],
  rejected: ['neutral', 'Zahozeno', ''],
};
const MINE = ['ready', 'blocked', 'failed'], RUN = ['deploying', 'reviewing', 'building', 'new'];
const stuck = r => ['building', 'reviewing'].includes(r.status) && Date.now() - Date.parse(r.run_at) > 90 * 60e3;
const btn = (act, id, label, ico, cls = '', busy = false) => `<button type="button" class="btn ${cls}" data-act="${act}" data-arg="${esc(id)}" ${busy ? 'disabled' : ''}>${ico ? icon(ico, 16) : ''}${label}</button>`;

const shots = r => (r.shots || []).length ? `<div class="nav-shots" role="group" aria-label="Fotky před a po" tabindex="0">${r.shots.map((x, i) => `<button type="button" class="nav-shot" data-act="poz-zoom" data-arg="${esc(r.id)}" data-i="${i}" aria-label="${esc('Zvětšit: ' + (x.label || 'fotka ' + (i + 1)))}">
    ${x.url ? `<img src="${esc(x.url)}" alt="" decoding="async">` : '<span class="nav-noimg muted small">Fotku se nepodařilo načíst</span>'}${x.label ? `<span class="nav-cap">${esc(x.label)}</span>` : ''}</button>`).join('')}</div>` : '';

const CHECKS = [['kod', 'Kód'], ['bezpecnost', 'Bezpečnost'], ['soukromi', 'Soukromí'], ['databaze', 'Databáze']];
const checks = r => {
  const c = CHECKS.filter(([k]) => r.review?.[k]); if (!c.length) return '';
  return `<details class="poz-more"><summary><span class="poz-checks">${c.map(([k, l]) => `<span class="${r.review[k].ok ? 'is-ok' : 'is-bad'}">${icon(r.review[k].ok ? 'check' : 'x', 14)}${l}</span>`).join('')}</span></summary>
    ${c.map(([k, l]) => `<p><b>${l}:</b> ${esc(r.review[k].text || (r.review[k].ok ? 'V pořádku.' : 'Neprošlo.'))}</p>`).join('')}${r.tests ? `<p><b>Vyzkoušeno:</b> ${esc(r.tests)}</p>` : ''}</details>`;
};
const flags = r => (Array.isArray(r.flags) ? r.flags : []).map(f => `<p class="nav-warn">${icon('alert', 18)}<span>${esc(f)}</span></p>`).join('');

// Databázová změna má vlastní souhlas. Souhlas ji nespustí: provede ji Claude ve vlákně a teprve pak jde nasadit.
const sqlMsg = r => `Požadavek ${r.id}: proveď schválenou databázovou změnu.`;
function sqlBox(r, busy) {
  if (!r.sql) return '';
  const s = r.sql_status;
  return `<div class="poz-sql"><p class="poz-sql-h">${icon('alert', 18)}<b>Tahle změna zasahuje i do databáze</b></p>
    <p class="small">${{ pending: 'Potřebuje zvláštní souhlas. Bez něj nejde nasadit.', approved: 'Souhlas máme. Teď ji musí provést Claude: zkopírujte zprávu a vložte ji do vlákna.', applied: 'Provedeno, můžete nasadit.' }[s] || ''}</p>
    ${r.review?.databaze?.text ? `<p class="small">${esc(r.review.databaze.text)}</p>` : ''}
    <details class="poz-more"><summary>Přesné znění</summary><pre class="vd-text small">${esc(r.sql)}</pre></details>
    ${s === 'pending' && r.status === 'ready' ? btn('poz-sql', r.id, 'Souhlasím se změnou databáze', 'check', '', busy) : s === 'approved' ? btn('poz-copy', r.id, 'Zkopírovat zprávu', 'link') : ''}</div>`;
}

function buttons(r, busy) {
  const id = r.id, f = st();
  if (f.edit === id) return `<div class="field poz-edit"><label for="poz-note-${id}">Co má být jinak?</label><textarea class="textarea" id="poz-note-${id}" rows="3" maxlength="2000" data-k="poz-note-${id}" data-input="poz-note" data-arg="${id}" placeholder="Třeba: písmo větší a tlačítko doprava">${esc(f.note[id] || '')}</textarea>
      <div class="nav-btns">${btn('poz-changes', id, 'Poslat k úpravě', 'send', 'btn-primary', busy)}${mic('n' + id)}${btn('poz-edit', '', 'Zrušit', '', 'btn-quiet')}</div></div>`;
  const edit = btn('poz-edit', id, 'Upravit', 'pencil', '', busy), drop = btn('poz-reject', id, 'Zahodit', 'trash', 'btn-quiet', busy);
  if (r.status === 'ready') {
    const wait = r.sql && r.sql_status !== 'applied';
    return `<div class="nav-btns">${btn('poz-approve', id, busy ? 'Nasazuji…' : 'Nasadit do adminu', 'check', 'btn-primary', busy || wait)}
      ${r.preview ? `<a class="btn" href="${esc(previewUrl(id))}" target="_blank" rel="noopener">${icon('eye', 16)}Vyzkoušet</a>` : ''}${edit}${drop}</div>
      ${r.preview ? '<p class="small muted nav-hint">Při zkoušení se pracuje s živými daty, změny se ukládají doopravdy.</p>' : ''}`;
  }
  if (r.status === 'blocked' || r.status === 'failed' || stuck(r)) return `<div class="nav-btns">${btn('poz-retry', id, 'Zkusit znovu', 'refresh', '', busy)}${stuck(r) ? '' : edit}${drop}</div>`;
  if (r.status === 'live') return `<div class="nav-btns">${btn('poz-revert', id, busy ? 'Vracím…' : 'Vrátit zpět', 'undo', '', busy)}</div>`;
  if (['new', 'building', 'reviewing'].includes(r.status)) return `<div class="nav-btns">${drop}</div>`;
  return '';
}
const previewUrl = id => new URL((location.pathname.includes('/pozadavek/') ? '../../' : '../') + 'pozadavek/' + id + '/', location.href).href;

function card(r) {
  const [tone, lab, txt] = STAV[r.status] || ['neutral', r.status, ''], busy = !!st().busy[r.id];
  const why = r.error || (stuck(r) ? 'Trvá to moc dlouho, nejspíš se to zaseklo.' : '');
  return `<article class="card nav-card poz-card" data-el="pozadavek-${esc(r.id)}">
    <header class="nav-h"><p class="poz-top small muted"><span class="badge ${tone}">${lab}</span><span>č. ${esc(r.id)} · ${esc(ago(Date.parse(r.updated_at)))}</span></p>
      <h2>${esc(r.title || r.body)}</h2>${r.summary ? `<p class="nav-sum">${esc(r.summary)}</p>` : txt ? `<p class="nav-sum">${txt}</p>` : ''}</header>
    ${why ? `<p class="nav-warn">${icon('alert', 18)}<span>${esc(why)}</span></p>` : ''}${flags(r)}${shots(r)}${checks(r)}${sqlBox(r, busy)}${buttons(r, busy)}
    <details class="poz-more"><summary>Zadání a průběh</summary><p>${esc(r.body)}</p>${r.note ? `<p><b>Úprava:</b> ${esc(r.note)}</p>` : ''}
      <p class="nav-foot small">${[[r.build_url, 'Jak se to stavělo'], [r.review_url, 'Jak se to kontrolovalo'], [r.pr_number ? 'https://github.com/Pustay-dev/nsl-admin/pull/' + r.pr_number : '', 'Změna na GitHubu']].filter(x => /^https:\/\//.test(x[0] || '')).map(([u, l]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${icon('link', 14)}${l}</a>`).join('')}</p></details>
  </article>`;
}

// ---------- diktování (stejně jako v Chatu: prohlížeč, jinak nahrání a přepis na našem serveru) ----------
const D = { on: null, busy: null, stop: null, broken: false };
const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const canRec = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && data.chatDictate);
const get = k => (k === 'new' ? st().draft : st().note[k.slice(1)] || '');
const put = (k, t) => { k === 'new' ? saveDraft(t) : (st().note[k.slice(1)] = t); const el = document.querySelector(`[data-k="${k === 'new' ? 'poz-new' : 'poz-note-' + k.slice(1)}"]`); if (el) { el.value = t; el.scrollTop = el.scrollHeight; } };
const join = (a, b) => (a && b && !/\s$/.test(a) ? a + ' ' : a) + b;
const mic = k => (SR() || canRec() ? `<button type="button" class="btn${D.on === k ? ' poz-rec' : ''}" data-act="poz-mic" data-arg="${esc(k)}" aria-pressed="${D.on === k}" ${D.busy ? 'disabled' : ''}>${icon('mic', 16)}${D.busy === k ? 'Přepisuji…' : D.on === k ? 'Hotovo' : 'Diktovat'}</button>` : '');
const micEnd = () => { D.on = null; D.stop = null; refresh(); };
function listen(k) {
  const R = SR(); if (!R || D.broken) return record(k);
  const sr = new R(), base = get(k); sr.lang = 'cs-CZ'; sr.continuous = true; sr.interimResults = true;
  sr.onresult = e => put(k, join(base, [...e.results].map(x => x[0].transcript).join('').trim()));
  sr.onerror = e => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    if (canRec()) { D.broken = true; sr.onend = null; return record(k); }
    toast('Diktování teď nejde, napište to prosím.', { ico: 'alert' });
  };
  sr.onend = micEnd;
  try { sr.start(); D.on = k; D.stop = () => sr.stop(); } catch { micEnd(); }
  refresh();
}
async function record(k) {
  let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { micEnd(); return toast('Povolte mikrofon pro tuto stránku v nastavení prohlížeče.', { ico: 'alert', ms: 5000 }); }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t)), mr = new MediaRecorder(s, mime ? { mimeType: mime } : {}), parts = [];
  mr.ondataavailable = e => e.data.size && parts.push(e.data);
  mr.onstop = async () => {
    s.getTracks().forEach(t => t.stop()); D.on = null; D.stop = null; D.busy = k; refresh();
    try { put(k, join(get(k), (await data.chatDictate(new Blob(parts, { type: (mr.mimeType || 'audio/webm').split(';')[0] }))).trim())); }
    catch (e) { toast(e?.message || 'Přepis se nepovedl.', { ico: 'alert' }); }
    D.busy = null; refresh();
  };
  mr.start(250); D.on = k; D.stop = () => mr.state !== 'inactive' && mr.stop(); setTimeout(() => D.on === k && D.stop?.(), 120e3); refresh();
}

const form = () => { const f = st(); return `<section class="card poz-form" data-el="novy-pozadavek"><div class="field"><label for="poz-new">Co chcete v adminu změnit nebo přidat?</label>
    <textarea class="textarea" id="poz-new" rows="4" maxlength="4000" data-k="poz-new" data-input="poz-new" placeholder="Třeba: v Objednávkách chci vidět, kdy balík dorazil">${esc(f.draft)}</textarea></div>
    <div class="nav-btns">${btn('poz-send', '', f.sending ? 'Odesílám…' : 'Odeslat', 'send', 'btn-primary', f.sending)}${mic('new')}</div>
    <p class="small muted nav-hint">Do adminu nic nejde bez vašeho kliku. Platby, vratky, zákaznická data a web odsud změnit nejde.</p></section>`; };

function render() {
  const r = load(), all = r?.data?.rows || [], mine = all.filter(x => MINE.includes(x.status) || stuck(x)), run = all.filter(x => RUN.includes(x.status) && !stuck(x)).sort((a, b) => RUN.indexOf(a.status) - RUN.indexOf(b.status) || a.id - b.id), rest = all.filter(x => !mine.includes(x) && !run.includes(x));
  const head = lede => `<header class="page-head"><div class="titles"><h1>Požadavky</h1><p class="lede">${lede}</p></div><div class="actions"><button type="button" class="btn btn-icon" data-act="poz-reload" aria-label="Obnovit" title="Obnovit">${icon('refresh', 18)}</button></div></header>`;
  if (!r) return `<div class="page">${head('Zatím jen pro vlastníka.')}</div>`;
  const sect = (t, l) => (l.length ? `<section class="poz-sect"><h2 class="poz-h">${t}</h2><div class="nav-list">${l.map(card).join('')}</div></section>` : '');
  return `<div class="page navrhy pozadavky">${head(!r.data ? (r.status === 'error' ? 'Nepodařilo se načíst.' : 'Načítám…') : mine.length ? `<b>${count(mine.length, 'věc čeká', 'věci čekají', 'věcí čeká')}</b> na vás.` : run.length ? 'Pracuje se, nic po vás teď nechceme.' : 'Napište nebo nadiktujte, co chcete.')}
    ${r.status === 'error' ? `<section class="card"><p class="muted">${esc(r.error?.message || '')}</p></section>` : ''}
    ${sect('Čeká na vás', mine)}${form()}${sect('Pracuje se', run)}
    ${rest.length ? `<details class="poz-more poz-done" ${mine.length || run.length ? '' : 'open'}><summary>Hotové (${rest.length})</summary><div class="nav-list">${rest.map(card).join('')}</div></details>` : ''}</div>`;
}

// Prohlížeč fotek přes celou obrazovku
const Z = { id: null, i: 0 };
const zoomHtml = () => {
  const im = rows().find(x => String(x.id) === Z.id)?.shots || [], x = im[Z.i]; if (!x) return '';
  return `<div class="layer-back lb-back" data-act="modal-cancel"></div><div class="lightbox" role="dialog" aria-modal="true" aria-label="${esc(x.label || 'Fotka')}" data-layer><img class="zoomable" src="${esc(x.url || '')}" alt="${esc(x.label || 'Fotka')}">
    <span class="lb-note tiny">${esc(x.label || '')}${im.length > 1 ? ` · ${Z.i + 1}/${im.length}` : ''}</span>
    ${im.length > 1 ? `<button type="button" class="btn btn-icon nav-lb nav-lb-l" data-act="poz-step" data-arg="-1" aria-label="Předchozí fotka">${icon('arrowL')}</button><button type="button" class="btn btn-icon nav-lb nav-lb-r" data-act="poz-step" data-arg="1" aria-label="Další fotka">${icon('arrowR')}</button>` : ''}
    <button type="button" class="btn btn-icon lb-x" data-act="modal-cancel" aria-label="Zavřít" data-autofocus>${icon('x')}</button></div>`;
};

const bad = e => toast(e?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 });
async function run(id, work, ok) {
  const f = st(); if (f.busy[id]) return;
  f.busy[id] = true; set({});
  try { await work(); if (ok) toast(ok, { ico: 'check' }); } catch (e) { bad(e); }
  delete f.busy[id]; reload(KEY);
}
// Po každém kroku se zkusí spustit další požadavek z fronty; když server ještě nemá klíče, řekne se to.
const kick = async () => { const k = await data.devCall('kick'); if (k?.reason === 'NOT_CONFIGURED') toast('Uloženo. Spustí se, až budou na serveru vložené klíče.', { ms: 6000 }); };
const change = (id, action, note, ok) => run(id, async () => { await data.devRequestSet(Number(id), action, note); if (action === 'reject') await data.devCall('clean', Number(id)); await kick(); }, ok);

export default {
  title: () => 'Požadavky',
  render,
  input: { 'poz-new': el => saveDraft(el.value), 'poz-note': el => { st().note[el.dataset.arg] = el.value; } },
  act: {
    'poz-reload': () => reload(KEY),
    'poz-mic': el => { if (D.busy) return; if (D.on) D.stop?.(); else listen(el.dataset.arg); },
    'poz-send': async () => {
      const f = st(), t = f.draft.trim(); if (f.sending) return; D.stop?.();
      if (t.length < 5) return toast('Napište aspoň pár slov.', { ms: 2500 });
      f.sending = true; set({});
      try { await data.devRequestAdd(t, 'pozadavky', matchMedia('(max-width: 640px)').matches ? 'telefon' : 'pc'); saveDraft(''); put('new', ''); toast('Požadavek je ve frontě.', { ico: 'check' }); await kick(); } catch (e) { bad(e); }
      f.sending = false; reload(KEY);
    },
    'poz-approve': el => run(el.dataset.arg, () => data.devCall('approve', Number(el.dataset.arg)), 'Nasazeno. Do deseti minut to uvidí všichni.'),
    'poz-revert': async el => { const id = el.dataset.arg; if (await confirm({ title: 'Vrátit změnu zpět?', body: '<p>Admin bude na tomhle místě jako předtím. Ostatní pozdější změny zůstanou.</p>', ok: 'Vrátit zpět' })) run(id, () => data.devCall('revert', Number(id)), 'Vráceno. Do deseti minut je admin jako předtím.'); },
    'poz-reject': async el => { const id = el.dataset.arg; if (await confirm({ title: 'Zahodit požadavek?', body: '<p>Do adminu se nic nedostane.</p>', ok: 'Zahodit' })) change(id, 'reject', null, 'Zahozeno.'); },
    'poz-retry': el => change(el.dataset.arg, 'retry', null, 'Zkouší se znovu.'),
    'poz-edit': el => { D.stop?.(); st().edit = Number(el.dataset.arg) || null; set({}); },
    'poz-changes': el => {
      const id = el.dataset.arg, note = (st().note[id] || '').trim(); D.stop?.();
      if (note.length < 3) return toast('Napište, co má být jinak.', { ms: 2500 });
      st().edit = null; delete st().note[id]; change(id, 'changes', note, 'Posláno k úpravě.');
    },
    'poz-sql': async el => { const id = el.dataset.arg; if (await confirm({ title: 'Souhlasíte se změnou databáze?', body: '<p>Souhlas se jen zapíše. Změnu pak provede Claude ve vlákně, teprve potom půjde nasadit.</p>', ok: 'Souhlasím' })) run(id, () => data.devRequestSet(Number(id), 'sql_ok'), 'Souhlas uložen.'); },
    'poz-copy': el => { const t = sqlMsg({ id: el.dataset.arg }); (navigator.clipboard?.writeText(t) || Promise.reject()).then(() => toast('Zkopírováno, vložte do vlákna'), () => toast('Napište do vlákna: ' + t, { ms: 12000 })); },
    'poz-zoom': el => { Z.id = el.dataset.arg; Z.i = Number(el.dataset.i); set({ modal: { type: 'custom', over: true, html: zoomHtml } }); },
    'poz-step': el => { const n = rows().find(x => String(x.id) === Z.id)?.shots?.length || 1; Z.i = (Z.i + Number(el.dataset.arg) + n) % n; set({}); },
  },
};
