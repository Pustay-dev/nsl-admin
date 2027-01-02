// Pokusy (Jakub 2. 1. 2027: "aby to bylo refined podle toho, co prodává nejlíp, a nejlépe automaticky"): web zkouší nové texty,
// slabé vypadnou, silná zůstane a další kolo hraje proti ní. Rozhoduje databáze (private.pokusy_tick), tady se jen schvaluje,
// kouká a vypíná. Popis, pravidla a nasazení: repo nechsenakreslit, supabase/pokusy/CTI-ME.md.
import { ui, set, toast, confirm } from '../ui.js';
import { esc, num, count, dateShort, DAY } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const st = () => (ui.f.pok ||= { busy: false, open: {} });
const ERR = { POKUS_UZ_ROZHODNUTO: 'O tomhle nápadu už někdo rozhodl.', ADMIN_ROLE_INSUFFICIENT: 'Na tohle nemáte práva.' };
const chyba = e => ERR[Object.keys(ERR).find(k => String(e?.message || '').includes(k))] || 'Nepovedlo se to uložit. Zkuste to znovu.';
const txt = t => esc(t).replace(/\*([^*]+)\*/, '<em>$1</em>'); // *slovo* = zvýrazněná část nadpisu
const TYDEN = 7 * DAY;
const den = t => `${['v neděli', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu'][new Date(t).getDay()]} ${dateShort(t)}`; // datum končí tečkou, na konci věty další nepiš
const ze100 = v => (v.lidi ? (100 * v.kosik / v.lidi).toLocaleString('cs-CZ', { maximumFractionDigits: 1 }) : '0');
const verdikt = k => Date.parse(k.zacatek) + (k.kontrol + 1) * TYDEN;
const NAHLED = id => `https://nechsenakreslit.cz/?preview_theme_id=204220563800&pb=0&nsl_verze=${encodeURIComponent(id)}`;

function navrh(d) {
  const [v] = d.navrhy; if (!v) return '';
  const z = st().busy ? 'disabled' : '';
  return `<section class="card pok-navrh" data-el="navrh">
    <h2>Máme zkusit tenhle text?</h2>
    <p class="muted">${esc(v.misto)}</p>
    <dl class="pok-zmena"><dt>Teď</dt><dd>${txt(v.dnes)}</dd><dt>Nově</dt><dd class="pok-nove">${txt(v.text)}</dd></dl>
    ${v.proc ? `<p>${esc(v.proc)}</p>` : ''}
    <div class="pok-volba"><button type="button" class="btn" data-act="pok-ne" data-arg="${esc(v.id)}" ${z}>Nechci</button>
      <button type="button" class="btn btn-primary" data-act="pok-ano" data-arg="${esc(v.id)}" ${z}>Zkusit</button></div>
    <p class="small muted">${!d.zapnuto ? 'Začne, až zkoušení zapnete.' : d.mista.find(m => m.id === v.misto_id)?.kolo ? 'Začne, až skončí zkouška, která na tomhle místě běží.' : 'Začne do hodiny.'} Uvidí ho nejvýš polovina lidí. Když vyhraje, zůstane na webu, a vrátit to můžete kdykoli v Podrobnostech.</p>
    ${v.misto_id === 'uvod-nadpis' ? `<a class="pok-ukaz" href="${NAHLED(v.id)}" target="_blank" rel="noopener">${icon('eye', 16)}Podívat se, jak to vypadá</a>` : ''}
  </section>`;
}

function stav(k) { // jedna věta: co se ví a co bude dál
  if (k.nesedi) return 'Čísla tu nesedí, nevěřte jim. Claude to musí prověřit.';
  const kdy = esc(den(verdikt(k)));
  if (k.verze.some(v => !v.vypadla && v.lidi < 100)) return `Čísla ukážeme, až každý text uvidí aspoň 100 lidí. Poprvé se to vyhodnotí ${kdy}`;
  if (k.kontrol < 1) return `Zatím nevíme. První týden čísla hodně skáčou. Poprvé se to vyhodnotí ${kdy}`;
  if (k.kontrol === 3) return `Ještě není jasno. Naposledy se to vyhodnotí ${kdy} Když nový text nevyhraje, zůstane dnešní.`;
  return `Ještě není jasno. Znovu se to vyhodnotí ${kdy}`;
}
const holy = t => esc(t.replace(/\*/g, ''));
const vratit = (m, co) => `<button type="button" class="btn btn-ghost btn-sm pok-vrat" data-act="pok-vrat" data-arg="${esc(m.id)}" data-puvodni="${holy(m.puvodni)}" data-fronta="${m.fronta}" ${st().busy ? 'disabled' : ''}>${co}</button>`;
const ceka = m => (m.fronta ? `${count(m.fronta, 'schválený nápad čeká', 'schválené nápady čekají', 'schválených nápadů čeká')}` : '');

function misto(m) {
  const k = m.kolo, hraje = k.verze.filter(v => !v.vypadla), ven = k.verze.filter(v => v.vypadla);
  return `<section class="card pok-misto" data-el="misto-${esc(m.id)}"><div><h2>${esc(m.nazev)}</h2><p class="pok-pod">Kolik lidí ze 100 si dalo portrét do košíku</p></div>
    <ul class="pok-verze">${hraje.map(v => `<li><span class="pok-text"><small>${v.k === 'A' ? 'Dnešní text' : 'Nový text'}</small><b>${txt(v.text)}</b></span><span class="pok-cislo">${v.lidi < 100 ? '–' : ze100(v)}</span></li>`).join('')}</ul>
    <p class="pok-stav">${stav(k)}</p>
    <details class="pok-vic" data-klic="${esc(m.id)}" ${st().open[m.id] ? 'open' : ''}><summary>Podrobnosti</summary><ul>${hraje.map(v => `<li><b>${txt(v.text)}</b><br>${count(v.lidi, 'člověk ho viděl', 'lidé ho viděli', 'lidí ho vidělo')}, ${num(v.kosik)} si dalo portrét do košíku, ${num(v.nakup)} zaplatilo.</li>`).join('')}
      ${ven.map(v => `<li><b>${txt(v.text)}</b><br>Při vyhodnocení byl pozadu, proto se přestal zkoušet.</li>`).join('')}</ul>
      <p>Začalo ${esc(den(Date.parse(k.zacatek)))}</p>${m.fronta ? `<p>Až tahle zkouška skončí, začne další: ${ceka(m)}.</p>` : ''}${vratit(m, m.vitez ? `Vrátit úplně původní „${holy(m.puvodni)}“` : 'Ukončit tuhle zkoušku')}</details></section>`;
}
const klid = ms => `<section class="card pok-klid" data-el="klid"><h2>Bez zkoušky</h2><ul>${ms.map(m => `<li><span class="pok-text"><small>${esc(m.nazev)}</small><b>${txt(m.dnes)}</b>${m.fronta ? `<small>${ceka(m)}, začne do hodiny.</small>` : ''}</span>${m.vitez ? vratit(m, `Vrátit úplně původní „${holy(m.puvodni)}“`) : ''}</li>`).join('')}</ul></section>`;

const prepinac = (klic, on, nazev, popis) => `<label class="pok-prep"><span><b>${nazev}</b><small>${popis}</small></span>
  <input type="checkbox" role="switch" data-change="pok-nastav" data-arg="${klic}" ${on ? 'checked' : ''} ${st().busy ? 'disabled' : ''}><i aria-hidden="true"></i></label>`;

function render() {
  const head = (h, lede) => `<header class="page-head"><div class="titles"><h1>${h}</h1><p class="lede">${lede}</p></div></header>`;
  if (!data.pokusy) return `<div class="page pok">${head('Pokusy', 'Jen v živém adminu.')}</div>`;
  const r = use('pokusy', () => data.pokusy());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page pok">${head('Pokusy', r.status === 'error' ? (off ? 'Čeká na zapnutí v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}${r.status === 'error' ? '' : '<div class="skeleton sk-block"></div>'}</div>`;
  }
  const d = r.data, hraji = d.mista.filter(m => m.kolo), ticho = d.mista.filter(m => !m.kolo && (m.vitez || m.fronta));
  const lede = !d.zapnuto ? 'Všichni vidí původní web.' : hraji.length ? 'Část lidí vidí nový text, ostatní dnešní. Zůstane ten, po kterém si víc lidí dá portrét do košíku.'
    : d.navrhy.length ? 'Teď se nic nezkouší. Začneme, až schválíte nápad.' : 'Teď se nic nezkouší. Čeká se na nové nápady od Clauda.';
  return `<div class="page pok">${head(d.zapnuto ? 'Zkoušíme texty na webu' : 'Zkoušení je vypnuté', lede)}
    ${d.stoji ? `<p class="card pok-stoji" data-el="stoji">${icon('alert', 18)}<span><b>Počítání stojí${d.behlo_at ? ` od ${esc(dateShort(d.behlo_at))}` : '.'}</b> Čísla jsou stará a nic se nevyhodnocuje. Napište to Claudovi.</span></p>` : ''}
    <div class="pok-sloupce"><div class="pok-hlavni">${navrh(d)}${d.zapnuto ? hraji.map(misto).join('') + (ticho.length ? klid(ticho) : '') : ''}</div>
    <div class="pok-vedle"><section class="card pok-ovl" data-el="ovladani">${prepinac('zapnuto', d.zapnuto, 'Zkoušet na webu', d.zapnuto ? 'Po vypnutí budou do pár minut na webu úplně původní texty. Vítězné texty se neztratí, po zapnutí se vrátí.' : 'Na webu jsou úplně původní texty. Po zapnutí se vrátí i ty, které už vyhrály.')}
        ${prepinac('schvaluju', d.schvaluju, 'Nové nápady schvaluju já', d.schvaluju ? 'Bez vašeho klepnutí se nic nezačne zkoušet. Po vypnutí bude Claude zkoušet nové nápady bez ptaní.' : 'Claude zkouší nové nápady bez ptaní.')}</section>
      ${d.zapnuto ? `<details class="card pok-vic" data-el="jak" data-klic="jak" ${st().open.jak ? 'open' : ''}><summary>Jak se pozná vítěz</summary><p>Vyhodnocuje se jednou týdně. Text, který je pozadu, končí. Vyhrát se dá nejdřív po dvou týdnech, a to jen když po novém textu dá portrét do košíku jasně víc lidí a zaplatí jich aspoň stejný podíl jako u dnešního.</p><p>Vítěz na webu zůstane bez dalšího ptaní. Když do čtyř týdnů nevyhraje nikdo, zůstane dnešní text. Při malém počtu lidí nebo nákupů se vítěz nevyhlašuje.</p><p>Jistota to není. Občas vyhraje text, který ve skutečnosti lepší není, a malý pokles nákupů se takhle nepozná. Rozdíl, se kterým text vyhraje, bývá potom o něco menší.</p></details>` : ''}
      ${d.historie.length ? `<details class="card pok-vic" data-el="historie" data-klic="historie" ${st().open.historie ? 'open' : ''}><summary>Jak dopadly dřívější zkoušky</summary><ul>${d.historie.map(h => `<li><small class="${h.vyhra ? 'vyhra' : ''}">${esc(h.misto)}, ${esc(dateShort(h.konec))}</small><br>${esc(h.veta)}</li>`).join('')}</ul></details>` : ''}</div></div></div>`;
}

async function uloz(fn, hotovo) {
  const f = st(); if (f.busy) return; f.busy = true; set({});
  try { await fn(); toast(hotovo); } catch (e) { toast(chyba(e), { tone: 'bad', ico: 'alert', ms: 7000 }); }
  f.busy = false; reload('pokusy');
}
export default {
  title: () => 'Pokusy',
  render,
  after: () => { for (const d of document.querySelectorAll('.pok details')) d.ontoggle = () => { st().open[d.dataset.klic] = d.open; }; }, // obnovení čísel nesmí zavřít, co si člověk rozbalil
  act: {
    'pok-ano': el => {
      const d = use('pokusy', () => data.pokusy()).data, v = d?.navrhy.find(x => x.id === el.dataset.arg), m = d?.mista.find(x => x.id === v?.misto_id);
      uloz(() => data.pokusRozhodni(el.dataset.arg, true), !d?.zapnuto ? 'Schváleno. Začne, až zkoušení zapnete.' : m?.kolo ? 'Schváleno. Přijde na řadu po tom, co se tu zkouší teď.' : 'Schváleno. Do hodiny to začne.');
    },
    'pok-ne': el => uloz(() => data.pokusRozhodni(el.dataset.arg, false), 'Zahozeno, na web nepůjde.'),
    'pok-vrat': async el => {
      const { arg, puvodni, fronta } = el.dataset;
      if (await confirm({ title: `Vrátit „${puvodni}“?`, body: `Do pár minut to uvidí všichni. Co se tu právě zkouší, skončí bez výsledku.${+fronta ? ' Potom začne další nápad, který jste schválili.' : ''}`, ok: 'Vrátit původní', el: 'pok-vratit' })) uloz(() => data.pokusVrat(arg), 'Původní text se vrací.');
    },
    'pok-nastav': async el => {
      const k = el.dataset.arg, on = el.checked;
      if ((k === 'zapnuto' && !on) || (k === 'schvaluju' && !on)) {
        const ok = await confirm(k === 'zapnuto' ? { title: 'Vrátit původní web?', body: 'Do pár minut všichni uvidí úplně původní texty. Co se právě zkouší, skončí bez výsledku a po zapnutí začne znovu od nuly. Texty, které už vyhrály, se po zapnutí vrátí.', ok: 'Vrátit původní', el: 'pok-vypnout' }
          : { title: 'Nechat to běžet samo?', body: 'Claude začne zkoušet nové nápady bez ptaní, i ty, které teď čekají na vás. Běžná slova o cenách, slevách a slibech pojistka zastaví, úplně všechno ale nepozná.', ok: 'Nechat běžet samo', el: 'pok-samo' });
        if (!ok) { el.checked = true; return; }
      }
      uloz(() => data.pokusyNastav(k === 'zapnuto' ? on : null, k === 'schvaluju' ? on : null), k === 'zapnuto' ? (on ? 'Zapnuto' : 'Vypnuto, původní texty se vracejí') : (on ? 'Nové nápady teď čekají na vás' : 'Běží samo'));
    },
  },
};
