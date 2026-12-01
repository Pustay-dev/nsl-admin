import assert from 'node:assert/strict';
import { cashForecast, financePeriod, formatShopifyRevenue, nextDay, pragueDay, recentCompleteProfit, shopifyPaymentSync, upcomingPayouts } from '../src/views/finance-model.js';

const now = Date.parse('2026-11-30T08:00:00Z');
const today = pragueDay(new Date(now));
const goodDay = {
  day: today, orders: 3, revenue: 5000, printing: 1500, refunds: 120,
  generation: 300, ads: 400, subscriptions: 200, other: 100,
  profit: 2600, clean_profit: 2500, missing_payment: 0, missing_print: 0, unresolved_refunds: 0,
};
const source = {
  days: [{ ...goodDay, day: nextDay(today, -1), ads: null }, goodDay],
  settings: { cost_per_generation_usd: 0.06 },
  revenue_source: 'shopify_transactions', payments_last_success: new Date().toISOString(),
};
assert.equal(financePeriod(source, 1).profit, 2600);
assert.equal(financePeriod(source, 1).cleanProfit, 2500);
assert.equal(financePeriod(source, 2).profit, null);
assert.equal(recentCompleteProfit(source, financePeriod(source, 30)).profit, 2600);
assert.equal(recentCompleteProfit(source, financePeriod(source, 30)).periodDays, 1);
assert.equal(recentCompleteProfit({...source,payments_error:'failed'}, financePeriod({...source,payments_error:'failed'}, 30)), null);
assert.equal(financePeriod(source, 2).ads, null);
assert.equal(financePeriod(source, 2).metaKnownSpend, 400);
assert.equal(financePeriod(source, 2).metaCoveredDays, 1);
assert.equal(financePeriod(source, 30).periodDays, 30);
assert.equal(financePeriod({...source, days:[{...goodDay, ads:0}]}, 1).metaKnownSpend, 0);
assert.equal(financePeriod({...source, days:[{...goodDay, ads:null}]}, 1).metaKnownSpend, null);
assert.equal(financePeriod({ ...source, payments_error: 'unavailable' }, 1).profit, null);
assert.equal(pragueDay(new Date('2026-11-29T23:00:00Z')), today);
const paymentSnapshot = { payments_last_success: '2026-11-30T07:50:00Z' };
assert.equal(shopifyPaymentSync(paymentSnapshot, now).delayed, false);
assert.match(shopifyPaymentSync(paymentSnapshot, now).label, /8:50/);
assert.match(shopifyPaymentSync(paymentSnapshot, now + 31 * 60_000).label, /má zpoždění/);
assert.match(shopifyPaymentSync({ ...paymentSnapshot, payments_error: 'unavailable' }, now).label, /pokus selhal/);
assert.match(shopifyPaymentSync({}, now).label, /první synchronizaci/);
assert.match(formatShopifyRevenue(50942.68), /50\s942,68\sKč/);
const provisionalSource = { ...source, days: [
  source.days[0],
  { ...goodDay, provisional_paid_orders: 2, provisional_paid_revenue: 125.5 },
] };
const recentSales = financePeriod(provisionalSource, 1);
assert.equal(recentSales.salesOrders, 5);
assert.equal(recentSales.salesRevenue, 5125.5);
assert.equal(recentSales.provisionalPaidOrders, 2);
assert.equal(recentSales.orders, 3);
assert.equal(recentSales.revenue, 5000);
assert.equal(recentSales.profit, 2600);
assert.equal(financePeriod({ ...provisionalSource, payments_error: 'unavailable' }, 1).salesRevenue, null);

const inputs = {
  today, now, cash: 15000, cashDate: today, reserve: 2000, complete: true,
  obligations: [{ day: today, amount: 3000 }, { day: nextDay(today, 3), amount: 2000 }],
  finance: financePeriod(source, 1),
  meta: { paid: 3, spend: 400, syncedAt: new Date(now).toISOString(), state: 'fresh' },
  payments: { last_success: new Date(now).toISOString(), snapshot: { payouts: [] } },
};
const baseline = cashForecast(inputs);
assert.equal(baseline.budget, 571);
assert.equal(baseline.projection.length, 14);
assert.ok(baseline.lowest >= inputs.reserve);
assert.equal(baseline.constraint, nextDay(today, 13));
assert.equal(cashForecast({ ...inputs, cash: 1000 }).budget, null);
assert.equal(cashForecast({ ...inputs, reserve: null }).budget, null);
assert.equal(cashForecast({ ...inputs, complete: false }).budget, null);
assert.equal(cashForecast({ ...inputs, cashDate: nextDay(today, -1) }).budget, null);
assert.equal(cashForecast({ ...inputs, payments: { error: 'denied' } }).budget, null);
assert.equal(cashForecast({ ...inputs, meta: { ...inputs.meta, state: 'error' } }).budget, null);
assert.equal(cashForecast({ ...inputs, finance: { ...inputs.finance, profit: -1 } }).budget, null);
const payout = {
  issuedAt: nextDay(today, 1) + 'T10:00:00Z', status: 'SCHEDULED',
  transactionType: 'DEPOSIT', net: { amount: '1000.00', currencyCode: 'CZK' },
};
const upcoming = upcomingPayouts({last_success:new Date(now).toISOString(),snapshot:{payouts:[payout, {...payout,status:'FAILED'}]}}, now);
assert.equal(upcoming.label, 'Zítřejší výplata');
assert.equal(upcoming.day, nextDay(today, 1));
assert.match(upcoming.value, /1\s000\sKč/);
assert.equal(upcomingPayouts({error:'denied'}, now).state, 'error');
const transferred = cashForecast({ ...inputs, payments: { ...inputs.payments, snapshot: { payouts: [
  payout, { ...payout, status: 'FAILED' }, { ...payout, net: { amount: '1000', currencyCode: 'EUR' } },
] } } });
assert.equal(transferred.projection[1].confirmedPayout, 0);
assert.equal(transferred.projection[3].confirmedPayout, 1000);
console.log('Period, Prague boundary, cash reserve, payout eligibility and refusal to scale passed.');
