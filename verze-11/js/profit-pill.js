// Live profit tracker: one fixed number at the top centre of every screen = 1/4 of the profit since the start (12. 10.),
// i.e. one member's share. Same numbers as Finance (admin_finance_summary_v3, refreshed 1×/min). Read only.
import { esc, kc, dateShort, NB } from './format.js';
import { data } from './data/index.js';
import { use } from './remote.js';
import { rowsOf } from './screens/finance-live.js';
import { flap } from './flap.js';

const MEMBERS = 4;
// Podíl na člena vidí jen Jakub, Tonda a Oliver (Jakub 15. 12.). Jen skrytí v UI, ne ochrana dat.
const SHARE_VIEWERS = ['pustay.jakub@gmail.com', 'antmediabuying@gmail.com', 'sebekoliver@icloud.com'];
export const canSeeShare = () => { try { return SHARE_VIEWERS.includes(String(JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.email || '').toLowerCase()); } catch { return false; } };

export function profitPill() {
  if (!data.finance || !canSeeShare()) return '';
  const r = use('finance', () => data.finance());
  if (r.status !== 'ok' || !r.data) return '';
  const rows = rowsOf(r.data, 0), profit = rows.reduce((a, x) => a + x.margin, 0);
  // Same share as the payout limit: (profit − team expenses) / 4, from the DB when available.
  const pay = data.teamPayouts ? use('payouts', () => data.teamPayouts()) : null, exp = pay?.status === 'ok' ? Number(pay.data?.expenses || 0) : 0;
  const share = pay?.status === 'ok' && pay.data?.share != null ? Number(pay.data.share) : profit / MEMBERS;
  const miss = rows.some(x => x.adsMissing);
  const db = pay?.status === 'ok' && pay.data?.tax != null, pre = db ? Number(pay.data.profit || 0) : profit, tax = db ? Number(pay.data.tax || 0) : 0;
  const tip = `Čtvrtina zisku od ${dateShort(Date.parse(r.data.from + 'T12:00:00'))} (zisk ${kc(pre)}${exp ? ' − firemní výdaje ' + kc(exp) : ''}${tax ? ` − DPH ${Math.round(Number(pay.data.tax_rate || 0) * 100)} % ze zisku ${kc(tax)}` : ''}, děleno ${MEMBERS}).${miss ? ' Chybí část útraty za reklamu, skutečně je méně.' : ''} Obnovuje se po 5 minutách, na stránce Peníze po minutě.`;
  return `<a class="profit-pill ${share < 0 ? 'is-neg' : ''}" href="#/finance" data-el="profit-tracker" title="${esc(tip)}" aria-label="${esc('Podíl na člena: ' + kc(share) + '. ' + tip)}">
    <span class="pp-label">Podíl na člena</span><span class="pp-value tnum">${flap('pill-share', kc(share))}${miss ? `<sup>${NB}*</sup>` : ''}</span></a>`;
}
