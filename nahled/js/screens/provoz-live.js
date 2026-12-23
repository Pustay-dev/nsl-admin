// Provoz (live): service health, "what fails and why" and the secret inventory, all from the Edge function atelier-health.
// The browser never sees a secret value: the server returns names, whether each is set and whether its test passed.
// Data refreshes every minute (cheap read); "Zkontrolovat vše" runs the external tests now (free endpoints) and stores them.
// A cron runs the same check every 15 minutes, which feeds the 30-day bars.
import { set, toast, drawer, confirm } from '../ui.js';
import { WRITES } from '../config.js';
import { discuss } from '../tuzka.js';
import { openOrder } from '../router.js';
import { esc, num, when, ago, dateShort, NB, plural, count } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';

const LEVEL = { ok: 'V pořádku', warn: 'Pozor', bad: 'Výpadek' };
const SEV = { bad: ['bad', 'Hoří'], warn: ['warn', 'Pozor'], info: ['neutral', 'Info'] };
const ICO = { supabase: 'db', generovani: 'spark', openai: 'cpu', n8n: 'refresh', shopify: 'bag', platby: 'card', tisk: 'printer', gls: 'truck', podpora: 'mail', claude: 'chat', meta: 'megaphone' };
const lat = ms => (!ms ? '—' : ms >= 1000 ? String(Math.round(ms / 100) / 10).replace('.', ',') + NB + 's' : num(ms) + NB + 'ms');
const T = iso => (iso ? Date.parse(iso) : 0);
const dkey = t => new Date(t).toLocaleDateString('sv-SE'); // YYYY-MM-DD in the viewer's (Prague) time
let checking = false;

// Failure detail: what it means, the concrete cases where we can read them, and the safe actions.
// "Ztlumit" is per person (admin_user_prefs): the row hides until a newer occurrence than the muted one appears.
const MUTE_KEY = 'atelier.ops.muted';
const fkey = f => f.source + '|' + f.code;
let muted = null, mutedWho = null; // { key: last_at } of the signed-in account only
const acct = () => { try { return JSON.parse(localStorage.getItem('nsl-admin-auth') || 'null')?.user?.id || ''; } catch { return ''; } };
addEventListener('nk:signout', () => { muted = null; mutedWho = null; });
function loadMuted() {
  const who = acct(); if (muted && mutedWho === who) return;
  const mine = muted = {}; mutedWho = who;
  if (data.prefGet) data.prefGet(MUTE_KEY).then(v => { if (muted !== mine) return; if (v && typeof v === 'object') { muted = v; set({}); } }).catch(() => {}); // a late answer for the previous account is dropped
}
const acks = () => (data.failureAcks ? use('ops-acks', () => data.failureAcks()) : { status: 'error' });
const teamAck = f => { const a = acks(); const x = a.status === 'ok' ? a.data?.[fkey(f)] : null; return x && T(x.last_at) >= T(f.last_at) ? x : null; };
const isMuted = f => (muted?.[fkey(f)] && T(muted[fkey(f)]) >= T(f.last_at)) || !!teamAck(f);
function saveMuted() {
  const keep = {}, now = Date.now();
  for (const [k, v] of Object.entries(muted)) if (now - T(v) < 30 * 864e5) keep[k] = v; // forget after 30 days
  muted = keep; if (data.prefSet && WRITES && mutedWho === acct()) data.prefSet(MUTE_KEY, keep).catch(() => toast('Ztlumení se neuložilo.', { tone: 'warn', ico: 'alert' }));
}
// Longer explanation and what a person can do, per source (or source|code prefix). Physical orders never get a blind retry.
const EXPLAIN = {
  'generation|SAFETY_REJECTED': ['OpenAI odmítl vstupní fotku nebo výsledek svým bezpečnostním filtrem (často děti v plavkách, nahota, zbraně, ale i falešné poplachy).', 'Nic. Zákazník vidí hlášku a nahraje jinou fotku. Řeš, jen když počet za hodinu prudce roste (pak se změnil filtr nebo prompt stylu).'],
  'generation|PROVIDER_TRANSIENT_ERROR': ['OpenAI vrátil dočasnou chybu (přetížení, výpadek). Worker to zkouší znovu sám.', 'Nic, pokud nepřibývá. Při desítkách za hodinu se podívej na status.openai.com.'],
  'generation|WORKER_STEP_FAILED': ['Krok n8n workeru spadl (stahování fotky, uložení výsledku, timeout). Zákazník dostal chybu a může zkusit znovu.', 'Jednotlivý výskyt neřeš. Opakuje-li se, otevři n8n Worker 2.0 a poslední chybné běhy.'],
  'generation|PROVIDER_OUTCOME_REQUIRES_REVIEW': ['Generování skončilo nejasně (nevíme, jestli OpenAI obrázek vytvořil). Nic se neopakuje samo, aby se neplatilo dvakrát.', 'Když jich přibývá, zeptej se Tužky, ať projde joby a řekne, co s nimi.'],
  'generation': ['Generování portrétu skončilo chybou. Zákazník viděl chybu a mohl zkusit znovu.', 'Jednotlivé výskyty neřeš, sleduj počet za hodinu.'],
  'provider': ['Chyba přímo od poskytovatele AI (OpenAI). Ukázka zprávy je níže.', 'Většinou přechodné. Při trvalé chybě zkontroluj kredit a stav OpenAI.'],
  'paid|MISSING_PORTRAIT_REFERENCE': ['Zákazník zaplatil, ale v objednávce chybí odkaz na vybraný portrét (image_id). Bez něj nevíme, co vytisknout.', 'Najdi objednávku (podle času a e-mailu), dohledej portrét v galerii zákazníka a přiřaď ho. Když to nejde, napiš zákazníkovi. Tužka pomůže s dohledáním.'],
  'paid': ['Zpracování zaplacené objednávky ze Shopify se nedokončilo, položky se možná nezaložily.', 'Zeptej se Tužky, ať objednávku dohledá a řekne, co chybí.'],
  'supplier_mail': ['Mail s tiskovými daty do KvikTisku skončil nejasně (needs_review) nebo selhal. Nevíme jistě, jestli dorazil.', 'Ověř u KvikTisku (nebo v Odeslané pošty business@), jestli mail mají. Pak buď „Potvrdit doručení“, nebo „Zrušit mail“. Znovu se odsud neposílá nikdy, aby se objednávka nevytiskla dvakrát.'],
  'shopify_fulfilment': ['Nepodařilo se v Shopify označit objednávku (rozpracováno / předáno / odesláno s GLS). Výroby se to netýká, jen stavu v Shopify.', 'Sync to zkouší znovu sám. Když chyba trvá, otevři objednávku v Shopify a označ ji ručně, nebo se zeptej Tužky.'],
  'shopify_contacts': ['Nepodařilo se uložit kontakt zákazníka do Shopify (typicky neplatný e-mail nebo už existující zákazník).', 'Výrobě ani doručení to nevadí. Můžeš ztlumit.'],
  'support': ['Odeslání odpovědi zákazníkovi nebo akce podpory (refund, sleva, Mini) selhalo.', 'Otevři Inbox, zkontroluj koncept a zkus to znovu ručně.'],
  'meta': ['Stahování útraty z Meta Ads padá, Finance nemají aktuální náklady na reklamu.', 'Útratu stahuje n8n (workflow „Finance sync“ zSBfkiasfRmfswUL, credential „Meta Ads system user“). Zkontroluj tam token; nový zadává Jakub přímo v n8n.'],
  'n8n': ['Workflow v n8n skončilo chybou. Odkaz vede na poslední chybný běh.', 'Otevři běh v n8n. Když jde o placenou nebo fyzickou akci, neopakuj ji naslepo.'],
};
const explain = f => EXPLAIN[fkey(f)] || EXPLAIN[f.source + '|' + String(f.code).split(/[ :]/)[0]] || EXPLAIN[f.source] || [f.fix || 'Bez popisu.', ''];
const askText = f => `V Provozu vidím chybu „${f.title}“ (zdroj ${f.source}, kód ${f.code}, ${f.count}× , naposledy ${when(T(f.last_at))}). Najdi konkrétní případy, vysvětli příčinu a navrhni, co s nimi udělat. U fyzických objednávek nic neopakuj naslepo.`;
const SHOP = id => `https://admin.shopify.com/store/e1b5tx-eu/orders/${esc(String(id).replace(/\D/g, ''))}`;
const shopBtns = (id, name) => id ? `<span class="row"><button type="button" class="btn btn-sm" data-act="ops-order" data-arg="${esc(id)}">${icon('arrowR', 16)}Objednávka</button><a class="btn btn-sm" href="${SHOP(id)}" target="_blank" rel="noopener" aria-label="Otevřít ${esc(name || '')} v Shopify">${icon('link', 16)}Shopify</a></span>` : '';
const li = (b, sub, right = '') => `<li><span class="grow"><b class="small">${b}</b><span class="muted tiny block">${sub}</span></span>${right}</li>`;
const sid = x => esc(String(x || '').slice(0, 8));
// One loader per failure group: the DB read when the migration is live, else the older reads for mail and Shopify sync.
function loadCases(f) {
  const old = f.source === 'supplier_mail' ? () => data.mailOutbox(200).then(r => (r || []).filter(m => m.status === 'needs_review' || m.status === 'failed'))
    : f.source === 'shopify_fulfilment' && data.syncProblems ? () => data.syncProblems().then(r => (r || []).map(x => ({ ...x, error: x.last_error, at: x.updated_at, legacy: true }))) : null;
  if (f.source === 'supplier_mail') return data.mailOutbox ? old() : Promise.resolve(null);
  if (!data.failureCases) return old ? old() : Promise.resolve(null);
  return data.failureCases(f.source, f.code).catch(e => (old ? old() : Promise.reject(e)));
}
function caseRow(f, c) {
  const at = c.at ? when(T(c.at)) : '';
  switch (f.source) {
    case 'supplier_mail': return li(esc(c.subject || '(bez předmětu)'), `${esc(c.status)}${c.error_code ? ' · ' + esc(c.error_code) : ''} · ${esc(c.actual_to || c.to_email || '')} · ${when(T(c.created_at))} · pokusů ${c.attempts ?? 0}`,
      WRITES ? `<span class="row"><button type="button" class="btn btn-sm" data-act="ops-mail" data-arg="confirm_sent:${esc(c.id)}">${icon('check', 16)}Potvrdit doručení</button><button type="button" class="btn btn-sm" data-act="ops-mail" data-arg="cancel:${esc(c.id)}">Zrušit mail</button></span>` : '');
    case 'shopify_fulfilment': return li(esc(c.order_name || c.shopify_order), `${esc(c.action)} · ${esc(c.status)} · pokusů ${c.attempts ?? 0} · ${at}${c.error ? ' · ' + esc(String(c.error).slice(0, 160)) : ''}`,
      `<span class="row">${WRITES && c.id && !c.legacy && data.syncRetry ? `<button type="button" class="btn btn-sm" data-act="ops-sync-retry" data-arg="${esc(c.id)}">${icon('refresh', 16)}Zkusit znovu</button>` : ''}${shopBtns(c.shopify_order, c.order_name)}</span>`);
    case 'paid': return li(esc(c.order_name || 'Objednávka bez čísla'), `${esc(c.email || '')} · ${esc(c.code || c.status)} · zaplaceno ${at}`, shopBtns(c.shopify_order, c.order_name));
    case 'generation': return li(`Job ${sid(c.id)}${c.style ? ' · ' + esc(c.style) : ''}`, `${esc(c.status)}${c.stage ? ' · krok ' + esc(c.stage) : ''}${c.http ? ' · HTTP ' + esc(c.http) : ''} · pokus ${c.attempt ?? 1} · ${at}${c.session ? ' · relace ' + sid(c.session) : ''}`);
    case 'provider': return li(`Job ${sid(c.job)}${c.http ? ' · HTTP ' + esc(c.http) : ''}`, `${esc(c.worker || '')} · ${at}${c.message ? ' · ' + esc(c.message) : ''}`);
    case 'shopify_contacts': return li(esc(c.email || ''), `${esc(c.status)} · pokusů ${c.attempts ?? 0} · ${at}${c.error ? ' · ' + esc(String(c.error).slice(0, 160)) : ''}`);
    case 'support': return li(esc(c.subject || (c.kind ? 'Akce ' + c.kind : 'Koncept')), `${esc(c.email || '')}${c.code ? ' · ' + esc(c.code) : ''} · ${at}`,
      c.message ? `<a class="btn btn-sm" href="#/inbox/${esc(c.message)}">${icon('arrowR', 16)}Inbox</a>` : c.shopify_order ? shopBtns(c.shopify_order) : '');
    default: return li(esc(JSON.stringify(c).slice(0, 120)), at);
  }
}
function casesHtml(f) {
  if (f.source === 'meta' || f.source === 'n8n') return '<p class="muted small">Tady nejsou jednotlivé případy, detail je v odkazu níže.</p>';
  const r = use('fail:' + fkey(f), () => loadCases(f));
  if (r.status === 'loading') return '<p class="muted small">Načítám případy…</p>';
  if (r.status === 'error' || !r.data) return `<p class="muted small">Konkrétní případy tu zatím nejsou. Zeptej se Tužky, dohledá je.</p>`;
  if (!r.data.length) return '<p class="muted small">Teď žádný otevřený případ (možná už je vyřešený).</p>';
  return `<ul class="checklog sec-list">${r.data.map(c => caseRow(f, c)).join('')}</ul>${r.data.length >= 50 ? '<p class="muted tiny">Zobrazeno 50 nejnovějších.</p>' : ''}
    ${f.source === 'supplier_mail' ? '<p class="muted tiny">Znovu odeslat odsud nejde záměrně: hrozil by dvojí tisk.</p>' : ''}`;
}
function failDetail(h, key) {
  const f = (h?.failures || []).find(x => fkey(x) === key);
  if (!f) return drawer({ el: 'detail-chyby', label: 'Chyba', title: '<h2>Chyba už není v seznamu</h2>', body: '<p class="muted small">Mezitím zmizela (vyřešila se nebo je starší než sledované okno).</p>', close: '#/provoz' });
  const [cls, label] = SEV[f.severity] || SEV.warn, [what, todo] = explain(f), ack = teamAck(f), m = isMuted(f);
  const ext = f.link && /^https?:/.test(f.link);
  const body = `
    <div class="row"><span class="badge ${cls}">${label}</span><span class="muted small">${count(f.count, 'výskyt', 'výskyty', 'výskytů')} · naposledy ${ago(T(f.last_at))}</span></div>
    <p class="mono tiny muted">${esc(f.source)} · ${esc(f.code)}</p>
    <div><p class="section-title">Co to znamená</p><p class="ink2">${esc(what)}</p>${f.sample ? `<p class="muted small mono">${esc(f.sample)}</p>` : ''}</div>
    ${todo ? `<div><p class="section-title">Co s tím</p><p class="ink2">${esc(todo)}</p></div>` : ''}
    ${ack ? `<p class="muted small">${icon('check', 16)} Vyřešeno: ${esc(String(ack.by).split('@')[0])}, ${when(T(ack.at))}${ack.note ? ' · ' + esc(ack.note) : ''}</p>` : ''}
    <div><p class="section-title">Případy</p>${casesHtml(f)}</div>`;
  const foot = `<button type="button" class="btn btn-primary" data-act="ops-ask" data-arg="${esc(key)}">${icon('spark', 18)}Zeptat se Tužky</button>
    ${f.link ? `<a class="btn" href="${esc(f.link)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${icon(ext ? 'link' : 'arrowR', 18)}${ext ? 'Otevřít' : 'Přejít'}</a>` : ''}
    ${ack ? '' : `<button type="button" class="btn" data-act="ops-mute" data-arg="${esc(key)}" title="Skryje se jen tobě, dokud nepřijde novější výskyt">${m ? 'Zrušit ztlumení' : 'Ztlumit'}</button>`}
    ${WRITES && acks().status === 'ok' ? `<button type="button" class="btn" data-act="ops-ack" data-arg="${esc(key)}" title="Skryje se celému týmu, dokud nepřijde novější výskyt">${icon('check', 18)}${ack ? 'Vrátit mezi otevřené' : 'Vyřešeno'}</button>` : ''}`;
  return drawer({ el: 'detail-chyby', label: f.title, title: `<h2>${esc(f.title)}</h2>`, body, foot, close: '#/provoz' });
}

export const health = () => use('health', () => data.health('read'));
export const healthBad = () => (peek('health')?.services || []).some(s => s.status === 'bad');

function days(h, id) {
  const rows = new Map((h?.history?.days || []).filter(d => d.service === id).map(d => [d.day, d]));
  const today = new Date(); today.setHours(12, 0, 0, 0);
  return Array.from({ length: 30 }, (_, i) => {
    const t = today.getTime() - (29 - i) * 864e5, d = rows.get(dkey(t));
    return { lvl: d ? d.level : 'none', tip: `${dateShort(t)}: ${d ? (d.level === 'ok' ? 'bez potíží' : LEVEL[d.level]) + ` (${d.runs}${NB}kontrol)` : 'bez dat'}` };
  });
}
const bars = (h, id) => `<span class="uptime" aria-hidden="true">${days(h, id).map(d => `<i class="${d.lvl}" title="${esc(d.tip)}"></i>`).join('')}</span>`;

function detail(h, id) {
  const sv = (h?.services || []).find(s => s.service === id); if (!sv) return '';
  const ch = (h.history?.changes || []).filter(c => c.service === id);
  const body = `
    <div class="row"><span class="dot ${sv.status === 'ok' ? '' : sv.status} halo"></span><b>${LEVEL[sv.status]}</b><span class="muted small">· ${sv.fresh ? 'právě zkontrolováno' : 'kontrola ' + ago(T(sv.checked_at))}</span></div>
    <p class="ink2">${esc(sv.note)}</p>
    <div class="mini-stats"><div><span class="mini-v">${lat(sv.latency_ms)}</span><span class="muted small">odezva</span></div><div><span class="mini-v">${ch.length}</span><span class="muted small">${plural(ch.length, 'změna stavu', 'změny stavu', 'změn stavu')} / 30 dní</span></div></div>
    <div><p class="section-title">Posledních 30 dní</p>${bars(h, id)}<div class="uptime-axis muted tiny"><span>před 30 dny</span><span>dnes</span></div></div>
    <div><p class="section-title">Změny stavu</p>${ch.length ? `<ol class="timeline">${ch.map(c => `<li class="tl ${c.status === 'ok' ? 'k-done' : 'k-return'}"><div class="t">${when(T(c.checked_at))} · ${LEVEL[c.status]}</div><p class="muted small">${esc(c.note || '')}</p></li>`).join('')}</ol>` : '<p class="muted small">Za posledních 30 dní beze změny (historie se sbírá od 8. 12.).</p>'}</div>`;
  return drawer({ el: 'detail-sluzby', label: sv.name, title: `<div class="row">${icon(ICO[id] || 'pulse', 22)}<h2>${esc(sv.name)}</h2></div>`, body, close: '#/provoz' });
}

function failRow(f) {
  const [cls, label] = SEV[f.severity] || SEV.warn;
  return `<a class="list-row fail-row" href="#/provoz/chyba/${encodeURIComponent(fkey(f))}" data-el="chyba-${esc(f.source)}">
    <span class="grow svc-main"><span class="row"><span class="badge ${cls}">${label}</span><b>${esc(f.title)}</b></span>
      ${f.fix ? `<span class="muted small">${esc(f.fix)}</span>` : ''}
      <span class="muted tiny">${count(f.count, 'výskyt', 'výskyty', 'výskytů')}${f.source === 'paid' || f.source === 'supplier_mail' ? '' : ' za 24 h'}${f.hour ? `, ${f.hour}${NB}za hodinu` : ''} · naposledy ${ago(T(f.last_at))} · ${esc(f.code)}</span></span>
    <span class="btn btn-sm" aria-hidden="true">${icon('arrowR', 16)}Detail</span></a>`;
}

function secretsCard(h) {
  const s = h.secrets || {};
  const works = x => !x.set ? `<span class="badge ${x.optional ? 'neutral' : 'bad'}">Chybí</span>` : x.works === 'ok' ? '<span class="badge ok">Funguje</span>' : x.works === 'bad' ? '<span class="badge bad">Nefunguje</span>' : x.works === 'warn' ? '<span class="badge warn">Pozor</span>' : '<span class="badge neutral">Nastaveno</span>';
  const rows = (s.supabase || []).filter(x => !x.builtin).map(x => `<li><span class="grow"><b class="mono small">${esc(x.name)}</b><span class="muted tiny block">${esc(x.use)}${x.test ? ` · test: ${esc(x.test)}` : ''}</span></span>${works(x)}</li>`).join('');
  const n8n = s.n8n ? `<details class="bot-old"><summary class="small">n8n credentials (${s.n8n.length})</summary><ul class="checklog sec-list">${s.n8n.map(c => `<li><span class="grow"><b class="small">${esc(c.name)}</b><span class="muted tiny block">${esc(c.type)} · ${c.active ? `${c.active}${NB}aktivních workflow` : 'v žádném aktivním workflow'}${c.workflows.length ? ': ' + esc(c.workflows.slice(0, 4).join(', ')) + (c.workflows.length > 4 ? '…' : '') : ''}</span></span></li>`).join('')}</ul></details>` : `<p class="muted small">${esc(s.n8n_note || '')}</p>`;
  return `<section class="card" aria-labelledby="h-sec" data-el="secrety"><div class="card-head"><h2 id="h-sec">Klíče a secrety</h2><span class="meta">jen názvy, hodnoty nikdy</span></div>
    <ul class="checklog sec-list">${rows}</ul>
    ${s.other?.length ? `<p class="muted tiny">Další nastavené v Supabase: ${esc(s.other.join(', '))}</p>` : ''}
    ${n8n}
    <p class="section-title">Kde se mění</p><ul class="checklog sec-list">${(s.where || []).map(w => `<li><span class="grow"><b class="small">${esc(w.name)}</b><span class="muted tiny block">${esc(w.what)}</span></span>${w.link ? `<a class="btn btn-sm" href="${esc(w.link)}" target="_blank" rel="noopener">${icon('link', 16)}Otevřít</a>` : ''}</li>`).join('')}</ul></section>`;
}

export default {
  title: () => 'Provoz',
  render() {
    const r = health();
    const head = lede => `<header class="page-head"><div class="titles"><h1>Provoz</h1><p class="lede">${lede}</p></div>
      <div class="actions"><button type="button" class="btn btn-primary" data-act="run-checks" data-el="zkontrolovat-vse" ${checking ? 'disabled aria-busy="true"' : ''}>${icon('refresh', 18, checking ? 'spin' : '')}${checking ? 'Kontroluji…' : 'Zkontrolovat vše'}</button></div></header>`;
    if (r.status === 'loading') return `<div class="page ops">${head('Načítám stav služeb…')}</div>`;
    if (r.status === 'error') return `<div class="page ops">${head(esc(r.error?.message || 'Stav se nepodařilo načíst.'))}</div>`;
    const h = r.data, sv = h.services || [], bad = sv.filter(x => x.status === 'bad'), warn = sv.filter(x => x.status === 'warn');
    loadMuted();
    const all = h.failures || [], quiet = all.filter(isMuted), fails = all.filter(f => !isMuted(f));
    const hot = fails.filter(f => f.severity !== 'info'), info = fails.filter(f => f.severity === 'info');
    const lastRun = h.history?.runs?.[0];
    const lede = `${bad.length ? `<b>${esc(bad.map(x => x.name).join(', '))}</b>: výpadek. ` : ''}${warn.length ? `${esc(warn.map(x => x.name).join(', '))}: pozor. ` : ''}${!bad.length && !warn.length ? 'Všechno běží. ' : ''}${lastRun ? `Poslední kontrola ${ago(T(lastRun.at))}${lastRun.by === 'auto' ? ' (automaticky)' : ''}.` : 'Kontrola ještě neproběhla.'}`;
    return `<div class="page ops">${head(lede)}
      <section class="card" aria-labelledby="h-fail" data-el="co-failuje"><div class="card-head"><h2 id="h-fail">Co failuje a proč</h2><span class="meta">${hot.length ? count(hot.length, 'problém', 'problémy', 'problémů') : 'nic k řešení'}</span></div>
        ${hot.length ? `<div class="list">${hot.map(failRow).join('')}</div>` : '<p class="muted small">Žádná chyba, kterou by bylo potřeba řešit.</p>'}
        ${info.length ? `<details class="bot-old"><summary class="small">Běžné a informační (${info.length})</summary><div class="list">${info.map(failRow).join('')}</div></details>` : ''}
        ${quiet.length ? `<details class="bot-old"><summary class="small">Ztlumené a vyřešené (${quiet.length})</summary><div class="list">${quiet.map(failRow).join('')}</div></details>` : ''}</section>
      <section class="card" aria-labelledby="h-svc" data-el="sluzby"><div class="card-head"><h2 id="h-svc">Služby</h2><span class="meta">${sv.length - bad.length - warn.length} z${NB}${sv.length} v${NB}pořádku</span></div>
        <div class="list svc-list">${sv.map(x => `<a class="list-row svc-line" href="#/provoz/${esc(x.service)}" data-el="sluzba-${esc(x.service)}" data-k="svl-${esc(x.service)}">
          <span class="svc-ico ${x.status}">${icon(ICO[x.service] || 'pulse', 20)}</span>
          <span class="grow svc-main"><b>${esc(x.name)}</b><span class="muted small trunc">${esc(x.note)}</span></span>
          <span class="svc-up hide-md">${bars(h, x.service)}</span>
          <span class="svc-lat muted small tnum hide-sm">${lat(x.latency_ms)}</span>
          <span class="badge ${x.status}">${LEVEL[x.status]}</span></a>`).join('')}</div></section>
      <div class="ops-cols">
        ${secretsCard(h)}
        <section class="card" aria-labelledby="h-log" data-el="kontroly"><div class="card-head"><h2 id="h-log">Kontroly</h2><span class="meta">automaticky každých 15 min</span></div>
          ${(h.history?.runs || []).length ? `<ul class="checklog">${h.history.runs.slice(0, 10).map(c => `<li><span class="muted small tnum">${when(T(c.at))}</span><span class="grow">${c.ok}${NB}v pořádku${c.warn ? `, <span class="warn-t">${c.warn}${NB}pozor</span>` : ''}${c.bad ? `, <span class="bad-t">${c.bad}${NB}výpadek</span>` : ''}</span><span class="muted tiny">${c.by === 'auto' ? 'automaticky' : esc(String(c.by).split('@')[0])}</span></li>`).join('')}</ul>` : '<p class="muted small">Zatím žádná uložená kontrola.</p>'}
          ${(h.history?.changes || []).length ? `<p class="section-title">Změny stavu</p><ol class="timeline">${h.history.changes.slice(0, 8).map(c => `<li class="tl ${c.status === 'ok' ? 'k-done' : 'k-return'}"><div class="t">${when(T(c.checked_at))} · ${esc((sv.find(s => s.service === c.service) || {}).name || c.service)}</div><div class="x"><b>${LEVEL[c.status]}</b></div><p class="muted small">${esc(c.note || '')}</p></li>`).join('')}</ol>` : ''}</section>
      </div>
    </div>`;
  },
  layer: ({ r }) => (r.params[0] === 'chyba' ? failDetail(peek('health'), r.params[1] || '') : r.params[0] ? detail(peek('health'), r.params[0]) : ''),
  act: {
    'ops-ask': el => { const f = (peek('health')?.failures || []).find(x => fkey(x) === el.dataset.arg); if (f) discuss(askText(f)); },
    'ops-order': el => openOrder(el.dataset.arg),
    'ops-mute': el => {
      const f = (peek('health')?.failures || []).find(x => fkey(x) === el.dataset.arg); if (!f) return;
      loadMuted(); const k = fkey(f);
      if (isMuted(f)) { delete muted[k]; toast('Ztlumení zrušeno'); } else { muted[k] = f.last_at; toast('Ztlumeno, vrátí se při dalším výskytu'); location.hash = '#/provoz'; }
      saveMuted(); set({});
    },
    'ops-ack': async el => {
      const f = (peek('health')?.failures || []).find(x => fkey(x) === el.dataset.arg); if (!f) return;
      const undo = !!teamAck(f);
      el.disabled = true;
      try { await data.failureAck(fkey(f), f.last_at, null, undo); reload('ops-acks'); toast(undo ? 'Vráceno mezi otevřené' : 'Vyřešeno pro celý tým, vrátí se při dalším výskytu'); if (!undo) location.hash = '#/provoz'; }
      catch (e) { el.disabled = false; toast(e.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    },
    'ops-sync-retry': async el => {
      if (!(await confirm({ title: 'Zkusit znovu zapsat stav do Shopify?', ok: 'Zkusit znovu', cancel: 'Nechat', el: 'potvrdit-sync', body: '<p>Jen zápis stavu objednávky v Shopify (rozpracováno, předáno nebo odesláno s GLS). Zákazníkovi nic neodejde, nic se netiskne.</p>' }))) return;
      el.disabled = true;
      try { await data.syncRetry(Number(el.dataset.arg)); toast('Zařazeno, sync to zkusí do minuty'); reload('health'); for (const f of peek('health')?.failures || []) if (f.source === 'shopify_fulfilment') reload('fail:' + fkey(f)); }
      catch (e) { el.disabled = false; toast(e.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    },
    'ops-mail': async el => {
      const [action, id] = String(el.dataset.arg).split(':');
      const ok = action === 'confirm_sent'
        ? await confirm({ title: 'Potvrdit, že mail do KvikTisku dorazil?', ok: 'Potvrdit doručení', cancel: 'Nepotvrzovat', el: 'potvrdit-mail', body: '<p>Jen když KvikTisk potvrdil, že tiskové podklady má (nebo je vidíš v jejich odpovědi).</p><p class="muted small">Položky se označí jako předané do tisku. Nic se znovu neodešle.</p>' })
        : await confirm({ title: 'Zrušit mail do KvikTisku?', ok: 'Zrušit mail', cancel: 'Nerušit', el: 'zrusit-mail', body: '<p>Mail se už nebude zkoušet odeslat. Položky zůstanou v aktuálním stavu a je potřeba je předat jinak (nebo znovu zařadit z Várky).</p>' });
      if (!ok) return;
      el.disabled = true;
      try { await data.mailResolve(id, action); toast(action === 'cancel' ? 'Mail zrušen' : 'Potvrzeno jako doručené'); for (const f of peek('health')?.failures || []) if (f.source === 'supplier_mail') reload('fail:' + fkey(f)); reload('health'); }
      catch (e) { el.disabled = false; toast(e.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    },
    'run-checks': async () => {
      if (checking) return;
      checking = true; set({});
      try {
        const d = await data.health('check');
        reload('health');
        const b = (d.services || []).filter(x => x.status !== 'ok').length;
        toast(b ? `Hotovo: ${b} ${plural(b, 'služba hlásí', 'služby hlásí', 'služeb hlásí')} potíž` : 'Hotovo: všechno běží', { ico: 'pulse' });
      } catch (e) { toast(e.message || 'Kontrola se nepovedla.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
      finally { checking = false; set({}); }
    },
  },
};
