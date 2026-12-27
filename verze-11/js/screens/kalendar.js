// Kalendář (Jakub 23. 12.): kdy jede tiskárna a dopravci. Jediná evidence = private.provoz_kalendar;
// stejná data čte Tužka před každou odpovědí. Co není zapsané, je „nevíme“, nic se tu nedopočítává.
import { ui, set, toast, confirm, refresh } from '../ui.js';
import { esc, dateShort } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { DATA, WRITES } from '../config.js';
import { auth } from '../auth.js';

const KDO = [['MGE', null, 'Tiskárna MGE', 'printer'], ['GLS', 'CZ', 'GLS Česko', 'truck'], ['GLS', 'SK', 'GLS Slovensko', 'truck'],
  ['PPL', 'CZ', 'PPL Česko', 'truck'], ['PPL', 'SK', 'PPL Slovensko', 'truck'], ['DHL', 'CZ', 'DHL Česko', 'truck'], ['DHL', 'SK', 'DHL Slovensko', 'truck']];
const STAV = { jede: ['ok', 'Jede'], nejede: ['bad', 'Nejede'], omezene: ['warn', 'Omezeně'], nevime: ['neutral', 'Nevíme'] };
const WD = ['po', 'út', 'st', 'čt', 'pá', 'so', 'ne'];
const ERR = {
  PROVOZ_OVERLAP: 'Na některý z těch dnů už záznam je. Upravte ten stávající.', PROVOZ_CHANGED: 'Záznam mezitím někdo změnil. Otevřete ho znovu.',
  PROVOZ_NOT_FOUND: 'Záznam už neexistuje.', ADMIN_ROLE_INSUFFICIENT: 'Na úpravy je potřeba role editor.',
};
const key = (kdo, zeme) => kdo + (zeme || '');
const at = d => new Date(d + 'T12:00:00');
const wd = d => WD[(at(d).getDay() + 6) % 7];
const short = d => dateShort(at(d));
const canEdit = () => DATA === 'mock' || (WRITES && ['owner', 'editor'].includes(auth.who?.role));
// `obn`: člověk klikl na Obnovit a čeká na odpověď. Nezměněná data stránku nepřekreslí, tak ať aspoň ví, že je vše aktuální.
let obn = 0;
const load = () => use('provoz-kalendar', () => data.provozKalendar().then(d => { if (obn) hotovo('Kalendář je aktuální.'); return d; }, e => { if (obn) hotovo('Obnovit se nepovedlo, vidíte starší údaje.', true); else setTimeout(refresh, 0); throw e; }));
const hotovo = (msg, bad) => { obn = 0; setTimeout(refresh, 0); toast(msg, bad ? { tone: 'warn', ico: 'alert' } : { ms: 2500 }); };
const NET = e => /fetch|network|load failed|timeout/i.test(String(e?.code || e?.message));
const state = x => (x.kdo === 'MGE' ? { jede: 'Tiskne', nejede: 'Zavřeno' }[x.stav] : null) || STAV[x.stav][1];
const range = r => (r.datum_od === r.datum_do ? `${wd(r.datum_od)} ${short(r.datum_od)}` : `${wd(r.datum_od)} ${short(r.datum_od)} – ${wd(r.datum_do)} ${short(r.datum_do)}`);
const week = r => { const d = r.dny || []; return !d.length ? 'Běžný týden' : 'Běžně ' + (d.length > 2 && d.every((x, i) => !i || x === d[i - 1] + 1) ? WD[d[0] - 1] + '–' + WD[d[d.length - 1] - 1] : d.map(x => WD[x - 1]).join(', ')); };
const seal = x => (x.stav === 'nevime' ? '' : x.overeno ? `<span class="kal-ok">${icon('check', 14)}Ověřeno${x.overeno_dne ? ' ' + esc(short(x.overeno_dne)) : ''}</span>` : '<span class="badge warn">Neověřeno</span>');

function next(days) { // první den od zítřka, kdy podle ověřených údajů jede; neznámý den hledání ukončí
  for (const x of days.slice(1)) { if (x.stav === 'nevime') return null; if (x.stav === 'jede') return x.overeno ? x : null; }
  return null;
}
function nowCard([kdo, zeme, name, ico], days) {
  const t = days[0], z = days[1], n = next(days);
  const line = (l, x) => `<span class="kal-now-l"><span class="muted small">${l}</span><span class="badge ${STAV[x.stav][0]}">${esc(state(x))}</span></span>`;
  const foot = z.stav === 'nevime' && t.stav === 'nevime' ? 'Čeká na ověření' : z.stav !== 'nevime' && !z.overeno ? 'Zítřek není ověřený' : z.stav !== 'jede' && n ? 'Znovu jede ' + wd(n.den) + ' ' + short(n.den) : '';
  return `<button type="button" class="kal-now" data-act="kal-jump" data-arg="${key(kdo, zeme)}" data-k="kal-now-${key(kdo, zeme)}"><b>${icon(ico, 16)}${esc(name)}</b>${line('Dnes', t)}${line('Zítra', z)}${foot ? `<span class="small muted">${esc(foot)}</span>` : ''}</button>`;
}
const strip = (k, name, days) => `<ol class="kal-days" data-kal="${k}" aria-label="${esc(name)}, příštích ${days.length} dní">${days.map(x => {
  const l = `${wd(x.den)} ${short(x.den)}: ${state(x)}${x.stav !== 'nevime' && !x.overeno ? ', neověřeno' : ''}`;
  return `<li><button type="button" class="kal-d ${x.stav}${x.overeno ? '' : ' is-un'}" title="${esc(l)}" data-act="kal-day" data-arg="${k}|${x.den}" data-k="kal-d-${k}-${x.den}" aria-expanded="${ui.f.kalDen === k + '|' + x.den}"><span class="sr">${esc(l)}</span><span aria-hidden="true">${wd(x.den)}</span><b aria-hidden="true">${at(x.den).getDate()}</b></button></li>`; }).join('')}</ol>`;

// Klik na den: odkud to víme a jak to změnit. Barevné dlaždice vypadaly jako tlačítka, ale nic nedělaly.
function dayInfo(k, name, days, d) {
  const x = days.find(y => ui.f.kalDen === k + '|' + y.den); if (!x) return '';
  const r = d.radky.find(y => y.id === x.radek), vlastni = r?.datum_od;
  return `<div class="kal-info" role="status"><div class="kal-info-h"><b>${wd(x.den)} ${short(x.den)}</b><span class="badge ${STAV[x.stav][0]}">${esc(state(x))}</span>${x.stav === 'nevime' ? '' : x.overeno ? `<span class="kal-ok">${icon('check', 14)}Ověřeno</span>` : '<span class="badge warn">Neověřeno</span>'}
      <button type="button" class="btn btn-icon btn-quiet kal-info-x" data-act="kal-day" data-arg="${k}|${x.den}" aria-label="Zavřít">${icon('x', 18)}</button></div>
    ${x.poznamka ? `<p class="small">${esc(x.poznamka)}</p>` : ''}
    <p class="small muted">${!r ? 'Zatím to nikdo nezapsal, Tužka tu vidí „nevíme“.' : (vlastni ? `Podle záznamu ${esc(range(r))}` : `Podle běžného týdne${r.dny?.length ? ` (${esc(week(r).replace(/^Běžně /, ''))})` : ''}`) + `, zdroj: ${esc(r.zdroj)}`}</p>
    ${canEdit() ? (vlastni ? `<button type="button" class="btn btn-sm" data-act="kal-edit" data-arg="${Number(r.id)}">${icon('pencil', 16)}Upravit záznam</button>` : `<button type="button" class="btn btn-sm" data-act="kal-new" data-arg="${k}" data-den="${x.den}">${icon('plus', 16)}Zapsat tento den jinak</button>`) : ''}</div>`;
}

function row(r) {
  return `<li class="kal-r"><div class="kal-r-main"><span class="kal-r-h"><b>${esc(r.datum_od ? range(r) : week(r))}</b><span class="badge ${STAV[r.stav][0]}">${esc(state(r))}</span>${seal(r)}</span>
      ${r.poznamka ? `<span class="small">${esc(r.poznamka)}</span>` : ''}
      <span class="small muted">Zdroj: ${/^https:\/\//.test(r.zdroj_url || '') ? `<a href="${esc(r.zdroj_url)}" target="_blank" rel="noopener">${esc(r.zdroj)}</a>` : esc(r.zdroj)}</span></div>
    ${canEdit() ? `<button type="button" class="btn btn-icon btn-quiet" data-act="kal-edit" data-arg="${Number(r.id)}" data-k="kal-edit-${Number(r.id)}" aria-label="Upravit: ${esc(r.datum_od ? range(r) : week(r))}" title="Upravit">${icon('pencil', 18)}</button>` : ''}</li>`;
}
function service([kdo, zeme, name, ico], d) {
  const days = d.dny.filter(x => x.kdo === kdo && x.zeme === zeme), rows = d.radky.filter(x => x.kdo === kdo && x.zeme === zeme && (!x.datum_do || x.datum_do >= d.dnes));
  return `<section class="card kal-card" id="kal-${key(kdo, zeme)}" data-el="provoz-${key(kdo, zeme)}"><header class="card-head"><h2>${icon(ico, 20)} ${esc(name)}</h2>
      ${canEdit() ? `<button type="button" class="btn btn-sm kal-add" data-act="kal-new" data-arg="${key(kdo, zeme)}" data-k="kal-new-${key(kdo, zeme)}">${icon('plus', 16)}Přidat dny</button>` : ''}</header>
    ${strip(key(kdo, zeme), name, days)}${dayInfo(key(kdo, zeme), name, days, d)}${rows.length ? `<ul class="kal-rows">${rows.map(row).join('')}</ul>` : '<p class="small muted kal-none">Zatím nic zapsaného, Tužka tu vidí „nevíme“.</p>'}</section>`;
}

function render() {
  const head = lede => `<header class="page-head"><div class="titles"><h1>Kalendář</h1><p class="lede">${lede}</p></div>
    <div class="actions"><button type="button" class="btn btn-icon" data-act="kal-reload" data-k="kal-reload" aria-label="Obnovit" title="Obnovit" ${obn ? 'aria-busy="true"' : ''}>${icon('refresh', 18, obn ? 'spin' : '')}</button></div></header>`;
  if (!data.provozKalendar) return `<div class="page">${head('Jen v živém adminu.')}</div>`;
  const r = load(), d = r.data;
  if (!d) return `<div class="page">${head(r.status === 'error' ? 'Nepodařilo se načíst.' : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${NET(r.error) ? 'Server neodpověděl. Zkontrolujte připojení.' : esc(ERR[r.error?.code] || r.error?.message || '')}</p><button type="button" class="btn btn-primary" data-act="kal-reload">${icon('refresh', 18)}Zkusit znovu</button>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  const of = ([kdo, zeme]) => d.dny.filter(x => x.kdo === kdo && x.zeme === zeme);
  return `<div class="page kal">${head('Kdy jede tiskárna a dopravci. Podle toho Tužka píše o termínech.')}
    <section class="card kal-top" data-el="dnes-zitra">${KDO.slice(0, 4).map(k => nowCard(k, of(k))).join('')}</section>
    <p class="kal-leg small muted">${[['jede', 'jede'], ['nejede', 'nejede'], ['omezene', 'omezeně, nedoručuje'], ['nevime', 'nevíme'], ['jede is-un', 'čárkovaně = neověřeno']].map(([c, l]) => `<span><i class="kal-key ${c}"></i>${l}</span>`).join('')}<span>Ťuknutím na den zjistíte víc.</span></p>${r.error ? `<p class="small warn-t" role="status">Poslední obnovení se nepovedlo, údaje mohou být starší.</p>` : ''}
    <div class="kal-list">${KDO.map(k => service(k, d)).join('')}</div></div>`;
}

function formHtml() {
  const m = ui.modal, r = m.row, d = m.draft, base = r && !r.datum_od, v = (k, def) => esc(d ? d[k] ?? '' : def ?? ''), dny = d ? (d.dny || []).map(Number) : r?.dny || [], stav = d?.stav || r?.stav || 'nejede', over = d ? !!d.overeno : !!r?.overeno, name = KDO.find(k => key(k[0], k[1]) === m.key)[2], dnes = load().data?.dnes || '';
  const opts = Object.keys(STAV).map(k => [k, state({ kdo: m.key === 'MGE' ? 'MGE' : '', stav: k })]);
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <form class="dialog kal-dlg" role="dialog" aria-modal="true" aria-labelledby="kal-t" data-submit="kal-save" data-layer data-el="kalendar-formular">
    <h2 id="kal-t">${esc(name)}</h2>
    <div class="body">${m.zpet ? `<p class="small muted kal-zpet">Pokračujete v rozepsaném. <button type="button" class="btn btn-sm btn-quiet" data-act="kal-znovu">Začít znovu</button></p>` : ''}
      ${base ? `<fieldset class="kal-wd"><legend class="label">Dny, kdy běžně ${m.key === 'MGE' ? 'pracuje' : 'jezdí'}</legend>${WD.map((w, i) => `<label class="kal-wdd"><input type="checkbox" name="dny" value="${i + 1}" ${dny.includes(i + 1) ? 'checked' : ''}><span>${w}</span></label>`).join('')}<p class="small muted">Nic nevybráno = nevíme.</p></fieldset>`
    : `<div class="kal-two"><label class="field"><span class="label">Od</span><input class="input" type="date" name="od" value="${v('od', r?.datum_od || m.den || dnes)}" required></label>
        <label class="field"><span class="label">Do (včetně)</span><input class="input" type="date" name="do" value="${v('do', r?.datum_do || m.den || dnes)}" required></label></div>`}
      ${base ? '' : `<label class="field"><span class="label">Stav</span><select class="input" name="stav">${opts.map(([k, l]) => `<option value="${k}" ${k === stav ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`}
      <label class="field"><span class="label">Poznámka</span><textarea class="input kal-pozn" name="poznamka" maxlength="300" rows="3">${v('poznamka', r?.poznamka)}</textarea></label>
      <label class="field"><span class="label">Zdroj (kdo to řekl a kdy)</span><input class="input" name="zdroj" minlength="2" maxlength="300" value="${v('zdroj', r?.zdroj)}" placeholder="Např. MGE, zpráva 23. 12." autocomplete="off" required></label>
      <label class="field"><span class="label">Odkaz (nepovinné)</span><input class="input" type="url" name="url" pattern="https://.*" maxlength="500" value="${v('url', r?.zdroj_url)}" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="overeno" ${over ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span>Ověřeno přímo u zdroje</span></label>
    </div>
    <div class="foot">${r && !base ? `<button type="button" class="btn btn-quiet" data-act="kal-del" data-arg="${Number(r.id)}">${icon('trash', 16)}Odebrat</button>` : ''}<button type="submit" class="btn btn-primary">Uložit</button></div>
  </form>`;
}
// Rozepsaný formulář přežije zavření ťuknutím vedle i zrušené mazání. Klíč drží verzi záznamu: když ho mezitím někdo změní, začíná se z nového.
const drafts = {};
const dkey = m => m.key + '|' + (m.row ? m.row.id + '|' + m.row.updated_at : 'novy|' + (m.den || ''));
const readForm = f => { const v = new FormData(f), o = Object.fromEntries(['od', 'do', 'stav', 'poznamka', 'zdroj', 'url'].map(k => [k, v.get(k) ?? undefined])); o.dny = v.getAll('dny'); o.overeno = v.has('overeno'); return o; };
const openForm = m => { const d = drafts[dkey(m)]; set({ modal: { type: 'custom', html: formHtml, ...m, draft: d, zpet: !!d } }); };
document.addEventListener('input', e => { const f = e.target.closest?.('.kal-dlg'); if (f && ui.modal?.html === formHtml) drafts[dkey(ui.modal)] = readForm(f); });
let saving = false;
const fail = e => toast(ERR[e?.code] || (NET(e) ? 'Server neodpověděl. Než to zkusíte znovu, podívejte se, jestli už to v kalendáři není.' : e?.message) || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 });

// Posunutý proužek dnů drží místo i po překreslení.
const SX = {};
document.addEventListener('scroll', e => { const k = e.target.dataset?.kal; if (k) SX[k] = e.target.scrollLeft; }, true);

export default {
  title: () => 'Kalendář',
  render,
  after: () => document.querySelectorAll('.kal-days').forEach(el => { const v = SX[el.dataset.kal]; if (v && el.scrollLeft !== v) el.scrollLeft = v; }),
  act: {
    'kal-reload': () => { if (obn) return; obn = Date.now(); reload('provoz-kalendar'); },
    'kal-day': el => { ui.f.kalDen = ui.f.kalDen === el.dataset.arg ? null : el.dataset.arg; set({}); },
    'kal-jump': el => document.getElementById('kal-' + el.dataset.arg)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }),
    'kal-znovu': () => { delete drafts[dkey(ui.modal)]; openForm({ key: ui.modal.key, row: ui.modal.row, den: ui.modal.den }); },
    'kal-new': el => openForm({ key: el.dataset.arg, row: null, den: el.dataset.den }),
    'kal-edit': el => { const r = load().data?.radky.find(x => x.id === Number(el.dataset.arg)); if (r) openForm({ key: key(r.kdo, r.zeme), row: r }); else toast('Záznam už neexistuje.', { tone: 'warn', ico: 'alert' }); },
    'kal-save': async f => {
      if (saving) return;
      const m = ui.modal, r = m?.row, v = new FormData(f), btn = f.querySelector('[type=submit]'), [kdo, zeme] = KDO.find(k => key(k[0], k[1]) === m.key), base = r && !r.datum_od;
      const dny = v.getAll('dny').map(Number), stav = base ? (dny.length ? 'jede' : 'nevime') : v.get('stav'), overeno = v.has('overeno');
      if (!base && v.get('do') < v.get('od')) return toast('Konec je dřív než začátek.', { tone: 'warn', ico: 'alert' });
      if (stav === 'nevime' && overeno) return toast('„Nevíme“ nejde označit jako ověřené.', { tone: 'warn', ico: 'alert' });
      btn.disabled = saving = true; btn.textContent = 'Ukládám…'; const dk = dkey(m);
      try {
        await data.provozSave({ id: r?.id ?? null, updated_at: r?.updated_at ?? null, kdo, zeme, datum_od: base ? null : v.get('od'), datum_do: base ? null : v.get('do'), dny: base && stav === 'jede' ? dny : null,
          stav, poznamka: v.get('poznamka').replace(/\s*\n\s*/g, ' '), zdroj: v.get('zdroj'), zdroj_url: v.get('url'), overeno });
        delete drafts[dk]; if (ui.modal === m) set({ modal: null }); toast('Uloženo. Tužka to už ví.');
      } catch (e) { btn.disabled = false; btn.textContent = 'Uložit'; fail(e); } finally { saving = false; }
      reload('provoz-kalendar');
    },
    'kal-del': async el => {
      const id = Number(el.dataset.arg), m = ui.modal, r = m?.row, f = el.closest('form'); if (saving) return;
      if (!await confirm({ title: 'Odebrat záznam?', body: `<p><b>${esc(r ? range(r) : '')}</b>: ${esc(r ? state(r) : '')}. Pro tyto dny pak platí běžný týden.</p>`, ok: 'Odebrat', tone: 'danger' })) return set({ modal: { ...m, draft: f ? readForm(f) : m.draft } }); // zrušeno: zpátky do rozepsaného formuláře
      saving = true;
      try { await data.provozRemove(id); delete drafts[dkey(m)]; toast('Odebráno'); } catch (e) { fail(e); } finally { saving = false; }
      reload('provoz-kalendar');
    },
  },
};
