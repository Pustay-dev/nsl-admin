// Kapitál týmu (Dnes, vedle focusu): výdaje, které členové zaplatili ze svého. Jednotlivé záznamy (datum, částka, název),
// součet za člena, seznam se dá u každého člena rozbalit. Každý přidává, upravuje a maže jen své záznamy, vidí všichni.
// Výdaje (kind expense) snižují zisk v den platby (Jakub 29. 12.), kapitál do zisku nevstupuje. Data: RPC admin_capital_entries / admin_capital_entry_save / admin_capital_entry_void (guarded).
import { ui, set, toast, confirm } from '../ui.js';
import { esc, kc, pct, dayKey, dateShort, NB } from '../format.js';
import { icon } from '../icons.js';
import { flap } from '../flap.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { rowsOf } from './finance-live.js';
import { WRITES } from '../config.js';

const TONES = ['lilac', 'mint', 'peach'];
const KIND = { capital: 'Kapitál', expense: 'Výdaje' };
const kindOf = x => x?.kind === 'expense' ? 'expense' : 'capital';
// Accepts "2 500", "2 500 Kč", "2.500", "2500,50", "2,500.00": digits only, last , or . followed by 1–2 digits is the decimal mark.
const parse = v => {
  v = String(v || '').replace(/[.,]\s*[-−–]+(?=\s*(kč|czk)?\s*$)/i, ''); // „2 500,-“ je běžný zápis celých korun
  if (/[-−–]/.test(v)) return NaN; // a minus must not silently turn into a positive amount
  const t = v.replace(/[^\d.,]/g, ''); if (!/\d/.test(t)) return NaN;
  const m = t.match(/^(.*)[.,](\d{1,2})$/);
  return m ? Number(m[1].replace(/[.,]/g, '') + '.' + m[2]) : Number(t.replace(/[.,]/g, ''));
};
// What the member typed survives re-renders (data refresh every minute redraws the whole card).
const draft = () => (ui.f.capDraft ||= {});
document.addEventListener('input', e => { const el = e.target.closest?.('.cap-form:not(.pay-form) [name]'); if (el) draft()[el.name] = el.value; });
const open = () => (ui.f.capOpen ||= {});
let saving = false;
const ERR = { CAPITAL_AMOUNT_INVALID: 'Částka musí být kladná a menší než 100 milionů.', CAPITAL_DATE_INVALID: 'Datum nesmí být v budoucnosti ani před rokem 2025.', CAPITAL_TITLE_INVALID: 'Napište, za co to bylo (nejvýš 120 znaků).',
  CAPITAL_NAME_INVALID: 'Napište své jméno (nejvýš 40 znaků).', CAPITAL_ENTRY_NOT_FOUND: 'Záznam už neexistuje, mezitím ho někdo smazal.' };
// Bez odpovědi serveru nevíme, jestli zápis prošel: neopakovat naslepo, nejdřív se podívat do seznamu.
const why = e => ERR[e?.code] || (/fetch|network|load failed|timeout/i.test(String(e?.code || e?.message)) ? 'Server neodpověděl. Než to zkusíte znovu, podívejte se, jestli už záznam v seznamu není.' : e?.message || 'Nepovedlo se to, zkuste to znovu.');

function entryForm(r, x, company = false) { // x = záznam k úpravě, jinak nový; company = výdaj Firmy
  const today = dayKey(Date.now()), d = draft(), val = (k, def) => esc(d[k] ?? def);
  return `<form class="cap-form" data-submit="cap-save" data-el="kapital-formular"${x ? ` data-id="${esc(x.id)}"` : ''}${company ? ' data-company="1"' : ''}>
      ${r.has_name || company ? '' : `<input class="input cap-full" name="name" data-k="cap-name" maxlength="40" placeholder="Vaše jméno" aria-label="Vaše jméno" value="${val('name', '')}" required>`}
      ${company ? '' : `<select class="input cap-full" name="kind" data-k="cap-kind" aria-label="Druh záznamu">${['capital', 'expense'].map(k => `<option value="${k}" ${val('kind', d.kind || kindOf(x)) === k ? 'selected' : ''}>${k === 'capital' ? 'Kapitál (vložené peníze)' : 'Výdaj firmy (zaplaceno ze svého)'}</option>`).join('')}</select>`}
      <input class="input cap-full" name="title" data-k="cap-title" maxlength="120" placeholder="${company ? 'Za co (např. účetní, právník)' : 'Za co (např. Meta reklama)'}" aria-label="Název výdaje" value="${val('title', x?.title || '')}" required>
      <input class="input tnum" name="amount" data-k="cap-amount" inputmode="decimal" placeholder="Částka Kč" aria-label="Částka (Kč)" value="${val('amount', x ? String(x.amount).replace('.', ',') : '')}" required>
      <input class="input" type="date" name="date" data-k="cap-date" aria-label="Datum" value="${val('date', x?.date || today)}" max="${today}" required>
      <div class="row cap-full"><button class="btn btn-primary btn-sm" ${saving ? 'disabled aria-busy="true"' : ''}>${icon('check', 16)}${x ? 'Uložit změnu' : 'Přidat záznam'}</button>
        <button type="button" class="btn btn-sm btn-quiet" data-act="cap-cancel">Zrušit</button></div>
    </form>`;
}

export function capitalCard() {
  if (!data.capitalEntries) return '';
  const r = use('capital', () => data.capitalEntries());
  const head = meta => `<div class="card-head"><h2 id="h-cap">Kapitál týmu</h2><span class="meta">${meta}</span></div>`;
  if (r.status === 'loading') return `<section class="card a-capital" aria-labelledby="h-cap" data-el="kapital">${head('načítám…')}</section>`;
  if (r.status === 'error') {
    const off = /PGRST202|Could not find|NOT_DEPLOYED/.test(String(r.error?.message) + r.error?.code);
    return `<section class="card a-capital" aria-labelledby="h-cap" data-el="kapital">${head('')}<p class="muted small">${off ? 'Ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.'}</p>${off ? '' : '<button type="button" class="btn btn-sm btn-soft" data-act="cap-retry">Zkusit znovu</button>'}</section>`;
  }
  const d = r.data, members = (d.members || []).map(m => { const cap = m.capital != null ? Number(m.capital) : Number(m.total || 0), exp = Number(m.expense || 0); return { ...m, cap, exp }; });
  const capSum = members.reduce((a, m) => a + m.cap, 0), expSum = members.reduce((a, m) => a + m.exp, 0), total = capSum + expSum;
  // Bars are a share of all revenue since the start (same numbers as Finance); without finance data, of the team total.
  const fin = data.finance ? use('finance', () => data.finance()) : null, revenue = fin?.status === 'ok' && fin.data ? rowsOf(fin.data, 0).reduce((a, x) => a + x.sales, 0) : 0;
  const base = revenue > 0 ? Math.max(revenue, total) : total, w = v => base ? Math.min(100, (v / base) * 100).toFixed(2) : 0;
  const ed = ui.f.capEdit; // 'new' | id záznamu | undefined
  const entry = (m, x) => ed === x.id ? `<li class="cap-entry">${entryForm(d, x, !!m.company)}</li>` : `<li class="cap-entry">
      <span class="muted tiny tnum cap-date">${dateShort(Date.parse(x.date + 'T12:00:00'))}</span>
      <span class="grow small">${esc(x.title)}${kindOf(x) === 'expense' && !m.company ? ' <span class="badge warn cap-tag">výdaj</span>' : ''}</span><b class="tnum small">${kc(x.amount)}</b>
      ${(m.mine || m.company) && WRITES ? `<span class="cap-tools"><button type="button" class="btn btn-sm btn-quiet" data-act="cap-edit" data-arg="${esc(x.id)}" aria-label="Upravit výdaj ${esc(x.title)}">Upravit</button>
        <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="cap-void" data-arg="${esc(x.id)}" data-name="${esc(x.title)}" data-amount="${esc(kc(x.amount))}" aria-label="Smazat výdaj ${esc(x.title)}" title="Smazat">${icon('trash', 14)}</button></span>` : ''}
    </li>`;
  const member = (m, i) => {
    const isOpen = !!open()[m.name] || (m.mine && !!ed && ed !== 'firma') || (m.company && (ed === 'firma' || (m.entries || []).some(x => x.id === ed)));
    return `<li class="cap-member" data-el="kapital-${i}">
      <button type="button" class="cap-row" data-act="cap-toggle" data-arg="${esc(m.name)}" aria-expanded="${isOpen}">
        <span class="av ${m.company ? 'cap-co' : TONES[i % TONES.length]}">${m.company ? icon('bag', 16) : esc(m.name[0] || '?')}</span>
        <span class="grow cap-main"><span class="task-title"><b>${esc(m.name)}</b>${m.mine ? ' <span class="muted small">(vy)</span>' : ''}</span>
          <span class="progress thin cap-bar cap-stack" aria-hidden="true"><span data-css="width:${w(m.cap)}%"></span><span class="cap-exp" data-css="width:${w(m.exp)}%"></span></span></span>
        <span class="cap-amt">${m.company ? '' : `<span class="tiny cap-line"><i class="cap-dot"></i>Kapitál <b class="tnum">${flap('cap-' + m.name, kc(m.cap))}</b></span>`}<span class="tiny cap-line"><i class="cap-dot cap-exp"></i>Výdaje <b class="tnum">${flap('exp-' + m.name, kc(m.exp))}</b></span></span>
        <span class="cap-chev ${isOpen ? 'is-open' : ''}">${icon('chevR', 16)}</span>
      </button>
      ${isOpen ? `<ul class="cap-entries">${(m.entries || []).map(x => entry(m, x)).join('') || '<li class="muted small cap-entry">Zatím žádný záznam.</li>'}
        ${m.company && WRITES ? `<li class="cap-entry">${ed === 'firma' ? entryForm(d, null, true) : `<button type="button" class="btn btn-sm btn-quiet" data-act="cap-new-co">${icon('plus', 14)}Přidat výdaj Firmy</button>`}</li>` : ''}</ul>` : ''}
    </li>`;
  };
  return `<section class="card a-capital" aria-labelledby="h-cap" data-el="kapital">
    ${head(`celkem <b>${flap('cap-total', kc(total))}</b>${revenue > 0 ? ` · ${pct((total / revenue) * 100)} tržeb` : ''}`)}
    ${members.length ? `<ul class="cap-members" aria-label="Kapitál a výdaje členů">${members.map(member).join('')}</ul>` : '<p class="muted small">Zatím nikdo nic nezapsal.</p>'}
    ${WRITES ? (ed === 'new' ? entryForm(d) : `<button type="button" class="btn btn-sm btn-soft cap-add" data-act="cap-new">${icon('plus', 16)}Přidat kapitál nebo výdaj</button>`) : ''}
  </section>`;
}

// Firemní výdaje na stránce Peníze (Jakub 29. 12.): tytéž záznamy jako výdaje v Kapitálu týmu, jen pohromadě a s jedním tlačítkem.
export function expensesCard() {
  if (!data.capitalEntries) return '';
  const r = use('capital', () => data.capitalEntries()), d = r.data, ed = ui.f.capEdit;
  const card = (meta, body) => `<section class="card fin-exp" aria-labelledby="h-exp" data-el="firemni-vydaje"><div class="card-head"><h2 id="h-exp">Firemní výdaje</h2><span class="meta">${meta}</span></div>${body}</section>`;
  if (r.status === 'loading') return card('načítám…', '');
  if (r.status === 'error' || !d) return card('', '<p class="muted small">Výdaje se nepodařilo načíst. Zkusíme to znovu za chvíli.</p>');
  const list = (d.members || []).flatMap(m => (m.entries || []).filter(x => kindOf(x) === 'expense').map(x => ({ x, m }))).sort((a, b) => (a.x.date < b.x.date ? 1 : a.x.date > b.x.date ? -1 : 0));
  const row = ({ x, m }) => (ed === x.id ? `<li class="cap-entry">${entryForm(d, x, !!m.company)}</li>` : `<li class="cap-entry">
      <span class="muted tiny tnum cap-date">${dateShort(Date.parse(x.date + 'T12:00:00'))}</span>
      <span class="grow small">${esc(x.title)}${m.company ? '' : ` <span class="muted tiny">ze svého, ${esc(m.name)}</span>`}</span><b class="tnum small">${kc(x.amount)}</b>
      ${(m.mine || m.company) && WRITES ? `<span class="cap-tools"><button type="button" class="btn btn-sm btn-quiet" data-act="cap-edit" data-arg="${esc(x.id)}" data-k="exp-ed-${esc(x.id)}" aria-label="Upravit výdaj ${esc(x.title)}">Upravit</button>
        <button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="cap-void" data-arg="${esc(x.id)}" data-name="${esc(x.title)}" data-amount="${esc(kc(x.amount))}" aria-label="Smazat výdaj ${esc(x.title)}" title="Smazat">${icon('trash', 14)}</button></span>` : ''}
    </li>`);
  return card(`celkem <b>${kc(list.reduce((a, { x }) => a + Number(x.amount || 0), 0))}</b>`, `<p class="muted small">Odečítají se ze zisku v den platby. Pište celou částku i s DPH.</p>
    ${list.length ? `<ul class="cap-entries">${list.map(row).join('')}</ul>` : ''}
    ${WRITES ? (ed === 'firma' ? entryForm(d, null, true) : `<button type="button" class="btn btn-sm btn-soft cap-add" data-act="cap-new-co" data-k="exp-new">${icon('plus', 16)}Přidat výdaj</button>`) : ''}`);
}

export const capitalAct = {
  'cap-toggle': el => { const o = open(), k = el.dataset.arg; o[k] = !o[k]; set({}); },
  'cap-new': () => { ui.f.capEdit = 'new'; ui.f.capDraft = {}; set({}); setTimeout(() => document.querySelector('.cap-form [name=name], .cap-form [name=title]')?.focus(), 30); },
  'cap-edit': el => { ui.f.capEdit = el.dataset.arg; ui.f.capDraft = {}; set({}); setTimeout(() => document.querySelector('.cap-form [name=title]')?.focus(), 30); },
  'cap-new-co': () => { ui.f.capEdit = 'firma'; ui.f.capDraft = {}; set({}); setTimeout(() => document.querySelector('.cap-form [name=title]')?.focus(), 30); },
  'cap-cancel': () => { ui.f.capEdit = undefined; ui.f.capDraft = {}; set({}); },
  'cap-void': async el => {
    const ok = await confirm({ title: 'Smazat záznam?', body: `<p>${esc(el.dataset.name)}, <b>${esc(el.dataset.amount)}</b>, zmizí ze součtu.</p>`, ok: 'Smazat', tone: 'danger', el: 'kapital-smazat' });
    if (!ok || saving) return;
    saving = true;
    try { await (data.teamEntryVoid || data.capitalEntryVoid)(el.dataset.arg); toast('Záznam smazán', { ico: 'trash' }); }
    catch (e) { toast(why(e), { tone: 'warn', ico: 'alert', ms: 9000 }); }
    finally { saving = false; reload('capital'); reload('payouts'); reload('finance'); }
  },
  'cap-retry': () => { reload('capital'); toast('Načítám znovu…', { ico: 'refresh', ms: 1800 }); },
  'cap-save': async form => {
    if (saving) return; // dvojklik ani Enter navíc nesmí zapsat částku dvakrát
    const id = form.dataset.id || null, title = form.title.value.trim(), amount = parse(form.amount.value), date = form.date.value, nameEl = form.elements.namedItem('name'), name = nameEl ? nameEl.value.trim() || null : null; // form.name is the form's own name attribute when the input is absent
    if (nameEl && !name) { nameEl.focus(); return; }
    if (!title) { form.title.focus(); return; }
    if (!Number.isFinite(amount) || amount <= 0) { toast('Částka musí být kladné číslo, např. 2' + NB + '500' + (form.amount.value ? ' (zadáno: „' + form.amount.value + '“)' : ''), { tone: 'warn', ico: 'alert' }); form.amount.focus(); return; }
    if (!date) { form.date.focus(); return; }
    saving = true; set({});
    try {
      const kind = form.elements.namedItem('kind')?.value || 'capital', company = !!form.dataset.company;
      if (data.teamEntrySave) await data.teamEntrySave(id, date, amount, title, name, company ? 'expense' : kind, company);
      else await data.capitalEntrySave(id, date, amount, title, name, kind);
      ui.f.capEdit = undefined; ui.f.capDraft = {}; toast((id ? 'Záznam upraven' : 'Záznam přidán') + NB + '(' + kc(amount) + ')');
    } catch (e) {
      toast(why(e), { tone: 'warn', ico: 'alert', ms: 9000 }); // rozepsané zůstává ve formuláři
    } finally { saving = false; reload('capital'); reload('payouts'); reload('finance'); }
  },
};
