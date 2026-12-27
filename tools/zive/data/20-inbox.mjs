// Vymyšlené zprávy zákazníků: tvar = public.admin_support_list / _get / _attachments. Žádná skutečná jména ani texty.
// Otevřené konverzace jsou schválně různé: hotový koncept, víc zpráv, krok Tužky, příloha, selhaný koncept, bez konceptu, dlouhý text, prázdno.
import { items, uuid, now } from './10-objednavky.mjs';
import { RpcError } from '../server.mjs';
const H = 36e5, at = h => new Date(now - h * H).toISOString();
const mid = n => uuid(700000 + n), did = n => uuid(710000 + n), aid = n => uuid(720000 + n), fid = n => uuid(730000 + n);
// Prvních 8 znaků id musí být u každé zprávy jiných (podle nich se pamatuje přečteno), proto vlastní id místo uuid().
export const zprava = n => (0x20000000 + n * 7919).toString(16).slice(0, 8) + mid(n).slice(8);
const DLOUHY = 'Dobrý den,\n\nobjednávala jsem u vás portrét pro rodiče k výročí a mám k tomu několik věcí. ' + 'Tatínek má na obraze jiné brýle, než jaké nosí, maminka by chtěla světlejší pozadí a pejsek by měl koukat na nás. '.repeat(9) + '\n\nMoc děkuji za trpělivost a přeji hezké svátky.\nS pozdravem\nLucie';
const ODP = jm => `Dobrý den,\n\nděkujeme za zprávu. Váš portrét je ve výrobě a odesíláme ho do dvou pracovních dnů. Jakmile ho předáme dopravci, pošleme Vám číslo zásilky.\n\nS pozdravem\n${jm}\ntým nechsenakreslit.cz`;
export function buildSupport(s) {
  const its = items(s), order = n => { const i = its.find(x => x.order_name === '#' + n); return i ? { order_id: i.shopify_order_id, order_name: i.order_name, email: i.email, name: i.customer_name, session_id: i.session, item: i } : {}; };
  const ms = [];
  // p = { o: číslo objednávky, h: před kolika hodinami, st: stav, dr: koncept, akce, prilohy, … }
  const add = (n, p) => {
    const o = p.o ? order(p.o) : {}, id = zprava(n), text = p.text ?? 'Dobrý den, kdy prosím dorazí moje objednávka? Děkuji.';
    ms.push({ id, src: 'support', direction: 'in', at: at(p.h), email: p.email ?? o.email ?? null, name: p.name === undefined ? o.name || null : p.name, subject: p.subject ?? 'Dotaz k objednávce', snippet: text.slice(0, 160), status: p.st || 'answered',
      order_id: o.order_id || null, order_name: o.order_name || null, session_id: o.session_id || null, match_kind: p.o ? 'order' : null, topic: p.topic ?? 'question', mood: p.mood || 'neutral', reference: !!p.ref, consent: null, quote: p.ref || null,
      severity: p.sev === undefined ? 4 : p.sev, severity_reason: p.sev === 1 ? 'Zákazník hrozí ČOI' : 'Běžný dotaz', severity_by: null, handler: p.sev <= 2 ? 'human' : p.sev === 3 ? 'approve' : 'bot', handler_why: null,
      body: text, files: (p.files || []).map((f, k) => ({ id: fid(n * 10 + k), filename: f, mime: /pdf$/.test(f) ? 'application/pdf' : 'image/jpeg', bytes: 240000, path: `in/${id}/${f}` })), links: {},
      draft: p.dr ? { id: did(n), message_id: id, to_email: p.email ?? o.email, subject: 'Re: ' + (p.subject ?? 'Dotaz k objednávce'), body_text: p.dr.text || ODP('Eva'), category: 'question', confidence: 0.86, reasoning: null, status: p.dr.st || 'pending', edited: false, auto: !!p.dr.auto,
        approved_by: p.dr.st === 'sent' ? 'ukazka@example.cz' : null, sent_at: p.dr.st === 'sent' ? at(p.h - 1) : null, created_at: at(p.h - 0.1), attachments: [], tuzka: p.dr.tuzka || null } : null,
      actions: (p.dr?.akce || []).map((a, k) => ({ id: aid(n * 10 + k), draft_id: did(n), kind: a[0], params: a[1], status: 'proposed', error_code: null, created_at: at(p.h) })) });
  };
  add(1, { o: 3488, h: 3, st: 'awaiting_approval', dr: {}, text: 'Dobrý den, stihne obraz dorazit do konce týdne? Je to dárek.', topic: 'delay' });
  add(2, { o: 3476, h: 30, st: 'awaiting_approval', dr: { text: ODP('Petr') }, text: 'Hezký den, obraz pořád nepřišel a číslo zásilky nemám.', topic: 'delay', sev: 2 });
  add(3, { o: 3476, h: 26, st: 'answered', dr: { st: 'sent' }, subject: 'Re: Dotaz k objednávce', text: 'Ještě doplňuji, že platba proběhla minulý týden.' });
  add(4, { o: 3485, h: 20, st: 'awaiting_approval', subject: 'Změna adresy prosím', topic: 'change', text: 'Dobrý den, přestěhovali jsme se. Pošlete to prosím na Dlouhou 12, 110 00 Praha 1.', dr: { text: 'Dobrý den,\n\nadresu jsme změnili na Dlouhá 12, 110 00 Praha 1. Obraz tam dorazí beze změny termínu.\n\nS pozdravem\nEva\ntým nechsenakreslit.cz',
    tuzka: { shrnuti: 'Zákazník chce novou adresu.', kroky: [{ typ: 'poslat_zpet', polozka: order(3485).item?.id, revize: order(3485).item?.revision, cislo: '#3485', kod: order(3485).item?.code, popis: 'Vrátit portrét do výroby', duvod: 'Tatínkovi odstranit brýle' }] } } });
  add(5, { o: 3482, h: 50, st: 'awaiting_approval', subject: 'Reklamace, poškozený obraz', topic: 'complaint', mood: 'angry', sev: 1, text: 'Obraz přišel s roztrženým plátnem, viz fotky. Chci vrátit peníze!', files: ['IMG_2041.jpg', 'IMG_2042.jpg', 'reklamacni-protokol-velmi-dlouhy-nazev-souboru-2026-12-22.pdf'], dr: { text: 'Dobrý den,\n\nmoc nás to mrzí. Peníze vrátíme na účet do 5 pracovních dnů.\n\nS pozdravem\nEva\ntým nechsenakreslit.cz', akce: [['refund', { amount_czk: 1490 }]] } });
  add(6, { o: 3479, h: 8, st: 'needs_review', text: DLOUHY, subject: 'Re: Re: Re: Úprava portrétu, prosím o několik změn najednou, než to půjde do tisku (velmi dlouhý předmět)', topic: 'change', sev: 3 });
  add(7, { email: 'novy.zajemce@example.cz', name: null, h: 1, st: 'new', subject: '', text: 'Dobrý den, malujete i kočky?', topic: null, sev: null });
  add(8, { email: 'pise.se.koncept@example.cz', name: 'Karel Vzor', h: 0.2, st: 'drafting', text: 'Dá se objednat dárkový poukaz?', topic: null, sev: null });
  add(9, { o: 3470, h: 12, st: 'needs_review', dr: { st: 'failed' }, text: 'Prosím o fakturu na firmu.', sev: 4 });
  add(10, { o: 3484, h: 15, st: 'awaiting_approval', dr: {}, text: '', subject: 'Fotka', files: ['foto.jpg'], sev: 5 });
  add(11, { o: 3484, h: 14, st: 'awaiting_approval', dr: { text: ODP('Lucie') }, text: 'Posílám ještě jednou, snad už se fotka přiložila.', subject: 'Fotka', sev: 5 });
  add(12, { o: 3465, h: 6, st: 'awaiting_approval', dr: { text: 'Dobrý den,\n\nmoc děkujeme, udělali jste nám radost.\n\nS pozdravem\nEva\ntým nechsenakreslit.cz' }, text: 'Obraz je nádherný, babička plakala štěstím!', topic: 'praise', mood: 'happy', ref: 'Obraz je nádherný, babička plakala štěstím!', sev: 5 });
  for (let i = 0; i < 260; i++) add(20 + i, { o: 3460 - (i % 118), h: 60 + i * 5, dr: { st: 'sent', auto: i % 3 === 0 }, topic: ['question', 'delay', 'thanks', 'praise', 'change'][i % 5], mood: i % 17 === 0 ? 'angry' : 'neutral', sev: 1 + i % 5 });
  return ms;
}
export const support = s => (s.support ||= buildSupport(s));
const msg = (s, id) => { const m = support(s).find(x => x.id === id); if (!m) throw new RpcError('SUPPORT_MESSAGE_NOT_FOUND'); return m; };
const draft = (s, id) => { const m = support(s).find(x => x.draft?.id === id); if (!m) throw new RpcError('SUPPORT_DRAFT_NOT_FOUND'); return m; };
const RADEK = ['id', 'src', 'direction', 'at', 'email', 'name', 'subject', 'snippet', 'status', 'order_id', 'order_name', 'session_id', 'match_kind', 'topic', 'mood', 'reference', 'consent', 'quote', 'severity', 'severity_reason', 'severity_by', 'handler', 'handler_why'];
const radek = m => ({ ...Object.fromEntries(RADEK.map(k => [k, m[k]])), kind: null, draft_status: m.draft && m.draft.status !== 'rejected' ? m.draft.status : null, actions: m.actions.filter(a => a.status !== 'rejected').length });
export const rpc = {
  admin_support_list: ({ p_filter = 'all', p_q = null } = {}, { state }) => {
    const all = support(state), q = String(p_q || '').trim().toLowerCase(), n = f => all.filter(f).length;
    return { counts: { awaiting: n(m => m.status === 'awaiting_approval'), new: n(m => ['new', 'drafting'].includes(m.status)), needs_review: n(m => m.status === 'needs_review') + n(m => m.draft?.status === 'failed'), answered_today: 3, bulk_ready: n(m => m.draft?.status === 'pending' && !m.actions.length) },
      rows: all.filter(m => p_filter !== 'awaiting' || m.status === 'awaiting_approval').filter(m => p_filter !== 'answered' || m.status === 'answered').filter(m => !q || [m.subject, m.email, m.order_name].join(' ').toLowerCase().includes(q)).map(radek).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 400) };
  },
  admin_support_get: ({ p_id }, { state }) => { const m = msg(state, p_id);
    return { message: { id: m.id, direction: 'in', from_email: m.email, from_name: m.name, subject: m.subject, snippet: m.snippet, body_text: m.body, received_at: m.at, shopify_order_id: m.order_id, shopify_order_name: m.order_name, session_id: m.session_id, match_kind: m.match_kind, status: m.status }, thread: [], draft: m.draft && m.draft.status !== 'rejected' ? m.draft : null, actions: m.actions, order: null }; },
  admin_support_attachments: ({ p_message_id }, { state }) => msg(state, p_message_id).files,
  admin_attachment_links: ({ p_message_id }, { state }) => msg(state, p_message_id).links,
  admin_attachment_link: ({ p_attachment, p_image }, { state }) => { const m = support(state).find(x => x.files.some(f => f.id === p_attachment)); if (!m) throw new RpcError('ATTACHMENT_NOT_FOUND'); if (p_image) m.links[p_attachment] = { id: p_image, cislo: 5123 }; else delete m.links[p_attachment]; return { ok: true }; },
  admin_attachment_target: ({ p_order }, { state }) => ({ session_id: items(state).find(i => i.shopify_order_id === p_order)?.session, image_id: uuid(990001) }),
  admin_support_approve: ({ p_draft_id, p_subject, p_body, p_actions = [] }, { state }) => { const m = draft(state, p_draft_id), d = m.draft;
    if (d.status !== 'pending') throw new RpcError('SUPPORT_DRAFT_NOT_PENDING'); if (!p_body?.trim() || !p_subject?.trim()) throw new RpcError('SUPPORT_DRAFT_EMPTY');
    Object.assign(d, { status: 'approved', subject: p_subject, body_text: p_body, approved_by: 'ukazka@example.cz' }); m.actions.forEach(a => { a.status = p_actions.includes(a.id) ? 'approved' : 'rejected'; }); (state.odeslano ||= []).push({ zprava: m.id, text: p_body, predmet: p_subject, akce: p_actions }); return { ok: true }; },
  admin_support_compose: ({ p_message_id, p_subject, p_body }, { state }) => { const m = msg(state, p_message_id);
    if (m.draft && !['rejected', 'sent'].includes(m.draft.status)) { if (m.draft.status !== 'pending') throw new RpcError('SUPPORT_DRAFT_BUSY'); Object.assign(m.draft, { subject: p_subject, body_text: p_body }); }
    else m.draft = { id: uuid(740000 + (state.novych = (state.novych || 0) + 1)), message_id: m.id, to_email: m.email, subject: p_subject, body_text: p_body, status: 'pending', created_at: new Date().toISOString(), attachments: [], tuzka: null };
    m.status = 'awaiting_approval'; return m.draft.id; },
  admin_support_set_status: ({ p_message_id, p_status }, { state }) => { const m = msg(state, p_message_id);
    if (m.draft?.status === 'pending') m.draft.status = 'rejected'; if (m.status === 'drafting' || ['approved', 'sending'].includes(m.draft?.status)) throw new RpcError('SUPPORT_STATUS_LOCKED'); m.status = p_status; return { ok: true }; },
  admin_support_severity_set: ({ p_message_ids, p_severity }, { state }) => { p_message_ids.forEach(id => Object.assign(msg(state, id), { severity: p_severity, severity_by: 'ukazka@example.cz' })); return { updated: p_message_ids.length }; },
  admin_support_severity_stats: ({ p_days = 7 }, { state }) => ({ days: p_days, auto: { on: true, max: 40, sent: 12 }, levels: [1, 2, 3, 4, 5].map(p => ({ p, n: support(state).filter(m => m.severity === p).length, prev: 10 + p, median_h: p === 1 ? 2.5 : p === 5 ? null : 9.1 })), handlers: { bot: 80, approve: 40, human: 9 }, bot_checked: 31, bot_same: 24, corrected: 3 }),
  admin_support_draft_attachments: ({ p_draft_id, p_files }, { state }) => { const m = draft(state, p_draft_id); if (m.draft.status !== 'pending') throw new RpcError('SUPPORT_DRAFT_NOT_PENDING'); m.draft.attachments = p_files; return { ok: true, files: p_files.length }; },
  admin_support_order_notes: () => [{ cislo: '#3476', email: null, text: 'Zákazník volal 21. 12., slíbili jsme nový výtisk zdarma. Doprava už je zaplacená, nic nedoplácí.', kdy: at(40) }],
  admin_order_send_back: ({ p_item, p_note }, { state }) => { const i = items(state).find(x => x.id === p_item); if (!i) throw new RpcError('ORDER_ITEM_NOT_FOUND'); i.production = 'preparing'; i.qc_notes = p_note; return { ok: true }; },
};
export const fn = {
  'atelier-tuzka': (body, { state }) => (state.tuzka ||= [], state.tuzka.push(body), body.mode === 'mail'
    ? { text: 'SHRNUTÍ: Zákazník se ptá na termín.\n---\nDobrý den,\n\nobraz odesíláme zítra. Číslo zásilky Vám pošleme e-mailem.\n\nS pozdravem\nEva\ntým nechsenakreslit.cz', looked: ['objednávka'], proposals: [], usage: {} }
    : { text: 'Objednávka je ve výrobě, odchází zítra.', looked: ['objednávka'], proposals: [], usage: {} }),
};
