// Tužka (rozhovor, naučená pravidla) a týmový chat. Žádní skuteční lidé ani texty.
// Tvar chatu = admin_chat_* v databázi: vlákna podle last_at, zprávy od nejstarší, p_after = jen novější.
import { items, uuid, now } from './10-objednavky.mjs';
const T = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`, M = 60e3;
export const VLAKNA = { tisk: T(1), reklamy: T(2), prazdne: T(3), dlouhe: T(4) };
const JA = 'ukazka@example.cz', LIDE = { [JA]: 'Ukázka', 'eva@example.cz': 'Eva', 'karel@example.cz': 'Karel' };
const iso = m => new Date(now - m * M).toISOString();
const DLOUHY = 'Prosím projděte všechny zákaznické úpravy z víkendu, hlavně u portrétů se psy: '.repeat(6) + 'https://example.cz/velmi/dlouha/adresa/bez/mezer/ktera-se-musi-zalomit-na-malem-telefonu-a-nikam-nevycnivat?a=1&b=2';
function svet(s) {
  if (s.chat) return s.chat;
  let id = 100; const zprava = (thread, author, body, min, x = {}) => ({ id: ++id, thread, author, body, kind: 'text', path: null, mime: null, bytes: null, duration_s: null, transcript: null, created_at: iso(min), hidden: false, ...x });
  const z = [];
  for (let i = 0; i < 40; i++) z.push(zprava(VLAKNA.tisk, i % 3 ? 'eva@example.cz' : JA, `Zpráva číslo ${i + 1}: objednávka #${3490 - i} je v pořádku.`, 3000 - i * 40));
  z.push(zprava(VLAKNA.tisk, 'karel@example.cz', 'Tady je fotka z balení', 60, { kind: 'image', path: VLAKNA.tisk + '/foto-1.jpg', mime: 'image/jpeg', bytes: 90000 }));
  z.push(zprava(VLAKNA.tisk, 'eva@example.cz', '', 40, { kind: 'voice', path: VLAKNA.tisk + '/hlas-1.webm', mime: 'audio/webm', bytes: 30000, duration_s: 12.4 }));
  z.push(zprava(VLAKNA.tisk, 'karel@example.cz', DLOUHY, 12));
  z.push(zprava(VLAKNA.reklamy, JA, 'Nová kampaň běží.', 500));
  for (let i = 0; i < 6; i++) z.push(zprava(VLAKNA.dlouhe, 'eva@example.cz', 'Krátká zpráva ' + (i + 1), 1500 - i));
  return (s.chat = { z, dalsi: () => ++id, cteno: { [VLAKNA.tisk]: 140, [VLAKNA.reklamy]: 200, [VLAKNA.dlouhe]: 999 },
    v: [{ id: VLAKNA.tisk, title: 'Tisk', emoji: '🖨️' }, { id: VLAKNA.reklamy, title: 'Reklamy', emoji: '📣' }, { id: VLAKNA.dlouhe, title: 'Velmi dlouhý název konverzace o vánočních objednávkách a dopravě na Slovensko', emoji: null }, { id: VLAKNA.prazdne, title: 'Bez zpráv', emoji: '⭐' }].map(t => ({ photo: null, archived: false, created_by: JA, last_at: iso(4000), ...t })) });
}
const jmeno = e => LIDE[e] || e.split('@')[0];
const ven = m => ({ id: m.id, author: m.author, name: jmeno(m.author), mine: m.author === JA, kind: m.kind, body: m.body, path: m.path, mime: m.mime, bytes: m.bytes, duration_s: m.duration_s, transcript: m.transcript, created_at: m.created_at, edited_at: null, avatar: null });
const ziva = (s, t) => s.z.filter(m => m.thread === t && !m.hidden);
import { RpcError } from '../server.mjs';
const neprectene = (s, t) => ziva(s, t).filter(m => m.author !== JA && m.id > (s.cteno[t] || 0)).length;

const PRAVIDLA = [
  { id: T(901), text: 'Na poděkování odpovídej jen díkem, bez stavu dalších objednávek.', kdo: 'eva', kdy: iso(9000), zdroj: 'chat', aktivni: true },
  { id: T(902), text: 'Zákazníkům na Slovensku piš, že doručení trvá o den déle než v Česku. '.repeat(5).trim(), kdo: 'karel', kdy: iso(20000), zdroj: 'atelier', aktivni: true },
  { id: T(903), text: 'Staré pravidlo, které už neplatí.', kdo: null, kdy: iso(40000), zdroj: 'atelier', aktivni: false },
];
const pravidla = s => (s.pravidla ||= PRAVIDLA.map(x => ({ ...x })));

export const rpc = {
  admin_chat_threads: (_, { state }) => { const s = svet(state); return s.v.filter(t => !t.archived).map(t => { const m = ziva(s, t.id).at(-1); return { id: t.id, title: t.title, emoji: t.emoji, photo: t.photo, last_at: m?.created_at || t.last_at, created_by: t.created_by, last: m ? { author: jmeno(m.author), email: m.author, mine: m.author === JA, avatar: null, kind: m.kind, body: m.body.slice(0, 140) } : null, unread: neprectene(s, t.id) }; }).sort((a, b) => b.last_at.localeCompare(a.last_at)); },
  admin_chat_unread: (_, { state }) => { const s = svet(state); return s.v.filter(t => !t.archived).reduce((n, t) => n + neprectene(s, t.id), 0); },
  admin_chat_messages: ({ p_thread, p_after }, { state }) => { const s = svet(state), r = ziva(s, p_thread).filter(m => m.id > (p_after || 0)).slice(-150); if (r.length) s.cteno[p_thread] = Math.max(s.cteno[p_thread] || 0, r.at(-1).id); return r.map(ven); },
  admin_chat_reads: ({ p_thread }, { state }) => { const s = svet(state), z = ziva(s, p_thread); return z.length ? [{ email: 'eva@example.cz', name: 'Eva', avatar: null, last_read_id: z.at(-1).id }] : []; },
  admin_chat_send: ({ p_thread, p_body, p_kind, p_path, p_mime, p_bytes, p_duration }, { state }) => {
    const s = svet(state); if (!s.v.some(t => t.id === p_thread && !t.archived)) throw new RpcError('CHAT_NOT_FOUND');
    if (p_kind === 'text' && !String(p_body || '').trim()) throw new RpcError('CHAT_EMPTY');
    const m = { id: s.dalsi(), thread: p_thread, author: JA, body: p_body || '', kind: p_kind, path: p_path, mime: p_mime, bytes: p_bytes, duration_s: p_duration, transcript: null, created_at: new Date().toISOString(), hidden: false };
    s.z.push(m); s.cteno[p_thread] = m.id; return { id: m.id }; },
  admin_chat_hide: ({ p_id }, { state }) => { const m = svet(state).z.find(x => x.id === p_id && x.author === JA); if (!m) throw new RpcError('CHAT_NOT_YOURS'); m.hidden = true; return null; },
  admin_chat_search: ({ p_q }, { state }) => { const s = svet(state); return s.z.filter(m => !m.hidden && m.body.toLowerCase().includes(p_q.toLowerCase())).reverse().slice(0, 40).map(m => { const t = s.v.find(x => x.id === m.thread); return { ...ven(m), thread_id: t.id, thread_title: t.title, thread_emoji: t.emoji, thread_photo: null }; }); },
  admin_chat_media: ({ p_thread, p_kind }, { state }) => { const s = svet(state); return s.z.filter(m => m.path && !m.hidden && (!p_thread || m.thread === p_thread) && (!p_kind || m.kind === p_kind)).reverse().map(m => ({ ...ven(m), thread_id: m.thread, thread_title: s.v.find(t => t.id === m.thread).title })); },
  admin_chat_thread_new: ({ p_title, p_emoji }, { state }) => { const s = svet(state), t = { id: T(50 + s.v.length), title: p_title, emoji: p_emoji, photo: null, archived: false, created_by: JA, last_at: new Date().toISOString() }; s.v.push(t); return t; },
  admin_chat_thread_set: ({ p_id, p_title, p_emoji, p_archived }, { state }) => { const t = svet(state).v.find(x => x.id === p_id); if (!t) throw new RpcError('CHAT_NOT_FOUND'); if (p_title) t.title = p_title; if (p_emoji != null) t.emoji = p_emoji; if (p_archived != null) t.archived = p_archived; return t; },
  admin_chat_thread_photo: ({ p_id, p_photo }, { state }) => { const t = svet(state).v.find(x => x.id === p_id); t.photo = p_photo || null; return null; },
  admin_tuzka_lessons: (_, { state }) => pravidla(state),
  admin_tuzka_lesson_add: ({ p_text, p_source }, { state }) => { const l = pravidla(state), t = p_text.trim(); if (t.length < 3 || t.length > 500) throw new RpcError('LESSON_LENGTH_INVALID'); if (l.some(x => x.aktivni && x.text.toLowerCase() === t.toLowerCase())) throw new RpcError('LESSON_DUPLICATE'); const n = { id: T(910 + l.length), text: t, kdo: 'ukazka', kdy: new Date().toISOString(), zdroj: p_source, aktivni: true }; l.unshift(n); return { ok: true, id: n.id }; },
  admin_tuzka_lesson_set_active: ({ p_id, p_active }, { state }) => { const l = pravidla(state).find(x => x.id === p_id); if (!l) throw new RpcError('LESSON_NOT_FOUND'); l.aktivni = p_active; return { ok: true }; },
};

// Kroky k nejčastějším situacím nad světem objednávek (10-objednavky). Klíč = slovo v dotazu.
const krok = {
  schval: i => ({ typ: 'qc_approve', cislo: i.order_name, polozka: i.id, revize: i.revision, popis: `Schválit portrét ${i.code} z objednávky ${i.order_name}.` }),
  velikost: i => ({ typ: 'zmena_velikosti', cislo: i.order_name, polozka: i.id, revize: i.revision, velikost: i.size === '60x90' ? '40x60' : '60x90', popis: `Změnit velikost portrétu ${i.code}.` }),
  vrat: i => ({ typ: 'poslat_zpet', cislo: i.order_name, polozka: i.id, revize: i.revision, duvod: 'Odstranit brýle a dát tatínkovi modrou košili.', popis: 'Poslat portrét zpět k úpravě.' }),
  mail: i => ({ typ: 'support_approve', cislo: i.order_name, koncept: uuid(700001), predmet: 'Re: Kdy dorazí můj portrét?', text: 'Dobrý den,\n\nděkujeme za zprávu. Portrét jsme dnes předali do tisku a doručení čekejte do tří pracovních dnů.\n\n'.repeat(1) + 'Hezký den\nTým Nech se nakreslit', popis: 'Odpovědět zákazníkovi, že je portrét v tisku.' }),
  adresa: i => ({ typ: 'zmena_adresy', cislo: i.order_name, adresa: { name: 'Eva Vzorová', address1: 'Ukázková 12', zip: '110 00', city: 'Praha', country_code: 'CZ', phone: '+420600000000' }, popis: 'Zapsat novou adresu.' }),
  nauc: () => ({ typ: 'naucit', text: 'Na dotaz na dopravu vždy uveď číslo zásilky.', popis: 'Zapamatovat pravidlo.' }),
};
export function odpoved(dotaz, state) {
  const i = items(state).find(x => x.production === 'awaiting_qc' && dotaz.includes(x.order_name.slice(1))) || items(state)[0], q = dotaz.toLowerCase();
  const proposals = Object.entries(krok).filter(([k]) => q.includes(k)).map(([, f]) => f(i));
  return { looked: [`objednávka ${i.order_name}`, 'zprávy podpory'], proposals,
    text: proposals.length ? `Objednávka **${i.order_name}** je v kontrole. Navrhuju tyhle kroky:` : `Dnes čeká nejdéle objednávka **${i.order_name}**.\n\n- nejstarší čeká 2 dny\n- expres má přednost\n\n[Návod](https://example.cz/navod)` };
}
// Inbox posílá do stejné funkce mode 'mail': odpověď si drží ve svém souboru, tady se jen předá dál.
export const fn = {
  'atelier-tuzka': async (b, ctx) => {
    if (b.mode === 'mail') { const f = (await import('./20-inbox.mjs').catch(() => null))?.fn?.['atelier-tuzka']; if (f) return f(b, ctx); return { text: 'SHRNUTÍ: Zákazník se ptá na dopravu.\n---\nDobrý den,\n\nportrét je na cestě.\n\nTým Nech se nakreslit', looked: [], proposals: [] }; }
    return odpoved(String(b.messages?.at(-1)?.content || ''), ctx.state);
  },
  'atelier-chat-transcribe': () => ({ text: 'Přepsaná hlasovka.' }),
};
