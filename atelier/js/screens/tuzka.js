// Tužka: talk about production and support over live data. The model only reads (through the data layer);
// anything that would change production comes back as "Návrh kroku", which Jakub copies into the project thread.
import { ui, set, toast } from '../ui.js';
import { esc, NB } from '../format.js';
import { icon } from '../icons.js';
import { artInbox } from '../art.js';
import { chat, available, send, reset, execute } from '../tuzka.js';
import { confirm } from '../ui.js';
import { WRITES } from '../config.js';
import { mode } from '../data/index.js';

const KROK = { qc_approve: 'Schválit portrét do tisku', qc_reject: 'Vrátit portrét k úpravě', support_approve: 'Schválit a odeslat odpověď zákazníkovi',
  poslat_zpet: 'Poslat portrét zpět do výroby s komentářem', uvolnit_hold: 'Uvolnit pozastavení objednávky', zastavit_auto: 'Zastavit automatické odeslání do tisku',
  gls_priradit: 'Přiřadit GLS číslo k objednávce', mail_vyresit: 'Vyřešit mail do tiskárny' };
const DANGER = new Set(['qc_reject', 'poslat_zpet', 'zastavit_auto']);
const IDEAS = ['Co dnes hoří nejvíc?', 'Které objednávky čekají na číslo GLS nejdéle?', 'Projdi se mnou odpovědi čekající na schválení.', 'Stihneme kontrolu do uzávěrky 20. 12.?'];

function answer(m, i) {
  const at = m.text.search(/Návrh kroku:/i), main = at >= 0 ? m.text.slice(0, at).trim() : m.text, step = at >= 0 ? m.text.slice(at).trim() : '';
  const html = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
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

export default {
  title: () => 'Tužka',
  render() {
    const on = available(), log = chat.log;
    return `<div class="page tuzka">
      <header class="page-head"><div class="titles"><h1>Tužka</h1><p class="lede">Rozhovor nad živou výrobou a podporou. Tužka čte živá data; každý zápis navrhne jako krok, který potvrdíte tlačítkem.</p></div>
        <div class="actions">${log.length ? `<button type="button" class="btn" data-act="tz-reset">${icon('refresh', 18)}Nový rozhovor</button>` : ''}</div></header>
      ${on ? '' : `<div class="note warn">${icon('alert', 18)}<p><b>Tady Tužka neodpovídá.</b> ${mode === 'mock' ? 'V ukázkovém režimu nemá spojení s daty ani s modelem.' : 'Tady zatím není napojená.'}</p></div>`}
      <section class="card tz-card" data-el="rozhovor">
        ${log.length ? `<ol class="msgs" data-scroll="tz" data-tz-n="${log.length}" aria-label="Rozhovor" aria-live="polite">${log.map(line).join('')}${chat.busy && log.at(-1)?.role !== 'assistant' ? '<li class="looked"><span class="typing"></span><span>Tužka přemýšlí…</span></li>' : ''}</ol>`
          : `<div class="tz-empty">${artInbox()}<h3>Na co se chcete zeptat?</h3><p class="muted">Tužka vidí fronty výroby, jednotlivé objednávky a zprávy zákazníků.</p>
            <div class="chips">${IDEAS.map(q => `<button type="button" class="chip" data-act="tz-idea" data-arg="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`}
        <form class="composer" data-submit="tz-send" data-el="dotaz">
          <label class="sr" for="tz-q">Zpráva pro Tužku</label>
          <textarea class="textarea" id="tz-q" data-k="tz-q" data-input="tz-draft" data-ctrl-enter rows="2" placeholder="Napište, co řešíte… (Ctrl Enter odešle)" ${chat.busy ? 'disabled' : ''}>${esc(chat.draft)}</textarea>
          <div class="row"><span class="muted tiny">Odpovědi vycházejí z${NB}dat v${NB}okamžiku dotazu. ${WRITES ? 'Zapisuje se jen po kliknutí na Provést.' : 'Nic se nezapisuje.'}</span><span class="grow"></span>
            <button class="btn btn-primary" ${chat.busy ? 'disabled' : ''} data-k="tz-send">${icon('send', 18)}Zeptat se</button></div>
        </form>
      </section>
    </div>`;
  },
  after() { const el = document.querySelector('.tz-card .msgs'); if (el) { const k = el.dataset.tzN + ':' + (chat.log.at(-1)?.text?.length || 0); if (k !== this._k) { el.scrollTop = el.scrollHeight; this._k = k; } } },
  act: {
    'tz-send': () => { const t = chat.draft; send(t); },
    'tz-idea': el => send(el.dataset.arg),
    'tz-reset': () => reset(),
    'tz-run': async el => { const [i, k] = el.dataset.arg.split(':').map(Number), p = chat.log[i]?.proposals?.[k]; if (!p) return;
      if (!(await confirm({ title: (KROK[p.typ] || 'Provést krok') + '?', ok: 'Provést', tone: DANGER.has(p.typ) ? 'danger' : 'primary', el: 'potvrdit-krok', body: `<p>${esc(p.popis || '')}</p>${p.typ === 'poslat_zpet' ? `<p>Komentář: ${esc(p.duvod || '')}</p><p class="muted small">Spustí jednu placenou AI úpravu originálu. Nový soubor se pak vrátí ke kontrole.</p>` : ''}<p class="muted small">Zápis jde do ostrých dat a nejde vrátit.</p>` }))) return;
      execute(i, k); },
    'tz-copy': async el => { const m = chat.log[Number(el.dataset.arg)]; if (!m) return; const at = m.text.search(/Návrh kroku:/i), text = `Tužka navrhuje (dotaz: ${m.q || ''}):\n${m.text.slice(Math.max(0, at))}`;
      try { await navigator.clipboard.writeText(text); toast('Návrh zkopírován, vložte ho do vlákna projektu', { ico: 'link' }); } catch { toast('Kopírování tu není povolené, označte text ručně', { tone: 'warn', ico: 'alert' }); } },
  },
  input: { 'tz-draft': el => { chat.draft = el.value; } },
};
