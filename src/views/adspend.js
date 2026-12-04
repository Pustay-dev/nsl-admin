import { html, useState, useRef, Skel, useLoad, clearCache } from '../ui.js';
import { rpc } from '../api.js';
import { toast } from '../store.js';
import { adspendPreview } from '../adspend.js';

const money = v => Number(v).toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kč';
export function AdSpendCard({ role, onSaved }) {
  const { data, error, reload } = useLoad(() => rpc('admin_adspend_state'));
  const [total, setTotal] = useState(''), [asOf, setAsOf] = useState(''), [start, setStart] = useState('');
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState('');
  const pending = useRef(null);
  if (error) return html`<section class="card"><h3>Výdaje na reklamu</h3><div class="red small">${error.message}</div><button class="btn sm" onClick=${() => reload()}>Načíst znovu</button></section>`;
  if (!data) return html`<section class="card"><h3>Výdaje na reklamu</h3><${Skel} hgt=${120}/></section>`;
  const end = asOf || data.today, begin = data.latest ? data.start_day : start || data.start_day;
  const plan = adspendPreview(data, total, end, begin);
  const change = setter => e => { setter(e.target.value); pending.current = null; setFailure(''); };
  const save = async e => {
    e.preventDefault();
    if (busy || role !== 'owner' || plan.error) return;
    setBusy(true); setFailure('');
    pending.current ||= { p_total_czk: Number(total), p_as_of: end, p_start_day: begin, p_expected_version: data.version, p_request_id: crypto.randomUUID() };
    try {
      await rpc('admin_adspend_record', pending.current);
      pending.current = null; setTotal('');
      clearCache(); reload(true); onSaved?.();
      window.dispatchEvent(new Event('nsl:finance-changed'));
      toast('Výdaje na reklamu uloženy a rozpočítány do statistik.');
    } catch (err) {
      const stale = String(err.code || err.message).includes('ADSPEND_CHANGED');
      if (stale) { pending.current = null; reload(true); }
      setFailure(stale ? 'Mezitím přibyl jiný zápis. Zkontrolujte nový rozpis a potvrďte znovu.' : String(err.code || err.message).includes('ADSPEND_') ? 'Zápis se nepodařil. Zkontrolujte částku a období.' : 'Uložení se nepotvrdilo. Zkuste znovu; stejný požadavek se nezapočítá dvakrát.');
    } finally { setBusy(false); }
  };
  return html`<section class="card"><h3>Výdaje na reklamu</h3>
    <p class="small muted">Zadejte celkovou útratu v Kč od začátku. Do nového období se rovnoměrně rozpočítá pouze rozdíl od předchozího zápisu.</p>
    ${data.latest && html`<div class="small" style="margin-bottom:10px">Poslední stav k ${data.latest.as_of}: <b>${money(data.latest.total_czk)}</b></div>`}
    <form onSubmit=${save} class="col" style="gap:10px">
      <label class="f">Celková útrata za reklamu (Kč)<input class="in" type="number" step="0.01" min="0" max="1000000000" value=${total} disabled=${role !== 'owner' || busy} onInput=${change(setTotal)} required/></label>
      <div class="grid g2">
        ${!data.latest && html`<label class="f">Počítat od<input class="in" type="date" value=${begin} max=${end} disabled=${role !== 'owner' || busy} onInput=${change(setStart)} required/></label>`}
        <label class="f">Stav k datu (včetně)<input class="in" type="date" value=${end} min=${data.latest?.as_of || begin} max=${data.today} disabled=${role !== 'owner' || busy} onInput=${change(setAsOf)} required/></label>
      </div>
      ${total !== '' && (plan.error ? html`<div class="small red" role="status">${plan.error}</div>` : html`<div class="small" role="status">${plan.correction ? 'Oprava stejného dne: přepočítá se poslední období.' : 'Nové období:'} ${plan.from} až ${plan.to} (${plan.days} dní).<br/>Rozpočítá se <b>${money(plan.delta)}</b>, denně ${money(plan.low)}${plan.low !== plan.high ? ' až ' + money(plan.high) : ''}.</div>`)}
      <div class="tiny dim">Potvrzené dny nahradí odhad i údaje z Meta, nesčítají se s nimi. Další dny používají dosavadní zdroj. Zápis ke stejnému datu opraví poslední období; starší období zůstávají zachovaná.</div>
      ${failure && html`<div class="small red" role="alert">${failure}</div>`}
      <button class="btn primary" type="submit" disabled=${role !== 'owner' || busy || !!plan.error}>${busy ? 'Ukládám…' : 'Uložit a rozpočítat'}</button>
      ${role !== 'owner' && html`<div class="tiny dim">Zápisy může přidávat vlastník administrace.</div>`}
    </form>
    ${data.history.length > 0 && html`<details style="margin-top:12px"><summary>Historie zápisů</summary><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Stav k datu</th><th class="num">Celkem</th></tr></thead><tbody>${data.history.map(x => html`<tr key=${x.id}><td>${x.as_of}</td><td class="num">${money(x.total_czk)}</td></tr>`)}</tbody></table></div></details>`}
  </section>`;
}
