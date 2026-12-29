// Kapitál projektu + Výplaty (Dnes, pravý sloupec). Kapitál projektu = jeden pruh všech tržeb od startu (před vratkami): vratky, reklama, tisk a doprava,
// AI, ostatní (poplatky, předplatná) a výdaje z Kapitálu týmu (členové i Firma); zbytek je zisk. Čísla jako Finance (rowsOf).
// Výplaty: každý zapíše svou výplatu, historie je vidět všem. Do pruhu nevstupují, jen snižují, kolik má člen ještě k výběru.
// Limit (součet výběrů ≤ poskytnutý kapitál + podíl) hlídá DB v admin_team_payout_record; podíl = (zisk − výdaje) / 4 z private.team_share().
// Výběr se nejdřív odečte od kapitálu (vrácení), pak od podílu.
import { ui, set, toast, confirm } from '../ui.js';
import { esc, kc, pct, dayKey, dateShort, NB } from '../format.js';
import { icon } from '../icons.js';
import { flap } from '../flap.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { akce, zamceno, jeSit, chybaToast } from './ostatni-spolecne.js';
import { rowsOf } from './finance-live.js';
import { WRITES } from '../config.js';
import { canSeeShare } from '../profit-pill.js';

const parse = v => { if (/[-−–]/.test(String(v || ''))) return NaN; const t = String(v || '').replace(/[^\d.,]/g, ''); if (!/\d/.test(t)) return NaN; const m = t.match(/^(.*)[.,](\d{1,2})$/); return m ? Number(m[1].replace(/[.,]/g, '') + '.' + m[2]) : Number(t.replace(/[.,]/g, '')); };
const draft = () => (ui.f.payDraft ||= {});
document.addEventListener('input', e => { const el = e.target.closest?.('.pay-form [name]'); if (el) draft()[el.name] = el.value; });
let saving = false;

export function projectCard() {
  if (!data.finance) return '';
  const fin = use('finance', () => data.finance());
  const head = meta => `<div class="card-head"><h2 id="h-proj">Kapitál projektu</h2><span class="meta">${meta}</span></div>`;
  if (fin.status !== 'ok' || !fin.data) return `<section class="card a-project" aria-labelledby="h-proj" data-el="projekt">${head(fin.status === 'error' ? 'nepodařilo se načíst' : 'načítám…')}</section>`;
  const rows = rowsOf(fin.data, 0), sum = k => rows.reduce((a, x) => a + x[k], 0);
  const cap = data.capitalEntries ? use('capital', () => data.capitalEntries()) : null;
  if (cap && !cap.data && cap.status !== 'error') return `<section class="card a-project" aria-labelledby="h-proj" data-el="projekt">${head('načítám…')}</section>`; // bez firemních výdajů by zisk chvíli svítil vyšší, než je
  const bezTymu = !!cap && !cap.data, team = cap?.data ? (cap.data?.members || []).reduce((a, m) => a + Number(m.expense || 0), 0) : 0;
  const revenue = sum('sales'), parts = [
    { k: 'refunds', label: 'Vratky', v: sum('refunds') },
    { k: 'ads', label: 'Reklama', v: sum('ads') },
    { k: 'prod', label: 'Tisk a doprava', v: sum('prod') },
    { k: 'ai', label: 'AI', v: sum('ai') },
    { k: 'other', label: 'Poplatky a ostatní', v: sum('other') },
    { k: 'team', label: 'Firemní výdaje', v: team },
  ];
  // DPH = slovenská DPH (Jakub 29. 12.) + případná sazba × zisk po všech nákladech i firemních výdajích, nikdy záporná. Stejně jako private.team_share().
  const rate = Number(fin.data.vat_profit_rate || 0), vatSk = sum('vatSk'), pre = revenue - vatSk - parts.reduce((a, p) => a + p.v, 0);
  parts.push({ k: 'vat', label: 'DPH', v: Math.round((vatSk + rate * Math.max(pre, 0)) * 100) / 100 });
  const shown = parts.filter(p => p.v > 0);
  const profit = revenue - shown.reduce((a, p) => a + p.v, 0), w = v => revenue > 0 ? Math.max(0, Math.min(100, (v / revenue) * 100)).toFixed(2) : 0;
  return `<section class="card a-project" aria-labelledby="h-proj" data-el="projekt">
    ${head(`tržby <b>${flap('pj-revenue', kc(revenue))}</b>`)}
    <span class="progress proj-bar" role="img" aria-label="${esc(shown.map(p => p.label + ' ' + kc(p.v)).join(', ') + ', ' + (bezTymu ? 'zisk ' : 'zisk po firemních výdajích ') + kc(profit))}">${shown.map(p => `<span class="pj-${p.k}" data-css="width:${w(p.v)}%"></span>`).join('')}<span class="pj-profit" data-css="width:${w(Math.max(profit, 0))}%"></span></span>
    <ul class="proj-legend">${shown.map(p => `<li><i class="cap-dot pj-${p.k}"></i>${p.label}<b class="tnum">${flap('pj-' + p.k, kc(p.v))}</b><span class="muted tiny tnum">${pct(revenue ? (p.v / revenue) * 100 : 0)}</span></li>`).join('')}
      <li class="proj-profit"><i class="cap-dot pj-profit"></i>${bezTymu ? 'Zisk' : 'Zisk po firemních výdajích'}<b class="tnum">${flap('pj-profit', kc(profit))}</b><span class="muted tiny tnum">${pct(revenue ? (profit / revenue) * 100 : 0)}</span></li></ul>
    ${bezTymu ? `<p class="small os-stare">${icon('alert', 16)}<span>Firemní výdaje se nepodařilo načíst, zisk je proto ukázaný vyšší, než opravdu je.</span></p>` : ''}
  </section>`;
}

function payForm(today, x) { // x = výběr k úpravě
  const d = draft(), val = (k, def) => esc(d[k] ?? def);
  return `<form class="cap-form pay-form" data-submit="pay-save" data-el="vyplata-formular"${x ? ` data-id="${esc(x.id)}"` : ''}>
      ${x ? '' : `<select class="input cap-full" name="who" data-k="pay-who" aria-label="Za koho">${[['me', 'Výběr pro mě'], ['firma', 'Výběr za Firmu']].map(([k, l]) => `<option value="${k}" ${val('who', 'me') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
      <input class="input tnum" name="amount" data-k="pay-amount" inputmode="decimal" placeholder="Částka Kč" aria-label="Částka (Kč)" value="${val('amount', x ? String(x.amount).replace('.', ',') : '')}" required>
      <input class="input" type="date" name="date" data-k="pay-date" aria-label="Datum" value="${val('date', x?.date || today)}" max="${today}" required>
      <input class="input cap-full" name="note" data-k="pay-note" maxlength="200" placeholder="Poznámka (nepovinné)" aria-label="Poznámka" value="${val('note', x?.note || '')}">
      <div class="row cap-full"><button class="btn btn-primary btn-sm" ${saving ? 'disabled aria-busy="true"' : ''}>${icon('check', 16)}${x ? 'Uložit změnu' : 'Zapsat výběr'}</button>
        <button type="button" class="btn btn-sm btn-quiet" data-act="pay-cancel">Zrušit</button></div>
    </form>`;
}

export function payoutsCard() {
  if (!data.teamPayouts) return '';
  const r = use('payouts', () => data.teamPayouts());
  const head = meta => `<div class="card-head"><h2 id="h-pay">Výplaty</h2><span class="meta">${meta}</span></div>`;
  if (r.status === 'loading') return `<section class="card a-payouts" aria-labelledby="h-pay" data-el="vyplaty">${head('načítám…')}</section>`;
  if (r.status === 'error') {
    const off = /PGRST202|Could not find|NOT_DEPLOYED/.test(String(r.error?.message) + r.error?.code);
    return `<section class="card a-payouts" aria-labelledby="h-pay" data-el="vyplaty">${head('')}<p class="muted small">${off ? 'Ještě není zapnuté v databázi.' : esc(r.error?.message || 'Nepodařilo se načíst.')}</p></section>`;
  }
  // Podíl vidí jen Jakub, Tonda a Oliver: ostatním ho DB nepošle (share_visible false), zbytek karty vidí všichni.
  const d = r.data, vis = d.share != null && d.share_visible !== false && canSeeShare(), share = vis ? Number(d.share || 0) : 0, today = dayKey(Date.now()), rows = d.rows || [];
  // Výběr jde nejdřív z poskytnutého kapitálu (vrácení), pak z podílu na zisku. Záznamy kapitálu se tím nemění.
  const member = m => {
    const paid = Number(m.paid || 0), cap = Number(m.capital || 0), total = cap + share;
    const capLeft = Math.max(cap - paid, 0), shareLeft = Math.max(share - Math.max(paid - cap, 0), 0), w = v => total > 0 ? Math.min(100, (v / total) * 100).toFixed(2) : 0;
    return `<li class="pay-member"><span class="grow"><b>${esc(m.name)}</b>${m.mine ? ' <span class="muted small">(vy)</span>' : m.company ? ' <span class="muted small">(zůstává ve firmě)</span>' : ''}
        <span class="progress thin cap-bar pay-stack" aria-hidden="true"><span class="pay-paid" data-css="width:${w(Math.min(paid, total))}%"></span><span class="pay-cap" data-css="width:${w(capLeft)}%"></span><span class="pay-share" data-css="width:${w(shareLeft)}%"></span></span>
        <span class="muted tiny">vybráno ${kc(paid)}</span></span>
      <span class="cap-amt">${cap ? `<span class="tiny cap-line"><i class="cap-dot cap-exp"></i>kapitál <b class="tnum">${flap('pay-cap-' + m.name, kc(capLeft))}</b></span>` : ''}${vis ? `<span class="tiny cap-line"><i class="cap-dot pj-profit"></i>podíl <b class="tnum">${flap('pay-share-' + m.name, kc(shareLeft))}</b></span>
        <span class="tiny cap-line">k výběru <b class="tnum">${flap('pay-left-' + m.name, kc(capLeft + shareLeft))}</b></span>` : ''}</span></li>`; };
  return `<section class="card a-payouts" aria-labelledby="h-pay" data-el="vyplaty">
    ${head(vis ? `podíl <b>${flap('pay-share', kc(share))}</b>` : '')}
    ${(d.members || []).length ? `<ul class="pay-members">${d.members.map(member).join('')}</ul>` : '<p class="muted small">Zatím nikdo nemá zapsané jméno v Kapitálu týmu.</p>'}
    ${WRITES ? (ui.f.payNew ? payForm(today) : `<button type="button" class="btn btn-sm btn-soft cap-add" data-act="pay-new">${icon('coins', 16)}Zapsat výběr</button>`) : ''}
    ${rows.length ? `<div class="pay-hist"><button type="button" class="btn btn-sm btn-quiet pay-hist-btn" data-act="pay-hist" aria-expanded="${!!ui.f.payHist}"><span class="cap-chev ${ui.f.payHist ? 'is-open' : ''}">${icon('chevR', 14)}</span>Historie výběrů (${rows.length})</button>${ui.f.payHist ? `<ul class="cap-entries pay-rows">${rows.map(x => ui.f.payEdit === x.id ? `<li class="cap-entry">${payForm(today, x)}</li>` : `<li class="cap-entry">
        <span class="muted tiny tnum cap-date">${dateShort(Date.parse(x.date + 'T12:00:00'))}</span>
        <span class="grow small"><b>${esc(x.name)}</b>${x.note ? ' · ' + esc(x.note) : ''}</span><b class="tnum small">${kc(x.amount)}</b>
        ${(x.mine || x.company) && WRITES && data.teamPayoutUpdate ? `<button type="button" class="btn btn-sm btn-quiet" data-act="pay-edit" data-arg="${esc(x.id)}">Upravit</button>` : ''}
        ${(x.mine || x.company) && WRITES ? `<button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="pay-void" data-arg="${esc(x.id)}" ${zamceno('pay:' + x.id) ? 'disabled' : ''} data-name="${esc(kc(x.amount))}" aria-label="Smazat výplatu" title="Smazat">${icon('trash', 14)}</button>` : ''}
      </li>`).join('')}</ul>` : ''}</div>` : ''}
  </section>`;
}

export const payoutAct = {
  'pay-new': () => { ui.f.payNew = true; ui.f.payEdit = undefined; ui.f.payDraft = {}; set({}); setTimeout(() => document.querySelector('.pay-form [name=amount]')?.focus(), 30); },
  'pay-cancel': () => { ui.f.payNew = false; ui.f.payEdit = undefined; ui.f.payDraft = {}; set({}); },
  'pay-edit': el => { ui.f.payEdit = el.dataset.arg; ui.f.payNew = false; ui.f.payDraft = {}; set({}); setTimeout(() => document.querySelector('.pay-form [name=amount]')?.focus(), 30); },
  'pay-hist': () => { ui.f.payHist = !ui.f.payHist; set({}); },
  'pay-void': async el => {
    const id = el.dataset.arg; if (zamceno('pay:' + id)) return;
    if (!(await confirm({ title: 'Smazat výplatu?', body: `<p>Výplata ${esc(el.dataset.name)} zmizí z historie a částka se vrátí k výběru.</p>`, ok: 'Smazat', tone: 'danger', el: 'vyplata-smazat' }))) return;
    if (await akce('pay:' + id, 'payouts', () => data.teamPayoutVoid(id))) toast('Výplata smazána', { ico: 'trash' });
  },
  'pay-save': async form => {
    if (saving) return;
    const amount = parse(form.amount.value), date = form.date.value, note = form.note.value.trim() || null, company = form.elements.namedItem('who')?.value === 'firma';
    if (!Number.isFinite(amount) || amount <= 0) { toast('Částka musí být kladné číslo, např. 2' + NB + '500', { tone: 'warn', ico: 'alert' }); form.amount.focus(); return; }
    if (!date) { form.date.focus(); return; }
    saving = true; set({});
    const id = form.dataset.id || null;
    try { if (id) await data.teamPayoutUpdate(id, date, amount, note); else await data.teamPayoutSave(date, amount, note, company);
      ui.f.payNew = false; ui.f.payEdit = undefined; ui.f.payDraft = {}; toast((id ? 'Výběr upraven' : company ? 'Výběr Firmy zapsán' : 'Výběr zapsán') + NB + '(' + kc(amount) + ')', { ico: 'coins' }); }
    catch (e) { if (jeSit(e)) ui.f.payHist = true; /* mohlo projít: historie ukáže, jestli se výběr zapsal */ chybaToast(e); }
    finally { saving = false; reload('payouts'); }
  },
};
