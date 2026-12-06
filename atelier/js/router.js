// Hash routes: #/screen/param. Kept apart from main.js so screens can navigate without circular imports.
export function route(known) {
  const [id, ...params] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  return known[id] ? { id, params: params.filter(Boolean) } : { id: 'dnes', params: [] };
}
export const go = path => { if (location.hash !== '#/' + path) location.hash = '#/' + path; };
