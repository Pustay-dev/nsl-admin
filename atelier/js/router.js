// Hash routes: #/screen/param. Kept apart from main.js so screens can navigate without circular imports.
// "?o=<order>" after any route opens the order panel over that screen (Jakub 9. 12.: no jump to Objednávky).
export function route(known) {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [id, ...params] = path.split('/').map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  const o = (query.match(/(?:^|&)o=([0-9]{1,20})/) || [])[1] || null;
  return known[id] ? { id, params: params.filter(Boolean), o, path } : { id: 'prace', params: [], o, path: 'prace' };
}
// Open an order's panel on top of the current screen (on Objednávky itself the usual #/objednavky/<id>).
export function openOrder(id) {
  const n = String(id || '').replace(/[^0-9]/g, ''); if (!n) return;
  const path = location.hash.replace(/^#\/?/, '').split('?')[0] || 'prace';
  if (path.split('/')[0] === 'objednavky') { location.hash = '#/objednavky/' + n; return; }
  location.hash = '#/' + path + '?o=' + n;
}
export const go = path => { if (location.hash !== '#/' + path) location.hash = '#/' + path; };
