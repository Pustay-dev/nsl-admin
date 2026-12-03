// Transakce: what each team member paid for the business from their own pocket and what was paid back.
// Bookkeeping only: nothing here feeds finance, profit or margin. RPCs: admin_ledger_* (migration *_admin_member_ledger.sql).
import htm from '../../vendor/htm.mjs';
import { h, Icon, useEffect, useRef, useState } from '../ui.js';
import { rpc } from '../api.js';

const html = htm.bind(h);
export const CATEGORIES = { adspend: 'AdSpend', print: 'Tisk', generation: 'Generace', subscription: 'Předplatné' };
const NEW_SERVICE = '__new__';
const kc = v => { const r = Math.round(v * 100) / 100, d = Number.isInteger(r) ? 0 : 2;
  return r.toLocaleString('cs-CZ', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' Kč'; };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
const dateCs = d => new Date(d + 'T12:00:00').toLocaleDateString('cs-CZ');
const parseAmount = s => {
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n < 1e7 ? Math.round(n * 100) / 100 : null;
};
const blank = { kind: 'expense', person: '', category: 'adspend', service: '', newService: '', amount: '', date: today(), note: '' };

// Per person: paid from own pocket, repaid, still owed. Deleted entries do not count.
export function balances(people, entries) {
  const rows = people.map(p => ({ ...p, paid: 0, repaid: 0 }));
  const by = Object.fromEntries(rows.map(r => [r.id, r]));
  for (const e of entries) {
    const r = by[e.person_id];
    if (!r || e.deleted_at) continue;
    r[e.kind === 'expense' ? 'paid' : 'repaid'] += Number(e.amount_czk);
  }
  for (const r of rows) r.owed = r.paid - r.repaid;
  return rows;
}

function byCategory(entries) {
  const out = {};
  for (const e of entries) {
    if (e.deleted_at || e.kind !== 'expense') continue;
    const c = out[e.category] ||= { total: 0, services: {} };
    c.total += Number(e.amount_czk);
    if (e.service) c.services[e.service] = (c.services[e.service] || 0) + Number(e.amount_czk);
  }
  return out;
}

function People({ people, busy, run }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(null);
  const pending = useRef(null);
  const add = async e => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    pending.current ??= crypto.randomUUID();
    const ok = await run(() => rpc('admin_ledger_add_person', { p_id: pending.current, p_name: clean }),
      'Člena se nepodařilo přidat. Není to jméno, které už v seznamu je?', 'Člen přidán.');
    if (ok) { pending.current = null; setName(''); }
  };
  const rename = async e => {
    e.preventDefault();
    const ok = await run(() => rpc('admin_ledger_rename_person', { p_id: editing.id, p_name: editing.name.trim() }),
      'Jméno se nepodařilo změnit. Není už v seznamu?', 'Jméno uloženo.');
    if (ok) setEditing(null);
  };
  return html`<div class="ledger-people">
    <ul>${people.map(p => html`<li key=${p.id}>
      ${editing?.id === p.id
        ? html`<form class="ledger-inline" onSubmit=${rename}>
            <input aria-label="Nové jméno" value=${editing.name} maxlength="60" required
              onInput=${e => setEditing({ ...editing, name: e.currentTarget.value })}/>
            <button class="btn sm" disabled=${busy || !editing.name.trim()}>Uložit</button>
            <button type="button" class="btn ghost sm" onClick=${() => setEditing(null)}>Zrušit</button></form>`
        : html`<span>${p.name}</span><button type="button" class="btn ghost sm" disabled=${busy}
            onClick=${() => setEditing({ id: p.id, name: p.name })}>Přejmenovat</button>`}
    </li>`)}</ul>
    <form class="ledger-inline" onSubmit=${add}>
      <input aria-label="Jméno nového člena" placeholder="Jméno nového člena" value=${name} maxlength="60"
        onInput=${e => { pending.current = null; setName(e.currentTarget.value); }}/>
      <button class="btn sm" disabled=${busy || !name.trim()}><${Icon} n="plus" s="13"/>Přidat člena</button>
    </form>
  </div>`;
}

function Compose({ data, busy, run }) {
  const [d, setD] = useState(() => ({ ...blank, person: data.people[0]?.id || '', service: data.services[0] || '' }));
  const requestId = useRef(null);
  const set = (k, v) => { requestId.current = null; setD(p => ({ ...p, [k]: v })); };
  useEffect(() => { if (!d.person && data.people[0]) set('person', data.people[0].id); }, [data.people.length]);

  const amount = parseAmount(d.amount);
  const expense = d.kind === 'expense';
  const sub = expense && d.category === 'subscription';
  const newSvc = sub && d.service === NEW_SERVICE;
  const ready = d.person && amount && d.date && (!sub || (newSvc ? d.newService.trim() : d.service));

  const submit = async e => {
    e.preventDefault();
    if (!ready) return;
    const ok = await run(async () => {
      let service = sub ? d.service : '';
      if (newSvc) {
        service = await rpc('admin_ledger_add_service', { p_name: d.newService.trim() });
        setD(p => ({ ...p, service, newService: '' }));
      }
      requestId.current ??= crypto.randomUUID();
      await rpc('admin_ledger_add_entry', {
        p_id: requestId.current, p_person_id: d.person, p_kind: d.kind,
        p_category: expense ? d.category : '', p_service: service,
        p_amount_czk: amount, p_paid_on: d.date, p_note: d.note.trim(),
      });
    }, 'Záznam se nepodařilo uložit. Údaje zůstaly ve formuláři.', expense ? 'Výdaj zapsán.' : 'Vrácení zapsáno.');
    if (ok) { requestId.current = null; setD(p => ({ ...p, amount: '', note: '' })); }
  };

  return html`<form class="card ledger-compose" onSubmit=${submit}>
    <fieldset disabled=${busy}>
      <legend>Zapsat</legend>
      <div class="seg" role="group" aria-label="Typ záznamu">
        <button type="button" aria-pressed=${expense} onClick=${() => set('kind', 'expense')}>Výdaj ze svého</button>
        <button type="button" aria-pressed=${!expense} onClick=${() => set('kind', 'repayment')}>Vráceno členovi</button>
      </div>
      <div class="ledger-fields">
        <label>${expense ? 'Kdo platil' : 'Komu vráceno'}
          <select value=${d.person} onChange=${e => set('person', e.currentTarget.value)}>
            ${data.people.map(p => html`<option key=${p.id} value=${p.id}>${p.name}</option>`)}
          </select></label>
        <label>Datum<input type="date" value=${d.date} max=${today()} required onInput=${e => set('date', e.currentTarget.value)}/></label>
        <label>Částka (Kč)<input inputmode="decimal" placeholder="0" value=${d.amount} required
          aria-invalid=${d.amount && !amount ? 'true' : undefined} onInput=${e => set('amount', e.currentTarget.value)}/></label>
        ${expense && html`<label>Kategorie<select value=${d.category} onChange=${e => set('category', e.currentTarget.value)}>
          ${Object.entries(CATEGORIES).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}
        </select></label>`}
        ${sub && html`<label>Služba<select value=${d.service} onChange=${e => set('service', e.currentTarget.value)}>
          ${data.services.map(s => html`<option key=${s} value=${s}>${s}</option>`)}
          <option value=${NEW_SERVICE}>+ Přidat službu…</option>
        </select></label>`}
        ${newSvc && html`<label>Nová služba<input maxlength="40" placeholder="např. Canva" value=${d.newService}
          onInput=${e => set('newService', e.currentTarget.value)}/></label>`}
      </div>
      <label><span>Poznámka <span class="dim">(volitelně)</span></span>
        <input maxlength="500" value=${d.note} placeholder=${sub ? 'např. 20 USD, prosinec' : ''} onInput=${e => set('note', e.currentTarget.value)}/></label>
      <div><button class="btn primary" type="submit" disabled=${!ready}><${Icon} n="plus"/>${expense ? 'Zapsat výdaj' : 'Zapsat vrácení'}</button></div>
    </fieldset>
  </form>`;
}

function History({ entries, people, busy, run }) {
  const [who, setWho] = useState('all');
  const name = Object.fromEntries(people.map(p => [p.id, p.name]));
  const mine = entries.filter(e => who === 'all' || e.person_id === who);
  const live = mine.filter(e => !e.deleted_at), gone = mine.filter(e => e.deleted_at);
  const toggle = (e, deleted) => run(() => rpc('admin_ledger_set_deleted', { p_id: e.id, p_deleted: deleted }),
    'Změnu se nepodařilo uložit. Zkuste to znovu.', deleted ? 'Záznam smazán. Najdeš ho dole ve Smazaných.' : 'Záznam vrácen zpět.');
  const what = e => e.kind === 'repayment' ? 'Vráceno' : CATEGORIES[e.category] + (e.service ? ' · ' + e.service : '');
  const table = (rows, deleted) => html`<div class="tbl-wrap"><table class="tbl ledger-table">
    <thead><tr><th>Datum</th><th>Kdo</th><th>Za co</th><th>Poznámka</th><th class="num">Částka</th><th><span class="sr">Akce</span></th></tr></thead>
    <tbody>${rows.map(e => html`<tr key=${e.id} data-kind=${e.kind}>
      <td>${dateCs(e.paid_on)}</td><td>${name[e.person_id] || '?'}</td><td>${what(e)}</td>
      <td class="ledger-note">${e.note}</td>
      <td class="num">${e.kind === 'repayment' ? '−' : ''}${kc(Number(e.amount_czk))}</td>
      <td class="num"><button type="button" class="btn ghost sm" disabled=${busy}
        aria-label=${(deleted ? 'Obnovit' : 'Smazat') + ' záznam ' + dateCs(e.paid_on) + ' ' + kc(Number(e.amount_czk))}
        onClick=${() => toggle(e, !deleted)}><${Icon} n=${deleted ? 'reset' : 'trash'} s="14"/>${deleted ? 'Obnovit' : ''}</button></td>
    </tr>`)}</tbody></table></div>`;
  return html`<section class="card ledger-history" aria-labelledby="ledger-hist">
    <div class="ledger-head"><h2 id="ledger-hist">Historie <span class="dim">${live.length}</span></h2>
      <select aria-label="Filtrovat podle člena" value=${who} onChange=${e => setWho(e.currentTarget.value)}>
        <option value="all">Všichni</option>${people.map(p => html`<option key=${p.id} value=${p.id}>${p.name}</option>`)}
      </select></div>
    ${live.length ? table(live, false) : html`<p class="dim ledger-empty">Zatím žádné záznamy.</p>`}
    ${gone.length > 0 && html`<details class="ledger-deleted"><summary>Smazané <span class="dim">${gone.length}</span></summary>${table(gone, true)}</details>`}
  </section>`;
}

export function Ledger() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const running = useRef(false);
  const membersOpen = useRef(null); // open on first visit with nobody listed; stays as the user leaves it

  async function run(action, failure, success) {
    if (running.current) return false;
    running.current = true;
    setBusy(true); setError(''); setFeedback('');
    try {
      await action();
      setData(await rpc('admin_ledger_list'));
      if (success) setFeedback(success);
      return true;
    } catch {
      setError(failure);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const load = () => run(() => {}, 'Transakce se nepodařilo načíst. Zkuste je obnovit.');
  useEffect(() => { load(); }, []);

  const rows = data ? balances(data.people, data.entries) : [];
  // Someone repaid more than they paid owes the difference back; it must not hide what others are still owed.
  const owed = rows.reduce((s, r) => s + Math.max(r.owed, 0), 0);
  const over = rows.filter(r => r.owed < 0);
  const paid = rows.reduce((s, r) => s + r.paid, 0);
  const cats = data ? byCategory(data.entries) : {};

  return html`<div class="page ledger" lang="cs">
    <header class="ledger-header">
      <div><h1>Transakce</h1>
        <p class="dim">Co jsme za firmu zaplatili ze svého a co nám už bylo vráceno. Do financí ani profitu se nepočítá.</p></div>
      <button type="button" class="btn sm" disabled=${busy} onClick=${load}><${Icon} n="refresh" s="14"/>Obnovit</button>
    </header>
    ${error && html`<p class="ledger-message" role="alert">${error}</p>`}
    <div class="ledger-feedback" role="status">${feedback || (busy && !data ? 'Načítám transakce…' : '')}</div>

    ${data && html`
      <section class="ledger-summary" aria-label="Souhrn">
        <div class="card ledger-total"><div class="l">Zbývá doplatit celkem</div><div class="v">${kc(owed)}</div>
          <div class="s">Celkem zaplaceno ze svého: ${kc(paid)}</div>
          ${over.length > 0 && html`<div class="s ledger-over">Vráceno navíc: ${over.map(r => r.name + ' ' + kc(-r.owed)).join(', ')}</div>`}</div>
        ${rows.map(r => html`<div class="card ledger-person" key=${r.id}>
          <h3>${r.name}</h3>
          <dl><dt>Zaplatil ze svého</dt><dd>${kc(r.paid)}</dd><dt>Vráceno</dt><dd>${kc(r.repaid)}</dd>
            ${r.owed < 0 ? html`<dt>Vráceno navíc</dt><dd class="owed">${kc(-r.owed)}</dd>` : html`<dt>Zbývá</dt><dd class=${r.owed > 0 ? 'owed' : ''}>${kc(r.owed)}</dd>`}</dl>
        </div>`)}
      </section>

      ${data.people.length
        ? html`<${Compose} data=${data} busy=${busy} run=${run}/>`
        : html`<p class="card ledger-empty">Nejdřív přidej členy týmu (dole v sekci Členové). Pak můžeš zapisovat platby.</p>`}

      ${Object.keys(cats).length > 0 && html`<section class="card ledger-cats" aria-labelledby="ledger-cats">
        <h2 id="ledger-cats">Podle kategorií</h2>
        <ul>${Object.keys(CATEGORIES).filter(k => cats[k]).map(k => html`<li key=${k}>
          <span>${CATEGORIES[k]}</span><b>${kc(cats[k].total)}</b>
          ${Object.keys(cats[k].services).length > 0 && html`<ul>${Object.entries(cats[k].services).sort((a, b) => b[1] - a[1])
            .map(([s, v]) => html`<li key=${s}><span>${s}</span><span>${kc(v)}</span></li>`)}</ul>`}
        </li>`)}</ul>
      </section>`}

      <${History} entries=${data.entries} people=${data.people} busy=${busy} run=${run}/>

      <details class="card ledger-members" open=${membersOpen.current ??= !data.people.length}>
        <summary>Členové <span class="dim">${data.people.length}</span></summary>
        <${People} people=${data.people} busy=${busy} run=${run}/>
      </details>`}
  </div>`;
}
