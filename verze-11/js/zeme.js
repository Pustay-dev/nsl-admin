// Zahraniční objednávky (dnes Slovensko): malá vlajka před číslem objednávky všude v Ateliéru (Jakub 18. 12.).
// Jeden seznam z DB (admin_country_orders → { "#1681": "SK", … }), obnova á 5 min. Po každém renderu projde text na obrazovce
// a před „#1234“ vloží vlajku; texty v polích a v editoru mailu nechá být. Bez DB funkce (před migrací) se nic nestane.
import { mode, data } from './data/index.js';

let map = {}, at = 0, loading = false;
const STALE = 5 * 60_000;

export function load(onChange) {
  if (mode !== 'api' || !data.countryOrders || loading || Date.now() - at < STALE) return;
  loading = true;
  data.countryOrders().then(m => {
    const next = m && typeof m === 'object' ? m : {}, changed = JSON.stringify(next) !== JSON.stringify(map);
    map = next; at = Date.now(); if (changed) onChange?.();
  }, () => { at = Date.now() - STALE + 15_000; }) // nepřihlášen / bez migrace: zkusit za 15 s
    .finally(() => { loading = false; });
}

export const countryOf = name => map['#' + String(name ?? '').replace(/[^0-9]/g, '')] || null;

const NAMES = { SK: 'Slovensko', PL: 'Polsko', AT: 'Rakousko', DE: 'Německo', HU: 'Maďarsko' };
const SKIP = /^(TEXTAREA|SCRIPT|STYLE|INPUT|OPTION|TITLE)$/;
const NUM = /#(\d{3,6})\b/g;

function flagEl(cc) {
  const s = document.createElement('span');
  s.className = 'cflag cflag-' + cc.toLowerCase();
  s.title = s.ariaLabel = NAMES[cc] || cc;
  s.setAttribute('role', 'img');
  if (cc !== 'SK') s.textContent = cc; // jen SK má kreslenou vlajku; ostatní země jako zkratka
  return s;
}

export function flags(root) {
  if (!root || !Object.keys(map).length) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => {
      const p = n.parentNode;
      if (!p || SKIP.test(p.nodeName) || p.closest?.('[contenteditable],.cflag,[data-noflag]') || !n.nodeValue.includes('#')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const n of nodes) {
    const v = n.nodeValue, hits = [];
    for (const m of v.matchAll(NUM)) {
      const cc = map['#' + m[1]];
      if (!cc) continue;
      if (m.index === 0 && n.previousSibling?.classList?.contains('cflag')) continue; // už má vlajku (DOM zůstal z minula)
      hits.push([m.index, cc]);
    }
    if (!hits.length) continue;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const [i, cc] of hits) {
      if (i > last) frag.append(v.slice(last, i));
      frag.append(flagEl(cc));
      last = i;
    }
    frag.append(v.slice(last));
    n.replaceWith(frag);
  }
}
