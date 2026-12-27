// Videa ke kontrole (Jakub 18. 12.): videa, která zákazníci nahráli přes QR štítek na zádech obrazu (skrytá stránka na webu).
// Každé nové video: přehrát → Ano (pošle Mini zdarma) / Ne. Ano = Edge qr-video: Shopify kód VIDEO-… (1 290 Kč na 1 Mini,
// 1 použití, 10 dní), video se zařadí na Zeď zpětné vazby se svolením, mail zákazníkovi vznikne jako koncept v Inboxu
// (nebo odejde rovnou, když je zapnuté „Posílat mail hned“, jen vlastník). Nic se nemaže.
import { ui, set, toast, confirm } from '../ui.js';
import { esc, ago, dateShort, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';
import { WRITES } from '../config.js';
import { akce, zamceno, jeVlastnik, chybaKarta, stareData, dalsi, det } from './ostatni-spolecne.js';

const KUS = 9;
const st = () => (ui.f.qrv ||= { tab: 'pending', kolik: KUS });
const TABS = [['pending', 'Ke kontrole'], ['approved', 'Schválené'], ['rejected', 'Zamítnuté']];
const mb = b => (b ? (b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace('.', ',') + NB + 'MB' : '');
const MAIL = { pending: ['warn', 'Mail čeká ve Zprávách'], approved: ['', 'Mail se odesílá'], sending: ['', 'Mail se odesílá'], sent: ['ok', 'Mail odeslán'], failed: ['bad', 'Mail selhal'], needs_review: ['bad', 'Mail ke kontrole'], rejected: ['neutral', 'Mail zamítnut'] };

// Vyřízená karta zůstane 2 s na místě a sekundu po každém posunu se Ano a Ne nepřijme: druhé ťuknutí by dalo Mini dalšímu zákazníkovi.
const hotove = new Map(); let videt = [], posun = 0;
function vyrizeno(x, text) { hotove.set(x.id, { x, text, kde: Math.max(0, videt.indexOf(x.id)) }); set({}); setTimeout(() => { hotove.delete(x.id); set({}); }, 2000); }
const moment = () => { if (Date.now() - posun > 1000) return false; toast('Karty se právě posunuly. Podívejte se, u koho jste, a ťukněte znovu.', { ico: 'alert', ms: 3500 }); return true; };

function card(x, hned) {
  const busy = zamceno('qrv:' + x.id);
  const order = x.order_name || x.known_order;
  const warn = x.others_approved ? `<p class="qrv-warn">${icon('alert', 15)}Tenhle e-mail už Mini za video dostal (${x.others_approved}×).</p>`
    : x.others ? `<p class="qrv-note muted small">Od stejného e-mailu přišlo ${count(x.others, 'další video', 'další videa', 'dalších videí')}.</p>` : '';
  const head = `<div class="qrv-meta"><b class="trunc">${esc(x.email)}</b>
      <span class="muted small">${order ? 'Objednávka ' + esc(String(order).replace(/^#?/, '#')) + ' · ' : ''}${esc(ago(Date.parse(x.uploaded_at || x.created_at)))}${x.bytes ? ' · ' + mb(x.bytes) : ''}</span>
      <span class="badge ok qrv-consent" title="${esc('Souhlas dán ' + new Date(x.consent_at).toLocaleString('cs-CZ'))}">${icon('check', 13)}Souhlas se zveřejněním</span></div>`;
  let foot = '';
  if (x.hotovo) foot = `<div class="qrv-hotovo" role="status">${icon('check', 20)}Hotovo</div><p class="qrv-co muted small">${esc(x.hotovo)}</p>`;
  else if (x.status === 'pending' || x.status === 'failed') {
    foot = `${x.status === 'failed' ? `<p class="qrv-warn">${icon('alert', 15)}${esc(x.error || 'Minulý pokus selhal.')}</p>` : ''}
      ${WRITES ? `<div class="qrv-btns">
        <button type="button" class="btn btn-primary qrv-yes" data-act="qrv-yes" data-arg="${esc(x.id)}" ${busy ? 'disabled' : ''}>${icon('check', 20)}${busy ? 'Pracuji…' : 'Ano, dát Mini'}</button>
        <button type="button" class="btn qrv-no" data-act="qrv-no" data-arg="${esc(x.id)}" ${busy ? 'disabled' : ''}>${icon('x', 20)}Ne</button>
      </div><p class="qrv-co muted small">Ano = Mini zdarma (1${NB}290${NB}Kč) a video na Zeď. ${hned ? 'Mail zákazníkovi odejde hned.' : 'Mail zákazníkovi počká ve Zprávách na schválení.'}</p>` : ''}`;
  } else if (x.status === 'approved') {
    const [tone, lab] = MAIL[x.draft_status] || ['neutral', 'Bez mailu'];
    foot = `<div class="qrv-done"><span class="badge ok">${icon('heart', 13)}Mini ${esc(x.mini_code || '')}</span><span class="badge ${tone}">${esc(lab)}</span>
      ${x.mini_ends_at ? `<span class="muted small">platí do ${esc(dateShort(Date.parse(x.mini_ends_at)))}</span>` : ''}
      <span class="grow"></span>${x.mini_link ? `<button type="button" class="btn btn-sm btn-quiet" data-act="qrv-copy" data-arg="${esc(x.mini_link)}" title="Kopírovat odkaz na Mini">${icon('link', 15)}Odkaz</button>` : ''}
      ${x.draft_status === 'pending' ? `<a class="btn btn-sm btn-soft" href="#/inbox">${icon('mail', 15)}Zprávy</a>` : ''}</div>`;
  } else if (x.status === 'rejected') {
    foot = `<div class="qrv-done"><span class="badge neutral">Zamítnuto${x.reject_reason ? ': ' + esc(x.reject_reason) : ''}</span><span class="grow"></span>
      ${WRITES ? `<button type="button" class="btn btn-sm btn-quiet" data-act="qrv-reopen" data-arg="${esc(x.id)}">${icon('undo', 15)}Vrátit ke kontrole</button>` : ''}</div>`;
  } else if (x.status === 'approving') {
    foot = `<p class="muted small">Právě se schvaluje. Když to tu visí déle než pár minut, řekněte to Jakubovi.</p>`;
  }
  return `<article class="card qrv-card" data-el="video-${esc(x.id)}">
    <div class="qrv-player">${x.url ? `<div class="qrv-misto" data-video="${esc(x.id)}"></div>` : `<div class="qrv-novideo small">Video se nepodařilo načíst. Zkuste stránku obnovit.</div>`}</div>
    <div class="qrv-body">${warn}${foot}${head}
      ${x.url ? `<a class="qrv-dl small" href="${esc(x.url)}" download="${esc(x.filename || 'video')}" target="_blank" rel="noopener">${icon('download', 14)}Stáhnout${x.filename ? ' ' + esc(x.filename) : ''}</a>` : ''}</div>
  </article>`;
}

// Nahrávání, které zákazník nedokončil (30 min bez pohybu). Jen pro přehled, stránka ho sama navede na nový pokus (Jakub 23. 12.).
const WHY = { VIDEO_TOO_BIG: 'video je větší než 2 GB', FILE_LOST: 'telefon přestal video zpřístupňovat', NETWORK: 'vypadlo připojení' };
function stuckBox(list) {
  if (list?.error) return `<p class="qrv-warn">${icon('alert', 15)}Nedokončená nahrání se nepodařilo načíst (${esc(list.error)}).</p>`;
  if (!list?.length) return '';
  return `<details class="card qrv-stuck" data-el="videa-nedokoncena" ${det('qrv-stuck')}><summary>${count(list.length, 'člověk nedokončil', 'lidé nedokončili', 'lidí nedokončilo')} nahrávání</summary>
    <p class="muted small">Není potřeba nic dělat. Stránka je sama navede na nový pokus.</p>
    ${list.map(x => {
      const order = x.order_name || x.known_order;
      const why = [x.progress_pct != null ? `došlo ${x.progress_pct}${NB}%` : '', x.bytes ? 'z ' + mb(x.bytes) : '', WHY[x.upload_error] || ''].filter(Boolean).join(' · ');
      return `<div class="qrv-stuck-row"><div class="qrv-meta"><b class="trunc">${esc(x.email)}</b>
        <span class="muted small">${order ? 'Objednávka ' + esc(String(order).replace(/^#?/, '#')) + ' · ' : ''}${esc(ago(Date.parse(x.created_at)))}${why ? ' · ' + esc(why) : ''}</span></div>
        <span class="grow"></span><button type="button" class="btn btn-sm btn-quiet" data-act="qrv-copy-mail" data-arg="${esc(x.email)}">${icon('mail', 15)}Kopírovat e-mail</button>
        ${WRITES ? `<button type="button" class="btn btn-sm btn-soft" data-act="qrv-stuck-close" data-arg="${esc(x.id)}" ${zamceno('qrv:' + x.id) ? 'disabled' : ''}>${icon('check', 15)}Vyřízeno</button>` : ''}</div>`;
    }).join('')}</details>`;
}

function render() {
  const f = st();
  const head = lede => `<header class="page-head"><div class="titles"><h1>Videa</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="group" aria-label="Stav">${TABS.map(([k, l]) => `<button type="button" aria-pressed="${f.tab === k}" data-act="qrv-tab" data-arg="${k}" data-k="qrv-tab-${k}">${l}</button>`).join('')}</div>
    <button type="button" class="btn btn-icon" data-act="qrv-reload" aria-label="Obnovit" title="Obnovit">${icon('refresh', 18)}</button></div></header>`;
  if (!data.qrVideos) return `<div class="page">${head('Jen v živém adminu.')}</div>`;
  const r = use('qr-videos', () => data.qrVideos());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page">${head(r.status === 'error' ? (off ? 'Čeká na zapnutí v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}${r.status === 'error' ? chybaKarta(r, 'qrv-reload', 'Videa se nepodařilo načíst') : '<section class="card"><div class="skeleton sk-block"></div></section>'}</div>`;
  }
  const c = r.data.counts || {}, rows = (r.data.rows || []).filter(x => (f.tab === 'pending' ? !hotove.has(x.id) && ['pending', 'failed', 'approving'].includes(x.status) : x.status === f.tab));
  if (f.tab === 'pending') {
    for (const h of [...hotove.values()].sort((a, b) => a.kde - b.kde)) rows.splice(h.kde, 0, { ...h.x, hotovo: h.text });
    const ted = rows.map(x => x.id); if (videt.length && ted.join() !== videt.join()) posun = Date.now(); videt = ted;
  } else videt = [];
  const lede = c.pending ? `<b>${count(c.pending, 'video čeká', 'videa čekají', 'videí čeká')}</b> na ano/ne.`
    : 'Videa, která lidé nahráli přes QR štítek na obraze. Ano pošle Mini zdarma a video dá na Zeď.';
  const mode = `<p class="qrv-mode muted small">${icon('mail', 14)}${r.data.auto_send_mail ? 'Mail s odkazem na Mini odejde hned po „Ano“.' : 'Po „Ano“ čeká mail s odkazem na Mini ve Zprávách na schválení.'}
    ${WRITES && jeVlastnik() ? `<button type="button" class="btn btn-sm btn-quiet" ${zamceno('qrv-auto') ? 'disabled' : ''} data-act="qrv-auto" data-arg="${r.data.auto_send_mail ? '0' : '1'}">${r.data.auto_send_mail ? 'Vypnout' : 'Posílat mail hned'}</button>` : ''}</p>`;
  return `<div class="page qrv">${head(lede)}${stareData(r)}
    ${rows.length ? `<div class="qrv-list">${rows.slice(0, f.kolik).map(x => card(x, r.data.auto_send_mail)).join('')}</div>${dalsi(Math.min(f.kolik, rows.length), rows.length, 'qrv-more', KUS)}`
      : `<section class="card qrv-empty"><p class="muted">${f.tab === 'pending' ? 'Žádné nové video. Až někdo nahraje video přes QR, objeví se tady a přijde upozornění.' : 'Zatím nic.'}</p></section>`}
    ${f.tab === 'pending' ? stuckBox(r.data.stuck) : ''}
    ${mode}</div>`;
}

// Přehrávače jsou trvalé prvky: obrazovka se překresluje s každou změnou dat a rozehrané video by jinak začínalo znovu.
const V = new Map();
function prehravac(x) {
  let v = V.get(x.id);
  if (!v) {
    v = document.createElement('video'); Object.assign(v, { controls: true, playsInline: true, preload: 'none' });
    v._zkus = 0; V.set(x.id, v);
    v.addEventListener('loadeddata', () => { v._zkus = 0; });
    v.addEventListener('error', async () => { // odkaz platí hodinu: jednou si řekneme o nový, pak přiznáme, že to nejde
      if (v._zkus++) { v.closest('.qrv-player')?.classList.add('is-chyba'); return; }
      data.forget?.(v._cesta, 'feedback-videos'); const u = await data.signed(v._cesta, 'feedback-videos').catch(() => null); if (u) { v.src = u; v.load(); }
    });
    blizko.observe(v);
  }
  v._cesta = x.path;
  if (!v.src || (v.paused && !v.currentTime && v.dataset.url !== x.url)) { v.src = x.url; v.dataset.url = x.url; }
  return v;
}
const blizko = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.target.preload === 'none') { e.target.preload = 'metadata'; blizko.unobserve(e.target); } }), { rootMargin: '300px' });
function after() {
  const by = new Map((use('qr-videos', () => data.qrVideos()).data?.rows || []).map(x => [x.id, x])), tu = new Set();
  document.querySelectorAll('.qrv-misto[data-video]').forEach(m => { const x = by.get(m.dataset.video); if (!x) return; tu.add(x.id); const v = prehravac(x); if (v.parentNode !== m) m.replaceChildren(v); });
  for (const [id, v] of V) if (!tu.has(id)) { v.pause(); blizko.unobserve(v); v.removeAttribute('src'); V.delete(id); }
}

const run = (id, fn, ms) => akce('qrv:' + id, 'qr-videos', fn, ms);
const radek = id => (use('qr-videos', () => data.qrVideos()).data?.rows || []).find(x => x.id === id);

export default {
  title: () => 'Videa',
  render,
  after: () => { if (data.qrVideos) after(); },
  act: {
    'qrv-tab': el => { st().tab = el.dataset.arg; st().kolik = KUS; set({}); },
    'qrv-more': () => { st().kolik += KUS; set({}); },
    'qrv-reload': () => reload('qr-videos'),
    'qrv-copy': async el => { try { await navigator.clipboard.writeText(el.dataset.arg); toast('Odkaz zkopírován', { ms: 2200 }); } catch { window.prompt('Zkopírujte:', el.dataset.arg); } },
    'qrv-copy-mail': async el => { try { await navigator.clipboard.writeText(el.dataset.arg); toast('E-mail zkopírován', { ms: 2200 }); } catch { window.prompt('Zkopírujte:', el.dataset.arg); } },
    'qrv-stuck-close': async el => { if (await run(el.dataset.arg, () => data.qrVideoStuckClose(el.dataset.arg))) toast('Vyřízeno'); },
    // Bez potvrzení jen běžný případ (mail ještě někdo uvidí ve Zprávách). Druhé Mini na stejný mail nebo mail, který odejde hned, se potvrzuje.
    'qrv-yes': async el => {
      const id = el.dataset.arg, x = radek(id), hned = !!peek('qr-videos')?.auto_send_mail; if (!x || zamceno('qrv:' + id) || moment()) return;
      if ((x.others_approved || hned) && !(await confirm({ title: x.others_approved ? 'Dát tomuhle člověku další Mini?' : 'Poslat Mini zdarma?', ok: 'Ano, dát Mini', el: 'qrv-potvrdit',
        body: `<p><b class="os-mail">${esc(x.email)}</b></p>${x.others_approved ? `<p>Mini za video už dostal ${x.others_approved}×.</p>` : ''}<p>Vznikne kód v${NB}ceně 1${NB}290${NB}Kč a video půjde na Zeď. ${hned ? 'Mail s odkazem odejde zákazníkovi hned.' : 'Mail počká ve Zprávách na schválení.'} Vzít zpět to nejde.</p>` }))) return;
      let d = null;
      if (!await run(id, async () => { d = await data.qrVideoApprove(id); }, 60_000)) return;
      vyrizeno(x, `Mini pro ${x.email}`);
      toast(d.draft_status === 'approved' ? `Mini pro ${x.email} odchází mailem (kód ${d.code})` : `Mini pro ${x.email} je hotové (kód ${d.code}), mail čeká ve Zprávách`, { ms: 6000 });
    },
    'qrv-no': async el => {
      const id = el.dataset.arg, x = radek(id); if (!x || zamceno('qrv:' + id) || moment()) return;
      const ok = await confirm({ title: 'Zamítnout video?', body: `<p><b class="os-mail">${esc(x.email)}</b></p><p>Zákazník nic nedostane, ani mail, a video nepůjde na Zeď. Jde to vrátit v Zamítnutých.</p>`, ok: 'Zamítnout', tone: 'danger', el: 'qrv-zamitnout' });
      if (ok && await run(id, () => data.qrVideoReject(id))) { vyrizeno(x, 'Zamítnuto, zákazník nic nedostane.'); toast(`Video zamítnuto: ${x.email}`); }
    },
    'qrv-reopen': async el => { if (await run(el.dataset.arg, () => data.qrVideoReopen(el.dataset.arg))) toast('Vráceno ke kontrole'); },
    'qrv-auto': async el => {
      const on = el.dataset.arg === '1'; if (zamceno('qrv-auto')) return;
      if (on && !(await confirm({ title: 'Posílat mail hned po „Ano“?', body: '<p>Zákazník dostane mail s odkazem na Mini hned. Nikdo ho předtím neuvidí ve Zprávách.</p>', ok: 'Posílat hned' }))) return;
      if (await akce('qrv-auto', 'qr-videos', () => data.qrVideoConfig(on))) toast(on ? 'Mail odejde hned po „Ano“' : 'Mail bude čekat ve Zprávách');
    },
  },
};
