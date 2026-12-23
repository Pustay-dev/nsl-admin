// Týmový chat (Jakub 18. 12.): konverzace podle témat jako skupiny v Signalu. Text, fotky, hlasovky,
// diktování (slova se ukazují živě; kde prohlížeč neumí, nahraje se a přepíše na našem serveru).
// Čas zprávy je skrytý, ukáže se tažením konverzace doleva (jako Instagram).
// Data: private.team_chat_* přes admin_chat_* RPC, soubory v bucketu team-chat. Živě přes Realtime kanál 'team-chat'
// (DB pošle id nové zprávy / přečtení), pojistka: otevřená konverzace á 4 s, počty nepřečtených á 8 s (se spojením á 30 s).
import { ui, set, toast, confirm, empty, refresh, drawer } from '../ui.js';
import { lightbox } from './objednavky.js';
import { esc, time, dateLong, daysAgo } from '../format.js';
import { icon, emojiIcon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { go } from '../router.js';
import { muteButton, chatMuted } from '../push.js';
import { auth } from '../auth.js';

const st = () => (ui.f.chat ||= { draft: {} });
// openId = konverzace, která je právě otevřená (po otevření se jednou nastaví pozice: oddělovač „Nové zprávy“, jinak úplně dolů)
const S = { conv: new Map(), urls: new Map(), rec: null, dict: null, stick: true, pendingRefresh: false, openId: null, needPos: false, live: false,
  sr: { q: '', rows: null, busy: false }, jump: null };
const EMOJI = ['💬', '🖨️', '📦', '🚚', '📣', '🎨', '🖼️', '✨', '💰', '🛍️', '🛠️', '📞', '✉️', '👥', '❤️', '⭐', '🎄', '🌍', '⏰', '😊'];
const on = () => !!data.chatThreads;
const curId = () => { const m = location.hash.match(/^#\/chat\/([0-9a-f-]{36})/); return m ? m[1] : null; };
const playing = () => [...document.querySelectorAll('.chat audio')].some(a => !a.paused);
const soft = () => { if (playing()) { S.pendingRefresh = true; return; } refresh(); };

// ---------- data ----------
function conv(id) {
  let c = S.conv.get(id);
  if (!c) { c = { list: [], last: 0, loaded: false, busy: false, err: null }; S.conv.set(id, c); pull(id); }
  return c;
}
// Kdo kam dočetl (přečtení jako v Messengeru): stahuje se spolu se zprávami, nejvýš jednou za 8 s.
async function pullReads(id, c) {
  if (!data.chatReads || Date.now() - (c.readsAt || 0) < 8000) return false;
  c.readsAt = Date.now();
  try { const r = await data.chatReads(id); const k = JSON.stringify(r); if (k === c.readsKey) return false; c.reads = r; c.readsKey = k; return true; } catch { return false; }
}
async function pull(id) {
  const c = S.conv.get(id); if (!c || c.busy) return;
  c.busy = true;
  if (c.loaded) pullReads(id, c).then(ch => { if (ch && curId() === id) soft(); });
  try {
    const rows = await data.chatMessages(id, c.last);
    const first = !c.loaded; c.loaded = true; c.err = null;
    if (rows?.length) {
      c.list = c.list.filter(m => !m.temp).concat(rows.filter(r => !c.list.some(m => m.id === r.id)));
      c.last = Math.max(c.last, ...rows.map(r => r.id));
      reload('chat-unread'); reload('chat-threads');
      soft();
    } else if (first) soft();
  } catch (e) { c.err = e; if (!c.loaded) soft(); }
  finally { c.busy = false; if (c.awaitOpen && c.loaded) { c.awaitOpen = false; markNew(c); soft(); } }
}
// Oddělovač „Nové zprávy“ (Jakub 18. 12.): kolik zpráv od ostatních bylo nepřečtených při otevření (počet ze seznamu
// konverzací); po prvním stažení od otevření je seznam úplný, takže stačí odpočítat od konce.
function markNew(c) {
  let n = c.newCount || 0, at = null; c.newFrom = null;
  if (!n) return;
  for (let i = c.list.length - 1; i >= 0 && n > 0; i--) { const m = c.list[i]; if (m.mine || m.temp) continue; at = m.id; n--; }
  c.newFrom = at;
}
function openConv(id, t) {
  const c = conv(id);
  if (S.openId === id) return c;
  S.openId = id; S.needPos = true; S.stick = true;
  c.newCount = t?.unread || 0; c.newFrom = null; c.awaitOpen = true;
  if (c.loaded) setTimeout(() => pull(id));
  return c;
}
setInterval(() => { const id = curId(); if (id && document.visibilityState === 'visible' && on()) pull(id); }, 4000);
addEventListener('visibilitychange', () => { const id = curId(); if (id && document.visibilityState === 'visible' && on()) pull(id); });
const url = path => {
  if (!path) return null;
  if (S.urls.has(path)) return S.urls.get(path);
  S.urls.set(path, null);
  data.chatUrl(path).then(u => { if (u) { S.urls.set(path, u); soft(); } });
  return null;
};

// ---------- html ----------
const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`).replace(/(^|\s)#(\d{4,5})\b/g, '$1<a href="#/objednavky/$2">#$2</a>');
const dayLabel = t => { const d = daysAgo(t); return d === 0 ? 'Dnes' : d === 1 ? 'Včera' : dateLong(t); };
// Profilovka místo jména (Jakub 18. 12.): jméno je jen v popisku pro čtečku a po podržení myši.
const av = (name, avatar, cls = '') => (avatar ? `<img class="av av-img ${cls}" src="${esc(avatar)}" alt="${esc(name || '')}" title="${esc(name || '')}">` : `<span class="av lilac ${cls}" role="img" aria-label="${esc(name || '')}" title="${esc(name || '')}">${esc((name || '?')[0].toUpperCase())}</span>`);
// Obrázek konverzace: vlastní fotka, jinak ikona.
const tav = (t, s = 20, cls = '') => (t.photo ? `<img class="ct-emo ct-photo ${cls}" src="${esc(t.photo)}" alt="">` : `<span class="ct-emo ${cls}" aria-hidden="true">${emojiIcon(t.emoji || '💬', s)}</span>`);
const kindTxt = k => (k === 'image' ? `${icon('image', 14)} Fotka` : k === 'voice' ? `${icon('mic', 14)} Hlasovka` : k === 'file' ? `${icon('download', 14)} Soubor` : '');
const dur = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function bodyHtml(m) {
  if (m.kind === 'image') {
    const u = m.local || url(m.path);
    return `${u ? `<a class="cm-imgl" href="${esc(u)}" target="_blank" rel="noopener"><img class="cm-img" src="${esc(u)}" alt="Fotka" loading="lazy"></a>` : '<span class="cm-img cm-img-wait"></span>'}${m.body ? `<div class="cm-txt">${linkify(m.body)}</div>` : ''}`;
  }
  if (m.kind === 'voice') {
    const u = m.local || url(m.path);
    return `<div class="cm-voice${u ? '' : ' is-wait'}"><button type="button" class="vp-btn" data-act="chat-play" ${u ? '' : 'disabled'} aria-label="Přehrát hlasovku">${icon('play', 18)}${icon('pause', 18)}</button>
      <span class="vp-bar" aria-hidden="true"><span class="vp-fill"></span></span><span class="vp-t tnum">${dur(m.duration_s)}</span>${u ? `<audio preload="metadata" src="${esc(u)}" data-vp></audio>` : ''}</div>`;
  }
  if (m.kind === 'file') { const u = url(m.path); return `${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${icon('download', 16)} Soubor</a>` : 'Soubor'}${m.body ? `<div class="cm-txt">${linkify(m.body)}</div>` : ''}`; }
  return `<div class="cm-txt">${linkify(m.body)}</div>`;
}

function messagesHtml(list, reads = [], newFrom = null) {
  let out = '', prev = null, day = '';
  // přečtení: každého člověka ukážeme jen u poslední zprávy, kterou viděl
  const seenAt = new Map();
  for (const r of reads) { let at = null; for (const m of list) if (!m.temp && m.id <= r.last_read_id) at = m.id; if (at != null && !(list.find(m => m.id === at)?.author === r.email)) (seenAt.get(at) || seenAt.set(at, []).get(at)).push(r); }
  for (const m of list) {
    const t = Date.parse(m.created_at), dk = new Date(t).toDateString();
    if (dk !== day) { out += `<div class="cm-day"><span>${esc(dayLabel(t))} ${esc(time(t))}</span></div>`; day = dk; prev = null; }
    else if (prev && t - Date.parse(prev.created_at) > 60 * 60e3) { out += `<div class="cm-day"><span>${esc(time(t))}</span></div>`; prev = null; }
    if (m.id === newFrom) { out += '<div class="cm-new" data-cm-new><span>Nové zprávy</span></div>'; prev = null; }
    const cont = prev && prev.author === m.author && t - Date.parse(prev.created_at) < 10 * 60e3;
    out += `<div class="cm-row${m.mine ? ' mine' : ''}" data-mid="${m.id}"><div class="cm${m.mine ? ' mine' : ''}${cont ? ' cont' : ''}${m.temp ? ' temp' : ''}" data-el="zprava"${m.mine && !m.temp ? ` data-mine="${m.id}"` : ''}>
      ${!m.mine ? (cont ? '<span class="av-gap"></span>' : av(m.name, m.avatar, 'cm-av')) : ''}
      <div class="cm-col">
        <div class="cm-b" title="${esc(time(t))}">${bodyHtml(m)}${m.mine && !m.temp ? `<button type="button" class="cm-del" data-act="chat-hide" data-arg="${m.id}" aria-label="Smazat zprávu" title="Smazat">${icon('trash', 13)}</button>` : ''}</div></div>
    </div><time class="cm-t tnum">${m.temp ? '…' : esc(time(t))}</time></div>`;
    const seen = seenAt.get(m.id);
    if (seen) out += `<div class="cm-seen" aria-label="Přečetli: ${esc(seen.map(r => r.name).join(', '))}">${seen.slice(0, 5).map(r => av(r.name, r.avatar, 'cm-seen-av')).join('')}</div>`;
    prev = m;
  }
  return out;
}

// ---------- hledání ve všech zprávách (Jakub 18. 12.) ----------
const fold = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function snippet(text, q) {
  const t = String(text || ''), i = fold(t).indexOf(fold(q).trim());
  if (i < 0) return esc(t.slice(0, 120));
  const a = Math.max(0, i - 40), b = Math.min(t.length, i + q.trim().length + 70);
  return `${a ? '…' : ''}${esc(t.slice(a, i))}<mark>${esc(t.slice(i, i + q.trim().length))}</mark>${esc(t.slice(i + q.trim().length, b))}${b < t.length ? '…' : ''}`;
}
let srT = 0;
function runSearch(q) {
  clearTimeout(srT); S.sr.q = q;
  if (q.trim().length < 2 || !data.chatSearch) { S.sr.rows = null; return; }
  S.sr.busy = true;
  srT = setTimeout(async () => {
    try { const rows = await data.chatSearch(q.trim()); if (S.sr.q === q) { S.sr.rows = rows || []; S.sr.busy = false; refresh(); } }
    catch (e) { if (S.sr.q === q) { S.sr.rows = []; S.sr.busy = false; S.sr.err = e.message; refresh(); } }
  }, 260);
}
function searchHtml() {
  const q = st().q || '', rows = S.sr.rows;
  if (!rows) return `<p class="muted chat-none">${S.sr.busy ? 'Hledám…' : ''}</p>`;
  if (!rows.length) return `<p class="muted chat-none">Nic nenalezeno pro „${esc(q.trim())}“.</p>`;
  return `<p class="cs-n muted small">${rows.length >= 40 ? 'Posledních 40 zpráv' : rows.length === 1 ? '1 zpráva' : rows.length < 5 ? rows.length + ' zprávy' : rows.length + ' zpráv'}</p>` + rows.map(r => `<button type="button" class="ct cs-hit" data-act="chat-jump" data-arg="${esc(r.thread_id)}" data-mid="${r.id}">
    ${tav({ photo: r.thread_photo, emoji: r.thread_emoji })}
    <span class="ct-main"><span class="ct-top"><b class="trunc">${esc(r.thread_title || '')}</b><span class="muted small">${esc(daysAgo(Date.parse(r.created_at)) === 0 ? time(Date.parse(r.created_at)) : dayLabel(Date.parse(r.created_at)))}</span></span>
      <span class="ct-last muted">${r.mine ? '<span class="ct-me">Vy:</span>' : av(r.name, r.avatar, 'ct-av')}<span class="cs-snip">${r.kind === 'voice' ? icon('mic', 13) + ' ' : ''}${snippet(r.body, q)}</span></span></span></button>`).join('');
}

function listHtml(threads, id) {
  return `<aside class="chat-list" data-el="konverzace">
    <div class="chat-list-head"><h1 class="grow">Chat</h1><button type="button" class="btn btn-primary btn-sm" data-act="chat-new" data-el="nova-konverzace">${icon('plus', 18)}<span>Nová</span></button></div>
    <label class="search chat-search"><span class="sr">Hledat ve zprávách</span>${icon('search', 18)}<input class="input" type="text" data-input="chat-q" data-k="chat-q" value="${esc(st().q || '')}" placeholder="Hledat ve zprávách" autocomplete="off" enterkeyhint="search"></label>
    <div class="chat-threads" data-scroll="chat-threads">
      ${(st().q || '').trim().length >= 2 ? searchHtml() : threads.length ? threads.map(t => `<a class="ct${t.id === id ? ' is-on' : ''}" href="#/chat/${t.id}" ${t.id === id ? 'aria-current="true"' : ''}>
        ${tav(t)}
        <span class="ct-main"><span class="ct-top"><b class="trunc">${esc(t.title)}</b>${chatMuted(t.id) ? `<span class="ct-mute" title="Ztlumeno">${icon('bellOff', 13)}</span>` : ''}<span class="muted small">${t.last_at ? esc(daysAgo(Date.parse(t.last_at)) === 0 ? time(Date.parse(t.last_at)) : dayLabel(Date.parse(t.last_at))) : ''}</span></span>
          <span class="ct-last muted">${t.last ? `${t.last.mine ? '<span class="ct-me">Vy:</span>' : t.last.author ? av(t.last.author, t.last.avatar, 'ct-av') : ''}<span class="trunc">${t.last.kind !== 'text' ? kindTxt(t.last.kind) : esc(t.last.body || '')}</span>` : '<span class="trunc">Zatím bez zpráv</span>'}</span></span>
        ${t.unread ? `<span class="nav-count">${t.unread}</span>` : ''}</a>`).join('') : '<p class="muted chat-none">Zatím žádná konverzace.</p>'}
    </div></aside>`;
}

// Hlasovka (Jakub 18. 12.): nahrávání → Stop → poslech a teprve pak Odeslat. Šipka při nahrávání pošle hned, bez poslechu.
const BARS = 28;
// Výška pruhů se nastaví až v after(): CSP nedovolí style v HTML.
function waveHtml(levels) {
  const n = levels.length, out = [];
  for (let i = 0; i < BARS; i++) { const a = Math.floor(i * n / BARS), b = Math.max(a + 1, Math.floor((i + 1) * n / BARS)); let m = 0; for (let j = a; j < b && j < n; j++) m = Math.max(m, levels[j]); out.push(`<i data-h="${Math.max(0.12, Math.min(1, m * 2.6)).toFixed(2)}"></i>`); }
  return out.join('');
}
function composerHtml(id) {
  if (S.rec) return `<div class="chat-comp is-rec" data-el="nahravani"><button type="button" class="btn btn-icon btn-quiet" data-act="chat-rec-cancel" aria-label="Zrušit nahrávání">${icon('x')}</button>
    <span class="rec-dot" aria-hidden="true"></span><span class="rec-time tnum" data-rec-time>${dur((Date.now() - S.rec.t0) / 1000)}</span><span class="rec-lv grow" data-rec-lv aria-hidden="true">${'<i></i>'.repeat(18)}</span>
    <button type="button" class="btn btn-icon rec-stop" data-act="chat-rec-review" aria-label="Zastavit a poslechnout" title="Poslechnout před odesláním">${icon('stop', 18)}</button>
    <button type="button" class="btn btn-icon btn-primary chat-send" data-act="chat-rec-stop" aria-label="Odeslat hlasovku hned" title="Odeslat hned">${icon('send')}</button></div>`;
  const v = S.vd?.id === id ? S.vd : null;
  if (v) {
    const wave = waveHtml(v.levels || []);
    return `<div class="chat-comp is-vprev" data-el="hlasovka-nahled"><button type="button" class="btn btn-icon btn-quiet" data-act="chat-vd-del" aria-label="Zahodit hlasovku" title="Zahodit">${icon('trash')}</button>
      <div class="cm-voice vd-voice${v.url ? '' : ' is-wait'}"><button type="button" class="vp-btn" data-act="chat-play" ${v.url ? '' : 'disabled'} aria-label="Přehrát hlasovku">${icon('play', 18)}${icon('pause', 18)}</button>
        <span class="vd-wave" aria-hidden="true">${wave}<span class="vd-on">${wave}</span></span><span class="vp-t tnum">${dur(v.secs)}</span>${v.url ? `<audio preload="metadata" src="${esc(v.url)}" data-vp></audio>` : ''}</div>
      <button type="button" class="btn btn-icon btn-primary chat-send" data-act="chat-vd-send" ${v.url ? '' : 'disabled'} aria-label="Odeslat hlasovku">${icon('send')}</button></div>`;
  }
  const d = st().draft[id] || '';
  return `<form class="chat-comp" data-submit="chat-send" data-el="psani">
    <button type="button" class="btn btn-icon btn-quiet" data-act="chat-photo" aria-label="Poslat fotku" title="Fotka">${icon('image')}</button>
    <input type="file" accept="image/*" multiple hidden data-change="chat-file" data-k="chat-file" tabindex="-1" aria-hidden="true">
    <div class="chat-in${S.dict ? ' is-listening' : ''}${S.dictBusy ? ' is-busy' : ''}"><textarea class="input" rows="1" data-k="chat-draft" data-input="chat-draft" placeholder="${S.dictBusy ? 'Přepisuji…' : S.dict ? 'Poslouchám…' : 'Zpráva'}" aria-label="Zpráva">${esc(d)}</textarea>
      ${canDict() ? `<button type="button" class="chat-dict${S.dict ? ' is-on' : ''}" data-act="chat-dict" aria-pressed="${!!S.dict}" aria-label="${S.dict ? 'Dokončit diktování' : 'Diktovat (řeč na text)'}" title="Diktovat">${S.dict || S.dictBusy ? '<span class="dict-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' : icon('wave', 18)}</button>` : ''}</div>
    <button type="submit" class="btn btn-icon btn-primary chat-send chat-send-txt" aria-label="Odeslat">${icon('send')}</button>
    ${canRec() ? `<button type="button" class="btn btn-icon btn-primary chat-send chat-send-mic" data-act="chat-rec" aria-label="Nahrát hlasovku" title="Hlasovka">${icon('mic')}</button>` : ''}
  </form>`;
}

function convHtml(t, id) {
  if (!t) return `<section class="chat-conv">${empty({ title: 'Vyberte konverzaci', text: 'Nebo založte novou pro konkrétní téma, třeba „Tisk“ nebo „Reklamy“.' })}</section>`;
  const c = openConv(id, t);
  return `<section class="chat-conv" data-el="konverzace-detail">
    <header class="chat-head"><a class="btn btn-icon btn-quiet chat-back" href="#/chat" aria-label="Zpět na konverzace">${icon('arrowL')}</a>
      <button type="button" class="chat-who" data-act="chat-edit" aria-label="Upravit konverzaci: název, fotka, ikona">${tav(t, 20)}<h2 class="trunc">${esc(t.title)}</h2></button>
      <a class="btn btn-icon btn-quiet" href="#/chat/${esc(id)}/media" aria-label="Fotky, hlasovky a soubory" title="Fotky a soubory">${icon('image')}</a>
      ${muteButton(t.id)}
      <button type="button" class="btn btn-icon btn-quiet" data-act="chat-edit" aria-label="Upravit konverzaci" title="Název, fotka, ikona">${icon('more')}</button></header>
    <div class="chat-msgs" data-scroll="chat-msgs-${esc(id)}" data-chat-msgs data-el="zpravy">${!c.loaded ? (c.err ? `<p class="muted chat-none">${esc(c.err.message || 'Načtení se nepovedlo.')}</p>` : '<p class="muted chat-none">Načítám…</p>') : c.list.length ? messagesHtml(c.list, c.reads || [], c.newFrom) : '<p class="muted chat-none">Napište první zprávu.</p>'}</div>
    ${composerHtml(id)}
  </section>`;
}

function render(ctx) {
  if (!on()) return `<div class="page-head"><h1>Chat</h1></div>${empty({ title: 'Chat běží jen v živém adminu', text: 'Přihlaste se na admin.pustay.cz.' })}`;
  const r = use('chat-threads', data.chatThreads), threads = r.data || [];
  const id = ctx.r.params[0] || null, t = threads.find(x => x.id === id) || null;
  if (r.status === 'error' && !r.data) return `<div class="page-head"><h1>Chat</h1></div>${empty({ title: 'Chat se nenačetl', text: r.error?.message || '' })}`;
  return `<div class="chat${id ? ' has-open' : ''}">${listHtml(threads, id)}${r.status === 'loading' && id ? '<section class="chat-conv"><p class="muted chat-none">Načítám…</p></section>' : convHtml(t, id)}</div>`;
}

// ---------- modals ----------
function editHtml() {
  const m = ui.modal, cur = { photo: m.photo, emoji: m.emoji || '💬' };
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <form class="dialog chat-dlg" role="dialog" aria-modal="true" aria-labelledby="cd-t" data-submit="chat-save" data-layer>
    <h2 id="cd-t">${m.id ? 'Upravit konverzaci' : 'Nová konverzace'}</h2>
    <div class="body">
      <div class="cd-top"><button type="button" class="cd-pic" data-act="chat-pic" aria-label="${m.photo ? 'Změnit fotku konverzace' : 'Přidat fotku konverzace'}">${tav(cur, 30, 'cd-big')}<span class="cd-cam">${icon('image', 14)}</span></button>
        <input type="file" accept="image/*" hidden data-change="chat-pic-file" data-k="chat-pic-file" tabindex="-1" aria-hidden="true">
        <label class="field grow"><span class="label">Název</span><input class="input" name="title" data-k="cd-title" maxlength="80" value="${esc(m.title || '')}" placeholder="Např. Tisk, Reklamy, Vánoce" required></label></div>
      ${m.photo ? '<button type="button" class="btn btn-quiet btn-sm cd-nopic" data-act="chat-pic-del">Odebrat fotku a použít ikonu</button>' : ''}
      <div class="cd-emo" role="radiogroup" aria-label="Ikona">${EMOJI.map(e => `<button type="button" class="cd-e${!m.photo && (m.emoji || '💬') === e ? ' is-on' : ''}" data-act="chat-emoji" data-arg="${e}" role="radio" aria-checked="${!m.photo && (m.emoji || '💬') === e}" aria-label="Ikona">${emojiIcon(e, 20)}</button>`).join('')}</div>
      <p class="muted small cd-note">Změna se ukáže všem v týmu.</p></div>
    <div class="foot">${m.id ? '<button type="button" class="btn btn-quiet cd-arch" data-act="chat-archive">Archivovat</button>' : ''}<button type="submit" class="btn btn-primary">${m.id ? 'Uložit' : 'Založit'}</button></div>
  </form>`;
}
// Fotka konverzace: čtverec 192 px jako JPEG (řádově 15 kB), uložená přímo u konverzace.
async function squarePhoto(file) {
  const bmp = await createImageBitmap(file), side = Math.min(bmp.width, bmp.height), N = 192;
  const c = document.createElement('canvas'); c.width = c.height = N;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, N, N);
  return c.toDataURL('image/jpeg', 0.82);
}

// ---------- voice + dictation ----------
const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const canRec = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const canDict = () => !!SR() || (canRec() && !!data.chatDictate);
const joinTxt = (a, b) => (a && b && !/\s$/.test(a) ? a + ' ' : a) + b;
const draftEl = () => document.querySelector('[data-k="chat-draft"]');
function showDraft(id, text) { const ta = draftEl(); if (ta && curId() === id) { ta.value = text; grow(ta); ta.scrollTop = ta.scrollHeight; } }
// Plynulé doplnění textu (ne skok): písmenka naběhnou během ~0,4 s.
function typeIn(id, from, to) {
  const ta = draftEl(); if (!ta || !to.startsWith(from)) return showDraft(id, to);
  const n = to.length - from.length, steps = Math.min(24, n); let i = 0;
  const tick = () => { i++; showDraft(id, to.slice(0, from.length + Math.ceil(n * i / steps))); if (i < steps) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
function stopDict(discard = false) {
  const d = S.dict; S.dict = null; if (!d) return;
  if (discard) d.discard = true;
  if (d.sr) { try { d.sr.stop(); } catch { /* */ } return; }
  if (d.mr) { try { d.mr.stop(); } catch { /* */ } }
}
function startDict(id) {
  const R = SR();
  if (!R || S.srBroken) return startDictRec(id);
  const sr = new R(); sr.lang = 'cs-CZ'; sr.continuous = true; sr.interimResults = true;
  const base = st().draft[id] || '';
  sr.onresult = e => {
    let fin = '', live = '';
    for (let i = 0; i < e.results.length; i++) (e.results[i].isFinal ? (fin += e.results[i][0].transcript) : (live += e.results[i][0].transcript));
    st().draft[id] = joinTxt(base, fin.trim());
    showDraft(id, joinTxt(base, (fin + live).trim()));
  };
  sr.onerror = e => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    if (S.dict?.sr === sr) S.dict = null;
    if (e.error === 'not-allowed' && !S.srTried) { S.srTried = true; S.srBroken = true; }
    // Prohlížeč bez vlastního rozpoznávání (Brave, Firefox…): přepneme na nahrání + přepis na našem serveru.
    if (['network', 'service-not-allowed', 'language-not-supported', 'not-allowed'].includes(e.error) && canRec() && data.chatDictate) { S.srBroken = true; startDictRec(id); return; }
    toast('Diktování teď nejde. Zkuste hlasovku.', { ico: 'alert' }); refresh();
  };
  sr.onend = () => { if (S.dict?.sr === sr) { S.dict = null; refresh(); } };
  try { sr.start(); S.dict = { sr }; navigator.vibrate?.(8); } catch { S.dict = null; }
}
async function startDictRec(id) {
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { S.dict = null; refresh(); return toast('Povolte mikrofon pro tuto stránku v nastavení prohlížeče.', { ico: 'alert', ms: 5000 }); }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}), chunks = [], t0 = Date.now();
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  const me = { mr };
  mr.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    if (me.discard || Date.now() - t0 < 700 || !chunks.length) { refresh(); return; }
    const blob = new Blob(chunks, { type: (mr.mimeType || chunks[0].type || 'audio/webm').split(';')[0] });
    S.dictBusy = true; refresh();
    try {
      const text = (await data.chatDictate(blob)).trim();
      const before = st().draft[id] || '', after = joinTxt(before, text);
      st().draft[id] = after; S.dictBusy = false; refresh(); typeIn(id, before, after);
    } catch (e) { S.dictBusy = false; refresh(); toast(e.message || 'Přepis se nepovedl.', { ico: 'alert' }); }
  };
  mr.start(250); S.dict = me; navigator.vibrate?.(8);
  setTimeout(() => { if (S.dict?.mr === mr) { stopDict(); } }, 2 * 60e3);
  refresh();
}
let recTimer = 0;
// Živá hladina mikrofonu: pruhy se hýbou podle hlasu (víte, že mikrofon slyší) a z hladin se pak kreslí vlna v náhledu.
function meter(r) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = new AC(), an = ctx.createAnalyser(); an.fftSize = 512;
    ctx.createMediaStreamSource(r.stream).connect(an); ctx.resume?.().catch(() => {});
    const buf = new Uint8Array(an.fftSize); r.ctx = ctx;
    let lastAt = 0;
    const loop = now => {
      if (S.rec !== r) return;
      an.getByteTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; sum += x * x; }
      const lv = Math.sqrt(sum / buf.length);
      if (now - lastAt > 90) { lastAt = now; r.levels.push(lv); const box = document.querySelector('[data-rec-lv]'); if (box) { const bars = box.children, L = r.levels; for (let i = 0; i < bars.length; i++) { const v = L[L.length - bars.length + i] ?? 0; bars[i].style.transform = `scaleY(${Math.max(0.12, Math.min(1, v * 2.6)).toFixed(2)})`; } } }
      r.raf = requestAnimationFrame(loop);
    };
    r.raf = requestAnimationFrame(loop);
  } catch { /* bez hladiny, nahrává se dál */ }
}
const meterStop = r => { cancelAnimationFrame(r.raf); try { r.ctx?.close(); } catch { /* */ } };
async function startRec() {
  stopDict(); dropVd();
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Prohlížeč nepovolil mikrofon.', { ico: 'alert' }); }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}), chunks = [];
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  S.rec = { mr, stream, chunks, t0: Date.now(), levels: [] };
  mr.start(250); meter(S.rec);
  recTimer = setInterval(() => { const el = document.querySelector('[data-rec-time]'); if (el && S.rec) el.textContent = dur((Date.now() - S.rec.t0) / 1000); if (S.rec && Date.now() - S.rec.t0 > 5 * 60e3) stopRec('review'); }, 250);
  navigator.vibrate?.(10);
  refresh();
}
const dropVd = () => { if (S.vd?.url) URL.revokeObjectURL(S.vd.url); S.vd = null; };
// mode: 'send' = odeslat hned, 'review' = zastavit a poslechnout, jinak zahodit
function stopRec(mode) {
  const r = S.rec; if (!r) return;
  clearInterval(recTimer); S.rec = null; meterStop(r);
  const id = curId(), secs = (Date.now() - r.t0) / 1000;
  if (mode === 'review' && id && secs >= 0.8) S.vd = { id, secs, levels: r.levels }; // náhled hned, bez probliknutí, zvuk doběhne za chvilku
  r.mr.onstop = () => {
    r.stream.getTracks().forEach(t => t.stop());
    if (!mode || !id) return;
    if (secs < 0.8) { toast('Hlasovka je moc krátká.', { ico: 'alert', ms: 2000 }); return refresh(); }
    const type = (r.mr.mimeType || r.chunks[0]?.type || 'audio/webm').split(';')[0];
    const blob = new Blob(r.chunks, { type }), ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    if (mode === 'send') return sendFile(id, blob, ext, 'voice', '', secs);
    if (S.vd?.id !== id) return;
    Object.assign(S.vd, { blob, ext, url: URL.createObjectURL(blob) }); refresh();
  };
  try { r.mr.stop(); } catch { r.mr.onstop(); }
  refresh();
}

// ---------- sending ----------
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)/.test(file.type) || file.size < 900_000) return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(b => res(b || file), 'image/jpeg', 0.86));
  } catch { return file; }
}
async function sendFile(id, blob, ext, kind, caption = '', secs = null) {
  const c = conv(id), temp = { id: 'tmp' + Math.random(), temp: true, mine: true, author: 'me', kind, body: caption, local: URL.createObjectURL(blob), duration_s: secs, created_at: new Date().toISOString() };
  c.list.push(temp); S.stick = true; refresh();
  try {
    const up = await data.chatUpload(id, blob, ext);
    await data.chatSend(id, caption, { kind, ...up, duration: secs ? Math.round(secs * 10) / 10 : null });
    await pull(id);
  } catch (e) { c.list = c.list.filter(m => m !== temp); toast(e.message || 'Odeslání se nepovedlo.', { tone: 'bad', ico: 'alert' }); refresh(); }
}
async function sendText(id) {
  const body = (st().draft[id] || '').trim(); if (!body) return;
  stopDict(true);
  const c = conv(id), temp = { id: 'tmp' + Math.random(), temp: true, mine: true, author: 'me', kind: 'text', body, created_at: new Date().toISOString() };
  st().draft[id] = ''; c.list.push(temp); S.stick = true; refresh();
  try { await data.chatSend(id, body); await pull(id); }
  catch (e) { c.list = c.list.filter(m => m !== temp); st().draft[id] = body; toast(e.message || 'Odeslání se nepovedlo.', { tone: 'bad', ico: 'alert' }); refresh(); }
}
async function sendImages(id, files) {
  for (const f of files) { if (!/^image\//.test(f.type)) { toast('Posílat jde zatím jen fotky.', { ico: 'alert' }); continue; } const b = await shrink(f); await sendFile(id, b, b.type === 'image/jpeg' ? 'jpg' : (b.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').slice(0, 5), 'image'); }
}

const grow = ta => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
// Enter = odeslat na počítači, na telefonu nový řádek (odesílá se tlačítkem).
document.addEventListener('keydown', e => {
  const ta = e.target; if (ta?.dataset?.k !== 'chat-draft' || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  if (matchMedia('(pointer: coarse)').matches && !e.ctrlKey && !e.metaKey) return;
  e.preventDefault(); const id = curId(); if (id) sendText(id);
});
document.addEventListener('paste', e => {
  if (e.target?.dataset?.k !== 'chat-draft') return;
  const files = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type)); const id = curId();
  if (files.length && id) { e.preventDefault(); sendImages(id, files); }
});
// Po otevření: na oddělovač „Nové zprávy“ (když jich je víc než obrazovka), jinak úplně dolů. Pak drží dole, dokud člověk
// sám nescrolluje nahoru. Fotky se načítají později a posouvají obsah, proto se po jejich načtení dorovná.
function position() {
  const b = document.querySelector('[data-chat-msgs]'); if (!b) return;
  const c = S.conv.get(curId());
  if (S.jump && c?.loaded && !c.awaitOpen) {
    const el = b.querySelector(`[data-mid="${S.jump}"]`); S.jump = null;
    if (el) { S.needPos = false; b.scrollTop += el.getBoundingClientRect().top - b.getBoundingClientRect().top - b.clientHeight / 3; S.stick = false; el.classList.add('cm-flash'); setTimeout(() => el.classList.remove('cm-flash'), 1600); return; }
    toast('Zpráva je starší než posledních 150, otevírám konverzaci.', { ico: 'search', ms: 3500 });
  }
  if (S.needPos && c?.loaded && !c.awaitOpen) {
    S.needPos = false;
    const nw = b.querySelector('[data-cm-new]');
    b.scrollTop = nw ? b.scrollTop + nw.getBoundingClientRect().top - b.getBoundingClientRect().top - 12 : b.scrollHeight;
    S.stick = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
  } else if (S.needPos || S.stick) b.scrollTop = b.scrollHeight;
}
document.addEventListener('load', e => { if (e.target?.tagName === 'IMG' && e.target.closest('[data-chat-msgs]') && S.stick) { const b = e.target.closest('[data-chat-msgs]'); b.scrollTop = b.scrollHeight; } }, true);
document.addEventListener('scroll', e => { if (e.target?.dataset?.chatMsgs != null) { const b = e.target; S.stick = b.scrollHeight - b.scrollTop - b.clientHeight < 80; } }, true);
document.addEventListener('pause', e => { if (e.target?.tagName === 'AUDIO' && S.pendingRefresh && !playing()) { S.pendingRefresh = false; refresh(); } }, true);
document.addEventListener('ended', e => { if (e.target?.tagName === 'AUDIO' && S.pendingRefresh) { S.pendingRefresh = false; refresh(); } }, true);
// Hlasovka: vlastní přehrávač (tlačítko + průběh), hraje vždy jen jedna.
const vpSync = a => { const v = a.closest('.cm-voice'); if (!v) return; v.classList.toggle('is-play', !a.paused); const pct = a.duration && isFinite(a.duration) ? (100 * a.currentTime / a.duration).toFixed(1) + '%' : null; const f = v.querySelector('.vp-fill'); if (f && pct) f.style.width = pct; if (pct) v.style.setProperty('--p', pct); const t = v.querySelector('.vp-t'); if (t && !a.paused) t.textContent = dur(a.currentTime); };
for (const ev of ['play', 'pause', 'timeupdate']) document.addEventListener(ev, e => { if (e.target?.dataset?.vp != null) vpSync(e.target); }, true);
document.addEventListener('ended', e => { if (e.target?.dataset?.vp == null) return; const a = e.target; a.currentTime = 0; vpSync(a); const v = a.closest('.cm-voice'), t = v?.querySelector('.vp-t'); if (t && isFinite(a.duration)) t.textContent = dur(a.duration); }, true);
// Tažení konverzace doleva ukáže časy zpráv (jako Instagram). Podržení vlastní zprávy = smazat.
const PEEK = 64;
let pk = null;
document.addEventListener('pointerdown', e => {
  const box = e.target.closest?.('[data-chat-msgs]'); if (!box || e.button > 0) return;
  pk = { box, x: e.clientX, y: e.clientY, on: false, id: e.pointerId, lp: 0 };
  const mine = e.target.closest('[data-mine]');
  if (mine && e.pointerType !== 'mouse' && !e.target.closest('button, a, audio')) pk.lp = setTimeout(() => { if (pk && !pk.on) { pk.lp = 0; navigator.vibrate?.(12); document.querySelector(`.cm-del[data-arg="${mine.dataset.mine}"]`)?.click(); pk = null; } }, 550);
});
document.addEventListener('pointermove', e => {
  if (!pk || e.pointerId !== pk.id) return;
  const dx = e.clientX - pk.x, dy = e.clientY - pk.y;
  if (!pk.on) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    clearTimeout(pk.lp); pk.lp = 0;
    if (Math.abs(dx) <= Math.abs(dy) || dx > 0) { pk = null; return; }
    pk.on = true; pk.box.classList.remove('peek-snap'); pk.box.classList.add('peeking');
  }
  const v = Math.max(0, Math.min(PEEK, -dx * 0.8));
  pk.box.style.setProperty('--peek', v + 'px'); pk.box.style.setProperty('--pk', (v / PEEK).toFixed(2));
});
const peekEnd = e => {
  if (!pk || (e && e.pointerId !== pk.id)) return;
  clearTimeout(pk.lp);
  if (pk.on) { const b = pk.box; b.classList.add('peek-snap'); b.style.setProperty('--peek', '0px'); b.style.setProperty('--pk', '0'); setTimeout(() => b.classList.remove('peeking', 'peek-snap'), 260); }
  pk = null;
};
document.addEventListener('pointerup', peekEnd);
document.addEventListener('pointercancel', peekEnd);
const bodyClass = () => document.body.classList.toggle('chat-conv-open', !!curId());
addEventListener('hashchange', () => { bodyClass(); if (curId() !== S.openId) S.openId = null; if (!/^#\/chat/.test(location.hash)) { stopDict(); if (S.rec) stopRec(false); } else if (S.vd && S.vd.id !== curId()) dropVd(); });

// ---------- fotky, hlasovky a soubory konverzace (Jakub 18. 12.: „hravá zeď“) ----------
const MK = [['image', 'Fotky'], ['voice', 'Hlasovky'], ['file', 'Soubory']];
function mediaHtml(id) {
  const kind = st().mk || 'image', all = st().ms === 'all', t = (use('chat-threads', data.chatThreads).data || []).find(x => x.id === id);
  const r = data.chatMedia ? use(`chat-media:${all ? '*' : id}:${kind}`, () => data.chatMedia(all ? null : id, kind)) : { status: 'ok', data: [] };
  const rows = r.data || [], when = x => dayLabel(Date.parse(x.created_at));
  const seg = (list, cur, act) => `<div class="seg" role="group">${list.map(([k, l]) => `<button type="button" aria-pressed="${k === cur}" data-act="${act}" data-arg="${k}">${l}</button>`).join('')}</div>`;
  let body;
  if (!r.data) body = `<p class="muted">${r.status === 'error' ? esc(r.error?.message || 'Nepodařilo se načíst.') : 'Načítám…'}</p>`;
  else if (!rows.length) body = empty({ title: kind === 'image' ? 'Zatím žádné fotky' : kind === 'voice' ? 'Zatím žádné hlasovky' : 'Zatím žádné soubory', text: all ? '' : 'Přepněte na Všechny konverzace.' });
  else if (kind === 'image') body = `<div class="mw">${rows.map(x => { const u = url(x.path), note = `${x.name || ''} · ${when(x)}${all && x.thread_title ? ' · ' + x.thread_title : ''}`;
    return `<button type="button" class="mw-it" data-act="chat-mimg" data-path="${esc(x.path)}" data-note="${esc(note)}" aria-label="Otevřít fotku: ${esc(note)}">
      ${u ? `<img src="${esc(u)}" alt="" loading="lazy" decoding="async">` : '<span class="mw-wait"></span>'}
      <span class="mw-cap">${av(x.name, x.avatar, 'mw-av')}<span class="trunc">${esc(x.body || when(x))}</span></span></button>`; }).join('')}</div>`;
  else if (kind === 'voice') body = `<ul class="ml">${rows.map(x => { const u = url(x.path);
    return `<li class="ml-it">${av(x.name, x.avatar, 'ml-av')}<div class="grow"><div class="cm-voice${u ? '' : ' is-wait'}"><button type="button" class="vp-btn" data-act="chat-play" ${u ? '' : 'disabled'} aria-label="Přehrát hlasovku">${icon('play', 18)}${icon('pause', 18)}</button>
      <span class="vp-bar" aria-hidden="true"><span class="vp-fill"></span></span><span class="vp-t tnum">${dur(x.duration_s)}</span>${u ? `<audio preload="none" src="${esc(u)}" data-vp></audio>` : ''}</div>
      <p class="muted small">${esc(when(x))}${all && x.thread_title ? ' · ' + esc(x.thread_title) : ''}${x.transcript ? ' · ' + esc(x.transcript.slice(0, 90)) : ''}</p></div></li>`; }).join('')}</ul>`;
  else body = `<ul class="ml">${rows.map(x => { const u = url(x.path);
    return `<li class="ml-it">${av(x.name, x.avatar, 'ml-av')}<div class="grow">${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${icon('download', 16)} ${esc(x.body || 'Soubor')}</a>` : esc(x.body || 'Soubor')}<p class="muted small">${esc(when(x))}${all && x.thread_title ? ' · ' + esc(x.thread_title) : ''}</p></div></li>`; }).join('')}</ul>`;
  return drawer({ el: 'chat-media', label: 'Fotky a soubory', close: '#/chat/' + id,
    title: `<h2>${all ? 'Všechny konverzace' : esc(t?.title || 'Konverzace')}</h2>`,
    body: `<div class="mw-tools">${seg(MK, kind, 'chat-mk')}${seg([['thread', 'Tahle'], ['all', 'Všechny']], all ? 'all' : 'thread', 'chat-ms')}</div>${body}` });
}

// ---------- živá synchronizace (Jakub 18. 12.): nová zpráva kdekoli = hned počty nepřečtených u konverzací i na kolečku ----------
let stopLive = null, liveTry = 0, lastPoll = 0;
function onLive(ev, p) {
  if (ev === 'msg' || ev === 'thread') { reload('chat-unread'); if (ev === 'thread' || /^#\/chat/.test(location.hash)) reload('chat-threads'); }
  const id = curId();
  if (ev === 'msg' && p.thread === id && document.visibilityState === 'visible') pull(id);
  if (ev === 'read') {
    reload('chat-unread'); if (/^#\/chat/.test(location.hash)) reload('chat-threads');
    const c = p.thread === id && S.conv.get(id); if (c) { c.readsAt = 0; pullReads(id, c).then(ch => { if (ch && curId() === id) soft(); }); }
  }
}
function liveTick() {
  if (!on() || auth.step !== 'ok') return;
  if (!stopLive && data.live && Date.now() - liveTry > 30e3) {
    liveTry = Date.now();
    data.live('team-chat', onLive, ok => { S.live = ok; }).then(fn => { stopLive = fn; }).catch(() => {});
  }
  // pojistka bez spojení (nebo když spojení tiše spadne): počty nepřečtených se ověřují samy
  if (document.visibilityState === 'visible' && Date.now() - lastPoll > (S.live ? 30e3 : 8e3)) { lastPoll = Date.now(); reload('chat-unread'); if (/^#\/chat\/?$/.test(location.hash)) reload('chat-threads'); }
}
setInterval(liveTick, 2000);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && on() && auth.step === 'ok') { reload('chat-unread'); if (/^#\/chat/.test(location.hash)) reload('chat-threads'); } });
addEventListener('nk:signout', () => { stopLive?.(); stopLive = null; S.live = false; liveTry = 0; });

const keepTitle = () => { const v = document.querySelector('[data-k="cd-title"]')?.value; if (v != null) ui.modal.title = v; };

export default {
  title: () => 'Chat',
  render,
  after() {
    bodyClass();
    position();
    const ta = document.querySelector('[data-k="chat-draft"]'); if (ta) grow(ta);
    document.querySelectorAll('.vd-wave i[data-h]').forEach(i => { i.style.setProperty('--h', i.dataset.h); i.removeAttribute('data-h'); });
  },
  escape: r => { if (r.params[1] === 'media') { go('chat/' + r.params[0]); return true; } if (r.params[0]) { go('chat'); return true; } if (st().q) { st().q = ''; runSearch(''); set({}); return true; } return false; },
  layer: ({ r }) => (r.params[1] === 'media' && on() ? mediaHtml(r.params[0]) : ''),
  input: { 'chat-draft': el => { const id = curId(); if (id) st().draft[id] = el.value; grow(el); },
    'chat-q': el => { st().q = el.value; runSearch(el.value); set({}); } },
  act: {
    'chat-send': () => { const id = curId(); if (id) sendText(id); },
    'chat-photo': () => document.querySelector('[data-k="chat-file"]')?.click(),
    'chat-file': el => { const id = curId(); const files = [...(el.files || [])]; el.value = ''; if (id && files.length) sendImages(id, files); },
    'chat-dict': () => { const id = curId(); if (!id || S.dictBusy) return; if (S.dict) stopDict(); else startDict(id); refresh(); },
    'chat-play': el => {
      const a = el.closest('.cm-voice')?.querySelector('audio'); if (!a) return;
      if (a.paused) { document.querySelectorAll('.chat audio').forEach(x => x !== a && x.pause()); a.play().catch(() => toast('Hlasovku se nepodařilo přehrát.', { ico: 'alert' })); } else a.pause();
    },
    'chat-rec': () => startRec(),
    'chat-rec-stop': () => stopRec('send'),
    'chat-rec-review': () => stopRec('review'),
    'chat-rec-cancel': () => stopRec(false),
    'chat-vd-send': () => { const v = S.vd; if (!v?.blob) return; document.querySelector('.vd-voice audio')?.pause(); S.vd = null; sendFile(v.id, v.blob, v.ext, 'voice', '', v.secs); setTimeout(() => URL.revokeObjectURL(v.url), 4000); },
    'chat-vd-del': () => { document.querySelector('.vd-voice audio')?.pause(); dropVd(); refresh(); },
    'chat-hide': async el => {
      const id = curId(), c = S.conv.get(id); if (!c) return;
      if (!(await confirm({ title: 'Smazat zprávu?', body: 'Zmizí všem v konverzaci.', ok: 'Smazat', tone: 'danger' }))) return;
      try { await data.chatHide(Number(el.dataset.arg)); c.list = c.list.filter(m => String(m.id) !== el.dataset.arg); reload('chat-threads'); refresh(); } catch (e) { toast(e.message, { tone: 'bad', ico: 'alert' }); }
    },
    'chat-new': () => set({ modal: { type: 'chat-edit', title: '', emoji: '💬', photo: null, html: editHtml } }),
    'chat-jump': el => { S.jump = Number(el.dataset.mid); const id = el.dataset.arg; if (curId() === id) { S.needPos = true; position(); } else location.hash = '#/chat/' + id; },
    'chat-mk': el => { st().mk = el.dataset.arg; set({}); },
    'chat-ms': el => { st().ms = el.dataset.arg; set({}); },
    'chat-mimg': el => { const u = url(el.dataset.path); if (u) lightbox(u, 'Fotka z chatu', el.dataset.note || ''); },
    'chat-edit': () => { const t = (use('chat-threads', data.chatThreads).data || []).find(x => x.id === curId()); if (t) set({ modal: { type: 'chat-edit', id: t.id, title: t.title, emoji: t.emoji || '💬', photo: t.photo || null, photo0: t.photo || null, html: editHtml } }); },
    'chat-emoji': el => { keepTitle(); ui.modal.emoji = el.dataset.arg; ui.modal.photo = null; set({}); },
    'chat-pic': () => document.querySelector('[data-k="chat-pic-file"]')?.click(),
    'chat-pic-file': async el => { const f = el.files?.[0]; el.value = ''; if (!f) return; keepTitle(); try { ui.modal.photo = await squarePhoto(f); set({}); } catch { toast('Fotku se nepodařilo načíst.', { ico: 'alert' }); } },
    'chat-pic-del': () => { keepTitle(); ui.modal.photo = null; set({}); },
    'chat-save': async form => {
      const m = ui.modal, title = form.title.value.trim(); if (!title) return;
      try {
        const photoChanged = (m.photo || null) !== (m.photo0 || null);
        if (m.id) { await data.chatSet(m.id, { title, emoji: m.emoji }); if (photoChanged && data.chatPhoto) await data.chatPhoto(m.id, m.photo || ''); set({ modal: null }); reload('chat-threads'); }
        else { const t = await data.chatNew(title, m.emoji); if (m.photo && data.chatPhoto) await data.chatPhoto(t.id, m.photo); set({ modal: null }); reload('chat-threads'); go('chat/' + t.id); }
      } catch (e) { toast(e.message, { tone: 'bad', ico: 'alert' }); }
    },
    'chat-archive': async () => {
      const m = ui.modal; set({ modal: null });
      if (!(await confirm({ title: 'Archivovat konverzaci?', body: 'Zmizí ze seznamu. Zprávy zůstanou uložené.', ok: 'Archivovat' }))) return;
      try { await data.chatSet(m.id, { archived: true }); reload('chat-threads'); go('chat'); } catch (e) { toast(e.message, { tone: 'bad', ico: 'alert' }); }
    },
  },
};
// Widget „Hlasovka“ ve spodním polokruhu: otevře poslední konverzaci (jinak první) a rovnou nahrává.
export async function quickVoice() {
  let id = curId();
  if (!id) {
    try { id = localStorage.getItem('atelier.chat.last'); } catch { /* */ }
    const ts = await data.chatThreads().catch(() => []);
    if (!ts.some(t => t.id === id)) id = ts[0]?.id;
    if (!id) return go('chat');
    go('chat/' + id);
  }
  startRec();
}
addEventListener('hashchange', () => { const id = curId(); if (id) try { localStorage.setItem('atelier.chat.last', id); } catch { /* */ } });
