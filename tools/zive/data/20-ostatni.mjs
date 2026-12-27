// Provoz, Styly, Recenze, Videa, Návrhy webu, Zálohy: vymyšlené odpovědi. Tvary podle definic admin_* funkcí a Edge atelier-health / qr-video.
import { uuid, now } from './10-objednavky.mjs';
import { RpcError } from '../server.mjs';
const H = 36e5, D = 24 * H, iso = ms => new Date(now - ms).toISOString();
const DLOUHY = 'Dobrý den, portrét dorazil v pořádku a babička plakala radostí. Jen jsme se trochu báli, že to nestihne přijít do Vánoc, ale paní z podpory nám odpověděla do hodiny a všechno vysvětlila. Pověsili jsme ho nad krb a každá návštěva se ptá, kdo to maloval. Určitě objednáme další, tentokrát s oběma psy a s kocourem, který se na fotku nechtěl nechat přemluvit. Děkujeme celému týmu a přejeme krásné svátky!';
const T = ['Nádhera, děkujeme!', DLOUHY, 'Super', 'Manžel vypadá o deset let mladší :)', 'Barvy jsou trochu tmavší, než jsem čekala, ale celkově spokojenost.', '<b>Krása</b> & "láska"'];
const LIDI = ['Jana K.', 'Petr', null, 'Maximilián Dlouhoprstý ze Lhoty pod Horami', 'Eva D.', 'Ivana'];

// ---- Provoz ----
const sluzba = (service, name, status, note, latency_ms) => ({ service, name, status, note, latency_ms, fresh: true, checked_at: iso(6e4) });
const zdravi = s => (s.zdravi ||= {
  services: [
    sluzba('supabase', 'Supabase', 'ok', 'Databáze odpovídá.', 84), sluzba('generovani', 'Generování portrétů', 'warn', '3 portréty čekají déle než 5 minut.', 0),
    sluzba('openai', 'OpenAI', 'ok', 'Klíč funguje.', 640), sluzba('n8n', 'n8n', 'ok', 'Běží.', 210), sluzba('shopify', 'Shopify', 'ok', 'Token platí.', 330), sluzba('platby', 'Zaplacené objednávky', 'ok', 'Poslední před 12 min.', 0),
    sluzba('tisk', 'Tisk (KvikTisk)', 'bad', 'Mail s tiskovými daty skončil nejasně.', 0), sluzba('gls', 'GLS', 'ok', 'Čísla zásilek chodí.', 0), sluzba('podpora', 'Podpora (maily)', 'ok', 'Schránka se čte.', 0), sluzba('claude', 'Claude', 'ok', 'Klíč funguje.', 900), sluzba('meta', 'Meta Ads', 'ok', 'Útrata z dneška.', 410),
  ],
  failures: [
    { source: 'supplier_mail', code: 'needs_review', severity: 'bad', title: 'Mail do KvikTisku skončil nejasně', fix: 'Ověřte, jestli dorazil.', count: 1, hour: 0, last_at: iso(2 * H), sample: null, link: null },
    { source: 'paid', code: 'MISSING_PORTRAIT_REFERENCE', severity: 'bad', title: 'Zaplacená objednávka bez portrétu', fix: 'Dohledejte portrét.', count: 1, hour: 0, last_at: iso(5 * H), sample: null, link: null },
    { source: 'shopify_fulfilment', code: 'fulfil:Order not found', severity: 'warn', title: 'Stav objednávky se nezapsal do Shopify', fix: 'Zkouší se znovu samo.', count: 2, hour: 1, last_at: iso(40 * 6e4), sample: null, link: null },
    { source: 'generation', code: 'SAFETY_REJECTED', severity: 'info', title: 'Fotku odmítl bezpečnostní filtr', fix: 'Nic nedělejte.', count: 14, hour: 2, last_at: iso(9 * 6e4), sample: null, link: null },
    { source: 'provider', code: 'server_error HTTP 500', severity: 'info', title: 'OpenAI vrátil chybu', fix: '', count: 3, hour: 0, last_at: iso(3 * H), sample: 'The server had an error while processing your request.', link: 'https://status.openai.com' },
  ],
  history: { runs: Array.from({ length: 12 }, (_, i) => ({ at: iso(i * 9e5 + 6e4), by: i === 3 ? 'ukazka@example.cz' : 'auto', ok: 9, warn: 1, bad: 1 })),
    days: ['supabase', 'generovani', 'tisk', 'shopify'].flatMap(service => Array.from({ length: 19 }, (_, i) => ({ service, day: new Date(now - i * D).toLocaleDateString('sv-SE'), level: service === 'tisk' && i < 2 ? 'bad' : i === 7 ? 'warn' : 'ok', runs: 96 }))),
    changes: [{ service: 'tisk', status: 'bad', note: 'Mail skončil nejasně.', checked_at: iso(2 * H) }, { service: 'generovani', status: 'warn', note: 'Fronta roste.', checked_at: iso(3 * H) }] },
  secrets: { supabase: [{ name: 'OPENAI_API_KEY', use: 'generování portrétů', set: true, works: 'ok', test: 'výpis modelů' }, { name: 'DLOUHY_NAZEV_KLICE_PRO_UKAZKU_PRETECENI', use: 'ukázka', set: false, optional: true }], other: ['JINY_KLIC'], n8n: null, n8n_note: 'Výpis z n8n není k dispozici.', where: [{ name: 'Supabase', what: 'Edge Functions → Secrets', link: 'https://supabase.com' }] },
});
const maily = s => (s.maily ||= [{ id: uuid(7001), subject: 'Tisková data 26. 12. (18 objednávek)', status: 'needs_review', error_code: 'SMTP_TIMEOUT', actual_to: 'tisk@example.cz', to_email: null, created_at: iso(2 * H), attempts: 1 }]);

// ---- Styly ----
const NAZVY = ['Královský portrét', 'Bohyně Olympu', 'Vánoční chalupa', 'Olejomalba', 'Akvarel', 'Rytíř a dáma', 'Námořní kapitán', 'Filmový plakát dvacátých let s hodně dlouhým názvem', 'Pohádkový les', 'Komiks'];
const AUD = [['family', 'Rodina'], ['couple', 'Pár'], ['woman', 'Žena'], ['man', 'Muž'], ['pet', 'Mazlíček']];
const styly = s => (s.styly ||= Array.from({ length: 60 }, (_, i) => {
  const status = i < 40 ? 'live' : i < 45 ? 'review' : i < 58 ? 'hidden' : 'retired', id = 'styl-' + i, u = iso((i + 1) * D);
  return { id, name: NAZVY[i % 10] + (i >= 10 ? ' ' + (1 + Math.floor(i / 10)) : ''), status, collection: ['klasika', 'vanoce', 'zabava'][i % 3], cover_url: i % 7 === 5 ? null : `https://cdn.shopify.com/ukazka/${id}.webp`, tagline: i % 4 ? null : 'Jako z galerie.', notes: null, sort: i, revision: 1,
    base_prompt: 'Prompt stylu. '.repeat(20), updated_at: u, created_at: u, examples_ready: i % 5 === 3 ? 2 : 6, examples_shown: 6, has_reference: i % 2 === 0, factory: null, generated_total: 4000 - i * 60,
    variants: AUD.slice(0, 1 + (i % 5)).map(([a, l], k) => ({ id: `${id}-${a}`, name: `${NAZVY[i % 10]} · ${l}`, status: k === 3 ? 'hidden' : status === 'live' ? 'live' : status, audience: a, prompt: 'Prompt varianty. '.repeat(12), uses_family_base: true, image: k === 2 && i % 6 === 2 ? null : `https://cdn.shopify.com/ukazka/${id}-${a}.webp`, max_subjects: 3, max_photos: 3, updated_at: u, created_at: u, generated_total: 900 - i * 10, generated_7d: Math.max(0, 120 - i * 3), orders: Math.max(0, 22 - i) })) };
}));
const navrhyStylu = s => (s.navrhyStylu ||= [
  { id: uuid(7101), created_at: iso(3 * H), expires_at: iso(-20 * H), created_by: 'scheduled-creative-director', status: 'review', fingerprint: 'f1', decided_at: null, tests: [], bot: null, body: { title: 'Lepší verze stylu Akvarel', summary: 'Obličeje jsou málo podobné, zkusíme jemnější štětec.', phase: 'production', estimated_cost_czk: 42, image_calls_max: 9, bot: { stage: 'test' }, actions: [{ kind: 'test', label: 'Akvarel · Rodina', reason: 'Konverze klesla o třetinu.', evidence: '7 dní: 210 portrétů, 2 objednávky', patch: { variant_id: 'styl-4-family' } }] } },
  { id: uuid(7102), created_at: iso(4 * H), expires_at: iso(-20 * H), created_by: 'scheduled-creative-director', status: 'review', fingerprint: 'f2', decided_at: null, tests: [{ variant_id: 'styl-3-family', status: 'done', slots: [{ ok: true, path: 'a/1.webp' }, { ok: true, path: 'a/2.webp' }] }], bot: { note: 'Podoba sedí na všech třech fotkách.' }, body: { title: 'Zveřejnit novou Olejomalbu', summary: 'Testy prošly.', phase: 'launch', bot: { stage: 'launch' }, actions: [{ kind: 'test', label: 'Olejomalba · Rodina', reason: 'Lepší světlo.', evidence: '3 testy hotové', patch: { variant_id: 'styl-3-family' } }] } },
  ...Array.from({ length: 8 }, (_, i) => ({ id: uuid(7110 + i), created_at: iso((i + 2) * D), expires_at: iso((i + 1) * D), created_by: 'scheduled-creative-director', status: i % 2 ? 'rejected' : 'applied', fingerprint: 'x' + i, decided_at: iso((i + 2) * D - H), tests: [], bot: null, body: { title: 'Starší návrh ' + (i + 1), summary: 'Souhrn.', phase: 'launch', actions: [] } })),
]);
const zapisStyl = (radek, p) => { if (p.expected_updated_at !== radek.updated_at) throw new RpcError('EDIT_CONFLICT'); for (const k of ['status', 'image']) if (p[k] !== undefined) radek[k] = p[k]; radek.updated_at = new Date().toISOString(); return { ok: true, id: radek.id, updated_at: radek.updated_at }; };

// ---- Recenze ----
const recenze = s => (s.recenze ||= Array.from({ length: 140 }, (_, i) => ({ id: uuid(7300 + i), source: 'review', rating: [5, 5, 4, 5, 3, 5, 1][i % 7], name: LIDI[i % 6], body: T[i % 6], status: i < 9 ? 'pending' : i % 11 === 0 ? 'rejected' : 'approved', at: iso(i * 5 * H + H), updated: iso(i * 5 * H), email: i % 4 === 3 ? null : `zakaznik${i}@example.cz`, generations: i % 5 })));
const zed = s => (s.zed ||= {
  media: Array.from({ length: 14 }, (_, i) => ({ ref: 'up:' + uuid(7500 + i), kind: i % 3 === 1 ? 'image' : 'video', path: `m${i}.${i % 3 === 1 ? 'webp' : 'mp4'}`, bucket: 'feedback-videos', source: i % 2 ? 'mail' : 'upload', filename: `IMG_${i}.mov`, bytes: 9e6, at: iso(i * 9 * H + H), order: i === 4 || i === 5 ? '#3480' : i % 2 ? '#' + (3400 + i) : null, session: null, name: LIDI[i % 6], hidden: i === 13, pinned: i === 0 })),
  quotes: Array.from({ length: 6 }, (_, i) => ({ ref: `quote:zakaznik${i}@example.cz`, kind: 'quote', source: 'mail', name: LIDI[i] || 'Spokojený zákazník', body: T[i], at: iso(i * 11 * H), order: '#' + (3300 + i), session: null, consent: i < 3 ? 'true' : i === 5 ? 'false' : 'waiting', hidden: false, pinned: false })),
});

// ---- Videa ----
const video = (i, x) => ({ id: uuid(7700 + i), path: `v${i}.mp4`, email: `zakaznik${i}@example.cz`, order_name: '#' + (3380 + i), filename: `video-${i}.mov`, mime: 'video/quicktime', bytes: 42e6, status: 'pending', decided_by: null, decided_at: null, reject_reason: null, mini_code: null, mini_link: null, mini_ends_at: null, consent_at: iso(i * 7 * H), created_at: iso(i * 7 * H), uploaded_at: iso(i * 7 * H), error: null, draft_status: null, mail_sent_at: null, others: 0, others_approved: 0, known_order: null, ...x });
const videa = s => (s.videa ||= [video(1), video(2, { email: 'velmi.dlouha.adresa.zakaznika@velmidlouhadomena-ukazka.example.cz', others: 2, others_approved: 1, order_name: null }), video(3, { status: 'failed', error: 'Shopify kód nevytvořil.' }),
  ...Array.from({ length: 26 }, (_, i) => video(10 + i, { status: 'approved', mini_code: 'VIDEO-UKAZKA' + i, mini_link: 'https://nechsenakreslit.cz/discount/VIDEO', mini_ends_at: iso(-(9 - (i % 9)) * D), draft_status: ['sent', 'pending', 'failed', null][i % 4] })), video(50, { status: 'rejected' })]);
const cisla = r => ({ pending: r.filter(x => x.status === 'pending').length, approved: r.filter(x => x.status === 'approved').length, rejected: r.filter(x => x.status === 'rejected').length });

// ---- Návrhy webu a zálohy ----
const foto = (n, label, w, h) => ({ path: `p${n}.webp`, label, w, h });
const navrh = (i, x) => ({ id: uuid(7800 + i), title: 'Kratší cesta k nahrání fotky', summary: 'Tlačítko pro nahrání bude hned nahoře.', reason: 'Lidé na telefonu tlačítko nevidí bez posunutí.', warning: null, due_on: null, status: 'new', choice: null, images: [foto(i + 'a', 'Telefon', 390, 844), foto(i + 'b', 'Počítač', 1440, 900)], options: [{ id: 'a', label: 'Tlačítko nahoře', text: 'Nejrychlejší cesta.', recommended: true }, { id: 'b', label: 'Tlačítko dole', text: '' }], preview_url: 'https://nechsenakreslit.cz/?preview_theme_id=1', thread_url: 'https://claude.ai/chat/ukazka', created_at: iso(i * D), updated_at: iso(i * D), decided_by: null, decided_at: null, live_at: null, ...x });
const navrhy = s => (s.navrhy ||= [navrh(1, { due_on: new Date(now - 3 * D).toISOString().slice(0, 10), warning: 'Před Vánoci už web neměníme.' }), navrh(2, { title: 'Nová úvodní fotka', options: [], images: [] }), navrh(3, { status: 'approved', choice: 'a', title: 'Větší písmo v košíku' }), navrh(4, { status: 'live' }), navrh(5, { status: 'later' }), navrh(6, { status: 'rejected' })]);
const zalohy = s => (s.zalohy ||= { restores: [], themes: Array.from({ length: 14 }, (_, i) => ({ theme_id: 9000 + i, name: i ? `Pracovní téma ${i}` : 'NSL živý web s dlouhým názvem tématu 2026-12-24', role: i ? 'UNPUBLISHED' : 'MAIN', gone_at: i > 5 ? iso(i * D) : null, versions: i === 5 ? [] : Array.from({ length: i ? 3 : 47 }, (_, k) => ({ id: 100 * i + k + 1, name: i ? `Pracovní téma ${i}` : k > 20 ? 'NSL starší název' : 'NSL živý web s dlouhým názvem tématu 2026-12-24', taken_at: iso((k + i) * 7 * H), checked_at: iso(0), files: 412, bytes: 6.4e6 })) })) });

export const rpc = {
  admin_mail_outbox_list: (_, { state }) => maily(state),
  admin_mail_outbox_resolve: ({ p_id }, { state }) => { const i = maily(state).findIndex(m => m.id === p_id); if (i < 0) throw new RpcError('MAIL_NOT_RESOLVABLE'); maily(state).splice(i, 1); return { ok: true }; },
  admin_ops_failure_acks: (_, { state }) => (state.vyreseno ||= {}),
  admin_ops_failure_ack: ({ p_key, p_last_at, p_undo }, { state }) => { const a = (state.vyreseno ||= {}); if (p_undo) delete a[p_key]; else a[p_key] = { last_at: p_last_at, note: null, by: 'ukazka@example.cz', at: new Date().toISOString() }; return { key: p_key, undo: p_undo }; },
  admin_ops_failure_cases: ({ p_source }) => ({
    paid: [{ id: 'w1', shopify_order: '7000000000137', order_name: '#3489', email: 'zakaznik1@example.cz', status: 'needs_review', code: 'MISSING_PORTRAIT_REFERENCE', attempts: 3, at: iso(5 * H) }],
    shopify_fulfilment: [{ id: 5, shopify_order: '7000000000274', order_name: '#3488', action: 'fulfil', status: 'failed', attempts: 4, error: 'Order not found', at: iso(40 * 6e4) }],
    generation: Array.from({ length: 14 }, (_, i) => ({ id: uuid(7900 + i), session: uuid(500000 + i), kind: 'portrait', status: 'failed', stage: 'provider', code: 'SAFETY_REJECTED', attempt: 1, http: 400, item: null, at: iso(i * H), style: 'Akvarel' })), provider: [],
  })[p_source] ?? null,
  admin_shopify_sync_retry: () => ({ ok: true }),
  admin_styles: (_, { state }) => ({ collections: [['klasika', 'Klasika'], ['vanoce', 'Vánoce'], ['zabava', 'Zábava']].map(([id, label], sort) => ({ id, label, sort, enabled: true })), audiences: AUD.map(([id, label]) => ({ id, label, enabled: id !== 'man' })), styles: styly(state) }),
  admin_style_recent: ({ p_days }, { state }) => Object.fromEntries(styly(state).map((x, i) => [x.id, { generated: Math.max(0, (140 - i * 4) * p_days), orders: Math.max(0, 12 - i) }])),
  admin_style_bot_list: (_, { state }) => navrhyStylu(state),
  admin_director_decide: ({ p_id, p_approve }, { state }) => { const n = navrhyStylu(state).find(x => x.id === p_id); if (n.status !== 'review') throw new RpcError('DIRECTOR_ALREADY_DECIDED'); n.status = p_approve ? 'applied' : 'rejected'; n.decided_at = new Date().toISOString(); return { status: n.status, id: n.id }; },
  admin_style_save: ({ p }, { state }) => zapisStyl(styly(state).find(x => x.id === p.id), p),
  admin_variant_save: ({ p }, { state }) => zapisStyl(styly(state).flatMap(x => x.variants).find(x => x.id === p.id), p),
  admin_feedback: (_, { state }) => { const r = recenze(state); return { counts: { total: r.length, ...cisla(r), avg: 4.36, week: 33 }, rows: r }; },
  admin_feedback_moderate: ({ p_id, p_status }, { state }) => { const x = recenze(state).find(r => r.id === p_id); if (!x) throw new RpcError('FEEDBACK_NOT_FOUND'); x.status = p_status; return { id: p_id, status: p_status }; },
  admin_feedback_wall: (_, { state }) => zed(state),
  admin_feedback_wall_set: ({ p_ref, p_patch }, { state }) => { const x = [...zed(state).media, ...zed(state).quotes].find(y => y.ref === p_ref); Object.assign(x, p_patch, 'consent' in p_patch ? { consent: String(p_patch.consent) } : {}); return { ok: true }; },
  admin_feedback_wall_add: () => ({ ok: true }),
  admin_qr_videos: (_, { state }) => { const r = videa(state); return { rows: r, counts: cisla(r), auto_send_mail: !!state.mailHned, enabled: true }; },
  admin_qr_video_stuck: (_, { state }) => (state.nedokoncene ||= [{ id: uuid(7760), email: 'nedokoncil@example.cz', order_name: '#3399', known_order: null, created_at: iso(3 * H), progress_pct: 62, bytes: 310e6, upload_error: 'NETWORK' }]),
  admin_qr_video_stuck_close: (_, { state }) => { state.nedokoncene = []; return { ok: true }; },
  admin_qr_video_reject: ({ p_id }, { state }) => { const x = videa(state).find(v => v.id === p_id); if (!['pending', 'failed'].includes(x.status)) throw new RpcError('QR_VIDEO_NOT_PENDING'); x.status = 'rejected'; return { ok: true }; },
  admin_qr_video_reopen: ({ p_id }, { state }) => { videa(state).find(v => v.id === p_id).status = 'pending'; return { ok: true }; },
  admin_qr_video_config_set: ({ p_auto_send_mail }, { state }) => { state.mailHned = p_auto_send_mail; return { ok: true }; },
  admin_web_proposals: (_, { state }) => ({ rows: navrhy(state), pending: navrhy(state).filter(x => x.status === 'new').length }),
  admin_web_proposal_decide: ({ p_id, p_status, p_choice }, { state }) => Object.assign(navrhy(state).find(x => x.id === p_id), { status: p_status, choice: p_status === 'approved' ? p_choice : null }),
  admin_theme_backups: (_, { state }) => ({ at: new Date().toISOString(), last_run_at: iso(3 * 6e4), last_result: { errors: [] }, enabled: true, stored_bytes: 61e6, ...zalohy(state) }),
  admin_theme_restore: ({ p_snapshot_id }, { state }) => { const z = zalohy(state); if (z.restores.some(r => !['done', 'failed'].includes(r.status))) throw new RpcError('THEME_RESTORE_RUNNING'); const name = 'Obnoveno: záloha ' + p_snapshot_id; z.restores.unshift({ id: 1, snapshot_id: p_snapshot_id, name, status: 'queued', new_theme_id: null, requested_by: 'ukazka@example.cz', requested_at: new Date().toISOString(), error: null }); return { ok: true, id: 1, name }; },
};
export const fn = {
  'atelier-health': (_, { state }) => { const z = zdravi(state); return { ...z, failures: z.failures.filter(f => f.source !== 'supplier_mail' || maily(state).length) }; },
  'qr-video': ({ id }, { state }) => { const x = videa(state).find(v => v.id === id); if (!['pending', 'failed'].includes(x.status)) throw new RpcError('QR_VIDEO_NOT_PENDING'); Object.assign(x, { status: 'approved', mini_code: 'VIDEO-NOVY', mini_link: 'https://nechsenakreslit.cz/discount/VIDEO-NOVY', mini_ends_at: iso(-10 * D), draft_status: state.mailHned ? 'approved' : 'pending' }); return { ok: true, code: x.mini_code, draft_status: x.draft_status }; },
};
