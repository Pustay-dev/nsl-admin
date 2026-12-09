// Kapitál týmu (Dnes, vedle focusu): kolik kapitálu který člen vložil. Každý upravuje jen svůj řádek, vidí všichni.
// Mimo výpočet zisku. Data: RPC admin_capital_list / admin_capital_save (guarded, revize proti souběžným změnám).
import { ui, set, toast } from '../ui.js';
import { esc, kc, pct, ago, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { WRITES } from '../config.js';

const TONES = ['lilac', 'mint', 'peach'];
const parse = v => Number(String(v || '').replace(/\s| /g, '').replace(',', '.'));
let saving = false;

export function capitalCard() {
  if (!data.capital) return '';
  const r = use('capital', () => data.capital());
  const head = meta => `<div class="card-head"><h2 id="h-cap">Kapitál týmu</h2><span class="meta">${meta}</span></div>`;
  if (r.status === 'loading') return `<section class="card a-capital" aria-labelledby="h-cap" data-el="kapital">${head('načítám…')}</section>`;
  if (r.status === 'error') {
    const off = /PGRST202|Could not find|NOT_DEPLOYED/.test(String(r.error?.message) + r.error?.code);
    return `<section class="card a-capital" aria-labelledby="h-cap" data-el="kapital">${head('')}<p class="muted small">${off ? 'Ještě není zapnuté v databázi.' : esc(r.error?.message || 'Nepodařilo se načíst.')}</p></section>`;
  }
  const rows = r.data.rows || [], total = rows.reduce((a, x) => a + Number(x.amount || 0), 0), mine = rows.find(x => x.mine);
  const editing = ui.f.capEdit;
  const row = (x, i) => `<li class="task cap-row" data-el="kapital-${i}">
      <span class="av ${TONES[i % TONES.length]}">${esc(x.name[0] || '?')}</span>
      <span class="grow cap-main"><span class="task-title"><b>${esc(x.name)}</b>${x.mine ? ' <span class="muted small">(vy)</span>' : ''}</span>
        ${x.note ? `<span class="muted tiny block">${esc(x.note)}</span>` : ''}
        <span class="progress thin cap-bar" aria-hidden="true"><span data-css="width:${total ? (x.amount / total) * 100 : 0}%"></span></span></span>
      <span class="cap-amt"><b class="tnum">${kc(x.amount)}</b><span class="muted tiny">${total ? pct((x.amount / total) * 100) : '—'}</span></span>
      ${x.mine && WRITES && !editing ? `<button type="button" class="btn btn-sm btn-quiet" data-act="cap-edit" aria-label="Upravit můj vklad">Upravit</button>` : ''}
    </li>`;
  const form = `<form class="cap-form" data-submit="cap-save" data-el="kapital-formular">
      <input class="input" name="name" maxlength="40" placeholder="Jméno" aria-label="Vaše jméno" value="${esc(mine?.name || '')}" required>
      <input class="input tnum" name="amount" inputmode="decimal" placeholder="Vloženo Kč" aria-label="Kolik jste vložili (Kč)" value="${mine ? String(mine.amount).replace('.', ',') : ''}" required>
      <input class="input" name="note" maxlength="200" placeholder="Poznámka (nepovinná)" aria-label="Poznámka" value="${esc(mine?.note || '')}">
      <div class="row"><button class="btn btn-primary btn-sm" ${saving ? 'disabled aria-busy="true"' : ''}>${icon('check', 16)}Uložit</button>${mine ? '<button type="button" class="btn btn-sm btn-quiet" data-act="cap-cancel">Zrušit</button>' : ''}</div>
    </form>`;
  return `<section class="card a-capital" aria-labelledby="h-cap" data-el="kapital">
    ${head(`celkem <b>${kc(total)}</b>`)}
    ${rows.length ? `<ul class="tasks" aria-label="Vklady členů">${rows.map(row).join('')}</ul>` : '<p class="muted small">Zatím nikdo nic nezapsal.</p>'}
    ${WRITES && (editing || !mine) ? form : ''}
    <p class="muted tiny">Každý upravuje jen svůj řádek. Do zisku nevstupuje.${mine ? ` Naposledy upraveno ${ago(Date.parse(mine.updated_at))}.` : ''}</p>
  </section>`;
}

export const capitalAct = {
  'cap-edit': () => { ui.f.capEdit = true; set({}); setTimeout(() => document.querySelector('.cap-form [name=amount]')?.focus(), 30); },
  'cap-cancel': () => { ui.f.capEdit = false; set({}); },
  'cap-save': async form => {
    const name = form.name.value.trim(), amount = parse(form.amount.value), note = form.note.value.trim();
    if (!name) { form.name.focus(); return; }
    if (!Number.isFinite(amount) || amount < 0) { toast('Částka musí být číslo, např. 25 000', { tone: 'warn', ico: 'alert' }); form.amount.focus(); return; }
    const mine = (use('capital', () => data.capital()).data?.rows || []).find(x => x.mine);
    saving = true; set({});
    try {
      await data.capitalSave(name, amount, note, mine?.revision ?? null);
      ui.f.capEdit = false; toast('Vklad uložen' + NB + '(' + kc(amount) + ')');
    } catch (e) {
      toast(/CAPITAL_CHANGED/.test(String(e?.code || e?.message)) ? 'Mezitím jste vklad upravili jinde. Načetl jsem novou verzi.' : (e?.message || 'Uložení se nepovedlo'), { tone: 'warn', ico: 'alert' });
    } finally { saving = false; reload('capital'); }
  },
};
