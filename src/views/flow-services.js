import { html, useLoad, useRef, useState } from '../ui.js';
import { fmt, rpc } from '../api.js';
import { toast, useStore } from '../store.js';
import { FlowLink, payoutSettingsUrl, serviceCatalog } from './flow-home.js';

export function editError(error) {
  if (error.code === 'FLOW_PAYOUT_DATE_INVALID') return 'Zadejte termín v budoucnosti.';
  return error.code === 'EDIT_CONFLICT'
    ? 'Někdo mezitím uložil změnu. Obnovte údaje a zkontrolujte svůj návrh.'
    : 'Změnu se nepodařilo uložit. Zkontrolujte údaje a zkuste to znovu.';
}

function ServiceRow({ service, row, editable, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [account, setAccount] = useState(row.account || '');
  const [owner, setOwner] = useState(row.owner_label || '');
  const [cost, setCost] = useState(row.monthly_czk ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  async function save(event) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = await rpc('admin_flow_service_save', {
        p_id: service.id, p_version: row.version, p_account: account.trim(), p_owner: owner.trim(),
        p_cost: cost === '' ? null : Number(cost),
      });
      onSaved(saved);
      setEditing(false);
      toast('Služba uložena.');
    } catch (e) { setError(editError(e)); }
    finally { sending.current = false; setBusy(false); }
  }
  return html`<li class="flow-service">
    <div class="flow-service-summary"><div><h3><u>${service.label}</u></h3><span class="flow-muted">${service.vendor}</span></div>
      <div><small>Účet</small><span>${row.account || '—'}</span></div>
      <div><small>Správce</small><span>${row.owner_label || '—'}</span></div>
      <div><small>Měsíční výdaj</small><strong>${fmt.czk(row.monthly_czk)}</strong></div>
      <div class="flow-service-actions">
        ${service.href && html`<${FlowLink} href=${service.href}>Otevřít</${FlowLink}>`}
        ${editable && html`<button class="btn sm" type="button" aria-expanded=${editing} onClick=${() => {
          setAccount(row.account || ''); setOwner(row.owner_label || ''); setCost(row.monthly_czk ?? ''); setError(''); setEditing(!editing);
        }} disabled=${busy} aria-label=${'Upravit službu ' + service.label}>Upravit</button>`}
      </div>
    </div>
    ${editing && html`<form class="flow-edit" onSubmit=${save}>
      <label>Označení účtu<input class="in" value=${account} maxlength="100" onInput=${e => setAccount(e.currentTarget.value)}/></label>
      <label>Správce<input class="in" value=${owner} maxlength="80" onInput=${e => setOwner(e.currentTarget.value)}/></label>
      <label>Měsíční výdaj v Kč<input class="in" type="number" min="0" max="10000000" step="0.01" value=${cost}
        onInput=${e => setCost(e.currentTarget.value)}/></label>
      <button type="submit" class="btn primary" disabled=${busy}>Uložit</button>
      ${error && html`<p class="flow-notice" role="alert">${error}</p>`}
    </form>`}
  </li>`;
}

function localInputValue(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function PayoutForm({ payout, editable, onSaved }) {
  const [date, setDate] = useState(localInputValue(payout.at));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  async function save(event) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = await rpc('admin_flow_payout_save', {
        p_version: payout.version, p_at: date ? new Date(date).toISOString() : null,
      });
      onSaved(saved);
      toast('Termín výplaty uložen.');
    } catch (e) { setError(editError(e)); }
    finally { sending.current = false; setBusy(false); }
  }
  return html`<section class="flow-panel" aria-labelledby="flow-payout-title">
    <div class="flow-section-head"><h2 id="flow-payout-title">Další výplata</h2><${FlowLink} href=${payoutSettingsUrl}>Otevřít platby</${FlowLink}></div>
    <p class="flow-muted">Odpočet vychází z termínu zapsaného podle <u>pokladny</u>.</p>
    <form class="flow-edit flow-payout-form" onSubmit=${save}>
      <label>Termín · ${Intl.DateTimeFormat().resolvedOptions().timeZone}
        <input class="in" type="datetime-local" value=${date} disabled=${!editable || busy} onInput=${e => setDate(e.currentTarget.value)}/></label>
      ${editable && html`<button class="btn primary" type="submit" disabled=${busy || date === localInputValue(payout.at)}>Uložit termín</button>`}
      ${error && html`<p class="flow-notice" role="alert">${error}</p>`}
    </form>
  </section>`;
}

export function FlowServices() {
  const role = useStore(s => s.role);
  const { data, error, reload } = useLoad(() => rpc('admin_flow_workspace'));
  const [saved, setSaved] = useState({});
  const [payoutSaved, setPayoutSaved] = useState(null);
  const rows = Object.fromEntries((data?.services || []).map(row => [row.id, row]));
  for (const [id, row] of Object.entries(saved)) {
    if (row.version > (rows[id]?.version ?? -1)) rows[id] = row;
  }
  const defined = Object.values(rows).filter(row => row.monthly_czk != null);
  const total = defined.reduce((sum, row) => sum + Number(row.monthly_czk), 0);
  const payout = payoutSaved && payoutSaved.version > (data?.payout?.version ?? -1) ? payoutSaved : data?.payout;
  const editable = role === 'owner' || role === 'editor';
  return html`<div class="page flow-page flow-services" lang="cs">
    <header class="flow-hero"><div><a class="flow-link" href="#/overview">← Provozní přehled</a><h1>Služby a náklady</h1></div>
      <button class="btn flow-refresh" type="button" onClick=${() => reload(true)}>Obnovit údaje</button></header>
    ${error && html`<p class="flow-notice" role="alert">Údaje se nepodařilo načíst. Zkuste stránku obnovit.</p>`}
    ${!data && !error && html`<p class="flow-muted" role="status">Načítám služby…</p>`}
    ${data && html`<section class="flow-panel" aria-labelledby="flow-services-title">
      <div class="flow-section-head"><h2 id="flow-services-title">Používané služby</h2>
        <strong>${defined.length ? fmt.czk(total) + ' / měsíc' : 'Výdaje zatím chybí'}</strong></div>
      <p class="flow-muted">${defined.length} z ${serviceCatalog.length} služeb má zadaný výdaj. U účtu stačí název nebo fakturační e-mail.</p>
      <ul class="flow-service-list">${serviceCatalog.map(service => rows[service.id] &&
        html`<${ServiceRow} key=${service.id + ':' + rows[service.id].version} service=${service} row=${rows[service.id]}
          editable=${editable} onSaved=${row => setSaved(previous => ({ ...previous, [row.id]: row }))}/>`)}</ul>
    </section>`}
    ${payout && html`<${PayoutForm} key=${payout.version} payout=${payout} editable=${role === 'owner'} onSaved=${setPayoutSaved}/>`}
  </div>`;
}
