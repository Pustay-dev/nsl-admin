// Live data: Supabase Auth (email + password + TOTP) and the guarded admin_* RPCs the current admin uses.
// Writes go only through the same guarded RPCs the current admin calls (admin_order_qc, admin_support_approve);
// each RPC checks role, revision and duplicates server-side.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

const KEY = 'nsl-admin-auth'; // same key as the current admin: on admin.pustay.cz one sign-in covers both
const signedIn = () => { try { return !!localStorage.getItem(KEY); } catch { return true; } }; // storage is off: only the library knows
let clientP = null;
const loadLib = () => new Promise((res, rej) => {
  if (window.supabase) return res();
  const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = res; s.onerror = () => rej(new Error('LIB_LOAD_FAILED'));
  document.head.append(s);
});
// Tabs of Ateliér and the old admin share one session (storageKey). supabase-js serialises auth through a browser lock;
// a frozen background tab can hold it forever and the sign-in check hangs on "Ověřuji přihlášení…" (10. 12.).
// Wait for the lock at most 4 s, then go on without it.
const lock = async (name, _timeout, fn) => {
  if (!navigator.locks?.request) return fn();
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 4000);
  let ran = false;
  try { return await navigator.locks.request(name, { mode: 'exclusive', signal: ac.signal }, () => { ran = true; clearTimeout(t); return fn(); }); }
  catch (e) { if (!ran && e?.name === 'AbortError') return fn(); throw e; }
  finally { clearTimeout(t); }
};
const sent = new WeakSet(); // requests that really left the page: the library first refreshes the sign-in and that can hang or fail
// One client for the whole page: the first screen asks for several things at once, and each call used to create its own
// client (they then refreshed the same sign-in against each other).
const sb = () => (clientP ||= loadLib().then(() => {
  const c = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storageKey: KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, lock },
    global: { headers: { 'x-client-info': 'nk-studio/1' }, fetch: (u, o) => { if (o?.signal && !o.signal.aborted) sent.add(o.signal); return fetch(u, o); } },
  });
  // Knihovna si přihlášení obnovuje sama. Když jí ho server odmítne, ukáže se přihlášení hned, ne až při dalším uložení.
  c.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') setTimeout(gate); });
  return c;
}).catch(e => { clientP = null; throw e; }));

const MESSAGES = {
  FOLLOWUP_NOT_NEEDED: 'Z objednávky ještě nic neodešlo, změňte ji rovnou. Nová není potřeba.',
  FOLLOWUP_ITEM_ALREADY_SENT: 'Některý z portrétů už je u tiskárny, znovu ho poslat nejde.',
  FOLLOWUP_ITEM_NOT_IN_ORDER: 'Portrét už v téhle objednávce není. Obnovte stránku.',
  FOLLOWUP_ALREADY_EXISTS: 'Tenhle portrét už v nové objednávce čeká.',
  FOLLOWUP_SHOPIFY_LINE: 'Portrét zaplacený v Shopify zatím do nové objednávky přesunout neumíme. Napište to do vlákna.',
  FOLLOWUP_OF_FOLLOWUP: 'Tohle už je navazující objednávka. Zakládejte ji z původní.',
  WEB_PROPOSAL_NOT_FOUND: 'Návrh už neexistuje. Obnovte seznam.',
  WEB_PROPOSAL_ALREADY_LIVE: 'Tenhle návrh už je na webu.',
  TRANSCRIBE_UNAVAILABLE: 'Přepis hlasovek na serveru zatím není zapnutý.',
  TRANSCRIBE_FAILED: 'Přepis se nepovedl, zkuste to znovu.',
  CHAT_EMPTY: 'Zpráva je prázdná.',
  CHAT_NOT_FOUND: 'Konverzace už neexistuje.',
  CHAT_TITLE_REQUIRED: 'Doplňte název konverzace.',
  CHAT_NOT_YOURS: 'Smazat jde jen vlastní zprávu.',
  PROFILE_AVATAR_TOO_BIG: 'Profilovka je moc velká.',
  ADMIN_MFA_REQUIRED: 'Je potřeba druhý faktor.',
  PAYOUT_OVER_SHARE: 'Výběr by přesáhl poskytnutý kapitál a podíl na zisku dohromady.',
  PAYOUT_NAME_MISSING: 'Nejdřív si v Kapitálu týmu zapište jméno.',
  PAYOUT_AMOUNT_INVALID: 'Částka musí být kladné číslo.',
  PAYOUT_DATE_INVALID: 'Datum nesmí být v budoucnosti.',
  PAYOUT_NOT_FOUND: 'Výplata už neexistuje nebo není vaše.',
  MFA_REQUIRED: 'Je potřeba druhý faktor.',
  ADMIN_ACCESS_REQUIRED: 'Tento účet nemá přístup do adminu.',
  ADMIN_SIGN_IN_REQUIRED: 'Přihlášení vypršelo. Přihlaste se znovu.',
  ADMIN_ROLE_INSUFFICIENT: 'Na tohle vaše role nestačí (potřeba role editor).',
  STALE_PRINT_REVISION: 'Tiskový soubor se mezitím změnil. Obnovte frontu a zkontrolujte novou verzi.',
  ORDER_PRODUCTION_ON_HOLD: 'Objednávka je pozastavená, do tisku teď nemůže.',
  INVALID_PRODUCTION_STAGE: 'Položka už není ve stavu ke kontrole (někdo ji mezitím vyřídil).',
  ORDER_ITEM_NOT_FOUND: 'Položka neexistuje.',
  SUPPORT_DRAFT_NOT_PENDING: 'Koncept už někdo vyřídil.',
  SUPPORT_DRAFT_EMPTY: 'Předmět ani text odpovědi nesmí být prázdný.',
  SUPPORT_CODE_WITHOUT_ACTION: 'Text obsahuje {{kod_slevy}}, ale není zaškrtnutá akce se slevovým kódem.',
  SEND_BACK_NOTE_REQUIRED: 'Vrácení do výroby potřebuje komentář, co upravit.',
  SUPPLIER_SEND_IN_PROGRESS: 'Objednávka se právě předává tiskárně, teď ji měnit nejde.',
  SIZE_NOT_SUPPORTED: 'Tuhle velikost nastavit neumíme (jen 20 × 30, 40 × 60, 60 × 90 a 90 × 135).',
  PORTRAIT_REPAIR_IN_PROGRESS: 'Na portrétu právě běží oprava.',
  NO_RELEASABLE_HOLD: 'Objednávka nemá pozastavení, které by šlo uvolnit tady (systémové holdy a storna ze Shopify se uvolňují jinde).',
  AUTO_DISPATCH_NOT_PENDING: 'Žádné automatické odeslání nečeká.',
  TRACKING_LINE_NOT_PENDING: 'GLS řádek už někdo vyřešil.',
  URGENT_ORDER_REQUIRED: 'Doplňte číslo objednávky.',
  URGENT_NOT_FOUND: 'Řádek už mezitím někdo smazal.',
  URGENT_INVALID: 'Číslo nebo poznámka je moc dlouhá.',
  ORDER_NUMBER_NOT_FOUND: 'Objednávka s tímto číslem neexistuje.',
  MAIL_NOT_RESOLVABLE: 'Tenhle mail už vyřešit nejde (stav se mezitím změnil).',
  MAIL_NOT_FOUND: 'Mail neexistuje.',
  SUPPORT_DRAFT_BUSY: 'U zprávy už je odpověď ve stavu odesílání nebo ruční kontroly. Nejdřív ji vyřešte.',
  SUPPORT_NO_RECIPIENT: 'Zpráva nemá e-mail odesílatele, není kam odpovědět.',
  NO_ACTIVE_REFUND_HOLD: 'Objednávka už není pozastavená kvůli vrácení peněz.',
  ORDER_CANCELLED_IN_SHOPIFY: 'Objednávka je v Shopify stornovaná, ve výrobě pokračovat nejde.',
  INVALID_STATUS: 'Označení jako odpovězené ještě není v databázi zapnuté (čeká na schválení).',
  SUPPORT_STATUS_LOCKED: 'Zprávu teď označit nejde: odpověď se právě odesílá nebo ji Tužka zpracovává.',
  ATTACHMENT_SIZE_INVALID: 'Obrázek se nepodařilo připravit ve správném rozměru.',
  ATTACHMENT_NOT_FOUND: 'Příloha už neexistuje nebo to není obrázek.',
  ATTACHMENT_UPLOAD_MISSING: 'Nahrání obrázku se nepovedlo. Zkuste to znovu.',
  PRINT_PREPARING: 'Portrét se právě připravuje k tisku. Zkuste to za pár minut.',
  ORDER_ON_HOLD: 'Objednávka je pozastavená (storno nebo vrácení peněz).',
  IMAGE_NOT_PRINTABLE: 'Tento obrázek není hotový portrét, tisknout ho nejde.',
  SAME_IMAGE: 'Objednávka už tenhle portrét má.',
  ORDERED_SOURCE_MISMATCH: 'U původního portrétu chybí údaje o generování, nahradit ho takhle nejde.',
  NOT_DEPLOYED_RPC: 'Tahle akce ještě není v databázi zapnutá (čeká na schválení).',
  DIRECTOR_SOURCE_CHANGED: 'Styl se mezitím změnil. Návrh je zastaralý, bot pošle nový.',
  DIRECTOR_EXPIRED: 'Návrh vypršel. Bot pošle nový.',
  EDIT_CONFLICT: 'Styl mezitím upravil někdo jiný. Načtěte stránku znovu.',
  AUDIENCE_TAKEN: 'Tohle publikum už styl má.',
  DIRECTOR_ALREADY_DECIDED: 'O návrhu už někdo rozhodl.',
  DIRECTOR_WORKFLOW_CHANGED: 'Generování se mezitím změnilo (model nebo funkce). Návrh je zastaralý.',
  DIRECTOR_COMPLETED_TEST_REQUIRED: 'Chybí dokončený test pro některou variantu. Nic se nezměnilo.',
  DIRECTOR_TEST_RECIPE_MISMATCH: 'Prompt se od testu změnil. Nic se nezměnilo.',
  LESSON_LENGTH_INVALID: 'Pravidlo musí mít 3 až 500 znaků.',
  LESSON_DUPLICATE: 'Tohle už Tužka umí.',
  LESSON_LIMIT_REACHED: 'Tužka už má 60 aktivních pravidel. Nějaké vypněte.',
  LESSON_NOT_FOUND: 'Pravidlo už neexistuje.',
  PUSH_BAD_ENDPOINT: 'Tenhle prohlížeč poslal neznámou adresu pro upozornění.',
  // doplněno 27. 12. podle kódů, které databáze u volaných funkcí opravdu vrací
  PGRST202: 'Tahle akce ještě není v databázi zapnutá (čeká na schválení).',
  ADDRESS_INCOMPLETE: 'Adresa není úplná. Doplňte ulici, město a PSČ.',
  ADDRESS_INVALID: 'Adresa nemá správný tvar. Zkontrolujte PSČ a zemi.',
  ADDRESS_UNCHANGED: 'Tahle adresa už u objednávky je.',
  ADDRESS_TODO_NOT_OPEN: 'Tuhle adresu už někdo vyřídil.',
  ORDER_RECIPIENT_NOT_FOUND: 'K objednávce nemáme adresu zákazníka.',
  ALREADY_AT_SUPPLIER: 'Objednávka už je u tiskárny, tady ji zrušit nejde.',
  ALREADY_CANCELLED: 'Objednávka už je zrušená.',
  ORDER_NOT_FOUND: 'Objednávka neexistuje.',
  ORDER_NOT_PAID: 'Objednávka není zaplacená.',
  ORDER_NOT_READY_FOR_FULFILMENT: 'Objednávka ještě není připravená k tisku.',
  ORDER_DATA_NOT_FOUND: 'Pro fakturu chybí údaje o objednávce ze Shopify.',
  BUYER_INVALID: 'Údaje odběratele nejsou v pořádku.',
  BUYER_NAME_REQUIRED: 'Doplňte jméno odběratele.',
  TEST_ORDER_NOT_PRODUCTION: 'Zkušební objednávka do výroby nejde.',
  BATCH_EMPTY: 'Várka je prázdná.',
  BATCH_EMPTY_ORDER: 'V objednávce není žádný portrét k tisku.',
  BATCH_ITEM_NOT_READY: 'Některý portrét ve várce ještě není připravený k tisku. Obnovte stránku.',
  BATCH_NOT_FORCEABLE: 'Některou objednávku teď do várky přidat nejde. Obnovte stránku a podívejte se na důvod.',
  BATCH_ORDER_NOT_QUEUED: 'Některá objednávka už ve frontě není. Obnovte stránku.',
  BATCH_TOO_LARGE: 'Várka je moc velká. Rozdělte ji.',
  SUPPLIER_MAIL_ALREADY_EXISTS: 'Mail tiskárně k téhle objednávce už existuje, znovu se neposílá.', // varka-balicek.js hledá „existuje“
  SUPPLIER_ZIP_PAUSED: 'Odesílání do tiskárny je teď pozastavené.',
  SUPPORT_MESSAGE_NOT_FOUND: 'Zpráva neexistuje.',
  SUPPORT_DRAFT_NOT_FOUND: 'Koncept už neexistuje. Obnovte zprávu.',
  SUPPORT_ATTACHMENTS_INVALID: 'Přílohu se nepodařilo připojit.',
  SUPPORT_ATTACHMENTS_TOO_LARGE: 'Přílohy jsou dohromady moc velké.',
  SUPPORT_ATTACHMENT_NOT_FOUND: 'Příloha se nenahrála. Přidejte ji znovu.',
  IMAGE_NOT_FOUND: 'Portrét už neexistuje.',
  TRACKING_NUMBER_MISSING: 'Chybí číslo zásilky.',
  MGE_EMPTY: 'Není vybraná žádná objednávka.',
  MGE_TOO_MANY: 'Najednou je to moc objednávek. Rozdělte je.',
  MGE_ROW_MISSING: 'Záznam už neexistuje. Obnovte stránku.',
  MGE_ID_MISSING: 'Doplňte číslo objednávky u tiskárny.',
  MGE_HAS_ORDER_USE_CANCEL: 'Objednávka už u tiskárny je. Použijte zrušení.',
  MGE_SEND_IN_PROGRESS_WAIT: 'Objednávka se právě odesílá do tiskárny. Počkejte chvíli.',
  CAPITAL_AMOUNT_INVALID: 'Částka musí být kladné číslo.',
  CAPITAL_DATE_INVALID: 'Datum nesmí být v budoucnosti.',
  CAPITAL_CHANGED: 'Záznam mezitím změnil někdo jiný. Načtěte stránku znovu.',
  CAPITAL_ENTRY_NOT_FOUND: 'Záznam už neexistuje nebo není váš.',
  CAPITAL_NAME_INVALID: 'Doplňte jméno.',
  CAPITAL_TITLE_INVALID: 'Doplňte, za co výdaj byl.',
  CAPITAL_NOTE_INVALID: 'Poznámka je moc dlouhá.',
  CAPITAL_KIND_INVALID: 'Vyberte druh záznamu.',
  CHAT_BAD_INPUT: 'Zprávu se nepodařilo odeslat. Zkraťte ji.',
  CHAT_FILE_MISSING: 'Soubor se nenahrál. Zkuste ho přidat znovu.',
  CHAT_PHOTO_INVALID: 'Fotku konverzace se nepodařilo uložit. Zkuste jinou.',
  FEEDBACK_EMPTY: 'Napište, co máme zlepšit.',
  FEEDBACK_NOT_FOUND: 'Záznam už neexistuje.',
  FEEDBACK_BAD_REF: 'Záznam už neexistuje.',
  FEEDBACK_FILE_MISSING: 'Soubor se nenahrál. Zkuste to znovu.',
  PROVOZ_CHANGED: 'Kalendář mezitím upravil někdo jiný. Načtěte stránku znovu.',
  PROVOZ_NOT_FOUND: 'Záznam už neexistuje.',
  QR_VIDEO_NOT_PENDING: 'Video už někdo vyřídil. Obnovte seznam.',
  QR_VIDEO_NOT_REJECTED: 'Video už není mezi zamítnutými. Obnovte seznam.',
  SYNC_NOT_FOUND: 'Záznam už neexistuje.',
  SYNC_NOT_RETRYABLE: 'Tohle už znovu poslat nejde.',
  THEME_RESTORE_RUNNING: 'Obnova už běží. Počkejte, až skončí.',
  THEME_SNAPSHOT_NOT_FOUND: 'Tahle záloha už neexistuje.',
  TASKS_CHANGED: 'Úkoly mezitím změnil někdo jiný.',
  TASKS_INVALID: 'Úkol se nepodařilo uložit. Zkraťte ho.',
  REQUESTS_FULL: 'Čeká moc žádostí. Napište Jakubovi napřímo.',
  REQUEST_NOT_FOUND: 'Žádost už neexistuje.',
  VARIANT_NOT_FOUND: 'Varianta stylu už neexistuje.',
  STYLE_NOT_FOUND: 'Styl už neexistuje.',
  DIRECTOR_VERSION_MISMATCH: 'Návrh se mezitím změnil. Načtěte stránku znovu.',
  WEB_PROPOSAL_BAD_CHOICE: 'Vyberte jednu z nabízených variant.',
  // výpadky (kódy níže vymýšlí rpc() a edge())
  OFFLINE: 'Nejde se spojit se serverem. Zkontrolujte připojení k internetu.',
  TIMEOUT: 'Server neodpověděl včas. Zkuste to za chvíli.',
  UNSURE: 'Spojení vypadlo během ukládání, takže nevíme, jestli se to provedlo. Obnovte stránku a podívejte se, než to zkusíte znovu.',
  SERVER_DOWN: 'Server teď neodpovídá. Zkuste to za chvíli.',
  57014: 'Server to nestihl spočítat včas. Zkuste to za chvíli.',
};
const NOT_READ = 'Údaje se nepodařilo načíst. Zkuste to za chvíli znovu.';
const UNKNOWN = 'Server to odmítl a neřekl proč. Obnovte stránku a zkuste to znovu. Když se to zopakuje, napište Jakubovi.';
const isCode = x => /^[A-Z][A-Z0-9_]{4,}$/.test(x);
// Texts written for people (signIn, Edge functions) pass through, a code we do not know never reaches the screen: it stays in e.code.
export class ApiError extends Error { constructor(code, read = false) { super(MESSAGES[code] || (isCode(code) || !code ? (read ? NOT_READ : UNKNOWN) : code)); this.code = code; if (isCode(code) && !MESSAGES[code]) console.warn('Neznámý kód serveru:', code); } }
const SIGNED_OUT = ['ADMIN_SIGN_IN_REQUIRED', 'ADMIN_MFA_REQUIRED', 'MFA_REQUIRED'];
// What the server (or the connection) answered → our code. P0001 = raised by our own functions: a code, or a Czech sentence.
function codeOf(error, status, read, late) {
  const m = String(error?.message || ''), pg = String(error?.code || '');
  if (late) return read ? 'TIMEOUT' : 'UNSURE';
  if (!status) return read ? 'OFFLINE' : 'UNSURE';
  if (pg === 'PGRST202' || /Could not find the function/.test(m)) return 'PGRST202';
  if (/^PGRST30/.test(pg) || /JWT/.test(m)) return 'ADMIN_SIGN_IN_REQUIRED';
  if (pg === '57014') return pg; // the 8 s limit; the database rolled everything back
  if (status >= 500 && !/^[0-9A-Z]{5}$/.test(pg)) return read ? 'SERVER_DOWN' : 'UNSURE'; // answered by the gateway, not by the database
  const c = m.match(/[A-Z][A-Z0-9]*_[A-Z0-9_]+/);
  if (c) return c[0];
  return pg === 'P0001' && /[ěščřžýáíéúůňťď]/i.test(m) ? m : 'DB_' + (pg || status);
}

// Reads may be asked again, writes never. What is not listed here counts as a write: after an outage the person is told
// that we do not know whether it was saved.
const READS = new Set(`access_requests address_todos attachment_links batch_today capital_entries capital_list chat_media chat_messages chat_reads chat_search chat_threads
  chat_unread country_orders customer_photos director_list feedback feedback_wall finance_shopify_payouts finance_summary_v2 finance_summary_v3 gls_board hori_tags image_find kukatko_cached
  mail_outbox_list mge_overview mge_ready mini_codes ops_failure_acks ops_failure_cases order_gallery order_invoice order_print_path order_recipient orders_fast orders_with_fulfilment pref_get
  profile_get provoz_kalendar push_key qr_video_stuck qr_videos session session_references sessions shopify_sync_problems style_bot_list style_recent styles supplier_mails
  supplier_tracking_review support_attachments support_get support_list support_order_notes support_severity_stats team_payouts team_tasks_get theme_backups tuzka_lessons urgent_list urgent_mails wall
  web_proposals whoami`.split(/\s+/).map(n => 'admin_' + n));
const wait = t => new Promise(r => setTimeout(r, t));
// Nothing left the page (library not loaded, sign-in could not be refreshed): a write may safely be tried again and says so.
const unsent = read => (read ? new ApiError('OFFLINE') : Object.assign(new ApiError('OFFLINE'), { message: 'Spojení se serverem teď nejde, takže se nic neodeslalo. Zkuste to za chvíli znovu.' }));
// The database gives up after 8 s, so an answer later than this is lost, not slow. Without the limit the page hung on „Načítám“.
// The limit covers the whole way: abort() alone does not stop the library while it waits for a new sign-in token.
async function send(name, args, read) {
  const ac = new AbortController(); let late = false, t;
  const limit = new Promise(ok => { t = setTimeout(() => { late = true; ac.abort(); ok({ error: {}, status: 0 }); }, read ? 25_000 : 45_000); });
  try {
    const r = await Promise.race([sb().then(c => c.rpc(name, args).abortSignal(ac.signal), () => { throw unsent(read); }), limit]);
    if (!r.error) return { data: r.data };
    if (!read && !r.status && !sent.has(ac.signal)) throw unsent(read);
    return { code: codeOf(r.error, r.status, read, late) };
  } finally { clearTimeout(t); }
}
let reauthAt = 0;
const gate = () => { if (now() - reauthAt > 3_000) { reauthAt = now(); dispatchEvent(new CustomEvent('nk:reauth')); } }; // ten calls fail together, one check is enough
const lost = e => !e.status || e.status >= 500; // no answer, or not from the sign-in service: the password (or the saved sign-in) may well be right
async function current(read = true) { // the session for calls outside supabase-js
  let t, r;
  try { r = await Promise.race([sb().then(c => c.auth.getSession()), new Promise((_, no) => { t = setTimeout(no, 25_000); })]); } catch { throw unsent(read); } finally { clearTimeout(t); }
  if (r.data.session) return r.data.session;
  if (r.error && lost(r.error)) throw unsent(read); // still signed in, only the token could not be refreshed
  gate(); throw new ApiError('ADMIN_SIGN_IN_REQUIRED');
}
async function ask1(name, args, read) {
  let r = await send(name, args, read);
  if (r.code === 'OFFLINE') { await wait(800); r = await send(name, args, read); } // phone just woke up: one more try, reads only
  if (!r.code) return r.data;
  if (r.code === 'DB_42501' && !signedIn()) r.code = 'ADMIN_SIGN_IN_REQUIRED'; // signed out in another tab: the call went out without a person
  if (SIGNED_OUT.includes(r.code)) gate();
  throw new ApiError(r.code, read);
}
// The same read asked twice at once (Dnes + menu, two parts of one screen) goes out once. Any write in between makes the key
// different, so nobody gets an answer from before the write.
const flying = new Map(); let writes = 0;
function rpc(name, args = {}) {
  if (!READS.has(name)) { writes++; return ask1(name, args, false).finally(() => { writes++; }); }
  const k = `${writes} ${name} ${JSON.stringify(args)}`;
  if (!flying.has(k)) flying.set(k, ask1(name, args, true).finally(() => flying.delete(k)));
  return flying.get(k);
}
// Edge functions: same rules. errs = texts for the codes of that one function.
async function edge(name, body, { errs = {}, missing = 'Tahle funkce ještě není nasazená na serveru.', read = false, headers = {}, ms = 150_000 } = {}) {
  if (!read) writes++;
  const s = await current(read);
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  let r, d;
  try {
    r = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, ...headers }, body: body instanceof Blob ? body : JSON.stringify(body), signal: ac.signal });
    d = await r.json().catch(e => { if (ac.signal.aborted) throw e; return null; });
  } catch { throw new ApiError(read ? (ac.signal.aborted ? 'TIMEOUT' : 'OFFLINE') : 'UNSURE'); }
  finally { clearTimeout(t); }
  if (r.status === 404 && !(d?.error || d?.reason)) throw new Error(missing);
  return { ok: r.ok, status: r.status, d, fail: () => { const c = d?.error || d?.reason; const e = new ApiError(typeof c === 'string' && c ? c : read ? 'SERVER_DOWN' : r.status >= 500 ? 'UNSURE' : 'HTTP_' + r.status);
    e.message = (errs[c] || e.message) + (typeof d?.detail === 'string' && d.detail ? ' ' + d.detail : ''); return e; } };
}

export async function session() {
  if (!signedIn()) return { step: 'login' };
  const c = await sb();
  const { data: { session }, error: off } = await c.auth.getSession();
  if (!session) { if (off && lost(off)) throw new ApiError('OFFLINE'); return { step: 'login' }; } // no connection is not a sign-out
  const { data: aal, error } = await c.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) { if (lost(error)) throw new ApiError('OFFLINE'); return { step: 'login' }; }
  if (aal.currentLevel !== 'aal2') return { step: aal.nextLevel === 'aal2' ? 'challenge' : 'enroll' };
  const who = await rpc('admin_whoami');
  return who?.member ? { step: 'ok', who: { email: who.email, role: who.role } } : { step: 'denied', who };
}
let signIns = 0;
export async function signIn(email, password) {
  signIns++; reauthAt = 0; // a new sign-in that fails right away must show the gate too
  const { error } = await (await sb()).auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new ApiError(lost(error) ? 'OFFLINE' : error.status === 429 ? 'Příliš mnoho pokusů. Počkejte minutu.' : 'Nesprávný e-mail nebo heslo. Nemáte účet? Klepněte na Vytvořit účet.');
}
export async function verifyTotp(code) {
  const c = await sb();
  const { data: f } = await c.auth.mfa.listFactors();
  const factor = (f?.totp || []).find(x => x.status === 'verified');
  if (!factor) throw new ApiError('Ověřovací aplikace není nastavená.');
  const { error } = await c.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) throw new ApiError(lost(error) ? 'OFFLINE' : 'Kód nesedí. Zkuste aktuální kód z aplikace.');
}
// false = signed out only on this device, the server does not know. The library keeps the session when the server does not answer
// (scope 'local' asks the server too), so then it is removed here.
export async function signOut() {
  const n = signIns, p = sb().then(c => c.auth.signOut()), drop = () => { try { for (const x of ['', '-code-verifier', '-user']) localStorage.removeItem(KEY + x); } catch { /* storage is off */ } };
  const r = await Promise.race([p.catch(error => ({ error })), wait(6_000).then(() => ({ error: 'late' }))]);
  if (!r.error) return true;
  drop(); p.catch(() => {}).then(() => { if (signIns === n) drop(); }); // a token refresh still on its way would write the session back
  return false;
}
addEventListener('nk:signout', () => { dropItems(); itemsLast = null; itemsLastAt = 0; signedCache.clear(); flying.clear(); writes++; }); // nothing stays for the next person
export async function userId() { const { data: { session } } = await (await sb()).auth.getSession(); return session?.user?.id || null; }

export const styles = () => rpc('admin_styles');
export const countryOrders = () => rpc('admin_country_orders'); // { "#1681": "SK" } objednávky mimo CZ (vlajka u čísla)
export const styleRecent = days => rpc('admin_style_recent', { p_days: days });

// ---------- production + support, built from the current admin's RPCs ----------
const DAY = 864e5, now = () => Date.now(), ms = t => (t ? new Date(t).getTime() : 0);
const pragueDay = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
let itemsP = null, itemsAt = 0, itemsLast = null, itemsLastAt = 0, itemsFrom = 0, itemsEpoch = 0;
// After every write the list is asked for again, and an answer that was already on its way (from before the write) is thrown away:
// a portrait just approved must not come back into the queue.
const dropItems = () => { itemsP = null; itemsEpoch++; };
// admin_orders_fast = the same rows and fields as admin_orders_with_fulfilment (compared on 27. 12., they
// match), only faster. If it is missing or fails, the old one takes over for a while. Reads only, so asking twice is safe.
let slowUntil = 0;
async function fetchItems() {
  const args = { p_filter: 'live' };
  if (now() > slowUntil) {
    try { const r = await rpc('admin_orders_fast', args); if (Array.isArray(r)) return inOrder(r); }
    catch (e) { if (SIGNED_OUT.includes(e.code) || /^(ADMIN_ACCESS_REQUIRED|OFFLINE|TIMEOUT|SERVER_DOWN)$/.test(e.code)) throw e; } // the old function would answer the same
    slowUntil = now() + 5 * 60_000; console.warn('admin_orders_fast nejde, 5 minut se čte pomalejší cestou.');
  }
  const r = await rpc('admin_orders_with_fulfilment', args);
  return inOrder(Array.isArray(r) ? r : []);
}
// Portraits of one order share the same time and the database returns them in any order, so they swapped places between loads. Newest
// first, inside an order by portrait code.
const inOrder = r => r.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : (a.code || 0) - (b.code || 0)));
async function loadItems(n) {
  const e = itemsEpoch, from = now(), r = await fetchItems();
  if (e !== itemsEpoch && n < 2) return itemsP || startItems(n + 1); // someone wrote meanwhile
  if (e === itemsEpoch && from >= itemsFrom) { itemsLast = r; itemsFrom = from; itemsLastAt = now(); }
  return r;
}
function startItems(n = 0) {
  const p = loadItems(n);
  itemsP = p; itemsAt = now();
  p.catch(() => { if (itemsP === p) itemsP = null; }); // only its own: an old failure must not cancel a newer load
  return p;
}
// every live (non-test) portrait with its production state; one call feeds Dnes, Objednávky and Várka.
// Stale-while-revalidate: after 20 s the next caller gets the last good list at once (if under 5 min old) and a fresh one
// loads in the background; after a write (dropItems) or with force the caller waits for fresh data (force: at most 3 s old).
export function items(force = false) {
  if (itemsP && now() - (force ? Math.max(itemsAt, itemsLastAt) : itemsAt) <= (force ? 3_000 : 20_000)) return itemsP;
  const wasCleared = !itemsP, p = startItems();
  if (!force && !wasCleared && itemsLast && now() - itemsLastAt < 300_000) { p.then(() => dispatchEvent(new CustomEvent('nk:items-fresh')), () => {}); return Promise.resolve(itemsLast); }
  return p;
}
const paid = i => i.payment === 'paid' && i.test === false;
const nameOf = i => i.order_name || '#' + i.shopify_order_id;

function group(list) {
  const by = new Map();
  for (const i of list) { const k = String(i.shopify_order_id); if (!by.has(k)) by.set(k, []); by.get(k).push(i); }
  return by;
}
export async function orders() {
  const out = [];
  for (const [id, its] of group(await items())) {
    const stavy = [...new Set(its.map(i => i.production))], open = stavy.some(s => s !== 'fulfilled' && s !== 'cancelled');
    const at = Math.min(...its.map(i => ms(i.at)));
    const stary = !open && now() - Math.max(...its.map(i => ms(i.dispatched_at) || ms(i.at))) > 4 * DAY; // shown only when searching
    out.push({ id, stary, cislo: nameOf(its[0]), vytvoreno: new Date(at).toISOString(), polozek: its.length, stavy, platby: [...new Set(its.map(i => i.payment))],
      hold: its.some(i => i.hold), duvod: its.find(i => i.hold)?.hold || its.find(i => i.qc_notes)?.qc_notes || null, s_gls: its.filter(i => i.tracking).length,
      predano: null, zmeneno: null, uprava: its.some(i => (i.edit_note || '').trim()), zeme: null, jmeno: its[0].customer_name || null, email: its[0].buyer_email || its.find(i => i.email)?.email || null, emaily: [...new Set(its.flatMap(i => [i.buyer_email, i.email]).filter(Boolean))].join(' '), telefon: its[0].phone || null,
      nahledy: its.map(i => ({ item: i.id, thumb: i.thumb || null, file: !!i.has_file, styl: i.style || '' })) });
  }
  return out;
}
export async function order(id) {
  const key = String(id).replace(/[^0-9]/g, '');
  // Shopify order ids (13 digits, the usual route) let the side calls start together with the item list.
  const nenacteno = [], soft = (co, p, jinak) => p.catch(() => { nenacteno.push(co); return jinak; }); // empty ≠ not loaded: the screen can say which part is missing
  const early = key.length > 8 ? [soft('shopify', rpc('admin_shopify_sync_problems'), []), soft('adresa', rpc('admin_order_recipient', { p_order: key }), null)] : null;
  const all = await items();
  let its = all.filter(i => String(i.shopify_order_id) === key);
  if (!its.length) its = all.filter(i => (i.order_name || '').replace(/[^0-9]/g, '') === key);
  if (!its.length) return { objednavka: null, polozky: [], historie: [], shopify_sync: [], zpravy: [] };
  const sid = String(its[0].shopify_order_id), name = nameOf(its[0]);
  const side = early && sid === key ? early : [soft('shopify', rpc('admin_shopify_sync_problems'), []), soft('adresa', rpc('admin_order_recipient', { p_order: sid }), null)];
  const [sync, sup, adr] = await Promise.all([side[0], soft('zprávy', rpc('admin_support_list', { p_filter: 'all', p_q: name }), { rows: [] }), side[1]]);
  return {
    nenacteno, // 'adresa' | 'zprávy' | 'shopify'
    objednavka: { cislo: name, shopify_id: sid, jmeno: adr?.name || its[0].customer_name, mesto: adr?.city || null, zeme: adr?.country_code || null, doprava: adr?.shipping_method || null, poznamka_zakaznika: adr?.customer_note || null, vytvoreno: its[0].at, email: adr?.email || its[0].buyer_email || its[0].email || null, email_galerie: its[0].email || null, relace: [...new Set(its.map(i => i.session).filter(Boolean))], adresa: adr },
    polozky: its.map(i => ({ item: i.id, stav: i.production, qc: i.qc, platba: i.payment, hold: !!i.hold, duvod: i.hold || i.qc_notes || null, pozadavek_na_upravu: i.edit_note || null,
      kod: i.code || null, material: i.material, rozmer_cm: i.size, original_px: null, revize: i.revision, tiskovy_soubor: !!i.has_file, predano_tiskarne: i.dispatched_at || null, gls: i.tracking || null, vytvoreno: i.at, styl: i.style, thumb: i.thumb })),
    historie: [],
    shopify_sync: (sync || []).filter(s => String(s.shopify_order) === sid).map(s => ({ akce: s.action, stav: s.status, chyba: s.last_error, kdy: s.updated_at })),
    zpravy: (sup?.rows || []).filter(r => r.src === 'support' && String(r.order_id) === sid).map(r => ({ id: r.id, kdy: r.at, smer: r.direction, predmet: r.subject, stav: r.status })),
  };
}
export async function overview() {
  const [all, sup, review, sync] = await Promise.all([items(true), rpc('admin_support_list', { p_filter: 'in' }), rpc('admin_supplier_tracking_review').catch(() => null), rpc('admin_shopify_sync_problems').catch(() => null)]);
  const live = all.filter(paid), vyroba = {}, qcDays = {};
  for (const i of live) vyroba[i.production] = (vyroba[i.production] || 0) + 1;
  const qc = live.filter(i => i.production === 'awaiting_qc');
  for (const i of qc) { const d = pragueDay(i.at); qcDays[d] = (qcDays[d] || 0) + 1; }
  const noGls = live.filter(i => i.production === 'submitted' && !i.tracking), noGlsOrders = group(noGls);
  const zaseknute = [];
  for (const [id, its] of group(live.filter(i => i.production === 'blocked' || i.production === 'ready_to_print'))) {
    const byKey = {}; for (const i of its) { const k = i.production + '|' + (i.hold || i.qc_notes || ''); (byKey[k] ||= []).push(i); }
    for (const g of Object.values(byKey)) zaseknute.push({ id, cislo: nameOf(g[0]), stav: g[0].production, qc: g[0].qc, duvod: g[0].hold || g[0].qc_notes || null, od: g[0].at, n: g.length });
  }
  const c = sup?.counts || {}, today = pragueDay(now()), yday = pragueDay(now() - DAY);
  const ordersOn = d => new Set(live.filter(i => pragueDay(i.at) === d).map(i => i.shopify_order_id)).size;
  const draftsOpen = (sup?.rows || []).filter(r => r.draft_status === 'pending');
  return {
    at: new Date().toISOString(), vyroba,
    qc_nejstarsi: qc.length ? new Date(Math.min(...qc.map(i => ms(i.at)))).toISOString() : null,
    qc_po_dnech: Object.entries(qcDays).sort().map(([den, n]) => ({ den, n })),
    zaseknute,
    bez_gls: { polozek: noGls.length, objednavek: noGlsOrders.size, nejstarsi: noGls.length ? new Date(Math.min(...noGls.map(i => ms(i.at)))).toISOString() : null,
      starsi_5_dni: [...noGlsOrders.values()].filter(its => now() - Math.min(...its.map(i => ms(i.at))) > 7 * DAY).length },
    holdy: new Set(live.filter(i => i.hold).map(i => i.shopify_order_id)).size,
    refundy: [...group(live.filter(i => i.hold === 'REFUND_REVIEW_REQUIRED' || i.hold === 'ORDER_CANCELLED'))].map(([id, its]) => ({ id, cislo: nameOf(its[0]), n: its.length, storno: its.some(i => i.hold === 'ORDER_CANCELLED'), od: its[0].at })),
    gls_k_parovani: review ? review.length : null, shopify_sync_chyby: sync ? sync.filter(s => s.status === 'failed').length : null, // null = not loaded, never a false zero
    posledni_predani: null, posledni_gls: null,
    podpora: { awaiting_approval: c.awaiting || 0, needs_review: c.needs_review || 0, new: c.new || 0 },
    koncepty: draftsOpen.map(r => ({ id: r.id, predmet: r.subject, stav: r.draft_status, od: r.at, objednavka: r.order_name })),
    dnes: { objednavek: ordersOn(today), objednavek_vcera: ordersOn(yday), portretu: null, portretu_vcera: null, gen_24h: null },
    aktivita: [],
    approx: true, // fields the current admin's RPCs do not expose are null; the screens say so
  };
}
export async function inbox() {
  const r = await rpc('admin_support_list', { p_filter: 'in' });
  // An approved reply that is being sent counts as answered right away; if sending fails, the draft turns
  // failed/needs_review and the message is back among the open ones (Jakub 8. 12.).
  const sending = x => x.status === 'awaiting_approval' && ['approved', 'sending'].includes(x.draft_status);
  return (r?.rows || []).filter(x => x.src === 'support').map(x => ({ id: x.id, kdy: x.at, predmet: x.subject, uryvek: x.snippet, stav: sending(x) ? 'answered' : x.status, odesila: sending(x), objednavka: x.order_name, email: (x.email || '').toLowerCase() || null, session: x.session_id || null,
    od: x.name || (x.email || '').split('@')[0], tema: x.topic || null, nalada: x.mood || null, reference: !!x.reference, citace: x.quote || null, svoleni: x.consent || null, zavaznost: x.severity || null, zavaznostProc: x.severity_reason || null, zavaznostKdo: x.severity_by || null, resi: x.handler || null, resiProc: x.handler_why || null, koncept: x.draft_status ? { stav: x.draft_status, kategorie: null, jistota: null, auto: false, akce: x.actions ? Array(x.actions).fill('akce') : [] } : null }));
}
export async function message(id) {
  const [r, prilohy] = await Promise.all([rpc('admin_support_get', { p_id: id }), supportFiles(id).catch(() => null)]), m = r.message, d = r.draft;
  // Files already saved on the draft (e.g. an earlier send attempt failed after saving them): the composer starts with them.
  const saved = d && Array.isArray(d.attachments) ? await Promise.all(d.attachments.filter(x => x?.path).map(async x => ({ path: x.path, filename: x.filename || x.path.split('/').pop(), mime: x.mime || '', url: await signed(x.path, 'support-attachments').catch(() => '') }))) : [];
  return { id: m.id, predmet: m.subject, kdy: m.received_at, stav: m.status, objednavka: m.shopify_order_name, od: m.from_name || (m.from_email || '').split('@')[0], email: m.from_email, sparovano: m.match_kind,
    text_zakaznika: m.body_text, prilohy: prilohy || [], prilohy_chyba: !prilohy, // the files did not load ≠ there are none
    koncepty: d ? [{ id: d.id, stav: d.status, kategorie: d.category, jistota: d.confidence, uvaha: d.reasoning, tuzka: d.tuzka || null, predmet: d.subject, text: d.body_text, upraveno_clovekem: d.edited, auto: d.auto, prilohy_odpovedi: saved.length, soubory_odpovedi: saved,
      vytvoreno: d.created_at, odeslano: d.sent_at, schvalil: (d.approved_by || '').split('@')[0],
      akce: (r.actions || []).map(a => ({ id: a.id, druh: a.kind, stav: a.status, parametry: a.params, chyba: a.error_code })) }] : [],
    vlakno: (r.thread || []).map(t => ({ id: t.id, kdy: t.at, smer: t.direction, predmet: t.subject, stav: '' })) };
}

// ---------- writes (same RPCs and rules as the current admin) ----------
export const CAN_WRITE = true;
export const qcDecide = (item, revision, action, note = '') => rpc('admin_order_qc', { p_item: item, p_revision: revision, p_action: action, p_note: note }).finally(() => { dropItems(); });
export const queueSupplierZip = (item, revision) => rpc('admin_mail_queue_supplier_zip', { p_item: item, p_revision: revision }).finally(() => { dropItems(); });
export const refundResolve = (order, outcome) => rpc('admin_order_refund_resolve', { p_order: String(order), p_outcome: outcome }).finally(() => { dropItems(); });
export const supportCompose = (id, subject, body) => rpc('admin_support_compose', { p_message_id: id, p_subject: subject, p_body: body });
// Tužka writes the text of a new message; the person edits it and sends it with the usual approval.
export async function tuzkaDraft(id, subject, hint) {
  const ask = `Napiš novou zprávu zákazníkovi do vlákna podpory k zprávě ${id} (předmět: ${subject}). Nejdřív si zprávu přečti nástrojem zprava a podívej se na objednávku.`
    + (hint ? ` Co má zpráva říct: ${hint}.` : ' Podle situace navrhni, co zákazníkovi napsat.')
    + ' Odpověz POUZE hotovým textem e-mailu od oslovení po podpis, bez jakéhokoli komentáře, nadpisu nebo návrhu kroku.';
  const r = await askServer([{ role: 'user', content: ask }]);
  return String(r?.text || '').trim();
}
export const supportSeverity = (ids, p) => rpc('admin_support_severity_set', { p_message_ids: ids, p_severity: p });
export const supportSeverityStats = days => rpc('admin_support_severity_stats', { p_days: days });
export const supportSetStatus = (id, status) => rpc('admin_support_set_status', { p_message_id: id, p_status: status });
export const supportApprove = (draftId, subject, body, actionIds = []) => rpc('admin_support_approve', { p_draft_id: draftId, p_subject: subject, p_body: body, p_actions: actionIds });
// Steps Tužka can propose. Each maps to one guarded RPC; the database re-checks state, locks and revision.
const STEP = {
  qc_approve: p => ['admin_order_qc', { p_item: p.polozka, p_revision: p.revize, p_action: 'approve', p_note: '' }],
  qc_reject: p => ['admin_order_qc', { p_item: p.polozka, p_revision: p.revize, p_action: 'reject', p_note: p.duvod || '' }],
  support_approve: p => ['admin_support_approve', { p_draft_id: p.koncept, p_subject: p.predmet, p_body: p.text, p_actions: [] }],
  poslat_zpet: p => ['admin_order_send_back', { p_item: p.polozka, p_revision: p.revize, p_note: p.duvod || '' }],
  uvolnit_hold: p => ['admin_supplier_release_hold', { p_order: p.objednavka_id }],
  zastavit_auto: p => ['admin_auto_dispatch_stop', { p_order: p.objednavka_id }],
  gls_priradit: p => ['admin_supplier_tracking_resolve', { p_line: p.gls_radek, p_order_name: p.cislo_cil || null }],
  zmena_velikosti: p => ['admin_order_change_size', { p_item: p.polozka, p_revision: p.revize, p_size: p.velikost, p_note: 'Tužka: ' + (p.popis || '') }],
  mail_vyresit: p => ['admin_mail_outbox_resolve', { p_id: p.mail, p_action: p.akce, p_confirmation: p.potvrzeni || null }],
  // U odeslané objednávky: čekající (portrety = kódy) nebo nové portréty z galerie dostanou vlastní číslo. Do tisku nic neposílá.
  nova_objednavka: p => ['admin_order_followup', { p_order: p.cislo, p_codes: (p.portrety || []).map(Number), p_new: (p.nove || []).map(x => ({ image: x.obrazek, size: x.velikost })), p_note: p.popis || null }],
  naucit: p => ['admin_tuzka_lesson_add', { p_text: p.text, p_source: 'chat' }],
};
// Team notes about an order (private.support_order_notes), shown above the conversation in Inbox.
export const orderNotes = () => rpc('admin_support_order_notes');
// What the team taught Tužka (private.tuzka_lessons). Tužka reads the active ones before every answer and every draft.
export const tuzkaLessons = () => rpc('admin_tuzka_lessons', { p_all: true });
export const tuzkaLessonAdd = text => rpc('admin_tuzka_lesson_add', { p_text: text, p_source: 'atelier' });
export const tuzkaLessonSet = (id, on) => rpc('admin_tuzka_lesson_set_active', { p_id: id, p_active: on });
export async function runStep(p) {
  if (p?.typ === 'nahradit_prilohou') {
    const url = await signed(p.priloha_path, 'support-attachments'); if (!url) throw new Error('Přílohu se nepodařilo otevřít.');
    const dim = await new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res([2, 3]); im.src = url; });
    return attachmentToOrder({ attachment: p.priloha, url, order: p.objednavka_id, mode: 'replace', item: p.polozka, revision: p.revize, orient: dim[0] > dim[1] ? 'landscape' : 'portrait', pos: 0.5, note: p.komentar || '' });
  }
  if (p?.typ === 'vymenit_portret') return swapImage(p.polozka, p.revize, p.obrazek, p.komentar || '');
  if (p?.typ === 'zmena_adresy') { 
    let r;
    try { r = await changeAddress(p.cislo, p.adresa, 'Tužka: ' + (p.popis || '')); }
    catch (e) { if (e.code !== 'ADDRESS_UNCHANGED') throw e; p.zbyva = (await shipState(p.cislo.replace('#', ''))).zmena_adresy_zbyva; return { ok: true, beze_zmeny: true }; } // already saved earlier: nothing to write, the mail may go
    p.zbyva = r?.zbyva || [];
    if (r?.shopify?.status !== 'done') throw new Error('Adresa je zapsaná u nás, ale v Shopify ne: ' + (r?.shopify?.error || 'neznámá chyba'));
    return r;
  }
  const f = STEP[p?.typ]; if (!f) throw new Error('Neznámý krok.');
  const [name, args] = f(p);
  try { return await rpc(name, args); }
  catch (e) {
    // Created earlier (elsewhere) and only one portrait asked for: nothing left to do, the mail may go. With more the call is atomic, so the others were not created.
    if (p.typ === 'nova_objednavka' && e.code === 'FOLLOWUP_ALREADY_EXISTS' && (p.portrety || []).length + (p.nove || []).length === 1) return { ok: true, beze_zmeny: true };
    throw e; }
  finally { dropItems(); }
}

// Signed URLs for private files (print files, previews). Requests made in the same tick are signed together
// (one createSignedUrls call per 100 paths, like the old admin), valid 1 h, cached 55 min.
const signedCache = new Map(), signWait = new Map();
let signTimer = null;
export function forget(path, bucket = 'previews') { signedCache.delete(bucket + ':' + path); }
export function signed(path, bucket = 'previews') {
  if (!path) return Promise.resolve(null);
  const k = bucket + ':' + path, hit = signedCache.get(k);
  if (hit && hit.exp > now()) return Promise.resolve(hit.url);
  return new Promise(res => {
    if (!signWait.has(k)) signWait.set(k, { bucket, path, waiters: [] });
    signWait.get(k).waiters.push(res);
    clearTimeout(signTimer); signTimer = setTimeout(signFlush, 20);
  });
}
async function signFlush() {
  const batch = [...signWait.values()]; signWait.clear();
  const by = {}, jobs = [];
  for (const b of batch) (by[b.bucket] ||= []).push(b);
  for (const [bucket, list] of Object.entries(by)) for (let i = 0; i < list.length; i += 100) jobs.push([bucket, list.slice(i, i + 100)]);
  await Promise.all(jobs.map(async ([bucket, chunk]) => {
    let data = null;
    try { data = (await (await sb()).storage.from(bucket).createSignedUrls(chunk.map(x => x.path), 3600)).data; } catch { /* waiters get null below and the screen asks again */ }
    chunk.forEach((x, n) => {
      const url = data?.[n]?.signedUrl || null;
      if (url) signedCache.set(bucket + ':' + x.path, { url, exp: now() + 3_300_000 });
      x.waiters.forEach(w => w(url));
    });
  }));
}
// Inbox files: customers' attachments (copied from info@ every 3 min) and images we attach to a reply.
export async function supportFiles(messageId) {
  const rows = await rpc('admin_support_attachments', { p_message_id: messageId }); if (!rows?.length) return []; // most messages have none
  const [links, urls] = await Promise.all([rpc('admin_attachment_links', { p_message_id: messageId }).catch(() => null), Promise.all(rows.map(a => signed(a.path, 'support-attachments')))]);
  return rows.map((a, i) => ({ ...a, portret: links?.[a.id] || null, url: urls[i] }));
}
// Screenshot from the customer → which of their portraits it shows (kept for Tužka and the Inbox).
export async function attachmentLink(attachment, image) {
  return rpc('admin_attachment_link', { p_attachment: attachment, p_image: image });
}
const uploadErr = e => { const m = String(e?.message || ''); return /size|large|413/i.test(m) ? 'Soubor je na nahrání moc velký.' : /mime|type/i.test(m) ? 'Tenhle druh souboru nahrát nejde.' : /fetch|network|load failed/i.test(m) ? 'Nahrání se nepovedlo, vypadlo spojení. Zkuste to znovu.' : 'Nahrání se nepovedlo. Zkuste to znovu.'; };
export async function supportUpload(draftId, file) {
  if (file.size > 10_000_000) throw new Error('Soubor je větší než 10 MB.');
  const safe = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80) || 'priloha';
  const path = `out/${draftId}/${Date.now()}-${safe}`, mime = file.type || 'application/octet-stream';
  const { error } = await (await sb()).storage.from('support-attachments').upload(path, file, { contentType: mime });
  if (error) throw new Error(uploadErr(error));
  return { path, filename: file.name, mime, url: await signed(path, 'support-attachments') };
}
export const supportDraftFiles = (draftId, files) => rpc('admin_support_draft_attachments', { p_draft_id: draftId, p_files: files.map(({ path, filename, mime }) => ({ path, filename, mime })) });
// Delivery address change: DB + Shopify in one call (Edge atelier-address, the caller's session decides access).
export async function changeAddress(order, address, note = '') {
  try { const r = await edge('atelier-address', { order, address, note }, { errs: ADDR_ERR }); if (!r.ok) throw r.fail(); return r.d; }
  finally { dropItems(); }
}
// Where the order really is (before print / at the printer / with the carrier) and what an address change leaves undone.
export const shipState = async order => { const r = await rpc('admin_order_recipient', { p_order: String(order) }); if (!r?.stav_zasilek) throw new Error('Stav zásilek chybí.'); return r.stav_zasilek; };
export const addressTodos = () => rpc('admin_address_todos');
export const addressTodoDone = (id, result) => rpc('admin_address_todo_done', { p_id: id, p_result: result });
const ADDR_ERR = { ADDRESS_INCOMPLETE: 'Chybí jméno, ulice, město, PSČ nebo kód země (CZ/SK).', ADDRESS_UNCHANGED: 'Adresa je stejná jako dosud.', ORDER_RECIPIENT_NOT_FOUND: 'K objednávce nemám uloženou adresu.' };
// Delete a customer's photo with an ID card / sensitive data (VOP 8.10): original + small copy, Edge atelier-photo-remove.
export async function removePhoto(photoId, reason = 'doklad') {
  const r = await edge('atelier-photo-remove', { photo_id: photoId, reason }, { errs: PHOTO_ERR });
  if (!r.ok) throw r.fail();
  return r.d;
}
const PHOTO_ERR = { PHOTO_ALREADY_REMOVED: 'Fotka už je smazaná.', PHOTO_NOT_FOUND: 'Fotku jsem nenašel.', PHOTO_REMOVE_RATE_LIMIT: 'Moc mazání za hodinu (limit 100).' };
// Manual order cancel: DB (hold, items cancelled, queued KvikTisk mails cancelled) + Shopify orderCancel, Edge atelier-cancel.
export async function cancelOrder({ order, reason, note, refund }) {
  try { const r = await edge('atelier-cancel', { order, reason, note, refund }); if (!r.ok) throw r.fail(); return r.d; }
  finally { dropItems(); }
}
// Faktura: read (seller, order data from the paid webhook, issued invoice) and issue/update (next number of the year).
export const invoice = order => rpc('admin_order_invoice', { p_order: String(order) });
export const invoiceIssue = (order, buyer) => rpc('admin_order_invoice_issue', { p_order: String(order), p_buyer: buyer });
// Mails sent to KvikTisk before 19. 12. (history in the order detail, read only).
export const supplierMails = order => rpc('admin_supplier_mails', { p_order: order });
export async function printUrl(item, fresh = false) { const p = await rpc('admin_order_print_path', { p_item: item }); if (p && fresh) forget(p, 'print-files'); return p ? signed(p, 'print-files') : null; }

// Tužka: the conversation runs server-side (Edge function atelier-tuzka, Claude with the team's API credits).
// The server only reads; it returns proposals that the person executes here with the same guarded RPCs.
const TUZKA_ERR = {
  TUZKA_KEY_MISSING: 'Tužka ještě nemá API klíč. Vložte ANTHROPIC_API_KEY do Supabase (Edge Functions, Secrets).',
  TUZKA_KEY_INVALID: 'API klíč Tužky je neplatný. Zkontrolujte ANTHROPIC_API_KEY v Supabase.',
  TUZKA_CREDITS_EMPTY: 'Došly měsíční API kredity. Tužka se vrátí s dalším měsícem, nebo kredity dokupte v Console.',
  TUZKA_RATE_LIMITED: 'Moc dotazů najednou, zkuste to za chvíli.',
  TUZKA_MODEL_FAILED: 'Model teď neodpověděl, zkuste to znovu.',
  NOT_DEPLOYED: 'Rozhovor ještě není nasazený na serveru.',
};
export async function askServer(messages, mode) {
  const r = await edge('atelier-tuzka', mode ? { messages, mode } : { messages }, { errs: TUZKA_ERR, missing: TUZKA_ERR.NOT_DEPLOYED, read: true, ms: 400_000 }); // read: the server only proposes, nothing is written
  if (!r.ok) throw Object.assign(r.fail(), r.d?.error ? {} : { message: 'Tužka teď neodpověděla. Zkuste to znovu.' });
  return r.d || {}; // { text, looked[], proposals[], usage }
}
export const ask = null;
// Status of a creative batch Tužka started (n8n reads its own table; no AI, no cost). CORS on n8n allows admin.pustay.cz only.
const KREATIVY_URL = 'https://n8n.pustay.cz/webhook/nsl-tondovy-kreativy-k7v2m9qx4t';
export async function kreativyStav(plan_id) {
  const session = await current();
  const r = await fetch(KREATIVY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ akce: 'stav', plan_id }) }).catch(() => { throw new ApiError('OFFLINE'); });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false) throw new Error(d.chyba || 'Stav várky nejde načíst (' + r.status + ').');
  return d; // { stav: bezi|hotovo|chyba|zaseklo, pocet, hotovo_ks, vyrazeno_ks, cena_kc, slozka, slozka_url, balicky[{nn, motiv, styl, odkazy}], poznamka }
}

// Návrhář stylů (style bot): proposals with their test results; decisions through the Style Director RPC (owner + MFA).
export async function styleBotList() {
  try { return await rpc('admin_style_bot_list'); }
  catch (e) { if (/PGRST202|Could not find the function|NOT_DEPLOYED/.test(String(e?.message) + e?.code)) return rpc('admin_director_list'); throw e; }
}
export const directorDecide = (id, fingerprint, approve) => rpc('admin_director_decide', { p_id: id, p_fingerprint: fingerprint, p_approve: approve });
// Styly editor: same guarded RPCs as the current admin (role editor). Card images go to the public style-assets bucket.
export const styleSave = p => rpc('admin_style_save', { p });
export const variantSave = p => rpc('admin_variant_save', { p });
export async function styleImageUpload(blob, variantId) {
  const c = await sb(), path = `atelier/${variantId}/${Date.now()}.webp`;
  const { error } = await c.storage.from('style-assets').upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
  if (error) throw new Error(uploadErr(error));
  return c.storage.from('style-assets').getPublicUrl(path).data.publicUrl;
}

// Finance: live daily revenue and costs (Shopify transactions, print price list, AI per submission, Meta or manual ad spend).
// The same guarded RPC the old admin's Finance planning reads. Read only.
export const capital = () => rpc('admin_capital_list'); // Kapitál týmu: kdo kolik vložil (vidí všichni)
export const tasksGet = () => rpc('admin_team_tasks_get'); // Týmový focus: sdílený seznam úkolů { tasks, revision }
export const tasksSave = (tasks, revision) => rpc('admin_team_tasks_save', { p_tasks: tasks, p_revision: revision });
export const capitalEntries = () => rpc('admin_capital_entries'); // Kapitál týmu: výdaje členů po záznamech
export const capitalEntrySave = (id, date, amount, title, name, kind) => rpc('admin_capital_entry_save_kind', { p_id: id, p_date: date, p_amount: amount, p_title: title, p_name: name, p_kind: kind || 'capital' });
export const capitalEntryVoid = id => rpc('admin_capital_entry_void', { p_id: id });
export const capitalSave = (name, amount, note, revision) => rpc('admin_capital_save', { p_name: name, p_amount: amount, p_note: note, p_revision: revision });
export const payouts = () => rpc('admin_finance_shopify_payouts'); // Shopify Payments balance + payouts to the bank
export async function finance() {
  try { return await rpc('admin_finance_summary_v3'); } // Shopify report, without VAT, fees subtracted
  catch (e) { if (/PGRST202|Could not find the function|NOT_DEPLOYED/.test(String(e?.message) + e?.code)) return rpc('admin_finance_summary_v2'); throw e; }
}

// Provoz: health, failures and secret inventory from the Edge function atelier-health (names only, never values).
// mode 'read' = DB snapshot + last stored external tests (for the 1/min refresh); 'check' = run every test now.
export async function health(mode = 'read') {
  const r = await edge('atelier-health', { mode }, { missing: 'Kontrola provozu ještě není nasazená na serveru.', read: true, ms: 60_000 });
  if (!r.ok) throw r.fail();
  return r.d || {};
}

// Inbox customer card: everything we know about the person in a conversation (orders by e-mail or order number,
// previews, galleries of their sessions). Reads only; the same guarded RPCs as Objednávky and the old admin.
const digits = v => String(v || '').replace(/[^0-9]/g, '');
export async function customer({ email = '', orders = [], sessions = [] }) {
  const all = await items(), e = String(email).toLowerCase(), on = new Set(orders.map(digits).filter(Boolean));
  const its = all.filter(i => (e && String(i.email || '').toLowerCase() === e) || on.has(digits(i.order_name)));
  const by = group(its);
  const objednavky = [...by.values()].map(g => ({ id: String(g[0].shopify_order_id), cislo: nameOf(g[0]), at: g.reduce((a, i) => (ms(i.at) < ms(a) ? i.at : a), g[0].at),
    polozky: g.map(i => ({ id: i.id, rev: i.revision, kod: i.code || null, thumb: i.thumb, stav: i.production, pozn: i.edit_note || null, soubor: !!i.has_file, hold: i.hold || null, qc_pozn: i.qc_notes || null, styl: i.style, material: i.material, rozmer: i.size, gls: i.tracking || null })) }))
    .sort((a, b) => ms(b.at) - ms(a.at));
  return { jmeno: its.find(i => i.customer_name)?.customer_name || null, email: e || its[0]?.email || null, objednavky,
    sessions: [...new Set([...sessions, ...its.map(i => i.session)].filter(Boolean))] };
}
export async function gallery(sessionIds) {
  const rs = await Promise.all(sessionIds.slice(0, 4).map(id => rpc('admin_session', { p_id: id }).catch(() => null)));
  const out = [];
  rs.forEach((r, k) => { if (!r) return; const ordered = new Set((r.orders || []).map(o => o.image_id));
    for (const i of r.images || []) out.push({ id: i.id, session: sessionIds[k], thumb: i.thumb || i.preview, preview: i.preview || i.thumb, styl: i.style, at: i.at, vybrano: !!i.selected, objednano: ordered.has(i.id) }); });
  return out.sort((a, b) => ms(b.at) - ms(a.at));
}
// Read/unread in Inbox, per signed-in person (admin_user_prefs, max 20 kB): { since, ids: [8-char id prefixes] }.
export const prefGet = key => rpc('admin_pref_get', { p_key: key });
export const prefSet = (key, value) => rpc('admin_pref_set', { p_key: key, p_value: value });
// Měření používání stránek a připomínky týmu (čte je denní úloha, která admin zlepšuje).
export const usageLog = (screen, device, preview) => rpc('admin_usage_log', { p_screen: screen, p_device: device, p_preview: !!preview });
export const usageTiming = (screen, ms, device, preview) => rpc('admin_usage_timing', { p_screen: screen, p_ms: ms, p_device: device, p_preview: !!preview });
export const eventsLog = (events, device, preview) => rpc('admin_events_log', { p_events: events, p_device: device, p_preview: !!preview });
export const feedbackAdd = (body, screen, device) => rpc('admin_feedback_add', { p_body: body, p_screen: screen || null, p_device: device || null });

// Inbox: Tužka writes the reply for a whole conversation and proposes the changes the reply promises.
// Nothing runs here: the steps run in Inbox right before the mail is sent, after the person clicks Odeslat.
export async function tuzkaMail(ids, note = '') {
  const ask = `Připrav odpověď do konverzace podpory. Zprávy konverzace (id): ${ids.join(', ')}. Nejnovější je poslední.`
    + (note ? ` Poznámka od týmu, drž se jí: ${note}` : '');
  const r = await askServer([{ role: 'user', content: ask }], 'mail');
  const t = String(r?.text || '').trim(), sep = t.search(/\n-{3,}\s*\n/);
  const head = sep >= 0 ? t.slice(0, sep) : '', body = (sep >= 0 ? t.slice(sep).replace(/^\s*-{3,}\s*/, '') : t).trim();
  return { shrnuti: (head.match(/SHRNUTÍ:\s*(.+)/i) || [])[1]?.trim() || '', text: body, kroky: (r?.proposals || []).filter(p => p.typ !== 'support_approve'), looked: r?.looked || [] };
}

// Várka: dnešní balíček (varka-dnes.js). Čtení: čisté objednávky + výjimky; odeslání s rozestupem 3 min v DB.
export const batchToday = () => rpc('admin_batch_today');
// Várka sama (11. 12.): 'in' = odejde za 30 min, 'out' = mimo várku, null = zrušit značku.
export const batchMark = (order, mark) => rpc('admin_batch_mark', { p_order: order, p_mark: mark });
export const batchSend = (orders, force = []) => rpc('admin_batch_send', { p_orders: orders, p_force: force }).finally(() => { dropItems(); });

// Provoz: concrete cases behind a failure row. Mail to KvikTisk is only ever cancelled or confirmed, never re-sent from here.
export const mailOutbox = (limit = 200) => rpc('admin_mail_outbox_list', { p_limit: limit });
export const syncProblems = () => rpc('admin_shopify_sync_problems');
export const mailResolve = (id, action, confirmation = null) => {
  if (!['cancel', 'confirm_sent'].includes(action)) return Promise.reject(new Error('Tahle akce z Provozu nejde.'));
  return rpc('admin_mail_outbox_resolve', { p_id: id, p_action: action, p_confirmation: confirmation });
};
// Needs migration 20261209020000 (admin_ops_*); until then these reject and Provoz falls back to the reads above.
export const failureCases = (source, code) => rpc('admin_ops_failure_cases', { p_source: source, p_code: code });
export const failureAcks = () => rpc('admin_ops_failure_acks');
export const failureAck = (key, lastAt, note = null, undo = false) => rpc('admin_ops_failure_ack', { p_key: key, p_last_at: lastAt, p_note: note, p_undo: undo });
export const syncRetry = id => rpc('admin_shopify_sync_retry', { p_id: id });
// Zákazníci: every session (gallery), with or without an order. Same RPCs as the old admin's Customers view.
export const sessions = ({ q = '', filter = 'all', sort = 'recent', offset = 0, limit = 50 } = {}) =>
  rpc('admin_sessions', { p_search: q || null, p_filter: filter, p_limit: limit, p_offset: offset, p_sort: sort });
// Order names come from the shared item list only if it is already loaded (never wait for it here).
export async function sessionDetail(id) {
  const d = await rpc('admin_session', { p_id: id });
  const names = new Map((itemsLast || []).map(i => [String(i.shopify_order_id), i.order_name]));
  for (const o of d?.orders || []) o.order_name = names.get(String(o.shopify_order_id)) || null;
  return d;
}
export const sessionRefs = id => rpc('admin_session_references', { p_id: id });
// Zeď: endless grid of portraits (same admin_wall as the old admin's Wall) and of customers' uploaded photos
// (admin_customer_photos; safety = only photos whose generation the provider refused). Cursor = last row's { at, id }.
export const wall = (src, before, limit = 60) => rpc('admin_wall', { p_source: src, p_before_at: before?.at ?? null, p_before_id: before?.id ?? null, p_limit: limit });
export const customerPhotos = (safety, before, limit = 40) => rpc('admin_customer_photos', { p_safety: !!safety, p_before_at: before?.at ?? null, p_before_id: before?.id ?? null, p_limit: limit });
// Kapitál týmu: záznam za sebe nebo za Firmu (company), smazání vlastního nebo Firmy; výplaty členům s limitem podílu.
export const teamEntrySave = (id, date, amount, title, name, kind, company) => rpc('admin_team_entry_save', { p_id: id, p_date: date, p_amount: amount, p_title: title, p_name: name, p_kind: kind || 'capital', p_company: !!company });
export const teamEntryVoid = id => rpc('admin_team_entry_void', { p_id: id });
export const teamPayouts = () => rpc('admin_team_payouts');
export const teamPayoutSave = (date, amount, note, company) => rpc('admin_team_payout_record', { p_date: date, p_amount: amount, p_note: note, p_company: !!company });
export const teamPayoutVoid = id => rpc('admin_team_payout_void', { p_id: id });
export const teamPayoutUpdate = (id, date, amount, note) => rpc('admin_team_payout_update', { p_id: id, p_date: date, p_amount: amount, p_note: note });

// Zpětná vazba: recenze zákazníků (private.portrait_creator_reviews), moderace jen interní stav.
export const feedback = () => rpc('admin_feedback');
export const feedbackModerate = (id, status) => rpc('admin_feedback_moderate', { p_id: id, p_status: status });
// Zeď zpětné vazby: videa (nahraná + z mailů na info@) a pochvaly se svolením (admin_feedback_wall*).
export const feedbackWall = () => rpc('admin_feedback_wall');
export const feedbackWallSet = (ref, patch) => rpc('admin_feedback_wall_set', { p_ref: ref, p_patch: patch });
// Upload straight to Storage with progress (XHR; supabase-js has no progress). Files up to the bucket limit (500 MB).
export async function feedbackUpload(file, onProgress) {
  const kind = /^image\//.test(file.type) ? 'image' : 'video';
  const ext = ((file.name.match(/\.([a-z0-9]{2,5})$/i) || [])[1] || (kind === 'image' ? 'jpg' : 'mp4')).toLowerCase();
  const path = `${crypto.randomUUID()}.${ext}`, mime = file.type || (kind === 'image' ? 'image/jpeg' : 'video/mp4');
  const s = await current(false);
  await new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${SUPABASE_URL}/storage/v1/object/feedback-videos/${path}`);
    x.setRequestHeader('Authorization', 'Bearer ' + s.access_token); x.setRequestHeader('apikey', SUPABASE_KEY);
    x.setRequestHeader('Content-Type', mime); x.setRequestHeader('x-upsert', 'false');
    x.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => (x.status < 300 ? res() : rej(new Error(x.status === 413 || /size/i.test(x.responseText) ? 'Soubor je na nahrání moc velký.' : 'Nahrání se nepovedlo (' + x.status + ').')));
    x.onerror = () => rej(new Error('Nahrání se nepovedlo (síť).'));
    x.send(file);
  });
  return rpc('admin_feedback_wall_add', { p_path: path, p_kind: kind, p_mime: mime, p_bytes: file.size, p_filename: file.name });
}

// Kukátko: skutečné relace, portréty a objednávky po dnech. admin_kukatko_cached = výsledek z cache (cron á 10 min), přímý výpočet trval přes limit 8 s.
export const analytics = (days, channel = null, device = null, visitor = null) => rpc('admin_kukatko_cached', { p_days: days, p_channel: channel, p_device: device, p_visitor: visitor });

// GLS přehled: objednávky předané KvikTisku + stav zásilky ze Shopify (private.gls_order_status, Edge gls-status-sync).
export const glsBoard = () => rpc('admin_gls_board');
// Doručovací adresa jedné objednávky (GLS: PSČ pro odkaz na živý stav, když ho admin_gls_board ještě nevrací).
// Urgentní objednávky (Jakub 17. 12.): sdílený seznam Jakuba a Vojty v sekci GLS. Řádek = číslo, poznámka, hotovo.
export const urgentList = () => rpc('admin_urgent_list');
export const urgentMails = () => rpc('admin_urgent_mails');
export const horiDone = (key, done = true) => rpc('admin_hori_done', { p_key: key, p_done: done });
export const horiTags = () => rpc('admin_hori_tags');
export const horiTag = (key, who) => rpc('admin_hori_tag', { p_key: key, p_who: who });
export async function horiRun(key) {
  const r = await edge('hori-claude', { action: 'fire', key });
  return r.ok ? r.d : { started: false, reason: 'HTTP_' + r.status };
}
export const urgentShip = (id, gls, outcome) => rpc('admin_urgent_ship', { p_id: id, p_gls: gls, p_outcome: outcome });
export const urgentSave = (id, order, note, done, del = false) => rpc('admin_urgent_save', { p_id: id ?? null, p_order_name: order ?? null, p_note: note ?? null, p_done: done ?? null, p_delete: del });
export const orderRecipient = order => rpc('admin_order_recipient', { p_order: String(order) });

// Inbox → print: the customer's picture becomes a portrait of their order (replace one item or add a piece).
// The browser crops it to 2:3 at 1024×1536 (what every generated original is), uploads it as a new original + preview
// of the order's session and the RPC swaps / inserts the item. The print worker verifies the SHA-256 we send.
export async function attachmentToOrder({ attachment, url, order, mode, item, revision, size, orient, pos, note = '' }) {
  const blob = await cropForPrint(url, orient, pos);
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
  const t = await rpc('admin_attachment_target', { p_order: order, p_item: mode === 'replace' ? item : null });
  const c = await sb();
  for (const [bucket, name] of [['originals', 'original'], ['previews', 'preview']]) {
    const { error } = await c.storage.from(bucket).upload(`${t.session_id}/${t.image_id}/${name}.jpg`, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw new Error(uploadErr(error));
  }
  const [w, h] = orient === 'landscape' ? [1536, 1024] : [1024, 1536];
  try { return await rpc('admin_attachment_to_order', { p_attachment: attachment, p_order: order, p_mode: mode, p_item: mode === 'replace' ? item : null, p_revision: mode === 'replace' ? revision : null,
    p_size: mode === 'add' ? size : null, p_image: t.image_id, p_sha256: sha, p_width: w, p_height: h, p_note: note || null }); }
  finally { dropItems(); }
}
// Center-weighted 2:3 crop (pos 0..1 along the axis that is cut), scaled to 1024×1536 / 1536×1024, JPEG 95 %.
export async function cropForPrint(url, orient, pos = 0.5) {
  const res = await fetch(url); if (!res.ok) throw new Error('Přílohu se nepodařilo stáhnout.');
  let bmp; try { bmp = await createImageBitmap(await res.blob(), { imageOrientation: 'from-image' }); } catch { throw new Error('Tenhle formát obrázku prohlížeč neumí otevřít (např. HEIC). Požádejte zákazníka o JPG.'); }
  const [W, H] = orient === 'landscape' ? [1536, 1024] : [1024, 1536], a = W / H, sw = bmp.width, sh = bmp.height;
  let cw = sw, ch = sh, x = 0, y = 0;
  if (sw / sh > a) { cw = sh * a; x = (sw - cw) * pos; } else { ch = sw / a; y = (sh - ch) * pos; }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, x, y, cw, ch, 0, 0, W, H); bmp.close?.();
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.95));
  if (!blob) throw new Error('Obrázek se nepodařilo připravit.');
  return blob;
}
// Fulfilment 2.0 (18. 12.): tisk přes API nové tiskárny (MGE). Fronta = private.mge_orders, odeslání/stav/storno = Edge mge-handoff.
export const mgeOverview = (days = 14) => rpc('admin_mge_overview', { p_days: days });
export const mgeReady = () => rpc('admin_mge_ready');
export const mgeEnqueue = (orders, note = null, force = []) => rpc('admin_mge_enqueue', { p_orders: orders, p_note: note, p_force: force });
export const mgeResolve = (id, action, mgeOrderId = null) => rpc('admin_mge_resolve', { p_id: id, p_action: action, p_mge_order_id: mgeOrderId });
export const mgePick = (name, urgent = null, reprint = false) => rpc('admin_mge_pick', { p_order_name: String(name), p_urgent: urgent, p_reprint: reprint });
export const mgeSetUrgent = (order, urgent) => rpc('admin_mge_set_urgent', { p_order: String(order), p_urgent: !!urgent });
export const mgeUnpick = order => rpc('admin_mge_unpick', { p_order: String(order) });
const MGE_ERR = {
  MGE_API_KEY_MISSING: 'Chybí API klíč tiskárny (secret MGE_API_KEY).', MGE_CONFIG_BRAND_MISSING: 'Tiskárna ještě není nastavená (chybí značka).',
  MGE_CANNOT_CANCEL: 'Tiskárna už zrušení nedovolí (asi je ve výrobě).', MGE_NO_ORDER: 'U tiskárny žádná objednávka není.',
  ADMIN_ROLE_INSUFFICIENT: 'Na odesílání do tisku je potřeba role editor.', ORIGIN_NOT_ALLOWED: 'Volání z této adresy není povolené.',
};
export async function mgeAction(action, payload = {}) {
  try {
    const r = await edge('mge-handoff', { action, ...payload }, { errs: MGE_ERR, missing: 'Napojení na tiskárnu ještě není nasazené.' });
    if (!r.ok) throw r.fail();
    return r.d;
  } finally { dropItems(); }
}

// Portrait menu: swap an order item for another finished portrait (any of the customer's galleries) and prepare it again.
export async function swapImage(item, revision, image, note = '') {
  try { return await rpc('admin_order_swap_image', { p_item: item, p_revision: revision, p_image: image, p_note: note || null }); }
  finally { dropItems(); }
}
export const orderGallery = order => rpc('admin_order_gallery', { p_order: String(order) });
export const imageFind = ref => rpc('admin_image_find', { p_ref: String(ref) });
// One live portrait row (fresh), for the portrait menu's progress while the print file is being prepared.
export async function itemLive(id) { const all = await items(true); const i = all.find(x => x.id === id); return i ? { id: i.id, rev: i.revision, kod: i.code || null, thumb: i.thumb, stav: i.production, pozn: i.edit_note || null, soubor: !!i.has_file, hold: i.hold || null, qc_pozn: i.qc_notes || null, rozmer: i.size, styl: i.style, gls: i.tracking || null } : null; }

// Týmový chat (Jakub 18. 12.): konverzace podle témat, text, fotky, hlasovky. Soubory v bucketu team-chat (<vlákno>/<uuid>.<ext>).
export const chatThreads = () => rpc('admin_chat_threads');
export const chatUnread = () => rpc('admin_chat_unread');
export const chatNew = (title, emoji) => rpc('admin_chat_thread_new', { p_title: title, p_emoji: emoji || null });
export const chatSet = (id, { title = null, emoji = null, archived = null } = {}) => rpc('admin_chat_thread_set', { p_id: id, p_title: title, p_emoji: emoji, p_archived: archived });
export const chatMessages = (thread, after = 0) => rpc('admin_chat_messages', { p_thread: thread, p_after: after });
export const chatSend = (thread, body, f = {}) => rpc('admin_chat_send', { p_thread: thread, p_body: body || '', p_kind: f.kind || 'text', p_path: f.path || null, p_mime: f.mime || null, p_bytes: f.bytes || null, p_duration: f.duration || null });
export const chatHide = id => rpc('admin_chat_hide', { p_id: id });
export const chatReads = thread => rpc('admin_chat_reads', { p_thread: thread });
export const chatSearch = q => rpc('admin_chat_search', { p_q: q, p_limit: 40 });
export const chatMedia = (thread, kind) => rpc('admin_chat_media', { p_thread: thread || null, p_kind: kind || null, p_limit: 120 });
// Živý kanál (Supabase Realtime, soukromý broadcast): DB posílá do 'team-chat' jen id při nové zprávě, přečtení a úpravě
// konverzace; poslouchat smí člen adminu s MFA. onStatus dostane true/false podle spojení (bez spojení klient častěji ověřuje).
export async function live(topic, onEvent, onStatus = () => {}) {
  const c = await sb();
  const token = (await c.auth.getSession()).data.session?.access_token;
  if (!token) { onStatus(false); return () => {}; }
  try { await c.realtime.setAuth(token); } catch { /* starší klient: token si vezme sám */ }
  const ch = c.channel(topic, { config: { private: true } });
  ch.on('broadcast', { event: '*' }, m => onEvent(m.event, m.payload || {}))
    .subscribe(st => onStatus(st === 'SUBSCRIBED'));
  return () => { try { c.removeChannel(ch); } catch { /* už zavřený */ } };
}
export const chatPhoto = (id, photo) => rpc('admin_chat_thread_photo', { p_id: id, p_photo: photo || '' });
export const chatTranscript = (id, text) => rpc('admin_chat_transcript', { p_id: id, p_text: text });
export const chatUrl = path => signed(path, 'team-chat');
export async function chatUpload(thread, blob, ext) {
  if (blob.size > 25_000_000) throw new Error('Soubor je větší než 25 MB.');
  const path = `${thread}/${crypto.randomUUID()}.${ext}`, mime = (blob.type || 'application/octet-stream').split(';')[0];
  const { error } = await (await sb()).storage.from('team-chat').upload(path, blob, { contentType: mime, upsert: false });
  if (error) throw new Error(uploadErr(error));
  return { path, mime, bytes: blob.size };
}
// Přepis hlasovky na serveru (Edge atelier-chat-transcribe). TRANSCRIBE_UNAVAILABLE = chybí klíč na serveru.
export async function chatTranscribe(id, path) {
  const r = await edge('atelier-chat-transcribe', { id, path }, { read: true });
  if (!r.ok) throw r.d?.error ? r.fail() : new ApiError('TRANSCRIBE_FAILED');
  return r.d?.text || '';
}
// Diktování bez rozpoznávání v prohlížeči (Brave): nahraný zvuk → náš server (Edge → n8n → OpenAI) → text.
export async function chatDictate(blob) {
  const r = await edge('atelier-chat-transcribe', blob, { read: true, headers: { 'Content-Type': (blob.type || 'audio/webm').split(';')[0] } });
  if (!r.ok) throw r.d?.error ? r.fail() : new ApiError('TRANSCRIBE_FAILED');
  return r.d?.text || '';
}
// Účet (Jakub 18. 12.): sdílený profil týmu (jméno + profilovka vidí všichni, prefs jen já) a změna hesla.
export const profileGet = () => rpc('admin_profile_get');
export const profileSave = (name, avatar, prefs = null) => rpc('admin_profile_save', { p_name: name, p_avatar: avatar, p_prefs: prefs });
export async function changePassword(password) {
  const { error } = await (await sb()).auth.updateUser({ password });
  if (error) throw new Error(/same|different/i.test(error.message) ? 'Nové heslo musí být jiné než současné.' : /weak|short|least/i.test(error.message) ? 'Heslo je moc slabé. Zkuste delší.' : 'Heslo se nepodařilo změnit. Zkuste to znovu.');
}

// Notifikace (Web Push), 18. 12.: odběry zařízení + zkušební upozornění. Nastavení v admin_profiles.prefs.notify.
export const pushKey = () => rpc('admin_push_key');
export const pushSubscribe = (endpoint, p256dh, auth, ua) => rpc('admin_push_subscribe', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_ua: ua || null });
export const pushUnsubscribe = endpoint => rpc('admin_push_unsubscribe', { p_endpoint: endpoint });
export const pushTest = () => rpc('admin_push_test');

// Registrace a ověřovací aplikace (Jakub 18. 12.: celý tok přihlášení v novém adminu, jako ve starém).
export async function signUp(email, password) {
  const { data, error } = await (await sb()).auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw new ApiError(error.status === 429 ? 'Příliš mnoho pokusů. Počkejte minutu.' : /password|heslo|weak|short/i.test(error.message) ? 'Heslo je moc slabé. Použijte aspoň 12 znaků, nejlépe větu.' : 'Účet se nepodařilo vytvořit. Zkuste to znovu, nebo se přihlaste.');
  return { session: !!data?.session };
}
// Nový druhý faktor: staré nedokončené pokusy (neověřené) se nejdřív uklidí, ověřené faktory zůstávají.
export async function mfaEnrollStart() {
  const c = await sb();
  const { data: f } = await c.auth.mfa.listFactors();
  for (const x of (f?.all || []).filter(x => x.status !== 'verified')) await c.auth.mfa.unenroll({ factorId: x.id });
  const { data, error } = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'nechsenakreslit.cz admin ' + new Date().toISOString().slice(0, 10) });
  if (error) throw new ApiError('Nepodařilo se připravit QR kód pro ověřovací aplikaci.');
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret, uri: data.totp.uri };
}
export async function mfaEnrollVerify(factorId, code) {
  const { error } = await (await sb()).auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new ApiError('Kód nesedí. Opište aktuální kód z aplikace (mění se každých 30 sekund).');
}
export const requestAccess = note => rpc('admin_request_access', { p_note: note || '' });
export const accessRequests = () => rpc('admin_access_requests');
export const accessResolve = (userId, role) => rpc('admin_access_resolve', { p_user_id: userId, p_role: role });
// Mini zdarma (18. 12.): jednorázový kód přes Edge atelier-mini-kod (Shopify sleva), seznam z admin_mini_codes.
export const miniCodes = () => rpc('admin_mini_codes', { p_limit: 30 });
const MINI_ERR = { MINI_CODE_RATE_LIMIT: 'Za poslední hodinu vzniklo už 30 kódů. Zkuste to později.', ADMIN_ROLE_INSUFFICIENT: 'Na vytváření kódů je potřeba role editor.', SHOPIFY_FAILED: 'Shopify kód nevytvořil.' };
export async function miniCreate(kind, note) {
  const r = await edge('atelier-mini-kod', { kind, note }, { errs: MINI_ERR, missing: 'Funkce na kódy ještě není nasazená.' });
  if (!r.ok || !r.d?.ok) throw r.fail();
  return r.d;
}

// Videa ze štítku QR (Jakub 18. 12.): zákazník nahraje video na skryté stránce webu, tady ano/ne.
// Ano = Edge qr-video (Shopify kód VIDEO-… na Mini, Zeď zpětné vazby, mail jako koncept v Inboxu / rovnou podle nastavení).
export async function qrVideos(status = null) {
  const [d, stuck] = await Promise.all([rpc('admin_qr_videos', { p_status: status, p_limit: 60 }), rpc('admin_qr_video_stuck').catch(e => ({ error: e?.message || 'chyba' }))]);
  const rows = await Promise.all((d?.rows || []).map(async x => ({ ...x, url: await signed(x.path, 'feedback-videos').catch(() => '') })));
  return { ...d, rows, stuck: stuck || [] };
}
export const qrVideoStuckClose = id => rpc('admin_qr_video_stuck_close', { p_id: id });
export const qrVideoReject = (id, reason) => rpc('admin_qr_video_reject', { p_id: id, p_reason: reason || null });
export const qrVideoReopen = id => rpc('admin_qr_video_reopen', { p_id: id });
export const qrVideoConfig = (auto) => rpc('admin_qr_video_config_set', { p_auto_send_mail: auto, p_enabled: null });
const QR_ERR = { QR_VIDEO_NOT_PENDING: 'Video už někdo vyřídil. Obnovte seznam.', ADMIN_ROLE_INSUFFICIENT: 'Na schválení je potřeba role editor.', MINI_CODE_RATE_LIMIT: 'Za hodinu vzniklo už 30 kódů. Zkuste to později.', SHOPIFY_FAILED: 'Shopify kód nevytvořil.' };
export async function qrVideoApprove(id) {
  const r = await edge('qr-video', { action: 'approve', id }, { errs: QR_ERR });
  if (!r.ok || !r.d?.ok) throw r.fail();
  return r.d;
}

// Zálohy Shopify témat (Jakub 18. 12.): Edge theme-backup á 5 min, obnova = nové nezveřejněné téma (jen vlastník).
export const themeBackups = () => rpc('admin_theme_backups');
export const themeRestore = (snapshotId, name) => rpc('admin_theme_restore', { p_snapshot_id: snapshotId, p_name: name || null });

// Návrhy webu (Jakub 22. 12.): změny tématu s fotkami, výběr varianty jen zapíše rozhodnutí (vlastník), nic nenasazuje.
export async function webProposals() {
  const d = await rpc('admin_web_proposals');
  const rows = await Promise.all((d?.rows || []).map(async p => ({ ...p, images: await Promise.all((p.images || []).map(async x => ({ ...x, url: await signed(x.path, 'web-proposals').catch(() => null) }))) })));
  return { ...d, rows };
}
export const webProposalDecide = (id, status, choice) => rpc('admin_web_proposal_decide', { p_id: id, p_status: status, p_choice: choice });

// Kalendář provozu (Jakub 23. 12.): jediná evidence, kdy jede tiskárna a dopravci. Čte ji i Tužka.
export const provozKalendar = () => rpc('admin_provoz_kalendar');
export const provozSave = p => rpc('admin_provoz_save', { p });
export const provozRemove = id => rpc('admin_provoz_remove', { p_id: id });
