import { forgetRpc, html, useEffect, useLoad, usePeriod, useRef, useRpc, useState } from '../ui.js';
import { rpc, fmt } from '../api.js';
import { toast, useStore } from '../store.js';
import { financePeriod, cashForecast, pragueDay, metaCoverage, recentCompleteProfit, shopifyPaymentSync } from './finance-model.js';

const amount = (value) => value === '' || value == null ? null : Number(value);
const money = (value) => value == null ? 'Chybí údaje' : value.toLocaleString('cs-CZ', {style:'currency',currency:'CZK',minimumFractionDigits:0});
const emptyExpense = () => ({id: crypto.randomUUID(), revision: 0, person_id: '', transaction_date: pragueDay(), amount_czk: '', description: '', category: 'other'});
const emptyPerson = () => ({id: crypto.randomUUID(), revision: 0, name: '', active: true});

export function FinanceSummary({ source, days }) {
  const t = financePeriod(source, days);
  if (!t) return html`<p role="status">Načítám finance…</p>`;
  const recent = recentCompleteProfit(source, t);
  const paymentSync = shopifyPaymentSync(source);
  const rows = [
    ['Platby Shopify po vratkách', t.salesRevenue],
    ['Potvrzené vratky', t.refunds],
    ['AI (odhad z vyúčtování)', t.generation],
    [t.metaComplete ? 'Reklama Meta' : 'Reklama Meta · načtená útrata', t.metaKnownSpend],
    ['Tisk a doprava (podle sazeb)', t.printing],
    ['Předplatná', t.subscriptions],
    ['Ostatní výdaje', t.other],
    ['Zisk', t.profit],
    ['Čistý zisk', t.cleanProfit],
  ];
  return html`<div class="calc">
    ${rows.map(([label, value]) => html`<div class="calc-r" key=${label}><span>${label}</span><b>${money(value)}</b></div>`)}
  </div>
    <p class=${'small ' + (paymentSync.delayed ? 'amber' : 'dim')} role="status">${paymentSync.label}</p>
    ${t.salesRevenue != null && t.provisionalPaidOrders > 0 && html`<p class="small dim">V tržbách jsou i nové zaplacené objednávky (${t.provisionalPaidOrders}), které čekají na ověření proti transakcím Shopify. Do zisku vstoupí po ověření.</p>`}
    ${recent?.profit != null && html`<p class="small">Za úplné období <b>${recent.from} až ${recent.to}</b> činí zisk <b>${money(recent.profit)}</b> a čistý zisk <b>${money(recent.cleanProfit)}</b>.</p>`}
    ${!t.metaComplete && html`<p class="small amber">${metaCoverage(t)}. K výpočtu zisku chybí útrata za zbývající dny.</p>`}
    ${!t.paymentComplete && html`<p class="small amber">Ve zvoleném období chybí ověřené údaje o platbách nebo vratkách.</p>`}
    ${!t.costComplete && html`<p class="small amber">Chybí sazba za tisk nebo kalibrace nákladů AI.</p>`}`;
}

export function SystemFinance({ role }) {
  const summary = useRpc('admin_finance_summary_v2', {}, 30000);
  const {days} = usePeriod();
  const [busy, setBusy] = useState(false);
  const settings = summary.data?.settings;
  const configured = settings?.print_cost_czk;
  const sizes = ['20x30','45x30','60x40','60x90'];
  const save = async (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const prices = Object.fromEntries(sizes.filter(size => values.get(size) !== '').map(size => [size, Number(values.get(size))]));
    setBusy(true);
    try {
      await rpc('admin_setting_set', {p_key:'print_cost_czk',p_value:prices});
      await rpc('admin_setting_set', {p_key:'delivery_czk',p_value:Number(values.get('delivery'))});
      summary.reload(true);
      toast('Sazby uloženy');
    } catch { toast('Sazby se nepodařilo uložit.', 'err'); }
    finally { setBusy(false); }
  };
  return html`<section class="card money"><h3>Finance</h3>
    ${summary.error ? html`<p class="amber">Finance se nepodařilo načíst.</p>` : html`<${FinanceSummary} source=${summary.data} days=${days}/>`}
    <a href="#/analytics/finance">Výdaje, výplaty a plán hotovosti</a>
    ${settings && html`<details class="fold"><summary>Sazby tisku a dopravy</summary>
      <form class="col" style="gap:8px" onSubmit=${save}>
        ${sizes.map(size => html`<label class="f" key=${size}>${size} cm (Kč)<input class="in" name=${size} type="number" min="0" step="0.01" defaultValue=${configured?.[size] ?? ''} disabled=${role !== 'owner'}/></label>`)}
        <label class="f">Doprava za objednávku (Kč)<input class="in" name="delivery" type="number" min="0" step="0.01" required defaultValue=${settings.delivery_czk} disabled=${role !== 'owner'}/></label>
        ${role === 'owner' && html`<button class="btn primary" disabled=${busy}>Uložit sazby</button>`}
      </form>
    </details>`}
  </section>`;
}

export function TeamExpenses({ days, period, onSave }) {
  const role = useStore(s => s.role);
  const ledger = useLoad(() => rpc('admin_finance_ledger'));
  const [team, setTeam] = useState(null), [expense, setExpense] = useState(null);
  const [history, setHistory] = useState(null), [busy, setBusy] = useState(false);
  const inFlight = useRef(false), lastRequest = useRef(null);
  const owner = role === 'owner';
  if (ledger.error) return html`<p class="amber">Výdaje se nepodařilo načíst.</p>`;
  if (!ledger.data) return html`<p role="status">Načítám výdaje…</p>`;
  const save = async (entity, row) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const { id, revision, ...values } = row;
    const payload = JSON.stringify({entity, id, revision, values});
    if (lastRequest.current?.payload !== payload) lastRequest.current = {payload, key: crypto.randomUUID()};
    try {
      await rpc('admin_finance_ledger_save', {p_request: lastRequest.current.key, p_entity: entity, p_id: id, p_revision: revision, p_values: values});
      if (entity === 'team') setTeam(null);
      else setExpense(null);
      ledger.reload(true);
      onSave();
      toast('Uloženo');
    } catch (error) {
      toast(error.code === 'EDIT_CONFLICT' ? 'Záznam se mezitím změnil. Obnov seznam.' : 'Uložení se nezdařilo. Zkontroluj zadané údaje.', 'err');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const {team: people, expenses} = ledger.data;
  const names = new Map(people.map(person => [person.id, person.name]));
  const selected = expenses.filter(row => !row.voided && period && row.transaction_date >= period.from && row.transaction_date <= period.to);
  const field = (row, setter, key) => ({value: row[key] ?? '', onInput: e => setter({...row, [key]: e.target.value})});
  const versions = async (row) => {
    try { setHistory({id: row.id, rows: await rpc('admin_finance_ledger_history', {p_expense: row.id})}); }
    catch { toast('Historii se nepodařilo načíst.', 'err'); }
  };
  return html`<section class="card">
    <h3>Týmové výdaje<span class="grow"></span><span class="small dim">${days} dní</span></h3>
    ${people.length ? html`<div class="tbl-wrap"><table class="tbl slim">
      <thead><tr><th>Osoba</th><th>Uhrazené výdaje v období</th><th>Podíl z čistého zisku</th>${owner && html`<th></th>`}</tr></thead>
      <tbody>${people.map(p => {
        const total = selected.filter(row => row.person_id === p.id).reduce((sum, row) => sum + row.amount_czk, 0);
        return html`<tr key=${p.id}><td>${p.name}${!p.active && ' (vyřazeno)'}</td><td>${money(total)}</td>
          <td>${p.active && period?.cleanProfit != null ? money(period.cleanProfit * 0.25) : '–'}</td>
          ${owner && html`<td><button class="btn sm" onClick=${() => setTeam(p)}>Upravit</button></td>`}</tr>`;
      })}</tbody>
    </table></div>` : html`<p>Seznam členů je prázdný.</p>`}
    <p class="small dim">Podíl každého aktivního člena je 25 % čistého zisku. Uhrazené výdaje se evidují zvlášť pro náhrady.</p>
    ${owner && html`<div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" onClick=${() => setTeam(emptyPerson())}>Přidat člena</button>
      <button class="btn sm" disabled=${!people.some(p => p.active)} onClick=${() => setExpense(emptyExpense())}>Přidat výdaj</button></div>`}
    ${team && html`<form class="col" style="gap:8px" onSubmit=${e => { e.preventDefault(); save('team', team); }}>
      <label class="f">Jméno<input class="in" required maxlength="80" ...${field(team,setTeam,'name')}/></label>
      ${team.revision > 0 && html`<label><input type="checkbox" checked=${team.active} onChange=${e => setTeam({...team, active:e.target.checked})}/> Aktivní člen</label>`}
      <div class="row"><button class="btn primary" disabled=${busy}>Uložit člena</button><button class="btn ghost" type="button" onClick=${() => setTeam(null)}>Zavřít</button></div>
    </form>`}
    ${expense && html`<form class="col" style="gap:8px" onSubmit=${e => { e.preventDefault(); save('expense', {...expense, amount_czk: amount(expense.amount_czk)}); }}>
      <label class="f">Kdo zaplatil<select class="in" required ...${field(expense,setExpense,'person_id')}><option value="">Vyber osobu</option>
        ${people.filter(p => p.active || p.id === expense.person_id).map(p => html`<option value=${p.id}>${p.name}</option>`)}</select></label>
      <label class="f">Datum platby<input class="in" type="date" max=${pragueDay()} required ...${field(expense,setExpense,'transaction_date')}/></label>
      <label class="f">Částka v Kč<input class="in" type="number" min="0.01" step="0.01" required ...${field(expense,setExpense,'amount_czk')}/></label>
      <label class="f">Popis<input class="in" maxlength="160" required ...${field(expense,setExpense,'description')}/></label>
      <label class="f">Kategorie<select class="in" ...${field(expense,setExpense,'category')}><option value="other">Ostatní</option><option value="subscription">Předplatné</option></select></label>
      ${expense.revision > 0 && html`<label><input type="checkbox" checked=${expense.voided} onChange=${e => setExpense({...expense, voided:e.target.checked})}/> Stornovat výdaj</label>`}
      <div class="row"><button class="btn primary" disabled=${busy}>Uložit výdaj</button><button class="btn ghost" type="button" onClick=${() => setExpense(null)}>Zavřít</button></div>
    </form>`}
    <details class="fold"><summary>Historie výdajů</summary>
      <div class="tbl-wrap"><table class="tbl slim"><thead><tr><th>Datum</th><th>Osoba</th><th>Výdaj</th><th>Kč</th><th></th></tr></thead><tbody>
        ${expenses.map(row => html`<tr key=${row.id}><td>${row.transaction_date}</td><td>${names.get(row.person_id)}</td>
          <td>${row.description}<div class="tiny dim">${row.voided ? 'Stornováno' : row.category === 'subscription' ? 'Předplatné' : 'Ostatní'}</div></td><td>${money(row.amount_czk)}</td>
          <td>${owner && html`<button class="btn sm" onClick=${() => setExpense(row)}>Upravit</button>`}<button class="btn sm" onClick=${() => versions(row)}>Změny</button></td></tr>`)}
      </tbody></table></div>
      ${history && html`<ul class="list">${history.rows.map(({at, expense: row}) => html`<li>${fmt.date(at)} · ${names.get(row.person_id)} · ${row.transaction_date} · ${row.description} · ${money(row.amount_czk)} ${row.voided ? '· stornováno' : ''}</li>`)}</ul>`}
    </details>
  </section>`;
}

const payoutErrors = {
  SHOPIFY_PAYOUT_ACCESS_DENIED: 'Shopify nepovolilo čtení zůstatku nebo výplat.',
  SHOPIFY_PAYOUT_SCOPES_MISSING: 'Aplikaci chybí oprávnění ke čtení účtu i výplat Shopify Payments.',
  SHOPIFY_PAYOUT_ACCOUNT_SCOPE_MISSING: 'Aplikaci chybí oprávnění ke čtení účtu Shopify Payments.',
  SHOPIFY_PAYOUT_SCOPE_MISSING: 'Aplikaci chybí oprávnění ke čtení výplat Shopify Payments.',
  SHOPIFY_PAYOUT_VIEW_PERMISSION: 'Oprávnění aplikace jsou udělená. Shopify stále zamítá přístup k výplatám.',
  SHOPIFY_NOT_CONFIGURED: 'Serverové připojení k Shopify chybí.',
  PAYMENTS_NOT_ACTIVE: 'Shopify Payments nevrátil aktivní účet.',
};
const payoutStatus = {SCHEDULED:'Naplánováno', IN_TRANSIT:'Na cestě', PAID:'Vyplaceno', FAILED:'Selhalo', CANCELED:'Zrušeno'};

const metaStates = {fresh:'Aktuální', stale:'Zastaralé', running:'Probíhá', queued:'Ve frontě', error:'Chyba'};
const metaErrors = {
  api:'Meta nevrátila výsledky. Zkontroluj připojení.',
  validation:'Meta vrátila neúplné výsledky.',
  database:'Výsledky se nepodařilo uložit.',
  timeout:'Synchronizace překročila časový limit.',
  unknown:'Synchronizaci se nepodařilo dokončit.',
};
export function MetaSyncStatus({ sync }) {
  const role = useStore(s => s.role);
  const [busy, setBusy] = useState(false);
  const state = sync.data;
  const request = async () => {
    setBusy(true);
    try {
      const result = await rpc('admin_finance_meta_request');
      toast(result.state === 'queued' ? 'Obnovení je ve frontě.' : 'Meta byla právě obnovena nebo se ještě načítá.');
      forgetRpc('admin_finance_meta_status');
      sync.reload(true);
    } catch { toast('Obnovení se nepodařilo zařadit.', 'err'); }
    finally { setBusy(false); }
  };
  return html`<section class="card"><h3>Synchronizace útraty Meta</h3>
    <p>${sync.error ? 'Stav se nepodařilo načíst.' : metaStates[state?.state] || 'Načítám stav…'}
      ${state?.last_success && html` · Úspěšně obnoveno ${fmt.date(state.last_success)}`}</p>
    ${state?.error && html`<p class="amber">${metaErrors[state.error] || metaErrors.unknown} <a href="https://n8n.pustay.cz/workflow/zSBfkiasfRmfswUL">Otevřít synchronizaci</a></p>`}
    ${role === 'owner' && html`<button class="btn sm" disabled=${busy || !state || ['queued','running'].includes(state.state)} onClick=${request}>Obnovit útratu</button>`}
  </section>`;
}

function Payouts({data}) {
  const snapshot = data?.snapshot;
  const rows = [...(snapshot?.payouts || [])].sort((a,b) => b.issuedAt.localeCompare(a.issuedAt));
  return html`<section class="card"><h3>Výplaty Shopify</h3>
    <p>${data?.error ? payoutErrors[data.error] || 'Výplaty se nepodařilo načíst.' : data?.last_success ? 'Obnoveno ' + fmt.date(data.last_success) : 'Čekám na údaje o výplatách.'}</p>
    ${snapshot && html`<p>Zůstatek u Shopify: ${snapshot.balance.map(b => Number(b.amount).toLocaleString('cs-CZ') + ' ' + b.currencyCode).join(', ') || '–'}</p>`}
    ${rows.length > 0 && html`<details class="fold"><summary>Přehled výplat</summary><div class="tbl-wrap"><table class="tbl slim">
      <thead><tr><th>Datum u Shopify</th><th>Stav</th><th>Částka</th></tr></thead><tbody>
      ${rows.map(p => html`<tr key=${p.id}><td>${fmt.date(p.issuedAt)}</td><td>${payoutStatus[p.status] || p.status}</td>
        <td>${p.transactionType === 'WITHDRAWAL' ? 'Odchozí · ' : ''}${Number(p.net.amount).toLocaleString('cs-CZ')} ${p.net.currencyCode}</td></tr>`)}
    </tbody></table></div></details>`}
    <p class="dim small">Datum Shopify je termín výplaty. Datum připsání na bankovní účet se může lišit.</p>
  </section>`;
}

export function CashPlanning({days}) {
  const summary = useRpc('admin_finance_summary_v2', {}, 30000);
  const payments = useLoad(() => rpc('admin_finance_shopify_payouts'));
  const meta = useLoad(() => rpc('admin_meta_report', {p_days: 8}));
  const sync = useRpc('admin_finance_meta_status', {}, 15000);
  useEffect(() => {
    if (!sync.data?.last_success) return;
    summary.reload(true);
    meta.reload(true);
  }, [sync.data?.last_success]);
  const [cash, setCash] = useState(''), [cashDate, setCashDate] = useState(''), [reserve, setReserve] = useState('');
  const [complete, setComplete] = useState(false), [obligations, setObligations] = useState([]);
  const today = pragueDay();
  const t = financePeriod(summary.data, days);
  const recent = financePeriod({...summary.data, days: summary.data?.days?.slice(0, -1)}, 7);
  const attributed = recent && meta.data?.daily?.filter(row => row.day >= recent.from && row.day <= recent.to);
  const paid = attributed?.length === 7 ? attributed.reduce((sum, row) => sum + row.paid, 0) : null;
  const forecast = cashForecast({today, now: Date.now(), cash: amount(cash), cashDate, reserve: amount(reserve), complete,
    obligations: obligations.map(row => ({...row, amount: amount(row.amount)})), payments: payments.data,
    finance: recent, meta: {paid, spend: recent?.ads, syncedAt: sync.data?.last_success, state: sync.data?.state}});
  const update = (index, change) => setObligations(rows => rows.map((row, i) => i === index ? {...row, ...change} : row));
  return html`<section class="card"><h3>Finance za vybrané období</h3>
    ${summary.error ? html`<p class="amber">Finance se nepodařilo načíst.</p>` : html`<${FinanceSummary} source=${summary.data} days=${days}/>`}</section>
    <${MetaSyncStatus} sync=${sync}/>
    <${Payouts} data=${payments.data}/>
    <section class="card"><h3>Plán reklamy z vlastní hotovosti</h3>
      <p class="small">Výhled na 14 dní. Vychází z potvrzeného zůstatku, zadaných splatností a výplat Shopify. Výplaty plán počítá dva dny po termínu u Shopify. Budoucí prodeje mají v plánu nulovou hodnotu.</p>
      <div class="row" style="flex-wrap:wrap;gap:12px">
        <label class="f">Disponibilní zůstatek (Kč)<input class="in" type="number" min="0" value=${cash} onInput=${e => setCash(e.target.value)}/></label>
        <label class="f">Datum ověření zůstatku<input class="in" type="date" max=${today} value=${cashDate} onInput=${e => setCashDate(e.target.value)}/></label>
        <label class="f">Minimální rezerva (Kč)<input class="in" type="number" min="0" value=${reserve} onInput=${e => setReserve(e.target.value)}/></label>
      </div>
      <details class="fold" open><summary>Nesplacené a plánované závazky</summary>
        ${obligations.map((row, i) => html`<div class="row" style="flex-wrap:wrap;gap:8px;margin:8px 0" key=${row.id}>
          <label class="f">Výdaj<input class="in" value=${row.name} onInput=${e => update(i,{name:e.target.value})}/></label>
          <label class="f">Splatnost<input class="in" type="date" value=${row.day} onInput=${e => update(i,{day:e.target.value})}/></label>
          <label class="f">Kč<input class="in" type="number" min="0" value=${row.amount} onInput=${e => update(i,{amount:e.target.value})}/></label>
          <button class="btn sm" onClick=${() => setObligations(rows => rows.filter(r => r.id !== row.id))}>Odebrat</button></div>`)}
        <div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn sm" onClick=${() => setObligations(rows => [...rows,{id:crypto.randomUUID(),name:'',day:'',amount:''}])}>Přidat splatnost</button>
          <label><input type="checkbox" checked=${complete} onChange=${e => setComplete(e.target.checked)}/> Zahrnul/a jsem tisk, dopravu, AI, reklamu, předplatná a ostatní platby.</label></div>
      </details>
      <div class="calc-r"><span>Dostupný denní rozpočet</span><b>${forecast.budget == null ? 'Bez doporučení' : money(forecast.budget)}</b></div>
      <div class="calc-r"><span>Nejnižší plánovaný zůstatek</span><b>${money(forecast.lowest)}</b></div>
      ${forecast.budget != null && html`<p>Rozpočet omezuje zůstatek dne ${forecast.constraint}.</p>`}
      ${forecast.issues.length > 0 && html`<ul class="list">${forecast.issues.map(issue => html`<li class="amber">${issue}</li>`)}</ul>`}
      <p class="dim small">Příspěvek na objednávku ${money(forecast.contribution)} · Získání objednávky ${money(forecast.acquisitionCost)}</p>
      ${forecast.projection.length > 0 && html`<details class="fold"><summary>Denní výhled</summary><div class="tbl-wrap"><table class="tbl slim">
        <thead><tr><th>Datum</th><th>Závazky</th><th>Plánované výplaty</th><th>Nejnižší stav</th><th>Stav na konci dne</th></tr></thead><tbody>
        ${forecast.projection.map(row => html`<tr key=${row.day}><td>${row.day}</td><td>${money(row.due)}</td><td>${money(row.confirmedPayout)}</td><td>${money(row.minimum)}</td><td>${money(row.closing)}</td></tr>`)}
      </tbody></table></div></details>`}
    </section>
    <${TeamExpenses} days=${days} period=${t} onSave=${() => summary.reload(true)}/>`;
}
