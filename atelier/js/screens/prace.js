// Práce po jedné (Jakub 27. 12. 2026, vybral podobu „Jedna po druhé“): úvod řekne, kolik věcí čeká, a pak jde jeden úkol za druhým
// přes celou obrazovku. Fronta se skládá ze stejných dat jako dosavadní stránky a tlačítka volají stejné hlídané funkce.
// Otevřený úkol se drží podle klíče, dokud ve frontě je: obnova na pozadí ho nikdy nevymění pod rukama.
import { ui, set } from '../ui.js';
import { esc, count, ago, dateShort, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, peek, reload } from '../remote.js';
import { LIVE, WRITES } from '../config.js';
import { attention, tShort } from '../live.js';
import { poradi } from '../zavaznost.js';
import { adresyKReseni, kdeZbyva, adresaAct } from '../adresa-stav.js';
import * as VD from '../varka-dnes.js';
import inbox, { conversations, ukol as zpravaUkol, naRade, naDopis } from './inbox.js';
import tisk, { keKontrole, kReseni as tiskKReseni } from './tisk.js';
import gls, { kReseni as glsKReseni, sledovani } from './gls.js';
import dnes, { horiData, horiMedia, horiBezi, horiHlidej, claudeParts, refundy, podpora, skryto, greet } from './dnes.js';

const DRUH = {
  hori: ['Hoří', 'hori', ['věc hoří', 'věci hoří', 'věcí hoří']],
  portret: ['Portréty', 'portret', ['portrét ke kontrole', 'portréty ke kontrole', 'portrétů ke kontrole']],
  zprava: ['Zprávy', 'zprava', ['zpráva', 'zprávy', 'zpráv']],
  penize: ['Vrácené peníze', 'coins', ['vrácení peněz', 'vrácení peněz', 'vrácení peněz']],
  adresa: ['Adresy', 'adresa', ['adresa', 'adresy', 'adres']],
  zasilka: ['Balíky', 'truck', ['balík', 'balíky', 'balíků']],
  tisk: ['Tisk', 'printer', ['potíž s tiskem', 'potíže s tiskem', 'potíží s tiskem']],
  jine: ['Ostatní', 'alert', ['další věc', 'další věci', 'dalších věcí']],
};
const PORADI = ['hori', 'zprava1', 'portret', 'zprava', 'penize', 'adresa', 'zasilka', 'tisk', 'jine'];
const POLE = { penize: 'hori', jine: 'start' };
const P = (ui.f.prace ||= { klic: null, druh: '', od: 0, hotovo: 0, cesta: '', jinak: '', moje: {} });

// ---------- odložené na zítra ----------
// Drží jen v tomhle prohlížeči a jen do dalšího rána. Když se věc změní (přijde nová zpráva), vrátí se hned.
const ZITRA = 'atelier.prace.zitra';
const rano = () => { const d = new Date(); if (d.getHours() >= 5) d.setDate(d.getDate() + 1); d.setHours(5, 0, 0, 0); return d.getTime(); };
const odlozene = () => { try { const o = JSON.parse(localStorage.getItem(ZITRA)) || {}; return Object.fromEntries(Object.entries(o).filter(([, v]) => v?.do > Date.now())); } catch { return P.zitra || {}; } };
const ulozOdlozene = o => { P.zitra = o; try { localStorage.setItem(ZITRA, JSON.stringify(o)); } catch { /* soukromé okno: platí do zavření */ } };
const odloz = u => { P.moje[u.klic] = Date.now(); P.odlozil = true; ulozOdlozene({ ...odlozene(), [u.klic]: { do: rano(), sig: String(u.sig ?? '') } }); };

// ---------- fronta ----------
// zive = tahle obrazovka je otevřená, data se mají držet čerstvá. Jinde se jen čte, co už je v paměti (číslo v dolní liště).
function fronta(zive) {
  const cti = (k, fn) => (!fn ? null : zive ? use(k, fn) : { data: peek(k), status: 'ok' }), out = [], stav = [];
  const zdroj = (co, r) => { if (r) stav.push({ co, nacitam: r.data == null && r.status === 'loading', chyba: r.data == null && r.status === 'error' ? r.error?.message || 'Nepodařilo se načíst.' : '' }); return r?.data ?? null; };
  const pridej = (druh, klic, x) => out.push({ druh, klic, ...x });
  const o = zdroj('výroba', cti('overview', data.overview)), all = zdroj('zprávy', cti('inbox', data.inbox));
  const konv = Array.isArray(all) ? conversations(all).filter(naRade) : [];
  // Hoří
  if (data.urgentList || data.urgentMails) {
    const h = zive ? horiData() : null; if (h?.nacitam || (h?.selhalo && !h.rows.length)) stav.push({ co: 'Hoří', nacitam: h.nacitam, chyba: h.nacitam ? '' : h.selhalo.message || 'Nepodařilo se načíst.' });
    const mails = peek('gls-mails') || [], urg = (peek('gls-urgent') || []).filter(x => !x.done), rows = h ? h.rows : [...mails.map(m => ({ key: 'm:' + m.id, mail: m })), ...urg.map(u => ({ key: 'u:' + u.id, urg: u, konec: ['dorazi', 'vraceni'].includes(u.outcome) }))];
    for (const x of rows) if (!x.konec) pridej('hori', 'h:' + x.key, { hori: x, konv: x.mail ? konv.find(c => c.ids.includes(x.mail.id)) || null : null, sig: x.mail ? '' : x.urg.note });
  }
  // Portréty
  const vd = VD.fronta(zive);
  if (Array.isArray(vd)) for (const x of vd) pridej('portret', 'p:' + x.order, x);
  else if (vd) stav.push({ co: 'portréty', nacitam: vd.nacitam, chyba: vd.chyba });
  // Zprávy: kritické hned po Hoří, ostatní podle závažnosti a čekání
  for (const c of konv.map(c => [poradi(c), c.oldestOpen || 0, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2])) pridej('zprava', 'z:' + c.key, { c, prvni: poradi(c) === 1, sig: c.last.id });
  // Vrácené peníze, adresy, balíky, potíže s tiskem
  if (o) for (const r of refundy(o)) pridej('penize', 'r:' + r.id, { r });
  if (data.addressTodos) { if (zive) zdroj('adresy', use('addr-todos', data.addressTodos)); for (const t of zive ? adresyKReseni() : peek('addr-todos') || []) pridej('adresa', 'a:' + t.id, { t }); }
  if (data.glsBoard) { const b = zdroj('balíky', cti('gls', data.glsBoard)); for (const { x, p } of glsKReseni(b?.rows, peek('gls-urgent'))) pridej('zasilka', 'b:' + x.id, { x, p, sig: p.proc }); }
  const m = data.mgeOverview ? zdroj('tisk', cti('mge-overview', () => data.mgeOverview(21))) : null, chyby = (m?.orders || []).filter(keKontrole);
  for (const x of chyby) pridej('tisk', 't:' + x.id, { x, sig: x.status + (x.error || '') });
  // Ostatní, co hlásí přehled a nemá tu vlastní úkol
  if (o && zive) { const ign = skryto() || {}; for (const it of attention(o, { ...podpora(o, peekAt('overview')), tiskChyby: chyby.length })) if (!['kontrola', 'zpravy', 'tisk', 'tisk-chyby', 'gls'].includes(it.key) && ign[it.key] !== it.sig) pridej('jine', 'j:' + it.key, { it, sig: it.sig }); P.jine = out.filter(u => u.druh === 'jine').length; }
  else if (!zive) for (let i = 0; i < (P.jine || 0); i++) pridej('jine', 'j:' + i, {});
  const z = odlozene(), bez = out.filter(u => { const v = z[u.klic]; return !(v && v.sig === String(u.sig ?? '')); });
  const kde = u => PORADI.indexOf(u.druh === 'zprava' && u.prvni ? 'zprava1' : u.druh);
  const nutne = [['overview', data.overview], ['inbox', data.inbox], ['gls-mails', data.urgentMails], ['gls-urgent', data.urgentList], ['addr-todos', data.addressTodos], ['gls', data.glsBoard], ['mge-overview', data.mgeOverview]];
  return { uplne: nutne.every(([k, fn]) => !fn || peek(k) != null) && (!VD.available() || Array.isArray(vd)), list: bez.map((u, i) => [kde(u), i, u]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]), odlozeno: out.length - bez.length, nacitam: stav.filter(s => s.nacitam).map(s => s.co), chyby: stav.filter(s => s.chyba) };
}
const peekAt = () => Date.now();
// Číslo v dolní liště: jen když je z čeho ho spočítat celé. Půlka práce by tvrdila, že čeká míň, než opravdu čeká.
export const pocet = () => { try { if (!LIVE) return 0; const f = fronta(false); return f.uplne ? f.list.length : 0; } catch { return 0; } };

// ---------- úvod ----------
function uvod(f) {
  const n = f.list.length, kusy = Object.keys(DRUH).map(k => [k, f.list.filter(u => u.druh === k).length]).filter(x => x[1]), obr = VD.available() ? VD.obrazky(6) : [], st = VD.available() ? VD.stavVarky() : null;
  const nic = !n && !f.nacitam.length && !f.chyby.length;
  return `<div class="uk-start" data-el="prace-uvod">
    <div class="uk-uvod"><h1>${greet(new Date().getHours())}. ${n ? `Čeká na tebe ${count(n, 'věc', 'věci', 'věcí')}.` : nic ? 'Nic na tebe nečeká.' : f.nacitam.length ? 'Zjišťuji, co je potřeba…' : 'Něco se nenačetlo.'}</h1>
      <p class="slabe">${n ? 'Ukážu ti je po jedné, od nejdůležitější.' : nic ? 'Nové portréty a zprávy se tu objeví samy.' : ''}</p>
      ${kusy.length ? `<div class="dnes-druhy" role="group" aria-label="Začít od">${kusy.map(([k, x]) => `<a class="dk-${k}" href="#/prace/${k}" data-el="druh-${k}"><span>${icon(DRUH[k][1], 28)}</span><b>${x}</b><small>${DRUH[k][0]}</small></a>`).join('')}</div>` : ''}
      ${f.chyby.length ? `<p class="uk-pozor" role="alert">${icon('alert', 20)}<span><b>Nenačetlo se: ${f.chyby.map(c => esc(c.co)).join(', ')}.</b> Seznam může být neúplný. <button type="button" class="link" data-act="pr-znovu">Zkusit znovu</button></span></p>` : ''}
      <div class="uk-zacit">${n ? `<a class="tl ano" href="#/prace/jede" data-el="zacit" data-k="pr-zacit">${P.hotovo ? 'Pokračovat' : 'Začít'}</a>` : ''}</div>
      <p class="slabe small">${[f.odlozeno && `${count(f.odlozeno, 'věc čeká', 'věci čekají', 'věcí čeká')} do zítra. <button type="button" class="link" data-act="pr-vratit">Vrátit</button>`, st?.samy && st.auto && `${count(st.samy, 'objednávka odejde', 'objednávky odejdou', 'objednávek odejde')} do tisku ${st.samy === 1 ? 'sama' : 'samy'}.`].filter(Boolean).join(' ')}</p>
    </div>
    ${obr.length ? `<div class="vejir" aria-hidden="true">${obr.map((u, i) => `<img src="${esc(u)}" alt="" data-css="--i:${(i - (obr.length - 1) / 2).toFixed(1)}">`).join('')}</div>` : ''}
    <nav class="uk-seznamy" aria-label="Celé seznamy"><span class="slabe">Raději celý seznam?</span>${[['inbox', 'Zprávy'], ['varka', 'Kontrola'], ['tisk', 'Tisk'], ['gls', 'Balíky'], ['dnes', 'Přehled dne']].map(([h, l]) => `<a class="link" href="#/${h}">${l}</a>`).join('')}</nav>
  </div>`;
}

// ---------- úkoly ----------
const tl = (cls, act, arg, text, x = '') => `<button type="button" class="tl ${cls}" data-act="${act}" data-arg="${esc(arg)}" data-k="${act}" ${x}>${text}</button>`;
const akce = (ne, ano) => `<div class="akce vpravo">${ne.replace('</button>', '<kbd>1</kbd></button>').replace('</a>', '<kbd>1</kbd></a>')}${ano.replace('</button>', '<kbd>2</kbd></button>').replace('</a>', '<kbd>2</kbd></a>')}</div>`;
const velka = (ico, telo) => `<div class="uk-znak vlevo" aria-hidden="true"><span>${icon(ico, 120)}</span></div><div class="vec">${telo}</div>`;
const objOdkaz = cislo => { const c = String(cislo || '').replace(/\D/g, ''); return c ? `<a class="link" href="#/objednavky/${c}">Otevřít objednávku ${esc(cislo)}</a>` : ''; };
const zpet = '<button type="button" class="tl ne" data-act="pr-jinak">Zpět</button>';

const UKOL = {
  portret: (u, jinak) => VD.ukol(u.order, jinak)?.html || '',
  zprava(u, jinak) {
    const k = zpravaUkol(u.c.last.id, peek('inbox') || [], jinak);
    if (k.nic) return k.nic === 'nacitam' ? '<div class="vec"><div class="skeleton sk-block"></div></div>' : velka('zprava', `<h2>Zprávu se nepodařilo načíst</h2><p class="slabe">Zkus to znovu, nebo ji otevři v seznamu zpráv.</p>`) + akce(`<a class="tl ne" href="#/inbox/${esc(u.c.last.id)}">Otevřít v seznamu</a>`, tl('ano', 'pr-znovu', '', 'Zkusit znovu'));
    return `${k.html}<div class="akce vpravo">${jinak ? `<div class="duvody">${k.jinak}</div>` : ''}<button type="button" class="tl ne" data-act="pr-jinak" data-k="pr-jinak" aria-expanded="${!!jinak}">${jinak ? 'Zpět' : 'Vyřešit jinak'}<kbd>1</kbd></button>${k.odeslat || `<a class="tl ano" href="#/inbox/${esc(u.c.last.id)}">Otevřít konverzaci<kbd>2</kbd></a>`}</div>`;
  },
  hori(u) {
    const { mail: m, urg: g, key } = u.hori, tags = data.horiTags ? use('hori-tags', () => data.horiTags()).data : null, c = tags?.[key]?.reply ? claudeParts(tags[key].reply) : null, bezi = horiBezi()[key];
    if (bezi) horiHlidej();
    const claude = c ? `<div class="prani"><small>Návrh od Clauda</small><b>${esc(c.todo)}</b>${c.why ? `<p>${esc(c.why)}</p>` : ''}${c.reply ? `<div class="vd-text" tabindex="0">${esc(c.reply)}</div>` : ''}</div>`
      : bezi ? `<div class="hori-run" role="status"><span>Claude píše návrh…</span><span class="hori-bar"><i data-busy="${esc(key)}"></i></span></div>`
        : WRITES && data.horiRun && tags ? `<p>${tl('ne maly', 'hori-ask', key, icon('spark', 18) + 'Ať to navrhne Claude')}</p>` : '';
    if (m) return velka('hori', `<div><h2${String(m.todo || '').length > 80 ? ' class="dlouhy"' : ''}>${esc(m.todo)}</h2><p class="slabe">${[m.order_name, m.name || m.email, ago(Date.parse(m.at))].filter(Boolean).map(esc).join(' · ')}</p></div>
        ${m.summary ? `<div class="bub on">${esc(m.summary)}</div>` : ''}${claude}${horiMedia(m.id, m.order_name)}
        ${u.konv ? '' : '<p class="slabe">Na mail už nikdo nečeká. Když je to vyřešené, odškrtni to.</p>'}`)
      + akce(u.konv ? tl('ne', 'hori-mail-done', m.id, 'Vyřešeno') : `<a class="tl ne" href="#/inbox/${esc(m.id)}">Otevřít mail</a>`, u.konv ? tl('ano', 'pr-na', 'z:' + u.konv.key, 'Odpovědět') : tl('ano', 'hori-mail-done', m.id, 'Vyřešeno'));
    const cislo = /^GLS/.test(g.order_name) ? '' : g.order_name, sled = g.gls_number ? sledovani({ numbers: [g.gls_number], country: /^\D*SK/.test(g.country || '') ? 'SK' : 'CZ' }) : '';
    return velka('hori', `<div><h2${String(g.note || '').length > 80 ? ' class="dlouhy"' : ''}>${esc(g.note || 'Urgentní objednávka ' + cislo)}</h2><p class="slabe">${[cislo, g.gls_number && 'balík ' + g.gls_number, g.created_at && 'zapsáno ' + ago(Date.parse(g.created_at))].filter(Boolean).map(esc).join(' · ')}</p></div>
        ${claude}${horiMedia(null, cislo)}
        <label class="uk-pole"><span>Poznámka pro tým</span><textarea class="input hori-note" rows="2" data-change="hori-note" data-arg="${esc(g.id)}" data-k="hori-note-${esc(g.id)}" maxlength="2000">${esc((ui.f.horiNotes || {})[g.id] ?? g.note)}</textarea></label>
        ${sled ? `<p><a class="link" href="${esc(sled)}" target="_blank" rel="noopener">Podívat se, co hlásí GLS</a></p>` : ''}`)
      + akce(cislo ? `<a class="tl ne" href="#/objednavky/${esc(cislo.replace(/\D/g, ''))}">Otevřít objednávku</a>` : tl('ne', 'pr-zitra', '', 'Nechat na zítra'), tl('ano', 'hori-done', g.id, 'Vyřešeno'));
  },
  penize: ({ r }) => velka('coins', `<div><h2>${esc(r.cislo || '#' + r.id)}: ${r.storno ? 'zrušená v Shopify' : 'peníze jsou vrácené'}. Co s ${r.n === 1 ? 'portrétem' : 'portréty'}?</h2>
      <p class="slabe">${count(r.n, 'portrét čeká', 'portréty čekají', 'portrétů čeká')}, dokud se nerozhodne.</p></div><p>${r.storno ? 'Tisknout už se nemá. Stornováním zmizí z výroby.' : 'Když jsi vracel jen část peněz, může výroba pokračovat.'}</p>${objOdkaz(r.cislo)}`)
    + akce(r.storno ? tl('ne', 'pr-zitra', '', 'Nechat na zítra') : tl('ne', 'refund-continue', r.id, 'Pokračovat ve výrobě', `data-name="${esc(r.cislo || '')}"`), tl('ano', 'refund-cancel', r.id, 'Netisknout, stornovat', `data-name="${esc(r.cislo || '')}"`)),
  adresa: ({ t }, jinak) => velka('adresa', `<div><h2>${esc(t.cislo)}: nová adresa ještě není na balíku</h2><p class="slabe">Napiš tiskárně a potvrď, až odpoví. Zprávu máš připravenou.</p></div>${kdeZbyva(t)}
      <p>${tl('maly', 'adr-copy', t.id, icon('link', 18) + 'Zkopírovat zprávu')}</p>${objOdkaz(t.cislo)}`)
    + (jinak ? `<div class="akce vpravo">${zpet}</div>` : akce(tl('ne', 'adr-done', t.id, 'Změnit nejde', 'data-v="nejde"'), tl('ano', 'adr-done', t.id, 'Změna potvrzena', 'data-v="potvrzeno"'))),
  zasilka({ x, p }) {
    const s = sledovani(x), busy = (ui.f.gls || {}).busy;
    return velka('truck', `<div><h2>${esc(p.proc)}</h2><p class="slabe">${[x.name, x.customer, x.city].filter(Boolean).map(esc).join(', ')}</p></div>
      <p>${esc(p.delat)}</p>${s ? `<p><a class="tl maly" href="${esc(s)}" target="_blank" rel="noopener">${icon('truck', 18)}Podívat se u GLS</a></p>` : ''}
      <form id="uk-gls" data-submit="urg-add" class="uk-pole"><input type="hidden" name="order" value="${esc(x.name)}"><input type="hidden" name="gls" value="${esc(x.numbers?.[0] || '')}"><input type="hidden" name="outcome" value="resime">
        <label><span>Co s tím uděláte?</span><textarea class="input" name="note" rows="2" maxlength="2000" data-k="uk-gls-note" data-input="pr-note">${esc((P.pozn ||= {})[x.id] ?? p.proc)}</textarea></label></form>${objOdkaz(x.name)}`)
      + akce(tl('ne', 'pr-zitra', '', 'Počkat den'), WRITES && data.urgentShip ? `<button class="tl ano" form="uk-gls" data-k="uk-gls-ok" ${busy ? 'disabled aria-busy="true"' : ''}>${busy ? 'Zapisuji…' : 'Řešíme, zapsat do Hoří'}</button>` : `<a class="tl ano" href="#/gls">Otevřít balíky</a>`);
  },
  tisk({ x }) {
    const a = tiskKReseni(x), k = a.kroky.map(([act, text], i) => tl(i ? 'ne' : 'ano', act, x.id, text, `data-name="${esc(x.name)}" ${a.deje ? 'disabled' : ''}`));
    return velka('printer', `<div><h2>${esc(x.name)}: ${esc(a.co)}</h2><p class="slabe">${esc([x.submitted_at ? 'posláno ' + dateShort(Date.parse(x.submitted_at)) : 'zařazeno ' + ago(Date.parse(x.created_at)), x.mge_order_id && 'u tiskárny ' + x.mge_order_id].filter(Boolean).join(', '))}</p></div>
      <p>${esc(a.delat)}</p>${x.error && !a.co.includes(x.error) ? `<p class="slabe small vd-text" tabindex="0">Záznam: ${esc(x.error)}</p>` : ''}${a.deje ? `<p role="status">${esc(a.deje)}</p>` : ''}${objOdkaz(x.name)}`)
      + akce(k[1] || tl('ne', 'pr-zitra', '', 'Nechat na zítra'), k[0] || '<a class="tl ano" href="#/tisk">Otevřít tisk</a>');
  },
  jine: ({ it }) => velka(it.ico, `<div><h2>${esc(it.title)}</h2>${it.sub ? `<p class="slabe">${esc(it.sub)}</p>` : ''}</div>${it.ask && !it.act ? `<p>${tl('maly', 'discuss', it.ask, icon('spark', 18) + 'Probrat s Tužkou')}</p>` : ''}`)
    + akce(tl('ne', 'pr-skryt', it.key, 'Skrýt', `title="Vrátí se, až se počet změní" data-sig="${esc(it.sig)}"`), it.act ? tl('ano', it.act, it.ask, 'Probrat s Tužkou') : `<a class="tl ano" href="${esc(it.go?.[0] || it.href)}">${esc(it.go?.[1] || 'Podívat se')}</a>`),
};

const postup = (n, z) => { const vse = n + z, moc = vse > 24;
  return `<div class="uk-postup" role="img" aria-label="Hotovo ${n} z ${vse}">${moc ? `<i class="cely"><b data-css="width:${Math.max(3, n / vse * 100).toFixed(1)}%"></b></i>` : Array.from({ length: vse }, (_, i) => `<i class="${i < n ? 'je' : i === n ? 'ted' : ''}"></i>`).join('')}</div>`; };
const hlava = (f, u) => `<div class="uk-nahore"><a class="uk-x" href="#/prace" aria-label="Zavřít práci">${icon('x', 26)}</a>${postup(P.hotovo, f.list.length)}
  ${u ? `<button type="button" class="uk-zitra" data-act="pr-zitra" data-k="pr-zitra-h" title="Vrátí se zítra ráno">Na zítra</button>` : ''}</div>`;

function konec(f) {
  const st = VD.available() ? VD.stavVarky() : null, obr = VD.available() ? VD.obrazky(6) : [], chyba = f.chyby.length;
  return `<div class="ukol konec novy" data-el="prace-hotovo">${obr.length ? `<div class="vejir" aria-hidden="true">${obr.map((u, i) => `<img src="${esc(u)}" alt="" data-css="--i:${(i - (obr.length - 1) / 2).toFixed(1)}">`).join('')}</div>` : ''}
    <div><h1>${chyba ? 'Něco se nenačetlo.' : 'Hotovo pro dnešek.'}</h1>
      <p class="slabe">${[chyba && `Chybí: ${f.chyby.map(c => esc(c.co)).join(', ')}.`, P.hotovo && `Vyřízeno: ${count(P.hotovo, 'věc', 'věci', 'věcí')}.`, st?.samy && st.auto && `Do tisku odejde ${st.samy === 1 ? 'sama' : 'samo'} ${count(st.samy, 'objednávka', 'objednávky', 'objednávek')}.`, f.odlozeno && `${count(f.odlozeno, 'věc počká', 'věci počkají', 'věcí počká')} do zítra.`].filter(Boolean).join(' ')}</p></div>
    <div class="uk-konec-akce">${chyba ? tl('ano', 'pr-znovu', '', 'Zkusit znovu') : ''}${f.odlozeno ? tl('ne', 'pr-vratit', '', 'Udělat i odložené') : ''}<a class="tl" href="#/prace">Zavřít</a></div></div>`;
}
// Úkol zmizel, aniž by na něj člověk sáhl: neukázat mu rovnou jiný, mohl by ťuknout na tlačítko, které patří k tomu novému.
const mezitim = () => `<div class="ukol konec novy" data-el="prace-mezitim"><div class="uk-znak"><span>${icon('check', 96)}</span></div><div><h2>Tohle už vyřídil někdo jiný.</h2><p class="slabe">Nic dalšího s tím není potřeba.</p></div><div class="uk-konec-akce">${tl('ano', 'pr-dal', '', 'Další')}</div></div>`;

const jedeme = r => !!r.params[0];
let kresleno = null; // poslední vykreslený stav pro after()
export default {
  title: () => 'Práce',
  jeUkol: r => LIVE && jedeme(r),
  pole: ({ r }) => (LIVE && jedeme(r) ? (P.klic && P.druh ? POLE[P.druh] || P.druh : P.konec ? 'tisk' : 'start') : 'start'),
  render({ r }) {
    if (!LIVE) return `<div class="uk-start"><div class="uk-uvod"><h1>${greet(new Date().getHours())}.</h1><p class="slabe">Ukázková data nemají frontu práce, otevři jeden ze seznamů.</p><nav class="uk-seznamy">${[['inbox', 'Zprávy'], ['varka', 'Kontrola'], ['tisk', 'Tisk'], ['gls', 'Balíky'], ['dnes', 'Přehled dne']].map(([h, l]) => `<a class="tl ne maly" href="#/${h}">${l}</a>`).join('')}</nav></div></div>`;
    const f = fronta(true), cesta = r.params.join('/');
    if (cesta !== P.cesta) { P.cesta = cesta; P.klic = null; P.jinak = ''; if (!cesta) P.konec = false; }
    if (!jedeme(r)) { kresleno = null; return uvod(f); }
    let u = f.list.find(x => x.klic === P.klic);
    if (!u && P.klic) {
      if (Date.now() - (P.moje[P.klic] || 0) > 10 * 60e3) { kresleno = 'mezitim'; return `<div class="uk">${hlava(f)}${mezitim()}</div>`; }
      if (!P.odlozil) P.hotovo++; P.odlozil = false; P.predtim = P.druh; P.klic = null; P.jinak = '';
    }
    if (!u && f.nacitam.length && Date.now() - (P.cekam ||= Date.now()) < 4000) { // chvilku počkat na všechno, ať se začne tím nejdůležitějším, ne tím, co se načetlo první
      clearTimeout(P.cas); P.cas = setTimeout(() => set({}), 4100); kresleno = null;
      return `<div class="uk">${hlava(f)}<div class="ukol konec"><p class="slabe" role="status">Připravuji, co je potřeba…</p></div></div>`;
    }
    P.cekam = 0;
    if (!u) { // další na řadě: portrét podle Kontroly (vzetí zpět vrací k němu), jinak první; od čeho člověk začal, to se dodělá první
      const [chce, id] = r.params, muj = P.nabidka || (id && `z:${id}`);
      u = f.list.find(x => x.klic === muj) || (chce !== 'jede' && f.list.find(x => x.druh === chce)) || f.list[0];
      if (u?.druh === 'portret') u = f.list.find(x => x.druh === 'portret' && x.order === VD.otevrena()) || u;
      P.nabidka = null;
      if (!u) {
        if (f.nacitam.length) { kresleno = null; return `<div class="uk">${hlava(f)}<div class="ukol konec"><div class="skeleton sk-block"></div><p class="slabe" role="status">Načítám: ${f.nacitam.map(esc).join(', ')}…</p></div></div>`; }
        P.konec = true; kresleno = 'konec'; return `<div class="uk">${hlava(f)}${konec(f)}</div>`;
      }
      P.klic = u.klic; P.druh = u.druh; P.od = performance.now(); P.konec = false; P.jinak = ''; P.nove = true;
    } else if (u.druh === 'portret' && VD.otevrena() && VD.otevrena() !== u.order) { // „Vzít zpět“ nebo rozhodnutí v Kontrole přepnulo portrét
      const v = f.list.find(x => x.druh === 'portret' && x.order === VD.otevrena()); if (v) { u = v; P.klic = v.klic; P.od = performance.now(); P.nove = true; }
    }
    const nove = P.nove; P.nove = false; kresleno = u.klic; P.ukol = u;
    const chyba = f.chyby.length ? `<p class="uk-pozor uk-pruh" role="alert">${icon('alert', 18)}<span>Nenačetlo se: ${f.chyby.map(c => esc(c.co)).join(', ')}. <button type="button" class="link" data-act="pr-znovu">Zkusit znovu</button></span></p>` : '';
    return `<div class="uk">${hlava(f, u)}${chyba}<div class="ukol siroky t-${u.druh}${nove ? ' novy' : ''}${P.jinak ? ' s-jinak' : ''}" data-el="ukol-${u.druh}" data-ukol="${esc(u.klic)}">${UKOL[u.druh](u, !!P.jinak)}</div></div>`;
  },
  after(ctx) {
    const el = document.querySelector('.ukol[data-ukol]'); if (!el) return;
    if (P.druh === 'portret') VD.after();
    if (P.druh === 'zprava') { const box = el.querySelector('.uk-okno'); if (box) { naDopis(box); if (!box.dataset.hlida) { box.dataset.hlida = '1'; box.addEventListener('scroll', () => naDopis(box), { passive: true }); } } }
    // Nový úkol: čtečka obrazovky i klávesnice začínají na jeho nadpisu, ne na tlačítku předchozího.
    if (P.fokus !== kresleno) { P.fokus = kresleno; const h = el.querySelector('h2'); if (h && !document.activeElement?.matches('input,textarea,[contenteditable]')) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
    // Příští zprávu načíst předem, ať je po odeslání hned vidět.
    void ctx;
  },
  shared: [],
  act: {
    ...dnes.act, ...adresaAct, ...gls.act, ...tisk.act, ...inbox.act, ...VD.act,
    'pr-dal': () => { P.klic = null; P.jinak = ''; set({}); },
    'pr-jinak': () => { P.jinak = P.jinak ? '' : P.klic; set({}); },
    'pr-na': el => { P.nabidka = el.dataset.arg; P.klic = null; set({}); },
    'pr-zitra': () => { const u = P.ukol; if (!u || u.klic !== P.klic) return; odloz(u); set({}); },
    'pr-vratit': () => { ulozOdlozene({}); set({}); if (location.hash !== '#/prace') P.konec = false; },
    'pr-znovu': () => { for (const k of ['overview', 'inbox', 'gls', 'gls-mails', 'gls-urgent', 'addr-todos', 'mge-overview', 'message:']) reload(k); if (VD.available()) VD.act['vd-reload'](); },
    'pr-skryt': el => { P.moje[P.klic] = Date.now(); dnes.act['todo-ignore'](el); },
  },
  input: { ...VD.input, ...inbox.input, 'pr-note': el => { const x = P.ukol?.x; if (x) (P.pozn ||= {})[x.id] = el.value; } },
  keys(e) {
    if (!jedeme({ params: location.hash.split('/').slice(2) })) return;
    if (P.druh === 'portret' && VD.vraci()) return VD.keys(e);
    if (e.key === '1' || e.key === '2') { const b = [...document.querySelectorAll('.ukol .akce .tl, .ukol .akce .vd-acts2 .btn')], i = P.druh === 'portret' ? b.find(x => x.dataset.act === (e.key === '1' ? 'vd-back' : 'vd-ok')) : b[b.length - 3 + Number(e.key)]; if (i && !i.disabled) { e.preventDefault(); i.click(); } return; }
    if (P.druh === 'portret') VD.keys(e);
  },
  escape() {
    if (P.druh === 'portret' && VD.escape()) return true;
    if (P.jinak) { P.jinak = ''; set({}); return true; }
    if (location.hash.length > 8) { location.hash = '#/prace'; return true; }
    return false;
  },
};

// ---------- pojistky ----------
// Co člověk v úkolu zmáčkl, je jeho práce: až úkol zmizí, jde se rovnou dál. Jinak se ukáže, že to vyřídil někdo jiný.
const NEROZHODUJE = /^(pr-|vd-(zoom|pick|note|tz|before|retry|wish|mail)|hori-(ask|zoom|note)|in-(light|copy|tz|vic|reload)|palette)/;
document.addEventListener('click', e => {
  const el = e.target.closest?.('.ukol[data-ukol] .akce :is(button,a), .ukol[data-ukol] [data-act]'); if (!el) return;
  // Druhé ťuknutí dvojkliku by padlo na tlačítko dalšího úkolu, který mezitím naskočil.
  if (el.closest('.akce') && performance.now() - P.od < 450) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (!NEROZHODUJE.test(el.dataset.act || '')) P.moje[P.klic] = Date.now();
}, true);
addEventListener('nk:vyrizeno', e => { P.moje['z:' + e.detail] = Date.now(); });
// Zapsaný balík se objeví v Hoří hned po zápisu: dnes už ho neukazovat, vrátí se ráno.
document.addEventListener('submit', e => { if (e.target.id === 'uk-gls') { const u = P.ukol; if (u) { P.moje[u.klic] = Date.now(); P.zapsano = u.x.name; } } }, true);
