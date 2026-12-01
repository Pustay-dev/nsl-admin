import htm from '../../vendor/htm.mjs';
import { h, Icon, useEffect, useLoad, useRef, useState } from '../ui.js';
import { fmt, rpc } from '../api.js';
import { useStore } from '../store.js';
import { editError } from './flow-services.js';

const html = htm.bind(h);
const kinds = { idea: 'Nápad', task: 'Úkol' };
const priorities = ['Nízká', 'Běžná', 'Vysoká'];
const newCard = { title: '', note: '', kind: 'idea', priority: 1 };
const changePriceFormat = new Intl.NumberFormat('cs-CZ', {
  style: 'currency', currency: 'CZK', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

function Priority({ value, onChange, label, disabled, saved }) {
  return html`<select aria-label=${label} value=${value} disabled=${disabled}
    onChange=${e => {
      const next = Number(e.currentTarget.value);
      if (saved) e.currentTarget.value = String(value);
      onChange(next);
    }}>
    ${priorities.map((name, index) => html`<option key=${name} value=${index}>${name}</option>`)}
  </select>`;
}

function CardDetails({ item, members, editable, boardBusy, save }) {
  const [open, setOpen] = useState(false);
  const [assignee, setAssignee] = useState(item.flow_assignee || '');
  const [changePrice, setChangePrice] = useState(item.change_price_czk ?? '');
  const [budget, setBudget] = useState(item.flow_budget_czk ?? '');
  const [spent, setSpent] = useState(item.flow_spent_czk ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const isTask = item.kind === 'task';
  const remaining = item.flow_budget_czk == null ? null : Number(item.flow_budget_czk) - Number(item.flow_spent_czk || 0);
  const currentMember = item.flow_assignee && !members.includes(item.flow_assignee);
  async function submit(event) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      await save(item.id, { p_version: item.flow_version ?? 0, p_assignee: assignee || null,
        p_change_price: changePrice === '' ? null : Number(changePrice),
        p_budget: budget === '' ? null : Number(budget), p_spent: Number(spent) });
      setOpen(false);
    } catch (e) { setError(editError(e)); }
    finally { sending.current = false; setBusy(false); }
  }
  return html`<div class="flow-task-details">
    <dl><div><dt>Řeší</dt><dd>${item.flow_assignee || 'Nepřiřazeno'}</dd></div>
      <div><dt>Cena změny</dt><dd>${item.change_price_czk == null ? '—' : changePriceFormat.format(item.change_price_czk)}</dd></div>
      ${isTask && html`<div><dt>Rozpočet</dt><dd>${fmt.czk(item.flow_budget_czk)}</dd></div>
        <div><dt>Čerpáno</dt><dd>${fmt.czk(item.flow_spent_czk ?? 0)}</dd></div>
        <div><dt>Zbývá</dt><dd class=${remaining < 0 ? 'red' : ''}>${fmt.czk(remaining)}</dd></div>`}
    </dl>
    ${editable && html`<button class="btn sm" type="button" aria-expanded=${open} disabled=${boardBusy} onClick=${() => setOpen(!open)}
      aria-label=${'Upravit kartu: ' + item.title}>Upravit kartu</button>`}
    ${editable && open && html`<form class="flow-edit" onSubmit=${submit}>
      <label>Řeší<select class="in" value=${assignee} onChange=${e => setAssignee(e.currentTarget.value)}>
        <option value="">Nepřiřazeno</option>
        ${currentMember && html`<option value=${item.flow_assignee}>${item.flow_assignee} (dřívější člen)</option>`}
        ${members.map(email => html`<option key=${email} value=${email}>${email}</option>`)}
      </select></label>
      <label>Cena změny v Kč (volitelně)<input class="in" type="number" min="0" max="10000000" step="0.01"
        value=${changePrice} onInput=${e => setChangePrice(e.currentTarget.value)}/></label>
      ${isTask && html`<label>Rozpočet v Kč<input class="in" type="number" min="0" max="10000000" step="0.01" value=${budget}
          onInput=${e => setBudget(e.currentTarget.value)}/></label>
        <label>Čerpáno v Kč<input class="in" type="number" min="0" max="10000000" step="0.01" value=${spent} required
          onInput=${e => setSpent(e.currentTarget.value)}/></label>`}
      <button class="btn primary" type="submit" disabled=${busy || boardBusy}>Uložit</button>
      ${error && html`<p class="flow-notice" role="alert">${error}</p>`}
    </form>`}
  </div>`;
}

function Cards({ items, busy, update, members, editable, save }) {
  return html`<ul class="idea-cards">${items.map(item => html`
    <li key=${item.id} class="idea-card" data-priority=${item.priority} data-done=${String(item.done)}>
      <div class="idea-card-head">
        <input type="checkbox" checked=${item.done} disabled=${busy}
          aria-label=${(item.done ? 'Znovu otevřít: ' : 'Označit jako hotové: ') + item.title}
          onChange=${event => {
            event.currentTarget.checked = item.done;
            update(item.id, { p_done: !item.done });
          }}/>
        <span class="idea-kind" data-kind=${item.kind}>${kinds[item.kind]}</span>
      </div>
      <h3>${item.title}</h3>
      ${item.note && html`<p>${item.note}</p>`}
      <label class="idea-card-priority">Priorita
        <${Priority} value=${item.priority} disabled=${busy} saved=${true} label=${'Priorita: ' + item.title}
          onChange=${priority => update(item.id, { p_priority: priority })}/>
      </label>
      <${CardDetails} key=${item.flow_version ?? 0} item=${item} members=${members}
        editable=${editable} boardBusy=${busy} save=${save}/>
    </li>`)}</ul>`;
}

export function IdeaBoard() {
  const role = useStore(s => s.role);
  const memberList = useLoad(() => rpc('admin_flow_members'));
  const [items, setItems] = useState(null);
  const [draft, setDraft] = useState(newCard);
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const running = useRef(false);
  const requestId = useRef(null);
  const titleInput = useRef(null);

  async function run(action, failure) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await action();
      return true;
    } catch {
      setError(failure);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const load = () => run(async () => setItems(await rpc('admin_idea_board_list')),
    'Nástěnku se nepodařilo načíst. Zkuste ji obnovit.');
  useEffect(() => { load(); }, []);

  const change = (field, value) => {
    requestId.current = null;
    setDraft(previous => ({ ...previous, [field]: value }));
  };
  const put = card => setItems(previous => [...previous.filter(item => item.id !== card.id), card]);
  const add = async event => {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title || items === null) return;
    const saved = await run(async () => {
      requestId.current ??= crypto.randomUUID();
      put(await rpc('admin_idea_board_add', {
        p_id: requestId.current, p_title: title, p_note: draft.note.trim(),
        p_kind: draft.kind, p_priority: draft.priority,
      }));
      requestId.current = null;
      setDraft(previous => ({ ...previous, title: '', note: '' }));
      setFilter('all');
      setFeedback('Přidáno na nástěnku.');
    }, 'Kartu se nepodařilo uložit. Text zůstal ve formuláři.');
    if (saved) requestAnimationFrame(() => titleInput.current?.focus());
  };
  const update = (id, changes) => run(async () => {
    put(await rpc('admin_idea_board_update', { p_id: id, ...changes }));
    setFeedback(changes.p_done === true ? 'Hotovo!' : changes.p_done === false ? 'Karta je znovu otevřená.' : 'Priorita uložena.');
  }, 'Změnu se nepodařilo uložit. Zkuste to znovu.');
  const save = async (id, fields) => {
    if (running.current) throw new Error('Zkuste uložení znovu po dokončení předchozí změny.');
    running.current = true;
    setBusy(true);
    setFeedback('');
    try {
      put(await rpc('admin_idea_board_details_save', { p_id: id, ...fields }));
      setFeedback('Podrobnosti karty uloženy.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const editable = ['editor', 'owner'].includes(role) && Array.isArray(memberList.data);

  const visible = (items || []).filter(item => filter === 'all' || item.kind === filter);
  const active = visible.filter(item => !item.done).sort((a, b) => b.priority - a.priority || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const done = visible.filter(item => item.done).sort((a, b) => b.completed_at.localeCompare(a.completed_at) || b.id.localeCompare(a.id));

  return html`<div class="page idea-board flow-team" lang="cs">
    <header class="idea-board-header">
      <div><a class="idea-back" href="#/overview">← Přehled</a><h1>Nástěnka nápadů</h1>
        <p class="dim">Co zkusit, co udělat a co už máme hotové.</p></div>
      <button type="button" class="btn sm" disabled=${busy} onClick=${load}><${Icon} n="refresh" s="14"/>Obnovit</button>
    </header>

    <form class="card idea-compose" onSubmit=${add}>
      <fieldset disabled=${busy || items === null}>
        <legend>Připnout na nástěnku</legend>
        <label for="idea-title">Název</label>
        <input id="idea-title" ref=${titleInput} value=${draft.title} maxlength="120" required
          placeholder="Co tě napadlo?" onInput=${e => change('title', e.currentTarget.value)}/>
        <label for="idea-note">Poznámka <span class="dim">(volitelně)</span></label>
        <textarea id="idea-note" rows="2" maxlength="1000" value=${draft.note}
          onInput=${e => change('note', e.currentTarget.value)}></textarea>
        <div class="idea-compose-actions">
          <label>Typ<select aria-label="Typ karty" value=${draft.kind} onChange=${e => change('kind', e.currentTarget.value)}>
            <option value="idea">Nápad</option><option value="task">Úkol</option>
          </select></label>
          <label>Priorita<${Priority} value=${draft.priority} label="Priorita nové karty" onChange=${value => change('priority', value)}/></label>
          <button class="btn primary" type="submit" disabled=${!draft.title.trim()}><${Icon} n="plus"/>Přidat kartu</button>
        </div>
      </fieldset>
    </form>

    ${error && html`<p class="idea-message" role="alert">${error}</p>`}
    ${memberList.error && html`<p class="flow-notice" role="status">Přiřazení a částky teď nelze upravit.</p>`}
    <div class="idea-feedback" role="status">${feedback || (busy && items === null ? 'Načítám nástěnku…' : '')}</div>

    ${items !== null && html`<section aria-labelledby="idea-active">
      <div class="idea-section-head"><h2 id="idea-active">Otevřené <span>${active.length}</span></h2>
        <div class="seg" role="group" aria-label="Filtrovat karty">
          ${Object.entries({ all: 'Vše', idea: 'Nápady', task: 'Úkoly' }).map(([key, label]) => html`
            <button type="button" key=${key} aria-pressed=${filter === key} onClick=${() => setFilter(key)}>${label}</button>`)}
        </div>
      </div>
      ${active.length ? html`<${Cards} items=${active} busy=${busy} update=${update} members=${memberList.data || []} editable=${editable} save=${save}/>`
        : html`<p class="idea-empty dim">${filter === 'all' ? 'Je tu místo pro první otevřenou kartu.' : 'V této skupině nejsou žádné otevřené karty.'}</p>`}
      <details class="idea-completed">
        <summary>Hotovo <span>${done.length}</span></summary>
        ${done.length ? html`<${Cards} items=${done} busy=${busy} update=${update} members=${memberList.data || []} editable=${editable} save=${save}/>`
          : html`<p class="idea-empty dim">Odškrtnuté karty se objeví tady.</p>`}
      </details>
    </section>`}
  </div>`;
}
