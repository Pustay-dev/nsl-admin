const DAY = 86400000;
const date = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return NaN;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : NaN;
};

// Matches the server's calendar-day boundaries. All rounding happens in whole haléře.
export function adspendPreview(state, total, asOf, start) {
  if (String(total).trim() === '' || !Number.isFinite(Number(total)) || Number(total) < 0 || Number(total) > 1e9 || Math.abs(Number(total) * 100 - Math.round(Number(total) * 100)) > 0.0001) return { error: 'Zadejte nezápornou částku v Kč, nejvýše na dvě desetinná místa.' };
  const end = date(asOf), begin = date(start);
  if (!Number.isFinite(end) || !Number.isFinite(begin) || end < begin || asOf > state.today || (end - begin) / DAY > 3660 || (state.latest && (asOf < state.latest.as_of || start !== state.start_day))) return { error: 'Zkontrolujte období. Datum nesmí být v budoucnosti ani před posledním zápisem.' };
  const previous = state.latest?.as_of === asOf ? state.previous : state.latest;
  const from = previous ? date(previous.as_of) + DAY : begin;
  const cents = Math.round(Number(total) * 100) - Math.round(Number(previous?.total_czk || 0) * 100);
  if (cents < 0) return { error: 'Celková útrata nesmí být nižší než v předchozím období.' };
  const days = (end - from) / DAY + 1;
  return { from: new Date(from).toISOString().slice(0, 10), to: asOf, days, delta: cents / 100, low: Math.floor(cents / days) / 100, high: Math.ceil(cents / days) / 100, correction: state.latest?.as_of === asOf };
}
