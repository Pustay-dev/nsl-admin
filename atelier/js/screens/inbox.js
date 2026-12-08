// Inbox: customer mail the way Tužka sees it. Each incoming message has a status and, usually, a reply draft
// written by the bot. Read-only here: approving and sending stays in the current admin until writes are approved.
import { ui, set, empty, toast, confirm } from '../ui.js';
import { esc, norm, initials, count, NB, pct } from '../format.js';
import { icon } from '../icons.js';
import { artInbox, artSearch } from '../art.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';
import { WRITES } from '../config.js';
import { LIVE, OLD_ADMIN_URL } from '../config.js';
import { MSG, MSG_OPEN, msgBadge, DRAFT, KAT, AKCE, AKCE_STAV, tShort } from '../live.js';
import { discuss } from '../tuzka.js';

const VIEWS = [['open', 'Nevyřízené'], ['answered', 'Odpovězené'], ['all', 'Vše']];
const view = () => (ui.f.inbox ||= 'open');
const br = s => esc(s).replace(/\n/g, '<br>');
const ed = () => (ui.f.inEdit ||= {}); // per draft: { subject, body, actions:Set }
const nw = () => (ui.f.inNew ||= {}); // per message: a new message written by hand or by Tužka
const orderHref = n => '#/objednavky/' + String(n).replace(/[^0-9]/g, '');

function list(all, cur) {
  const q = norm(ui.q.inbox || ''), v = view();
  let ms = v === 'open' ? all.filter(m => MSG_OPEN.includes(m.stav)) : v === 'answered' ? all.filter(m => m.stav === 'answered') : all;
  if (q) ms = ms.filter(m => norm([m.predmet, m.od, m.uryvek, m.objednavka].join(' ')).includes(q));
  if (v === 'open') ms = [...ms].sort((a, b) => new Date(a.kdy) - new Date(b.kdy)); // longest wait first
  return { ms, html: ms.length ? `<ul class="threads" data-scroll="threads">${ms.map(m => { const open = MSG_OPEN.includes(m.stav), [l, tone] = m.odesila ? ['Odesílá se', 'info'] : MSG[m.stav] || [m.stav, 'neutral'];
    return `<li><a class="thread ${m.id === cur ? 'is-active' : ''} ${open ? 'is-unread' : ''}" href="#/inbox/${esc(m.id)}" data-el="zprava" ${m.id === cur ? 'aria-current="true"' : ''} data-k="th-${esc(m.id)}">
      <span class="av cust">${esc(initials(m.od || '?'))}</span>
      <span class="grow"><span class="row th-top"><b class="trunc">${esc(m.od || 'Neznámý odesílatel')}</b><span class="muted tiny nowrap">${tShort(m.kdy)}</span></span>
        <span class="th-subj trunc">${open ? `<span class="dot ${tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : 'lilac'}" aria-hidden="true"></span>` : ''}${esc(m.predmet || '(bez předmětu)')}</span>
        <span class="muted small trunc">${esc(l)}${m.koncept?.kategorie ? ' · ' + esc(KAT[m.koncept.kategorie] || m.koncept.kategorie) : ''}${m.objednavka ? ' · ' + esc(m.objednavka) : ''}${(m.koncept?.akce || []).length ? ' · ' + m.koncept.akce.map(a => esc(AKCE[a] || a)).join(', ') : ''}</span></span></a></li>`; }).join('')}</ul>`
    : empty({ art: q ? artSearch() : artInbox(), title: q ? 'Nic nenalezeno' : v === 'open' ? 'Všechno je vyřízené' : 'Žádné zprávy', text: q ? 'Zkuste jiné jméno nebo číslo objednávky.' : v === 'open' ? 'Nové zprávy zákazníků se tu objeví i s konceptem odpovědi.' : '' }) };
}

function draftHtml(k, last) {
  const tone = { pending: 'warn', needs_review: 'bad', failed: 'bad', sent: 'ok', approved: 'info', sending: 'info', rejected: 'neutral' }[k.stav] || 'neutral';
  const who = k.stav === 'sent' ? (k.auto ? 'Tužka odeslala samostatně' : `Odesláno${k.schvalil ? ', schválil ' + esc(k.schvalil) : ''}`) : 'Koncept od Tužky';
  return `<li class="msg team ${k.stav === 'rejected' ? 'is-off' : ''}"><div class="bubble">${br(k.text || '')}</div>
      <div class="msg-meta">${who} · ${tShort(k.odeslano || k.vytvoreno)}${k.upraveno_clovekem ? ' · upraveno člověkem' : ''} <span class="badge ${tone}">${esc(DRAFT[k.stav] || k.stav)}</span></div>
      ${last && (k.uvaha || k.kategorie) ? `<div class="reason"><b>${esc(KAT[k.kategorie] || k.kategorie || 'Úvaha')}${k.jistota != null ? ` · jistota ${pct(k.jistota * 100)}` : ''}</b>${k.uvaha ? `<span>${esc(k.uvaha)}</span>` : ''}</div>` : ''}
      ${(k.akce || []).length ? `<div class="chips">${k.akce.map(a => `<span class="badge ${a.stav === 'done' ? 'ok' : a.stav === 'failed' || a.stav === 'needs_review' ? 'bad' : 'warn'}">${esc(AKCE[a.druh] || a.druh)}${a.parametry?.castka ? ' ' + esc(a.parametry.castka) + NB + 'Kč' : ''} · ${esc(AKCE_STAV[a.stav] || a.stav)}</span>`).join('')}</div>` : ''}</li>`;
}

// Thumbnails for images, plain links for other files (signed URLs, 15 min).
function files(list, draft) {
  if (!(list || []).length) return '';
  return `<div class="att-list">${list.map((a, i) => `<span class="att">${(a.mime || '').startsWith('image/') && a.url
    ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" title="${esc(a.filename)}"><img class="att-img" src="${esc(a.url)}" alt="${esc(a.filename)}" loading="lazy"></a>`
    : `<a class="link att-file" href="${esc(a.url || '#')}" target="_blank" rel="noopener">${esc(a.filename)}</a>`}${draft ? `<button type="button" class="btn btn-icon btn-quiet att-x" data-act="in-file-x" data-draft="${esc(draft)}" data-arg="${i}" aria-label="Odebrat ${esc(a.filename)}">×</button>` : ''}</span>`).join('')}</div>`;
}

// New message in the thread: allowed when nothing is pending, being sent or waiting for manual review.
const canCompose = (m, ks) => WRITES && data.supportCompose && m.stav !== 'drafting' && m.email && !ks.some(k => ['pending', 'approved', 'sending', 'failed', 'needs_review'].includes(k.stav));
function newForm(m) {
  const f = nw()[m.id] ||= { open: false, subject: /^re:/i.test(m.predmet || '') ? m.predmet : 'Re: ' + (m.predmet || ''), body: '', hint: '', busy: '' };
  if (!f.open) return `<div class="composer" data-el="nova-zprava"><div class="row wrap-row"><span class="muted small grow">${m.stav === 'answered' ? 'Zákazníkovi je odpovězeno. Můžete poslat další zprávu do vlákna.' : 'Odpověď zatím není.'}</span>
    <button type="button" class="btn" data-act="discuss" data-arg="Podívej se na zprávu podpory ${esc(m.id)} (${esc(m.predmet || '')}). Co zákazníkovi napsat?">${icon('spark', 18)}Probrat s${NB}Tužkou</button>
    <button type="button" class="btn btn-primary" data-act="in-new" data-arg="${esc(m.id)}" data-k="in-new">${icon('plus', 18)}Napsat novou zprávu</button></div></div>`;
  return `<form class="composer" data-submit="in-new-send" data-arg="${esc(m.id)}" data-el="nova-zprava">
    <label class="label" for="nw-subj">Předmět</label><input class="input" id="nw-subj" data-k="nw-subj" data-input="nw-subj" data-arg="${esc(m.id)}" value="${esc(f.subject)}" maxlength="300">
    ${data.tuzkaDraft ? `<label class="label" for="nw-hint">Co má zpráva říct (pro Tužku, nepovinné)</label>
    <div class="row"><input class="input grow" id="nw-hint" data-k="nw-hint" data-input="nw-hint" data-arg="${esc(m.id)}" value="${esc(f.hint)}" maxlength="500" placeholder="např. omluvit se za zpoždění, zásilka odejde ve čtvrtek">
      <button type="button" class="btn" data-act="in-new-ai" data-arg="${esc(m.id)}" data-k="nw-ai" ${f.busy ? 'disabled' : ''}>${icon('spark', 18)}${f.busy === 'ai' ? 'Tužka píše…' : 'Nechat napsat Tužkou'}</button></div>` : ''}
    <label class="label" for="nw-body">Zpráva zákazníkovi na ${esc(m.email)}</label>
    <textarea class="textarea" id="nw-body" data-k="nw-body" data-input="nw-body" data-arg="${esc(m.id)}" rows="8" maxlength="8000" data-ctrl-enter placeholder="Dobrý den, …">${esc(f.body)}</textarea>
    <div class="row wrap-row"><span class="muted small grow">Po odeslání odejde z info@ do minuty a zpráva se přesune do Odpovězených.</span>
      <button type="button" class="btn btn-quiet" data-act="in-new-x" data-arg="${esc(m.id)}">Zrušit</button>
      <button class="btn btn-primary" data-k="nw-send" ${f.body.trim() && f.subject.trim() && !f.busy ? '' : 'disabled'}>${icon('send', 18)}${f.busy === 'send' ? 'Odesílám…' : 'Odeslat'}</button></div>
  </form>`;
}

function conversation(id) {
  const res = use('message:' + id, () => data.message(id)), m = res.data;
  if (!m) return res.status === 'loading' ? '<div class="conv"><div class="skeleton sk-block"></div></div>'
    : empty({ art: artSearch(), title: 'Zprávu se nepodařilo načíst', text: res.error?.message || (LIVE ? 'Zpráva s tímhle označením neexistuje.' : 'Tahle zpráva patří do ukázkových dat jiné obrazovky.'), action: '<a class="btn" href="#/inbox">Zpět na seznam</a>' });
  const ks = m.koncepty || [], pending = ks.some(k => ['pending', 'needs_review', 'failed'].includes(k.stav));
  const live = WRITES ? ks.find(k => k.stav === 'pending' && k.id) : null;
  const e = live ? (ed()[live.id] ||= { subject: live.predmet || 'Re: ' + (m.predmet || ''), body: live.text || '', actions: [], files: [] }) : null;
  return `<div class="conv" data-el="konverzace">
    <header class="conv-head">
      <a class="btn btn-icon btn-quiet conv-back" href="#/inbox" aria-label="Zpět na seznam">${icon('arrowL')}</a>
      <div class="grow"><h2>${esc(m.predmet || '(bez předmětu)')}</h2>
        <p class="muted small row wrap-row"><span>${esc(m.od || '')}</span>${m.email ? `<span>·</span><span class="trunc">${esc(m.email)}</span>` : ''}${m.objednavka ? `<span>·</span><a class="link" href="${orderHref(m.objednavka)}">${esc(m.objednavka)}</a>` : '<span>·</span><span>bez objednávky</span>'} ${msgBadge(m.stav)}</p></div>
      ${WRITES && data.supportSetStatus && ['new', 'awaiting_approval', 'needs_review', 'ignored'].includes(m.stav) ? `<button type="button" class="btn btn-sm" data-act="in-answered" data-arg="${esc(m.id)}" data-el="oznacit-odpovezene">${icon('check', 16)}Označit jako odpovězené</button>` : ''}
    </header>
    <ol class="msgs" data-scroll="msgs-${esc(m.id)}" aria-label="Zprávy">
      <li class="msg"><div class="bubble">${br(m.text_zakaznika || '(prázdná zpráva)')}</div>${files(m.prilohy)}<div class="msg-meta">${esc(m.od || 'Zákazník')} · ${tShort(m.kdy)}${(m.prilohy || []).length ? ' · ' + count(m.prilohy.length, 'příloha', 'přílohy', 'příloh') : ''}</div></li>
      ${ks.map((k, i) => k === live ? (k.uvaha || k.kategorie ? `<li class="msg team"><div class="reason"><b>Koncept od Tužky${k.kategorie ? ' · ' + esc(KAT[k.kategorie] || k.kategorie) : ''}${k.jistota != null ? ` · jistota ${pct(k.jistota * 100)}` : ''}</b>${k.uvaha ? `<span>${esc(k.uvaha)}</span>` : ''}<span>Text je níže k úpravě.</span></div></li>` : '') : draftHtml(k, i === ks.length - 1)).join('')}
      ${!ks.length ? `<li class="muted small conv-new">${m.stav === 'ignored' || m.stav === 'spam' ? 'Tužka zprávu vyhodnotila jako nevyžadující odpověď.' : 'Koncept odpovědi zatím není.'}</li>` : ''}
      ${(m.vlakno || []).length ? `<li class="muted small">Ve vlákně: ${m.vlakno.map(t => `<a class="link" href="#/inbox/${esc(t.id)}">${t.smer === 'out' ? 'odpověď' : 'zpráva'} ${tShort(t.kdy)}</a>`).join(', ')}</li>` : ''}
    </ol>
    ${live ? `<form class="composer" data-submit="in-approve" data-arg="${esc(m.id)}" data-draft="${esc(live.id)}" data-el="schvaleni-odpovedi">
      <label class="label" for="in-subj">Předmět</label><input class="input" id="in-subj" data-k="in-subj" data-input="in-subj" data-arg="${esc(live.id)}" value="${esc(e.subject)}" maxlength="300">
      <label class="label" for="in-body">Odpověď zákazníkovi (můžete upravit)</label>
      <textarea class="textarea" id="in-body" data-k="in-body" data-input="in-body" data-arg="${esc(live.id)}" rows="7" maxlength="8000" data-ctrl-enter>${esc(e.body)}</textarea>
      ${(live.akce || []).filter(a => a.stav === 'proposed').length ? `<fieldset class="rv-checks"><legend class="label">Navržené akce (provedou se jen zaškrtnuté)</legend>${live.akce.filter(a => a.stav === 'proposed').map(a => `<label class="check"><input type="checkbox" data-change="in-action" data-draft="${esc(live.id)}" data-arg="${esc(a.id)}" ${e.actions.includes(a.id) ? 'checked' : ''}><span class="box">${icon('check', 14)}</span><span>${esc(AKCE[a.druh] || a.druh)}${a.parametry?.amount || a.parametry?.castka ? ' ' + esc(a.parametry.amount || a.parametry.castka) + NB + 'Kč' : ''}</span></label>`).join('')}</fieldset>` : ''}
      ${data.supportUpload ? `<div class="att-pick">${files(e.files, live.id)}<label class="btn btn-quiet${e.busy ? ' is-busy' : ''}">${icon('plus', 18)}Přiložit obrázek<input class="sr" type="file" accept="image/*,application/pdf" multiple data-change="in-file" data-draft="${esc(live.id)}" ${e.busy || e.files.length >= 5 ? 'disabled' : ''}></label>${e.busy ? '<span class="muted small">Nahrávám…</span>' : ''}</div>` : ''}
      <div class="row wrap-row"><span class="muted small grow">Po schválení odejde odpověď z info@ do minuty${e.files.length ? ' i s ' + count(e.files.length, 'přílohou', 'přílohami', 'přílohami') : ''}.</span>
        <button type="button" class="btn" data-act="discuss" data-arg="Podívej se na zprávu podpory ${esc(m.id)} (${esc(m.predmet || '')}). Je navržená odpověď v pořádku a můžu ji poslat?">${icon('spark', 18)}Probrat s${NB}Tužkou</button>
        <button class="btn btn-primary" data-k="in-send" ${e.body.trim() && e.subject.trim() ? '' : 'disabled'}>${icon('send', 18)}Schválit a odeslat</button></div>
    </form>` : canCompose(m, ks) ? newForm(m) : `<div class="composer" data-el="odpoved">
      <div class="row wrap-row"><span class="muted small grow">${pending ? 'Odpověď odchází až po schválení člověkem. Schválit a odeslat ji zatím jde jen v současném adminu.' : 'Jen ke čtení.'}</span>
        <button type="button" class="btn" data-act="discuss" data-arg="Podívej se na zprávu podpory ${esc(m.id)} (${esc(m.predmet || '')}). Je navržená odpověď v pořádku a můžu ji poslat?">${icon('spark', 18)}Probrat s${NB}Tužkou</button>
        ${pending ? `<a class="btn btn-primary" href="${OLD_ADMIN_URL}/#/inbox" target="_blank" rel="noopener">Schválit v${NB}současném adminu${icon('arrowR', 18)}</a>` : ''}</div>
    </div>`}
  </div>`;
}

export default {
  title: () => 'Inbox',
  render({ r }) {
    const res = use('inbox', data.inbox), all = res.data, cur = r.params[0];
    const head = lede => `<header class="page-head"><div class="titles"><h1>Inbox</h1><p class="lede">${lede}</p></div>
      <div class="actions"><span class="muted small">${LIVE ? 'Živá data' : 'Ukázková data'}${WRITES ? '' : ' · jen čtení'}</span><button type="button" class="btn" data-act="in-reload" ${res.busy ? 'disabled' : ''}>${icon('refresh', 18)}Obnovit</button></div></header>`;
    if (!all) return `<div class="page inbox">${head(res.status === 'error' ? 'Zprávy se nepodařilo načíst.' : 'Načítám zprávy…')}
      <section class="card">${res.status === 'error' ? empty({ art: artSearch(), title: 'Data nejsou k dispozici', text: res.error?.message || '', action: '<button type="button" class="btn" data-act="in-reload">Zkusit znovu</button>' }) : '<div class="skeleton sk-block"></div>'}</section></div>`;
    const { ms, html } = list(all, cur);
    const wait = all.filter(m => m.stav === 'awaiting_approval').length, rev = all.filter(m => m.stav === 'needs_review').length, n = all.filter(m => MSG_OPEN.includes(m.stav)).length;
    const lede = n ? [wait && `<b>${count(wait, 'odpověď čeká', 'odpovědi čekají', 'odpovědí čeká')}</b> na schválení`, rev && `<b>${count(rev, 'zpráva potřebuje', 'zprávy potřebují', 'zpráv potřebuje')}</b> ruční kontrolu`, n - wait - rev > 0 && `${count(n - wait - rev, 'nová', 'nové', 'nových')} zpracovává Tužka`].filter(Boolean).join(', ') + '.' : 'Všem zákazníkům je odpovězeno.';
    return `<div class="page inbox">${head(lede)}
      <section class="card inbox-card ${cur ? 'has-conv' : ''}" data-el="inbox">
        <div class="inbox-list">
          <div class="seg seg-full" role="group" aria-label="Zobrazit" data-el="filtr-inbox">${VIEWS.map(([k, l]) => `<button type="button" aria-pressed="${view() === k}" data-act="view" data-arg="${k}">${l}${k === 'open' && n ? ` (${n})` : ''}</button>`).join('')}</div>
          <label class="search"><span class="sr">Hledat ve zprávách</span>${icon('search', 18)}<input class="input" data-search data-input="q" data-k="inbox-q" value="${esc(ui.q.inbox || '')}" placeholder="Hledat ve zprávách…" autocomplete="off"><kbd>/</kbd></label>
          ${html}
        </div>
        <div class="inbox-conv">${cur ? conversation(cur) : empty({ art: artInbox(), title: ms.length ? 'Vyberte zprávu' : 'Hotovo', text: ms.length ? (view() === 'open' ? 'Nejdéle čekající jsou nahoře v seznamu vlevo.' : '') : 'Žádná zpráva nečeká.' })}</div>
      </section>
    </div>`;
  },
  act: {
    view: el => { ui.f.inbox = el.dataset.arg; set({}); },
    'in-reload': () => { reload('inbox'); reload('message'); },
    discuss: el => discuss(el.dataset.arg),
    'in-file': async el => {
      const e = ed()[el.dataset.draft]; if (!e) return;
      const picked = [...(el.files || [])].slice(0, 5 - e.files.length); el.value = '';
      if (!picked.length) return;
      e.busy = true; set({});
      try { for (const f of picked) e.files.push(await data.supportUpload(el.dataset.draft, f)); }
      catch (err) { toast(err.message || 'Nahrání se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
      finally { e.busy = false; set({}); }
    },
    'in-file-x': el => { const e = ed()[el.dataset.draft]; if (!e) return; e.files.splice(Number(el.dataset.arg), 1); set({}); },
    'in-action': el => { const e = ed()[el.dataset.draft]; if (!e) return; e.actions = el.checked ? [...new Set([...e.actions, el.dataset.arg])] : e.actions.filter(x => x !== el.dataset.arg); },
    'in-new': el => { const id = el.dataset.arg; newForm({ id, predmet: use('message:' + id, () => data.message(id)).data?.predmet }); nw()[id].open = true; set({}); setTimeout(() => document.querySelector('[data-k="nw-hint"],[data-k="nw-body"]')?.focus(), 0); },
    'in-new-x': el => { delete nw()[el.dataset.arg]; set({}); },
    'in-new-ai': async el => {
      const id = el.dataset.arg, f = nw()[id]; if (!f || f.busy) return;
      f.busy = 'ai'; set({});
      try { const t = await data.tuzkaDraft(id, f.subject, f.hint.trim()); if (!t) throw new Error('Tužka nevrátila text.'); f.body = t; }
      catch (err) { toast(err.message || 'Tužka teď text nenapsala.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
      finally { f.busy = ''; set({}); }
    },
    'in-new-send': async form => {
      const id = form.dataset.arg, f = nw()[id]; if (!f || f.busy || !f.body.trim() || !f.subject.trim()) return;
      const to = use('message:' + id, () => data.message(id)).data?.email || 'zákazníkovi';
      if (!(await confirm({ title: 'Odeslat zprávu zákazníkovi?', ok: 'Odeslat', el: 'potvrdit-novou', body: `<p>Zpráva odejde na ${esc(to)} do minuty.</p>` }))) return;
      f.busy = 'send'; set({});
      try { const draft = await data.supportCompose(id, f.subject.trim(), f.body.trim()); await data.supportApprove(draft, f.subject.trim(), f.body.trim(), []);
        delete nw()[id]; toast('Odesláno, zpráva odejde do minuty', { ico: 'send' }); reload('inbox'); reload('message:' + id); reload('overview'); }
      catch (err) { f.busy = ''; toast(err.message || 'Odeslání se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); set({}); }
    },
    'in-answered': async el => {
      const id = el.dataset.arg;
      if (!(await confirm({ title: 'Označit jako odpovězené?', ok: 'Označit', el: 'potvrdit-odpovezene', body: '<p>Použijte, když jste zákazníkovi odpověděli jinak (telefon, vlastní mail). Neodeslaný koncept Tužky se zahodí a nic neodejde.</p>' }))) return;
      try { await data.supportSetStatus(id, 'answered'); toast('Označeno jako odpovězené', { ico: 'check' }); reload('inbox'); reload('message:' + id); reload('overview'); }
      catch (err) { toast(err.message || 'Označení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
    },
    'in-approve': async form => {
      const id = form.dataset.draft, e = ed()[id]; if (!e || !e.body.trim() || !e.subject.trim()) return;
      const res = use('message:' + form.dataset.arg, () => data.message(form.dataset.arg)), to = res.data?.email || 'zákazníkovi';
      if (!(await confirm({ title: 'Schválit a odeslat odpověď?', ok: 'Schválit a odeslat', el: 'potvrdit-odpoved', body: `<p>Odpověď odejde na ${esc(to)} do minuty.${e.files.length ? ` Přiloží se ${count(e.files.length, 'soubor', 'soubory', 'souborů')}.` : ''}${e.actions.length ? ` Provede se i ${count(e.actions.length, 'akce', 'akce', 'akcí')}.` : ''}</p>` }))) return;
      try { if (data.supportDraftFiles && e.files.length) await data.supportDraftFiles(id, e.files);
        await data.supportApprove(id, e.subject.trim(), e.body.trim(), e.actions); delete ed()[id]; toast('Schváleno, odpověď odejde do minuty', { ico: 'send' }); reload('inbox'); reload('message:' + form.dataset.arg); reload('overview'); }
      catch (err) { toast(err.message || 'Schválení se nepovedlo.', { tone: 'warn', ico: 'alert', ms: 7000 }); }
    },
  },
  input: {
    q: el => { ui.q.inbox = el.value; set({}); },
    'nw-subj': el => { const f = nw()[el.dataset.arg]; if (f) { const had = !!f.subject.trim(); f.subject = el.value; if (had !== !!el.value.trim()) set({}); } },
    'nw-hint': el => { const f = nw()[el.dataset.arg]; if (f) f.hint = el.value; },
    'nw-body': el => { const f = nw()[el.dataset.arg]; if (f) { const had = !!f.body.trim(); f.body = el.value; if (had !== !!el.value.trim()) set({}); } },
    'in-subj': el => { const e = ed()[el.dataset.arg]; if (e) { const had = !!e.subject.trim(); e.subject = el.value; if (had !== !!el.value.trim()) set({}); } },
    'in-body': el => { const e = ed()[el.dataset.arg]; if (e) { const had = !!e.body.trim(); e.body = el.value; if (had !== !!el.value.trim()) set({}); } },
  },
};
