// Orders search: order number (#1023 / 1023 / Shopify id), customer name, e-mail and the customer's edit note.
const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function groupMatches(g, query) {
  const q = fold(query).trim();
  if (!q) return true;
  const digits = q.replace(/^#/, '');
  if (/^\d+$/.test(digits) && [g.name, g.id].some(v => fold(v).replace(/^#/, '') === digits)) return true;
  return [g.name, g.id, g.customer, g.email, ...g.items.flatMap(o => [o.edit_note, o.session_ref])].some(v => fold(v).includes(q));
}

export const filterGroups = (groups, query) => groups.filter(g => groupMatches(g, query));
