// Návrhář stylů: the Claude style bot's proposals on the Styly screen.
// The bot only submits review packets (Style Director). Here the owner decides with the same guarded RPC as the
// current admin (admin_director_decide, owner + MFA): "Otestovat" starts the paid private tests, "Zveřejnit" changes
// the live catalogue in one transaction. Nothing happens without a click.
import { set, toast, confirm } from '../ui.js';
import { esc, kc, dateLong } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const BOT = 'scheduled-creative-director';
const busy = new Set();
const STAGE = { test: 'Krok 1 ze 2: otestovat', 'test-new': 'Krok 1 ze 2: otestovat nový styl', launch: 'Krok 2 ze 2: zveřejnit', 'launch-new': 'Krok 2 ze 2: zveřejnit nový styl' };
const TEST = { queued: 'čeká', dispatched: 'běží', done: 'hotovo', failed: 'selhal', needs_review: 'nejasné' };
const when = t => `${dateLong(new Date(t).getTime())} ${new Date(t).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}`;

function shot(path) {
  const r = use('sbimg:' + path, () => data.signed(path, 'prompt-tests'));
  return r.data ? `<a href="${esc(r.data)}" target="_blank" rel="noopener" class="bot-shot"><img src="${esc(r.data)}" alt="Testovací portrét" loading="lazy"></a>` : '<span class="bot-shot is-empty"></span>';
}

// approved tests the bot has not reviewed yet (it checks every 15 min); shown with the open ones so nothing looks lost
const running = p => p.status === 'applied' && p.body?.phase === 'production' && !p.bot && Date.now() - new Date(p.decided_at).getTime() < 2 * 864e5;

function proposal(p) {
  const b = p.body || {}, stage = b.bot?.stage || b.phase, open = p.status === 'review' && new Date(p.expires_at) > new Date();
  const paid = b.phase === 'production', price = Number(b.estimated_cost_czk) || 0;
  const tests = new Map((p.tests || []).map(t => [t.variant_id, t]));
  const rows = (b.actions || []).map(a => {
    const t = a.kind === 'test' ? tests.get(a.patch?.variant_id) : null;
    const shots = t?.status === 'done' ? (t.slots || []).filter(s => s.ok && s.path).map(s => shot(s.path)).join('') : '';
    return `<li class="bot-act"><div class="row"><b>${esc(a.label)}</b>${t ? `<span class="badge ${t.status === 'done' ? 'ok' : t.status === 'failed' || t.status === 'needs_review' ? 'bad' : 'neutral'}">${esc(TEST[t.status] || t.status)}</span>` : ''}</div>
      <p class="small">${esc(a.reason)}</p><p class="muted tiny">${esc(a.evidence)}</p>${shots ? `<div class="bot-shots">${shots}</div>` : ''}
      ${a.qa?.notes ? `<p class="muted tiny">Kontrola bota: ${esc(a.qa.notes)}</p>` : ''}</li>`;
  }).join('');
  const verdict = p.bot?.note ? `<div class="note">${icon('eye', 18)}<p><b>Bot po testu:</b> ${esc(p.bot.note)}</p></div>` : '';
  const testing = running(p);
  const state = open ? '' : testing ? '<span class="badge warn">testuje se, bot výsledky zkontroluje (do ~20 min)</span>'
    : `<span class="badge ${p.status === 'applied' ? 'ok' : 'neutral'}">${p.status === 'applied' ? 'schváleno ' + esc(when(p.decided_at)) : p.status === 'rejected' ? 'zamítnuto' : 'ignorováno'}</span>`;
  const foot = open ? `<div class="actions">
      <button type="button" class="btn" data-act="sb-decide" data-arg="${esc(p.id)}" data-v="no" ${busy.has(p.id) ? 'disabled' : ''}>Zamítnout</button>
      <button type="button" class="btn btn-primary" data-act="sb-decide" data-arg="${esc(p.id)}" data-v="yes" ${busy.has(p.id) ? 'disabled' : ''}>${paid ? `Otestovat (≈ ${kc(price)})` : 'Zveřejnit'}</button></div>` : '';
  return `<article class="bot-prop${open ? ' is-open' : ''}" data-el="navrh-${esc(p.id)}">
    <div class="row"><span class="badge ${paid ? 'warn' : 'lilac'}">${esc(STAGE[stage] || stage)}</span>${state}<span class="muted tiny">${esc(when(p.created_at))}</span></div>
    <h3>${esc(b.title)}</h3><p class="small">${esc(b.summary)}</p>${verdict}<ul class="bot-acts">${rows}</ul>${foot}</article>`;
}

export function botSection() {
  if (!data.styleBotList) return '';
  const r = use('style-bot', data.styleBotList);
  if (r.status !== 'ok') return `<section class="card" data-el="navrhar-stylu"><div class="card-head"><h2>Návrhář stylů</h2></div><p class="muted small">${r.status === 'error' ? esc(r.error?.message || 'Návrhy se nepodařilo načíst.') : 'Načítám návrhy…'}</p></section>`;
  const mine = (r.data || []).filter(p => p.created_by === BOT);
  const open = mine.filter(p => p.status === 'review' && new Date(p.expires_at) > new Date());
  const busyNow = mine.filter(running);
  const recent = mine.filter(p => !open.includes(p) && !busyNow.includes(p)).slice(0, 15);
  return `<section class="card" data-el="navrhar-stylu">
    <div class="card-head"><h2>Návrhář stylů</h2><span class="meta">${open.length ? open.length + ' čeká na vás' : 'nic nečeká'}</span></div>
    <details class="how"><summary class="small">Jak to funguje</summary><p class="muted small">Každý den v${'\u00a0'}7:00 bot navrhne lepší verze slabých stylů a nové styly. Otestovat = placené testy na 3${'\u00a0'}fotkách, Zveřejnit = až testy projdou. Bez vašeho kliknutí se nic nezveřejní ani nezaplatí. Nevyřízený návrh ráno nahradí nový.</p></details>
    ${open.map(proposal).join('')}${busyNow.map(proposal).join('')}${recent.length ? `<details class="bot-old"><summary class="small">Staré návrhy (${recent.length})</summary>${recent.map(proposal).join('')}</details>` : ''}
  </section>`;
}

export const botActs = {
  'sb-decide': async el => {
    const id = el.dataset.arg, yes = el.dataset.v === 'yes';
    const p = (use('style-bot', data.styleBotList).data || []).find(x => x.id === id); if (!p) return;
    const paid = p.body?.phase === 'production';
    const ok = await confirm(yes
      ? { title: paid ? 'Spustit placené testy?' : 'Zveřejnit na webu?', ok: paid ? 'Otestovat' : 'Zveřejnit',
          body: `<p>${esc(p.body.title)}</p><p class="muted small">${paid ? `Max ${esc(p.body.image_calls_max)} obrázků, odhad ${kc(Number(p.body.estimated_cost_czk) || 0)}. Výsledky uvidí jen admin.` : 'Změna katalogu proběhne najednou; když cokoli nesedí, nezmění se nic.'}</p>` }
      : { title: 'Zamítnout návrh?', ok: 'Zamítnout', tone: 'danger', body: `<p>${esc(p.body.title)}</p>` });
    if (!ok) return;
    busy.add(id); set({});
    try {
      await data.directorDecide(id, p.fingerprint, yes);
      toast(yes ? (paid ? 'Testy běží, výsledky do ~15 minut' : 'Zveřejněno') : 'Zamítnuto');
      reload('style-bot'); if (yes && !paid) reload('styles');
    } catch (err) { toast(err.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    finally { busy.delete(id); set({}); }
  },
};
