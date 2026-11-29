import { html, Empty, Skel, Kpi, HBar, useLoad, usePoll } from '../ui.js';
import { rpc, fmt } from '../api.js';

const pct = (x, n) => (n ? (100 * x / n).toFixed(x / n < 0.1 ? 1 : 0) + ' %' : '–');
const secs = s => (s == null ? '–' : s < 120 ? Math.round(s) + ' s' : s < 7200 ? Math.round(s / 60) + ' min' : s < 172800 ? (s / 3600).toFixed(1) + ' h' : (s / 86400).toFixed(1) + ' d');
const KIND = {
  supplier_order: 'Order to Kviktisk', supplier_order_test: 'Kviktisk test', customer_paid: 'Customer: paid', customer_printing: 'Customer: printing',
  customer_shipped: 'Customer: shipped', customer_delivered: 'Customer: delivered', followup: 'Follow-up',
};
const kindLabel = k => KIND[k] || k;
function Note({ tone, children }) {
  return html`<div class=${'card ' + (tone || '')} style="margin-bottom:12px;padding:10px 14px">${children}</div>`;
}

/* =============================== Mail analytics =============================== */
function StatusRow({ c }) {
  const v = k => fmt.n(c?.[k] || 0);
  return html`<span class="tiny">${v('sent')} odesláno · ${v('queued')} čeká · ${v('leased')} odesílá se · ${v('failed')} selhalo · ${v('needs_review')} ke kontrole · ${v('cancelled')} zrušeno</span>`;
}

export function MailAnalytics(props = {}) {
  const days = Math.min(90, Math.max(1, props.days || 30));
  const { data: d, loading, error, reload } = useLoad(() => rpc('admin_mail_report', { p_days: days }), [days]);
  usePoll(() => reload(true), 60000);
  if (error && !d) return html`<div class="card red" role="status">
    Přehled e-mailů se nepodařilo načíst. <button class="btn sm" type="button" onClick=${() => reload()}>Zkusit znovu</button>
  </div>`;
  const real = d?.real || {}, test = d?.test || {};
  const problems = (real.failed || 0) + (real.needs_review || 0);
  const kinds = d?.by_kind || [], rules = d?.by_rule || [], life = d?.lifecycle || [], fx = d?.followup_effect, codes = d?.failure_codes || [];
  const maxLife = Math.max(1, ...life.map(s => s.orders || 0));
  const fxSmall = fx && (Math.min(fx.recipients, fx.non_recipients) < 30 || fx.recipients_paid + fx.non_recipients_paid < 10);
  return html`<div>
    <div class="row" style="margin-bottom:12px;gap:10px;flex-wrap:wrap">
      <h2 style="margin:0">E-mailing</h2><span class="grow"></span>
      ${d?.generated_at && html`<span class="tiny dim">${error ? 'Poslední dostupná data' : 'Odečteno'} ${fmt.date(d.generated_at)}</span>`}
    </div>
    <${Note}><b>Přehled měří naši frontu e-mailů a pozdější objednávky. Zprávy odeslané přímo z pokladny mají vlastní přehled.</b> <span class="tiny dim"> Otevření, kliknutí a doručení do schránky se zatím neměří. Testovací zprávy mají vlastní součet.</span>
      ${d?.settings && !d.settings.sending_enabled && html`<div class="tiny amber" style="margin-top:4px">Odesílání je vypnuté. Nové zprávy mohou čekat ve frontě.</div>`}
    </${Note}>
    ${!d || (d.days != null && Number(d.days) !== days) ? html`<${Skel} hgt="260"/>` : html`
    <div class="grid g4" style="margin-bottom:12px">
      <${Kpi} label="Odesláno" v=${real.sent || 0} sub=${'z ' + fmt.n(real.total || 0) + ' skutečných zpráv'}/>
      <${Kpi} label="Ve frontě" v=${(real.queued || 0) + (real.leased || 0)} sub="čeká nebo se odesílá"/>
      <${Kpi} label="K prověření" v=${problems} tone=${problems ? 'red' : ''} sub="selhání nebo ruční kontrola"/>
      <${Kpi} label="Testovací zprávy" v=${test.total || 0} sub=${fmt.n(test.redirected || 0) + ' přesměrováno'}/>
    </div>

    <div class="grid g2" style="margin-bottom:12px">
      <div class="card"><h3>Zákazníci a tiskárna</h3>
        ${(d.by_audience || []).length ? (d.by_audience || []).map(a => html`<div class="row" style="gap:10px;margin:6px 0">
          <b style="width:90px">${a.audience === 'customer' ? 'Customers' : 'Kviktisk'}</b>
          <span class="tiny">${fmt.n(a.sent)} sent · ${fmt.n(a.waiting)} waiting · <span class=${a.problems ? 'red' : ''}>${fmt.n(a.problems)} problems</span> · ${fmt.n(a.total)} total</span></div>`)
          : html`<${Empty}>No real mails in this period.</${Empty}>`}
        <div class="tiny dim" style="margin-top:8px">Provoz: <${StatusRow} c=${real}/></div>
        <div class="tiny dim">Test: <${StatusRow} c=${test}/></div>
      </div>
      <div class="card"><h3>Čas do odeslání <span class="tiny dim">od plánovaného termínu</span></h3>
        ${d.time_to_send?.n ? html`<div class="grid g3">
          <div><div class="tiny dim">median</div><b>${secs(d.time_to_send.p50_s)}</b></div>
          <div><div class="tiny dim">90 %</div><b>${secs(d.time_to_send.p90_s)}</b></div>
          <div><div class="tiny dim">slowest</div><b>${secs(d.time_to_send.max_s)}</b></div></div>
          <div class="tiny dim" style="margin-top:6px">${fmt.n(d.time_to_send.n)} real mails sent.</div>`
          : html`<${Empty}>Nothing sent yet, so no send times.</${Empty}>`}
      </div>
    </div>

    <h3>Podle typu zprávy</h3>
    <div class="card tbl-wrap" style="padding:0;margin-bottom:12px"><table class="tbl"><thead><tr><th>Mail</th><th>Sent</th><th>Waiting</th><th>Failed</th><th>Review</th><th class="hide-m">Cancelled</th><th class="hide-m">Send time p50 / p90</th><th>Test</th></tr></thead><tbody>
      ${kinds.map(k => html`<tr><td class="tiny"><b>${kindLabel(k.kind)}</b><div class="dim">${k.audience}</div></td><td>${fmt.n(k.sent)}</td><td>${fmt.n(k.queued)}</td>
        <td class=${k.failed ? 'red' : ''}>${fmt.n(k.failed)}</td><td class=${k.needs_review ? 'amber' : ''}>${fmt.n(k.needs_review)}</td><td class="hide-m">${fmt.n(k.cancelled)}</td>
        <td class="hide-m tiny">${secs(k.p50_send_s)} / ${secs(k.p90_send_s)}</td><td class="dim">${fmt.n(k.test)}</td></tr>`)}
      ${!kinds.length && html`<tr><td colspan="8"><${Empty}>No mails in this period.</${Empty}></td></tr>`}</tbody></table></div>

    <div class="grid g2" style="margin-bottom:12px">
      <div class="card"><h3>Průběh objednávek <span class="tiny dim">zaplacené objednávky za vybrané období</span></h3>
        ${life.map(s => html`<div style="margin:8px 0"><div class="row tiny"><b style="text-transform:capitalize">${s.stage}</b><span class="grow"></span>
          ${fmt.n(s.orders)} orders · ${fmt.n(s.mail_sent)} mails sent ${s.mail_enabled ? '' : html`<span class="dim">(mail off)</span>`}</div><${HBar} v=${s.orders} max=${maxLife}/></div>`)}
        ${!life.length && html`<${Empty}>No paid orders in this period.</${Empty}>`}
      </div>
      <div class="card"><h3>Připomenutí a pozdější nákupy</h3>
        ${fx ? html`<div class="grid g2">
          <div><div class="tiny dim">got a follow-up</div><b style="font-size:22px">${pct(fx.recipients_paid, fx.recipients)}</b><div class="tiny dim">${fmt.n(fx.recipients_paid)} of ${fmt.n(fx.recipients)} paid within ${fx.window_days} d</div></div>
          <div><div class="tiny dim">no follow-up</div><b style="font-size:22px">${pct(fx.non_recipients_paid, fx.non_recipients)}</b><div class="tiny dim">${fmt.n(fx.non_recipients_paid)} of ${fmt.n(fx.non_recipients)} paid later</div></div></div>
          <div class="tiny amber" style="margin-top:8px">${fx.caveat}</div>
          ${fxSmall && html`<div class="tiny red" style="margin-top:4px">Too few people to read anything into this yet.</div>`}` : html`<${Empty}>No data.</${Empty}>`}
      </div>
    </div>

    <h3>Pravidla připomenutí</h3>
    <div class="card tbl-wrap" style="padding:0;margin-bottom:12px"><table class="tbl"><thead><tr><th>Rule</th><th>Sent</th><th>Waiting</th><th>Problems</th><th class="hide-m">Unsubscribed</th><th>Test</th></tr></thead><tbody>
      ${rules.map(r => html`<tr><td class="tiny"><b>${r.name}</b> ${!r.active && html`<span class="dim">(off)</span>`}</td><td>${fmt.n(r.sent)}</td><td>${fmt.n(r.queued)}</td>
        <td class=${r.problems ? 'red' : ''}>${fmt.n(r.problems)}</td><td class="hide-m">${fmt.n(r.unsubscribed)}</td><td class="dim">${fmt.n(r.test)}</td></tr>`)}
      ${!rules.length && html`<tr><td colspan="6"><${Empty}>No follow-up rules.</${Empty}></td></tr>`}</tbody></table></div>

    <h3>Failure codes</h3>
    <div class="card tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th>Code</th><th>Real</th><th>Test</th><th class="hide-m">Mails</th></tr></thead><tbody>
      ${codes.map(c => html`<tr><td class="tiny"><code>${c.code}</code></td><td class=${c.n ? 'red' : ''}>${fmt.n(c.n)}</td><td class="dim">${fmt.n(c.test_n)}</td><td class="hide-m tiny">${(c.kinds || []).map(kindLabel).join(', ')}</td></tr>`)}
      ${!codes.length && html`<tr><td colspan="4"><${Empty}>No failures. </${Empty}></td></tr>`}</tbody></table></div>`}
  </div>`;
}
