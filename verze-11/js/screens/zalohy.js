// Zálohy Shopify témat (Jakub 18. 12.: "abychom nebyli limitovaní 20 tématy").
// Edge theme-backup á 5 min ukládá každou změnu každého tématu do Supabase (bucket theme-backups). Tady seznam témat
// (i smazaných) s verzemi a tlačítko Obnovit: vznikne NOVÉ nezveřejněné téma v Shopify, nic se nepublikuje ani nepřepisuje.
import { ui, set, toast, confirm } from '../ui.js';
import { akce, zamceno, jeVlastnik, chybaKarta, stareData, det, otevreno } from './ostatni-spolecne.js';
import { esc, ago, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { WRITES } from '../config.js';

const st = () => (ui.f.zal ||= { open: {}, vic: {} });
const mb = b => (b >= 1048576 ? (b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace('.', ',') + NB + 'MB' : Math.max(1, Math.round(b / 1024)) + NB + 'kB');
const at = t => new Date(t).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const PRVNICH = 6; // živé téma má desítky verzí, většinou se hledá poslední
const bezi = d => (d?.restores || []).some(r => !['done', 'failed'].includes(r.status));
const RESTORE = {
  queued: ['', 'Čeká na spuštění (do 5 min)'], creating: ['', 'Shopify téma vytváří'], uploading: ['', 'Nahrávám soubory'],
  verifying: ['', 'Kontroluji soubory'], done: ['ok', 'Hotovo'], failed: ['bad', 'Nepovedlo se'],
};

function restoreCard(r) {
  if (!r) return '';
  const [tone, lab] = RESTORE[r.status] || ['', r.status];
  const running = !['done', 'failed'].includes(r.status);
  return `<section class="card zal-restore${running ? ' is-running' : ''}" data-el="obnova">
    <div class="zal-row"><b class="trunc">${esc(r.name)}</b><span class="badge ${tone}">${esc(lab)}</span></div>
    <p class="muted small">${running ? 'Obnova běží na pozadí, stránku můžete zavřít.' : 'Spuštěno ' + esc(ago(Date.parse(r.requested_at)))}${r.new_theme_id && r.status === 'done' ? ' · v Shopify jako nezveřejněné téma' : ''}</p>
    ${r.error ? `<p class="small ${r.status === 'failed' ? 'zal-warn' : 'muted'}">${esc(r.error)}</p>` : ''}
    ${r.new_theme_id && r.status === 'done' ? `<div class="zal-btns"><a class="btn btn-sm btn-soft" href="https://nechsenakreslit.cz/?preview_theme_id=${Number(r.new_theme_id)}" target="_blank" rel="noopener">${icon('eye', 15)}Náhled</a>
      <a class="btn btn-sm btn-quiet" href="https://admin.shopify.com/store/e1b5tx-eu/themes/${Number(r.new_theme_id)}/editor" target="_blank" rel="noopener">${icon('pencil', 15)}Upravit v Shopify</a></div>` : ''}
  </section>`;
}

function themeCard(t, stoji) {
  const f = st(), open = !!f.open[t.theme_id], v = t.versions || [], last = v[0];
  const badge = t.gone_at ? `<span class="badge bad">Smazané v Shopify</span>` : t.role === 'MAIN' ? `<span class="badge ok">Živé</span>` : '';
  const vic = f.vic[t.theme_id] ? v : v.slice(0, PRVNICH);
  const list = open && !v.length ? '<p class="muted small zal-nic">Tohle téma zatím nemá žádnou uloženou verzi.</p>' : open ? `<ol class="zal-versions">${vic.map((x, i) => `<li>
      <div class="zal-vinfo"><b>${esc(at(x.taken_at))}</b><span class="muted small">${i === 0 ? 'poslední verze · ' : ''}${count(x.files, 'soubor', 'soubory', 'souborů')} · ${mb(x.bytes)}${x.name !== t.name ? ' · tehdy „' + esc(x.name) + '“' : ''}</span></div>
      ${WRITES && jeVlastnik() ? `<button type="button" class="btn btn-sm" data-act="zal-restore" data-arg="${Number(x.id)}" aria-label="Obnovit verzi z ${esc(at(x.taken_at))}" ${stoji ? 'disabled' : ''}>${icon('undo', 15)}Obnovit</button>` : ''}
    </li>`).join('')}</ol>${v.length > vic.length ? `<button type="button" class="btn btn-quiet zal-vic" data-act="zal-vic" data-arg="${Number(t.theme_id)}">Starší verze (${v.length - vic.length})</button>` : ''}` : '';
  return `<article class="card zal-theme${t.gone_at ? ' is-gone' : ''}" data-el="tema-${Number(t.theme_id)}">
    <button type="button" class="zal-head" data-act="zal-open" data-k="zal-${Number(t.theme_id)}" data-arg="${Number(t.theme_id)}" aria-expanded="${open}">
      <span class="zal-name"><b class="trunc">${esc(t.name)}</b>${badge}</span>
      <span class="muted small">${v.length ? count(v.length, 'verze', 'verze', 'verzí') + ' · poslední ' + esc(ago(Date.parse(last.taken_at))) : 'Zatím bez zálohy'}${t.gone_at ? ' · smazané ' + esc(ago(Date.parse(t.gone_at))) : ''}</span>
      ${icon(open ? 'chevD' : 'chevR', 18)}
    </button>${list}</article>`;
}

function render() {
  const head = lede => `<header class="page-head"><div class="titles"><h1>Zálohy webu</h1><p class="lede">${lede}</p></div>
    <div class="actions"><button type="button" class="btn btn-icon" data-act="zal-reload" aria-label="Obnovit" title="Obnovit">${icon('refresh', 18)}</button></div></header>`;
  if (!data.themeBackups) return `<div class="page">${head('Jen v živém adminu.')}</div>`;
  const r = use('theme-backups', () => data.themeBackups());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page">${head(r.status === 'error' ? (off ? 'Čeká na zapnutí v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}${r.status === 'error' ? chybaKarta(r, 'zal-reload', 'Zálohy se nepodařilo načíst') : '<section class="card"><div class="skeleton sk-block"></div></section>'}</div>`;
  }
  const d = r.data, themes = d.themes || [], backed = themes.filter(t => t.versions?.length).length;
  const stoji = bezi(d) || zamceno('zal'), zive = themes.filter(t => !t.gone_at), pryc = themes.filter(t => t.gone_at);
  const errs = d.last_result?.errors || [];
  const noAccess = errs.some(e => /ACCESS_DENIED|access denied|read_themes/i.test(e));
  const lede = backed ? `<b>${count(backed, 'téma zálohováno', 'témata zálohována', 'témat zálohováno')}</b>${d.last_run_at ? ' · kontrola ' + esc(ago(Date.parse(d.last_run_at))) : ''} · ${mb(d.stored_bytes || 0)}`
    : 'Každá změna každého tématu se sama uloží mimo Shopify. Smazané téma jde obnovit.';
  const warn = noAccess ? `<section class="card zal-alert">${icon('alert', 18)}<div><b>Záloha čeká na přístup k tématům</b><p class="small">Aplikaci „nechsenakreslit fullfilment“ v Shopify chybí oprávnění read_themes a write_themes.</p></div></section>`
    : errs.length && d.last_result?.more !== true ? `<p class="small muted zal-errs">${icon('alert', 14)}Poslední běh: ${esc(errs[0])}${errs.length > 1 ? ` (+${errs.length - 1})` : ''}</p>` : '';
  const more = d.last_result?.more ? `<p class="small muted">${icon('clock', 14)}První záloha ještě běží, dokončí se během několika běhů po 5 minutách.</p>` : '';
  return `<div class="page zal">${head(lede)}${stareData(r)}${warn}${restoreCard((d.restores || [])[0])}${more}
    ${themes.length ? `${jeVlastnik() ? '' : '<p class="muted small">Obnovit verzi může jen vlastník.</p>'}<div class="zal-list">${zive.map(t => themeCard(t, stoji)).join('')}</div>${pryc.length ? `<details class="zal-pryc" ${det('zal-pryc')}><summary data-k="zal-pryc">Smazané v Shopify (${pryc.length})</summary>${otevreno('zal-pryc') ? `<div class="zal-list">${pryc.map(t => themeCard(t, stoji)).join('')}</div>` : ''}</details>` : ''}` : `<section class="card"><p class="muted">Zatím žádná záloha. První proběhne do 5 minut od zapnutí přístupu.</p></section>`}
    <p class="small muted zal-foot">Obnova vytvoří nové nezveřejněné téma (zabere 1 z 20 míst v Shopify). Nic se nepublikuje ani nepřepisuje.</p></div>`;
}

export default {
  title: () => 'Zálohy webu',
  render,
  act: {
    'zal-reload': () => reload('theme-backups'),
    'zal-open': el => { const f = st(), id = el.dataset.arg; f.open[id] = !f.open[id]; set({}); },
    'zal-vic': el => { st().vic[el.dataset.arg] = true; set({}); },
    'zal-restore': async el => {
      const id = Number(el.dataset.arg), d = use('theme-backups', () => data.themeBackups()).data; if (zamceno('zal') || bezi(d)) return;
      const t = (d?.themes || []).find(x => (x.versions || []).some(v => Number(v.id) === id)), v = t?.versions.find(x => Number(x.id) === id); if (!v) return;
      const ok = await confirm({
        title: 'Obnovit jako nové téma?',
        body: `<p><b>${esc(t.name)}</b><br>verze z ${esc(at(v.taken_at))}</p><p>V Shopify vznikne nové nezveřejněné téma. Živý web se nezmění a nic se nepřepíše. Trvá to pár minut a zabere to jedno z 20 míst na témata.</p>`,
        ok: 'Vytvořit téma', el: 'zal-potvrdit',
      });
      if (!ok) return;
      let nazev = '';
      if (await akce('zal', 'theme-backups', async () => { nazev = (await data.themeRestore(id))?.name || ''; })) { toast(`Obnovuji jako „${nazev}“`, { ms: 6000 }); scrollTo(0, 0); }
    },
  },
};
