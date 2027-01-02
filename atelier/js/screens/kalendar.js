// Kalendář (Jakub 23. 12.): kdy jede tiskárna a dopravci. Jediná evidence = private.provoz_kalendar;
// stejná data čte Tužka před každou odpovědí. Co není zapsané, je „nevíme“, nic se tu nedopočítává.
import { ui, set, toast, confirm } from '../ui.js';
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
const load = () => use('provoz-kalendar', () => data.provozKalendar());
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
  return `<div class="kal-now"><b>${icon(ico, 16)}${esc(name)}</b>${line('Dnes', t)}${line('Zítra', z)}${foot ? `<span class="small muted">${esc(foot)}</span>` : ''}</div>`;
}
const strip = (name, days) => `<ol class="kal-days" aria-label="${esc(name)}, příštích ${days.length} dní">${days.map(x => {
  const l = `${wd(x.den)} ${short(x.den)}: ${state(x)}${x.stav !== 'nevime' && !x.overeno ? ', neověřeno' : ''}`;
  return `<li class="kal-d ${x.stav}${x.overeno ? '' : ' is-un'}" title="${esc(l)}"><span class="sr">${esc(l)}</span><span aria-hidden="true">${wd(x.den)}</span><b aria-hidden="true">${at(x.den).getDate()}</b></li>`; }).join('')}</ol>`;

function row(r) {
  return `<li class="kal-r"><div class="kal-r-main"><span class="kal-r-h"><b>${esc(r.datum_od ? range(r) : week(r))}</b><span class="badge ${STAV[r.stav][0]}">${esc(state(r))}</span>${seal(r)}</span>
      ${r.poznamka ? `<span class="small">${esc(r.poznamka)}</span>` : ''}
      <span class="small muted">Zdroj: ${r.zdroj_url ? `<a href="${esc(r.zdroj_url)}" target="_blank" rel="noopener">${esc(r.zdroj)}</a>` : esc(r.zdroj)}</span></div>
    ${canEdit() ? `<button type="button" class="btn btn-icon btn-quiet" data-act="kal-edit" data-arg="${Number(r.id)}" data-k="kal-edit-${Number(r.id)}" aria-label="Upravit: ${esc(r.datum_od ? range(r) : week(r))}" title="Upravit">${icon('pencil', 18)}</button>` : ''}</li>`;
}
function service([kdo, zeme, name, ico], d) {
  const days = d.dny.filter(x => x.kdo === kdo && x.zeme === zeme), rows = d.radky.filter(x => x.kdo === kdo && x.zeme === zeme && (!x.datum_do || x.datum_do >= d.dnes));
  return `<section class="card kal-card" data-el="provoz-${key(kdo, zeme)}"><header class="card-head"><h2>${icon(ico, 20)} ${esc(name)}</h2>
      ${canEdit() ? `<button type="button" class="btn btn-sm kal-add" data-act="kal-new" data-arg="${key(kdo, zeme)}" data-k="kal-new-${key(kdo, zeme)}">${icon('plus', 16)}Přidat dny</button>` : ''}</header>
    ${strip(name, days)}<ul class="kal-rows">${rows.map(row).join('')}</ul></section>`;
}
// Dopravci, o kterých nic nevíme, nezabírají každý vlastní kartu: jsou spolu sbalení na konci (MGE má kartu vždy).
const unknown = ([kdo, zeme], d) => kdo !== 'MGE' && d.dny.every(x => x.kdo !== kdo || x.zeme !== zeme || x.stav === 'nevime')
  && !d.radky.some(x => x.kdo === kdo && x.zeme === zeme && x.datum_od && (!x.datum_do || x.datum_do >= d.dnes));
function cards(d) {
  const rest = KDO.filter(k => unknown(k, d));
  return KDO.filter(k => !rest.includes(k)).map(k => service(k, d)).join('') + (rest.length ? `<section class="card kal-unk" data-el="provoz-nevime"><details${ui.f.kalUnk ? ' open' : ''}>
    <summary data-act="kal-unk" data-k="kal-unk">${icon('chevR', 16)}<span>Zatím nevíme: ${rest.map(k => esc(k[2])).join(', ')}</span></summary>${rest.map(k => service(k, d)).join('')}</details></section>` : '');
}

function render() {
  const head = lede => `<header class="page-head"><div class="titles"><h1>Kalendář</h1><p class="lede">${lede}</p></div>
    <div class="actions"><button type="button" class="btn btn-icon" data-act="kal-reload" aria-label="Obnovit" title="Obnovit">${icon('refresh', 18)}</button></div></header>`;
  if (!data.provozKalendar) return `<div class="page">${head('Jen v živém adminu.')}</div>`;
  const r = load(), d = r.data;
  if (!d) return `<div class="page">${head(r.status === 'error' ? 'Nepodařilo se načíst.' : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  const of = ([kdo, zeme]) => d.dny.filter(x => x.kdo === kdo && x.zeme === zeme);
  return `<div class="page kal">${head('Kdy jede tiskárna a dopravci. Podle toho Tužka píše o termínech.')}
    <section class="card kal-top" data-el="dnes-zitra">${KDO.slice(0, 4).map(k => nowCard(k, of(k))).join('')}</section>
    <p class="kal-leg small muted">${[['jede', 'jede'], ['nejede', 'nejede'], ['omezene', 'omezeně, nedoručuje'], ['nevime', 'nevíme'], ['jede is-un', 'čárkovaně = neověřeno']].map(([c, l]) => `<span><i class="kal-key ${c}"></i>${l}</span>`).join('')}</p>
    <div class="kal-list">${cards(d)}</div></div>`;
}

function formHtml() {
  const m = ui.modal, r = m.row, base = r && !r.datum_od, name = KDO.find(k => key(k[0], k[1]) === m.key)[2], dnes = load().data?.dnes || '';
  const opts = Object.keys(STAV).map(k => [k, state({ kdo: m.key === 'MGE' ? 'MGE' : '', stav: k })]);
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <form class="dialog kal-dlg" role="dialog" aria-modal="true" aria-labelledby="kal-t" data-submit="kal-save" data-layer>
    <h2 id="kal-t">${esc(name)}</h2>
    <div class="body">
      ${base ? `<fieldset class="kal-wd"><legend class="label">Dny, kdy běžně ${m.key === 'MGE' ? 'pracuje' : 'jezdí'}</legend>${WD.map((w, i) => `<label class="kal-wdd"><input type="checkbox" name="dny" value="${i + 1}" ${(r.dny || []).includes(i + 1) ? 'checked' : ''}><span>${w}</span></label>`).join('')}<p class="small muted">Nic nevybráno = nevíme.</p></fieldset>`
    : `<div class="kal-two"><label class="field"><span class="label">Od</span><input class="input" type="date" name="od" value="${esc(r?.datum_od || dnes)}" required></label>
        <label class="field"><span class="label">Do (včetně)</span><input class="input" type="date" name="do" value="${esc(r?.datum_do || dnes)}" required></label></div>`}
      ${base ? '' : `<label class="field"><span class="label">Stav</span><select class="input" name="stav">${opts.map(([k, l]) => `<option value="${k}" ${k === (r?.stav || 'nejede') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`}
      <label class="field"><span class="label">Poznámka</span><input class="input" name="poznamka" maxlength="300" value="${esc(r?.poznamka || '')}" autocomplete="off"></label>
      <label class="field"><span class="label">Zdroj (kdo to řekl a kdy)</span><input class="input" name="zdroj" minlength="2" maxlength="300" value="${esc(r?.zdroj || '')}" placeholder="Např. MGE, zpráva 23. 12." autocomplete="off" required></label>
      <label class="field"><span class="label">Odkaz (nepovinné)</span><input class="input" type="url" name="url" pattern="https://.*" maxlength="500" value="${esc(r?.zdroj_url || '')}" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="overeno" ${r?.overeno ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span>Ověřeno přímo u zdroje</span></label>
    </div>
    <div class="foot">${r && !base ? `<button type="button" class="btn btn-quiet" data-act="kal-del" data-arg="${Number(r.id)}">${icon('trash', 16)}Odebrat</button>` : ''}<button type="submit" class="btn btn-primary">Uložit</button></div>
  </form>`;
}
const fail = e => toast(ERR[e?.code] || e?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 });

export default {
  title: () => 'Kalendář',
  render,
  act: {
    'kal-reload': () => reload('provoz-kalendar'),
    'kal-unk': () => { ui.f.kalUnk = !ui.f.kalUnk; set({}); }, // stav drží ui: překreslení po uložení by <details> zavřelo
    'kal-new': el => set({ modal: { type: 'custom', html: formHtml, key: el.dataset.arg, row: null } }),
    'kal-edit': el => { const r = load().data?.radky.find(x => x.id === Number(el.dataset.arg)); if (r) set({ modal: { type: 'custom', html: formHtml, key: key(r.kdo, r.zeme), row: r } }); },
    'kal-save': async f => {
      const m = ui.modal, r = m?.row, v = new FormData(f), btn = f.querySelector('[type=submit]'), [kdo, zeme] = KDO.find(k => key(k[0], k[1]) === m.key), base = r && !r.datum_od;
      const dny = v.getAll('dny').map(Number), stav = base ? (dny.length ? 'jede' : 'nevime') : v.get('stav'), overeno = v.has('overeno');
      if (!base && v.get('do') < v.get('od')) return toast('Konec je dřív než začátek.', { tone: 'warn', ico: 'alert' });
      if (stav === 'nevime' && overeno) return toast('„Nevíme“ nejde označit jako ověřené.', { tone: 'warn', ico: 'alert' });
      btn.disabled = true;
      try {
        await data.provozSave({ id: r?.id ?? null, updated_at: r?.updated_at ?? null, kdo, zeme, datum_od: base ? null : v.get('od'), datum_do: base ? null : v.get('do'), dny: base && stav === 'jede' ? dny : null,
          stav, poznamka: v.get('poznamka'), zdroj: v.get('zdroj'), zdroj_url: v.get('url'), overeno });
        set({ modal: null }); toast('Uloženo. Tužka to už ví.');
      } catch (e) { btn.disabled = false; fail(e); }
      reload('provoz-kalendar');
    },
    'kal-del': async el => {
      const id = Number(el.dataset.arg);
      if (!await confirm({ title: 'Odebrat záznam?', body: 'Pro tyto dny pak platí běžný týden.', ok: 'Odebrat', tone: 'danger' })) return;
      try { await data.provozRemove(id); toast('Odebráno'); } catch (e) { fail(e); }
      reload('provoz-kalendar');
    },
  },
};
