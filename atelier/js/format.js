// Czech formatting helpers. All output uses non-breaking spaces where Czech typography wants them.
const NB = ' ';
const DAY = 864e5;

// Kód portrétu (order_items.code, 10001…): jednotný odkaz na konkrétní obraz v týmu, Inboxu i u Tužky. Klik = zkopírovat.
export const pcode = c => (c ? `<button type="button" class="pcode" data-act="pcode" data-arg="${Number(c)}" title="Kód portrétu, klik zkopíruje">${Number(c)}</button>` : '');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf = new Intl.NumberFormat('cs-CZ');
export const num = n => nf.format(Math.round(n)).replace(/\s/g, NB);
export const kc = n => num(n) + NB + 'Kč';
export const kcSigned = n => (n > 0 ? '+' : n < 0 ? '−' : '') + kc(Math.abs(n));
export const pct = n => nf.format(Math.round(n * 10) / 10).replace(/\s/g, NB) + NB + '%';

export const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export const daysAgo = (t, now = Date.now()) => Math.round((startOfDay(now) - startOfDay(t)) / DAY);

export const dateLong = t => new Date(t).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'long' }).replace(' ', NB); // 6. prosince
export const weekday = t => new Date(t).toLocaleDateString('cs-CZ', { weekday: 'long' });
export const dateShort = t => { const d = new Date(t); return d.getDate() + '.' + NB + (d.getMonth() + 1) + '.'; };
export const time = t => new Date(t).toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });

export function when(t, now = Date.now()) {
  const a = daysAgo(t, now);
  if (a === 0) return 'dnes ' + time(t);
  if (a === 1) return 'včera ' + time(t);
  if (a < 7) return weekday(t) + ' ' + time(t);
  return dateLong(t);
}
export function ago(t, now = Date.now()) {
  const m = Math.max(0, Math.round((now - t) / 6e4));
  if (m < 1) return 'právě teď';
  if (m < 60) return 'před' + NB + m + NB + 'min';
  const h = Math.round(m / 60);
  if (h < 24) return 'před' + NB + h + NB + (h === 1 ? 'hodinou' : 'hodinami');
  return when(t, now);
}

// 1 objednávka, 2–4 objednávky, 5+ objednávek
export const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);
export const count = (n, one, few, many) => num(n) + NB + plural(n, one, few, many);

// non-breaking space after one-letter prepositions/conjunctions (applied to rendered text nodes)
const ONE = /(^|[\s(„])([kKsSvVzZoOuUaAiI])\s+/g;
export function czTypo(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (/^(TEXTAREA|SCRIPT|STYLE)$/.test(n.parentNode.nodeName) || !/\s[a-zA-Z]\s/.test(' ' + n.nodeValue) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) { const v = n.nodeValue.replace(ONE, '$1$2' + NB).replace(ONE, '$1$2' + NB); if (v !== n.nodeValue) n.nodeValue = v; }
}

export const initials = name => name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
export const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export { NB, DAY };
