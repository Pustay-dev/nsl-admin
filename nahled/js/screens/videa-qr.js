// Videa ke kontrole (Jakub 18. 12.): videa, která zákazníci nahráli přes QR štítek na zádech obrazu (skrytá stránka na webu).
// Každé nové video: přehrát → Ano (pošle Mini zdarma) / Ne. Ano = Edge qr-video: Shopify kód VIDEO-… (1 290 Kč na 1 Mini,
// 1 použití, 10 dní), video se zařadí na Zeď zpětné vazby se svolením, mail zákazníkovi vznikne jako koncept v Inboxu
// (nebo odejde rovnou, když je zapnuté „Posílat mail hned“, jen vlastník). Nic se nemaže.
import { ui, set, toast, confirm } from '../ui.js';
import { esc, ago, dateShort, count, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { WRITES } from '../config.js';

const st = () => (ui.f.qrv ||= { tab: 'pending', busy: {} });
const TABS = [['pending', 'Ke kontrole'], ['approved', 'Schválené'], ['rejected', 'Zamítnuté']];
const mb = b => (b ? (b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace('.', ',') + NB + 'MB' : '');
const MAIL = { pending: ['warn', 'Mail čeká v Inboxu'], approved: ['', 'Mail se odesílá'], sending: ['', 'Mail se odesílá'], sent: ['ok', 'Mail odeslán'], failed: ['bad', 'Mail selhal'], needs_review: ['bad', 'Mail ke kontrole'], rejected: ['neutral', 'Mail zamítnut'] };

function card(x) {
  const busy = st().busy[x.id];
  const order = x.order_name || x.known_order;
  const warn = x.others_approved ? `<p class="qrv-warn">${icon('alert', 15)}Tenhle e-mail už Mini za video dostal (${x.others_approved}×).</p>`
    : x.others ? `<p class="qrv-note muted small">Od stejného e-mailu přišlo ${count(x.others, 'další video', 'další videa', 'dalších videí')}.</p>` : '';
  const head = `<div class="qrv-meta"><b class="trunc">${esc(x.email)}</b>
      <span class="muted small">${order ? 'Objednávka ' + esc(String(order).replace(/^#?/, '#')) + ' · ' : ''}${esc(ago(Date.parse(x.uploaded_at || x.created_at)))}${x.bytes ? ' · ' + mb(x.bytes) : ''}</span>
      <span class="badge ok qrv-consent" title="${esc('Souhlas dán ' + new Date(x.consent_at).toLocaleString('cs-CZ'))}">${icon('check', 13)}Souhlas se zveřejněním</span></div>`;
  let foot = '';
  if (x.status === 'pending' || x.status === 'failed') {
    foot = `${x.status === 'failed' ? `<p class="qrv-warn">${icon('alert', 15)}${esc(x.error || 'Minulý pokus selhal.')}</p>` : ''}
      ${WRITES ? `<div class="qrv-btns">
        <button type="button" class="btn btn-primary qrv-yes" data-act="qrv-yes" data-arg="${esc(x.id)}" ${busy ? 'disabled' : ''}>${icon('check', 20)}${busy === 'yes' ? 'Posílám…' : 'Ano, poslat Mini'}</button>
        <button type="button" class="btn qrv-no" data-act="qrv-no" data-arg="${esc(x.id)}" ${busy ? 'disabled' : ''}>${icon('x', 20)}Ne</button>
      </div>` : ''}`;
  } else if (x.status === 'approved') {
    const [tone, lab] = MAIL[x.draft_status] || ['neutral', 'Bez mailu'];
    foot = `<div class="qrv-done"><span class="badge ok">${icon('heart', 13)}Mini ${esc(x.mini_code || '')}</span><span class="badge ${tone}">${esc(lab)}</span>
      ${x.mini_ends_at ? `<span class="muted small">platí do ${esc(dateShort(Date.parse(x.mini_ends_at)))}</span>` : ''}
      <span class="grow"></span>${x.mini_link ? `<button type="button" class="btn btn-sm btn-quiet" data-act="qrv-copy" data-arg="${esc(x.mini_link)}" title="Kopírovat odkaz na Mini">${icon('link', 15)}Odkaz</button>` : ''}
      ${x.draft_status === 'pending' ? `<a class="btn btn-sm btn-soft" href="#/inbox">${icon('mail', 15)}Inbox</a>` : ''}</div>`;
  } else if (x.status === 'rejected') {
    foot = `<div class="qrv-done"><span class="badge neutral">Zamítnuto${x.reject_reason ? ': ' + esc(x.reject_reason) : ''}</span><span class="grow"></span>
      ${WRITES ? `<button type="button" class="btn btn-sm btn-quiet" data-act="qrv-reopen" data-arg="${esc(x.id)}">${icon('undo', 15)}Vrátit ke kontrole</button>` : ''}</div>`;
  } else if (x.status === 'approving') {
    foot = `<p class="muted small">Právě se schvaluje…</p>`;
  }
  return `<article class="card qrv-card" data-el="video-${esc(x.id)}">
    <div class="qrv-player">${x.url ? `<video src="${esc(x.url)}" controls playsinline preload="metadata"></video>` : `<div class="qrv-novideo muted small">Video se nepodařilo načíst</div>`}</div>
    <div class="qrv-body">${warn}${foot}${head}
      ${x.url ? `<a class="qrv-dl small" href="${esc(x.url)}" download="${esc(x.filename || 'video')}" target="_blank" rel="noopener">${icon('download', 14)}Stáhnout${x.filename ? ' ' + esc(x.filename) : ''}</a>` : ''}</div>
  </article>`;
}

// Nahrávání, které zákazník nedokončil (30 min bez pohybu). Jen pro přehled, stránka ho sama navede na nový pokus (Jakub 23. 12.).
const WHY = { VIDEO_TOO_BIG: 'video je větší než 2 GB', FILE_LOST: 'telefon přestal video zpřístupňovat', NETWORK: 'vypadlo připojení' };
function stuckBox(list) {
  if (list?.error) return `<p class="qrv-warn">${icon('alert', 15)}Nedokončená nahrání se nepodařilo načíst (${esc(list.error)}).</p>`;
  if (!list?.length) return '';
  return `<details class="card qrv-stuck" data-el="videa-nedokoncena"><summary>${count(list.length, 'člověk nedokončil', 'lidé nedokončili', 'lidí nedokončilo')} nahrávání</summary>
    <p class="muted small">Není potřeba nic dělat. Stránka je sama navede na nový pokus.</p>
    ${list.map(x => {
      const order = x.order_name || x.known_order;
      const why = [x.progress_pct != null ? `došlo ${x.progress_pct}${NB}%` : '', x.bytes ? 'z ' + mb(x.bytes) : '', WHY[x.upload_error] || ''].filter(Boolean).join(' · ');
      return `<div class="qrv-stuck-row"><div class="qrv-meta"><b class="trunc">${esc(x.email)}</b>
        <span class="muted small">${order ? 'Objednávka ' + esc(String(order).replace(/^#?/, '#')) + ' · ' : ''}${esc(ago(Date.parse(x.created_at)))}${why ? ' · ' + esc(why) : ''}</span></div>
        <span class="grow"></span><button type="button" class="btn btn-sm btn-quiet" data-act="qrv-copy-mail" data-arg="${esc(x.email)}">${icon('mail', 15)}Kopírovat e-mail</button>
        ${WRITES ? `<button type="button" class="btn btn-sm btn-soft" data-act="qrv-stuck-close" data-arg="${esc(x.id)}">${icon('check', 15)}Vyřízeno</button>` : ''}</div>`;
    }).join('')}</details>`;
}

function render() {
  const f = st();
  const head = lede => `<header class="page-head"><div class="titles"><h1>Videa ke kontrole</h1><p class="lede">${lede}</p></div>
    <div class="actions"><div class="seg" role="tablist" aria-label="Stav">${TABS.map(([k, l]) => `<button type="button" role="tab" aria-pressed="${f.tab === k}" data-act="qrv-tab" data-arg="${k}">${l}</button>`).join('')}</div>
    <button type="button" class="btn btn-icon" data-act="qrv-reload" aria-label="Obnovit" title="Obnovit">${icon('refresh', 18)}</button></div></header>`;
  if (!data.qrVideos) return `<div class="page">${head('Jen v živém adminu.')}</div>`;
  const r = use('qr-videos', () => data.qrVideos());
  if (!r.data) {
    const off = /PGRST202|Could not find/.test(String(r.error?.message) + r.error?.code);
    return `<div class="page">${head(r.status === 'error' ? (off ? 'Čeká na zapnutí v databázi.' : 'Nepodařilo se načíst.') : 'Načítám…')}<section class="card">${r.status === 'error' ? `<p class="muted">${esc(off ? 'Databáze pro videa z QR ještě není zapnutá.' : r.error?.message || '')}</p>` : '<div class="skeleton sk-block"></div>'}</section></div>`;
  }
  const c = r.data.counts || {}, rows = (r.data.rows || []).filter(x => (f.tab === 'pending' ? ['pending', 'failed', 'approving'].includes(x.status) : x.status === f.tab));
  const lede = c.pending ? `<b>${count(c.pending, 'video čeká', 'videa čekají', 'videí čeká')}</b> na ano/ne.`
    : 'Videa, která lidé nahráli přes QR štítek na obraze. Ano pošle Mini zdarma a video dá na Zeď.';
  const mode = `<p class="qrv-mode muted small">${icon('mail', 14)}${r.data.auto_send_mail ? 'Mail s odkazem na Mini odejde hned po „Ano“.' : 'Po „Ano“ čeká mail s odkazem na Mini v Inboxu ke schválení.'}
    ${WRITES ? `<button type="button" class="btn btn-sm btn-quiet" data-act="qrv-auto" data-arg="${r.data.auto_send_mail ? '0' : '1'}">${r.data.auto_send_mail ? 'Vypnout' : 'Posílat mail hned'}</button>` : ''}</p>`;
  return `<div class="page qrv">${head(lede)}
    ${rows.length ? `<div class="qrv-list">${rows.map(card).join('')}</div>`
      : `<section class="card qrv-empty"><p class="muted">${f.tab === 'pending' ? 'Žádné nové video. Až někdo nahraje video přes QR, objeví se tady a přijde upozornění.' : 'Zatím nic.'}</p></section>`}
    ${f.tab === 'pending' ? stuckBox(r.data.stuck) : ''}
    ${mode}</div>`;
}

async function run(id, kind, fn) {
  const f = st(); if (f.busy[id]) return;
  f.busy[id] = kind; set({});
  try { await fn(); } catch (e) { toast(e?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 9000 }); }
  delete f.busy[id]; set({}); reload('qr-videos');
}

export default {
  title: () => 'Videa ke kontrole',
  render,
  act: {
    'qrv-tab': el => { st().tab = el.dataset.arg; set({}); },
    'qrv-reload': () => reload('qr-videos'),
    'qrv-copy': async el => { try { await navigator.clipboard.writeText(el.dataset.arg); toast('Odkaz zkopírován', { ms: 2200 }); } catch { window.prompt('Zkopírujte:', el.dataset.arg); } },
    'qrv-copy-mail': async el => { try { await navigator.clipboard.writeText(el.dataset.arg); toast('E-mail zkopírován', { ms: 2200 }); } catch { window.prompt('Zkopírujte:', el.dataset.arg); } },
    'qrv-stuck-close': el => run(el.dataset.arg, 'close', () => data.qrVideoStuckClose(el.dataset.arg)),
    'qrv-yes': el => run(el.dataset.arg, 'yes', async () => {
      const d = await data.qrVideoApprove(el.dataset.arg);
      toast(d.draft_status === 'approved' ? `Mini ${d.code} odchází zákazníkovi mailem` : `Kód ${d.code} hotový, mail čeká v Inboxu`, { ms: 6000 });
    }),
    'qrv-no': async el => {
      const ok = await confirm({ title: 'Zamítnout video?', body: 'Zákazník nic nedostane a video se nezařadí na Zeď. Jde to vrátit.', ok: 'Zamítnout', tone: 'danger', el: 'qrv-zamitnout' });
      if (ok) run(el.dataset.arg, 'no', () => data.qrVideoReject(el.dataset.arg));
    },
    'qrv-reopen': el => run(el.dataset.arg, 'reopen', () => data.qrVideoReopen(el.dataset.arg)),
    'qrv-auto': async el => {
      const on = el.dataset.arg === '1';
      if (on && !(await confirm({ title: 'Posílat mail hned po „Ano“?', body: 'Zákazník dostane mail s odkazem na Mini bez další kontroly v Inboxu.', ok: 'Zapnout' }))) return;
      try { await data.qrVideoConfig(on); toast(on ? 'Mail odejde hned po „Ano“' : 'Mail bude čekat v Inboxu'); } catch (e) { toast(e?.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert' }); }
      reload('qr-videos');
    },
  },
};
