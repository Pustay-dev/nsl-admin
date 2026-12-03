// Inbox: every mail that came to info@ and everything we send, linked to the order/customer.
// The AI bot (n8n) drafts each reply; a human approves it and any proposed money action before it leaves.
import { html, useEffect, useState, Icon, Pill, Drawer, Seg, Switch, Empty, Skel, Kpi, confirm, useLoad, usePoll } from '../ui.js';
import { rpc, fmt } from '../api.js';
import { toast, useStore } from '../store.js';

const SHOP_ADMIN = 'https://admin.shopify.com/store/e1b5tx-eu/orders/';
const TABS = [['inbox', 'Inbox'], ['bot', 'Bot a tón'], ['timelines', 'Časové osy']];
const STATUS = {
  new: 'nový', drafting: 'bot píše', awaiting_approval: 'čeká na schválení', answered: 'odpovězeno', ignored: 'ignorováno', spam: 'spam',
  system: 'systémový', pending: 'čeká', approved: 'schváleno', sending: 'odesílá se', rejected: 'zamítnuto', proposed: 'návrh', running: 'probíhá', done: 'hotovo', needs_review: 'zkontrolovat', sent: 'odesláno', queued: 've frontě', failed: 'chyba', cancelled: 'zrušeno', leased: 'odesílá se',
};
const PILL = { done: 'completed', approved: 'ready', proposed: 'pending', rejected: 'draft', awaiting_approval: 'pending', answered: 'completed', sent: 'completed', new: 'queued', drafting: 'running', ignored: 'draft', spam: 'draft', system: 'draft' };
const KIND = { refund: 'Vrácení peněz', discount_code: 'Slevový kód', free_mini: 'Mini zdarma' };
const ERR = {
  SUPPORT_CODE_WITHOUT_ACTION: 'Text obsahuje {{kod_slevy}}, ale není zaškrtnutá žádná akce se slevovým kódem.',
  SUPPORT_DRAFT_NOT_PENDING: 'Tento koncept už někdo vyřídil. Obnov stránku.', SUPPORT_DRAFT_EMPTY: 'Předmět ani text nesmí být prázdné.',
  SUPPORT_STATUS_LOCKED: 'Odpověď se právě odesílá, stav teď nejde změnit.', ADMIN_ROLE_INSUFFICIENT: 'Na tohle potřebuješ roli editor.',
};
const nice = e => { const m = String(e?.message || e || ''); for (const k in ERR) if (m.includes(k)) return ERR[k]; return m; };
const st = s => html`<${Pill} s=${PILL[s] || s} label=${STATUS[s] || s}/>`;

function exportCsv(rows) {
  const cols = ['at', 'direction', 'email', 'subject', 'status', 'order_name', 'kind'];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'inbox-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click(); URL.revokeObjectURL(a.href);
}

function OrderLink({ r }) {
  if (!r.order_name && !r.session_id) return html`<span class="dim tiny">–</span>`;
  return html`<span class="row" style="gap:6px" onClick=${e => e.stopPropagation()}>
    ${r.order_name && html`<a class="tiny" href=${SHOP_ADMIN + r.order_id} target="_blank" rel="noopener" title="Otevřít v Shopify">${r.order_name}</a>`}
    ${r.session_id && html`<a class="tiny dim" href=${'#/customers/' + r.session_id} title="Galerie zákazníka">galerie</a>`}</span>`;
}

function Detail({ id, onClose, onDone }) {
  const role = useStore(s => s.role);
  const { data, error, reload } = useLoad(() => rpc('admin_support_get', { p_id: id }), [id]);
  const [subject, setSubject] = useState(''); const [body, setBody] = useState(''); const [picked, setPicked] = useState({}); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data?.draft) return;
    setSubject(data.draft.subject); setBody(data.draft.body_text);
    setPicked(Object.fromEntries(data.actions.filter(a => a.status === 'proposed').map(a => [a.id, true])));
  }, [data?.draft?.id]);
  usePoll(() => { if (data?.message?.status === 'drafting' || data?.message?.status === 'new') reload(true); }, 5000);
  const m = data?.message, d = data?.draft, canEdit = role === 'editor' || role === 'owner';
  const pending = d?.status === 'pending';
  const chosen = (data?.actions || []).filter(a => picked[a.id]);

  async function approve() {
    const money = chosen.filter(a => a.kind === 'refund');
    if (money.length && !await confirm({ title: 'Vrátit peníze?', danger: true, ok: 'Schválit a vrátit',
      body: html`Po schválení se v Shopify vrátí <b>${money.map(a => fmt.czk(a.params.amount_czk)).join(' + ')}</b> k objednávce ${m.shopify_order_name}. Nejde to vrátit zpět.` })) return;
    setBusy(true);
    try { await rpc('admin_support_approve', { p_draft_id: d.id, p_subject: subject, p_body: body, p_actions: chosen.map(a => a.id) }); toast('Schváleno, odejde do minuty.'); onDone(); }
    catch (e) { toast(nice(e), 'err', 6000); } finally { setBusy(false); }
  }
  async function setStatus(s) {
    setBusy(true);
    try { await rpc('admin_support_set_status', { p_message_id: m.id, p_status: s }); toast(s === 'new' ? 'Bot napíše nový koncept.' : 'Hotovo.'); s === 'new' ? reload() : onDone(); }
    catch (e) { toast(nice(e), 'err'); } finally { setBusy(false); }
  }

  const footer = m && m.direction === 'in' && canEdit && html`
    <button class="btn ghost" disabled=${busy} onClick=${() => setStatus('ignored')}>Ignorovat</button>
    <button class="btn ghost" disabled=${busy} onClick=${() => setStatus('new')}><${Icon} n="refresh" s="14"/>Nový koncept</button>
    <span class="grow"></span>
    ${pending && html`<button class="btn primary" disabled=${busy} onClick=${approve}><${Icon} n="check" s="14"/>Schválit a odeslat${chosen.length ? ' + ' + chosen.length + ' akce' : ''}</button>`}`;

  return html`<${Drawer} title=${m?.subject || '…'} sub=${m ? (m.direction === 'in' ? 'Od ' : 'Komu ') + (m.direction === 'in' ? m.from_email : m.to_email) + ' · ' + fmt.date(m.received_at) : ''} onClose=${onClose} footer=${footer}>
    ${error && html`<div class="card red">${nice(error)}</div>`}
    ${!data && !error && html`<${Skel} hgt="300"/>`}
    ${m && html`<div class="col" style="gap:14px">
      <div class="row wrap" style="gap:8px">${st(m.status)}<${OrderLink} r=${{ order_name: m.shopify_order_name, order_id: m.shopify_order_id, session_id: m.session_id }}/>
        <span class="tiny dim">${{ order_number: 'spárováno podle čísla objednávky', email: 'spárováno podle e-mailu', thread: 'spárováno podle vlákna', none: 'nespárováno' }[m.match_kind]}</span></div>
      ${data.order && html`<div class="card" style="padding:10px 12px"><div class="tiny dim up">Objednávka ${data.order.order}</div>
        <div class="tiny" style="margin-top:4px">${data.order.customer_name} · ${data.order.city || ''} · ${fmt.czk(data.order.total_czk)} · zaplaceno ${fmt.date(data.order.paid_at)}</div>
        ${data.order.items.map(i => html`<div class="tiny" style="margin-top:2px">${i.quantity}× ${st(i.production)} ${i.tracking ? html` · ${i.carrier || ''} <b>${i.tracking}</b>` : ''}${i.test ? ' · test' : ''}</div>`)}</div>`}
      ${data.thread.length > 0 && html`<details><summary class="tiny dim">Předchozí zprávy ve vlákně (${data.thread.length})</summary>
        ${data.thread.map(t => html`<div class="card" style="padding:8px 12px;margin-top:6px"><div class="tiny dim">${t.direction === 'in' ? '← ' : '→ '}${t.email} · ${fmt.date(t.at)}</div><div class="tiny" style="white-space:pre-wrap;margin-top:4px">${t.text || t.subject}</div></div>`)}</details>`}
      <div><div class="tiny dim up">${m.direction === 'in' ? 'Zpráva zákazníka' : 'Odeslaná zpráva'}</div><div style="white-space:pre-wrap;margin-top:6px;line-height:1.5">${m.body_text || m.snippet || html`<span class="dim">(text už je smazaný)</span>`}</div></div>
      ${m.direction === 'in' && !d && (m.status === 'new' || m.status === 'drafting') && html`<div class="card"><span class="dim">Bot píše koncept…</span></div>`}
      ${d && html`<div class="card" style="padding:12px">
        <div class="row" style="gap:8px;margin-bottom:8px"><b class="grow">Koncept odpovědi</b>${st(d.status)}<span class="tiny dim">${d.category} · jistota ${Math.round((d.confidence || 0) * 100)} %</span></div>
        ${d.reasoning && html`<div class="tiny dim" style="margin-bottom:8px">Bot: ${d.reasoning}</div>`}
        <label class="f">Předmět<input class="in" value=${subject} disabled=${!pending || !canEdit} onInput=${e => setSubject(e.target.value)}/></label>
        <label class="f" style="margin-top:8px">Text<textarea class="in" rows="12" disabled=${!pending || !canEdit} value=${body} onInput=${e => setBody(e.target.value)}></textarea></label>
        ${pending && canEdit && html`<div class="tiny dim" style="margin-top:4px">Odkaz: <code>[text odkazu](https://adresa)</code>. Samotná adresa https:// se v mailu také změní na odkaz.</div>`}
        ${pending && (body !== d.original_body || subject !== d.original_subject) && html`<div class="tiny" style="color:var(--amber);margin-top:4px">Upraveno: počítá se jako oprava bota.</div>`}
        ${d.error_code && html`<div class="tiny" style="color:var(--red);margin-top:4px">${d.error_code}</div>`}
      </div>`}
      ${data.actions.length > 0 && html`<div class="card" style="padding:12px"><b>Navržené akce</b>
        ${data.actions.map(a => html`<label class="row" style="gap:8px;margin-top:8px;align-items:flex-start">
          ${a.status === 'proposed' && pending ? html`<input type="checkbox" checked=${!!picked[a.id]} onChange=${e => setPicked(p => ({ ...p, [a.id]: e.target.checked }))}/>` : st(a.status)}
          <span class="grow"><b>${KIND[a.kind]}</b>${a.kind === 'refund' ? ' ' + fmt.czk(a.params.amount_czk) : a.kind === 'discount_code' ? ' ' + a.params.percent + ' %' : ''}
            <span class="tiny dim"> · ${a.params.reason || ''}</span>
            ${a.result?.code && html`<div class="tiny">Kód: <b>${a.result.code}</b></div>`}${a.error_code && html`<div class="tiny" style="color:var(--red)">${a.error_code}</div>`}</span></label>`)}
        <div class="tiny dim" style="margin-top:8px">Akce proběhne v Shopify jen jednou. Při nejasném výsledku skončí jako „zkontrolovat“ a nic se neopakuje.</div></div>`}
    </div>`}
  </${Drawer}>`;
}

function InboxTab() {
  const [filter, setFilter] = useState('awaiting'); const [q, setQ] = useState(''); const [open, setOpen] = useState(null);
  const { data, error, reload } = useLoad(() => rpc('admin_support_list', { p_filter: filter, p_q: q || null }), [filter, q]);
  const role = useStore(s => s.role);
  usePoll(() => reload(true), 20000);
  const c = data?.counts || {};
  async function approveAll() {
    if (!await confirm({ title: 'Schválit a odeslat vše?', ok: 'Odeslat ' + c.bulk_ready,
      body: `Odejde ${c.bulk_ready} konceptů bez úprav. Koncepty se slevou nebo vrácením peněz se hromadně neschvalují, ty projdi jednotlivě.` })) return;
    try { const r = await rpc('admin_support_approve_all'); toast('Schváleno ' + r.approved + ' odpovědí.'); reload(); } catch (e) { toast(nice(e), 'err'); }
  }
  return html`<div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px">
      <${Kpi} label="Čeká na schválení" v=${c.awaiting} tone=${c.awaiting ? 'amber' : ''}/><${Kpi} label="Bot ještě píše" v=${c.new}/>
      <${Kpi} label="Zkontrolovat" v=${c.needs_review} tone=${c.needs_review ? 'red' : ''}/><${Kpi} label="Odpovězeno dnes" v=${c.answered_today}/></div>
    <div class="row wrap" style="gap:8px;margin-bottom:12px">
      <${Seg} value=${filter} onChange=${setFilter} options=${[{ v: 'awaiting', l: 'ke schválení' }, { v: 'all', l: 'vše' }, { v: 'in', l: 'přijaté' }, { v: 'out', l: 'odeslané' }, { v: 'answered', l: 'vyřízené' }, { v: 'review', l: 'zkontrolovat' }, { v: 'system', l: 'systémové' }]}/>
      <input class="in" style="max-width:240px" placeholder="Hledat předmět, e-mail, #objednávku" value=${q} onInput=${e => setQ(e.target.value)}/>
      <span class="grow"></span>
      <button class="btn ghost sm" disabled=${!data?.rows?.length} onClick=${() => exportCsv(data.rows)}><${Icon} n="upload" s="14"/>Export CSV</button>
      ${(role === 'editor' || role === 'owner') && html`<button class="btn primary sm" disabled=${!c.bulk_ready} onClick=${approveAll}><${Icon} n="check" s="14"/>Odeslat vše (${c.bulk_ready || 0})</button>`}
    </div>
    ${error && html`<div class="card red">${nice(error)}</div>`}
    <div class="card tbl-wrap" style="padding:0"><table class="tbl"><thead><tr><th></th><th>Kdo</th><th>Předmět</th><th>Objednávka</th><th>Stav</th><th>Kdy</th></tr></thead><tbody>
      ${!data ? html`<tr><td colspan="6"><${Skel} hgt="200"/></td></tr>` : data.rows.map(r => html`<tr key=${r.src + r.id} class=${r.src === 'support' ? 'click' : ''} onClick=${() => r.src === 'support' && setOpen(r.id)}>
        <td style="width:28px" title=${r.direction === 'in' ? 'přijatý' : 'odeslaný'}>${r.direction === 'in' ? '←' : '→'}</td>
        <td class="tiny"><div class="trunc" style="max-width:220px">${r.name || r.email}</div>${r.name && html`<div class="dim trunc" style="max-width:220px">${r.email}</div>`}</td>
        <td><div class="trunc" style="max-width:420px"><b>${r.subject || '(bez předmětu)'}</b></div>${r.snippet && html`<div class="tiny dim trunc" style="max-width:420px">${r.snippet}</div>`}
          ${r.kind && html`<span class="tag">${r.kind}</span>`}${r.actions > 0 && html` <span class="tag">${r.actions} akce</span>`}</td>
        <td><${OrderLink} r=${r}/></td><td>${st(r.draft_status === 'needs_review' || r.draft_status === 'failed' ? r.draft_status : r.status)}</td><td class="tiny">${fmt.date(r.at)}</td></tr>`)}
      ${data && !data.rows.length && html`<tr><td colspan="6"><${Empty}>${filter === 'awaiting' ? 'Nic nečeká na schválení.' : 'Žádné maily.'}</${Empty}></td></tr>`}</tbody></table></div>
    ${open && html`<${Detail} id=${open} onClose=${() => setOpen(null)} onDone=${() => { setOpen(null); reload(); }}/>`}
  </div>`;
}

const QUESTIONS = [
  ['oslovení', 'Tykat, nebo vykat? Jak zákazníka oslovit?'],
  ['formalita', 'Jak formální máme být (1 = kamarádsky, 5 = úředně) a proč?'],
  ['tři_slova', 'Tři slova, která mají popsat, jak zníme.'],
  ['emoji', 'Emoji a vykřičníky: ano, ne, kdy?'],
  ['omluva', 'Když je chyba na naší straně (zpoždění, vada tisku): co nabídnout a od kdy Mini zdarma?'],
  ['peníze', 'Kdy vrátit peníze a kolik? Kdy nikdy?'],
  ['nikdy', 'Co bot nesmí nikdy napsat nebo slíbit?'],
  ['eskalace', 'Kdy má bot jen napsat „ověříme a ozveme se“ a nechat to na nás?'],
  ['ukázka', 'Vlož svou ideální odpověď na nějaký skutečný dotaz (volitelné).'],
];

function BotTab() {
  const role = useStore(s => s.role);
  const { data, error, reload } = useLoad(() => rpc('admin_support_settings'), []);
  const [f, setF] = useState(null); const [mine, setMine] = useState({}); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!data) return; setF(data.settings); setMine(data.tone.find(t => t.member === data.me)?.answers || {}); }, [data]);
  if (error) return html`<div class="card red">${nice(error)}</div>`;
  if (!data || !f) return html`<${Skel} hgt="300"/>`;
  const owner = role === 'owner', s = data.stats;
  const rate = s.decided ? Math.round((s.unchanged / s.decided) * 100) : null;
  const save = async () => { setBusy(true); try { await rpc('admin_support_settings_save', { p: f }); toast('Uloženo.'); reload(); } catch (e) { toast(nice(e), 'err'); } finally { setBusy(false); } };
  const saveTone = async () => { setBusy(true); try { await rpc('admin_support_tone_save', { p_answers: mine }); toast('Díky, bot to použije u dalšího mailu.'); reload(); } catch (e) { toast(nice(e), 'err'); } finally { setBusy(false); } };
  const sw = (k, label, hint) => html`<div class="row" style="gap:10px;margin-top:10px"><${Switch} on=${f[k]} label=${label} onChange=${v => owner && setF({ ...f, [k]: v })}/><div><b>${label}</b><div class="tiny dim">${hint}</div></div></div>`;
  return html`<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:14px;align-items:start">
    <div class="col" style="gap:14px">
      <div class="card"><div class="tiny dim up">Cesta k autonomii</div>
        <div class="disp" style="font-size:28px;font-weight:700;margin-top:4px">${rate == null ? '–' : rate + ' %'}</div>
        <div class="tiny dim">schválených konceptů bez úprav (posledních ${s.decided} z max. 50). Cíl: 100 %, pak lze zapnout samostatné odesílání.</div>
        <div class="bar" style="margin-top:8px"><i style=${'width:' + (rate || 0) + '%'}></i></div></div>
      <div class="card"><b>Nastavení</b>${!owner && html`<span class="tiny dim"> (mění jen owner)</span>`}
        ${sw('enabled', 'Bot píše koncepty', 'Vypnuto = maily se jen ukládají.')}
        ${sw('test_redirect', 'Testovací režim', 'Schválené odpovědi chodí na ' + (data.redirect_to || '(nenastaveno)') + ', ne zákazníkovi.')}
        ${sw('autonomous', 'Odesílat bez schválení', 'Jen odpovědi bez akcí a s jistotou ≥ 85 %. Slevy a peníze vždy schvaluje člověk.')}
        <label class="f" style="margin-top:12px">Max. vrácení na jeden mail (Kč)<input class="in" type="number" disabled=${!owner} value=${f.max_refund_czk} onInput=${e => setF({ ...f, max_refund_czk: +e.target.value })}/></label>
        <label class="f" style="margin-top:8px">Podpis<textarea class="in" rows="2" disabled=${!owner} value=${f.signature} onInput=${e => setF({ ...f, signature: e.target.value })}></textarea></label>
        <label class="f" style="margin-top:8px">Pravidla bota<textarea class="in" rows="12" disabled=${!owner} value=${f.instructions} onInput=${e => setF({ ...f, instructions: e.target.value })}></textarea></label>
        ${owner && html`<button class="btn primary" style="margin-top:10px" disabled=${busy} onClick=${save}>Uložit nastavení</button>`}</div>
    </div>
    <div class="card"><b>Dotazník tónu</b><div class="tiny dim">Vyplní každý z týmu. Bot čte odpovědi všech a drží se toho, na čem se shodnete.</div>
      <div class="row wrap" style="gap:6px;margin:8px 0">${data.tone.map(t => html`<span class="tag">${t.member.split('@')[0]} ✓ ${fmt.day(t.updated_at)}</span>`)}${!data.tone.length && html`<span class="tiny dim">Zatím nikdo.</span>`}</div>
      ${QUESTIONS.map(([k, q]) => html`<label class="f" style="margin-top:8px">${q}<textarea class="in" rows=${k === 'ukázka' ? 5 : 2} value=${mine[k] || ''} onInput=${e => setMine({ ...mine, [k]: e.target.value })}></textarea></label>`)}
      <button class="btn primary" style="margin-top:10px" disabled=${busy} onClick=${saveTone}>Uložit moje odpovědi</button></div>
  </div>`;
}

const hrs = h => h < 24 ? '+' + h + ' h' : '+' + Math.round(h / 24 * 10) / 10 + ' d';
function Axis({ t, onDelete }) {
  const steps = [...t.steps].sort((a, b) => a.after_hours - b.after_hours);
  // square-root scale: the first hours stay readable next to multi-day steps
  const max = Math.sqrt(Math.max(24, ...steps.map(s => s.after_hours)));
  return html`<div class="card" style="padding:14px 16px">
    <div class="row" style="gap:8px"><b class="grow">${t.name}</b>${t.demo && html`<span class="tag">demo · nic neodesílá</span>`}
      ${onDelete && html`<button class="btn ghost sm" onClick=${onDelete} title="Odebrat osu"><${Icon} n="trash" s="14"/></button>`}</div>
    <div class="tiny dim">${t.trigger_label}</div>
    <div style="position:relative;height:84px;margin:10px 8px 0">
      <div style="position:absolute;left:0;right:0;top:20px;height:2px;background:var(--line)"></div>
      <div style="position:absolute;left:0;top:13px;width:16px;height:16px;border-radius:50%;background:var(--text)" title="Spouštěč"></div>
      ${steps.map((s, i) => { const x = 6 + (Math.sqrt(s.after_hours) / max) * 90; const edge = x > 85 ? 'translateX(-88%);text-align:right' : 'translateX(-50%);text-align:center';
        return html`<div style=${'position:absolute;top:0;left:' + x + '%;transform:' + edge + ';width:150px'}>
        <div class="tiny"><b>${hrs(s.after_hours)}</b></div>
        <div style=${'width:12px;height:12px;border-radius:50%;background:var(--accent);margin:1px ' + (x > 85 ? '13px 0 auto' : 'auto 0')}></div>
        <div class="tiny dim" style=${'margin-top:6px;line-height:1.25;' + (i % 2 ? 'transform:translateY(14px)' : '')}>${s.label}</div></div>`; })}
    </div></div>`;
}

function TimelinesTab() {
  const role = useStore(s => s.role);
  const { data, error, reload } = useLoad(() => rpc('admin_mail_timelines'), []);
  const [adding, setAdding] = useState(false); const [name, setName] = useState(''); const [trig, setTrig] = useState(''); const [steps, setSteps] = useState('1 Připomenutí\n24 Druhý mail');
  const canEdit = role === 'editor' || role === 'owner';
  async function add() {
    const parsed = steps.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = l.match(/^(\d+(?:[.,]\d+)?)\s*(h|d)?\s+(.+)$/i); return m && { after_hours: Number(m[1].replace(',', '.')) * (m[2]?.toLowerCase() === 'd' ? 24 : 1), label: m[3] }; });
    if (!name.trim() || !parsed.length || parsed.some(x => !x)) { toast('Každý řádek: „hodiny popis“, např. „24 Druhý mail“ nebo „3d Poslední šance“.', 'warn', 6000); return; }
    try { await rpc('admin_mail_timeline_save', { p_id: null, p_name: name, p_trigger: trig, p_steps: parsed }); setAdding(false); setName(''); setTrig(''); reload(); }
    catch (e) { toast(nice(e), 'err'); }
  }
  async function del(t) {
    if (!await confirm({ title: 'Odebrat osu „' + t.name + '“?', danger: true, ok: 'Odebrat', body: 'Osa je jen náhled, nic se tím nezastaví ani nesmaže v mailech.' })) return;
    try { await rpc('admin_mail_timeline_delete', { p_id: t.id }); reload(); } catch (e) { toast(nice(e), 'err'); }
  }
  return html`<div class="col" style="gap:12px">
    <div class="row"><div class="grow tiny dim">Kdy přijde zákazníkovi který mail po dané akci. Teď je to náhled plánu: osy zatím nic neodesílají.</div>
      ${canEdit && html`<button class="btn sm" onClick=${() => setAdding(a => !a)}><${Icon} n="plus" s="14"/>Přidat osu</button>`}</div>
    ${adding && html`<div class="card"><label class="f">Název<input class="in" value=${name} onInput=${e => setName(e.target.value)} placeholder="Např. Nevybral portrét"/></label>
      <label class="f" style="margin-top:8px">Co ji spouští<input class="in" value=${trig} onInput=${e => setTrig(e.target.value)}/></label>
      <label class="f" style="margin-top:8px">Kroky (řádek = „hodiny popis“, „3d popis“ = dny)<textarea class="in" rows="4" value=${steps} onInput=${e => setSteps(e.target.value)}></textarea></label>
      <button class="btn primary" style="margin-top:10px" onClick=${add}>Uložit osu</button></div>`}
    ${error && html`<div class="card red">${nice(error)}</div>`}
    ${!data ? html`<${Skel} hgt="140"/>` : data.map(t => html`<${Axis} key=${t.id} t=${t} onDelete=${canEdit ? () => del(t) : null}/>`)}
    ${data && !data.length && html`<${Empty}>Žádné osy.</${Empty}>`}
  </div>`;
}

export function Inbox() {
  const [tab, setTab] = useState('inbox');
  return html`<div class="page">
    <div class="head"><div class="grow"><h1>Inbox</h1><div class="tiny dim">info@ + vše, co odesíláme. Bot navrhuje, člověk schvaluje.</div></div></div>
    <div class="tabs" role="tablist" style="margin:0 0 12px;border:0">${TABS.map(([k, l]) => html`<button role="tab" style="text-transform:none" aria-selected=${tab === k} onClick=${() => setTab(k)}>${l}</button>`)}</div>
    ${tab === 'inbox' ? html`<${InboxTab}/>` : tab === 'bot' ? html`<${BotTab}/>` : html`<${TimelinesTab}/>`}
  </div>`;
}
