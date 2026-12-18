// Tužka: talk about production and support over live data. The model only reads (through the data layer);
// anything that would change production comes back as "Návrh kroku", which Jakub copies into the project thread.
import { ui, set, toast } from '../ui.js';
import { esc, NB } from '../format.js';
import { icon } from '../icons.js';
import { artInbox } from '../art.js';
import { chat, chats, current, select, closeChat, available, send, reset, execute, restore } from '../tuzka.js';
import { confirm } from '../ui.js';
import { WRITES } from '../config.js';
import { mode } from '../data/index.js';

export const KROK = { qc_approve: 'Schválit portrét do tisku', qc_reject: 'Vrátit portrét k úpravě', support_approve: 'Schválit a odeslat odpověď zákazníkovi',
  poslat_zpet: 'Poslat portrét zpět do výroby s komentářem', uvolnit_hold: 'Uvolnit pozastavení objednávky', zastavit_auto: 'Zastavit automatické odeslání do tisku',
  gls_priradit: 'Přiřadit GLS číslo k objednávce', mail_vyresit: 'Vyřešit mail do tiskárny', zmena_adresy: 'Změnit doručovací adresu', zmena_velikosti: 'Změnit velikost plátna',
  nahradit_prilohou: 'Nahradit portrét obrázkem z mailu', vymenit_portret: 'Vyměnit portrét za jiný z galerie' };
export const DANGER = new Set(['qc_reject', 'poslat_zpet', 'zastavit_auto']);
const IDEAS = ['Co dnes hoří nejvíc?', 'Které objednávky čekají na číslo GLS nejdéle?', 'Projdi se mnou odpovědi čekající na schválení.', 'Stihneme kontrolu do uzávěrky 20. 12.?'];

function answer(m, i) {
  const at = m.text.search(/Návrh kroku:/i), main = at >= 0 ? m.text.slice(0, at).trim() : m.text, step = at >= 0 ? m.text.slice(at).trim() : '';
  const html = s => esc(s).replace(/\[([^\]\n]+)\]\((https:\/\/[^\s)"<]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  return `<li class="msg tz"><div class="bubble">${html(main) || '…'}${m.pending ? '<span class="typing" aria-label="Tužka píše"></span>' : ''}</div>
    ${step ? `<div class="step" data-el="navrh-kroku"><p>${html(step)}</p><button type="button" class="btn btn-sm" data-act="tz-copy" data-arg="${i}">${icon('link', 16)}Zkopírovat pro vlákno</button></div>` : ''}
    ${(m.proposals || []).map((p, k) => `<div class="step" data-el="navrh-kroku"><p><b>${esc(KROK[p.typ] || p.typ)}${p.cislo ? ' · ' + esc(p.cislo) : ''}</b><br>${esc(p.popis || '')}</p>
      ${p.typ === 'support_approve' ? `<details><summary class="muted small">Text odpovědi</summary><p class="small">${esc(p.text).replace(/\n/g, '<br>')}</p></details>` : ''}${p.duvod ? `<p class="small">${p.typ === 'poslat_zpet' ? 'Komentář' : 'Důvod'}: ${esc(p.duvod)}</p>` : ''}
      ${p.state === 'done' ? `<span class="badge ok">Provedeno</span>` : WRITES ? `<button type="button" class="btn btn-sm btn-primary" data-act="tz-run" data-arg="${i}:${k}" ${p.state === 'busy' ? 'disabled' : ''}>${icon('check', 16)}Provést</button>` : ''}
      ${p.error ? `<p class="small txt-bad">${esc(p.error)}</p>` : ''}</div>`).join('')}
    <div class="msg-meta">Tužka${m.pending ? ' píše…' : ''}</div></li>`;
}
const line = (m, i) => m.role === 'user' ? `<li class="msg team"><div class="bubble">${esc(m.text).replace(/\n/g, '<br>')}</div></li>`
  : m.role === 'assistant' ? answer(m, i)
  : m.role === 'looked' ? `<li class="looked">${icon('eye', 16)}<span>Tužka se podívala: ${esc(m.text)}</span></li>`
  : `<li class="note warn">${icon('alert', 18)}<p>${esc(m.text)}</p></li>`;

const pin = { on: true, auto: false };
function stick(el, changed = true) {
  if (!pin.on) return;
  if (el.scrollHeight > el.clientHeight + 1) { const t = el.scrollHeight - el.clientHeight; if (Math.abs(el.scrollTop - t) > 1) { pin.auto = true; el.scrollTop = t; } }
  else if (changed) { const card = el.closest('.tz-card'), r = card?.getBoundingClientRect(); if (r && r.bottom > innerHeight) scrollTo({ top: scrollY + r.bottom - innerHeight + 16 }); } // phone: the page scrolls, not the list
}

export default {
  title: () => 'Tužka',
  render() {
    restore(); const on = available(), log = chat.log;
    return `<div class="page tuzka">
      <header class="page-head"><div class="titles"><h1>Tužka</h1></div>
        <div class="actions"><button type="button" class="btn" data-act="tz-reset" ${log.length ? '' : 'disabled'}>${icon('plus', 18)}Nový rozhovor</button></div></header>
      ${chats.length > 1 || log.length ? `<div class="chips tz-chats" role="tablist" aria-label="Rozhovory">${chats.map(c => `<span class="chip tz-chat${c.id === current().id ? ' is-on' : ''}"><button type="button" class="link" role="tab" aria-selected="${c.id === current().id}" data-act="tz-pick" data-arg="${c.id}">${c.busy ? '<span class="typing" aria-label="píše"></span>' : ''}${esc(c.title || 'Nový rozhovor')}</button>${c.busy ? '' : `<button type="button" class="btn btn-icon btn-quiet tz-x" data-act="tz-close" data-arg="${c.id}" aria-label="Zavřít rozhovor">×</button>`}</span>`).join('')}</div>` : ''}
      ${on ? '' : `<div class="note warn">${icon('alert', 18)}<p><b>Tady Tužka neodpovídá.</b> ${mode === 'mock' ? 'V ukázkovém režimu nemá spojení s daty ani s modelem.' : 'Tady zatím není napojená.'}</p></div>`}
      <section class="card tz-card" data-el="rozhovor">
        ${log.length ? `<ol class="msgs" data-scroll="tz" data-tz-n="${log.length}" aria-label="Rozhovor" aria-live="polite">${log.map(line).join('')}${chat.busy && log.at(-1)?.role !== 'assistant' ? '<li class="looked"><span class="typing"></span><span>Tužka přemýšlí…</span></li>' : ''}</ol>`
          : `<div class="tz-empty">${artInbox()}<h3>Na co se chcete zeptat?</h3>
            <div class="chips">${IDEAS.map(q => `<button type="button" class="chip" data-act="tz-idea" data-arg="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`}
        <form class="composer" data-submit="tz-send" data-el="dotaz">
          <label class="sr" for="tz-q">Zpráva pro Tužku</label>
          <textarea class="textarea" id="tz-q" data-k="tz-q" data-input="tz-draft" data-ctrl-enter rows="2" placeholder="Napište, co řešíte…" ${chat.busy ? 'disabled' : ''}>${esc(chat.draft)}</textarea>
          <div class="row"><span class="grow"></span>
            <button class="btn btn-primary" ${chat.busy ? 'disabled' : ''} data-k="tz-send">${icon('send', 18)}Zeptat se</button></div>
        </form>
      </section>
    </div>`;
  },
  // The conversation sticks to its newest line (Jakub 11. 12.): every new message, a growing answer, steps, the typing dots
  // and late-loading pictures keep it at the bottom, unless the person scrolled up to read something older.
  after() {
    const el = document.querySelector('.tz-card .msgs'); if (!el) return;
    const k = current().id + ':' + el.dataset.tzN + ':' + (chat.log.at(-1)?.text?.length || 0) + ':' + el.childElementCount + ':' + (chat.busy ? 1 : 0);
    const changed = k !== this._k;
    if (changed) { if (this._k?.split(':')[1] !== k.split(':')[1] || this._k?.split(':')[0] !== k.split(':')[0]) pin.on = true; this._k = k; }
    if (!el._pin) { el._pin = true; el.addEventListener('scroll', () => { if (!pin.auto) pin.on = el.scrollHeight - el.scrollTop - el.clientHeight < 80; pin.auto = false; }, { passive: true });
      el.addEventListener('load', () => stick(el, false), true); }
    stick(el, changed);
  },
  act: {
    'tz-send': () => { const t = chat.draft; send(t, current()); },
    'tz-idea': el => send(el.dataset.arg, current()),
    'tz-reset': () => reset(),
    'tz-pick': el => select(Number(el.dataset.arg)),
    'tz-close': el => closeChat(Number(el.dataset.arg)),
    'tz-run': async el => { const [i, k] = el.dataset.arg.split(':').map(Number), p = chat.log[i]?.proposals?.[k]; if (!p) return;
      if (!(await confirm({ title: (KROK[p.typ] || 'Provést krok') + '?', ok: 'Provést', tone: DANGER.has(p.typ) ? 'danger' : 'primary', el: 'potvrdit-krok', body: `<p>${esc(p.popis || '')}</p>${p.typ === 'poslat_zpet' ? `<p>Komentář: ${esc(p.duvod || '')}</p><p class="muted small">Spustí jednu placenou AI úpravu originálu. Nový soubor se pak vrátí ke kontrole.</p>` : ''}<p class="muted small">Zápis jde do ostrých dat a nejde vrátit.</p>` }))) return;
      execute(i, k); },
    'tz-copy': async el => { const m = chat.log[Number(el.dataset.arg)]; if (!m) return; const at = m.text.search(/Návrh kroku:/i), text = `Tužka navrhuje (dotaz: ${m.q || ''}):\n${m.text.slice(Math.max(0, at))}`;
      try { await navigator.clipboard.writeText(text); toast('Návrh zkopírován, vložte ho do vlákna projektu', { ico: 'link' }); } catch { toast('Kopírování tu není povolené, označte text ručně', { tone: 'warn', ico: 'alert' }); } },
  },
  input: { 'tz-draft': el => { chat.draft = el.value; } },
};
