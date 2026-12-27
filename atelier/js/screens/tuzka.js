// Tužka: talk about production and support over live data. The model only reads (through the data layer);
// anything that would change production comes back as "Návrh kroku", which Jakub copies into the project thread.
import { ui, set, toast } from '../ui.js';
import { esc, NB } from '../format.js';
import { osoba } from '../ucet.js';
import { icon } from '../icons.js';
import { artInbox } from '../art.js';
import { chat, chats, current, select, closeChat, reopenChat, lastClosed, available, send, retry, giveUp, reset, execute, restore, uzZalozeno } from '../tuzka.js';
import { use } from '../remote.js';
import { STAV, MATERIAL } from '../live.js';
import { confirm, refresh } from '../ui.js';
import { WRITES } from '../config.js';
import { mode, data } from '../data/index.js';
import { dopad } from '../adresa-stav.js';

export const KROK = { qc_approve: 'Schválit portrét do tisku', qc_reject: 'Vrátit portrét k úpravě', support_approve: 'Schválit a odeslat odpověď zákazníkovi',
  poslat_zpet: 'Poslat portrét zpět do výroby s komentářem', uvolnit_hold: 'Uvolnit pozastavení objednávky', zastavit_auto: 'Zastavit automatické odeslání do tisku',
  gls_priradit: 'Přiřadit GLS číslo k objednávce', mail_vyresit: 'Vyřešit mail do tiskárny', zmena_adresy: 'Zapsat novou adresu u nás a v Shopify', zmena_velikosti: 'Změnit velikost plátna',
  nahradit_prilohou: 'Nahradit portrét obrázkem z mailu', vymenit_portret: 'Vyměnit portrét za jiný z galerie', naucit: 'Naučit Tužku', nova_objednavka: 'Založit novou objednávku' };
export const DANGER = new Set(['qc_reject', 'poslat_zpet', 'zastavit_auto']);
// Naučeno (Jakub 18. 12.): rules the team taught Tužka, from the chat ("zapamatuj si…" → Naučit Tužku) or typed here.
const L = { open: false, list: null, err: '', draft: '', busy: false, all: false, loading: false, sel: '' };
async function loadLessons() {
  if (!data.tuzkaLessons) { L.list = []; return; }
  if (L.loading) return; L.loading = true;
  try { L.list = await data.tuzkaLessons(); L.err = ''; } catch (e) { L.err = 'Pravidla se nenačetla. ' + (e?.message || ''); }
  L.loading = false; refresh();
}
function lessonsPanel() {
  if (!L.open) return '';
  if (L.list === null) { if (!L.err) loadLessons(); return `<section class="card tz-learn" data-el="nauceno">${L.err ? `<p class="small txt-bad">${esc(L.err)}</p><button type="button" class="btn btn-sm" data-act="tz-learn-again">${icon('refresh', 16)}Načíst znovu</button>` : '<p class="muted">Načítám…</p>'}</section>`; }
  const on = L.list.filter(l => l.aktivni), off = L.list.filter(l => !l.aktivni), rows = L.all ? [...on, ...off] : on;
  return `<section class="card tz-learn" data-el="nauceno">
    <div class="row"><h3 class="grow">Naučeno</h3><span class="muted small">${on.length} ${on.length > 0 && on.length < 5 ? 'aktivní' : 'aktivních'} · platí pro chat i koncepty odpovědí</span></div>
    <p class="muted small">Tužku naučíte i v rozhovoru: napište „zapamatuj si, že…“ a potvrďte krok Naučit Tužku.</p>
    <form class="tz-learn-add" data-submit="tz-learn-add">
      <label class="sr" for="tz-learn-q">Nové pravidlo</label>
      <textarea class="textarea" id="tz-learn-q" data-k="tz-learn-q" data-input="tz-learn-draft" data-ctrl-enter rows="2" maxlength="500" placeholder="Např. Na poděkování odpovídej jen díkem, bez stavu dalších objednávek." ${L.busy ? 'disabled' : ''}>${esc(L.draft)}</textarea>
      <div class="row"><span class="grow"></span><button class="btn btn-primary btn-sm" ${L.busy ? 'disabled' : ''}>${icon('plus', 16)}Naučit</button></div>
    </form>
    ${L.err ? `<p class="small txt-bad">${esc(L.err)}</p>` : ''}
    ${rows.length ? `<ul class="tz-rules">${rows.map(l => `<li class="${l.aktivni ? '' : 'is-off'}"><p>${esc(l.text)}</p>
      <div class="row small muted"><span class="grow">${l.kdo ? osoba(l.kdo) + ' · ' : ''}${esc(new Date(l.kdy).toLocaleDateString('cs-CZ'))}${l.zdroj === 'chat' ? ' · z chatu' : ''}${l.aktivni ? '' : ' · vypnuto'}</span>
      <button type="button" class="btn btn-sm btn-quiet" data-act="tz-learn-toggle" data-arg="${esc(l.id)}" ${L.sel === l.id ? 'disabled aria-busy="true"' : ''}>${l.aktivni ? 'Vypnout' : 'Zapnout'}</button></div></li>`).join('')}</ul>` : '<p class="muted small">Zatím nic. První pravidlo napište výše.</p>'}
    ${off.length ? `<button type="button" class="link small" data-act="tz-learn-all">${L.all ? 'Skrýt vypnutá' : `Ukázat vypnutá (${off.length})`}</button>` : ''}
  </section>`;
}
const IDEAS = ['Co dnes hoří nejvíc?', 'Které objednávky čekají na číslo GLS nejdéle?', 'Projdi se mnou odpovědi čekající na schválení.', 'U kterých zásilek vázne doručení?'];

// Text odpovědi: odkazy, tučné, odrážky a řádky. Nikdy se nekrátí, dlouhý se v okně posouvá (Jakub 23. 12.).
export const rich = s => esc(s).replace(/\[([^\]\n]+)\]\((https:\/\/[^\s)"<]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[ \t]*[-*•][ \t]+/gm, '• ').replace(/\n/g, '<br>');
// Co se opravdu zapíše. Popis píše Tužka, tohle se čte z hodnot, které jdou do databáze, a z živé objednávky: když se rozejdou, krok nejde spustit.
const VELIKOST = { '20x30': '20 × 30 cm', '30x20': '20 × 30 cm', '40x60': '40 × 60 cm', '60x40': '40 × 60 cm', '60x80': '60 × 80 cm', '80x60': '60 × 80 cm', '60x90': '60 × 90 cm', '90x60': '60 × 90 cm', '90x135': '90 × 135 cm', '135x90': '90 × 135 cm' };
const vel = x => (VELIKOST[String(x || '').replace(/\s/g, '')] || String(x || '')).replace(/ /g, NB);
const MAIL = { cancel: 'Zrušit mail do tiskárny', confirm_sent: 'Označit mail do tiskárny jako odeslaný', requeue: 'Poslat mail do tiskárny ZNOVU' };
const nazev = p => (p.typ === 'mail_vyresit' && MAIL[p.akce]) || KROK[p.typ] || p.typ;
const cislo = x => String(x || '').replace(/\D/g, '');
const hash = x => (cislo(x) ? '#' + cislo(x) : '');
const objLink = x => (cislo(x) ? `<a class="link" href="#/objednavky/${cislo(x)}">${hash(x)}</a>` : esc(x || ''));
const nebezpecny = p => DANGER.has(p.typ) || (p.typ === 'mail_vyresit' && p.akce === 'requeue');
const polozky = () => (data.items ? use('tz-polozky2', async () => Object.fromEntries((await data.items()).map(i => [i.id, { objednavka: String(i.shopify_order_id || ''), jmeno: i.customer_name || '', mail: i.buyer_email || i.email || '', cislo: i.order_name, kod: i.code, styl: i.style, rozmer: i.size, material: i.material, rev: i.revision, stav: i.production, thumb: i.thumb }]))) : null);
const polozka = p => (p.polozka ? polozky()?.data?.[p.polozka] || null : null);
const zObjednavky = f => Object.values(polozky()?.data || {}).find(f) || null;
// Kroky pro celou objednávku nenesou portrét: do databáze jde její id (u GLS číslo), v okně stojí číslo od Tužky. Obojí musí sedět.
const CELA = new Set(['uvolnit_hold', 'zastavit_auto', 'gls_priradit']);
const cil = p => (p.typ === 'gls_priradit' && cislo(p.cislo_cil) ? zObjednavky(x => cislo(x.cislo) === cislo(p.cislo_cil)) || { cislo: p.cislo_cil, neznama: true }
  : cislo(p.objednavka_id) ? zObjednavky(x => cislo(x.objednavka) === cislo(p.objednavka_id)) : null);
function neovereno(p) { // data nejsou: krok se neblokuje, jen se to řekne
  if (!CELA.has(p.typ) || p.state === 'done') return '';
  const c = cil(p); if (c && !c.neznama) return '';
  return data.items && polozky().status === 'loading' ? 'Ověřuji číslo objednávky…' : 'Číslo objednávky se nepodařilo ověřit. Než krok provedete, zkontrolujte ho.';
}
// Komu mail opravdu odejde: krok nese jen id konceptu, proto se najde zpráva, ke které koncept patří.
const KOMU = new Map();
addEventListener('nk:signout', () => KOMU.clear());
function komu(p) {
  const hit = KOMU.get(p.koncept); if (hit && (hit.busy || !hit.chyba || Date.now() - hit.at < 30e3)) return hit;
  const e = { busy: true, at: Date.now() }; KOMU.set(p.koncept, e);
  (async () => {
    const n = cislo(p.cislo), rad = m => (n && cislo(m.objednavka) === n ? 0 : 2) + (m.stav === 'awaiting_approval' ? 0 : 1);
    const rows = (await data.inbox()).filter(m => m.koncept && m.koncept.stav !== 'sent').sort((a, b) => rad(a) - rad(b)).slice(0, 6);
    for (const m of rows) { const z = await data.message(m.id); if (z.koncepty?.some(k => k.id === p.koncept)) { e.jmeno = z.od || ''; e.mail = z.email || ''; return; } }
  })().catch(() => { e.chyba = true; }).finally(() => { e.busy = false; e.at = Date.now(); refresh(); });
  return e;
}
function prijemce(p) {
  if (!p.koncept || !data.inbox || !data.message) return '';
  const k = komu(p); if (k.busy) return 'zjišťuji…';
  if (k.mail) return [k.jmeno, k.mail].filter(Boolean).map(esc).join('<br>');
  const o = cislo(p.cislo) && zObjednavky(x => cislo(x.cislo) === cislo(p.cislo));
  return `Nepodařilo se ověřit, zkontrolujte ho ve Zprávách.${o ? ` Zákazník objednávky: ${[o.jmeno, o.mail].filter(Boolean).map(esc).join(', ')}` : ''}`;
}
// Důvod, proč krok nejde spustit (nebo '').
function brani(p) {
  const kam = cil(p), it = polozka(p);
  if (cislo(p.cislo) && kam && cislo(kam.cislo) && cislo(p.cislo) !== cislo(kam.cislo)) return `Krok by se provedl u objednávky ${hash(kam.cislo)}, ne u ${hash(p.cislo)}. Nejde provést, zeptejte se Tužky znovu.`;
  if (uzZalozeno(p)) return 'Tahle objednávka už se z rozhovoru založila. Podruhé ji založit nejde.';
  if (!it) return '';
  if (cislo(p.objednavka_id) && cislo(it.objednavka) && cislo(it.objednavka) !== cislo(p.objednavka_id)) return 'Portrét a objednávka v kroku k sobě nepatří. Nejde provést, zeptejte se Tužky znovu.';
  if (cislo(p.cislo) && cislo(it.cislo) && cislo(p.cislo) !== cislo(it.cislo)) return `Portrét patří k objednávce ${hash(it.cislo)}, ne k ${hash(p.cislo)}. Krok nejde provést, zeptejte se Tužky znovu.`;
  if (p.typ === 'zmena_velikosti' && vel(p.velikost) === vel(it.rozmer)) return `Portrét už má velikost ${vel(it.rozmer)}, není co měnit.`;
  if (p.revize != null && it.rev > Number(p.revize)) return 'Portrét se od té doby změnil. Zeptejte se Tužky znovu.';
  return '';
}
function fakta(p) {
  const it = polozka(p), a = p.adresa, out = [], add = (k, v) => { if (v) out.push([k, v]); };
  const hotovo = p.state === 'done'; // po provedení už živá objednávka ukazuje nový stav, ne ten z návrhu
  if (CELA.has(p.typ) && !hotovo) { const c = cil(p); if (c?.jmeno) add('Objednávka', `${objLink(c.cislo)} · ${esc(c.jmeno)}`); }
  if (p.typ === 'support_approve' && !hotovo) add('Příjemce', prijemce(p));
  if (it) add('Portrét', [it.kod, it.styl, !hotovo && `${MATERIAL[it.material] || ''} ${vel(it.rozmer)}`.trim(), !hotovo && STAV[it.stav]?.[0]].filter(Boolean).map(esc).join(' · '));
  else if (p.kod || (p.polozka && !hotovo && data.items)) { const r = p.polozka && data.items ? polozky() : null;
    add('Portrét', [esc(p.kod || ''), hotovo || !r ? '' : r.data ? 'není mezi živými objednávkami, ověřte ho' : r.status === 'error' ? 'nepodařilo se načíst, ověřte ho v objednávce' : 'načítám…'].filter(Boolean).join(' · ')); }
  if (p.velikost) add('Velikost', `${(!hotovo && it?.rozmer) || p.puvodni ? esc(vel((!hotovo && it?.rozmer) || p.puvodni)) + ' → ' : ''}<b>${esc(vel(p.velikost))}</b>`);
  if (p.doplatek) add('Doplatek', esc(p.doplatek) + ' Kč');
  if (p.obrazek) add('Nový portrét', esc([p.obrazek_cislo ? 'č. ' + p.obrazek_cislo : String(p.obrazek).slice(0, 8), p.obrazek_styl].filter(Boolean).join(' · ')));
  if (p.priloha_nazev) add('Obrázek z mailu', esc(p.priloha_nazev));
  if (p.typ === 'nova_objednavka') { add('Portréty', esc((p.portrety || []).join(', '))); add('Nové', (p.nove || []).map(x => esc(`${String(x.obrazek || '').slice(0, 8)} ${vel(x.velikost)}`)).join(', ')); }
  if (p.cislo_cil) add('K objednávce', objLink(p.cislo_cil));
  if (a) add('Nová adresa', [a.name, a.company, a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(' '), a.country_code, a.phone && 'tel. ' + a.phone].filter(Boolean).map(esc).join('<br>'));
  if (p.duvod) add(p.typ === 'poslat_zpet' ? 'Komentář' : 'Důvod', esc(p.duvod));
  if (p.komentar) add('Komentář', esc(p.komentar));
  if (p.predmet) add('Předmět', esc(p.predmet));
  return out.length ? `<dl class="tz-fakta">${out.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '';
}
const NASLEDEK = { qc_approve: 'Po schválení může portrét odejít do tisku.', qc_reject: 'Portrét do tisku nepůjde, dokud ho někdo neopraví.', support_approve: 'Mail odejde zákazníkovi.', poslat_zpet: 'Spustí jednu placenou AI úpravu originálu. Nový soubor se pak vrátí ke kontrole.',
  zmena_velikosti: 'Změní se jen velikost pro tisk, platba zůstává.', naucit: 'Platí hned pro chat i pro koncepty odpovědí zákazníkům. Vypnout jde kdykoli v sekci Naučeno.' };
const dopisText = p => (p.typ === 'support_approve' && p.text ? `<div class="vd-text small tz-mail" tabindex="0" aria-label="Text odpovědi">${esc(p.text).replace(/\n/g, '<br>')}</div>` : p.typ === 'naucit' ? `<p class="tz-rule">„${esc(p.text)}“</p>` : '');
function krokHtml(p, i, k) {
  const it = polozka(p), stop = p.state === 'done' ? '' : brani(p), th = it?.thumb && data.signed ? use('sig:' + it.thumb, () => data.signed(it.thumb)).data : null;
  return `<div class="step tz-krok${p.state === 'done' ? ' is-done' : ''}" data-el="navrh-kroku"><div class="tz-krok-t"><div class="grow"><b>${esc(nazev(p))}</b>${p.cislo ? ` · ${objLink(p.cislo)}` : ''}${p.popis ? `<p>${rich(p.popis)}</p>` : ''}</div>${th ? `<img class="tz-step-th" src="${esc(th)}" alt="" decoding="async">` : ''}</div>
      ${fakta(p)}${p.typ === 'support_approve' ? `<details><summary class="small">Text odpovědi</summary>${dopisText(p)}</details>` : dopisText(p)}
      ${p.typ === 'zmena_adresy' ? dopad(p.cislo, { done: p.state === 'done', zbyva: p.zbyva }) : ''}
      ${p.beze_zmeny && p.typ === 'nova_objednavka' ? '<p class="small muted">Tahle objednávka už je založená, nic se nezměnilo.</p>' : ''}
      ${p.error ? `<p class="small txt-bad" role="alert">${esc(p.error)}</p>` : ''}${stop ? `<p class="small txt-bad">${esc(stop)}</p>` : neovereno(p) ? `<p class="small tz-neover">${esc(neovereno(p))}</p>` : ''}
      ${p.state === 'done' ? `<span class="badge ok">${p.beze_zmeny ? 'Už bylo hotové' : p.typ === 'zmena_adresy' ? 'Zapsáno' : 'Provedeno'}</span>`
        : !WRITES || stop ? '' : p.state === 'busy' ? `<button type="button" class="btn btn-primary" disabled aria-busy="true">Provádím…</button>${p.dlouho ? '<p class="small muted">Trvá to déle než obvykle. Krok neopakujte, výsledek se sem dopíše.</p>' : ''}`
        : `<button type="button" class="btn${p.nejiste ? '' : ' btn-primary'}" data-act="tz-run" data-arg="${current().id}:${i}:${k}" data-k="tz-run-${i}-${k}">${p.nejiste ? 'Zkusit znovu' : icon('check', 16) + 'Provést'}</button>`}</div>`;
}
function answer(m, i) {
  const at = m.text.search(/Návrh kroku:/i), main = at >= 0 ? m.text.slice(0, at).trim() : m.text, step = at >= 0 ? m.text.slice(at).trim() : '';
  return `<li class="msg tz"><div class="bubble">${linkObj(rich(main)) || '…'}${m.pending ? '<span class="typing" aria-label="Tužka píše"></span>' : ''}</div>
    ${step ? `<div class="step" data-el="navrh-kroku"><p>${rich(step)}</p><button type="button" class="btn btn-sm" data-act="tz-copy" data-arg="${i}">${icon('link', 16)}Zkopírovat pro vlákno</button></div>` : ''}
    ${(m.proposals || []).map((p, k) => krokHtml(p, i, k)).join('')}
    <div class="msg-meta">Tužka${m.pending ? ' píše…' : ''}</div></li>`;
}
// Číslo objednávky v odpovědi otevře její detail nad rozhovorem.
const linkObj = h => h.replace(/(^|[\s(>„])#(\d{4,5})\b(?![^<]*<\/a>)/g, '$1<a href="#/objednavky/$2">#$2</a>');
const line = (m, i, all) => m.role === 'user' ? `<li class="msg team"><div class="bubble">${esc(m.text).replace(/\n/g, '<br>')}</div></li>`
  : m.role === 'assistant' ? answer(m, i)
  : m.role === 'looked' ? `<li class="looked">${icon('eye', 16)}<span>Tužka se podívala: ${esc(m.text)}</span></li>`
  : `<li class="note warn tz-err">${icon('alert', 18)}<p>${esc(m.text)}</p>${m.q && i === all.length - 1 ? `<button type="button" class="btn btn-sm" data-act="tz-retry" data-k="tz-retry">Zeptat se znovu</button>` : ''}</li>`;
// Čekání: běžící čas a po půl minutě vysvětlení, ať je vidět, že se něco děje.
const cekaText = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 3 ? 'Tužka přemýšlí…' : `Tužka přemýšlí… ${s} s${s >= 30 ? '. Delší dotaz trvá i dvě minuty.' : ''}`; };
setInterval(() => { const el = document.querySelector('[data-tz-ceka]'); if (el && chat.busy) el.textContent = cekaText(Date.now() - chat.od); }, 1000);
// Na počítači odešle Enter jako v Chatu, Shift + Enter je nový řádek. Na telefonu Enter píše dál.
document.addEventListener('keydown', e => {
  if (e.target?.dataset?.k !== 'tz-q' || e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.isComposing || matchMedia('(pointer: coarse)').matches) return;
  e.preventDefault(); e.target.closest('form')?.requestSubmit();
});

// Potvrzení kroku nesmí proběhnout dvojím ťuknutím na „Provést“ ani podržením Enteru: okno se otevírá přímo pod prstem.
let oknoOd = 0;
const brzy = e => { if (Date.now() - oknoOd < 350 && document.querySelector('[data-el="potvrdit-krok"]') && e.target.closest?.('#layer')) { e.preventDefault(); e.stopImmediatePropagation(); } };
addEventListener('click', brzy, true);
addEventListener('keydown', e => { if (e.repeat && e.key === 'Enter' && e.target.closest?.('[data-el="potvrdit-krok"]')) e.preventDefault(); }, true);

const pin = { on: true, auto: false, od: 0 }; // od: po nové zprávě se chvíli dorovnává, protože údaje a obrázky kroku se načtou až po ní
for (const ev of ['touchmove', 'wheel']) addEventListener(ev, () => { pin.od = 0; }, { passive: true });
function stick(el, changed = true) {
  if (!pin.on) return;
  if (el.scrollHeight > el.clientHeight + 1) { const t = el.scrollHeight - el.clientHeight; if (Math.abs(el.scrollTop - t) > 1) { pin.auto = true; el.scrollTop = t; } }
  else if (changed || Date.now() - pin.od < 3000) { const card = el.closest('.tz-card'), r = card?.getBoundingClientRect(); const dole = matchMedia('(max-width: 760px)').matches ? 112 : 16; /* na telefonu nad kolečko menu */ if (r && r.bottom > innerHeight - dole) scrollTo({ top: scrollY + r.bottom - innerHeight + dole }); } // phone: the page scrolls, not the list
}

const vratit = () => (lastClosed() ? `<button type="button" class="chip tz-vratit" data-act="tz-reopen">${icon('undo', 14)}Vrátit zavřený</button>` : '');

// Obsah potvrzovacího okna. Údaje, které se načtou až po otevření (příjemce, číslo objednávky), se do něj doplní.
const okno = p => `${p.nejiste ? '<p class="txt-bad">Minule vypadlo spojení a krok už mohl projít. Pokračujte, jen když jste ověřili, že neprošel.</p>' : ''}${p.popis ? `<p>${esc(p.popis)}</p>` : ''}${brani(p) ? `<p class="txt-bad">${esc(brani(p))}</p>` : neovereno(p) ? `<p class="tz-neover">${esc(neovereno(p))}</p>` : ''}${fakta(p)}${dopisText(p)}${p.typ === 'zmena_adresy' ? dopad(p.cislo) : ''}<p class="muted small">${NASLEDEK[p.typ] ? NASLEDEK[p.typ] + ' ' : ''}${p.typ === 'naucit' ? '' : 'Provede se to doopravdy a vrátit to nejde.'}</p>`;

export default {
  title: () => 'Tužka',
  render() {
    if (ui.modal?.krok) ui.modal.body = okno(ui.modal.krok);
    restore(); const on = available(), log = chat.log;
    return `<div class="page tuzka">
      <header class="page-head"><div class="titles"><h1>Tužka</h1></div>
        <div class="actions">${data.tuzkaLessons ? `<button type="button" class="btn${L.open ? ' is-on' : ''}" data-act="tz-learn" aria-expanded="${L.open}">${icon('check', 18)}Naučeno${L.list ? `<span class="tz-n"> (${L.list.filter(l => l.aktivni).length})</span>` : ''}</button>` : ''}<button type="button" class="btn" data-act="tz-reset" ${log.length ? '' : 'disabled'}>${icon('plus', 18)}Nový rozhovor</button></div></header>
      ${chats.length > 1 || log.length ? `<div class="chips tz-chats" role="group" aria-label="Rozhovory">${chats.map(c => `<span class="chip tz-chat${c.id === current().id ? ' is-on' : ''}"><button type="button" class="link" aria-pressed="${c.id === current().id}" data-act="tz-pick" data-arg="${c.id}">${c.busy ? '<span class="typing" aria-label="píše"></span>' : ''}<span>${esc(c.title || 'Nový rozhovor')}</span></button>${c.busy || c.log.some(m => m.proposals?.some(p => p.state === 'busy')) ? '' : `<button type="button" class="btn btn-icon btn-quiet tz-x" data-act="tz-close" data-arg="${c.id}" aria-label="Zavřít rozhovor ${esc(c.title || '')}">${icon('x', 14)}</button>`}</span>`).join('')}${vratit()}</div>` : lastClosed() ? `<div class="chips tz-chats">${vratit()}</div>` : ''}
      ${on ? '' : `<div class="note warn">${icon('alert', 18)}<p><b>Tady Tužka neodpovídá.</b> ${mode === 'mock' ? 'V ukázkovém režimu nemá spojení s daty ani s modelem.' : 'Tady zatím není napojená.'}</p></div>`}
      ${lessonsPanel()}
      <section class="card tz-card" data-el="rozhovor">
        ${log.length ? `<ol class="msgs" data-scroll="tz" data-tz-n="${log.length}" aria-label="Rozhovor" aria-live="polite">${log.map(line).join('')}${chat.busy && log.at(-1)?.role !== 'assistant' ? `<li class="looked tz-ceka"><span class="typing"></span><span data-tz-ceka>Tužka přemýšlí…</span>${data.askServer ? '<button type="button" class="btn btn-sm btn-quiet" data-act="tz-stop">Nečekat</button>' : ''}</li>` : ''}</ol>`
          : `<div class="tz-empty">${artInbox()}<h3>Na co se chcete zeptat?</h3>
            <div class="chips">${IDEAS.map(q => `<button type="button" class="chip" data-act="tz-idea" data-arg="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`}
        <form class="composer" data-submit="tz-send" data-el="dotaz">
          <label class="sr" for="tz-q">Zpráva pro Tužku</label>
          <textarea class="textarea" id="tz-q" data-k="tz-q" data-input="tz-draft" data-ctrl-enter rows="2" placeholder="Napište, co řešíte…">${esc(chat.draft)}</textarea>
          <div class="row"><span class="grow muted small tz-hint">Enter odešle, Shift + Enter nový řádek</span>
            <button class="btn btn-primary" ${chat.busy ? 'disabled aria-busy="true"' : ''} data-k="tz-send">${icon('send', 18)}Zeptat se</button></div>
        </form>
      </section>
    </div>`;
  },
  // The conversation sticks to its newest line (Jakub 11. 12.): every new message, a growing answer, steps, the typing dots
  // and late-loading pictures keep it at the bottom, unless the person scrolled up to read something older.
  after() {
    const ce = document.querySelector('[data-tz-ceka]'); if (ce) ce.textContent = cekaText(Date.now() - chat.od);
    const el = document.querySelector('.tz-card .msgs'); if (!el) return;
    const k = current().id + ':' + el.dataset.tzN + ':' + (chat.log.at(-1)?.text?.length || 0) + ':' + el.childElementCount + ':' + (chat.busy ? 1 : 0);
    const changed = k !== this._k;
    if (changed) { if (this._k?.split(':')[1] !== k.split(':')[1] || this._k?.split(':')[0] !== k.split(':')[0]) pin.on = true; this._k = k; pin.od = Date.now(); }
    if (!el._pin) { el._pin = true; el.addEventListener('scroll', () => { if (!pin.auto) pin.on = el.scrollHeight - el.scrollTop - el.clientHeight < 80; pin.auto = false; }, { passive: true });
      el.addEventListener('load', () => stick(el, false), true); }
    stick(el, changed);
  },
  act: {
    'tz-send': () => { const t = chat.draft; send(t, current()); },
    'tz-idea': el => send(el.dataset.arg, current()),
    'tz-reset': () => reset(),
    'tz-stop': () => giveUp(),
    'tz-retry': () => retry(),
    'tz-reopen': () => reopenChat(),
    'tz-learn': () => { L.open = !L.open; if (L.open) { L.list = null; L.err = ''; } refresh(); },
    'tz-learn-again': () => { L.err = ''; refresh(); },
    'tz-learn-all': () => { L.all = !L.all; refresh(); },
    'tz-learn-add': async () => { const t = L.draft.trim(); if (L.busy) return; if (t.length < 3) { L.err = 'Pravidlo musí mít aspoň 3 znaky.'; refresh(); return; }
      L.busy = true; L.err = ''; refresh();
      try { await data.tuzkaLessonAdd(t); L.draft = ''; toast('Tužka se to naučila', { ico: 'check' }); await loadLessons(); }
      catch (e) { L.err = e?.message || 'Uložení se nepovedlo.'; }
      L.busy = false; refresh(); },
    'tz-learn-toggle': async el => { const l = (L.list || []).find(x => x.id === el.dataset.arg); if (!l || L.sel) return;
      if (l.aktivni && !(await confirm({ title: 'Vypnout pravidlo?', ok: 'Vypnout', body: `<p>„${esc(l.text)}“</p><p class="muted small">Tužka se jím přestane řídit. Zapnout ho jde znovu.</p>` }))) return;
      L.sel = l.id; refresh();
      try { await data.tuzkaLessonSet(l.id, !l.aktivni); await loadLessons(); } catch (e) { L.err = e?.message || 'Změna se nepovedla.'; }
      L.sel = ''; refresh(); },
    'tz-pick': el => select(Number(el.dataset.arg)),
    'tz-close': el => closeChat(Number(el.dataset.arg)),
    'tz-run': async el => { const [c, i, k] = el.dataset.arg.split(':').map(Number), p = chats.find(x => x.id === c)?.log[i]?.proposals?.[k]; if (!p || p.state !== 'new' || brani(p)) return;
      const jmeno = nazev(p) + (hash(p.cislo) ? ' · ' + hash(p.cislo) : '');
      oknoOd = Date.now();
      const ano = confirm({ title: jmeno + '?', ok: p.nejiste ? 'Ověřeno, zkusit znovu' : p.typ === 'support_approve' ? 'Odeslat mail' : 'Provést', tone: nebezpecny(p) ? 'danger' : 'primary', el: 'potvrdit-krok', body: okno(p) });
      if (ui.modal) ui.modal.krok = p;
      if (!(await ano)) return;
      if (p.state !== 'new' || brani(p)) return; // mezitím se provedl jinde nebo se portrét změnil
      if (p.typ === 'zmena_velikosti') p.puvodni = polozka(p)?.rozmer || p.puvodni;
      await execute(p); if (p.typ === 'naucit' && p.state === 'done') { L.list = null; loadLessons(); } },
    'tz-copy': async el => { const m = chat.log[Number(el.dataset.arg)]; if (!m) return; const at = m.text.search(/Návrh kroku:/i), text = `Tužka navrhuje (dotaz: ${m.q || ''}):\n${m.text.slice(Math.max(0, at))}`;
      try { await navigator.clipboard.writeText(text); toast('Návrh zkopírován, vložte ho do vlákna projektu', { ico: 'link' }); } catch { toast('Kopírování tu není povolené, označte text ručně', { tone: 'warn', ico: 'alert' }); } },
  },
  input: { 'tz-draft': el => { chat.draft = el.value; }, 'tz-learn-draft': el => { L.draft = el.value; } },
};
