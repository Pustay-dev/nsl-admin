// Inbox: customer mail the way Tužka sees it. Each incoming message has a status and, usually, a reply draft
// written by the bot. Read-only here: approving and sending stays in the current admin until writes are approved.
import { ui, set, empty, toast, confirm } from '../ui.js';
import { esc, norm, initials, count, NB, pct } from '../format.js';
import { osoba } from '../ucet.js';
import { icon, emojiIcon } from '../icons.js';
import { artInbox, artSearch } from '../art.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';
import { zprava, obnov, kept, keep, unkeep, keptNew, keepNew, unkeepNew, zbytek, zahodZbytek, textKlic, stejny, odeslane, hlaska, vypadek, vcas, odeslo, oznacVyrizene, jeVyrizene, konceptOdeslan } from '../zpravy-data.js';
import { WRITES } from '../config.js';
import { LIVE, OLD_ADMIN_URL } from '../config.js';
import { MSG, MSG_OPEN, msgBadge, DRAFT, KAT, AKCE, AKCE_STAV, tShort, STAV } from '../live.js';
// Amount of a support action: support_save_draft stores refunds as amount_czk.
const akceCastka = a => { const v = a.parametry?.amount_czk ?? a.parametry?.amount ?? a.parametry?.castka; return v != null && v !== '' ? ' ' + esc(String(v)) + NB + 'Kč' : ''; };
const PROD = Object.fromEntries(Object.entries(STAV).map(([k, v]) => [k, v[0]]));
import { KROK } from './tuzka.js';
import { dopad, varovani, adresaTodo, adresaAct, zbyvaText, poZmene } from '../adresa-stav.js';
import * as IB from '../inbox-hromadne.js';
import { editor, rich } from '../richtext.js';
import O, { detail as orderDetail, lightbox } from './objednavky.js';
import { detail as custDetail } from './zakaznici-live.js';
import * as PT from '../priloha-tisk.js';
import * as PM from '../portret-menu.js';
import * as PR from '../priradit.js';
import * as ZV from '../zavaznost.js';

const VIEWS = [['open', 'Nevyřízené'], ['answered', 'Odpovězené'], ['all', 'Vše']];
// Topic filter (Jakub 17. 12.): Tužka's tagger sorts every incoming mail; a conversation matches when any of its mails does.
const TAGS = [['', 'Vše'], ['angry', '😠 Naštvaní'], ['praise', '😊 Pochvaly'], ['thanks', '🙏 Děkovačky'], ['delay', '🚚 Doprava a zpoždění'], ['change', '✏️ Změny'],
  ['complaint', '⚠️ Reklamace'], ['refund', '💸 Storno a peníze'], ['question', '❓ Dotazy'], ['consent', '✅ Svolení k referenci']];
const tagHit = (m, k) => k === 'angry' ? m.nalada === 'angry' : k === 'consent' ? m.svoleni === 'yes' : k === 'delay' ? ['delay', 'shipping'].includes(m.tema) : m.tema === k;
const convTag = (c, k) => !k || c.msgs.some(m => tagHit(m, k));
// Our mailbox (Seznam webmail) searched for the customer's address: the newest mail of the conversation is on top.
const MAIL_SEARCH = 'https://email.seznam.cz/#search?q=';
// Clean, branded reply subject (Jakub 18. 12.): one "Re:", no forwarded junk, order number, our name at the end.
export function brandSubject(raw, order) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^((re|fw|fwd|aw|odp|vs|wg)\s*(\[\d+\])?\s*:\s*)+/i, '').replace(/^\[[^\]]{1,30}\]\s*/, '');
  s = s.replace(/\s*[–—|·-]?\s*nechsenakreslit\.cz\b/gi, '').replace(/^[\s–—|·-]+|[\s–—|·-]+$/g, '').trim();
  const num = String(order || '').replace(/[^0-9]/g, '');
  if (s.length < 3) s = num ? `Vaše objednávka #${num}` : 'Vaše zpráva';
  else if (num && !s.includes(num)) s += ` · #${num}`;
  return `Re: ${s.slice(0, 200)} | nechsenakreslit.cz`;
}
// List bubble: emoji of the conversation's topic (newest tagged message), angry wins.
const EMO = { praise: '😊', thanks: '🙏', delay: '🚚', shipping: '🚚', change: '✏️', complaint: '⚠️', refund: '💸', question: '❓', consent: '✅' };
const convEmoji = c => c.msgs.some(m => m.nalada === 'angry') ? ['😠', 'Naštvaný zákazník'] : (t => t ? [EMO[t] || '✉️', (TAGS.find(x => x[0] === (t === 'shipping' ? 'delay' : t)) || [, ''])[1].replace(/^\S+\s/, '')] : ['✉️', 'Bez tématu'])([...c.msgs].reverse().find(m => m.tema)?.tema);
const view = () => (ui.f.inbox === 'unread' ? (ui.f.inbox = 'open') : (ui.f.inbox ||= 'open'));
const br = s => esc(s).replace(/\n/g, '<br>');
const ed = () => (ui.f.inEdit ||= {}); // per draft: { subject, body, actions:Set }
const nw = () => (ui.f.inNew ||= {}); // per message: a new message written by hand or by Tužka
// Úprava konceptu: rozepsaný text z tohoto zařízení má přednost před textem ze serveru. Stejná pro konverzaci i hromadnou kontrolu.
export function uprava(k, m, c) {
  const e = ed()[k.id], u = e && !e.sending && !e.busy ? kept(k.id) : null;
  if (u && u.at > (e.at || 0)) { // text mezitím přepsalo jiné okno nebo dnešní admin: platí novější, ten zdejší jde vrátit
    if (u.body !== e.body) { if (e.body.trim() && e.body !== e.puvodni) e.prev = e.body; e.body = u.body; e.restored = u.body !== e.puvodni; }
    if (u.subject != null) e.subject = u.subject; if (u.files) e.files = [...u.files]; e.nejiste = u.nejiste || e.nejiste; e.at = u.at;
  }
  return ed()[k.id] ||= (v => { const zmena = v && v.body !== (k.text || ''); return { msg: m.id, puvodni: k.text || '', subject: v?.subject ?? brandSubject(k.predmet || m.predmet, m.objednavka || c?.objednavky?.[0]), body: v?.body ?? (k.text || ''), restored: !!zmena, actions: [], files: v?.files ? [...v.files] : [...(k.soubory_odpovedi || [])], nejiste: v?.nejiste || null, at: v?.at || 0 }; })(kept(k.id));
}
export const ulozUpravu = id => { const e = ed()[id]; if (e) keep(id, e); };
export const zapomenUpravu = id => { delete ed()[id]; unkeep(id); };
// Nevyplněné {{pole}} nesmí odejít zákazníkovi; {{kod_slevy}} doplňuje server, když je zaškrtnutá akce s kódem.
const nevyplneno = (body, akce) => (body.match(/\{\{[^{}]*\}\}/g) || []).filter(x => x !== '{{kod_slevy}}' || !akce.length);
// Co přesně se odešle. Porovnává se před potvrzením a po něm: Tužka, jiné okno ani kolega nesmějí text vyměnit pod rukama.
const snimek = (e, key) => JSON.stringify([e.subject.trim(), e.body.trim(), e.actions || [], (e.files || []).map(f => f.path), tz(key).kroky.filter(x => x.on && x.state !== 'done')]);
const zmenaTextu = () => toast('Odpověď se mezitím změnila, nic neodešlo. Přečtěte si ji a odešlete znovu.', { tone: 'warn', ico: 'alert', ms: 9000 });
const tuzkaPise = key => { if (!tz(key).busy) return false; toast('Tužka právě píše. Počkejte na její text.', { ico: 'alert' }); return true; };
// Vlastní zpráva se stejným textem, jaký právě odešel, se nesmí nabídnout znovu.
const zahodNove = (ids, body) => { for (const i of ids) { const x = nw()[i] || keptNew(i); if (x?.body?.trim() && !x.busy && stejny(x.body, body)) { delete nw()[i]; unkeepNew(i); } } };
// Full-screen picture with a close button (Esc, click outside or ×).
const grow = el => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 520) + 'px'; }; // reply box follows its text
// Order opens as a panel beside the conversation (the conversation stays underneath).
const orderHref = (n, msg) => (msg ? `#/inbox/${msg}/o/` : '#/objednavky/') + String(n).replace(/[^0-9]/g, '');

// Conversations: messages of one person joined by e-mail or order number (one order can bring several addresses).
const RANK = { needs_review: 0, awaiting_approval: 1, drafting: 2, new: 3, answered: 4, ignored: 5, spam: 6 };
const T = v => (v ? Date.parse(v) : 0);
const digits = v => String(v || '').replace(/[^0-9]/g, '');
let convCache = { src: null, list: [] };
export const zmenaKonverzaci = (ids, koncept) => { oznacVyrizene(ids, koncept); convCache = { src: null, list: [] }; };
const hotovo = m => m.odesila || jeVyrizene(m);
// Kolik konverzací čeká na odpověď: stejné číslo jako záložka „Nevyřízené“ (menu a Dnes dřív počítaly jednotlivé zprávy, 11 zpráv = 2 konverzace).
export function waitingCount() {
  if (!data.inbox) return null;
  const all = use('inbox', data.inbox).data;
  return Array.isArray(all) ? conversations(all).filter(c => c.open.length).length : null;
}
export function conversations(all) {
  if (convCache.src === all) return convCache.list;
  const parent = new Map(), find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const add = x => { if (!parent.has(x)) parent.set(x, x); return x; }, join = (a, b) => { const ra = find(add(a)), rb = find(add(b)); if (ra !== rb) parent.set(ra, rb); };
  for (const m of all) { add('m:' + m.id); if (m.email) join('m:' + m.id, 'e:' + m.email); if (digits(m.objednavka)) join('m:' + m.id, 'o:' + digits(m.objednavka)); }
  const by = new Map();
  for (const m of all) { const r = find('m:' + m.id); if (!by.has(r)) by.set(r, []); by.get(r).push(m); }
  const list = [...by.values()].map(ms => {
    ms.sort((a, b) => T(a.kdy) - T(b.kdy));
    const last = ms[ms.length - 1], open = ms.filter(m => MSG_OPEN.includes(m.stav) && !hotovo(m));
    const worst = [...ms].sort((a, b) => (RANK[hotovo(a) ? 'answered' : a.stav] ?? 9) - (RANK[hotovo(b) ? 'answered' : b.stav] ?? 9))[0];
    return { key: ms[0].id, ids: ms.map(m => m.id), msgs: ms, last, open, stav: hotovo(worst) ? 'answered' : worst.stav, odesila: ms.some(m => m.odesila),
      od: [...ms].reverse().find(m => m.od)?.od || '', email: [...ms].reverse().find(m => m.email)?.email || null,
      objednavky: [...new Set(ms.map(m => m.objednavka).filter(Boolean))], sessions: [...new Set(ms.map(m => m.session).filter(Boolean))],
      oldestOpen: open[0]?.kdy || null };
  });
  convCache = { src: all, list };
  return list;
}
const OPENED = new Map(); // conversation → messages shown last time (open at the newest, follow new ones)
const INTERNI = /^\s*Interní záznam\s*(\(nepřišel mailem\))?\s*:?\s*/i; // written by us, nothing the customer sent
const convOf = (all, id) => conversations(all).find(c => c.ids.includes(id));

// Read / unread per signed-in person: everything since `since` that has not been opened is unread.
const SEEN_KEY = 'atelier.inbox.seen', LOCAL = 'nk-inbox-seen';
let seen = null, saveT = null;
// Signed-in account from the shared auth storage (sync), so two people on one browser never share read state.
const acct = () => { try { return JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.id || ''; } catch { return ''; } };
function resetSeen() { clearTimeout(saveT); saveT = null; seen = null; }
addEventListener('nk:signout', () => { resetSeen(); ui.f.inEdit = {}; ui.f.inNew = {}; ui.f.inTz = {}; }); // rozepsané texty zůstávají uložené pod svým účtem
function seenState() {
  const who = acct();
  if (seen && seen.who === who) return seen;
  clearTimeout(saveT); saveT = null; // a save queued for the previous account must not land in this one
  try { localStorage.removeItem(LOCAL); } catch { /* old copy shared by everyone on this browser */ }
  seen = { who, since: Date.now() - 864e5, ids: new Set(), force: new Set() }; // force = marked unread by hand, even if older than since
  try { const v = JSON.parse(localStorage.getItem(LOCAL + ':' + who) || 'null'); if (v?.since) { seen.since = Date.parse(v.since); v.ids.forEach(x => seen.ids.add(x)); (v.force || []).forEach(x => seen.force.add(x)); } } catch { /* ignore */ }
  const mine = seen; if (data.prefGet) data.prefGet(SEEN_KEY).then(v => { if (seen !== mine) return; if (v?.since) { seen.since = Math.min(seen.since, Date.parse(v.since)); (v.ids || []).forEach(x => seen.ids.add(x)); (v.force || []).forEach(x => seen.force.add(x));
    if (v.unread?.length) { v.unread.forEach(x => seen.ids.delete(x)); seenSave(); } // set from outside (e.g. support asked to re-mark): wins over this device's memory, then cleared
    set({}); } else seenSave(); }).catch(() => {});
  return seen;
}
const pfx = id => String(id).slice(0, 8);
const isUnread = m => { const st = seenState(), k = pfx(m.id); return st.force.has(k) || (T(m.kdy) > st.since && !st.ids.has(k)); };
const convUnread = c => c.msgs.some(isUnread);
function seenSave(all) {
  const st = seenState();
  if (all) { const keep = new Set(all.filter(m => T(m.kdy) > st.since).map(m => pfx(m.id))); for (const x of st.ids) if (!keep.has(x)) st.ids.delete(x); const live = new Set(all.map(m => pfx(m.id))); for (const x of st.force) if (!live.has(x)) st.force.delete(x); }
  const v = { since: new Date(st.since).toISOString(), ids: [...st.ids].slice(-1500), force: [...st.force].slice(-200) };
  try { localStorage.setItem(LOCAL + ':' + st.who, JSON.stringify(v)); } catch { /* ignore */ }
  clearTimeout(saveT); if (data.prefSet && WRITES && st.who) saveT = setTimeout(() => data.prefSet(SEEN_KEY, v).catch(() => {}), 800);
}
function markSeen(c, all) { const st = seenState(); let ch = false; for (const m of c.msgs) if (isUnread(m)) { st.ids.add(pfx(m.id)); st.force.delete(pfx(m.id)); ch = true; } if (ch) { seenSave(all); setTimeout(() => set({}), 0); } }

function list(all, cur) {
  const q = norm(ui.q.inbox || ''), v = view(), curC = cur ? convOf(all, cur) : null;
  let cs = conversations(all);
  cs = v === 'open' ? cs.filter(c => c.open.length) : v === 'answered' ? cs.filter(c => !c.open.length && c.msgs.some(m => m.stav === 'answered' || m.odesila)) : cs;
  const tagBase = cs;
  if (ui.f.inTag) cs = cs.filter(c => convTag(c, ui.f.inTag));
  if (ui.f.inSev) cs = cs.filter(c => ZV.konv(c)?.zavaznost === ui.f.inSev);
  if (q) cs = cs.filter(c => norm(c.msgs.map(m => [m.predmet, m.od, m.uryvek, m.objednavka, m.email].join(' ')).join(' ')).includes(q));
  cs = v === 'open' ? [...cs].sort((a, b) => ZV.poradi(a) - ZV.poradi(b) || T(a.oldestOpen) - T(b.oldestOpen)) : [...cs].sort((a, b) => T(b.last.kdy) - T(a.last.kdy)); // open: nejzávažnější první, pak nejdéle čekající
  const tags = TAGS.map(([k, l]) => [k, l, k ? tagBase.filter(c => convTag(c, k)).length : tagBase.length]).filter(([k, , n]) => !k || n || ui.f.inTag === k);
  const tagOn = TAGS.find(t => t[0] && t[0] === ui.f.inTag), tagOpen = !!ui.f.inTagsOpen;
  const hasTags = all.some(m => m.tema);
  const tagBtn = hasTags ? `<button type="button" class="btn btn-icon btn-quiet in-tagbtn${tagOn || ui.f.inSev ? ' is-on' : ''}" data-act="in-tags-toggle" aria-expanded="${tagOpen}" title="Filtr: ${[ui.f.inSev && 'P' + ui.f.inSev, tagOn && esc(tagOn[1].replace(/^\S+\s/, ''))].filter(Boolean).join(', ') || 'vše'}" aria-label="Filtr podle závažnosti a tématu">${icon('menu', 18)}</button>` : '';
  const sevOn = ui.f.inSev && !tagOpen ? `<div class="chips in-tags"><button type="button" class="chip" data-act="in-sevf" data-arg="${ui.f.inSev}" aria-label="Zrušit filtr závažnosti">P${ui.f.inSev} ${ZV.P[ui.f.inSev][0]} ${icon('x', 14)}</button></div>` : '';
  const tagHtml = sevOn + (!hasTags ? '' : tagOpen ? `${ZV.filtr(tagBase, ui.f.inSev)}<div class="chips in-tags" role="group" aria-label="Téma zprávy" data-el="filtr-tema">${tags.map(([k, l, n]) => `<button type="button" class="chip" aria-pressed="${(ui.f.inTag || '') === k}" data-act="in-tag" data-arg="${k}">${esc(l.replace(/^[^\p{L}]+/u, ''))} <span class="n">${n}</span></button>`).join('')}</div>`
    : tagOn ? `<div class="chips in-tags"><button type="button" class="chip" data-act="in-tag" data-arg="" aria-label="Zrušit filtr">${esc(tagOn[1].replace(/^[^\p{L}]+/u, ''))} ${icon('x', 14)}</button></div>` : '');
  const max = Math.max(60, ui.f.inVic || 0);
  return { ms: cs, tagBtn, html: tagHtml + (cs.length ? `<ul class="threads" data-scroll="threads">${cs.slice(0, max).map(c => { const m = c.last, open = c.open.length > 0, unread = convUnread(c), active = curC && curC.key === c.key, [l, tone] = c.odesila && !open ? ['Odesílá se', 'info'] : MSG[c.stav] || [c.stav, 'neutral'];
    const [emo, emoT] = convEmoji(c);
    return `<li><a class="thread th2 ${active ? 'is-active' : ''} ${unread ? 'is-unread' : 'is-read'}" href="#/inbox/${esc(c.last.id)}" data-el="zprava" ${active ? 'aria-current="true"' : ''} data-k="th-${esc(c.key)}" title="${esc(m.predmet || '')}">
      <span class="av th-emo${emo === '😠' ? ' is-angry' : ''}" title="${esc(emoT)}">${emojiIcon(emo, 18)}</span>
      <span class="grow th-main"><span class="th-top"><b class="th-name">${esc(c.od || c.email || 'Neznámý odesílatel')}</b>${ZV.stitek(c)}<time class="th-time">${tShort(m.kdy)}</time></span>
        <span class="th-subj">${unread ? '<span class="sr">Nepřečtené: </span>' : ''}${c.objednavky.length ? `<span class="th-ords">${c.objednavky.slice(0, 2).map(esc).join(', ')}${c.objednavky.length > 2 ? ` +${c.objednavky.length - 2}` : ''}</span>` : ''}<span class="trunc${open && tone === 'bad' ? ' txt-bad' : ''}">${esc(l)}</span>${c.msgs.length > 1 ? `<span class="th-n" title="Zpráv v konverzaci">${c.msgs.length}</span>` : ''}${unread ? '<span class="th-new" aria-hidden="true"></span>' : ''}</span></span></a></li>`; }).join('')}${cs.length > max ? `<li><button type="button" class="btn btn-quiet in-vic" data-act="in-vic" data-arg="${max + 100}" data-k="in-vic">Zobrazit starší (${cs.length - max})</button></li>` : ''}</ul>`
    : empty({ art: q ? artSearch() : artInbox(), title: q ? 'Nic nenalezeno' : v === 'open' ? 'Všechno je vyřízené' : 'Žádné zprávy', text: q ? 'Zkuste jiné jméno, e-mail nebo číslo objednávky.' : v === 'open' ? 'Nové zprávy zákazníků se tu objeví i s konceptem odpovědi.' : '' })) };
}

// Den nad zprávami („Dnes“, „Včera“, „úterý 22. 12.“), aby bylo jasné, kdo kdy psal.
const denKey = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
function den(t) {
  if (!t) return '';
  const d = new Date(t); if (isNaN(d)) return '';
  const k = denKey(d), now = new Date();
  if (k === denKey(now)) return 'Dnes';
  if (k === denKey(new Date(now - 864e5))) return 'Včera';
  return d.toLocaleDateString('cs-CZ', { timeZone: 'Europe/Prague', weekday: 'long', day: 'numeric', month: 'numeric' });
}

function draftHtml(k, vPoli) {
  const tone = { pending: 'warn', needs_review: 'bad', failed: 'bad', sent: 'ok', approved: 'info', sending: 'info', rejected: 'neutral' }[k.stav] || 'neutral';
  const stary = vPoli && k.stav === 'pending'; // odpovídá se textem v poli, tenhle koncept při odeslání zanikne
  const who = k.stav === 'sent' ? (k.auto ? 'Tužka odeslala samostatně' : `Odesláno${k.schvalil ? ', schválil ' + osoba(k.schvalil) : ''}`) : stary ? 'Původní koncept, odejde text v poli' : 'Koncept od Tužky';
  return `<li class="msg team ${k.stav === 'rejected' ? 'is-off' : ''}${k.stav === 'pending' ? 'is-ceka' : ''}"><div class="bubble">${rich(k.text || '')}</div>
      <div class="msg-meta"><b class="msg-who">${who}</b> · ${tShort(k.odeslano || k.vytvoreno)}${k.upraveno_clovekem ? ' · upraveno člověkem' : ''} ${stary ? '' : `<span class="badge ${tone}">${esc(DRAFT[k.stav] || k.stav)}</span>`}</div>
      ${(k.akce || []).length ? `<div class="chips">${k.akce.map(a => `<span class="badge ${a.stav === 'done' ? 'ok' : a.stav === 'failed' || a.stav === 'needs_review' ? 'bad' : 'warn'}">${esc(AKCE[a.druh] || a.druh)}${akceCastka(a)} · ${esc(AKCE_STAV[a.stav] || a.stav)}</span>`).join('')}</div>` : ''}</li>`;
}

// Reference found by the tagger: the sentence we would show on the web, and whether the customer said yes.
const refLine = (all, id) => { const t = (all || []).find(x => x.id === id); if (!t || !(t.reference || t.svoleni)) return '';
  return `<div class="msg-meta in-ref">${t.svoleni === 'yes' ? '<span class="badge ok">✅ Souhlasí s referencí</span>' : t.svoleni === 'no' ? '<span class="badge neutral">Nesouhlasí se zveřejněním</span>' : '<span class="badge info">Hodí se jako reference</span>'}${t.citace ? ' „' + esc(t.citace) + '“' : ''}</div>`; };

// Thumbnails for images, plain links for other files (signed URLs, 15 min).
function files(list, draft, conv) {
  if (!(list || []).length) return '';
  if (draft) list = list.map(a => (a.url || !a.path ? a : { ...a, url: use('sigA:' + a.path, () => data.signed(a.path, 'support-attachments')).data }));
  return `<div class="att-list">${list.map((a, i) => `<span class="att${conv && (PT.button(a, conv) || PR.button(a, conv)) ? ' att-col' : ''}">${(a.mime || '').startsWith('image/') && a.url
    ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" title="${esc(a.filename)}"><img class="att-img" src="${esc(a.url)}" alt="${esc(a.filename)}" loading="lazy"></a>`
    : `<a class="link att-file" href="${esc(a.url || '#')}" target="_blank" rel="noopener">${esc(a.filename)}</a>`}${draft ? `<button type="button" class="btn btn-icon btn-quiet att-x" data-act="in-file-x" data-draft="${esc(draft)}" data-arg="${i}" aria-label="Odebrat ${esc(a.filename)}">×</button>` : ''}${a.portret ? `<span class="badge ok att-link" title="Obrázek ukazuje tento portrét">${icon('link', 12)} č.${NB}${esc(a.portret.cislo || String(a.portret.id || '').slice(0, 8))}</span>` : ''}${conv ? PR.button(a, conv) + PT.button(a, conv) : ''}</span>`).join('')}</div>`;
}

// Rozepsaný text, který by jinak zmizel z očí: jiný koncept, nová zpráva, kolega odpověděl dřív, nebo ho přepsala Tužka.
function zbytekHtml(c, id, druh, text = '') {
  const z = zbytek(c.ids, [id]); if (!z || z.body.trim() === text.trim()) return '';
  return `<div class="in-zbytek" role="note" data-el="rozepsany-text"><p class="small"><b>Váš rozepsaný text z${NB}${tShort(z.at)}</b> patří k${NB}dřívějšímu konceptu.</p><p class="small muted in-zbytek-text">${esc(z.body)}</p>
    <div class="row"><button type="button" class="btn btn-sm" data-act="in-zb-dat" data-arg="${esc(z.key)}" data-druh="${druh}" data-id="${esc(id)}">Použít ho</button><button type="button" class="btn btn-sm btn-quiet" data-act="in-zb-pryc" data-arg="${esc(z.key)}">Zahodit</button></div></div>`;
}
const zpetHtml = (e, druh, id) => (e.prev != null && !e.sending && !e.busy ? `<p class="muted small in-kept">Text se změnil. <button type="button" class="link" data-act="in-prev" data-druh="${druh}" data-arg="${esc(id)}">Vrátit předchozí text</button></p>` : '');

// New message in the thread: allowed when nothing is pending, being sent or waiting for manual review.
const canCompose = (m, ks) => WRITES && data.supportCompose && m.stav !== 'drafting' && m.email && !ks.some(k => ['pending', 'approved', 'sending', 'failed', 'needs_review'].includes(k.stav));
function newForm(m, key = '', conv = null, ukol = null) {
  // Mezitím přišla další zpráva: rozepsaný text se přestěhuje k ní, jinak by se s novou zprávou ztratil z obrazovky.
  if (conv) for (const i of conv.ids) { const x = nw()[i] || keptNew(i), ven = x?.body?.trim() && !x.busy && odeslane(conv.ids).some(k => stejny(k.text, x.body) && (k.id === x.nejiste?.koncept || T(k.odeslano || k.vytvoreno) > (x.at || 0))); if (ven) { delete nw()[i]; unkeepNew(i); } } // už odešla (i z jiného okna)
  const stara = conv && !nw()[m.id]?.body?.trim() && conv.ids.find(i => i !== m.id && nw()[i]?.body?.trim() && !nw()[i].busy);
  if (stara) { const n = nw()[stara].nejiste; nw()[m.id] = { ...nw()[stara], nejiste: n ? { msg: stara, ...n } : null }; delete nw()[stara]; unkeepNew(stara); keepNew(m.id, nw()[m.id]); }
  const f = nw()[m.id] ||= (v => ({ open: !!v, subject: v?.subject || brandSubject(m.predmet, m.objednavka || conv?.objednavky?.[0]), body: v?.body || '', hint: '', busy: '', nejiste: v?.nejiste || null, at: v?.at || 0 }))(keptNew(m.id));
  const u = f.busy ? null : keptNew(m.id); // přepsalo ho jiné okno: platí novější
  if (u && u.at > (f.at || 0)) { if (u.body !== f.body && f.body.trim()) f.prev = f.body; Object.assign(f, { body: u.body, subject: u.subject || f.subject, nejiste: u.nejiste || f.nejiste, at: u.at }); }
  const zb = conv && !f.busy ? zbytekHtml(conv, m.id, 'new', f.body) : '';
  if (ukol) f.open = true; // v Práci po jedné je pole rovnou otevřené
  if (!f.open) return `<div class="composer" data-el="nova-zprava">${zb}${conv && PHONE.matches ? tzTop(conv, '', m.id, false) : ''}${conv ? tzPlan(conv) : ''}<div class="row wrap-row composer-foot">${(conv && !PHONE.matches && tzBar(conv, '', m.id)) || `<span class="grow"></span>`}
    <button type="button" class="btn btn-primary" data-act="in-new" data-arg="${esc(m.id)}" data-k="in-new">${icon(f.body.trim() ? 'pencil' : 'plus', 18)}${f.body.trim() ? 'Pokračovat v rozepsané zprávě' : 'Napsat novou zprávu'}</button></div></div>`;
  if (ukol) ukol.odeslat = { k: 'nw-send', jde: !!f.body.trim() && !!f.subject.trim() && !f.busy && !tz(key).busy, bezi: f.busy === 'send', co: '' };
  return `<form class="composer" ${ukol ? 'id="uk-odp"' : ''} data-submit="in-new-send" data-arg="${esc(m.id)}" data-key="${esc(key)}" data-el="nova-zprava">
    <div class="subj-row"${ukol && !ukol.jinak && f.subject.trim() ? ' hidden' : ''}><input class="input input-sm" id="nw-subj" aria-label="Předmět" placeholder="Předmět" data-k="nw-subj" data-input="nw-subj" data-arg="${esc(m.id)}" value="${esc(f.subject)}" maxlength="300"></div>
    ${m.email ? `<p class="muted small in-komu">Komu: <b>${esc(m.email)}</b></p>` : ''}${zb}${zpetHtml(f, 'new', m.id)}
    ${conv && (ukol ? ukol.jinak || tz(key).ask || !f.body.trim() : PHONE.matches) ? tzTop(conv, '', m.id, !!f.body.trim()) : ''}
    ${editor('nw-body', f.body, `data-input="nw-body" data-arg="${esc(m.id)}" maxlength="8000"`, 'Zpráva zákazníkovi na ' + (m.email || ''))}
    ${conv ? tzPlan(conv) : ''}
    ${ukol ? '' : `<div class="row wrap-row composer-foot">${(conv && !PHONE.matches && tzBar(conv, '', m.id)) || '<span class="grow"></span>'}
      <button type="button" class="btn btn-quiet" data-act="in-new-x" data-arg="${esc(m.id)}" ${f.busy ? 'disabled' : ''}>${f.body.trim() ? 'Odložit' : 'Zrušit'}</button>
      <button class="btn btn-primary" data-k="nw-send" ${f.body.trim() && f.subject.trim() && !f.busy && !(conv && tz(conv.key).busy) ? '' : 'disabled'} ${f.busy ? 'aria-busy="true"' : ''}>${icon('send', 18)}${f.busy === 'send' ? 'Odesílám…' : 'Odeslat'}</button></div>`}
  </form>`;
}

// Customer card next to the conversation: orders with previews (by e-mail or order number) and their gallery.
const sig = path => (path ? use('sig:' + path, () => data.signed(path)).data : null);
const img = (path, alt, cls = 'cust-th') => { const u = sig(path); return u ? `<img class="${cls}" src="${esc(u)}" alt="${esc(alt)}" decoding="async">` : `<span class="${cls} is-empty"></span>`; };
function custCard(c) {
  if (!data.customer) return '';
  const r = use('cust:' + c.key, () => data.customer({ email: c.email, orders: c.objednavky, sessions: c.sessions })), k = r.data;
  if (!k) return `<aside class="cust-card" data-el="karta-zakaznika"><p class="muted small">${r.status === 'error' ? esc(r.error?.message || 'Kartu se nepodařilo načíst.') : 'Načítám zákazníka…'}</p></aside>`;
  const galOpen = (ui.f.inGal ||= {})[c.key], g = galOpen && k.sessions.length ? use('gal:' + k.sessions.join(','), () => data.gallery(k.sessions)) : null;
  // Orders of this person, the ones this conversation is about first; each portrait with quick actions (Jakub 18. 12.).
  const here = new Set((c.objednavky || []).map(digits)), os = [...k.objednavky].sort((a, b) => here.has(digits(b.cislo)) - here.has(digits(a.cislo)) || T(b.at) - T(a.at));
  const pmOn = PM.enabled();
  const orders = os.map(o => { const href = orderHref(o.cislo, c.last.id);
    return `<li class="cust-ord${here.has(digits(o.cislo)) ? ' is-here' : ''}"><div class="row"><a class="link" href="${href}"><b>${esc(o.cislo)}</b></a><span class="muted tiny grow">${tShort(o.at)}</span>${o.polozky.some(i => i.gls) ? '<span class="badge ok">odesláno</span>' : ''}</div>
      <div class="cust-ths">${o.polozky.map(i => `<div class="cust-pvw"><button type="button" class="cust-pv" ${pmOn ? PM.attrs(i, o, c.key, c.ids.join(',')) : `data-act="in-light" data-arg="${esc(i.preview || i.thumb || '')}"`} title="${esc([i.styl, PROD[i.stav] || i.stav, pmOn ? 'klik = menu portrétu' : ''].filter(Boolean).join(' · '))}">${img(i.thumb, 'Portrét ' + o.cislo)}<span class="tiny muted">${i.kod ? i.kod + ' · ' : ''}${esc(PROD[i.stav] || i.stav || '')}</span></button>
        <div class="cust-acts">${pmOn ? `<button type="button" class="cust-act is-main" ${PM.attrs(i, o, c.key, c.ids.join(','))} title="Upravit / vyměnit portrét" aria-label="Upravit portrét ${esc(i.kod || '')}">${icon('spark', 14)}</button>` : ''}${(i.session || o.session || k.sessions[0]) ? `<a class="cust-act" href="#/inbox/${esc(c.last.id)}/z/${esc(i.session || o.session || k.sessions[0])}" title="Otevřít zákazníka" aria-label="Otevřít zákazníka">${icon('people', 14)}</a>` : ''}<a class="cust-act" href="${href}" title="Otevřít objednávku ${esc(o.cislo)}" aria-label="Otevřít objednávku ${esc(o.cislo)}">${icon('box', 14)}</a></div></div>`).join('')}</div></li>`; }).join('');
  const gal = !galOpen ? '' : !g || g.status === 'loading' ? '<p class="muted small">Načítám galerii…</p>' : g.status === 'error' ? `<p class="muted small">${esc(g.error?.message || 'Galerii se nepodařilo načíst.')}</p>`
    : `<div class="cust-gal">${(g.data || []).slice(0, 36).map(i => `<button type="button" class="cust-g${i.objednano ? ' is-ordered' : ''}" data-act="in-light" data-arg="${esc(i.preview || i.thumb || '')}" title="${esc([i.cislo ? 'č. ' + i.cislo : '', i.styl, i.objednano ? 'objednáno' : i.vybrano ? 'vybráno do košíku' : ''].filter(Boolean).join(' · '))}">${img(i.thumb, 'Portrét z galerie', 'cust-gi')}${i.cislo ? `<span class="cust-gn">${esc(i.cislo)}</span>` : ''}</button>`).join('')}</div>
      ${(g.data || []).length > 36 ? `<p class="muted tiny">Zobrazeno 36 z${NB}${g.data.length}.</p>` : ''}${k.sessions.map(s => `<a class="link small" href="${OLD_ADMIN_URL}/#/customers/${esc(s)}" target="_blank" rel="noopener">Celá galerie v${NB}současném adminu</a>`).slice(0, 2).join(' ')}`;
  const jiny = (k.jmeno && norm(k.jmeno) !== norm(c.od || '')) || (k.email && c.email && k.email.toLowerCase() !== c.email.toLowerCase());
  return `<aside class="cust-card" data-el="karta-zakaznika" aria-label="Zákazník">
    <div class="cust-head">${jiny ? `<p class="cust-who small"><b>${esc(k.jmeno || k.email)}</b>${k.jmeno && k.email && k.email !== c.email ? ` <button type="button" class="cust-mail muted" data-act="in-copy" data-arg="${esc(k.email)}" title="Kliknutím zkopírujete">${esc(k.email)}</button>` : ''} <span class="muted">v objednávce</span></p>` : ''}
    <div class="cust-quick" data-el="rychle-akce">${k.sessions[0] ? `<a class="chip" href="#/inbox/${esc(c.last.id)}/z/${esc(k.sessions[0])}">${icon('people', 14)}Zákazník</a>` : ''}${os[0] ? `<a class="chip" href="${orderHref(os[0].cislo, c.last.id)}">${icon('box', 14)}${esc(os[0].cislo)}</a>` : ''}${k.sessions.length ? `<button type="button" class="chip" data-act="in-gal" data-arg="${esc(c.key)}" aria-pressed="${!!galOpen}">${icon('grid', 14)}Galerie</button>` : ''}${(k.email || c.email) ? `<a class="chip" href="${esc(MAIL_SEARCH + encodeURIComponent(k.email || c.email))}" target="_blank" rel="noopener" title="Otevřít konverzaci v naší schránce">${icon('mail', 14)}E-mail</a>` : ''}</div></div>
    ${orders ? `<ul class="cust-ords">${orders}</ul>` : `<p class="muted small">${c.objednavky.length ? `${c.objednavky.map(esc).join(', ')} nemá u nás žádný portrét ve výrobě. Stav ověřte v Shopify.` : 'Zatím bez objednávky.'}</p>`}
    ${k.sessions.length ? (galOpen ? `<p class="section-title">Galerie</p>${gal}` : '') : ''}
  </aside>`;
}

// Tužka right in the conversation: writes the reply for the whole conversation and proposes the changes it promises.
// The changes (address, portrait back to production, hold…) run one by one right before the mail is sent; if one fails,
// nothing is sent. Same guarded RPCs as everywhere else.
const tz = key => ((ui.f.inTz ||= {})[key] ||= { note: '', busy: false, shrnuti: '', kroky: [] });
const SIZE = { '20x30': 'Mini 20 × 30 cm', '60x40': 'Classic 40 × 60 cm', '60x90': 'Premium 60 × 90 cm', '90x135': 'Obří 90 × 135 cm (do tiskárny ručně)' };
const stepInfo = p => [p.kod && !String(p.popis || "").includes(String(p.kod)) && `Portrét ${p.kod}`, p.popis, p.velikost && `Nová velikost: ${SIZE[p.velikost] || p.velikost}${p.puvodni ? ` (dřív ${SIZE[p.puvodni] || p.puvodni})` : ''}`, p.doplatek && `Doplatek: ${p.doplatek} Kč (QR kód přiložte k mailu ručně)`, p.priloha_nazev && 'Obrázek z mailu: ' + p.priloha_nazev, p.obrazek && `Nový portrét: ${p.obrazek_cislo ? 'č. ' + p.obrazek_cislo : p.obrazek.slice(0, 8)}${p.obrazek_styl ? ' · ' + p.obrazek_styl : ''}`, p.duvod && (['poslat_zpet', 'nahradit_prilohou', 'vymenit_portret'].includes(p.typ) ? 'Komentář: ' : 'Důvod: ') + p.duvod,
  p.adresa && 'Nová adresa: ' + [p.adresa.name, p.adresa.company, p.adresa.address1, p.adresa.address2, [p.adresa.zip, p.adresa.city].filter(Boolean).join(' '), p.adresa.country_code, p.adresa.phone && 'tel. ' + p.adresa.phone].filter(Boolean).join(', ')].filter(Boolean);
const stepThumb = p => { const u = p.obrazek_thumb ? sig(p.obrazek_thumb) : p.priloha_path ? use('sigA:' + p.priloha_path, () => data.signed(p.priloha_path, 'support-attachments')).data : null;
  return u ? `<img class="tz-step-th" src="${esc(u)}" alt="" decoding="async">` : ''; };
function tzPlan(c) {
  if (!WRITES || !data.tuzkaMail) return '';
  const t = tz(c.key);
  return t.kroky.length ? `<div class="tz-plan" data-el="tuzka-zmeny">
    ${t.kroky.length ? `<ul class="tz-steps">${t.kroky.map((p, i) => `<li><label class="check"><input type="checkbox" data-change="tz-step" data-key="${esc(c.key)}" data-arg="${i}" ${p.on ? 'checked' : ''} ${p.state === 'done' ? 'disabled' : ''}><span class="box">${icon('check', 14)}</span><span><b>${esc(KROK[p.typ] || p.typ)}${p.cislo ? ' · ' + esc(p.cislo) : ''}</b> <span class="muted small">${esc(stepInfo(p)[0] || '')}</span></span>${stepThumb(p)}</label>
      ${p.state === 'done' ? `<span class="badge ok">${p.beze_zmeny ? 'Už bylo hotové' : p.typ === 'zmena_adresy' ? 'Zapsáno' : 'Hotovo'}</span>` : p.state === 'busy' ? '<span class="badge info">Provádím…</span>' : p.error ? '<span class="badge bad">Selhalo</span>' : ''}
      ${p.typ === 'zmena_adresy' ? dopad(p.cislo, { done: p.state === 'done', zbyva: p.state === 'done' ? p.zbyva : undefined }) : ''}
      ${p.error ? `<div class="tz-err" role="alert"><p class="small txt-bad">${esc(p.error)}</p><p class="small muted">Pokud už je to vyřešené, krok odškrtněte a odešlete znovu.</p></div>` : ''}
      ${stepInfo(p).length > 1 ? `<details><summary class="muted tiny">Detail</summary>${stepInfo(p).slice(1).map(x => `<p class="small">${esc(x)}</p>`).join('')}</details>` : ''}</li>`).join('')}</ul>` : ''}</div>` : '';
}
// Sits in the composer's bottom row, left of the send button. form="-" keeps Enter in the note from submitting the reply.
function tzBar(c, liveId, lastId) {
  if (!WRITES || !data.tuzkaMail) return '';
  const t = tz(c.key);
  return `<div class="tz-bar grow" data-el="tuzka-odpoved">${t.ask ? `<input class="input grow" form="tz-none" data-autofocus data-input="tz-note" data-arg="${esc(c.key)}" data-k="tz-note-${esc(c.key)}" value="${esc(t.note)}" maxlength="600" placeholder="Co má Tužka změnit? (nepovinné)">` : ''}
    <button type="button" class="btn" data-act="in-tz" data-arg="${esc(c.key)}" data-ids="${esc(c.ids.join(','))}" data-live="${esc(liveId || '')}" data-last="${esc(lastId)}" title="Tužka přepíše odpověď" aria-label="${t.busy ? 'Tužka píše' : t.ask ? 'Napsat znovu' : 'Přepsat'}" ${t.busy ? 'disabled aria-busy="true"' : ''}>${icon('spark', 18)}${t.busy ? 'Píšu…' : t.ask ? 'Napsat znovu' : 'Přepsat'}</button></div>`;
}
// Phone: the bottom bar is covered by the keyboard while writing, so Tužka has her own full-width row right above the letter.
const PHONE = matchMedia('(max-width: 640px)');
PHONE.addEventListener('change', () => set({}));
function tzTop(c, liveId, lastId, hasText = true) {
  if (!WRITES || !data.tuzkaMail) return '';
  const t = tz(c.key), label = t.busy ? 'Tužka píše…' : !t.ask ? (hasText ? 'Přepsat od Tužky' : 'Napsat od Tužky') : hasText ? 'Napsat znovu' : 'Napsat';
  return `<div class="tz-top" data-el="tuzka-odpoved">${t.ask ? `<textarea class="input" rows="2" data-input="tz-note" data-arg="${esc(c.key)}" data-k="tz-note-${esc(c.key)}" maxlength="600" aria-label="Pokyn pro Tužku" placeholder="${hasText ? 'Co má Tužka změnit?' : 'Co má Tužka napsat?'} (nepovinné)">${esc(t.note)}</textarea>` : ''}
    <button type="button" class="btn" data-act="in-tz" data-arg="${esc(c.key)}" data-ids="${esc(c.ids.join(','))}" data-live="${esc(liveId || '')}" data-last="${esc(lastId)}" ${t.busy ? 'disabled aria-busy="true"' : ''}>${icon('spark', 18)}${label}</button></div>`;
}
// What the team knows about this order (by e-mail, or by the order number in the message or its subject).
function poznamky(c, ms, vse) {
  const mails = new Set([c.email, ...ms.map(m => m.email)].filter(Boolean).map(e => e.toLowerCase()));
  const nums = new Set([...c.objednavky, ...ms.flatMap(m => String(m.predmet || '').match(/#\d{4,6}/g) || [])].map(digits));
  return (vse || []).filter(n => (n.email && mails.has(n.email)) || nums.has(digits(n.cislo)));
}
function noteBox(c, ms) {
  if (!data.orderNotes) return '';
  const r = use('order-notes', data.orderNotes);
  if (r.status === 'error' && !r.data) return '<p class="muted small conv-note-err">Poznámky k objednávkám se nepodařilo načíst.</p>';
  return poznamky(c, ms, r.data).map(n => `<div class="conv-note" role="note" data-el="poznamka-tymu">${icon('alert', 18)}<p class="small"><b>${esc(n.cislo)}</b> ${esc(n.text)}</p></div>`).join('');
}

// Poznámka týmu ještě jednou v potvrzení: tam ji člověk nepřehlédne.
const notePotvrd = msg => { const c = convOf(peek('inbox') || [], msg), ms = (c?.ids || [msg]).map(i => peek('message:' + i)).filter(Boolean); return c ? poznamky(c, ms, peek('order-notes')).map(n => `<p class="in-pozor">${icon('alert', 16)}<span><b>${esc(n.cislo)}</b> ${esc(n.text)}</span></p>`).join('') : ''; };

// Run the checked steps in order; false = stop, nothing is sent.
async function runPlan(key) {
  const t = (ui.f.inTz || {})[key]; if (!t) return true;
  for (const p of t.kroky.filter(x => x.on && x.state !== 'done')) {
    p.state = 'busy'; p.error = ''; set({});
    try { const r = await data.runStep(p); p.state = 'done'; p.beze_zmeny = !!r?.beze_zmeny;
      if (p.typ === 'zmena_adresy') { poZmene(p.cislo); if (p.zbyva?.length) toast(`Adresa zapsaná u nás a v Shopify. Zbývá ${zbyvaText(p.zbyva)}.`, { tone: 'warn', ico: 'alert', ms: 10000 }); } }
    catch (e) { p.state = ''; p.error = hlaska(e, 'Krok se nepovedl.'); if (p.typ === 'zmena_adresy') poZmene(p.cislo); set({}); toast(`${KROK[p.typ] || p.typ}: ${p.error} Mail se neodeslal.`, { tone: 'warn', ico: 'alert', ms: 10000 }); return false; }
  }
  set({}); return true;
}
const planList = key => { const t = (ui.f.inTz || {})[key]; const ks = (t?.kroky || []).filter(x => x.on && x.state !== 'done'); return ks.length ? `<p>Nejdřív se provede:</p><ul>${ks.map(p => `<li>${esc(KROK[p.typ] || p.typ)}${p.cislo ? ' · ' + esc(p.cislo) : ''}</li>`).join('')}</ul>${ks.filter(p => p.typ === 'zmena_adresy').map(p => varovani(p.cislo)).join('')}` : ''; };

// One conversation: all messages of the person in time order, Tužka's drafts, one composer for the newest open message.
function conversation(id, all, ukol = null) {
  const c = convOf(all, id) || { key: id, ids: [id], msgs: [{ id }], open: [], objednavky: [], sessions: [], email: null, od: '' };
  const res = c.ids.map(i => zprava(i));
  const ms = res.map(r => r.data).filter(Boolean).sort((a, b) => T(a.kdy) - T(b.kdy));
  if (!ms.length) { const r = res[res.length - 1]; if (ukol) return { nic: r.status === 'loading' ? 'nacitam' : 'chyba' }; return r.status === 'loading' ? '<div class="conv"><div class="skeleton sk-block"></div></div>'
    : empty({ art: artSearch(), title: 'Zprávu se nepodařilo načíst', text: r.error?.message || (LIVE ? 'Zpráva s tímhle označením neexistuje.' : 'Tahle zpráva patří do ukázkových dat jiné obrazovky.'), action: '<a class="btn" href="#/inbox">Zpět na seznam</a>' }); }
  if (c.msgs[0].kdy) markSeen(c, all);
  // A message that did not load must not be answered blindly: no composer and no bulk "answered" until all are here.
  const missing = res.filter(r => !r.data).length, complete = !missing;
  const last = ms[ms.length - 1], allDrafts = ms.flatMap(m => m.koncepty || []);
  const ceka = k => k.stav === 'pending' && k.id && !konceptOdeslan(k.id), selhalo = allDrafts.some(k => ['needs_review', 'failed'].includes(k.stav));
  const pending = selhalo || allDrafts.some(ceka), odchazi = allDrafts.some(k => ['approved', 'sending'].includes(k.stav) || konceptOdeslan(k.id) && k.stav === 'pending');
  const liveMsg = WRITES && complete ? [...ms].reverse().find(m => (m.koncepty || []).some(ceka)) : null;
  const live = liveMsg ? liveMsg.koncepty.find(ceka) : null;
  // A draft Tužka wrote in the background brings its plan along: show it as if she had just proposed it here.
  // Jiný koncept = jiný plán, i prázdný: zaškrtnuté kroky ze starého by se provedly k odpovědi, která o nich nepíše.
  if (complete) { const t = tz(c.key); if ((live ? t.from !== live.id : t.from) && !t.busy && !t.sending) { t.from = live?.id || ''; t.shrnuti = live?.tuzka?.shrnuti || ''; t.kroky = (live?.tuzka?.kroky || []).map(p => ({ ...p, on: true, state: '' })); } }
  const e = live ? uprava(live, liveMsg, c) : null;
  const openIds = c.open.map(m => m.id), others = live ? openIds.filter(x => x !== liveMsg.id && (c.msgs.find(m => m.id === x)?.stav !== 'drafting')) : [];
  const novejsi = live ? c.msgs.filter(m => others.includes(m.id) && T(m.kdy) > T(liveMsg.kdy)) : [];
  const subjects = new Set(), note = noteBox(c, ms);
  const poznTel = note && PHONE.matches ? `<li class="in-pozn" data-el="poznamka-u-zpravy">${note}</li>` : '', uZpravy = c.open[0]?.id || last.id; // telefon: nahoře by byla o obrazovku výš, než kde se konverzace otevře
  let lastDay = '';
  const radky = ms.map(m => { const dk = den(m.kdy), dayLi = dk && dk !== lastDay ? `<li class="conv-day" data-el="den"><span>${esc(dk)}</span></li>` : ''; lastDay = dk || lastDay; const subj = (m.predmet || '').replace(/^(re|fwd?|aw):\s*/i, '').trim(), showSubj = ms.length > 1 && !subjects.has(subj); subjects.add(subj);
    return `${dayLi}${showSubj ? `<li class="conv-sep muted tiny"><span>${esc(m.predmet || '(bez předmětu)')}${m.objednavka ? ' · ' + esc(m.objednavka) : ''}</span></li>` : ''}
      ${m.id === uZpravy ? poznTel : ''}${INTERNI.test(m.text_zakaznika || '') ? `<li class="conv-int" data-m="${esc(m.id)}" data-el="interni-zaznam"><details ${note ? '' : 'open'}><summary>${icon('pencil', 14)}Interní záznam · ${tShort(m.kdy)}</summary><p>${br(m.text_zakaznika.replace(INTERNI, ''))}</p></details>${files(m.prilohy, null, c.key)}</li>` : `<li class="msg" data-m="${esc(m.id)}"><div class="bubble">${br(m.text_zakaznika || '(prázdná zpráva)')}</div>${files(m.prilohy, null, c.key)}${m.prilohy_chyba ? `<p class="small in-pozor" role="note" data-el="prilohy-chyba">${icon('alert', 16)}<span>Přílohy téhle zprávy se nepodařilo načíst. <button type="button" class="link" data-act="in-reload">Zkusit znovu</button></span></p>` : ''}<div class="msg-meta"><span class="msg-av" aria-hidden="true">${esc(((m.od || 'Z').trim()[0] || 'Z').toUpperCase())}</span><b class="msg-who">${esc(m.od || 'Zákazník')}</b> · ${tShort(m.kdy)}${(m.prilohy || []).length ? ' · ' + count(m.prilohy.length, 'příloha', 'přílohy', 'příloh') : ''}${ms.length > 1 ? ' ' + msgBadge(m.stav) : ''}</div>${refLine(all, m.id)}</li>`}
      ${(m.koncepty || []).map(k => (k === live ? '' : draftHtml(k, !!live))).join('')}`; }), timeline = radky.join('');
  const nZmen = tz(c.key).kroky.filter(x => x.on && x.state !== 'done').length;
  if (ukol && live) ukol.odeslat = { k: 'in-send', jde: !!e.body.trim() && !!e.subject.trim() && !e.sending && !tz(c.key).busy, bezi: e.sending, co: nZmen ? ` + ${count(nZmen, 'změna', 'změny', 'změn')}` : '' };
  const odpoved = () => (live ? `<form class="composer" ${ukol ? 'id="uk-odp"' : ''} data-submit="in-approve" data-arg="${esc(liveMsg.id)}" data-draft="${esc(live.id)}" data-key="${esc(c.key)}" data-others="${esc(others.join(','))}" data-el="schvaleni-odpovedi">
      <div class="subj-row"${ukol && !ukol.jinak && e.subject.trim() ? ' hidden' : ''}><input class="input input-sm" id="in-subj" aria-label="Předmět" placeholder="Předmět" data-k="in-subj" data-input="in-subj" data-arg="${esc(live.id)}" value="${esc(e.subject)}" maxlength="300"></div>
      ${novejsi.length ? `<p class="small in-pozor" role="note" data-el="novejsi-zprava">${icon('alert', 16)}<span>Po tomhle konceptu přišla ještě novější zpráva (${tShort(novejsi[novejsi.length - 1].kdy)}). Ověřte, že odpověď platí i${NB}na ni.</span></p>` : ''}
      ${zbytekHtml(c, live.id, 'edit', e.body)}
      ${e.restored ? `<p class="muted small in-kept">Rozepsaná verze z tohoto zařízení. <button type="button" class="link" data-act="in-unkeep" data-arg="${esc(live.id)}">Vrátit koncept od Tužky</button></p>` : zpetHtml(e, 'edit', live.id)}
      ${(ukol ? ukol.jinak || tz(c.key).ask : PHONE.matches) ? tzTop(c, live.id, last.id, !!e.body.trim()) : ''}
      ${editor('in-body', e.body, `data-input="in-body" data-arg="${esc(live.id)}" maxlength="8000"`, 'Odpověď zákazníkovi')}
      ${(live.akce || []).filter(a => a.stav === 'proposed').length ? `<fieldset class="rv-checks"><legend class="sr">Navržené akce</legend>${live.akce.filter(a => a.stav === 'proposed').map(a => `<label class="check"><input type="checkbox" data-change="in-action" data-draft="${esc(live.id)}" data-arg="${esc(a.id)}" ${e.actions.includes(a.id) ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span>${esc(AKCE[a.druh] || a.druh)}${akceCastka(a)}</span></label>`).join('')}</fieldset>` : ''}
      ${data.supportUpload && (e.files.length || e.busy) ? `<div class="att-pick">${files(e.files, live.id)}${e.busy ? '<span class="muted small">Nahrávám…</span>' : ''}</div>` : ''}
      ${tzPlan(c)}
      ${ukol ? '' : `<div class="row composer-foot">${data.supportUpload ? `<label class="btn btn-icon foot-att${e.busy ? ' is-busy' : ''}" title="Přiložit obrázek" aria-label="Přiložit obrázek">${icon('plus', 18)}<input class="sr" type="file" accept="image/*,application/pdf" multiple data-change="in-file" data-draft="${esc(live.id)}" ${e.busy || e.sending || e.files.length >= 5 ? 'disabled' : ''}></label>` : ''}${PHONE.matches ? '' : tzBar(c, live.id, last.id)}
        <button class="btn btn-primary" data-k="in-send" ${others.length ? `title="Označí jako odpovězené i ${others.length} další nevyřízené zprávy konverzace"` : ''} ${e.body.trim() && e.subject.trim() && !e.sending && !tz(c.key).busy ? '' : 'disabled'} ${e.sending ? 'aria-busy="true"' : ''}>${icon('send', 18)}${e.sending ? 'Odesílám…' : 'Schválit a odeslat'}${nZmen ? ` + ${count(nZmen, 'změna', 'změny', 'změn')}` : ''}</button></div>`}
    </form>` : complete && canCompose(last, allDrafts) ? newForm(last, c.key, c, ukol) : `<div class="composer" data-el="odpoved">
      <div class="row wrap-row"><span class="muted small grow">${odchazi ? 'Odpověď odchází zákazníkovi, obvykle do minuty.' : !complete ? 'Odpovědět půjde, až se načtou všechny zprávy.' : selhalo ? 'Odeslání skončilo chybou. Podívejte se do schránky. Když tam odpověď je, dejte jen „Vyřízeno bez odpovědi“. Když tam není, napište zákazníkovi ze schránky a pak dejte totéž.' : pending ? 'Odpověď odchází až po schválení člověkem. Schválit a odeslat ji zatím jde jen v současném adminu.' : last.stav === 'drafting' ? 'Tužka právě píše koncept, objeví se tu sám.' : !last.email ? 'Zpráva nemá e-mail odesílatele, není kam odpovědět.' : 'Jen ke čtení.'}</span>
        ${selhalo && complete && !odchazi && (c.email || last.email) ? `<a class="btn btn-primary" href="${esc(MAIL_SEARCH + encodeURIComponent(c.email || last.email))}" target="_blank" rel="noopener">${icon('mail', 18)}Otevřít ve schránce</a>` : pending && complete && !odchazi ? `<a class="btn btn-primary" href="${OLD_ADMIN_URL}/#/inbox" target="_blank" rel="noopener">Otevřít v${NB}současném adminu${icon('arrowR', 18)}</a>` : ''}</div>
    </div>`);
  if (ukol) return ukolHtml({ c, ms, res, radky, missing, complete, last, live, e, note, odpoved, openIds, ukol });
  return `<div class="conv-wrap">
  <div class="conv" data-el="konverzace" data-scroll="conv-${esc(c.key)}">
    <header class="conv-head">
      <a class="btn btn-icon btn-quiet conv-back" href="#/inbox" aria-label="Zpět na seznam">${icon('arrowL')}</a>
      <div class="grow"><h2>${esc(c.od || last.od || c.email || 'Zákazník')}</h2>
        <p class="muted small conv-meta">${[c.email || last.email ? `<button type="button" class="cust-mail" data-act="in-copy" data-arg="${esc(c.email || last.email)}" title="Kliknutím zkopírujete">${esc(c.email || last.email)}</button>` : '', c.objednavky.length ? c.objednavky.map(o => `<a class="link" href="${orderHref(o, last.id)}">${esc(o)}</a>`).join(', ') : 'bez objednávky', ms.length > 1 ? count(ms.length, 'zpráva', 'zprávy', 'zpráv') : '', `<span class="conv-st${(c.stav || last.stav) === 'needs_review' ? ' txt-bad' : ''}">${esc((MSG[c.stav || last.stav] || [c.stav || last.stav])[0])}</span>`].filter(Boolean).join(' · ')}</p>
      </div>
        <div class="row conv-acts"><button type="button" class="btn btn-sm btn-quiet btn-icon" data-act="in-unread" data-arg="${esc(last.id)}" title="Označit jako nepřečtené" aria-label="Označit jako nepřečtené">${icon('mail', 16)}</button>
        ${WRITES && complete && data.supportSetStatus && openIds.some(x => ['new', 'awaiting_approval', 'needs_review'].includes(c.msgs.find(m => m.id === x)?.stav)) ? `<button type="button" class="btn btn-sm btn-quiet" data-act="in-answered" data-arg="${esc(openIds.join(','))}" data-el="oznacit-odpovezene">${icon('check', 16)}Vyřízeno bez odpovědi</button>` : ''}</div>
    </header>
    ${ZV.radek(c)}
    ${poznTel ? '' : note}
    ${c.objednavky.length ? adresaTodo(c.objednavky) : ''}
    <ol class="msgs" aria-label="Zprávy" data-scroll="msgs-${esc(c.key)}">
      ${timeline}
      ${missing ? `<li class="conv-new" data-el="zprava-chybi"><span class="small">${res.some(r => r.status === 'loading') ? 'Načítám další zprávy konverzace…' : `${count(missing, 'zprávu', 'zprávy', 'zpráv')} se nepodařilo načíst. Odpovědět půjde, až budou načtené všechny.`}</span> <button type="button" class="btn btn-sm" data-act="in-reload">${icon('refresh', 16)}Obnovit</button></li>` : ''}
      ${!allDrafts.length ? `<li class="muted small conv-new">${last.stav === 'ignored' || last.stav === 'spam' ? 'Tužka zprávu vyhodnotila jako nevyžadující odpověď.' : 'Koncept odpovědi zatím není.'}</li>` : ''}
    </ol>
  </div>
  <div class="conv-side" data-el="odpoved-a-zakaznik">
  ${custCard(c)}
    ${odpoved()}
  </div>
  </div>`;
}

// Jedna zpráva jako úkol v Práci (js/screens/prace.js): vlevo co zákazník napsal, vpravo odpověď, dole dvě tlačítka.
// Formulář, pojistky i odeslání jsou stejné jako na stránce Zprávy, jen jinak rozložené.
function ukolHtml({ c, ms, res, radky, missing, complete, last, live, e, note, odpoved, openIds, ukol }) {
  const k = data.customer ? use('cust:' + c.key, () => data.customer({ email: c.email, orders: c.objednavky, sessions: c.sessions })).data : null, here = new Set(c.objednavky.map(digits)), pmOn = PM.enabled();
  const obrazy = (k?.objednavky || []).filter(o => here.has(digits(o.cislo))).flatMap(o => o.polozky.map(i => ({ o, i }))).slice(0, 4);
  const od = Math.max(0, ms.findIndex(m => openIds.includes(m.id))), starsi = radky.slice(0, od).join(''), cekaji = radky.slice(od).join('');
  const predmet = String(last.predmet || '').replace(/^((re|fwd?|aw):\s*)+/i, '').trim(), telo = odpoved(), s = ukol.odeslat, lzeHotovo = WRITES && complete && data.supportSetStatus && openIds.some(x => ['new', 'awaiting_approval', 'needs_review'].includes(c.msgs.find(m => m.id === x)?.stav));
  return { c, html: `<div class="uk-okno" data-scroll="uk-${esc(c.key)}">
    <div class="vec vlevo">
      <div class="radek">${obrazy.map(({ o, i }) => `<button type="button" class="uk-th" ${pmOn ? PM.attrs(i, o, c.key, c.ids.join(',')) : `data-act="in-light" data-arg="${esc(i.preview || i.thumb || '')}"`} title="${esc([i.styl, PROD[i.stav] || i.stav].filter(Boolean).join(' · '))}" aria-label="Portrét ${esc(i.kod || o.cislo)}">${img(i.thumb, 'Portrét ' + o.cislo)}</button>`).join('')}
        <div class="grow"><h2>${esc(c.od || last.od || c.email || 'Zákazník')}</h2><p class="slabe">${[predmet && esc(predmet), ...c.objednavky.map(o => `<a class="link" href="#/objednavky/${digits(o)}">${esc(o)}</a>`)].filter(Boolean).join(' · ') || esc(c.email || '')}</p></div></div>
      ${note}${c.objednavky.length ? adresaTodo(c.objednavky) : ''}
      ${starsi ? `<details class="uk-starsi" data-otevreno="ukStarsi"${ui.f.ukStarsi ? ' open' : ''}><summary>${icon('chevR', 18)}Co jste si psali dřív</summary><ol class="msgs">${starsi}</ol></details>` : ''}
      <ol class="msgs" aria-label="Na co se čeká">${cekaji}${missing ? `<li class="conv-new"><span class="small">${res.some(r => r.status === 'loading') ? 'Načítám další zprávy…' : 'Část zpráv se nepodařilo načíst. Odpovědět půjde, až budou všechny.'}</span> <button type="button" class="btn btn-sm" data-act="in-reload">Obnovit</button></li>` : ''}</ol>
    </div>
    <div class="vec odp">${telo}</div></div>`,
  jinak: `${data.supportUpload && live ? `<label class="tl ne maly">${icon('plus', 18)}Přiložit obrázek<input class="sr" type="file" accept="image/*,application/pdf" multiple data-change="in-file" data-draft="${esc(live.id)}" ${e.busy || e.sending || e.files.length >= 5 ? 'disabled' : ''}></label>` : ''}
    ${lzeHotovo ? `<button type="button" class="tl ne maly" data-act="in-answered" data-arg="${esc(openIds.join(','))}" data-el="oznacit-odpovezene">${icon('check', 18)}Vyřízeno bez odpovědi</button>` : ''}
    <a class="tl ne maly" href="#/inbox/${esc(last.id)}">${icon('chat', 18)}Celá konverzace</a>`,
  odeslat: s ? `<button class="tl ano" form="uk-odp" data-k="${s.k}" ${s.jde ? '' : 'disabled'} ${s.bezi ? 'aria-busy="true"' : ''}>${s.bezi ? 'Odesílám…' : 'Odeslat odpověď'}${s.co}<kbd>2</kbd></button>` : '' };
}
export const ukol = (id, all, jinak) => conversation(id, all, { jinak });
export const naRade = c => ceka(c);

// Sama otevřená konverzace zůstává, i když mezitím přijde naléhavější: nesmí se vyměnit člověku pod rukama.
function prvni(all) {
  const ms = list(all, null).ms, c = (ui.f.inAuto && ms.find(x => x.ids.includes(ui.f.inAuto))) || ms[0];
  return (ui.f.inAuto = c?.last.id || null);
}
const adresa = () => { const [path, q] = location.hash.replace(/^#\/?/, '').split('?'), [scr, id, sub] = path.split('/'); return { scr, id, panel: !!(sub || q) }; };
const ceka = c => c.open.some(m => m.stav !== 'drafting');
// Další konverzace na řadě podle pořadí v seznamu (o = -1 předchozí).
function dalsi(id, o = 1, jenCeka = true) {
  const all = peek('inbox'); if (!all || !id) return null;
  const cs = list(all, null).ms, i = cs.findIndex(c => c.ids.includes(id)), ok = c => !c.ids.includes(id) && (!jenCeka || ceka(c));
  if (o < 0) return i > 0 ? cs[i - 1] : null;
  return cs.slice(i + 1).find(ok) || (jenCeka ? cs.slice(0, Math.max(i, 0)).find(ok) : null) || null;
}
// Po vyřízení rovnou další. Jen když se člověk pořád dívá na tu, kterou vyřídil, a jede Nevyřízené; adresa se nahradí, Zpět vede na seznam.
function poVyrizeni(id, dal, text) {
  if (adresa().scr === 'prace') { dal = null; dispatchEvent(new CustomEvent('nk:vyrizeno', { detail: convOf(peek('inbox') || [], id)?.key || id })); } // Práce si další úkol vybere sama
  const a = adresa(), c = convOf(peek('inbox') || [], id), tady = a.scr === 'inbox' && !a.panel && view() === 'open' && (!a.id || (c?.ids || [id]).includes(a.id));
  toast(tady ? `${text} ${dal ? `Další: ${dal.od || dal.email || 'bez jména'}.` : 'Nic dalšího nečeká.'}` : text, { ico: 'send' });
  if (tady) { if (!a.id) ui.f.inAuto = dal?.last.id || null; else location.replace(dal ? '#/inbox/' + dal.last.id : '#/inbox'); }
  reload('inbox'); reload('overview'); obnov(c?.ids || [id]);
}
const NEVIME = 'Spojení vypadlo a nejde zjistit, jestli odpověď odešla. Neposílejte ji znovu, dokud se zpráva nenačte.';
const NEODESLO = ['SUPPORT_DRAFT_EMPTY', 'SUPPORT_CODE_WITHOUT_ACTION', 'ADMIN_SIGN_IN_REQUIRED', 'ADMIN_ROLE_INSUFFICIENT', 'ADMIN_MFA_REQUIRED', 'OFFLINE'];
// Schválení s kontrolou: ztracená odpověď serveru se nejdřív ověří čtením. Vrací 'ted' | 'driv', jinak chyba. Samo nic neopakuje.
export async function schval(msg, id, subject, body, akce) {
  try { await vcas(data.supportApprove(id, subject, body, akce)); return 'ted'; }
  catch (err) {
    if (NEODESLO.includes(err?.code)) throw err;
    const je = await odeslo(msg, id);
    if (je === null) throw Object.assign(new Error(NEVIME), { nejiste: true });
    if (je) return err?.code === 'SUPPORT_DRAFT_NOT_PENDING' ? 'driv' : 'ted';
    throw vypadek(err) ? new Error('Spojení vypadlo a odpověď neodešla. Text tu zůstal, zkuste to znovu.') : err;
  }
}
const videl = new Set(); // koncepty, které měl člověk na telefonu na obrazovce (tlačítko Odeslat je dole vidět pořád, dopis ne)
export const naDopis = box => { const ed = box?.querySelector('form.composer .rt-ed'), f = ed?.closest('form'); if (ed && ed.getBoundingClientRect().top < innerHeight - 160) videl.add(f.dataset.draft || f.dataset.arg); };
let predem = null; // konverzace načtená dopředu
let shownConv = null; // conversation on screen after the last render: on a phone it slides in once, not on every re-render
export default {
  title: () => 'Zprávy',
  render({ r }) {
    const res = use('inbox', data.inbox), all = res.data, cur = r.params[0];
    const head = lede => `<header class="page-head in-head"><div class="titles"><h1>Zprávy</h1><p class="sr">${lede}</p></div>
      <div class="actions">${WRITES ? '' : '<span class="muted small">Jen čtení</span>'}${(all || []).some(m => m.stav === 'awaiting_approval' && m.koncept?.stav === 'pending') ? `<button type="button" class="btn" data-act="ib-on" data-el="hromadna-kontrola">${icon('check', 18)}Hromadná kontrola</button>` : ''}${data.supportSeverityStats ? `<button type="button" class="btn btn-icon btn-quiet" data-act="sev-on" title="Závažnost zpráv" aria-label="Přehled závažnosti zpráv">${icon('pulse', 18)}</button>` : ''}<button type="button" class="btn btn-icon btn-quiet" data-act="in-reload" title="Obnovit" aria-label="Obnovit" ${res.busy ? 'disabled aria-busy="true"' : ''}>${icon('refresh', 18)}</button></div></header>`;
    if (!all) return `<div class="page inbox">${head(res.status === 'error' ? 'Zprávy se nepodařilo načíst.' : 'Načítám zprávy…')}
      <section class="card">${res.status === 'error' ? empty({ art: artSearch(), title: 'Data nejsou k dispozici', text: res.error?.message || '', action: '<button type="button" class="btn" data-act="in-reload">Zkusit znovu</button>' }) : '<div class="skeleton sk-block"></div>'}</section></div>`;
    if (IB.isOn()) return IB.render(all);
    if (ui.f.inSevOn && !cur) return ZV.prehled();
    // Wide screen (list + conversation + reply fit side by side) without a selected conversation: open the one waiting longest, so everything is there at first view.
    if (cur) ui.f.inNoAuto = false; // an explicit open re-enables auto-open
    const first = !cur && !ui.f.inNoAuto && innerWidth > 1240 ? prvni(all) : null, open = cur || first;
    const { ms, html, tagBtn } = list(all, open);
    const cs = conversations(all), wait = cs.filter(c => c.open.length && c.stav === 'awaiting_approval').length, rev = cs.filter(c => c.open.length && c.stav === 'needs_review').length, n = cs.filter(c => c.open.length).length, unread = cs.filter(c => c.open.length && convUnread(c)).length;
    const lede = (n ? [wait && `<b>${count(wait, 'konverzace čeká', 'konverzace čekají', 'konverzací čeká')}</b> na schválení odpovědi`, rev && `<b>${count(rev, 'konverzace potřebuje', 'konverzace potřebují', 'konverzací potřebuje')}</b> ruční kontrolu`, n - wait - rev > 0 && `${count(n - wait - rev, 'nová', 'nové', 'nových')} zpracovává Tužka`].filter(Boolean).join(', ') + '.' : 'Všem zákazníkům je odpovězeno.') + (unread ? ` Z${NB}nevyřízených ${count(unread, 'je nepřečtená', 'jsou nepřečtené', 'je nepřečtených')}.` : '');
    return `<div class="page inbox">${head(lede)}
      <section class="card inbox-card ${open ? 'has-conv' : ''}" data-el="inbox">
        <div class="inbox-list">
          <div class="seg seg-full" role="group" aria-label="Zobrazit" data-el="filtr-inbox">${VIEWS.map(([k, l]) => `<button type="button" aria-pressed="${view() === k}" data-act="view" data-arg="${k}">${l}${k === 'open' && n ? ` (${n})` : ''}${k === 'open' && unread ? `<span class="seg-new" title="Nepřečtené">${unread}</span>` : ''}</button>`).join('')}</div>
          <div class="in-find"><label class="search"><span class="sr">Hledat ve zprávách</span>${icon('search', 18)}<input class="input" data-search data-input="q" data-k="inbox-q" value="${esc(ui.q.inbox || '')}" placeholder="Hledat ve zprávách…" autocomplete="off"><kbd>/</kbd></label>${tagBtn}</div>
          ${html}
        </div>
        <div class="inbox-conv${open && open !== shownConv ? ' is-enter' : ''}"${open ? ` data-scroll="conv-page-${esc(open)}"` : ''}>${open ? conversation(open, all) : empty({ art: artInbox(), title: ms.length ? 'Vyberte zprávu' : 'Hotovo', text: ms.length ? (view() === 'open' ? 'Nejdéle čekající jsou nahoře v seznamu vlevo.' : '') : 'Žádná zpráva nečeká.' })}</div>
      </section>
    </div>`;
  },
  // Order panel beside the conversation: #/inbox/<message>/o/<order number>
  layer: ({ r }) => (r.params[1] === 'o' && r.params[2] ? orderDetail(r.params[2], '#/inbox/' + r.params[0]) : r.params[1] === 'z' && r.params[2] && data.sessionDetail ? custDetail(r.params[2], '#/inbox/' + r.params[0]) : ''),
  escape: r => {
    const a = document.activeElement; if (!r.params[1] && a?.closest?.('.page.inbox .composer')) { a.blur(); return true; } // Esc v dopise jen opustí pole
    if (!r.params[1] && innerWidth > 1240) { // široké okno samo otevírá první konverzaci, Esc by tak hodil na jiného zákazníka
      if (document.querySelector('.page.inbox .inbox-list')?.getClientRects().length) return true;
      ui.f.inNoAuto = true; return false; // 1366 px: seznam je schovaný, Esc ho ukáže
    }
    if (r.params[1] !== 'o' && r.params[1] !== 'z') return false; location.hash = '#/inbox/' + r.params[0]; return true; },
  act: {
    ...IB.act,
    ...PT.act,
    ...PM.act,
    ...PR.act,
    ...adresaAct,
    ...Object.fromEntries(Object.entries(O.act).filter(([k]) => /^(o-print|o-addr|o-cancel|o-inv|discuss)/.test(k))),
    view: el => { ui.f.inbox = el.dataset.arg; set({}); },
    'in-tag': el => { ui.f.inTag = el.dataset.arg || ''; set({}); },
    'in-sev': async el => {
      const p = Number(el.value); el.disabled = true;
      try { await data.supportSeverity(el.dataset.arg.split(','), p); toast(`Závažnost změněna na P${p}`, { ico: 'check' }); reload('inbox'); reload('sev-stats'); }
      catch (err) { toast(hlaska(err, 'Závažnost se nepodařilo změnit.'), { tone: 'warn', ico: 'alert', ms: 7000 }); el.disabled = false; set({}); }
    },
    'in-sevf': el => { const p = Number(el.dataset.arg); ui.f.inSev = ui.f.inSev === p ? 0 : p; set({}); },
    'sev-on': () => { ui.f.inSevOn = true; reload('sev-stats'); if (location.hash !== '#/inbox') location.hash = '#/inbox'; set({}); },
    'sev-off': () => { ui.f.inSevOn = false; set({}); },
    'in-reload': () => { reload('inbox'); obnov(); },
    'in-vic': el => { ui.f.inVic = Number(el.dataset.arg); set({}); },
    'in-file': async el => {
      const e = ed()[el.dataset.draft]; if (!e) return;
      if (e.sending) { el.value = ''; toast('Odpověď se právě odesílá, přílohy už nejde měnit.', { ico: 'alert' }); return; }
      const picked = [...(el.files || [])].slice(0, 5 - e.files.length); el.value = '';
      if (!picked.length) return;
      e.busy = true; set({});
      try { for (const f of picked) e.files.push(await data.supportUpload(el.dataset.draft, f)); }
      catch (err) { toast(hlaska(err, 'Nahrání se nepovedlo.'), { tone: 'warn', ico: 'alert', ms: 7000 }); }
      finally { e.busy = false; ulozUpravu(el.dataset.draft); set({}); }
    },
    'in-unkeep': el => { const id = el.dataset.arg, e = ed()[id]; if (!e || e.sending) return; e.prev = e.body; e.body = e.puvodni; e.restored = false; ulozUpravu(id); set({}); },
    'in-prev': el => { const id = el.dataset.arg, e = (el.dataset.druh === 'new' ? nw() : ed())[id]; if (!e || e.prev == null || e.sending || e.busy) return; [e.body, e.prev] = [e.prev, e.body]; if (el.dataset.druh === 'new') keepNew(id, e); else ulozUpravu(id); set({}); },
    'in-zb-dat': el => {
      const id = el.dataset.id, key = el.dataset.arg, nova = el.dataset.druh === 'new', e = (nova ? nw() : ed())[id], v = textKlic(key); if (!e || !v || e.sending || e.busy) return;
      if (e.body.trim() && e.body !== v.body) e.prev = e.body;
      e.body = v.body; if (v.nejiste) e.nejiste = { msg: v.msg, ...v.nejiste }; if (nova) { e.open = true; keepNew(id, e); } else ulozUpravu(id);
      zahodZbytek(key); if (key.startsWith('atelier.inbox.new:')) delete nw()[key.slice(18)]; set({}); },
    'in-zb-pryc': el => { zahodZbytek(el.dataset.arg); if (el.dataset.arg.startsWith('atelier.inbox.new:')) delete nw()[el.dataset.arg.slice(18)]; set({}); },
    'in-file-x': el => { const e = ed()[el.dataset.draft]; if (!e || e.sending) return; e.files.splice(Number(el.dataset.arg), 1); ulozUpravu(el.dataset.draft); set({}); },
    'in-action': el => { const e = ed()[el.dataset.draft]; if (!e) return; e.actions = el.checked ? [...new Set([...e.actions, el.dataset.arg])] : e.actions.filter(x => x !== el.dataset.arg); },
    'in-new': el => { const id = el.dataset.arg; newForm({ id, predmet: zprava(id).data?.predmet }); nw()[id].open = true; set({}); if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => { const x = document.querySelector('[data-k="nw-body-ed"]'); if (x) { x.focus(); getSelection().selectAllChildren(x); getSelection().collapseToEnd(); } }, 0); },
    'in-new-x': el => { const id = el.dataset.arg, f = nw()[id]; if (!f || f.busy) return; if (f.body.trim()) f.open = false; else { delete nw()[id]; unkeepNew(id); } set({}); }, // text se jen odloží; nikdy během odesílání
    'in-new-send': async form => {
      const id = form.dataset.arg, key = form.dataset.key, f = nw()[id]; if (!f || f.busy || !f.body.trim() || !f.subject.trim()) return;
      if (tz(key).sending) { toast('V konverzaci se právě odesílá, počkejte.', { ico: 'alert' }); return; } // one send per conversation
      if (tuzkaPise(key)) return;
      const pole = nevyplneno(f.body, []); if (pole.length) { toast(`V textu zůstalo nevyplněné ${pole[0]}. Doplňte ho, nebo smažte.`, { tone: 'warn', ico: 'alert', ms: 7000 }); return; }
      const m = zprava(id).data, to = m?.email || 'zákazníkovi', subject = f.subject.trim(), body = f.body.trim(), pred = snimek(f, key); // zmrazeno před potvrzením
      if (!(await confirm({ title: 'Odeslat zprávu?', ok: 'Odeslat', el: 'potvrdit-novou', body: `<p><b>${esc(to)}</b>${m?.od ? ` (${esc(m.od)})` : ''}</p>${notePotvrd(id)}${planList(key)}` }))) return;
      if (f.busy || tz(key).sending) return; // another send started while the dialog was open
      if (nw()[id] !== f || tz(key).busy || snimek(f, key) !== pred) { zmenaTextu(); set({}); return; }
      const t = tz(key), dal = dalsi(id);
      f.busy = 'send'; t.sending = true; set({});
      const hotovo = () => { delete nw()[id]; unkeepNew(id); delete (ui.f.inTz || {})[key]; poVyrizeni(id, dal, 'Zpráva odejde do minuty.'); };
      let koncept = null;
      try {
        if (f.nejiste) { // minule se nedalo zjistit, jestli odešla: nejdřív to zjistit, teprve pak posílat
          const kam = f.nejiste.msg || id, je = await odeslo(kam, f.nejiste.koncept); if (je === null) throw new Error(NEVIME);
          const stejna = stejny(f.nejiste.body, body); f.nejiste = null; keepNew(id, f);
          if (je && stejna && kam !== id) { delete nw()[id]; unkeepNew(id); reload('inbox'); obnov([kam, id]); toast('Tahle zpráva už zákazníkovi odešla, podruhé nic neodešlo. Čeká ještě jeho novější zpráva.', { ico: 'alert', ms: 9000 }); return; }
          if (je && stejna) { zmenaKonverzaci([id]); hotovo(); return; }
          if (je) { obnov([id]); throw new Error('Předchozí verze už odešla. Tuhle můžete poslat jako další zprávu.'); }
        }
        if (!(await runPlan(key))) return;
        koncept = await vcas(data.supportCompose(id, subject, body)); t.from = koncept;
        await schval(id, koncept, subject, body, []);
        zmenaKonverzaci([id], koncept); hotovo();
      } catch (err) {
        if (!koncept && vypadek(err)) { const k = await vcas(data.message(id), 15000).then(d => d.koncepty?.[0], () => null); if (k?.stav === 'pending' && stejny(k.text, body)) koncept = t.from = k.id; } // ztratila se jen odpověď serveru, koncept vznikl
        if (err.nejiste) { f.nejiste = { msg: id, koncept, body }; keepNew(id, f); obnov([id]); }
        else if (koncept) { delete nw()[id]; unkeepNew(id); reload('inbox'); obnov([id]); } // text už je na serveru jako koncept, nabídne se k odeslání
        if (!koncept && vypadek(err)) obnov([id]);
        toast((!koncept && vypadek(err) ? 'Spojení vypadlo. Zpráva neodešla, text tu zůstal.' : vypadek(err) ? 'Spojení vypadlo.' : hlaska(err, 'Odeslání se nepovedlo.')) + (koncept && !err.nejiste ? ' Zpráva neodešla, text zůstal jako koncept. Zkontrolujte ho a odešlete.' : ''), { tone: 'warn', ico: 'alert', ms: 9000 });
      } finally { f.busy = ''; t.sending = false; set({}); }
    },
    'in-tz': async el => {
      const key = el.dataset.arg, t = tz(key); if (t.busy) return;
      if (t.sending) { toast('Odpověď se právě odesílá, Tužka ji teď nepřepíše.', { ico: 'alert' }); return; }
      if (!t.ask) { // first click only shows the optional instruction field; kurzor hned do něj, jinak se pokyn napíše do dopisu zákazníkovi
        const psal = !!document.activeElement?.closest?.('.rt-ed'); t.ask = true; set({});
        if (psal || !matchMedia('(pointer: coarse)').matches) setTimeout(() => document.querySelector(':is(.page.inbox,.ukol) [data-input="tz-note"]')?.focus(), 0);
        return;
      }
      t.busy = true; set({});
      try {
        const r = await data.tuzkaMail(el.dataset.ids.split(','), t.note.trim());
        if (!r.text) throw new Error('Tužka nevrátila text mailu.');
        if (t.sending || tz(key) !== t) { toast('Odpověď se mezitím odeslala, návrh Tužky jsem zahodil.', { ico: 'alert', ms: 6000 }); return; }
        t.shrnuti = r.shrnuti; t.kroky = r.kroky.map(p => ({ ...p, on: true, state: '' }));
        const live = el.dataset.live, last = el.dataset.last; t.from = live || ''; // plán patří k tomuhle konceptu, další překreslení ho nesmí zahodit
        if (live && ed()[live]) { const e = ed()[live]; if (e.body.trim() && e.body !== r.text) e.prev = e.body; e.body = r.text; e.restored = false; keep(live, e); }
        else { const m = zprava(last).data; const f = nw()[last] ||= { subject: brandSubject(m?.predmet, m?.objednavka), body: '', hint: '', busy: '' }; if (f.body.trim() && f.body !== r.text) f.prev = f.body; f.open = true; f.body = r.text; keepNew(last, f); }
      } catch (err) { toast(hlaska(err, 'Tužka teď odpověď nepřipravila.'), { tone: 'warn', ico: 'alert', ms: 8000 }); }
      finally { t.busy = false; set({}); }
    },
    'tz-step': el => { const t = tz(el.dataset.key), p = t.kroky[Number(el.dataset.arg)]; if (t.sending) { el.checked = !!p?.on; return; } if (p) p.on = el.checked; set({}); }, // the send button counts the checked changes
    'in-copy': el => { navigator.clipboard?.writeText(el.dataset.arg).then(() => toast('E-mail zkopírován.', { ico: 'check' }), () => toast(el.dataset.arg, { ico: 'mail' })); },
    'in-gal': el => { const g = (ui.f.inGal ||= {}); g[el.dataset.arg] = !g[el.dataset.arg]; set({}); },
    'in-light': async el => { const p = el.dataset.arg; if (!p) return; const u = await data.signed(p).catch(() => null); if (u) lightbox(u, el.title || 'Portrét'); else toast('Náhled se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' }); },
    'in-tags-toggle': () => { ui.f.inTagsOpen = !ui.f.inTagsOpen; set({}); },
    'in-unread': el => { const st = seenState(), k = pfx(el.dataset.arg); st.ids.delete(k); st.force.add(k); seenSave(); toast('Označeno jako nepřečtené', { ico: 'mail' }); ui.f.inNoAuto = true; location.hash = '#/inbox'; }, // no auto-open, it would mark it read again
    'in-answered': async el => {
      const ids = el.dataset.arg.split(',').filter(Boolean);
      if (!(await confirm({ title: 'Vyřídit bez odpovědi?', ok: 'Vyřídit', el: 'potvrdit-odpovezene', body: '<p>Zákazníkovi nic neodejde, neodeslaný koncept se zahodí.</p>' }))) return;
      const dal = dalsi(ids[0]), zamcene = [], ok = []; el.disabled = true;
      try { for (const id of ids) await vcas(data.supportSetStatus(id, 'answered')).then(() => ok.push(id), err => { if (err.code !== 'SUPPORT_STATUS_LOCKED') throw err; zamcene.push(id); });
        if (zamcene.length) { zmenaKonverzaci(ok); reload('inbox'); obnov(ids); toast('Vyřídit teď nejde všechno: odpověď se právě odesílá nebo ji Tužka zpracovává. Zkuste to za minutu.', { tone: 'warn', ico: 'alert', ms: 8000 }); return; }
        zmenaKonverzaci(ok); poVyrizeni(ids[0], dal, 'Vyřízeno bez odpovědi.'); }
      catch (err) { el.disabled = false; reload('inbox'); obnov(ids); toast(hlaska(err, 'Označení se nepovedlo.'), { tone: 'warn', ico: 'alert', ms: 7000 }); }
    },
    'in-approve': async form => {
      const id = form.dataset.draft, msg = form.dataset.arg, key = form.dataset.key, e = ed()[id]; if (!e || !e.body.trim() || !e.subject.trim()) return;
      if (e.sending || konceptOdeslan(id) || tz(key).sending) return; // one send per conversation
      if (tuzkaPise(key)) return;
      if (e.busy) { toast('Počkejte, až se nahrají přílohy.', { ico: 'alert' }); return; } // otherwise the reply leaves without (some) attachments
      const pole = nevyplneno(e.body, e.actions); if (pole.length) { toast(`V textu zůstalo nevyplněné ${pole[0]}. Doplňte ho, nebo smažte.`, { tone: 'warn', ico: 'alert', ms: 7000 }); return; }
      if (PHONE.matches && !videl.has(id)) { videl.add(id); const box = form.closest('.inbox-conv,.uk-okno'); if (box) box.scrollTop += form.getBoundingClientRect().top - (box.querySelector('.conv-head')?.offsetHeight || 0) - 8; toast('Tady je odpověď. Zkontrolujte ji a odešlete.', { ico: 'eye', ms: 3000 }); return; }
      const m = zprava(msg).data, to = m?.email || 'zákazníkovi', others = (form.dataset.others || '').split(',').filter(Boolean);
      const nazev = a => (AKCE[a.druh] || a.druh) + akceCastka(a), navrzene = (m?.koncepty || []).find(k => k.id === id)?.akce?.filter(a => a.stav === 'proposed') || [], ano = navrzene.filter(a => e.actions.includes(a.id)), ne = navrzene.filter(a => !e.actions.includes(a.id));
      const subject = e.subject.trim(), body = e.body.trim(), actions = [...e.actions], files = [...e.files], pred = snimek(e, key); // zmrazeno před potvrzením
      if (!(await confirm({ title: 'Odeslat odpověď?', ok: 'Odeslat', el: 'potvrdit-odpoved', body: `<p><b>${esc(to)}</b>${m?.od ? ` (${esc(m.od)})` : ''}</p>${notePotvrd(msg)}${planList(key)}${ano.length ? `<p>Provede se i: ${ano.map(nazev).join(', ')}.</p>` : ''}${ne.length ? `<p class="txt-bad">Nezaškrtnuto, neprovede se: ${ne.map(nazev).join(', ')}.</p>` : ''}${files.length ? `<p>Přiloží se ${count(files.length, 'soubor', 'soubory', 'souborů')}.</p>` : ''}${others.length ? '<p>Ostatní zprávy v konverzaci se označí jako odpovězené.</p>' : ''}` }))) return;
      if (e.busy) { toast('Počkejte, až se nahrají přílohy.', { ico: 'alert' }); return; } // an upload started while the dialog was open
      if (e.sending || tz(key).sending) return;
      if (ed()[id] !== e || tz(key).busy || snimek(e, key) !== pred) { zmenaTextu(); set({}); return; }
      const t = tz(key), dal = dalsi(msg), cela = convOf(peek('inbox') || [], msg)?.ids || [msg];
      let odesila = false;
      e.sending = true; t.sending = true; set({}); // locks attachments and the send button for the whole operation (steps, files, approve)
      try {
        if (e.nejiste?.koncept) { // text převzatý z odpovědi, u které se nevědělo, jestli odešla
          const n = e.nejiste, je = await odeslo(n.msg || msg, n.koncept); if (je === null) throw new Error(NEVIME);
          e.nejiste = null;
          if (je && stejny(n.body, body)) { e.prev = null; e.body = e.puvodni; e.restored = false; ulozUpravu(id); throw new Error('Tenhle text už zákazníkovi odešel, podruhé nic neodešlo. V poli je zase koncept od Tužky.'); }
          ulozUpravu(id); if (je) throw new Error('Předchozí verze textu už odešla. Zkontrolujte, jestli chcete poslat i tuhle.');
        }
        if (!(await runPlan(key))) return;
        if (data.supportDraftFiles) await vcas(data.supportDraftFiles(id, files)); // always, an empty list too: clears files saved by an earlier failed attempt
        odesila = true;
        const jak = await schval(msg, id, subject, body, actions);
        if (jak === 'driv' && !e.nejiste) { reload('inbox'); obnov([msg, ...others]); zmenaKonverzaci([msg], id); if (e.body.trim() === (m?.koncepty?.[0]?.text || '').trim()) zapomenUpravu(id); toast('Na tuhle zprávu už odpověděl někdo jiný. Podruhé nic neodešlo.', { tone: 'warn', ico: 'alert', ms: 9000 }); return; }
        const k = (peek('message:' + msg)?.koncepty || []).find(x => x.id === id); if (k) Object.assign(k, { stav: 'approved', text: body, predmet: subject });
        zapomenUpravu(id); zahodNove(cela, body); delete (ui.f.inTz || {})[key]; zmenaKonverzaci([msg, ...others], id);
        poVyrizeni(msg, dal, 'Odpověď odejde do minuty.');
        // Ostatní zprávy konverzace až po přechodu na další, ať se nečeká; chybu ukázat.
        Promise.all(others.map(o => vcas(data.supportSetStatus(o, 'answered')).then(() => 0, () => 1))).then(ch => { const n = ch.reduce((x, y) => x + y, 0); if (n) toast(`Odpověď odešla, ale ${count(n, 'další zprávu', 'další zprávy', 'dalších zpráv')} téhož zákazníka se nepodařilo označit jako vyřízené.`, { tone: 'warn', ico: 'alert', ms: 9000 }); if (others.length) { reload('inbox'); obnov(others); } });
      } catch (err) {
        if (/^SUPPORT_DRAFT_NOT_/.test(err.code || '')) { reload('inbox'); obnov([msg]); }
        if (err.nejiste) { e.nejiste = true; obnov([msg]); }
        toast(!odesila && vypadek(err) ? 'Spojení vypadlo. Odpověď neodešla, text tu zůstal.' : hlaska(err, 'Schválení se nepovedlo.'), { tone: 'warn', ico: 'alert', ms: 9000 });
      } finally { e.sending = false; t.sending = false; set({}); }
    },
  },
  after({ r }) {
    shownConv = r.params[0] || null;
    document.querySelectorAll('.inbox textarea[data-autosize]').forEach(grow);
    // Konverzace se otevře na nejnovější zprávě (Jakub 18. 12.); když je delší než okno, od jejího začátku. Nové zprávy se sledují, jen když jste dole.
    const ms = document.querySelector('.inbox .conv .msgs[data-scroll]'); if (!ms) return;
    const k = ms.dataset.scroll, tel = PHONE.matches, box = tel ? ms.closest('.inbox-conv') : ms, n = ms.children.length, st0 = OPENED.get(k), chybi = !!ms.querySelector('[data-el="zprava-chybi"]');
    const id = r.params[0] || ui.f.inAuto, c = convOf(peek('inbox') || [], id), uZpravy = c && ms.querySelector(`[data-m="${CSS.escape(c.open[0]?.id || c.last.id)}"]`), cil = uZpravy?.previousElementSibling?.matches('.in-pozn') ? uZpravy.previousElementSibling : uZpravy;
    const umisti = () => { const dolu = box.scrollHeight, hlava = tel ? box.querySelector('.conv-head')?.offsetHeight || 0 : 0, start = cil?.isConnected ? cil.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - hlava - 12 : dolu; box.scrollTop = tel ? start : Math.min(dolu, start); };
    const uDna = () => ms.scrollHeight - ms.scrollTop - ms.clientHeight < 160;
    const near = st0 && uDna();
    if (!st0 || !st0.cele || (!tel && n > st0.n && st0.atEnd)) { umisti(); ms.querySelectorAll('img').forEach(im => { if (!im.complete) im.addEventListener('load', () => { if (OPENED.get(k)?.sleduj) umisti(); }, { once: true }); }); }
    OPENED.set(k, { n, cele: st0?.cele || !chybi, sleduj: !st0 || st0.sleduj, atEnd: !st0 || near || (n > (st0.n ?? 0) && st0.atEnd) });
    if (!box.dataset.follow) { box.dataset.follow = '1'; const ruka = () => { const v = OPENED.get(k); if (v) v.sleduj = false; }; box.addEventListener('wheel', ruka, { passive: true }); box.addEventListener('touchmove', ruka, { passive: true }); box.addEventListener('scroll', () => { const v = OPENED.get(k); if (v) v.atEnd = uDna(); if (tel) naDopis(box); }, { passive: true }); }
    if (tel) naDopis(box);
    // Další na řadě se načte dopředu, jen jednou a až když je tahle celá: po odeslání je pak hned vidět.
    if (view() === 'open' && c && !chybi) { const dal = dalsi(id); if (dal && dal.key !== predem) { predem = dal.key; for (const i of dal.ids) if (!peek('message:' + i)) zprava(i); } }
  },
  // J / K = další a předchozí konverzace, R = psát odpověď.
  keys(e) {
    if (IB.keys(e) || IB.isOn() || e.repeat && e.key.toLowerCase() === 'r') return;
    const k = e.key.toLowerCase(), a = adresa(), id = a.id || ui.f.inAuto, tady = convOf(peek('inbox') || [], id);
    if (tady && tz(tady.key).ask) return; // otevřený pokyn pro Tužku: písmena patří do něj, ne zkratkám
    if (k === 'r') { const x = document.querySelector('.inbox .rt-ed') || document.querySelector('.inbox [data-act="in-new"]'); if (x) { e.preventDefault(); x.matches('button') ? x.click() : x.focus(); } return; }
    if (k !== 'j' && k !== 'k') return;
    const cil = id ? dalsi(id, k === 'j' ? 1 : -1, false) : list(peek('inbox') || [], null).ms[0]; if (!cil) return;
    e.preventDefault(); if (a.id) location.replace('#/inbox/' + cil.last.id); else location.hash = '#/inbox/' + cil.last.id;
    setTimeout(() => document.querySelector('.inbox .thread.is-active')?.scrollIntoView({ block: 'nearest' }), 0);
  },
  input: {
    ...PT.input,
    ...PM.input,
    ...PR.input,
    ...IB.input,
    'o-addr': O.input['o-addr'], 'o-cancel': O.input['o-cancel'], 'o-inv': O.input['o-inv'], sm: O.input.sm,
    q: el => { ui.q.inbox = el.value; set({}); },
    'nw-subj': el => { const f = nw()[el.dataset.arg]; if (f) { const had = !!f.subject.trim(); f.subject = el.value; keepNew(el.dataset.arg, f); if (had !== !!el.value.trim()) set({}); } },
    'tz-note': el => { tz(el.dataset.arg).note = el.value; },
    'nw-body': el => { grow(el); const f = nw()[el.dataset.arg]; if (f) { const had = !!f.body.trim(); f.body = el.value; keepNew(el.dataset.arg, f); if (had !== !!el.value.trim()) set({}); } },
    'in-subj': el => { const e = ed()[el.dataset.arg]; if (e) { const had = !!e.subject.trim(); e.subject = el.value; keep(el.dataset.arg, e); if (had !== !!el.value.trim()) set({}); } },
    'in-body': el => { grow(el); const e = ed()[el.dataset.arg]; if (e) { const had = !!e.body.trim(); e.body = el.value; keep(el.dataset.arg, e); if (had !== !!el.value.trim()) set({}); } },
  },
};
