// Inbox: hromadná kontrola (Jakub 9. 12.: „něco jako Várka na inbox“). One pending reply at a time: the customer's
// message on the left, Tužka's reply on the right (editable), Schválit a odeslat (A) / Přeskočit (S) / Odpovězeno jinak.
// Replies with Tužka steps or support actions (refund, sleva, Mini) are not sent from here: they open in the conversation,
// where the steps run before the mail. Each send is the usual admin_support_approve (guarded, audited).
import { ui, set, toast, confirm } from './ui.js';
import { esc, count, NB } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use, reload, peek } from './remote.js';
import { zprava, obnov, hlaska, vcas, oznacVyrizene, konceptOdeslan } from './zpravy-data.js';
import { conversations, uprava, ulozUpravu, zapomenUpravu, schval, zmenaKonverzaci } from './screens/inbox.js';
import { WRITES } from './config.js';
import { KAT, AKCE, tShort } from './live.js';
import { KROK } from './screens/tuzka.js';
import { toolbar, preview } from './richtext.js';

// id = zpráva, na kterou se člověk dívá. Fronta se může na pozadí změnit, akce ale vždy patří té, která je na obrazovce.
const B = (ui.f.inBulk ||= { on: false, id: null, od: 0, skip: new Set(), done: 0, busy: false });
export const isOn = () => B.on;
const grow = el => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 560) + 'px'; };

// Jedna konverzace = jedna položka (nejnovější koncept), ať zákazník nedostane dvě odpovědi za sebou. Nejdřív nejdéle čekající.
function queue(all) {
  return conversations(all || []).map(c => { const m = [...c.open].reverse().find(x => x.stav === 'awaiting_approval' && x.koncept?.stav === 'pending'); return m && { ...m, cekaji: c.open.length, odKdy: c.oldestOpen }; })
    .filter(m => m && !B.skip.has(m.id)).sort((a, b) => Date.parse(a.odKdy) - Date.parse(b.odKdy));
}
const pozice = q => Math.max(0, q.findIndex(x => x.id === B.id));
const ukaz = id => { if (B.id !== id) { B.id = id; B.od = Date.now(); } };
const blockers = (k, d, m) => [
  ...(m?.cekaji > 1 ? [`Zákazník čeká na odpověď na víc zpráv (${m.cekaji})`] : []),
  ...(d.tuzka?.kroky || []).map(p => KROK[p.typ] || p.typ),
  ...(d.akce || []).filter(a => a.stav === 'proposed').map(a => 'Akce: ' + (AKCE[a.druh] || a.druh)),
  ...(/\{\{/.test(k.body) ? ['V textu je nevyplněné pole {{…}}'] : []),
  ...(k.busy ? ['Nahrávají se přílohy'] : []),
  ...(d.prilohy_odpovedi || k.files?.length ? ['Odpověď má přiložené soubory'] : []), // shown and synced only in the conversation
];

export function render(all) {
  const q = queue(all), zmizela = B.id && !B.busy && q.length && !q.some(x => x.id === B.id) && !B.skip.has(B.id);
  if (zmizela) { B.id = null; setTimeout(() => toast('Zprávu, kterou jste měli otevřenou, mezitím vyřídil někdo jiný nebo přišla novější. Tohle je další.', { ico: 'alert', ms: 7000 }), 0); }
  if (q.length && !q.some(x => x.id === B.id)) ukaz(q[Math.min(B.poz || 0, q.length - 1)].id);
  const idx = B.poz = pozice(q);
  const head = `<header class="page-head"><div class="titles"><h1>Zprávy · hromadná kontrola</h1><p class="lede">${q.length ? `<b>${count(q.length, 'odpověď čeká', 'odpovědi čekají', 'odpovědí čeká')}</b>, nejstarší první. ${WRITES ? '<span class="ib-klavesy">Schvalujte <kbd>A</kbd>, přeskočte <kbd>S</kbd>.</span>' : ''}` : 'Žádná odpověď nečeká na schválení.'}${B.done ? ` <span class="muted">Teď odesláno ${B.done}.</span>` : ''}</p></div>
    <div class="actions"><button type="button" class="btn" data-act="ib-off" data-el="zpet-inbox">${icon('arrowL', 18)}Zpět do zpráv</button></div></header>`;
  if (!q.length) return `<div class="page inbox">${head}<section class="card rv-done"><h2>Hotovo</h2><p class="ink2">${B.skip.size ? `Přeskočeno ${count(B.skip.size, 'zpráva', 'zprávy', 'zpráv')}.` : 'Všechny koncepty jsou vyřízené.'}</p>
    <div class="row center">${B.skip.size ? '<button type="button" class="btn" data-act="ib-reset">Projít přeskočené</button>' : ''}<button type="button" class="btn btn-primary" data-act="ib-off">Zpět do zpráv</button></div></section></div>`;
  const m = q[idx], r = zprava(m.id), d = r.data?.koncepty?.[0];
  const strip = `<div class="ib-strip" role="tablist" aria-label="Fronta">${q.map((x, n) => `<button type="button" class="chip ${n === idx ? 'is-current' : ''}" aria-pressed="${n === idx}" data-act="ib-go" data-arg="${esc(x.id)}" title="${esc(x.predmet || '')}">${esc(x.objednavka || x.od || '?')}</button>`).join('')}</div>`;
  if (!r.data) return `<div class="page inbox">${head}${strip}<section class="card">${r.status === 'error' ? `<p>${esc(hlaska(r.error, 'Zprávu se nepodařilo načíst.'))}</p><div class="row"><button type="button" class="btn" data-act="ib-znovu" data-arg="${esc(m.id)}">Zkusit znovu</button><button type="button" class="btn" data-act="ib-skip" data-arg="${esc(m.id)}">Přeskočit</button></div>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  if (q[idx + 1] && !peek('message:' + q[idx + 1].id)) zprava(q[idx + 1].id); // další se načte dopředu
  const k = d ? uprava(d, m, null) : null; // stejný rozepsaný text jako v konverzaci
  const why = d && k ? blockers(k, d, m) : ['Koncept chybí'];
  const left = `<section class="card ib-msg" data-el="zprava-zakaznika"><div class="row"><span class="grow"><b>${esc(r.data.od || '')}</b> <span class="muted small">${esc(r.data.email || '')}</span></span>${r.data.objednavka ? `<a class="btn btn-sm" href="#/inbox?o=${esc(String(r.data.objednavka).replace(/\D/g, ''))}">${icon('box', 16)}${esc(r.data.objednavka)}</a>` : ''}</div>
      <p class="muted tiny">${tShort(r.data.kdy)} · ${esc(r.data.predmet || '')}</p>
      <div class="ib-text">${esc(r.data.text_zakaznika || '').replace(/\n/g, '<br>')}</div>
      ${r.data.prilohy_chyba ? '<p class="small txt-bad">Přílohy se nepodařilo načíst. Otevřete konverzaci a zkuste to znovu.</p>' : ''}
      ${r.data.prilohy?.length ? `<p class="muted small">${icon('link', 14)} ${count(r.data.prilohy.length, 'příloha', 'přílohy', 'příloh')}, otevřete v konverzaci</p>` : ''}</section>`;
  const right = `<section class="card ib-draft" data-el="koncept"><div class="row"><span class="grow"><b>Odpověď od Tužky</b> <span class="muted small">${esc(KAT[d?.kategorie] || '')}${d?.jistota != null ? ` · jistota ${Math.round(d.jistota * 100)}${NB}%` : ''}</span></span></div>
      ${d?.tuzka?.shrnuti ? `<p class="note">${icon('spark', 16)}<span>${esc(d.tuzka.shrnuti)}</span></p>` : ''}
      ${k ? `<input class="input" data-input="ib-subj" data-k="ib-subj" value="${esc(k.subject)}" aria-label="Předmět">
      ${toolbar('ib-body')}<textarea class="textarea" id="ib-body" data-input="ib-body" data-k="ib-body" data-autosize data-rt rows="8" aria-label="Text odpovědi">${esc(k.body)}</textarea>${preview('ib-body', k.body)}` : ''}
      ${why.length ? `<div class="note warn">${icon('alert', 18)}<p><b>Odtud neodejde.</b> ${esc(why.join(', '))}. Otevřete konverzaci a odešlete ji tam.</p></div>` : ''}
      <div class="rv-actions">${WRITES && !why.length ? `<button type="button" class="btn btn-lg btn-primary" data-act="ib-send" data-arg="${esc(m.id)}" data-el="schvalit-odeslat" ${B.busy ? 'aria-busy="true"' : ''} ${B.busy || !k?.body.trim() || !k?.subject.trim() ? 'disabled' : ''}>${icon('send', 18)}${B.busy ? 'Odesílám…' : 'Schválit a odeslat'}<kbd>A</kbd></button>` : ''}
        <button type="button" class="btn btn-lg ${why.length ? 'btn-primary' : ''}" data-act="ib-open" data-arg="${esc(m.id)}">${icon('chat', 18)}Otevřít konverzaci</button>
        <button type="button" class="btn btn-lg" data-act="ib-skip" data-arg="${esc(m.id)}" ${B.busy ? 'disabled' : ''}>Přeskočit<kbd>S</kbd></button></div>
      <div class="rv-nav"><button type="button" class="btn btn-quiet btn-sm" data-act="ib-go" data-arg="${esc(q[idx - 1]?.id || '')}" ${idx === 0 || B.busy ? 'disabled' : ''}>${icon('arrowL', 16)}Předchozí</button><span class="muted tiny">${idx + 1} z${NB}${q.length}</span>
        <button type="button" class="btn btn-quiet btn-sm" data-act="ib-answered" data-arg="${esc(m.id)}" ${B.busy ? 'disabled' : ''} title="Odpověděli jste jinak (telefon, vlastní mail). Koncept se zahodí.">Odpovězeno jinak</button>
        <button type="button" class="btn btn-quiet btn-sm" data-act="ib-go" data-arg="${esc(q[idx + 1]?.id || '')}" ${idx >= q.length - 1 || B.busy ? 'disabled' : ''}>Další${icon('arrowR', 16)}</button></div></section>`;
  return `<div class="page inbox ib">${head}${strip}<div class="ib-grid">${left}${right}</div></div>`;
}

const cur = () => { const q = queue(use('inbox', data.inbox).data); return { q, m: q.find(x => x.id === B.id) || null }; };
const uprav = () => { const { m } = cur(), d = m && peek('message:' + m.id)?.koncepty?.[0]; return d ? { d, k: uprava(d, m, null), m } : null; };
// Pryč z fronty a hned další v pořadí (B.poz drží místo ve frontě).
const pryc = id => { B.skip.add(id); };
export const act = {
  'ib-on': () => { B.on = true; B.id = null; B.poz = 0; B.done = 0; set({}); },
  'ib-off': () => { B.on = false; reload('inbox'); set({}); },
  'ib-reset': () => { B.skip.clear(); B.id = null; B.poz = 0; set({}); },
  'ib-go': el => { if (el.dataset.arg && !B.busy) { ukaz(el.dataset.arg); set({}); } },
  'ib-znovu': el => obnov([el.dataset.arg]),
  'ib-open': el => { B.on = false; location.hash = '#/inbox/' + el.dataset.arg; set({}); },
  'ib-skip': el => { const id = el?.dataset?.arg || B.id; if (B.busy || !id || id !== B.id) return; pryc(id); set({}); },
  'ib-answered': async el => {
    const { m } = cur(); if (!m || B.busy || (el?.dataset?.arg && el.dataset.arg !== m.id)) return;
    if (!(await confirm({ title: 'Označit jako odpovězené?', ok: 'Označit', el: 'potvrdit-odpovezene', body: `<p>${esc(m.od || 'Zákazník')}${m.objednavka ? ' · ' + esc(m.objednavka) : ''}. Koncept Tužky se zahodí a zákazníkovi nic neodejde.</p>` }))) return;
    B.busy = true; set({});
    try { await vcas(data.supportSetStatus(m.id, 'answered')); pryc(m.id); toast('Označeno jako odpovězené'); reload('inbox'); }
    catch (e) { toast(hlaska(e, 'Nepovedlo se.'), { tone: 'warn', ico: 'alert', ms: 7000 }); }
    finally { B.busy = false; set({}); }
  },
  'ib-send': async el => {
    const u = uprav(); if (!u || B.busy || (el?.dataset?.arg && el.dataset.arg !== u.m.id)) return;
    const { m, d, k } = u, r = peek('message:' + m.id);
    if (konceptOdeslan(d.id) || k.sending || blockers(k, d, m).length || !k.body.trim() || !k.subject.trim()) return;
    if (!B.ok && !(await confirm({ title: 'Schválit a odeslat odpověď?', ok: 'Odeslat', el: 'potvrdit-hromadne', body: `<p>Odejde do minuty na <b>${esc(r.email || 'zákazníka')}</b>. V téhle kontrole se už dál potvrzovat nebude, každé <kbd>A</kbd> rovnou odešle.</p>` }))) return;
    if (B.busy || B.id !== m.id || k.sending || blockers(k, d, m).length || !k.body.trim() || !k.subject.trim()) return; // během potvrzování se obrazovka změnila
    B.ok = true; B.busy = true; k.sending = true; const subject = k.subject.trim(), body = k.body.trim(); set({});
    try {
      const jak = await schval(m.id, d.id, subject, body, []);
      zmenaKonverzaci([m.id], d.id); pryc(m.id); if (jak !== 'driv' || body === (d.text || '').trim()) zapomenUpravu(d.id);
      if (jak === 'driv' && !k.nejiste) toast('Na tuhle zprávu už odpověděl někdo jiný. Podruhé nic neodešlo.', { tone: 'warn', ico: 'alert', ms: 8000 });
      else { B.done++; toast(`Odesláno: ${m.od || r.email}. Odejde do minuty.`, { ico: 'send' }); }
      reload('inbox'); obnov([m.id]); reload('overview');
    } catch (e) { k.sending = false; if (e.nejiste) { k.nejiste = true; obnov([m.id]); } if (/^SUPPORT_DRAFT_NOT_/.test(e.code || '')) { reload('inbox'); obnov([m.id]); } toast(hlaska(e, 'Schválení se nepovedlo.'), { tone: 'warn', ico: 'alert', ms: 8000 }); }
    finally { B.busy = false; set({}); }
  },
};
export const input = {
  'ib-subj': el => { const u = uprav(); if (u) { const had = !!u.k.subject.trim(); u.k.subject = el.value; ulozUpravu(u.d.id); if (had !== !!el.value.trim()) set({}); } },
  'ib-body': el => { grow(el); const u = uprav(); if (u) { const had = !!u.k.body.trim(); u.k.body = el.value; ulozUpravu(u.d.id); if (had !== !!el.value.trim()) set({}); } },
};
export function keys(e) {
  if (!B.on || !WRITES || e.target.closest?.('input,textarea,[contenteditable]')) return false;
  const k = e.key.toLowerCase(); if (k !== 'a' && k !== 's') return false;
  e.preventDefault();
  if (B.busy || e.repeat || Date.now() - B.od < 700) { B.od = Date.now(); return true; } // podržená nebo bušená klávesa nesmí vyřídit další, ještě nepřečtenou
  act[k === 'a' ? 'ib-send' : 'ib-skip'](); return true;
}
