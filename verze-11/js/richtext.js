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

export const act = { rt: el => { const t = document.getElementById(el.dataset.target); const ed = t && document.querySelector(`[data-rt-ed="${CSS.escape(t.id)}"]`); ed ? edApply(ed, el.dataset.arg) : apply(t, el.dataset.arg); } };

// ── One field that already looks like the mail (Jakub 18. 12.): a contenteditable editor over a hidden textarea.
// The textarea keeps the plain text with marks (what the RPCs and the mail renderer expect); the editor shows it formatted.
// editor(id, body, attrs) = toolbar + editor + hidden textarea carrying the same id / data-input / data-arg as before.
export const editor = (id, body, attrs = '', label = 'Text mailu', ph = 'Dobrý den, …') => `${toolbar(id)}
  <div class="textarea rt-ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(label)}" data-rt-ed="${esc(id)}" data-k="${esc(id)}-ed" data-ctrl-enter data-ph="${esc(ph)}" spellcheck="true">${rich(body)}</div>
  <textarea hidden id="${esc(id)}" ${attrs}>${esc(body)}</textarea>`;

// DOM → text with marks. Edge spaces go outside the marks (the renderer ignores "** x**"), marks never span lines.
const wrapMark = (l, r, s) => s.split('\n').map(line => { const m = line.match(/^(\s*)([\s\S]*?)(\s*)$/); return m[2] ? m[1] + l + m[2] + r + m[3] : line; }).join('\n');
function marks(node) {
  let out = '';
  node.childNodes.forEach((n, i) => {
    if (n.nodeType === 3) { out += n.nodeValue.replace(/\u00a0/g, ' '); return; }
    if (n.nodeType !== 1) return;
    const tag = n.tagName, inner = () => marks(n);
    if (tag === 'BR') { out += '\n'; return; }
    if (tag === 'DIV' || tag === 'P') { const t = inner(); out += (i > 0 && !out.endsWith('\n') ? '\n' : '') + (t === '\n' ? '' : t.replace(/\n$/, '')) + (n.nextSibling ? '\n' : ''); return; }
    if (tag === 'B' || tag === 'STRONG' || /bold|[6-9]00/.test(n.style?.fontWeight || '')) { out += wrapMark('**', '**', inner()); return; }
    if (tag === 'I' || tag === 'EM') { out += wrapMark('*', '*', inner()); return; }
    if (tag === 'U') { out += wrapMark('__', '__', inner()); return; }
    if (n.classList?.contains('rt-hi')) { out += wrapMark('==', '==', inner()); return; }
    if (tag === 'A') { const h = n.getAttribute('href') || '', t = n.textContent || ''; out += /^https:\/\//.test(h) ? (t === h ? h : `[${t}](${h})`) : t; return; }
    out += inner();
  });
  return out;
}
export const edText = ed => marks(ed).replace(/\n$/, '');
const edSync = ed => { const ta = document.getElementById(ed.dataset.rtEd); if (!ta) return; ta.value = edText(ed); fire(ta); ed.classList.toggle('is-empty', !ta.value.trim()); };

function edApply(ed, kind) {
  ed.focus();
  const sel = getSelection(); if (!sel.rangeCount || !ed.contains(sel.anchorNode)) return;
  if (kind === 'b' || kind === 'i' || kind === 'u') document.execCommand({ b: 'bold', i: 'italic', u: 'underline' }[kind]);
  else if (kind === 'c') {
    const r = sel.getRangeAt(0); if (r.collapsed) return;
    const hi = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer.closest?.('.rt-hi') : r.commonAncestorContainer.parentElement?.closest('.rt-hi');
    if (hi && ed.contains(hi)) hi.replaceWith(...hi.childNodes); // toggle off
    else { const sp = document.createElement('span'); sp.className = 'rt-hi'; sp.appendChild(r.extractContents()); r.insertNode(sp); sel.selectAllChildren(sp); }
  } else if (kind === 'a') {
    const t = sel.toString().trim(), url = /^https:\/\/\S+$/.test(t) ? t : (window.prompt('Odkaz (https://…)', 'https://') || '').trim();
    if (!/^https:\/\/\S{3,}$/.test(url)) return;
    if (sel.isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url)}</a>`); else document.execCommand('createLink', false, url);
  }
  edSync(ed);
}

document.addEventListener('input', e => { const ed = e.target.closest?.('[data-rt-ed]'); if (ed) edSync(ed); });
// Paste and drop as plain text (no foreign fonts, colours or tables in a customer mail).
document.addEventListener('paste', e => { const ed = e.target.closest?.('[data-rt-ed]'); if (!ed) return; e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
document.addEventListener('drop', e => { if (e.target.closest?.('[data-rt-ed]')) e.preventDefault(); });
// Enter = new line (<br>), not a new <div>: keeps the text simple and the same as in the mail.
document.addEventListener('keydown', e => {
  const ed = e.target.closest?.('[data-rt-ed]'); if (!ed) return;
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); document.execCommand('insertLineBreak'); return; }
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  const k = KEYS[e.key.toLowerCase()]; if (!k) return;
  e.preventDefault(); e.stopPropagation(); edApply(ed, k);
}, true);

// The screen re-renders with innerHTML: keep the caret in the editor (as a text offset) across a render.
// Celý výběr, ne jen kurzor: překreslení na pozadí dřív zrušilo označený text a psaní se připsalo na konec místo přepsání.
const posun = (ed, uzel, kde) => { const r = document.createRange(); r.selectNodeContents(ed); r.setEnd(uzel, kde); return r.toString().length + r.cloneContents().querySelectorAll('br').length; };
export function caretGet(ed) {
  const sel = getSelection(); if (!sel.rangeCount || !ed.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0), konec = posun(ed, r.endContainer, r.endOffset);
  return { od: r.collapsed ? konec : posun(ed, r.startContainer, r.startOffset), do: konec };
}
export function caretSet(ed, n) {
  if (n == null) return;
  const misto = (cil) => {
    const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); let node, left = cil;
    while ((node = w.nextNode())) {
      if (node.nodeType === 1) { if (node.tagName === 'BR') { if (left === 0) return [node.parentNode, [...node.parentNode.childNodes].indexOf(node)]; left--; } continue; }
      const L = node.nodeValue.length; if (left <= L) return [node, left]; left -= L;
    }
    return [ed, ed.childNodes.length];
  };
  const r = document.createRange(); r.setStart(...misto(n.od)); r.setEnd(...misto(n.do));
  const sel = getSelection(), ted = sel.rangeCount && ed.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
  if (ted && ted.startContainer === r.startContainer && ted.startOffset === r.startOffset && ted.endContainer === r.endContainer && ted.endOffset === r.endOffset) return; // nic se nezměnilo
  sel.removeAllRanges(); sel.addRange(r);
}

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
