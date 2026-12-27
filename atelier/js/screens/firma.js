// Firma: třetí místo v menu. Nahoře kolik jsme za týden vydělali, pod tím úkoly týmu a dlaždice méně častých stránek.
// Stejná čísla jako stránka Peníze (admin_finance_summary_v3), nic se tu nepočítá jinak.
import { esc, kc, count, weekday, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use } from '../remote.js';
import { rowsOf } from './finance-live.js';
import dnes, { focusCard } from './dnes.js';

const VYSKA = 200; // px, stejně jako .fi-graf v jedna-stranky.css
function tyden() {
  if (!data.finance) return { head: '<h1>Firma</h1>', graf: '' };
  const r = use('finance', () => data.finance());
  if (!r.data) return { head: `<h1>Firma</h1><p class="slabe">${r.status === 'error' ? 'Peníze se nepodařilo načíst.' : 'Počítám, kolik jsme vydělali…'}</p>`, graf: r.status === 'error' ? '' : '<div class="skeleton sk-block"></div>' };
  const dny = rowsOf(r.data, 7), dnesni = dny.at(-1), zisk = dny.reduce((a, x) => a + x.margin, 0), obj = dny.reduce((a, x) => a + x.orders, 0), max = Math.max(1, ...dny.map(x => Math.abs(x.margin))), chybi = dny.filter(x => x.adsMissing).length;
  const podil = kc(Math.abs(zisk));
  return {
    head: `<h1>Za posledních 7 dní jsme ${zisk < 0 ? 'prodělali' : 'vydělali'} ${podil}.</h1>
      <p class="slabe">${[`${count(obj, 'objednávka', 'objednávky', 'objednávek')}, dnes zatím ${dnesni?.orders ?? 0}.`, chybi && `U ${count(chybi, 'dne', 'dnů', 'dnů')} chybí útrata za reklamu, skutečně je to méně.`].filter(Boolean).join(' ')}</p>`,
    graf: `<a class="fi-graf" href="#/finance" data-el="graf-tydne" aria-label="${esc('Zisk po dnech: ' + dny.map(x => `${weekday(x.t)} ${kc(x.margin)}`).join(', ') + '. Otevřít Peníze')}">${dny.map((x, i) => `<span class="${i === dny.length - 1 ? 'je' : ''} ${x.margin < 0 ? 'minus' : ''}"><b>${esc(kratce(x.margin))}</b><i data-css="height:${Math.max(6, Math.abs(x.margin) / max * (VYSKA - 60)).toFixed(0)}px"></i><small>${i === dny.length - 1 ? 'dnes' : esc(weekday(x.t).slice(0, 2))}</small></span>`).join('')}</a>` };
}
// Nad sloupcem je místo na pár znaků: 12 340 Kč se napíše jako 12,3 tis.
const kratce = v => { const a = Math.abs(v), z = v < 0 ? '−' : ''; return a >= 1000 ? z + (a / 1000).toLocaleString('cs-CZ', { maximumFractionDigits: a >= 10000 ? 0 : 1 }) + NB + 'tis.' : z + Math.round(a); };

const POPIS = { chat: 'Povídání týmu', tuzka: 'Zeptej se na cokoliv', navrhy: 'Změny webu ke schválení', finance: 'Tržby, náklady, výplaty', kalendar: 'Co se kdy děje', zed: 'Všechny portréty', 'zpetna-vazba': 'Recenze od zákazníků', videa: 'Videa z QR kódů', mini: 'Portréty zdarma', provoz: 'Běží všechno?', styly: 'Styly na webu', kukatko: 'Jak lidé procházejí web', zalohy: 'Vrátit web zpátky', zakaznici: 'Kdo u nás nakoupil' };
const neprectene = () => (data.chatUnread ? use('chat-unread', data.chatUnread).data || 0 : 0);
const JINDE = ['inbox', 'varka', 'tisk', 'gls', 'objednavky'];
export default NAV => ({
  title: () => 'Firma',
  render() {
    const t = tyden(), dlazdice = NAV.flatMap(g => g.items.flatMap(n => n.tabs || [n])).filter(n => !JINDE.includes(n.id)).sort((a, b) => PORADI.indexOf(a.id) - PORADI.indexOf(b.id));
    return `<div class="page fi" data-el="firma"><header class="fi-hlava">${t.head}</header>
      <div class="fi-dva">${t.graf}${focusCard()}</div>
      <nav class="fi-dlazdice" aria-label="Další stránky">${dlazdice.map(n => { const c = n.id === 'chat' ? neprectene() : n.count?.() || 0, d = !c && n.dot?.(); return `<a href="#/${n.id}" data-el="dlazdice-${n.id}"><span class="fi-ico">${icon(n.icon, 28)}</span><b>${esc(n.label)}</b><small>${esc(POPIS[n.id] || '')}</small>${c ? `<em aria-label="${c} čeká">${c > 99 ? '99+' : c}</em>` : d ? '<em class="tecka" aria-label="něco není v pořádku"></em>' : ''}</a>`; }).join('')}
        <button type="button" data-act="napad" data-el="pripominka-tlacitko"><span class="fi-ico">${icon('question', 28)}</span><b>Něco tu vadí?</b><small>Napiš, co zlepšit</small></button></nav></div>`;
  },
  after: ctx => dnes.after?.(ctx),
  act: dnes.act, input: dnes.input,
});
const PORADI = ['finance', 'chat', 'tuzka', 'navrhy', 'kalendar', 'zakaznici', 'zed', 'zpetna-vazba', 'videa', 'mini', 'provoz', 'styly', 'kukatko', 'zalohy'];
