// Formátování odpovědí zákazníkům: text zůstává prostý text se značkami, které mail (private.support_mail_html)
// i náhled tady vykreslí stejně: **tučně**  *kurzíva*  __podtržení__  ==oranžově==  [text](https://…)
import { esc } from './format.js';
import { icon } from './icons.js';

const W = '\\p{L}\\p{N}';
const MARKS = [
  [new RegExp(`(?<![${W}*_=/\\\\])\\*\\*([^*\\s]|[^*\\s][^*\\n]*[^*\\s])\\*\\*(?![${W}*])`, 'gu'), '<strong>$1</strong>'],
  [new RegExp(`(?<![${W}*\\\\])\\*([^*\\s]|[^*\\s][^*\\n]*[^*\\s])\\*(?![${W}*])`, 'gu'), '<em>$1</em>'],
  [new RegExp(`(?<![${W}_=/\\\\])__([^_\\s]|[^_\\s][^_\\n]*[^_\\s])__(?![${W}_])`, 'gu'), '<u>$1</u>'],
  [new RegExp(`(?<![${W}=/\\\\])==([^=\\s]|[^=\\s][^=\\n]*[^=\\s])==(?![${W}=])`, 'gu'), '<span class="rt-hi">$1</span>'],
];
const LINK = /\[([^\]\n]{1,120})\]\((https:\/\/[^\s()<>\u0002-\u0004]{1,250})\)/g;
const BARE = /(^|[^\u0002\u0003])(https:\/\/[^\s()<>\u0002-\u0004]*[^\s()<>.,;:!?\u0002-\u0004])/g;

export const hasMarks = s => MARKS.some(([re]) => { re.lastIndex = 0; return re.test(s); }) || /\[[^\]\n]+\]\(https:\/\//.test(s);

// Same steps as the SQL renderer: escape, marks, [text](url), bare https links.
export function rich(s) {
  let h = esc(s || '');
  for (const [re, to] of MARKS) h = h.replace(re, to);
  h = h.replace(LINK, '\u0002$1\u0003$2\u0004');
  h = h.replace(BARE, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  h = h.replace(/\u0002([^\u0003]*)\u0003([^\u0004]*)\u0004/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return h.replace(/\n/g, '<br>');
}

const TOOLS = [
  ['b', 'Tučně (Ctrl B)', '<b>B</b>'],
  ['i', 'Kurzíva (Ctrl I)', '<i>I</i>'],
  ['u', 'Podtržení (Ctrl U)', '<u>U</u>'],
  ['c', 'Oranžově (Ctrl E)', '<span class="rt-dot"></span>'],
  ['a', 'Odkaz (Ctrl L)', null],
];
// Toolbar above a textarea (by id) + live preview under it (filled by the input listener below).
export const toolbar = id => `<div class="rt-bar" role="toolbar" aria-label="Formátování" data-el="formatovani">${TOOLS.map(([k, t, l]) =>
  `<button type="button" class="btn btn-sm btn-quiet rt-btn" data-act="rt" data-arg="${k}" data-target="${esc(id)}" title="${t}" aria-label="${t}">${l || icon('link', 16)}</button>`).join('')}</div>`;
export const preview = (id, body) => `<div class="rt-prev" data-rt-prev="${esc(id)}" ${hasMarks(body || '') ? '' : 'hidden'}><span class="muted tiny">Náhled v mailu</span><div class="rt-prev-body">${rich(body)}</div></div>`;

const WRAP = { b: ['**', '**'], i: ['*', '*'], u: ['__', '__'], c: ['==', '=='] };
export function apply(ta, kind) {
  if (!ta) return;
  const v = ta.value, s = ta.selectionStart ?? v.length, e = ta.selectionEnd ?? s;
  // Marks work inside one line and without spaces at the edges: trim the selection to that.
  let a = s, z = e; while (a < z && /\s/.test(v[a])) a++; while (z > a && /\s/.test(v[z - 1])) z--;
  const sel = v.slice(a, z);
  let out, ss, se;
  if (kind === 'a') {
    if (/^https:\/\/\S+$/.test(sel)) { out = `[text](${sel})`; ss = a + 1; se = a + 5; }
    else { const t = sel || 'text'; out = `[${t}](https://)`; ss = a + t.length + 3; se = ss + 8; }
  } else {
    const [l, r] = WRAP[kind]; if (!l) return;
    if (v.slice(a - l.length, a) === l && v.slice(z, z + r.length) === r && sel) { // toggle off
      ta.setRangeText(sel, a - l.length, z + r.length, 'select'); fire(ta); return;
    }
    if (sel.length > l.length + r.length && sel.startsWith(l) && sel.endsWith(r) && (l !== '*' || !sel.startsWith('**'))) {
      ta.setRangeText(sel.slice(l.length, -r.length), a, z, 'select'); fire(ta); return;
    }
    if (sel.includes('\n')) { // each line separately
      out = sel.split('\n').map(x => (x.trim() ? x.replace(/^(\s*)(.*?)(\s*)$/, `$1${l}$2${r}$3`) : x)).join('\n'); ss = a; se = a + out.length;
    } else { const t = sel || 'text'; out = l + t + r; ss = a + l.length; se = ss + t.length; }
  }
  ta.focus();
  ta.setRangeText(out, a, z, 'end');
  ta.setSelectionRange(ss, se);
  fire(ta);
}
const fire = ta => ta.dispatchEvent(new Event('input', { bubbles: true }));

export const act = { rt: el => apply(document.getElementById(el.dataset.target), el.dataset.arg) };

// Keep the preview in step while typing (the screen itself does not re-render on every key).
document.addEventListener('input', e => {
  const ta = e.target; if (!ta.matches?.('textarea[data-rt]')) return;
  const p = document.querySelector(`[data-rt-prev="${CSS.escape(ta.id)}"]`); if (!p) return;
  const on = hasMarks(ta.value); p.hidden = !on; if (on) p.querySelector('.rt-prev-body').innerHTML = rich(ta.value);
});
// Shortcuts inside a formatted textarea.
const KEYS = { b: 'b', i: 'i', u: 'u', e: 'c', l: 'a' };
document.addEventListener('keydown', e => {
  const ta = e.target; if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !ta.matches?.('textarea[data-rt]')) return;
  const k = KEYS[e.key.toLowerCase()]; if (!k) return;
  e.preventDefault(); e.stopPropagation(); apply(ta, k);
}, true);
