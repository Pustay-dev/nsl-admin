// Týmový chat (Jakub 18. 12.): konverzace podle témat jako skupiny v Signalu. Text, fotky, hlasovky,
// diktování (řeč → text přímo v prohlížeči) a přepis hlasovek na serveru, když je zapnutý.
// Data: private.team_chat_* přes admin_chat_* RPC, soubory v bucketu team-chat. Nové zprávy se stahují á 4 s.
import { ui, set, toast, confirm, empty, refresh } from '../ui.js';
import { esc, time, dateLong, daysAgo } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { go } from '../router.js';

const st = () => (ui.f.chat ||= { draft: {} });
const S = { conv: new Map(), urls: new Map(), rec: null, dict: null, stick: true, pendingRefresh: false };
const EMOJI = ['💬', '🖨️', '📦', '📣', '🎨', '💰', '🛠️', '🎄', '📞', '⭐'];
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
async function pull(id) {
  const c = S.conv.get(id); if (!c || c.busy) return;
  c.busy = true;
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
  finally { c.busy = false; }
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
const av = (name, avatar, cls = '') => (avatar ? `<img class="av av-img ${cls}" src="${esc(avatar)}" alt="">` : `<span class="av lilac ${cls}" aria-hidden="true">${esc((name || '?')[0].toUpperCase())}</span>`);
const dur = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

function bodyHtml(m) {
  if (m.kind === 'image') {
    const u = m.local || url(m.path);
    return `${u ? `<a class="cm-imgl" href="${esc(u)}" target="_blank" rel="noopener"><img class="cm-img" src="${esc(u)}" alt="Fotka" loading="lazy"></a>` : '<span class="cm-img cm-img-wait"></span>'}${m.body ? `<div class="cm-txt">${linkify(m.body)}</div>` : ''}`;
  }
  if (m.kind === 'voice') {
    const u = m.local || url(m.path);
    const tr = m.transcript ? `<div class="cm-tr"><span class="muted small">Přepis:</span> ${esc(m.transcript)}</div>`
      : m.temp ? '' : `<button type="button" class="link small cm-trb" data-act="chat-transcribe" data-arg="${m.id}">Přepsat na text</button>`;
    return `<div class="cm-voice">${icon('mic', 16)}${u ? `<audio controls preload="metadata" src="${esc(u)}"></audio>` : '<span class="muted small">Načítám…</span>'}<span class="muted small tnum">${dur(m.duration_s)}</span></div>${tr}`;
  }
  if (m.kind === 'file') { const u = url(m.path); return `${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${icon('download', 16)} Soubor</a>` : 'Soubor'}${m.body ? `<div class="cm-txt">${linkify(m.body)}</div>` : ''}`; }
  return `<div class="cm-txt">${linkify(m.body)}</div>`;
}

function messagesHtml(list) {
  let out = '', prev = null, day = '';
  for (const m of list) {
    const t = Date.parse(m.created_at), dk = new Date(t).toDateString();
    if (dk !== day) { out += `<div class="cm-day"><span>${esc(dayLabel(t))}</span></div>`; day = dk; prev = null; }
    const cont = prev && prev.author === m.author && t - Date.parse(prev.created_at) < 5 * 60e3;
    out += `<div class="cm${m.mine ? ' mine' : ''}${cont ? ' cont' : ''}${m.temp ? ' temp' : ''}" data-el="zprava">
      ${!m.mine ? (cont ? '<span class="av-gap"></span>' : av(m.name, m.avatar, 'cm-av')) : ''}
      <div class="cm-col">${!m.mine && !cont ? `<div class="cm-who">${esc(m.name || '')}</div>` : ''}
        <div class="cm-b">${bodyHtml(m)}<span class="cm-meta">${m.temp ? 'odesílám…' : esc(time(t))}${m.mine && !m.temp ? ` <button type="button" class="cm-del" data-act="chat-hide" data-arg="${m.id}" aria-label="Smazat zprávu" title="Smazat">${icon('trash', 13)}</button>` : ''}</span></div></div>
    </div>`;
    prev = m;
  }
  return out;
}

function listHtml(threads, id) {
  return `<aside class="chat-list" data-el="konverzace">
    <div class="chat-list-head"><h1 class="grow">Chat</h1><button type="button" class="btn btn-primary btn-sm" data-act="chat-new" data-el="nova-konverzace">${icon('plus', 18)}<span>Nová</span></button></div>
    <div class="chat-threads" data-scroll="chat-threads">
      ${threads.length ? threads.map(t => `<a class="ct${t.id === id ? ' is-on' : ''}" href="#/chat/${t.id}" ${t.id === id ? 'aria-current="true"' : ''}>
        <span class="ct-emo" aria-hidden="true">${esc(t.emoji || '💬')}</span>
        <span class="ct-main"><span class="ct-top"><b class="trunc">${esc(t.title)}</b><span class="muted small">${t.last_at ? esc(daysAgo(Date.parse(t.last_at)) === 0 ? time(Date.parse(t.last_at)) : dayLabel(Date.parse(t.last_at))) : ''}</span></span>
          <span class="ct-last trunc muted">${t.last ? esc((t.last.author ? t.last.author + ': ' : '') + (t.last.kind === 'image' ? '📷 Fotka' : t.last.kind === 'voice' ? '🎤 Hlasovka' : t.last.body)) : 'Zatím bez zpráv'}</span></span>
        ${t.unread ? `<span class="nav-count">${t.unread}</span>` : ''}</a>`).join('') : '<p class="muted chat-none">Zatím žádná konverzace.</p>'}
    </div></aside>`;
}

function composerHtml(id) {
  if (S.rec) return `<div class="chat-comp is-rec" data-el="nahravani"><button type="button" class="btn btn-icon btn-quiet" data-act="chat-rec-cancel" aria-label="Zrušit nahrávání">${icon('x')}</button>
    <span class="rec-dot" aria-hidden="true"></span><span class="rec-time tnum" data-rec-time>${dur((Date.now() - S.rec.t0) / 1000)}</span><span class="grow muted small">Nahrávám hlasovku…</span>
    <button type="button" class="btn btn-icon btn-primary chat-send" data-act="chat-rec-stop" aria-label="Odeslat hlasovku">${icon('send')}</button></div>`;
  const d = st().draft[id] || '';
  return `<form class="chat-comp" data-submit="chat-send" data-el="psani">
    <button type="button" class="btn btn-icon btn-quiet" data-act="chat-photo" aria-label="Poslat fotku" title="Fotka">${icon('image')}</button>
    <input type="file" accept="image/*" multiple hidden data-change="chat-file" data-k="chat-file" tabindex="-1" aria-hidden="true">
    <div class="chat-in"><textarea class="input" rows="1" data-k="chat-draft" data-input="chat-draft" placeholder="Zpráva" aria-label="Zpráva">${esc(d)}</textarea>
      ${speech() ? `<button type="button" class="chat-dict${S.dict ? ' is-on' : ''}" data-act="chat-dict" aria-pressed="${!!S.dict}" aria-label="Diktovat (řeč na text)" title="Diktovat">${icon('wave', 18)}</button>` : ''}</div>
    <button type="submit" class="btn btn-icon btn-primary chat-send chat-send-txt" aria-label="Odeslat">${icon('send')}</button>
    ${navigator.mediaDevices?.getUserMedia && window.MediaRecorder ? `<button type="button" class="btn btn-icon btn-primary chat-send chat-send-mic" data-act="chat-rec" aria-label="Nahrát hlasovku" title="Hlasovka">${icon('mic')}</button>` : ''}
  </form>`;
}

function convHtml(t, id) {
  if (!t) return `<section class="chat-conv">${empty({ title: 'Vyberte konverzaci', text: 'Nebo založte novou pro konkrétní téma, třeba „Tisk“ nebo „Reklamy“.' })}</section>`;
  const c = conv(id);
  return `<section class="chat-conv" data-el="konverzace-detail">
    <header class="chat-head"><a class="btn btn-icon btn-quiet chat-back" href="#/chat" aria-label="Zpět na konverzace">${icon('arrowL')}</a>
      <span class="ct-emo" aria-hidden="true">${esc(t.emoji || '💬')}</span><h2 class="grow trunc">${esc(t.title)}</h2>
      <button type="button" class="btn btn-icon btn-quiet" data-act="chat-edit" aria-label="Upravit konverzaci" title="Přejmenovat nebo archivovat">${icon('more')}</button></header>
    <div class="chat-msgs" data-scroll="chat-msgs" data-chat-msgs>${!c.loaded ? (c.err ? `<p class="muted chat-none">${esc(c.err.message || 'Načtení se nepovedlo.')}</p>` : '<p class="muted chat-none">Načítám…</p>') : c.list.length ? messagesHtml(c.list) : '<p class="muted chat-none">Napište první zprávu.</p>'}</div>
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
  const m = ui.modal;
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <form class="dialog chat-dlg" role="dialog" aria-modal="true" aria-labelledby="cd-t" data-submit="chat-save" data-layer>
    <h2 id="cd-t">${m.id ? 'Upravit konverzaci' : 'Nová konverzace'}</h2>
    <div class="body"><label class="field"><span class="label">Téma</span><input class="input" name="title" data-k="cd-title" maxlength="80" value="${esc(m.title || '')}" placeholder="Např. Tisk, Reklamy, Vánoce" required data-autofocus></label>
      <div class="cd-emo" role="radiogroup" aria-label="Ikona">${EMOJI.map(e => `<button type="button" class="cd-e${(m.emoji || '💬') === e ? ' is-on' : ''}" data-act="chat-emoji" data-arg="${e}" role="radio" aria-checked="${(m.emoji || '💬') === e}">${e}</button>`).join('')}</div></div>
    <div class="foot">${m.id ? '<button type="button" class="btn btn-quiet cd-arch" data-act="chat-archive">Archivovat</button>' : ''}<button type="button" class="btn" data-act="modal-cancel">Zrušit</button><button type="submit" class="btn btn-primary">${m.id ? 'Uložit' : 'Založit'}</button></div>
  </form>`;
}

// ---------- voice + dictation ----------
const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const speech = () => !!SR();
function stopDict() { try { S.dict?.stop(); } catch { /* */ } S.dict = null; }
function startDict(id) {
  const R = SR(); if (!R) return;
  const rec = new R(); rec.lang = 'cs-CZ'; rec.continuous = true; rec.interimResults = false;
  const base = () => (st().draft[id] || '');
  rec.onresult = e => {
    let add = ''; for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add += e.results[i][0].transcript;
    if (!add.trim()) return;
    const b = base(); st().draft[id] = (b && !/\s$/.test(b) ? b + ' ' : b) + add.trim();
    const ta = document.querySelector('[data-k="chat-draft"]'); if (ta) { ta.value = st().draft[id]; grow(ta); }
  };
  rec.onerror = e => { if (e.error === 'not-allowed') toast('Prohlížeč nepovolil mikrofon.', { ico: 'alert' }); stopDict(); refresh(); };
  rec.onend = () => { if (S.dict === rec) { S.dict = null; refresh(); } };
  try { rec.start(); S.dict = rec; } catch { S.dict = null; }
}
let recTimer = 0;
async function startRec() {
  stopDict();
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Prohlížeč nepovolil mikrofon.', { ico: 'alert' }); }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}), chunks = [];
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  S.rec = { mr, stream, chunks, t0: Date.now(), cancel: false };
  mr.start(250);
  recTimer = setInterval(() => { const el = document.querySelector('[data-rec-time]'); if (el && S.rec) el.textContent = dur((Date.now() - S.rec.t0) / 1000); if (S.rec && Date.now() - S.rec.t0 > 5 * 60e3) stopRec(true); }, 250);
  navigator.vibrate?.(10);
  refresh();
}
function stopRec(send) {
  const r = S.rec; if (!r) return;
  clearInterval(recTimer); S.rec = null;
  const id = curId(), secs = (Date.now() - r.t0) / 1000;
  r.mr.onstop = () => {
    r.stream.getTracks().forEach(t => t.stop());
    if (!send || !id) return;
    if (secs < 0.8) return toast('Hlasovka je moc krátká.', { ico: 'alert', ms: 2000 });
    const type = (r.mr.mimeType || r.chunks[0]?.type || 'audio/webm').split(';')[0];
    const blob = new Blob(r.chunks, { type });
    sendFile(id, blob, type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm', 'voice', '', secs);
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
    const res = await data.chatSend(id, caption, { kind, ...up, duration: secs ? Math.round(secs * 10) / 10 : null });
    if (kind === 'voice' && res?.id && S.autoTr !== false) data.chatTranscribe?.(res.id, up.path)
      .then(text => { const m = c.list.find(x => x.id === res.id); if (m && text) { m.transcript = text; soft(); } })
      .catch(e => { if (e?.code === 'TRANSCRIBE_UNAVAILABLE') S.autoTr = false; });
    await pull(id);
  } catch (e) { c.list = c.list.filter(m => m !== temp); toast(e.message || 'Odeslání se nepovedlo.', { tone: 'bad', ico: 'alert' }); refresh(); }
}
async function sendText(id) {
  const body = (st().draft[id] || '').trim(); if (!body) return;
  stopDict();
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
document.addEventListener('scroll', e => { if (e.target?.dataset?.chatMsgs != null) { const b = e.target; S.stick = b.scrollHeight - b.scrollTop - b.clientHeight < 80; } }, true);
document.addEventListener('pause', e => { if (e.target?.tagName === 'AUDIO' && S.pendingRefresh && !playing()) { S.pendingRefresh = false; refresh(); } }, true);
document.addEventListener('ended', e => { if (e.target?.tagName === 'AUDIO' && S.pendingRefresh) { S.pendingRefresh = false; refresh(); } }, true);
const bodyClass = () => document.body.classList.toggle('chat-conv-open', !!curId());
addEventListener('hashchange', () => { bodyClass(); if (!/^#\/chat/.test(location.hash)) { stopDict(); if (S.rec) stopRec(false); } });

export default {
  title: () => 'Chat',
  render,
  after() {
    bodyClass();
    const b = document.querySelector('[data-chat-msgs]'); if (b && S.stick) b.scrollTop = b.scrollHeight;
    const ta = document.querySelector('[data-k="chat-draft"]'); if (ta) grow(ta);
  },
  escape: r => { if (r.params[0]) { go('chat'); return true; } return false; },
  input: { 'chat-draft': el => { const id = curId(); if (id) st().draft[id] = el.value; grow(el); } },
  act: {
    'chat-send': () => { const id = curId(); if (id) sendText(id); },
    'chat-photo': () => document.querySelector('[data-k="chat-file"]')?.click(),
    'chat-file': el => { const id = curId(); const files = [...(el.files || [])]; el.value = ''; if (id && files.length) sendImages(id, files); },
    'chat-dict': () => { const id = curId(); if (!id) return; if (S.dict) stopDict(); else startDict(id); refresh(); },
    'chat-rec': () => startRec(),
    'chat-rec-stop': () => stopRec(true),
    'chat-rec-cancel': () => stopRec(false),
    'chat-transcribe': async el => {
      const id = curId(), c = S.conv.get(id), m = c?.list.find(x => String(x.id) === el.dataset.arg); if (!m) return;
      el.disabled = true; el.textContent = 'Přepisuji…';
      try { m.transcript = await data.chatTranscribe(m.id, m.path); refresh(); }
      catch (e) { toast(e.code === 'TRANSCRIBE_UNAVAILABLE' ? 'Přepis hlasovek se zapne, až bude na serveru klíč. Zatím jde diktovat přímo do zprávy.' : e.message, { ico: 'alert', ms: 5000 }); el.disabled = false; el.textContent = 'Přepsat na text'; }
    },
    'chat-hide': async el => {
      const id = curId(), c = S.conv.get(id); if (!c) return;
      if (!(await confirm({ title: 'Smazat zprávu?', body: 'Zmizí všem v konverzaci.', ok: 'Smazat', tone: 'danger' }))) return;
      try { await data.chatHide(Number(el.dataset.arg)); c.list = c.list.filter(m => String(m.id) !== el.dataset.arg); reload('chat-threads'); refresh(); } catch (e) { toast(e.message, { tone: 'bad', ico: 'alert' }); }
    },
    'chat-new': () => set({ modal: { type: 'chat-edit', title: '', emoji: '💬', html: editHtml } }),
    'chat-edit': () => { const t = (use('chat-threads', data.chatThreads).data || []).find(x => x.id === curId()); if (t) set({ modal: { type: 'chat-edit', id: t.id, title: t.title, emoji: t.emoji || '💬', html: editHtml } }); },
    'chat-emoji': el => { ui.modal.title = document.querySelector('[data-k="cd-title"]')?.value ?? ui.modal.title; ui.modal.emoji = el.dataset.arg; set({}); },
    'chat-save': async form => {
      const m = ui.modal, title = form.title.value.trim(); if (!title) return;
      try {
        if (m.id) { await data.chatSet(m.id, { title, emoji: m.emoji }); set({ modal: null }); reload('chat-threads'); }
        else { const t = await data.chatNew(title, m.emoji); set({ modal: null }); reload('chat-threads'); go('chat/' + t.id); }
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
