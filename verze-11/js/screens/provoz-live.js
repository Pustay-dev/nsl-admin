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
import { akce, zamceno, doCasu, chybaText, chybaToast, chybaKarta, stareData, det, naTelefonu } from './ostatni-spolecne.js';

const LEVEL = { ok: 'V pořádku', warn: 'Pozor', bad: 'Výpadek' };
const SEV = { bad: ['bad', 'Řešit hned'], warn: ['warn', 'Pozor'], info: ['neutral', 'Info'] };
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
// Ke každému zdroji chyby: co se stalo, co to znamená pro zákazníky, co s tím. Fyzické objednávky nikdy neopakovat naslepo.
const EXPLAIN = {
  'generation|SAFETY_REJECTED': ['OpenAI odmítl fotku bezpečnostním filtrem (děti v plavkách, nahota, zbraně, občas i omylem).', 'Zákazník portrét nedostal, vidí hlášku a může nahrát jinou fotku.', 'Nic. Řešte, jen když jich za hodinu prudce přibude.'],
  'generation|PROVIDER_TRANSIENT_ERROR': ['OpenAI byl chvíli přetížený nebo nedostupný. Zkouší se to znovu samo.', 'Zákazník čeká na portrét déle než obvykle.', 'Nic, pokud nepřibývají. Při desítkách za hodinu se podívejte na status.openai.com.'],
  'generation|WORKER_STEP_FAILED': ['Výroba portrétu spadla uprostřed (stažení fotky, uložení výsledku nebo moc dlouhé čekání).', 'Zákazník viděl chybu a musí to zkusit znovu. Část lidí odejde.', 'Jeden případ neřešte. Když se opakují, zeptejte se Tužky na příčinu.'],
  'generation|PROVIDER_OUTCOME_REQUIRES_REVIEW': ['Nevíme, jestli OpenAI obrázek vytvořil. Nic se samo neopakuje, aby se neplatilo dvakrát.', 'Zákazník portrét nejspíš nedostal.', 'Když jich přibývá, zeptejte se Tužky, co s nimi.'],
  'generation': ['Výroba portrétu skončila chybou.', 'Zákazník viděl chybu a může to zkusit znovu.', 'Jednotlivé případy neřešte, sledujte počet za hodinu.'],
  'provider': ['Chyba přímo od OpenAI, který portréty kreslí.', 'Portréty mohou vznikat pomaleji nebo vůbec.', 'Většinou přejde sama. Když trvá, zkontrolujte kredit a stav OpenAI.'],
  'paid|MISSING_PORTRAIT_REFERENCE': ['V zaplacené objednávce chybí odkaz na vybraný portrét. Nevíme, co vytisknout.', 'Zákazník zaplatil, ale jeho obraz se nevyrábí.', 'Otevřete objednávku, dohledejte portrét v galerii zákazníka a přiřaďte ho. Když to nejde, napište zákazníkovi. Tužka pomůže s hledáním.'],
  'paid': ['Zaplacená objednávka ze Shopify se k nám nezapsala celá.', 'Zákazník zaplatil, ale jeho obraz se možná nevyrábí.', 'Ještě dnes ji otevřete a zkontrolujte. Tužka řekne, co chybí.'],
  'supplier_mail': ['Mail s podklady pro tisk do KvikTisku skončil nejasně nebo selhal. Nevíme jistě, jestli dorazil.', 'Objednávky z tohohle mailu se možná netisknou a přijdou pozdě.', 'Ověřte u KvikTisku nebo v Odeslané poště business@, jestli mail mají. Pak u případu níže potvrďte doručení, nebo mail zrušte. Znovu se odsud neposílá nikdy, aby se nic nevytisklo dvakrát.'],
  'shopify_fulfilment': ['Stav objednávky (rozpracováno, předáno, odesláno) se nezapsal do Shopify.', 'Obraz se vyrábí normálně, ale zákazník nemusí dostat zprávu o odeslání s číslem zásilky.', 'Zkouší se to znovu samo. Když chyba trvá, otevřete objednávku v Shopify a označte ji ručně.'],
  'shopify_contacts': ['Kontakt zákazníka se neuložil do Shopify (nejčastěji překlep v e-mailu).', 'Nic. Výroby ani doručení se to netýká.', 'Nic. Můžete ztlumit.'],
  'support': ['Odpověď zákazníkovi nebo akce podpory (vrácení peněz, sleva, Mini) neproběhla.', 'Zákazník čeká na odpověď nebo na peníze a neví, že se něco zaseklo.', 'Otevřete zprávu, zkontrolujte, co už odešlo, a teprve pak to pošlete znovu.'],
  'meta': ['Nestahuje se útrata za reklamu z Meta Ads.', 'Nic. Jen my máme v Penězích starý náklad na reklamu, takže zisk vypadá lepší, než je.', 'Nejspíš vypršel přístup k Meta. Nový zadává Jakub v n8n.'],
  'n8n': ['Automatizace v n8n skončila chybou.', 'Záleží na tom, která to je. Název je v nadpisu.', 'Otevřete chybný běh. Když jde o peníze, mail nebo tisk, nic neopakujte naslepo.'],
};
// Co se děje zákazníkům, když služba nejede (Provoz, řádek i detail).
const DOPAD = {
  supabase: 'Web nevytváří portréty a admin nejde používat.', generovani: 'Lidé na webu čekají na portrét dlouho nebo ho nedostanou.', openai: 'Nové portréty nevznikají, lidé na webu vidí chybu.',
  n8n: 'Portréty se nejspíš nekreslí a může se zaseknout předávání objednávek.', shopify: 'Objednávky a jejich stav se nemusí propsat mezi Shopify a námi.', platby: 'Lidé zaplatili, ale jejich objednávky se možná nevyrábí.',
  tisk: 'Schválené objednávky se možná netisknou a přijdou pozdě.', gls: 'Zákazníci nemusí dostat číslo zásilky.', podpora: 'Maily od zákazníků nechodí do adminu nebo odpovědi neodcházejí.', claude: 'Tužka nepíše koncepty, odpovědi musíte psát ručně.', meta: 'Zákazníků se netýká. Jen v Penězích chybí náklad na reklamu.',
};
const STAV = { needs_review: 'nejasné, čeká na vás', failed: 'selhalo', queued: 'čeká na další pokus', processing: 'zpracovává se', sending: 'odesílá se', sent: 'odesláno', received: 'přijato, nezpracováno' };
const AKCE = { fulfil: 'odesláno', in_progress: 'rozpracováno' };
const stav = s => esc(STAV[s] || s || '');
const explain = f => EXPLAIN[fkey(f)] || EXPLAIN[f.source + '|' + String(f.code).split(/[ :]/)[0]] || EXPLAIN[f.source] || [f.fix || 'Tuhle chybu ještě neznáme.', 'Nevíme. Zeptejte se Tužky, ať to zjistí.', ''];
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
    case 'supplier_mail': return li(esc(c.subject || '(bez předmětu)'), `${stav(c.status)} · ${esc(c.actual_to || c.to_email || '')} · ${when(T(c.created_at))}${c.error_code ? ' · ' + esc(c.error_code) : ''}`,
      WRITES ? `<span class="row"><button type="button" class="btn btn-sm" data-act="ops-mail" data-arg="confirm_sent:${esc(c.id)}" data-name="${esc(c.subject || '')}" ${zamceno('mail:' + c.id) ? 'disabled aria-busy="true"' : ''}>${icon('check', 16)}${zamceno('mail:' + c.id) ? 'Zapisuji…' : 'Potvrdit doručení'}</button><button type="button" class="btn btn-sm" data-act="ops-mail" data-arg="cancel:${esc(c.id)}" data-name="${esc(c.subject || '')}" ${zamceno('mail:' + c.id) ? 'disabled' : ''}>Zrušit mail</button></span>` : '');
    case 'shopify_fulfilment': return li(esc(c.order_name || c.shopify_order), `zápis „${esc(AKCE[c.action] || c.action)}“ ${stav(c.status)} · pokusů ${c.attempts ?? 0} · ${at}${c.error ? ' · ' + esc(String(c.error).slice(0, 160)) : ''}`,
      `<span class="row">${WRITES && c.id && !c.legacy && data.syncRetry ? `<button type="button" class="btn btn-sm" data-act="ops-sync-retry" data-arg="${esc(c.id)}" ${zamceno('sync:' + c.id) ? 'disabled aria-busy="true"' : ''}>${icon('refresh', 16)}${zamceno('sync:' + c.id) ? 'Zařazuji…' : 'Zkusit znovu'}</button>` : ''}${shopBtns(c.shopify_order, c.order_name)}</span>`);
    case 'paid': return li(esc(c.order_name || 'Objednávka bez čísla'), `${esc(c.email || '')} · zaplaceno ${at}`, shopBtns(c.shopify_order, c.order_name));
    case 'generation': return li(c.style ? esc(c.style) : 'Portrét', `${at} · ${stav(c.status)} · pokus ${c.attempt ?? 1} · č. ${sid(c.id)}${c.session ? ' · zákazník ' + sid(c.session) : ''}`, c.session ? `<a class="btn btn-sm" href="#/zakaznici/${esc(c.session)}">${icon('people', 16)}Zákazník</a>` : '');
    case 'provider': return li(`Job ${sid(c.job)}${c.http ? ' · HTTP ' + esc(c.http) : ''}`, `${esc(c.worker || '')} · ${at}${c.message ? ' · ' + esc(c.message) : ''}`);
    case 'shopify_contacts': return li(esc(c.email || ''), `${stav(c.status)} · pokusů ${c.attempts ?? 0} · ${at}${c.error ? ' · ' + esc(String(c.error).slice(0, 160)) : ''}`);
    case 'support': return li(esc(c.subject || (c.kind ? 'Akce ' + c.kind : 'Koncept')), `${esc(c.email || '')}${c.code ? ' · ' + esc(c.code) : ''} · ${at}`,
      c.message ? `<a class="btn btn-sm" href="#/inbox/${esc(c.message)}">${icon('arrowR', 16)}Zprávy</a>` : c.shopify_order ? shopBtns(c.shopify_order) : '');
    default: return li(esc(JSON.stringify(c).slice(0, 120)), at);
  }
}
const CASES = 5;
function casesHtml(f) {
  if (f.source === 'meta' || f.source === 'n8n') return '<p class="muted small">Tady nejsou jednotlivé případy, detail je v odkazu níže.</p>';
  const r = use('fail:' + fkey(f), () => loadCases(f));
  if (r.status === 'loading') return '<p class="muted small">Načítám případy…</p>';
  if (r.status === 'error') return `<p class="muted small">Případy se nepodařilo načíst. ${esc(chybaText(r.error))}</p><button type="button" class="btn btn-sm" data-act="ops-cases" data-arg="${esc(fkey(f))}">${icon('refresh', 16)}Zkusit znovu</button>`;
  if (!r.data) return `<p class="muted small">Konkrétní případy tu zatím nejsou. Zeptejte se Tužky, dohledá je.</p>`;
  if (!r.data.length) return '<p class="muted small">Teď žádný otevřený případ (možná už je vyřešený).</p>';
  return `<ul class="checklog sec-list ops-cases">${r.data.slice(0, CASES).map(c => caseRow(f, c)).join('')}</ul>${r.data.length > CASES ? `<details class="bot-old" ${det('ops-cases:' + fkey(f))}><summary class="small">Dalších ${r.data.length - CASES}</summary><ul class="checklog sec-list ops-cases">${r.data.slice(CASES).map(c => caseRow(f, c)).join('')}</ul></details>` : ''}${r.data.length >= 50 ? '<p class="muted tiny">Zobrazeno 50 nejnovějších.</p>' : ''}
    ${f.source === 'supplier_mail' ? '<p class="muted tiny">Znovu odeslat odsud nejde záměrně: hrozil by dvojí tisk.</p>' : ''}`;
}
function failDetail(h, key) {
  if (!h) return drawer({ el: 'detail-chyby', label: 'Chyba', title: '<h2>Načítám…</h2>', body: '<p class="muted small">Zjišťuji, co se stalo.</p>', close: '#/provoz' });
  const f = (h?.failures || []).find(x => fkey(x) === key);
  if (!f) return drawer({ el: 'detail-chyby', label: 'Chyba', title: '<h2>Chyba už není v seznamu</h2>', body: '<p class="muted small">Mezitím zmizela (vyřešila se nebo je starší než sledované okno).</p>', close: '#/provoz' });
  const [cls, label] = SEV[f.severity] || SEV.warn, [what, dopad, todo] = explain(f), ack = teamAck(f), m = isMuted(f);
  const ext = /^https:\/\//.test(f.link || ''), odkaz = ext || /^#\//.test(f.link || '') ? f.link : ''; // ze serveru jen https:// nebo stránka adminu
  const body = `
    <div class="row"><span class="badge ${cls}">${label}</span><span class="muted small">${count(f.count, 'výskyt', 'výskyty', 'výskytů')} · naposledy ${ago(T(f.last_at))}</span></div>
    <div data-el="dopad"><p class="section-title">Co to znamená pro zákazníky</p><p class="ink2">${esc(dopad)}</p></div>
    ${todo ? `<div><p class="section-title">Co s tím</p><p class="ink2">${esc(todo)}</p></div>` : ''}
    ${ack ? `<p class="muted small">${icon('check', 16)} Vyřešeno: ${esc(String(ack.by).split('@')[0])}, ${when(T(ack.at))}${ack.note ? ' · ' + esc(ack.note) : ''}</p>` : ''}
    <div><p class="section-title">Případy</p>${casesHtml(f)}</div>
    <div><p class="section-title">Co se stalo</p><p class="ink2">${esc(what)}</p></div>
    <details class="bot-old" ${det('ops-tech')}><summary class="small" data-k="ops-tech">Pro technika</summary><p class="mono small muted ops-kod">${esc(f.source)} · ${esc(f.code)}${f.sample ? '<br>' + esc(f.sample) : ''}</p></details>`;
  const foot = `<button type="button" class="btn btn-primary" data-act="ops-ask" data-arg="${esc(key)}">${icon('spark', 18)}Zeptat se Tužky</button>
    ${odkaz ? `<a class="btn" href="${esc(odkaz)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${icon(ext ? 'link' : 'arrowR', 18)}${ext ? 'Otevřít' : 'Přejít'}</a>` : ''}
    ${ack ? '' : `<button type="button" class="btn" data-act="ops-mute" data-arg="${esc(key)}" title="Skryje se jen tobě, dokud nepřijde novější výskyt">${m ? 'Zrušit ztlumení' : 'Ztlumit'}</button>`}
    ${WRITES && acks().status === 'ok' ? `<button type="button" class="btn" data-act="ops-ack" data-arg="${esc(key)}" ${zamceno('ack:' + key) ? 'disabled aria-busy="true"' : ''} title="Skryje se celému týmu, dokud nepřijde novější výskyt">${icon('check', 18)}${ack ? 'Vrátit mezi otevřené' : 'Vyřešeno'}</button>` : ''}`;
  return drawer({ el: 'detail-chyby', label: f.title, title: `<h2>${esc(f.title)}</h2>`, body, foot, close: '#/provoz' });
}

export const health = () => use('health', () => data.health('read'));
export const healthBad = () => (peek('health')?.services || []).some(s => s.status === 'bad');

function days(h, id) {
  const rows = new Map((h?.history?.days || []).filter(d => d.service === id).map(d => [d.day, d]));
  const today = new Date(); today.setHours(12, 0, 0, 0);
  return Array.from({ length: 30 }, (_, i) => {
    const t = today.getTime() - (29 - i) * 864e5, x = rows.get(dkey(t)), d = /^(ok|warn|bad)$/.test(x?.level) ? x : null;
    return { lvl: d ? d.level : 'none', tip: `${dateShort(t)}: ${d ? (d.level === 'ok' ? 'bez potíží' : LEVEL[d.level]) + ` (${d.runs}${NB}kontrol)` : 'bez dat'}` };
  });
}
const bars = (h, id) => `<span class="uptime" aria-hidden="true">${days(h, id).map(d => `<i class="${d.lvl}" title="${esc(d.tip)}"></i>`).join('')}</span>`;

const ZDROJ = { generovani: ['generation', 'provider'], openai: ['provider'], platby: ['paid'], shopify: ['shopify_fulfilment', 'paid'], tisk: ['supplier_mail'], podpora: ['support'], meta: ['meta'], n8n: ['n8n'] };
function detail(h, id) {
  const sv = (h?.services || []).find(s => s.service === id); if (!sv) return '';
  const fails = sv.status === 'ok' ? [] : (h.failures || []).filter(f => f.severity !== 'info' && !isMuted(f) && (ZDROJ[id] || []).includes(f.source));
  const ch = (h.history?.changes || []).filter(c => c.service === id);
  const body = `
    <div class="row"><span class="dot ${sv.status === 'ok' ? '' : sv.status} halo"></span><b>${LEVEL[sv.status]}</b><span class="muted small">· ${sv.fresh ? 'právě zkontrolováno' : 'kontrola ' + ago(T(sv.checked_at))}</span></div>
    <p class="ink2">${esc(sv.note)}</p>
    ${sv.status !== 'ok' && DOPAD[id] ? `<div data-el="dopad"><p class="section-title">${sv.status === 'bad' ? 'Co to znamená pro zákazníky' : 'Když se to zhorší'}</p><p class="ink2">${esc(DOPAD[id])}</p></div>` : ''}
    ${fails.length ? `<div><p class="section-title">Co s tím</p><div class="list">${fails.map(failRow).join('')}</div></div>` : ''}
    ${sv.status !== 'ok' ? `<button type="button" class="btn" data-act="ops-ask-svc" data-arg="${esc(id)}">${icon('spark', 18)}Zeptat se Tužky</button>` : ''}
    <div class="mini-stats"><div><span class="mini-v">${lat(sv.latency_ms)}</span><span class="muted small">odezva</span></div><div><span class="mini-v">${ch.length}</span><span class="muted small">${plural(ch.length, 'změna stavu', 'změny stavu', 'změn stavu')} / 30 dní</span></div></div>
    <div><p class="section-title">Posledních 30 dní</p>${bars(h, id)}<div class="uptime-axis muted tiny"><span>před 30 dny</span><span>dnes</span></div></div>
    <div><p class="section-title">Změny stavu</p>${ch.length ? `<ol class="timeline">${ch.map(c => `<li class="krok ${c.status === 'ok' ? 'k-done' : 'k-return'}"><div class="t">${when(T(c.checked_at))} · ${LEVEL[c.status]}</div><p class="muted small">${esc(c.note || '')}</p></li>`).join('')}</ol>` : '<p class="muted small">Za posledních 30 dní beze změny (historie se sbírá od 8. 12.).</p>'}</div>`;
  return drawer({ el: 'detail-sluzby', label: sv.name, title: `<div class="row">${icon(ICO[id] || 'pulse', 22)}<h2>${esc(sv.name)}</h2></div>`, body, close: '#/provoz' });
}

function failRow(f) {
  const [cls, label] = SEV[f.severity] || SEV.warn;
  return `<a class="list-row fail-row" href="#/provoz/chyba/${encodeURIComponent(fkey(f))}" data-el="chyba-${esc(f.source)}" data-k="fail-${esc(fkey(f))}">
    <span class="grow svc-main"><span class="row"><span class="badge ${cls}">${label}</span><b>${esc(f.title)}</b></span>
      <span class="ink2 small">${esc(explain(f)[1])}</span>
      <span class="muted tiny">${count(f.count, 'výskyt', 'výskyty', 'výskytů')}${f.source === 'paid' || f.source === 'supplier_mail' ? '' : ' za 24 h'}${f.hour ? `, ${f.hour}${NB}za hodinu` : ''} · naposledy ${ago(T(f.last_at))}</span></span>
    ${icon('chevR', 18)}</a>`;
}

function secretsCard(h) {
  const s = h.secrets || {};
  const vadne = (s.supabase || []).filter(x => !x.builtin && ((!x.set && !x.optional) || x.works === 'bad')).length;
  const works = x => !x.set ? `<span class="badge ${x.optional ? 'neutral' : 'bad'}">Chybí</span>` : x.works === 'ok' ? '<span class="badge ok">Funguje</span>' : x.works === 'bad' ? '<span class="badge bad">Nefunguje</span>' : x.works === 'warn' ? '<span class="badge warn">Pozor</span>' : '<span class="badge neutral">Nastaveno</span>';
  const rows = (s.supabase || []).filter(x => !x.builtin).map(x => `<li><span class="grow"><b class="mono small">${esc(x.name)}</b><span class="muted tiny block">${esc(x.use)}${x.test ? ` · test: ${esc(x.test)}` : ''}</span></span>${works(x)}</li>`).join('');
  const n8n = s.n8n ? `<details class="bot-old" ${det('ops-n8n')}><summary class="small">Přístupy v n8n (${s.n8n.length})</summary><ul class="checklog sec-list">${s.n8n.map(c => `<li><span class="grow"><b class="small">${esc(c.name)}</b><span class="muted tiny block">${esc(c.type)} · ${c.active ? count(c.active, 'zapnutá automatizace', 'zapnuté automatizace', 'zapnutých automatizací') : 'žádná zapnutá automatizace ho nepoužívá'}${c.workflows.length ? ': ' + esc(c.workflows.slice(0, 4).join(', ')) + (c.workflows.length > 4 ? '…' : '') : ''}</span></span></li>`).join('')}</ul></details>` : `<p class="muted small">${esc(s.n8n_note || '')}</p>`;
  return `<details class="card ops-fold" data-el="secrety" ${det('ops-sec', !!vadne)}><summary data-k="ops-sec"><h2 id="h-sec">Klíče a přístupy</h2><span class="meta">${vadne ? count(vadne, 'nefunguje', 'nefungují', 'nefunguje') : (s.supabase || []).length ? 'v pořádku' : 'bez dat'}</span></summary><p class="muted small">Jen názvy, hodnoty se sem nikdy neposílají.</p>
    <ul class="checklog sec-list">${rows}</ul>
    ${s.other?.length ? `<p class="muted tiny">Další nastavené v Supabase: ${esc(s.other.join(', '))}</p>` : ''}
    ${n8n}
    <p class="section-title">Kde se mění</p><ul class="checklog sec-list">${(s.where || []).map(w => `<li><span class="grow"><b class="small">${esc(w.name)}</b><span class="muted tiny block">${esc(w.what)}</span></span>${/^https:\/\//.test(w.link || '') ? `<a class="btn btn-sm" href="${esc(w.link)}" target="_blank" rel="noopener">${icon('link', 16)}Otevřít</a>` : ''}</li>`).join('')}</ul></details>`;
}

export default {
  title: () => 'Provoz',
  render() {
    const r = health();
    const head = lede => `<header class="page-head"><div class="titles"><h1>Provoz</h1><p class="lede">${lede}</p></div>
      <div class="actions"><button type="button" class="btn btn-primary" data-act="run-checks" data-el="zkontrolovat-vse" ${checking ? 'disabled aria-busy="true"' : ''}>${icon('refresh', 18, checking ? 'spin' : '')}${checking ? 'Kontroluji…' : 'Zkontrolovat vše'}</button></div></header>`;
    if (r.status === 'loading') return `<div class="page ops">${head('Načítám stav služeb…')}</div>`;
    if (r.status === 'error') return `<div class="page ops">${head('Nevíme, co teď běží a co ne.')}${chybaKarta(r, 'ops-reload', 'Stav služeb se nepodařilo načíst')}<p class="muted small">Neznamená to, že nejede web. Nefunguje jen tahle kontrola.</p></div>`;
    const h = r.data, sv = h.services || [], bad = sv.filter(x => x.status === 'bad'), warn = sv.filter(x => x.status === 'warn');
    loadMuted();
    const all = h.failures || [], quiet = all.filter(isMuted), fails = all.filter(f => !isMuted(f));
    const hot = fails.filter(f => f.severity !== 'info'), info = fails.filter(f => f.severity === 'info');
    const lastRun = h.history?.runs?.[0], stoji = lastRun && Date.now() - T(lastRun.at) > 45 * 6e4; // kontrola má běžet každých 15 minut
    const lede = `${bad.length ? `<b>${esc(bad.map(x => x.name).join(', '))}</b>: výpadek. ` : ''}${warn.length ? `${esc(warn.map(x => x.name).join(', '))}: pozor. ` : ''}${!sv.length ? 'Kontrola nic neposlala, nevíme, co běží. ' : !bad.length && !warn.length ? (stoji ? 'Při poslední kontrole všechno běželo. ' : 'Všechno běží. ') : ''}${lastRun ? `Poslední kontrola ${ago(T(lastRun.at))}${lastRun.by === 'auto' ? ' (automaticky)' : ''}.` : 'Kontrola ještě neproběhla.'}`;
    const tel = naTelefonu(), potize = [...bad, ...warn], vpohode = sv.filter(x => !potize.includes(x));
    const sluzba = x => `<a class="list-row svc-line${x.status === 'ok' ? '' : ' is-pozor'}" href="#/provoz/${esc(x.service)}" data-el="sluzba-${esc(x.service)}" data-k="svl-${esc(x.service)}">
          <span class="svc-ico ${x.status}">${icon(ICO[x.service] || 'pulse', 20)}</span>
          <span class="grow svc-main"><b>${esc(x.name)}</b><span class="muted small${x.status === 'ok' ? ' trunc' : ''}">${esc((x.status === 'bad' && DOPAD[x.service]) || x.note)}</span></span>
          <span class="svc-up hide-md">${bars(h, x.service)}</span>
          <span class="svc-lat muted small tnum hide-sm">${lat(x.latency_ms)}</span>
          <span class="badge ${x.status}">${LEVEL[x.status]}</span></a>`;
    return `<div class="page ops">${head(lede)}${stareData(r)}${stoji ? `<p class="os-stare small">${icon('alert', 16)}<span>Automatická kontrola se zastavila (má běžet každých 15 minut). Stav níže může být starý, zkuste „Zkontrolovat vše“.</span></p>` : ''}
      <section class="card" aria-labelledby="h-fail" data-el="co-failuje"><div class="card-head"><h2 id="h-fail">Co nefunguje</h2><span class="meta">${hot.length ? count(hot.length, 'problém', 'problémy', 'problémů') : 'nic k řešení'}</span></div>
        ${hot.length ? `<div class="list">${hot.map(failRow).join('')}</div>` : '<p class="muted small">Žádná chyba, kterou by bylo potřeba řešit.</p>'}
        ${info.length ? `<details class="bot-old" ${det('ops-info')}><summary class="small" data-k="ops-info">Běžné, není třeba řešit (${info.length})</summary><div class="list">${info.map(failRow).join('')}</div></details>` : ''}
        ${quiet.length ? `<details class="bot-old" ${det('ops-quiet')}><summary class="small" data-k="ops-quiet">Ztlumené a vyřešené (${quiet.length})</summary><div class="list">${quiet.map(failRow).join('')}</div></details>` : ''}</section>
      <section class="card" aria-labelledby="h-svc" data-el="sluzby"><div class="card-head"><h2 id="h-svc">Služby</h2><span class="meta">${sv.length - bad.length - warn.length} z${NB}${sv.length} v${NB}pořádku</span></div>
        <div class="list svc-list">${(tel ? potize : [...potize, ...vpohode]).map(sluzba).join('') || `<p class="muted small">${sv.length ? 'Žádná služba nehlásí potíž.' : 'Žádná data o službách.'}</p>`}</div>
        ${tel && vpohode.length ? `<details class="bot-old" ${det('ops-ok')}><summary class="small" data-k="ops-ok">V pořádku (${vpohode.length})</summary><div class="list svc-list">${vpohode.map(sluzba).join('')}</div></details>` : ''}</section>
      <div class="ops-cols">
        ${secretsCard(h)}
        <details class="card ops-fold" data-el="kontroly" ${det('ops-log')}><summary data-k="ops-log"><h2 id="h-log">Historie kontrol</h2><span class="meta">samy každých 15 min</span></summary>
          ${(h.history?.runs || []).length ? `<ul class="checklog">${h.history.runs.slice(0, 10).map(c => `<li><span class="muted small tnum">${when(T(c.at))}</span><span class="grow">${c.ok}${NB}v pořádku${c.warn ? `, <span class="warn-t">${c.warn}${NB}pozor</span>` : ''}${c.bad ? `, <span class="bad-t">${c.bad}${NB}výpadek</span>` : ''}</span><span class="muted tiny">${c.by === 'auto' ? 'automaticky' : esc(String(c.by).split('@')[0])}</span></li>`).join('')}</ul>` : '<p class="muted small">Zatím žádná uložená kontrola.</p>'}
          ${(h.history?.changes || []).length ? `<p class="section-title">Změny stavu</p><ol class="timeline">${h.history.changes.slice(0, 8).map(c => `<li class="krok ${c.status === 'ok' ? 'k-done' : 'k-return'}"><div class="t">${when(T(c.checked_at))} · ${esc((sv.find(s => s.service === c.service) || {}).name || c.service)}</div><div class="x"><b>${LEVEL[c.status]}</b></div><p class="muted small">${esc(c.note || '')}</p></li>`).join('')}</ol>` : ''}</details>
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
    'ops-reload': () => reload('health'),
    'ops-cases': el => reload('fail:' + el.dataset.arg),
    'ops-ask-svc': el => { const x = (peek('health')?.services || []).find(y => y.service === el.dataset.arg); if (x) discuss(`V Provozu hlásí služba „${x.name}“ stav „${LEVEL[x.status]}“: ${x.note}. Zjisti příčinu, koho se to týká a co s tím. Nic neopakuj naslepo.`); },
    'ops-ack': async el => {
      const key = el.dataset.arg, f = (peek('health')?.failures || []).find(x => fkey(x) === key); if (!f) return;
      const undo = !!teamAck(f);
      // Zaplacená objednávka nebo tisk: odkliknutí ji schová všem, i když ji nikdo nedořešil.
      if (!undo && f.severity === 'bad' && !(await confirm({ title: 'Je to opravdu vyřešené?', ok: 'Ano, je to vyřešené', el: 'potvrdit-vyreseno', body: `<p><b>${esc(f.title)}</b></p><p>Chyba zmizí ze seznamu celému týmu. Sama se nic neopraví: ${esc(explain(f)[1].replace(/^./, c => c.toLowerCase()))}</p>` }))) return;
      const ok = await akce('ack:' + key, 'ops-acks', () => data.failureAck(key, f.last_at, null, undo));
      if (!ok) return;
      toast(undo ? 'Vráceno mezi otevřené' : 'Vyřešeno pro celý tým, vrátí se při dalším výskytu');
      if (!undo) location.hash = '#/provoz';
    },
    'ops-sync-retry': async el => {
      const id = el.dataset.arg; if (zamceno('sync:' + id)) return;
      const zdroj = 'fail:' + ((peek('health')?.failures || []).filter(x => x.source === 'shopify_fulfilment').map(fkey).find(k => (peek('fail:' + k) || []).some(x => String(x.id) === id)) || ''), c = (peek(zdroj) || []).find(x => String(x.id) === id);
      if (!(await confirm({ title: 'Zkusit znovu zapsat stav do Shopify?', ok: 'Zkusit znovu', el: 'potvrdit-sync', body: `<p><b>${esc(c?.order_name || '')}</b></p><p>${c?.action === 'in_progress' ? 'V Shopify se objednávka označí jako rozpracovaná. Zákazníkovi nic neodejde.' : 'V Shopify se objednávka označí jako odeslaná a Shopify pošle zákazníkovi mail s číslem zásilky.'} Do tiskárny nic nejde.</p>` }))) return;
      if (await akce('sync:' + id, zdroj, () => data.syncRetry(Number(id)))) { toast('Zařazeno, zapíše se do minuty'); reload('health'); }
    },
    'ops-mail': async el => {
      const [action, id] = String(el.dataset.arg).split(':'), co = el.dataset.name ? `<p><b>${esc(el.dataset.name)}</b></p>` : ''; if (zamceno('mail:' + id)) return;
      const ok = action === 'confirm_sent'
        ? await confirm({ title: 'Potvrdit, že mail do KvikTisku dorazil?', ok: 'Potvrdit doručení', el: 'potvrdit-mail', body: co + '<p>Jen když KvikTisk potvrdil, že podklady má. Objednávky z mailu se označí jako předané do tisku a nikdo je už znovu nepošle.</p>' })
        : await confirm({ title: 'Zrušit mail do KvikTisku?', ok: 'Zrušit mail', tone: 'danger', el: 'zrusit-mail', body: co + '<p>Jen když KvikTisk podklady nemá. Mail se už nezkusí odeslat a objednávky z něj musíte předat do tisku znovu z Výroby.</p>' });
      if (!ok) return;
      const klice = (peek('health')?.failures || []).filter(x => x.source === 'supplier_mail').map(x => 'fail:' + fkey(x)), tady = 'fail:' + decodeURIComponent(location.hash.split('/chyba/')[1] || ''), zdroj = klice.includes(tady) ? tady : klice[0] || 'fail:supplier_mail';
      const hotovo = await akce('mail:' + id, zdroj, () => data.mailResolve(id, action));
      klice.filter(k => k !== zdroj).forEach(k => reload(k)); // stejný mail je v případech všech chyb pošty do tiskárny
      if (hotovo) { toast(action === 'cancel' ? 'Mail zrušen. Předejte objednávky do tisku znovu z Výroby.' : 'Potvrzeno jako doručené', { ms: 7000 }); reload('health'); }
    },
    'run-checks': async () => {
      if (checking) return;
      checking = true; set({});
      try {
        const d = await doCasu(data.health('check'), 60_000);
        reload('health');
        const b = (d.services || []).filter(x => x.status !== 'ok').length;
        toast(b ? `Hotovo: ${b} ${plural(b, 'služba hlásí', 'služby hlásí', 'služeb hlásí')} potíž` : 'Hotovo: všechno běží', { ico: 'pulse' });
      } catch (e) { chybaToast(e, false); }
      finally { checking = false; set({}); }
    },
  },
};
