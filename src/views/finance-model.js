const dayMs = 86400000;
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' });
const paymentDateFormat = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague', dateStyle: 'short', timeStyle: 'short',
});
const paymentAmountFormat = new Intl.NumberFormat('cs-CZ', {
  style: 'currency', currency: 'CZK', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export const pragueDay = (date = new Date()) => dateFormat.format(date);
export const nextDay = (day, offset) => new Date(Date.parse(day) + offset * dayMs).toISOString().slice(0, 10);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const fresh = (timestamp, now, hours) => {
  const elapsed = now - Date.parse(timestamp);
  return elapsed >= 0 && elapsed <= hours * 3600000;
};

export function shopifyPaymentSync(data, now = Date.now()) {
  const timestamp = Date.parse(data?.payments_last_success);
  if (!Number.isFinite(timestamp)) return { label: 'Čekám na první synchronizaci plateb Shopify.', delayed: true };
  const delayed = !fresh(data.payments_last_success, now, 0.5) || !!data.payments_error;
  const label = 'Platby Shopify k ' + paymentDateFormat.format(timestamp);
  if (data.payments_error) return { label: label + ' · Poslední pokus selhal.', delayed };
  return { label: delayed ? label + ' · Synchronizace má zpoždění.' : label, delayed };
}

export function formatShopifyRevenue(value) {
  return value == null ? '—' : paymentAmountFormat.format(value);
}

export function financePeriod(data, count) {
  const periodDays = Math.max(1, count);
  const rows = (data?.days || []).slice(-periodDays);
  if (!rows.length) return null;
  const sum = key => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
  const metaRows = rows.filter(row => finite(row.ads));
  const metaKnownSpend = metaRows.length ? metaRows.reduce((total, row) => total + row.ads, 0) : null;
  const metaComplete = metaRows.length === periodDays;
  const paymentComplete = data.revenue_source === 'shopify_transactions' && !data.payments_error
    && fresh(data.payments_last_success, Date.now(), 6)
    && rows.every(row => row.missing_payment === 0 && row.unresolved_refunds === 0);
  const costComplete = rows.every(row => row.missing_print === 0) && finite(data.settings?.cost_per_generation_usd)
    && data.settings.cost_per_generation_usd > 0;
  const complete = metaComplete && paymentComplete && costComplete;
  const orders = sum('orders');
  const revenue = sum('revenue');
  const provisionalPaidOrders = sum('provisional_paid_orders');
  return {
    from: rows[0].day, to: rows.at(-1).day, orders, revenue,
    salesOrders: orders + provisionalPaidOrders,
    salesRevenue: paymentComplete ? revenue + sum('provisional_paid_revenue') : null,
    provisionalPaidOrders,
    ads: metaComplete ? metaKnownSpend : null,
    metaKnownSpend, metaCoveredDays: metaRows.length, periodDays,
    generation: sum('generation'), printing: sum('printing'), refunds: sum('refunds'),
    subscriptions: sum('subscriptions'), other: sum('other'),
    profit: complete ? sum('profit') : null, cleanProfit: complete ? sum('clean_profit') : null,
    paymentComplete, costComplete, metaComplete,
  };
}

export function metaCoverage(period) {
  return period ? `Data za ${period.metaCoveredDays} z ${period.periodDays} dní` : 'Čekám na údaje';
}

export function formatMetaSpend(value) {
  return value == null ? '–' : value.toLocaleString('cs-CZ', {style:'currency',currency:'CZK',minimumFractionDigits:0});
}

export function recentCompleteProfit(data, period) {
  if (!period || period.profit != null || !period.paymentComplete || !period.costComplete) return null;
  const rows = (data?.days || []).slice(-period.periodDays);
  const lastGap = rows.findLastIndex(row => !finite(row.ads));
  const count = rows.length - lastGap - 1;
  return count ? financePeriod(data, count) : null;
}

export function upcomingPayouts(data, now = Date.now()) {
  if (data?.error) return {state:'error'};
  if (!fresh(data?.last_success, now, 6)) return {state:'unavailable'};
  const today = pragueDay(new Date(now));
  const rows = (data.snapshot?.payouts || []).filter(p => p.transactionType === 'DEPOSIT' &&
    ['SCHEDULED','IN_TRANSIT'].includes(p.status) && Number.isFinite(Date.parse(p.issuedAt)) &&
    Number(p.net?.amount) > 0 && /^[A-Z]{3}$/.test(p.net?.currencyCode));
  const dated = rows.map(row => ({row, day:pragueDay(new Date(row.issuedAt))}))
    .filter(({day}) => day >= today).sort((a,b) => a.day.localeCompare(b.day));
  if (!dated.length) return {state:'empty'};
  const {day} = dated[0];
  const currency = new Map();
  for (const {row} of dated.filter(p => p.day === day)) {
    const code = row.net.currencyCode;
    currency.set(code, (currency.get(code) || 0) + Number(row.net.amount));
  }
  const value = [...currency].map(([code, amount]) => amount.toLocaleString('cs-CZ', {style:'currency',currency:code,minimumFractionDigits:0})).join(' / ');
  const label = day === today ? 'Dnešní výplata' : day === nextDay(today, 1) ? 'Zítřejší výplata' : 'Další výplata';
  return {state:'scheduled', day, label, value};
}

export function cashForecast({ today, now, cash, cashDate, reserve, complete, obligations, payments, finance, meta }) {
  const horizon = 14;
  const czk = n => finite(n) && n >= 0;
  const issues = [];
  if (!czk(cash) || !czk(reserve) || cashDate !== today) issues.push('Doplň dnešní zůstatek a rezervu.');
  if (!complete || obligations.some(row => !/^\d{4}-\d{2}-\d{2}$/.test(row.day) || !czk(row.amount))) {
    issues.push('Potvrď a doplň závazky na příštích 14 dní.');
  }
  if (payments?.error || !fresh(payments?.last_success, now, 6)) issues.push('Chybí čerstvé výplaty Shopify.');
  if (!fresh(meta?.syncedAt, now, 4) || meta?.state === 'error') issues.push('Chybí čerstvá data Meta.');
  const paid = meta?.paid;
  const spend = meta?.spend;
  const acquisitionCost = paid > 0 && finite(spend) && spend > 0 ? spend / paid : null;
  const contribution = finance?.profit == null || !finance.orders ? null
    : (finance.revenue - finance.generation - finance.printing) / finance.orders;
  if (!finite(contribution) || !finite(acquisitionCost)) issues.push('Chybí úplná marže a náklady na získání objednávky.');
  else if (contribution <= acquisitionCost || finance.profit <= 0) issues.push('Nedávná marže nepokrývá náklady na reklamu.');

  if (!czk(cash) || !czk(reserve) || cashDate !== today) {
    return { budget: null, issues, projection: [], lowest: null, contribution, acquisitionCost };
  }

  const deposits = new Map(), withdrawals = new Map();
  for (const payout of payments?.error || !fresh(payments?.last_success, now, 6) ? [] : payments.snapshot?.payouts || []) {
    if (payout.net?.currencyCode !== 'CZK' ||
      !['SCHEDULED', 'IN_TRANSIT'].includes(payout.status)) continue;
    const issueDay = pragueDay(new Date(payout.issuedAt));
    const amount = Math.abs(Number(payout.net.amount));
    if (payout.transactionType === 'WITHDRAWAL') {
      const due = issueDay < today ? today : issueDay;
      if (czk(amount)) withdrawals.set(due, (withdrawals.get(due) || 0) + amount);
      continue;
    }
    // issuedAt is Shopify's date, not bank clearance. Delay the planning credit by two days.
    if (issueDay <= today) continue;
    const available = nextDay(issueDay, 2);
    if (payout.transactionType === 'DEPOSIT' && czk(amount)) deposits.set(available, (deposits.get(available) || 0) + amount);
  }

  let running = cash;
  let limit = Infinity;
  let constraint = null;
  const projection = Array.from({ length: horizon }, (_, i) => {
    const day = nextDay(today, i);
    const due = obligations.filter(row => czk(row.amount) && (row.day === day || (i === 0 && row.day && row.day < today)))
      .reduce((total, row) => total + row.amount, withdrawals.get(day) || 0);
    const beforeDeposit = running - due;
    running = beforeDeposit + (deposits.get(day) || 0);
    const dailyLimit = (beforeDeposit - reserve) / (i + 1);
    if (dailyLimit < limit) {
      limit = dailyLimit;
      constraint = day;
    }
    return { day, due, confirmedPayout: deposits.get(day) || 0, beforeDeposit, closing: running };
  });
  if (limit < 0) issues.push('Závazky sníží hotovost pod rezervu i bez nové reklamy.');
  const budget = issues.length ? null : Math.floor(limit);
  const forecast = projection.map((row, i) => ({
    ...row, closing: row.closing - (budget ?? 0) * (i + 1), minimum: row.beforeDeposit - (budget ?? 0) * (i + 1),
  }));
  return { budget, issues, projection: forecast, constraint,
    lowest: Math.min(cash, ...forecast.map(row => row.minimum)), contribution, acquisitionCost };
}
