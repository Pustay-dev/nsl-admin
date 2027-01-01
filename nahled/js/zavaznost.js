// Závažnost P1–P5 v Inboxu (Jakub 24. 12.). Stupeň dává třídění mailů, člověk ho může opravit.
// Kdo zprávu řeší (bot / schválí člověk / člověk) určují pevná pravidla v databázi (private.support_handler).
// Samostatné odesílání řídí server (private.support_auto_send), tady se jen ukazuje jeho stav.
import { esc, count, NB } from './format.js';
import { icon } from './icons.js';
import { WRITES } from './config.js';
import { data } from './data/index.js';
import { use } from './remote.js';

export const P = {
  1: ['Kritické', 'právník, ČOI, podvod, cizí údaje, zaplaceno bez objednávky'],
  2: ['Vážné', 'peníze zpět, reklamace, nedodrželi jsme slib, naštvaný zákazník'],
  3: ['Střední', 'změna objednávky nebo delší klidné čekání'],
  4: ['Nízké', 'běžný dotaz na stav, cenu nebo postup'],
  5: ['Bez dopadu', 'poděkování, pochvala, nabídky'],
};
const KDO = { bot: 'Tužka by zvládla sama', approve: 'Koncept schválí člověk', human: 'Řeší člověk', none: 'Neodpovídá se' };

// Závažnost konverzace = nejvážnější nevyřízená zpráva; u vyřízené poslední roztříděná.
export function konv(c) {
  const src = c.open.length ? c.open : c.msgs, known = src.filter(m => m.zavaznost);
  if (!known.length) return null;
  return c.open.length ? known.reduce((a, m) => (m.zavaznost <= a.zavaznost ? m : a)) : known[known.length - 1];
}
// Náš vlastní návrh (smer 'out') se netřídí. Otevřená zpráva bez stupně déle než 20 minut = třídění nefunguje. Bere se jako vážná, ať ji člověk přečte.
const nezatrideno = c => c.open.some(m => m.smer !== 'out' && !m.zavaznost && Date.now() - new Date(m.kdy).getTime() > 20 * 60e3);
export const poradi = c => Math.min(konv(c)?.zavaznost || 3, nezatrideno(c) ? 2 : 5);

const neznamy = '<span class="th-p p2" title="Zprávu se nepodařilo zařadit, přečtěte ji prosím">P?</span>';
export const stitek = c => { const m = konv(c); return nezatrideno(c) && !(m?.zavaznost <= 2) ? neznamy : m ? `<span class="th-p p${m.zavaznost}" title="${esc(P[m.zavaznost][0] + (m.zavaznostProc ? ': ' + m.zavaznostProc : ''))}">P${m.zavaznost}</span>` : ''; };

export function radek(c) {
  const m = konv(c);
  if (!m) return nezatrideno(c) ? `<div class="conv-sev" data-el="zavaznost"><span class="sev-pick p2">Závažnost neznámá</span><span class="small muted">Zprávu se nepodařilo zařadit, <b>přečtěte ji prosím</b></span></div>` : '';
  const ids = (c.open.length ? c.open : [m]).map(x => x.id).join(','), lze = WRITES && data.supportSeverity;
  return `<div class="conv-sev" data-el="zavaznost">${lze
    ? `<label class="sev-pick p${m.zavaznost}"><span class="sr">Závažnost</span><select class="select" data-change="in-sev" data-arg="${esc(ids)}" data-k="in-sev-${esc(c.key)}">${Object.entries(P).map(([k, [l]]) => `<option value="${k}" ${Number(k) === m.zavaznost ? 'selected' : ''}>P${k} ${l}</option>`).join('')}</select></label>`
    : `<span class="sev-pick p${m.zavaznost}">P${m.zavaznost} ${P[m.zavaznost][0]}</span>`}
    <span class="small muted">${[m.zavaznostProc && !m.zavaznostKdo && esc(m.zavaznostProc), m.zavaznostKdo && 'upraveno ručně', m.resi && `<b>${KDO[m.resi]}</b>${m.resi === 'approve' && m.resiProc ? ` (${esc(m.resiProc)})` : ''}`].filter(Boolean).join(' · ')}</span></div>`;
}

export const filtr = (base, on) => {
  const n = p => base.filter(c => konv(c)?.zavaznost === p).length, ps = [1, 2, 3, 4, 5].filter(p => n(p) || on === p);
  return ps.length ? `<div class="chips in-tags" role="group" aria-label="Závažnost" data-el="filtr-zavaznost">${ps.map(p => `<button type="button" class="chip" aria-pressed="${on === p}" data-act="in-sevf" data-arg="${p}" title="${esc(P[p][1])}">P${p} ${P[p][0]} <span class="n">${n(p)}</span></button>`).join('')}</div>` : '';
};

// Přehled: kolik čeho přišlo za 7 dní a jak by si Tužka vedla bez kontroly.
const samaText = a => !a?.on ? 'Zatím se jen měří. Tužka sama nic neodesílá.'
  : a.sent >= a.max ? `Zkouška skončila: Tužka sama odpověděla na ${a.sent} poděkování a dál čeká na vás.`
    : `Zkouška běží: Tužka sama odpovídá jen na poděkování, zatím ${a.sent} z ${a.max}. Do 10 minut můžete odpovědět dřív vy.`;
export function prehled() {
  const r = use('sev-stats', () => data.supportSeverityStats(7)), s = r.data;
  const head = `<header class="page-head"><div class="titles"><h1>Závažnost zpráv</h1><p class="lede">Posledních 7${NB}dní, v${NB}závorce 7${NB}dní předtím.</p></div>
    <div class="actions"><button type="button" class="btn" data-act="sev-off">${icon('arrowL', 18)}Zpět do Inboxu</button></div></header>`;
  if (!s) return `<div class="page inbox">${head}<section class="card">${r.status === 'error' ? `<p>${esc(r.error?.message || 'Přehled se nepodařilo načíst.')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  const h = s.handlers || {}, bot = h.bot || 0, all = Object.values(h).reduce((a, b) => a + b, 0), pc = s.bot_checked ? Math.round(s.bot_same / s.bot_checked * 100) : null;
  return `<div class="page inbox sev">${head}
    <section class="card" data-el="zavaznost-pocty"><h2>Kolik čeho přišlo</h2><ul class="sev-rows">${(s.levels || []).map(l => `<li><span class="th-p p${l.p}">P${l.p}</span><span class="grow"><b>${P[l.p][0]}</b><span class="muted small">${esc(P[l.p][1])}</span></span>
      <span class="sev-n"><b>${l.n}</b> <span class="muted small">(${l.prev})</span><span class="muted small">${l.median_h != null ? `obvykle za ${String(l.median_h).replace('.', ',')}${NB}h` : ''}</span></span></li>`).join('')}</ul></section>
    <section class="card" data-el="zavaznost-bot"><h2>Co by Tužka zvládla sama</h2>
      <p>${count(bot, 'zpráva', 'zprávy', 'zpráv')} z${NB}${all} splňuje pravidla (P4 a P5, klidný zákazník, žádné peníze ani změna objednávky).</p>
      <p>${pc == null ? 'Zatím není co porovnat.' : `Z${NB}${s.bot_checked} odeslaných odpovědí jste <b>${s.bot_same} (${pc}${NB}%)</b> pustili beze změny. Ostatní jste před odesláním upravili.`}</p>
      <p class="muted small">${samaText(s.auto)}</p></section></div>`;
}
