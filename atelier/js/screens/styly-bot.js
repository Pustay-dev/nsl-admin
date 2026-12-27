// Návrhář stylů: the Claude style bot's proposals on the Styly screen.
// The bot only submits review packets (Style Director). Here the owner decides with the same guarded RPC as the
// current admin (admin_director_decide, owner + MFA): "Otestovat" starts the paid private tests, "Zveřejnit" changes
// the live catalogue in one transaction. Nothing happens without a click.
import { toast, confirm } from '../ui.js';
import { akce, zamceno, jeVlastnik, det, otevreno, naTelefonu, chybaText } from './ostatni-spolecne.js';
import { esc, kc, count, dateLong } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const BOT = 'scheduled-creative-director';
const busy = { has: id => zamceno('sb:' + id) };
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
    const shots = t?.status === 'done' && otevreno('sb-co:' + p.id, !paid) ? (t.slots || []).filter(s => s.ok && s.path).map(s => shot(s.path)).join('') : '';
    return `<li class="bot-act"><div class="row"><b>${esc(a.label)}</b>${t ? `<span class="badge ${t.status === 'done' ? 'ok' : t.status === 'failed' || t.status === 'needs_review' ? 'bad' : 'neutral'}">${esc(TEST[t.status] || t.status)}</span>` : ''}</div>
      <p class="small">${esc(a.reason)}</p><p class="muted tiny">${esc(a.evidence)}</p>${shots ? `<div class="bot-shots">${shots}</div>` : ''}
      ${a.qa?.notes ? `<p class="muted tiny">Kontrola bota: ${esc(a.qa.notes)}</p>` : ''}</li>`;
  }).join('');
  const verdict = p.bot?.note ? `<div class="note">${icon('eye', 18)}<p><b>Bot po testu:</b> ${esc(p.bot.note)}</p></div>` : '';
  const testing = running(p);
  const state = open ? '' : testing ? '<span class="badge warn">testuje se, bot výsledky zkontroluje (do ~20 min)</span>'
    : `<span class="badge ${p.status === 'applied' ? 'ok' : 'neutral'}">${p.status === 'applied' ? 'schváleno ' + esc(when(p.decided_at)) : p.status === 'rejected' ? 'zamítnuto' : 'ignorováno'}</span>`;
  const nic = busy.has(p.id);
  const foot = open && !jeVlastnik() ? '<p class="muted small">Rozhoduje vlastník.</p>' : open ? `<p class="muted small">${paid ? `Zaplatí se testovací obrázky, nejvýš ${esc(b.image_calls_max)}. Na webu se nic nezmění.` : 'Zákazníci změnu uvidí na webu do pár minut.'}</p><div class="actions">
      <button type="button" class="btn" data-act="sb-decide" data-arg="${esc(p.id)}" data-v="no" ${busy.has(p.id) ? 'disabled' : ''}>Zamítnout</button>
      <button type="button" class="btn btn-primary" data-act="sb-decide" data-arg="${esc(p.id)}" data-v="yes" ${busy.has(p.id) ? 'disabled' : ''}>${nic ? 'Zapisuji…' : paid ? `Otestovat za ${kc(price)}` : 'Zveřejnit na webu'}</button></div>` : '';
  return `<article class="bot-prop${open ? ' is-open' : ''}" data-el="navrh-${esc(p.id)}">
    <div class="row"><span class="badge ${paid ? 'warn' : 'lilac'}">${esc(STAGE[stage] || stage)}</span>${state}<span class="muted tiny">${esc(when(p.created_at))}</span></div>
    <h3>${esc(b.title)}</h3><p class="small">${esc(b.summary)}</p>${verdict}${rows ? `<details class="bot-co" ${det('sb-co:' + p.id, !paid)}><summary class="small" data-k="sb-co-${esc(p.id)}">Co se změní (${b.actions.length})</summary><ul class="bot-acts">${rows}</ul></details>` : ''}${foot}</article>`;
}

export function botSection() {
  if (!data.styleBotList) return '';
  const r = use('style-bot', data.styleBotList);
  if (r.status !== 'ok') return `<section class="card" data-el="navrhar-stylu"><div class="card-head"><h2>Návrhář stylů</h2></div><p class="muted small">${r.status === 'error' ? 'Návrhy se nepodařilo načíst. ' + esc(chybaText(r.error)) : 'Načítám návrhy…'}</p>${r.status === 'error' ? '<button type="button" class="btn btn-sm" data-act="sb-reload">Zkusit znovu</button>' : ''}</section>`;
  const mine = (r.data || []).filter(p => p.created_by === BOT);
  const open = mine.filter(p => p.status === 'review' && new Date(p.expires_at) > new Date());
  const busyNow = mine.filter(running);
  const recent = mine.filter(p => !open.includes(p) && !busyNow.includes(p)).slice(0, 15);
  // Telefon: sbalené, ať je katalog hned po ruce. Kolik čeká, je vidět i tak.
  const tel = naTelefonu(), hlava = `<h2>Návrhář stylů</h2><span class="meta">${open.length ? count(open.length, 'čeká na vás', 'čekají na vás', 'čeká na vás') : 'nic nečeká'}</span>`;
  return `<${tel ? `details ${det('sb-vse')}` : 'section'} class="card sb-karta" data-el="navrhar-stylu">
    ${tel ? `<summary data-k="sb-vse">${hlava}</summary>` : `<div class="card-head">${hlava}</div>`}
    <details class="how" ${det('sb-how')}><summary class="small">Jak to funguje</summary><p class="muted small">Každý den v${'\u00a0'}7:00 bot navrhne lepší verze slabých stylů a nové styly. Otestovat = placené testy na 3${'\u00a0'}fotkách, Zveřejnit = až testy projdou. Bez vašeho kliknutí se nic nezveřejní ani nezaplatí. Nevyřízený návrh ráno nahradí nový.</p></details>
    ${open.map(proposal).join('')}${busyNow.map(proposal).join('')}${recent.length ? `<details class="bot-old" ${det('sb-old')}><summary class="small" data-k="sb-old">Staré návrhy (${recent.length})</summary>${otevreno('sb-old') ? recent.map(proposal).join('') : ''}</details>` : ''}
  </${tel ? 'details' : 'section'}>`;
}

export const botActs = {
  'sb-reload': () => reload('style-bot'),
  'sb-decide': async el => {
    const id = el.dataset.arg, yes = el.dataset.v === 'yes'; if (busy.has(id)) return;
    const p = (use('style-bot', data.styleBotList).data || []).find(x => x.id === id); if (!p) return;
    const paid = p.body?.phase === 'production', co = (p.body?.actions || []).map(a => `<li>${esc(a.label)}</li>`).join('');
    const ok = await confirm(yes
      ? { title: paid ? 'Spustit placené testy?' : 'Zveřejnit na webu?', ok: paid ? `Otestovat za ${kc(Number(p.body.estimated_cost_czk) || 0)}` : 'Zveřejnit na webu',
          body: `<p><b>${esc(p.body.title)}</b></p>${co ? `<ul class="os-co">${co}</ul>` : ''}<p>${paid ? `Vytvoří se nejvýš ${esc(p.body.image_calls_max)} obrázků, odhad ${kc(Number(p.body.estimated_cost_czk) || 0)}. Peníze se už nevrátí. Zákazníci nic neuvidí.` : 'Zákazníci změnu uvidí do pár minut. Když cokoli nesedí, nezmění se nic. Tlačítko zpět na to není.'}</p>` }
      : { title: 'Zamítnout návrh?', ok: 'Zamítnout', tone: 'danger', body: `<p><b>${esc(p.body.title)}</b></p><p>Nic se nezmění ani nezaplatí. Vrátit to nejde, bot ale pošle další návrhy.</p>` });
    if (!ok) return;
    if (await akce('sb:' + id, 'style-bot', () => data.directorDecide(id, p.fingerprint, yes))) {
      toast(yes ? (paid ? 'Testy běží, výsledky do 15 minut' : 'Zveřejněno, na webu do pár minut') : 'Zamítnuto');
      if (yes && !paid) reload('styles');
    }
  },
};
