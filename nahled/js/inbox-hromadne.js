// Inbox: hromadná kontrola (Jakub 9. 12.: „něco jako Várka na inbox“). One pending reply at a time: the customer's
// message on the left, Tužka's reply on the right (editable), Schválit a odeslat (A) / Přeskočit (S) / Odpovězeno jinak.
// Replies with Tužka steps or support actions (refund, sleva, Mini) are not sent from here: they open in the conversation,
// where the steps run before the mail. Each send is the usual admin_support_approve (guarded, audited).
import { ui, set, toast, confirm } from './ui.js';
import { esc, count, NB } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use, reload } from './remote.js';
import { WRITES } from './config.js';
import { KAT, tShort } from './live.js';
import { KROK } from './screens/tuzka.js';
import { toolbar, preview } from './richtext.js';

const B = (ui.f.inBulk ||= { on: false, idx: 0, skip: new Set(), done: 0, ed: {}, busy: false });
export const isOn = () => B.on;
const grow = el => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 560) + 'px'; };

function queue(all) {
  return (all || []).filter(m => m.stav === 'awaiting_approval' && m.koncept?.stav === 'pending' && !B.skip.has(m.id))
    .sort((a, b) => Date.parse(a.kdy) - Date.parse(b.kdy)); // oldest first
}
const blockers = (k, d) => [
  ...(d.tuzka?.kroky || []).map(p => KROK[p.typ] || p.typ),
  ...(d.akce || []).filter(a => a.stav === 'proposed').map(a => 'Akce: ' + a.druh),
  ...(/\{\{/.test(k.body) ? ['V textu je nevyplněné pole {{…}}'] : []),
  ...(d.prilohy_odpovedi ? ['Odpověď má přiložené soubory'] : []), // shown and synced only in the conversation
];

export function render(all) {
  const q = queue(all);
  if (B.idx >= q.length) B.idx = Math.max(0, q.length - 1);
  const head = `<header class="page-head"><div class="titles"><h1>Inbox · hromadná kontrola</h1><p class="lede">${q.length ? `<b>${count(q.length, 'odpověď čeká', 'odpovědi čekají', 'odpovědí čeká')}</b>, nejstarší první. ${WRITES ? 'Schvalujte <kbd>A</kbd>, přeskočte <kbd>S</kbd>.' : ''}` : 'Žádná odpověď nečeká na schválení.'}${B.done ? ` <span class="muted">Teď odesláno ${B.done}.</span>` : ''}</p></div>
    <div class="actions"><button type="button" class="btn" data-act="ib-off" data-el="zpet-inbox">${icon('arrowL', 18)}Zpět do Inboxu</button></div></header>`;
  if (!q.length) return `<div class="page inbox">${head}<section class="card rv-done"><h2>Hotovo</h2><p class="ink2">${B.skip.size ? `Přeskočeno ${count(B.skip.size, 'zpráva', 'zprávy', 'zpráv')}.` : 'Všechny koncepty jsou vyřízené.'}</p>
    <div class="row center">${B.skip.size ? '<button type="button" class="btn" data-act="ib-reset">Projít přeskočené</button>' : ''}<button type="button" class="btn btn-primary" data-act="ib-off">Zpět do Inboxu</button></div></section></div>`;
  const m = q[B.idx], r = use('message:' + m.id, () => data.message(m.id)), d = r.data?.koncepty?.[0];
  const strip = `<div class="ib-strip" role="tablist" aria-label="Fronta">${q.map((x, n) => `<button type="button" class="chip ${n === B.idx ? 'is-current' : ''}" aria-pressed="${n === B.idx}" data-act="ib-go" data-arg="${n}" title="${esc(x.predmet || '')}">${esc(x.objednavka || x.od || '?')}</button>`).join('')}</div>`;
  if (!r.data) return `<div class="page inbox">${head}${strip}<section class="card"><div class="skeleton sk-block"></div></section></div>`;
  for (const x of [q[B.idx + 1]]) if (x) use('message:' + x.id, () => data.message(x.id)); // preload the next one
  const k = (B.ed[d?.id] ||= d ? { subject: d.predmet || '', body: d.text || '' } : null);
  const why = d && k ? blockers(k, d) : ['Koncept chybí'];
  const left = `<section class="card ib-msg" data-el="zprava-zakaznika"><div class="row"><span class="grow"><b>${esc(r.data.od || '')}</b> <span class="muted small">${esc(r.data.email || '')}</span></span>${r.data.objednavka ? `<a class="btn btn-sm" href="#/inbox?o=${esc(String(r.data.objednavka).replace(/\D/g, ''))}">${icon('box', 16)}${esc(r.data.objednavka)}</a>` : ''}</div>
      <p class="muted tiny">${tShort(r.data.kdy)} · ${esc(r.data.predmet || '')}</p>
      ${r.data.smer === 'out' ? '<p class="muted small">Interní záznam, zákazník nepsal. Mail začínáme my.</p>' : ''}<div class="ib-text">${esc(r.data.text_zakaznika || '').replace(/\n/g, '<br>')}</div>
      ${r.data.prilohy?.length ? `<p class="muted small">${icon('link', 14)} ${count(r.data.prilohy.length, 'příloha', 'přílohy', 'příloh')}, otevřete v konverzaci</p>` : ''}</section>`;
  const right = `<section class="card ib-draft" data-el="koncept"><div class="row"><span class="grow"><b>Odpověď od Tužky</b> <span class="muted small">${esc(KAT[d?.kategorie] || '')}${d?.jistota != null ? ` · jistota ${Math.round(d.jistota * 100)}${NB}%` : ''}</span></span></div>
      ${d?.tuzka?.shrnuti ? `<p class="note">${icon('spark', 16)}<span>${esc(d.tuzka.shrnuti)}</span></p>` : ''}
      ${k ? `<input class="input" data-input="ib-subj" data-k="ib-subj" value="${esc(k.subject)}" aria-label="Předmět">
      ${toolbar('ib-body')}<textarea class="textarea" id="ib-body" data-input="ib-body" data-k="ib-body" data-autosize data-rt rows="8" aria-label="Text odpovědi">${esc(k.body)}</textarea>${preview('ib-body', k.body)}` : ''}
      ${why.length ? `<div class="note warn">${icon('alert', 18)}<p><b>Tady se neodešle:</b> ${esc(why.join(', '))}. Otevřete konverzaci, kroky se tam provedou před odesláním.</p></div>` : ''}
      <div class="rv-actions">${WRITES && !why.length ? `<button type="button" class="btn btn-lg btn-primary" data-act="ib-send" data-el="schvalit-odeslat" ${B.busy || !k?.body.trim() || !k?.subject.trim() ? 'disabled' : ''}>${icon('send', 18)}${B.busy ? 'Odesílám…' : 'Schválit a odeslat'}<kbd>A</kbd></button>` : ''}
        <button type="button" class="btn btn-lg ${why.length ? 'btn-primary' : ''}" data-act="ib-open" data-arg="${esc(m.id)}">${icon('chat', 18)}Otevřít konverzaci</button>
        <button type="button" class="btn btn-lg" data-act="ib-skip">Přeskočit<kbd>S</kbd></button></div>
      <div class="rv-nav"><button type="button" class="btn btn-quiet btn-sm" data-act="ib-go" data-arg="${B.idx - 1}" ${B.idx === 0 ? 'disabled' : ''}>${icon('arrowL', 16)}Předchozí</button><span class="muted tiny">${B.idx + 1} z${NB}${q.length}</span>
        <button type="button" class="btn btn-quiet btn-sm" data-act="ib-answered" title="Odpověděli jste jinak (telefon, vlastní mail). Koncept se zahodí.">Odpovězeno jinak</button>
        <button type="button" class="btn btn-quiet btn-sm" data-act="ib-go" data-arg="${B.idx + 1}" ${B.idx >= q.length - 1 ? 'disabled' : ''}>Další${icon('arrowR', 16)}</button></div></section>`;
  return `<div class="page inbox ib">${head}${strip}<div class="ib-grid">${left}${right}</div></div>`;
}

const cur = () => { const q = queue(use('inbox', data.inbox).data); return { q, m: q[B.idx] }; };
export const act = {
  'ib-on': () => { B.on = true; B.idx = 0; B.done = 0; set({}); },
  'ib-off': () => { B.on = false; reload('inbox'); set({}); },
  'ib-reset': () => { B.skip.clear(); B.idx = 0; set({}); },
  'ib-go': el => { const n = Number(el.dataset.arg); if (n >= 0) { B.idx = n; set({}); } },
  'ib-open': el => { B.on = false; location.hash = '#/inbox/' + el.dataset.arg; set({}); },
  'ib-skip': () => { const { m } = cur(); if (m) B.skip.add(m.id); set({}); },
  'ib-answered': async () => {
    const { m } = cur(); if (!m) return;
    if (!(await confirm({ title: 'Označit jako odpovězené?', ok: 'Označit', el: 'potvrdit-odpovezene', body: '<p>Koncept Tužky se zahodí a zákazníkovi nic neodejde.</p>' }))) return;
    try { await data.supportSetStatus(m.id, 'answered'); B.skip.add(m.id); toast('Označeno jako odpovězené'); reload('inbox'); }
    catch (e) { toast(e.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
  },
  'ib-send': async () => {
    const { m } = cur(); if (!m || B.busy) return;
    const r = use('message:' + m.id, () => data.message(m.id)), d = r.data?.koncepty?.[0], k = d && B.ed[d.id];
    if (!d || !k || blockers(k, d).length || !k.body.trim() || !k.subject.trim()) return;
    if (!B.ok && !(await confirm({ title: 'Schválit a odeslat odpověď?', ok: 'Odeslat', el: 'potvrdit-hromadne', body: `<p>Odejde na ${esc(r.data.email || 'zákazníka')} do minuty. V téhle kontrole se už dál potvrzovat nebude, každé <kbd>A</kbd> rovnou odešle.</p>` }))) return;
    B.ok = true; B.busy = true; set({});
    try { await data.supportApprove(d.id, k.subject.trim(), k.body.trim(), []); delete B.ed[d.id]; B.skip.add(m.id); B.done++; toast('Odesláno, odejde do minuty', { ico: 'send' }); reload('inbox'); reload('message:' + m.id); reload('overview'); }
    catch (e) { toast(e.message || 'Schválení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    finally { B.busy = false; set({}); }
  },
};
export const input = {
  'ib-subj': el => { const { m } = cur(); const d = m && use('message:' + m.id, () => data.message(m.id)).data?.koncepty?.[0]; if (d && B.ed[d.id]) { B.ed[d.id].subject = el.value; } },
  'ib-body': el => { grow(el); const { m } = cur(); const d = m && use('message:' + m.id, () => data.message(m.id)).data?.koncepty?.[0]; if (d && B.ed[d.id]) { const had = !!B.ed[d.id].body.trim(); B.ed[d.id].body = el.value; if (had !== !!el.value.trim()) set({}); } },
};
export function keys(e) {
  if (!B.on || !WRITES || e.target.closest?.('input,textarea')) return false;
  const k = e.key.toLowerCase();
  if (k === 'a') { e.preventDefault(); act['ib-send'](); return true; }
  if (k === 's') { e.preventDefault(); act['ib-skip'](); return true; }
  return false;
}
