// Zpětná vazba (Jakub 18. 12.: "zeď, kam se ukládají videa, která nám lidi poslali, nahrát jedním velkým tlačítkem,
// automaticky hezký screenshot pochval se svolením se jménem, videa buď všechna puštěná, nebo jednoduchý player / full screen").
// Záložka Zeď = admin_feedback_wall: videa nahraná tady (bucket feedback-videos) + videa z mailů na info@ + pochvaly, ke kterým
// zákazník dal svolení (Tužka značí odpovědi consent=yes; ručně tlačítko "Svolení mám"). Nic se nemaže, jen skrývá.
// Zeď je jeden trvalý DOM prvek (jako Zeď portrétů): Ateliér překresluje celou obrazovku a videa by jinak začínala znovu.
// Záložka Recenze = recenze z generátoru (RPC admin_feedback, moderace = jen interní stav).
import { ui, set, toast, confirm, empty } from '../ui.js';
import { akce, zamceno, chybaText, chybaToast, chybaKarta, stareData, dalsi, doCasu } from './ostatni-spolecne.js';
import { esc, num, norm, ago, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { WRITES } from '../config.js';
import { detail as customer } from './zakaznici-live.js';

const SOURCES = [
  { id: 'review', label: 'Recenze z generátoru', live: true },
  { id: 'meta', label: 'Komentáře Facebook a Instagram', live: false },
];
const FILTERS = [['pending', 'Ke kontrole'], ['approved', 'Schválené'], ['rejected', 'Zamítnuté'], ['all', 'Vše']];
const STARS = [5, 4, 3, 2, 1];
const KUS = 15; // recenzí najednou, zbytek na klik
const st = () => (ui.f.fb ||= { status: null, kolik: KUS, stars: 0, q: '', tab: 'zed' });
const stars = n => `<span class="fb-stars" aria-label="${n} z 5 hvězd">${'★'.repeat(n)}<span class="fb-off">${'★'.repeat(5 - n)}</span></span>`;
const BADGE = { pending: ['warn', 'Ke kontrole'], approved: ['ok', 'Schváleno'], rejected: ['bad', 'Zamítnuto'] };
const tabsHtml = () => `<div class="seg zv-tabs" role="group" aria-label="Zobrazení">${[['zed', 'Od zákazníků'], ['recenze', 'Z generátoru']].map(([k, l]) => `<button type="button" aria-pressed="${st().tab === k}" data-act="fb-tab" data-arg="${k}" data-k="fb-tab-${k}">${l}</button>`).join('')}</div>`;

function row(x) {
  const [tone, lab] = BADGE[x.status] || ['', x.status], z = zamceno('fb:' + x.id) ? 'disabled' : '';
  return `<li class="fb-item" data-el="recenze" tabindex="-1">
    <div class="fb-top">${stars(x.rating)}<b class="trunc">${esc(x.name || 'Bez jména')}</b>${st().status === 'all' ? `<span class="badge ${tone}">${lab}</span>` : ''}
      <span class="muted small fb-when" title="${esc(new Date(x.at).toLocaleString('cs-CZ'))}">${esc(ago(Date.parse(x.at)))}</span></div>
    <p class="fb-body">${esc(x.body)}</p>
    <div class="fb-meta muted small">${x.email ? esc(x.email) + ' · ' : ''}${x.generations ? count(x.generations, 'portrét', 'portréty', 'portrétů') + ' · ' : ''}<a href="#/zpetna-vazba/z/${esc(x.id)}">Zákazník</a>
      ${WRITES ? `<span class="fb-akce">${x.status !== 'approved' ? `<button type="button" class="btn btn-sm btn-soft" data-act="fb-set" data-arg="${esc(x.id)}" data-status="approved" ${z}>${icon('check', 14)}Schválit</button>` : ''}
        ${x.status !== 'rejected' ? `<button type="button" class="btn btn-sm btn-quiet" data-act="fb-set" data-arg="${esc(x.id)}" data-status="rejected" ${z}>${icon('x', 14)}Zamítnout</button>` : ''}
        ${x.status !== 'pending' ? `<button type="button" class="btn btn-sm btn-quiet" data-act="fb-set" data-arg="${esc(x.id)}" data-status="pending" ${z}>${icon('undo', 14)}Vrátit</button>` : ''}</span>` : ''}</div>
  </li>`;
}

function reviews(tabs) {
  const head = lede => `<header class="page-head"><div class="titles"><h1>Recenze</h1><p class="lede">${lede}</p></div>
    <div class="actions">${tabs}<button type="button" class="btn" data-act="fb-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
  if (!data.feedback) return `<div class="page">${head('Co nám zákazníci píšou.')}${empty({ title: 'Zpětná vazba ukazuje jen živá data', text: 'Otevřete admin na admin.pustay.cz/atelier/ a přihlaste se.' })}</div>`;
  const r = use('feedback', () => data.feedback());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
return `<div class="page">${head(r.status === 'error' ? (off ? 'Ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}${r.status === 'error' ? chybaKarta(r, 'fb-reload', 'Recenze se nepodařilo načíst') : '<section class="card"><div class="skeleton sk-block"></div></section>'}</div>`;
  }
  const c = r.data.counts || {}, all = r.data.rows || [], f = st();
  if (f.status == null) f.status = c.pending ? 'pending' : 'all'; // napoprvé to, co čeká
  const dist = STARS.map(n => [n, all.filter(x => x.rating === n).length]), max = Math.max(1, ...dist.map(d => d[1]));
  const q = norm(f.q.trim());
  const rows = all.filter(x => (f.status === 'all' || x.status === f.status) && (!f.stars || x.rating === f.stars) && (!q || norm(`${x.name || ''} ${x.body} ${x.email || ''}`).includes(q)));
  const lede = c.total ? `<b>${count(c.total, 'recenze', 'recenze', 'recenzí')}</b>, průměr <b>${String(c.avg ?? 0).replace('.', ',')}${NB}★</b>${c.pending ? ` · <b>${c.pending}</b> ke kontrole` : ''}${c.week ? ` · ${c.week} za 7${NB}dní` : ''}.` : 'Zatím žádná recenze. Okno s recenzí se ukáže zákazníkům po 30 generacích.';
  return `<div class="page feedback">${head(lede)}${stareData(r)}
    <div class="fb-grid">
      <aside class="fb-side">
        <section class="card fb-sum" data-el="hodnoceni">
          <div class="fb-avg"><span class="fb-big tnum">${String(c.avg ?? '–').replace('.', ',')}</span>${stars(Math.round(c.avg || 0))}<span class="muted small">${count(c.total || 0, 'hodnocení', 'hodnocení', 'hodnocení')}</span></div>
          <ul class="fb-dist">${dist.map(([n, k]) => `<li><button type="button" class="fb-bar ${f.stars === n ? 'is-on' : ''}" data-act="fb-stars" data-arg="${n}" data-k="fb-hv-${n}" aria-pressed="${f.stars === n}"><span class="tnum">${n}${NB}★</span><span class="progress thin"><span data-css="width:${((k / max) * 100).toFixed(1)}%"></span></span><span class="tnum muted">${k}</span></button></li>`).join('')}</ul>
        </section>
        <section class="card fb-sources" data-el="zdroje"><div class="card-head"><h2>Zdroje</h2></div>
          <ul>${SOURCES.map(s => `<li class="${s.live ? '' : 'muted'}"><span class="dot ${s.live ? 'ok' : 'off'}" aria-hidden="true"></span>${esc(s.label)}${s.live ? `<span class="tnum muted small">${num(c.total || 0)}</span>` : '<span class="badge">brzy</span>'}</li>`).join('')}</ul>
        </section>
      </aside>
      <section class="card fb-list" data-el="recenze-seznam">
        <div class="fb-tools">
          <div class="seg" role="group" aria-label="Stav">${FILTERS.map(([k, l]) => `<button type="button" aria-pressed="${f.status === k}" data-act="fb-status" data-arg="${k}" data-k="fb-st-${k}">${l}${k !== 'all' && c[k] ? ` <span class="muted">${c[k]}</span>` : ''}</button>`).join('')}</div>
          <label class="search"><span class="sr">Hledat v recenzích</span>${icon('search', 18)}<input class="input" data-input="fb-q" data-k="fb-q" value="${esc(f.q)}" placeholder="Hledat v recenzích…" autocomplete="off"></label>
          ${f.stars ? `<button type="button" class="chip" aria-pressed="true" data-act="fb-stars" data-arg="${f.stars}">${f.stars}${NB}★ ${icon('x', 12)}</button>` : ''}
        </div>
        ${rows.length ? `<ul class="fb-items">${rows.slice(0, f.kolik).map(row).join('')}</ul>${dalsi(Math.min(f.kolik, rows.length), rows.length, 'fb-more', KUS)}` : `<p class="muted fb-none">${!all.length ? 'Zatím tu nic není.' : f.status === 'pending' && !q && !f.stars ? 'Hotovo, na kontrolu nic nečeká.' : 'Nic neodpovídá filtru.'}</p>`}
      </section>
    </div></div>`;
}

// ---------- Zeď ----------
const read = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* blocked */ } };
const SHOW = [['all', 'Vše'], ['video', 'Videa'], ['photo', 'Fotky'], ['quote', 'Pochvaly']];
const W = {
  el: null, grid: null, waitBox: null, bar: null, lb: null, io: null, sig: '', d: null, tiles: new Map(), urls: new Map(),
  auto: read('atelier.zv.auto', '1') === '1', show: read('atelier.zv.show', 'all'), hidden: false,
  ups: [], editing: null, koncept: new Map(), uklada: false, lbList: [], lbAt: -1, lbX: null, lbSamo: 0, near: null,
};
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const isVid = x => x.kind === 'video';
const who = x => x.name || (x.source === 'mail' ? 'Zákazník z mailu' : 'Video');
const SRC = { upload: 'nahráno', mail: 'z mailu', drive: 'z Google Disku' };

// Videa: přehrává se webová verze (H.264 MP4, převod GitHub Actions zed-videa.yml), dokud není, tak originál.
function sign(path, bucket) {
  const k = bucket + ':' + path;
  if (!W.urls.has(k)) W.urls.set(k, data.signed(path, bucket).catch(() => null).then(u => { if (!u) W.urls.delete(k); return u; })); // neúspěch se nepamatuje, příště se zkusí znovu
  return W.urls.get(k);
}
const forgetUrl = (path, bucket) => { W.urls.delete(bucket + ':' + path); data.forget?.(path, bucket); };
async function url(x) {
  if (x.url) return x.url;
  return x.play ? sign(x.play, 'feedback-videos') : sign(x.path, x.bucket);
}
const posterUrl = x => (x.poster ? sign(x.poster, 'feedback-videos') : Promise.resolve(null));
// Název staženého souboru: Jana-K-1234.mp4 (bez diakritiky, ať jde všude otevřít)
function fileName(x, ext) {
  const base = [x.name || 'video', x.order].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'video';
  return `${base}.${ext}`;
}
async function download(x, original = false) {
  const web = x.play && !original;
  const path = web ? x.play : x.path, bucket = web ? 'feedback-videos' : x.bucket;
  const ext = web ? 'mp4' : ((x.filename || x.path).match(/\.([A-Za-z0-9]{2,5})$/)?.[1] || 'mp4').toLowerCase();
  const u = await data.signed(path, bucket).catch(() => null);
  if (!u) { toast('Soubor se nepodařilo otevřít. Zkuste to znovu.', { tone: 'warn', ico: 'alert' }); return; }
  const a = document.createElement('a');
  a.href = u + (u.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(fileName(x, ext));
  a.download = fileName(x, ext); a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
}
const dlBtn = x => isVid(x) && !x.url ? `<button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="dl" title="Stáhnout video${x.play ? ' (MP4, hraje všude)' : ''}" aria-label="Stáhnout video">${icon('download', 16)}</button>` : '';

function build() {
  W.el = h(`<div class="zv">
    <div class="zv-bar"></div>
    <section class="zv-up" data-el="nahrat">
      <label class="zv-drop">
        <input class="sr" type="file" accept="video/*,image/*" multiple>
        <span class="zv-drop-ico">${icon('plus', 34)}</span>
        <span class="zv-drop-t">Nahrát video</span>
        <span class="zv-drop-s">nebo sem přetáhněte soubory · videa z WhatsAppu, z mobilu, i víc naráz</span>
      </label>
      <ul class="zv-ups"></ul>
    </section>
    <div class="zv-grid"></div>
    <details class="zv-wait"><summary></summary><p class="muted small">Prosbu o svolení jsme poslali. Až zákazník odpoví „Ano“, Tužka to pozná a karta se sama přesune na zeď. Svolení z WhatsAppu nebo telefonu potvrďte tlačítkem.</p><div class="zv-grid zv-grid-wait"></div></details>
    <div class="zv-lb" hidden></div>
  </div>`);
  W.bar = W.el.querySelector('.zv-bar'); W.grid = W.el.querySelector('.zv-grid'); W.waitBox = W.el.querySelector('.zv-wait');
  W.lb = W.el.querySelector('.zv-lb');
  W.io = new IntersectionObserver(es => es.forEach(e => {
    const v = e.target; v._vis = e.isIntersecting;
    if (W.auto && e.isIntersecting) v.play().catch(() => {}); else if (!e.isIntersecting || !W.auto) v.pause();
  }), { rootMargin: '120px' });
  W.near = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { W.near.unobserve(e.target); e.target._nacti?.(); } }), { rootMargin: '500px' });
  W.el.addEventListener('click', onClick);
  W.el.addEventListener('input', e => { const f = e.target.closest('[data-zv-form]'); if (f) W.koncept.set(f.dataset.zvForm, { name: f.elements.name.value, body: f.elements.body.value }); });
  W.el.addEventListener('change', e => { if (e.target.matches('.zv-drop input')) { upload([...e.target.files]); e.target.value = ''; } });
  const drop = W.el.querySelector('.zv-up');
  W.el.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); drop.classList.add('is-over'); } });
  W.el.addEventListener('dragleave', e => { if (!W.el.contains(e.relatedTarget)) drop.classList.remove('is-over'); });
  W.el.addEventListener('drop', e => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); drop.classList.remove('is-over'); upload([...e.dataTransfer.files]); });
}

function paintBar() {
  const d = W.d || { media: [], quotes: [] };
  const vids = d.media.filter(x => !x.hidden && x.kind === 'video').length, pics = d.media.filter(x => !x.hidden && x.kind === 'image').length;
  const ok = d.quotes.filter(x => x.consent === 'true' && !x.hidden).length;
  const hid = d.media.filter(x => x.hidden).length + d.quotes.filter(x => x.hidden).length;
  const aktivni = W.bar.contains(document.activeElement) ? document.activeElement.dataset : null;
  const html = `<div class="seg" role="group" aria-label="Co ukázat">${SHOW.map(([k, l]) => `<button type="button" aria-pressed="${W.show === k}" data-zv="show" data-arg="${k}">${l}${k === 'video' ? ` <span class="muted">${vids}</span>` : k === 'photo' ? ` <span class="muted">${pics}</span>` : k === 'quote' ? ` <span class="muted">${ok}</span>` : ''}</button>`).join('')}</div>
    <span class="grow"></span>
    ${hid ? `<button type="button" class="chip" aria-pressed="${W.hidden}" data-zv="hidden">${icon('eye', 14)}Skryté ${hid}</button>` : ''}
    <button type="button" class="btn ${W.auto ? 'btn-soft' : ''}" data-zv="auto" aria-pressed="${W.auto}">${icon(W.auto ? 'pause' : 'play', 18)}${W.auto ? 'Zastavit videa' : 'Pustit všechna videa'}</button>`;
  if (W.barHtml === html) return; // jinak by se tlačítko vyměnilo pod prstem
  W.bar.innerHTML = html; W.barHtml = html;
  if (aktivni) W.bar.querySelector(`[data-zv="${aktivni.zv}"]${aktivni.arg ? `[data-arg="${aktivni.arg}"]` : ''}`)?.focus({ preventScroll: true });
}

// Gmail sends attachments over 25 MB as a Google Drive link: a card with the link (downloading is up to the customer's sharing).
function linkTile(x) {
  return h(`<figure class="zv-t zv-v zv-link${x.hidden ? ' is-hidden' : ''}" data-ref="${esc(x.ref)}">
    <a class="zv-link-in" href="${esc(/^https:\/\/drive\.google\.com\//.test(x.url) ? x.url : '#')}" target="_blank" rel="noopener noreferrer">
      <span class="zv-link-ico">${icon('play', 26)}</span><b>Video na Google Disku</b><span class="small">Přišlo odkazem. Když je sdílené pro každého s odkazem, stáhne se samo do hodiny. Jinak ho otevřete, stáhněte a přetáhněte sem.</span></a>
    <figcaption><b class="trunc">${esc(who(x))}</b><span class="muted small">${esc([SRC[x.source], x.order, ago(Date.parse(x.at))].filter(Boolean).join(' · '))}</span>
      ${WRITES ? `<span class="zv-acts"><button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="hide" title="${x.hidden ? 'Vrátit na zeď' : 'Skrýt'}" aria-label="${x.hidden ? 'Vrátit na zeď' : 'Skrýt'}">${icon(x.hidden ? 'undo' : 'x', 16)}</button></span>` : ''}</figcaption>
  </figure>`);
}

// Víc souborů z jedné objednávky = jedna dlaždice (Jakub 20. 12.): ukáže první video (jinak fotku) a kolik toho je.
const groupLabel = items => { const v = items.filter(isVid).length, p = items.length - v;
  return [v && count(v, 'video', 'videa', 'videí'), p && count(p, 'fotka', 'fotky', 'fotek')].filter(Boolean).join(' · '); };
// Jedna dlaždice = jedna objednávka. Víc souborů = pás, který se přejíždí prstem (na počítači šipky), počítadlo 1/3.
const kindBadge = y => `<span class="zv-kind">${isVid(y) ? icon('play', 12) + 'Video' : icon('camera', 12) + 'Fotka'}</span>`;
function slideHtml(y, k) {
  return `<div class="zv-slide" data-i="${k}">${isVid(y) ? '<video muted loop playsinline preload="metadata"></video>' : '<img alt="" decoding="async">'}
    <button type="button" class="zv-play" data-zv="open" data-idx="${k}" aria-label="${isVid(y) ? 'Přehrát celé se zvukem' : 'Zobrazit fotku'}">${icon(isVid(y) ? 'play' : 'camera', 26)}</button>${kindBadge(y)}</div>`;
}
function loadSlide(y, slide) {
  const m = slide.querySelector('video,img');
  let retried = false;
  // Prohlížeč, který formát neumí (iPhone .mov v Chrome na Windows), dá chybu nebo video bez obrazu → text + Stáhnout.
  const noPlay = () => { if (!isVid(y) || slide.classList.contains('is-noplay')) return; slide.classList.add('is-noplay');
    slide.append(h(`<p class="zv-noplay">${y.conv === 'failed' ? 'Tohle video prohlížeč neumí přehrát.' : 'Video se připravuje pro přehrání v prohlížeči (do hodiny).'} Stáhnout jde hned.</p>`)); };
  const load = () => url(y).then(u => { if (!u) { slide.classList.add('is-nacteno'); noPlay(); return; } m.src = isVid(y) && !y.url ? u + '#t=0.1' : u; });
  m.addEventListener(isVid(y) ? 'loadeddata' : 'load', () => { retried = false; slide.classList.add('is-nacteno'); });
  m.addEventListener('error', () => {
    if (y.url) return;
    if (retried) { noPlay(); return; }
    retried = true; forgetUrl(y.play || y.path, y.play ? 'feedback-videos' : y.bucket); load();
  });
  if (isVid(y)) {
    if (y.w && y.h) m.style.aspectRatio = `${y.w} / ${y.h}`; // místo hned, i než se video načte
    m.addEventListener('loadedmetadata', () => { if (!m.videoWidth) noPlay(); });
  }
  // Soubory se stahují, až když je dlaždice blízko: zeď jich má desítky.
  slide._nacti = () => { if (isVid(y)) posterUrl(y).then(p => { if (p) m.poster = p; }); load(); if (isVid(y)) W.io.observe(m); };
  W.near.observe(slide);
}
function videoTile(x) {
  const items = x.items || [x], n = items.length, many = n > 1;
  const f = h(`<figure class="zv-t zv-v${x.hidden ? ' is-hidden' : ''}${many ? ' is-group' : ''}" data-ref="${esc(x.ref)}">
    <div class="zv-media"><div class="zv-strip">${items.map(slideHtml).join('')}</div>
      ${many ? `<span class="zv-more tnum">1/${n}</span>
        <button type="button" class="zv-arr zv-arr-l" data-zv="slide" data-arg="-1" aria-label="Předchozí">${icon('arrowL', 18)}</button>
        <button type="button" class="zv-arr zv-arr-r" data-zv="slide" data-arg="1" aria-label="Další">${icon('arrowR', 18)}</button>` : ''}
      ${x.pinned ? `<span class="zv-pin" title="Připnuto nahoře">${icon('pin', 14)}</span>` : ''}</div>
    <figcaption><b class="trunc">${esc(who(x))}</b><span class="muted small">${esc([many ? groupLabel(items) : SRC[x.source], x.order, ago(Date.parse(x.at))].filter(Boolean).join(' · '))}</span>
      <span class="zv-acts">${items.some(y => isVid(y) && !y.url) ? `<button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="dl" title="Stáhnout" aria-label="Stáhnout">${icon('download', 16)}</button>` : ''}${WRITES ? `<button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="pin" title="${x.pinned ? 'Odepnout' : 'Připnout nahoru'}" aria-label="${x.pinned ? 'Odepnout' : 'Připnout nahoru'}">${icon('pin', 16)}</button>
        <button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="hide" title="${x.hidden ? 'Vrátit na zeď' : many ? 'Odstranit tento soubor ze zdi' : 'Odstranit ze zdi'}" aria-label="${x.hidden ? 'Vrátit na zeď' : 'Odstranit ze zdi'}">${icon(x.hidden ? 'undo' : 'trash', 16)}</button>` : ''}</span></figcaption>
  </figure>`);
  f._cur = 0;
  f.querySelectorAll('.zv-slide').forEach((sl, k) => loadSlide(items[k], sl));
  if (many) {
    const strip = f.querySelector('.zv-strip'), cnt = f.querySelector('.zv-more');
    strip.addEventListener('scroll', () => {
      const k = Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
      if (k !== f._cur) { f._cur = k; cnt.textContent = `${k + 1}/${n}`; }
    }, { passive: true });
  }
  return f;
}

function quoteTile(x) {
  const ed = W.editing === x.ref, kc = W.koncept.get(x.ref) || x;
  const f = h(`<figure class="zv-t zv-q${x.hidden ? ' is-hidden' : ''}${x.consent !== 'true' ? ' is-wait' : ''}" data-ref="${esc(x.ref)}">
    ${ed ? `<form class="zv-edit" data-zv-form="${esc(x.ref)}">
        <label class="field"><span class="small muted">Jméno (křestní + první písmeno příjmení)</span><input class="input" name="name" value="${esc(kc.name)}" maxlength="60"></label>
        <label class="field"><span class="small muted">Text</span><textarea class="input" name="body" rows="5" maxlength="800">${esc(kc.body)}</textarea></label>
        <div class="zv-acts"><button type="submit" class="btn btn-sm btn-primary">${icon('check', 14)}Uložit</button><button type="button" class="btn btn-sm btn-quiet" data-zv="edit-cancel">Zrušit</button></div>
      </form>` : `<div class="zv-shot">
        <span class="zv-qm" aria-hidden="true">“</span>
        <p class="zv-body">${esc(x.body)}</p>
        <div class="zv-who"><span class="zv-av" aria-hidden="true">${esc((x.name || '?').trim()[0] || '?')}</span><span><b>${esc(x.name)}</b><span class="zv-stars" aria-label="5 z 5">★★★★★</span></span></div>
        <span class="zv-brand">nechsenakreslit.cz</span>
      </div>`}
    <figcaption><span class="muted small trunc">${esc([x.consent === 'true' ? 'svolení ✓' : x.consent === 'false' ? 'svolení odmítnuto' : 'čeká na svolení', x.order, ago(Date.parse(x.at))].filter(Boolean).join(' · '))}</span>
      <span class="zv-acts">
        ${x.consent === 'true' ? `<button type="button" class="btn btn-sm btn-soft" data-zv="png">${icon('download', 14)}Obrázek</button>` : WRITES && x.consent === 'waiting' ? `<button type="button" class="btn btn-sm btn-soft" data-zv="consent">${icon('check', 14)}Svolení mám</button>` : ''}
        ${WRITES && !ed ? `<button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="edit" title="Upravit jméno a text" aria-label="Upravit jméno a text">${icon('pencil', 16)}</button>
          <button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="pin" title="${x.pinned ? 'Odepnout' : 'Připnout nahoru'}" aria-label="${x.pinned ? 'Odepnout' : 'Připnout nahoru'}">${icon('pin', 16)}</button>
          <button type="button" class="btn btn-icon btn-sm btn-quiet" data-zv="hide" title="${x.hidden ? 'Vrátit' : 'Skrýt'}" aria-label="${x.hidden ? 'Vrátit' : 'Skrýt'}">${icon(x.hidden ? 'undo' : 'x', 16)}</button>` : ''}
      </span></figcaption>
  </figure>`);
  return f;
}

// One tile per ref; a tile is rebuilt only when its own data changed (videos keep playing through refreshes).
function tileFor(x) {
  const key = JSON.stringify(x) + (W.editing === x.ref ? ':e' : '');
  const old = W.tiles.get(x.ref);
  if (old && old._key === key) return old;
  if (old) old.querySelectorAll('.zv-slide').forEach(sl => W.near.unobserve(sl));
  if (old) old.querySelectorAll('video').forEach(v => { W.io.unobserve(v); v.pause(); v.removeAttribute('src'); v.load(); });
  const t = x.kind === 'quote' ? quoteTile(x) : x.kind === 'link' ? linkTile(x) : videoTile(x); t._key = key; t._x = x; W.tiles.set(x.ref, t);
  return t;
}

// Videa a fotky jedné objednávky do jedné dlaždice; první je video (to se hýbe), jinak nejnovější fotka.
function group(list) {
  const out = [], by = new Map();
  for (const x of list) {
    if (x.kind === 'link' || !x.order) { out.push(x); continue; }
    let g = by.get(x.order);
    if (!g) { g = { items: [] }; by.set(x.order, g); out.push(g); }
    g.items.push(x);
  }
  return out.map(g => {
    if (!g.items) return g;
    if (g.items.length === 1) return g.items[0];
    const items = [...g.items].sort((a, b) => isVid(b) - isVid(a)), head = items[0];
    return { ...head, ref: 'g:' + head.order + ':' + items.map(y => y.ref).join(','), items, pinned: items.some(y => y.pinned) };
  });
}

function paint() {
  if (!W.el) return;
  paintBar();
  const d = W.d || { media: [], quotes: [] };
  const vis = x => W.hidden ? x.hidden : !x.hidden;
  const want = { all: () => true, video: x => x.kind === 'video' || x.kind === 'link', photo: x => x.kind === 'image', quote: () => false }[W.show] || (() => true);
  const media = group(d.media.filter(x => vis(x) && want(x)));
  const ok = W.show === 'video' || W.show === 'photo' ? [] : d.quotes.filter(x => vis(x) && (W.hidden || x.consent === 'true'));
  // mix: pinned first, then newest; quotes spread between videos so the wall reads like a wall, not two lists
  const pinned = [...media, ...ok].filter(x => x.pinned), rest = [media.filter(x => !x.pinned), ok.filter(x => !x.pinned)];
  const mixed = [...pinned]; let i = 0, j = 0;
  while (i < rest[0].length || j < rest[1].length) { if (i < rest[0].length) mixed.push(rest[0][i++]); if (i < rest[0].length && i % 2 === 0) mixed.push(rest[0][i++]); if (j < rest[1].length) mixed.push(rest[1][j++]); }
  const used = new Set();
  // replace children only when the order really changed: removing a playing <video> from the page stops it
  const place = (box, list) => { const nodes = list.map(x => { used.add(x.ref); return tileFor(x); }); const cur = [...box.children]; if (cur.length !== nodes.length || cur.some((n, k) => n !== nodes[k])) box.replaceChildren(...nodes); };
  place(W.grid, mixed);
  W.lbList = mixed.flatMap(x => x.items || [x]).filter(x => x.kind === 'video' || x.kind === 'image');
  if (W.lbX) { W.lbAt = W.lbList.findIndex(x => x.ref === W.lbX.ref); const c = W.lb.querySelector('.zv-lb-n'); if (c && W.lbAt >= 0) c.textContent = `${W.lbAt + 1}/${W.lbList.length}`; } // seznam se pod přehrávačem mění, otevřené video zůstává
  const waiting = W.hidden || W.show === 'video' || W.show === 'photo' ? [] : d.quotes.filter(x => !x.hidden && x.consent === 'waiting');
  W.waitBox.hidden = !waiting.length;
  W.waitBox.querySelector('summary').textContent = `Čekají na svolení: ${waiting.length}`;
  place(W.waitBox.querySelector('.zv-grid-wait'), waiting);
  for (const [ref, t] of W.tiles) if (!used.has(ref)) { t.querySelectorAll('video').forEach(v => W.io.unobserve(v)); t.querySelectorAll('.zv-slide').forEach(sl => W.near.unobserve(sl)); W.tiles.delete(ref); }
  if (!mixed.length && !W.hidden) W.grid.replaceChildren(h(`<p class="muted zv-none">${W.d ? (W.show === 'all' ? 'Zatím tu nic není. Nahrajte první video tlačítkem nahoře.' : 'V téhle kategorii zatím nic není.') : W.chyba ? '' : 'Načítám…'}</p>`));
  paintUps();
}
function paintUps() {
  const box = W.el.querySelector('.zv-ups');
  box.innerHTML = W.ups.map(u => `<li class="${u.err ? 'is-err' : u.done ? 'is-done' : ''}"><span class="trunc">${esc(u.name)}</span>
    ${u.err ? `<span class="small">${esc(u.err)}</span><span class="zv-ups-b"><button type="button" class="btn btn-sm" data-zv="up-znovu" data-arg="${W.ups.indexOf(u)}">Nahrát znovu</button><button type="button" class="btn btn-sm btn-icon btn-quiet" data-zv="up-pryc" data-arg="${W.ups.indexOf(u)}" aria-label="Skrýt">${icon('x', 16)}</button></span>` : u.done ? `<span class="small">${icon('check', 14)} na zdi</span>` : `<span class="progress thin"><span></span></span><span class="small tnum">${Math.round(u.p * 100)} %</span>`}</li>`).join('');
  box.querySelectorAll('.progress > span').forEach((el, k) => { const u = W.ups.filter(y => !y.err && !y.done)[k]; if (u) el.style.width = Math.round(u.p * 100) + '%'; }); // CSP: no inline style attributes
}

async function upload(files) {
  if (!WRITES || !data.feedbackUpload) { toast('Nahrávat jde jen po přihlášení.', { tone: 'warn', ico: 'alert' }); return; }
  files = files.filter(f => /^(video|image)\//.test(f.type) || /\.(mp4|mov|m4v|webm|3gp|jpe?g|png|webp|heic)$/i.test(f.name));
  if (!files.length) { toast('Tohle není video ani fotka.', { tone: 'warn', ico: 'alert' }); return; }
  W.ups = W.ups.filter(u => !u.done);
  const jobs = files.map(f => ({ name: f.name, p: 0, f }));
  W.ups.push(...jobs); paintUps();
  for (const u of jobs) { // one by one: a phone on hotel wifi should not choke on five parallel 200 MB uploads
    try {
      if (u.f.size > 500 * 1024 * 1024) throw new Error('Větší než 500 MB, zkraťte ho.');
      await data.feedbackUpload(u.f, p => { u.p = p; paintUps(); });
      u.done = true;
    } catch (e) { u.err = chybaText(e); }
    paintUps();
  }
  const ok = jobs.filter(u => u.done).length;
  if (ok) toast(ok === 1 ? (/^image/.test(jobs.find(u => u.done).f.type) ? 'Fotka je na zdi' : 'Video je na zdi') : count(ok, 'soubor je', 'soubory jsou', 'souborů je') + ' na zdi', { ico: 'check' });
  await refreshWall();
  setTimeout(() => { W.ups = W.ups.filter(u => !u.done); paintUps(); }, 4000);
}

addEventListener('beforeunload', e => { if (W.ups.some(u => !u.done && !u.err)) e.preventDefault(); }); // rozjeté nahrávání by zmizelo
async function refreshWall() { reload('fbwall'); }

async function setItem(ref, patch, msg) {
  let ok = false;
  try { await doCasu(data.feedbackWallSet(ref, patch)); ok = true; if (msg) toast(msg, { ico: 'check', ms: 2500 }); } catch (e) { chybaToast(e); }
  refreshWall(); return ok;
}

async function setItems(x, patch, msg) {
  if (!x.items) return setItem(x.ref, patch, msg);
  try { for (const y of x.items) await doCasu(data.feedbackWallSet(y.ref, patch)); toast(msg, { ico: 'check', ms: 2500 }); } catch (e) { chybaToast(e); }
  refreshWall();
}

function onClick(e) {
  if (e.target.closest('a[href^="#/zpetna-vazba/z/"]')) { closeLb(); return; }
  const b = e.target.closest('[data-zv]'); if (!b) { if (e.target === W.lb || e.target.classList.contains('zv-lb-back')) closeLb(); return; }
  const t = b.closest('[data-ref]'), x = t?._x, a = b.dataset.zv;
  e.preventDefault();
  if (a === 'show') { W.show = b.dataset.arg; keep('atelier.zv.show', W.show); paint(); }
  else if (a === 'hidden') { W.hidden = !W.hidden; paint(); }
  else if (a === 'auto') { W.auto = !W.auto; keep('atelier.zv.auto', W.auto ? 1 : 0); W.el.querySelectorAll('.zv-grid video').forEach(v => (W.auto && v._vis ? v.play().catch(() => {}) : v.pause())); paintBar(); }
  else if (a === 'open') { const y = x.items ? x.items[+b.dataset.idx || 0] : x; openLb(W.lbList.findIndex(z => z.ref === y.ref)); }
  else if (a === 'slide') { const strip = t.querySelector('.zv-strip'); strip.scrollBy({ left: +b.dataset.arg * strip.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  else if (a === 'pin') setItems(x, { pinned: !x.pinned }, x.pinned ? 'Odepnuto' : 'Připnuto nahoru');
  else if (a === 'hide' && x.items && !x.hidden) { const y = x.items[t._cur || 0]; setItem(y.ref, { hidden: true }, isVid(y) ? 'Video odstraněno ze zdi. Vrátit jde pod Skryté.' : 'Fotka odstraněna ze zdi. Vrátit jde pod Skryté.'); }
  else if (a === 'hide') setItems(x, { hidden: !x.hidden }, x.hidden ? 'Vráceno na zeď' : x.items ? `Odstraněno ze zdi (${x.items.length}×). Vrátit jde pod Skryté.` : x.kind === 'quote' ? 'Skryto (najdete pod Skryté)' : 'Odstraněno ze zdi. Vrátit jde pod Skryté.');
  else if (a === 'consent') confirm({ title: 'Máte svolení zákazníka?', ok: 'Ano, svolení mám', el: 'zv-svoleni', body: `<p><b>${esc(x.name)}</b> souhlasí, že pochvalu ukážeme i se jménem.</p><p class="muted small">Karta se přesune na zeď a půjde z ní stáhnout obrázek na sítě. Vzít zpět to odsud nejde, jen skrýt.</p>` })
    .then(ok => { if (ok) setItem(x.ref, { consent: true }, 'Svolení zapsáno, karta je na zdi'); });
  else if (a === 'up-znovu') { const u = W.ups[+b.dataset.arg]; if (u?.err) { W.ups = W.ups.filter(y => y !== u); upload([u.f]); } }
  else if (a === 'up-pryc') { W.ups = W.ups.filter((_, k) => k !== +b.dataset.arg); paintUps(); }
  else if (a === 'edit') { W.editing = x.ref; paint(); W.el.querySelector(`[data-zv-form] textarea`)?.focus(); }
  else if (a === 'edit-cancel') { W.koncept.delete(W.editing); W.editing = null; paint(); }
  else if (a === 'dl') { const y = x?.items ? x.items[t._cur || 0] : x || W.lbX; if (y) download(y); }
  else if (a === 'dl-orig') download(x || W.lbX, true);
  else if (a === 'png') shot(x).catch(err => toast(err.message || 'Obrázek se nepovedl.', { tone: 'warn', ico: 'alert' }));
  else if (a === 'lb-del') { const y = W.lbX; if (!y) return; if (Date.now() - W.lbSamo < 1000) return toast(`Právě naskočilo další: ${who(y)}. Podívejte se a ťukněte znovu.`, { ico: 'alert', ms: 3500 }); const n = W.lbList.length; if (n > 1) openLb(W.lbAt + 1); else closeLb(); setItem(y.ref, { hidden: true }, `${isVid(y) ? 'Video odstraněno' : 'Fotka odstraněna'} ze zdi: ${who(y)}. Vrátit jde pod Skryté.`); }
  else if (a === 'lb-x') closeLb();
  else if (a === 'lb-prev') openLb(W.lbAt - 1);
  else if (a === 'lb-next') openLb(W.lbAt + 1);
  else if (a === 'lb-fs') { const v = W.lb.querySelector('video,img'); (v?.requestFullscreen?.() || v?.webkitEnterFullscreen?.())?.catch?.(() => {}); }
}
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-zv-form]'); if (!f) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (W.uklada) return;
  const ref = f.dataset.zvForm, patch = { name: f.elements.name.value, body: f.elements.body.value }, btn = f.querySelector('[type=submit]'); // f.name = the form's own name attribute
  W.uklada = true; btn.disabled = true; W.koncept.set(ref, patch);
  setItem(ref, patch, 'Uloženo').then(ok => { W.uklada = false; btn.disabled = false; if (ok) { W.koncept.delete(ref); if (W.editing === ref) { const t = W.tiles.get(ref); if (t?._x) Object.assign(t._x, { name: patch.name || t._x.name, body: patch.body || t._x.body }); W.editing = null; paint(); } } }); // při chybě zůstane text v poli
}, true);

// ---------- přehrávač ----------
async function openLb(i) {
  const n = W.lbList.length; if (!n || i < 0 && W.lbAt < 0) return;
  i = ((i % n) + n) % n; W.lbAt = i; const x = W.lbX = W.lbList[i];
  W.el.querySelectorAll('.zv-grid video').forEach(v => v.pause());
  W.lb.hidden = false;
  W.lb.innerHTML = `<div class="zv-lb-back"></div><div class="zv-lb-in">
    ${isVid(x) ? '<video controls autoplay playsinline></video>' : '<img alt="">'}
    <div class="zv-lb-bar"><b>${esc(who(x))}</b><span class="muted">${esc([SRC[x.source], x.order, ago(Date.parse(x.at))].filter(Boolean).join(' · '))}</span>
      <span class="grow"></span>${n > 1 ? `<span class="muted tnum zv-lb-n">${i + 1}/${n}</span>` : ''}
      <button type="button" class="btn btn-sm" data-zv="lb-fs">${icon('grid', 14)}Celá obrazovka</button>
      ${isVid(x) ? `<button type="button" class="btn btn-sm" data-zv="dl">${icon('download', 14)}Stáhnout</button>` : ''}
      ${isVid(x) && x.play ? `<button type="button" class="btn btn-sm" data-zv="dl-orig" title="Původní soubor, jak ho zákazník poslal">Originál</button>` : ''}
      ${WRITES && !x.hidden ? `<button type="button" class="btn btn-sm" data-zv="lb-del">${icon('trash', 14)}Odstranit</button>` : ''}
      ${x.session ? `<a class="btn btn-sm" href="#/zpetna-vazba/z/${esc(x.session)}">${icon('people', 14)}Zákazník</a>` : ''}</div></div>
    ${n > 1 ? `<button type="button" class="btn btn-icon zv-lb-prev" data-zv="lb-prev" aria-label="Předchozí">${icon('arrowL')}</button><button type="button" class="btn btn-icon zv-lb-next" data-zv="lb-next" aria-label="Další">${icon('arrowR')}</button>` : ''}
    <button type="button" class="btn btn-icon lb-x" data-zv="lb-x" aria-label="Zavřít">${icon('x')}</button>`;
  const u = await url(x); if (W.lbX !== x || W.lb.hidden) return;
  const m = W.lb.querySelector('video,img');
  const nejde = () => { if (W.lbX === x && !W.lb.querySelector('.zv-lb-nejde')) m.after(h(`<p class="zv-lb-nejde" role="alert">${isVid(x) ? 'Tohle video se tu nepodařilo přehrát. Zkuste ho stáhnout.' : 'Fotku se nepodařilo načíst.'}</p>`)); };
  if (m) m.addEventListener('error', () => { forgetUrl(x.play || x.path, x.play ? 'feedback-videos' : x.bucket); nejde(); });
  if (m && u) m.src = u; else nejde();
  if (m?.tagName === 'VIDEO') posterUrl(x).then(p => { if (p && W.lbX === x) m.poster = p; });
  if (m?.tagName === 'VIDEO') m.addEventListener('ended', () => { if (n > 1 && W.lbX === x) { W.lbSamo = Date.now(); openLb(W.lbAt + 1); } }); // „Odstranit“ mířené na předchozí video by smazalo tohle
}
function closeLb() {
  if (!W.lb || W.lb.hidden) return false;
  W.lb.querySelector('video')?.pause(); W.lb.hidden = true; W.lb.textContent = ''; W.lbAt = -1; W.lbX = null;
  if (W.auto) W.el.querySelectorAll('.zv-grid video').forEach(v => v._vis && v.play().catch(() => {}));
  return true;
}

// ---------- "screenshot" pochvaly: PNG 1080 × 1350 (formát příspěvku na Instagram / Facebook) ----------
function wrap(c, text, maxW) {
  const out = []; let line = '';
  for (const w of text.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}
async function shot(x) {
  const W0 = 1080, H0 = 1350, P = 96;
  await Promise.all(['800 64px "Bricolage Grotesque"', '600 40px "Geist"', '500 30px "Geist"'].map(f => document.fonts?.load(f, x.body + x.name).catch(() => {})));
  const cv = document.createElement('canvas'); cv.width = W0; cv.height = H0; const c = cv.getContext('2d');
  c.fillStyle = '#FFF6EC'; c.fillRect(0, 0, W0, H0);
  // karta
  const cx = 64, cy = 64, cw = W0 - 128, ch = H0 - 128;
  c.save(); c.shadowColor = 'rgba(60,30,10,.14)'; c.shadowBlur = 50; c.shadowOffsetY = 16; c.fillStyle = '#fff';
  c.beginPath(); c.roundRect(cx, cy, cw, ch, 48); c.fill(); c.restore();
  c.fillStyle = '#F26A21'; c.font = '800 260px "Bricolage Grotesque", sans-serif'; c.fillText('“', cx + P - 14, cy + 250);
  // text: největší písmo, které se vejde, svisle na střed mezi uvozovkou a podpisem
  const body = String(x.body).trim().replace(/^[„"“]+|[“"”]+$/g, ''), maxW = cw - P * 2, top = cy + 250, bottom = cy + ch - 240;
  let size = 76, lines;
  for (; size >= 34; size -= 2) { c.font = `700 ${size}px "Bricolage Grotesque", sans-serif`; lines = wrap(c, body, maxW); if (lines.length * size * 1.22 <= bottom - top) break; }
  const y0 = top + Math.max(0, (bottom - top - lines.length * size * 1.22) / 2);
  c.fillStyle = '#1D1630'; c.textBaseline = 'top';
  lines.forEach((l, k) => c.fillText(l, cx + P, y0 + k * size * 1.22));
  // jméno + hvězdy
  const ny = cy + ch - 200;
  c.fillStyle = '#F26A21'; c.beginPath(); c.arc(cx + P + 40, ny + 40, 40, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#fff'; c.font = '700 40px "Geist", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText((x.name || '?').trim()[0].toUpperCase(), cx + P + 40, ny + 42);
  c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = '#1D1630'; c.font = '600 40px "Geist", sans-serif'; c.fillText(x.name || 'Spokojený zákazník', cx + P + 104, ny + 34);
  c.fillStyle = '#F0A53A'; c.font = '500 34px "Geist", sans-serif'; c.fillText('★★★★★', cx + P + 104, ny + 80);
  c.fillStyle = '#8A8198'; c.font = '500 30px "Geist", sans-serif'; c.textAlign = 'right'; c.fillText('nechsenakreslit.cz', cx + cw - P, ny + 80);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `pochvala-${(x.name || 'zakaznik').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').toLowerCase()}.png`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Obrázek stažen', { ico: 'download', ms: 2500 });
}

function wall() {
  const r = data.feedbackWall ? use('fbwall', () => data.feedbackWall()) : null;
  if (r?.data && r.data !== W.d) { W.d = r.data; W.pending = true; }
  const chyba = r?.status === 'error' ? chybaText(r.error) : ''; if (chyba !== (W.chyba || '')) { W.chyba = chyba; W.pending = true; }
  const d = W.d, ok = d ? d.quotes.filter(x => x.consent === 'true' && !x.hidden).length : 0, vids = d ? d.media.filter(x => !x.hidden && x.kind === 'video').length : 0, pics = d ? d.media.filter(x => !x.hidden && x.kind === 'image').length : 0, wait = d ? d.quotes.filter(x => x.consent === 'waiting').length : 0;
  const lede = !data.feedbackWall ? 'Zeď ukazuje jen živá data.' : r.status === 'error' && !d ? (/PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code) ? 'Ještě není zapnuté v databázi.' : 'Nepodařilo se načíst.') : d
    ? `<b>${count(vids, 'video', 'videa', 'videí')}</b>, <b>${count(pics, 'fotka', 'fotky', 'fotek')}</b> a <b>${count(ok, 'pochvala', 'pochvaly', 'pochval')}</b> se svolením${wait ? ` · ${count(wait, 'čeká', 'čekají', 'čeká')} na svolení` : ''}.` : 'Načítám…';
  return `<div class="page zv-page"><header class="page-head"><div class="titles"><h1>Recenze</h1><p class="lede">${lede}</p></div><div class="actions">${tabsHtml()}</div></header>${chyba && !d ? chybaKarta(r, 'zv-reload', 'Zeď se nepodařilo načíst') : r ? stareData(r) : ''}<div class="zv-host"></div></div>`;
}

export default {
  title: () => 'Recenze',
  render: () => (st().tab === 'recenze' ? reviews(tabsHtml()) : wall()),
  after: () => {
    if (st().tab === 'recenze') { closeLb(); W.el?.querySelectorAll('video').forEach(v => v.pause()); return; }
    // unchanged page HTML is not re-inserted (main.js appSame): the wall is then still in place and only repaints
    const host = document.querySelector('.zv-host');
    if (!W.el) build();
    if (host) host.replaceWith(W.el);
    if (!W.el.isConnected) return;
    if (W.pending || !W.painted) { W.pending = false; W.painted = true; paint(); }
    else paintBar();
    if (W.auto) W.el.querySelectorAll('.zv-grid video').forEach(v => v._vis && v.paused && v.play().catch(() => {}));
  },
  layer: ({ r }) => (r.params[0] === 'z' && r.params[1] && data.sessionDetail ? customer(r.params[1], '#/zpetna-vazba') : ''),
  escape: () => closeLb(),
  keys: e => {
    if (!W.lb || W.lb.hidden) return;
    if (e.key === 'ArrowRight') openLb(W.lbAt + 1); else if (e.key === 'ArrowLeft') openLb(W.lbAt - 1);
    else if ((e.key || '').toLowerCase() === 'f') W.lb.querySelector('video,img')?.requestFullscreen?.().catch(() => {}); else return;
    e.preventDefault();
  },
  input: { 'fb-q': el => { st().q = el.value; st().kolik = KUS; set({}); } },
  act: {
    'fb-tab': el => { st().tab = el.dataset.arg; set({}); },
    'fb-reload': () => reload('feedback'),
    'fb-status': el => { st().status = el.dataset.arg; st().kolik = KUS; set({}); },
    'fb-stars': el => { const n = Number(el.dataset.arg); st().stars = st().stars === n ? 0 : n; set({}); },
    'fb-more': () => { st().kolik += KUS; set({}); },
    'zv-reload': () => reload('fbwall'),
    'fb-set': async el => {
      const { arg: id, status } = el.dataset;
      const li = el.closest('.fb-item'), kde = [...document.querySelectorAll('.fb-item')].indexOf(li), klavesnice = document.activeElement === el && matchMedia('(pointer: fine)').matches;
      if (!await akce('fb:' + id, 'feedback', () => data.feedbackModerate(id, status))) return;
      const d = use('feedback', () => data.feedback()).data, x = d?.rows?.find(y => y.id === id);
      if (x && x.status !== status) { const c = d.counts || {}; if (c[x.status]) c[x.status]--; c[status] = (c[status] || 0) + 1; x.status = status; } // zmizí hned, nečeká na celý seznam
      set({});
      if (klavesnice) queueMicrotask(() => [...document.querySelectorAll('.fb-item')].at(Math.min(kde, document.querySelectorAll('.fb-item').length - 1))?.focus({ preventScroll: true })); // z klávesnice se jede dál od stejného místa
      toast({ approved: 'Recenze schválena', rejected: 'Recenze zamítnuta', pending: 'Vráceno ke kontrole' }[status], { ico: 'check' });
    },
  },
};
