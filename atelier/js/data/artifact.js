// Live data when Ateliér runs as a Claude artifact: read-only SQL through the viewer's Supabase connector,
// and Claude (the `sample` capability) for the Tužka conversation. Every query is a fixed SELECT; the only
// values spliced in are validated here (digits, a uuid, an integer). Nothing writes.
import { SUPABASE_PROJECT } from '../config.js';

const SERVER = 'Supabase', TOOL = 'execute_sql';
const PAID = "not i.is_test_order and i.payment_status='paid'";
const NAME = "(select r.shopify_order_name from private.order_recipients r where r.shopify_order_id=i.shopify_order_id)";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SQL = {
  overview: () => `select jsonb_build_object(
 'at', now(),
 'vyroba', (select coalesce(jsonb_object_agg(production_status, n), '{}'::jsonb) from (select i.production_status, count(*) n from public.order_items i where ${PAID} group by 1) x),
 'qc_nejstarsi', (select min(i.created_at) from public.order_items i where i.production_status='awaiting_qc' and ${PAID}),
 'qc_po_dnech', (select coalesce(jsonb_agg(jsonb_build_object('den', d, 'n', n) order by d), '[]'::jsonb) from (select (i.created_at at time zone 'Europe/Prague')::date d, count(*) n from public.order_items i where i.production_status='awaiting_qc' and ${PAID} group by 1) x),
 'zaseknute', (select coalesce(jsonb_agg(z order by z.od), '[]'::jsonb) from (select i.shopify_order_id id, ${NAME} cislo, i.production_status stav, i.qc_status qc, coalesce(i.hold_reason, i.qc_notes) duvod, min(i.updated_at) od, count(*) n from public.order_items i where ${PAID} and (i.production_status='blocked' or (i.production_status='ready_to_print' and i.updated_at < now() - interval '24 hours')) group by i.shopify_order_id, 3, 4, 5) z),
 'bez_gls', (select jsonb_build_object('polozek', count(*), 'objednavek', count(distinct i.shopify_order_id), 'nejstarsi', min(i.submitted_at), 'starsi_5_dni', count(distinct i.shopify_order_id) filter (where i.submitted_at < now() - interval '5 days')) from public.order_items i where i.production_status='submitted' and i.tracking_number is null and not i.is_test_order),
 'holdy', (select count(*) from private.shopify_order_holds where active),
 'gls_k_parovani', (select count(*) from private.supplier_tracking_lines where status='needs_review'),
 'shopify_sync_chyby', (select count(*) from private.shopify_fulfilment_sync where status='failed'),
 'posledni_predani', (select max(i.submitted_at) from public.order_items i where not i.is_test_order),
 'posledni_gls', (select max(created_at) from private.supplier_tracking_lines where status='applied'),
 'podpora', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from private.support_messages where direction='in' group by 1) x),
 'koncepty', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'predmet', d.subject, 'kategorie', d.category, 'jistota', d.confidence, 'stav', d.status, 'od', d.created_at, 'objednavka', m.shopify_order_name, 'akce', (select jsonb_agg(a.kind) from private.support_actions a where a.draft_id=d.id)) order by d.created_at), '[]'::jsonb) from private.support_drafts d join private.support_messages m on m.id=d.message_id where d.status in ('pending','needs_review','failed')),
 'dnes', jsonb_build_object(
   'objednavek', (select count(distinct i.shopify_order_id) from public.order_items i where ${PAID} and (i.created_at at time zone 'Europe/Prague')::date = (now() at time zone 'Europe/Prague')::date),
   'objednavek_vcera', (select count(distinct i.shopify_order_id) from public.order_items i where ${PAID} and (i.created_at at time zone 'Europe/Prague')::date = (now() at time zone 'Europe/Prague')::date - 1),
   'portretu', (select count(*) from public.generation_jobs j where j.kind='portrait' and j.status='completed' and (j.completed_at at time zone 'Europe/Prague')::date = (now() at time zone 'Europe/Prague')::date),
   'portretu_vcera', (select count(*) from public.generation_jobs j where j.kind='portrait' and j.status='completed' and (j.completed_at at time zone 'Europe/Prague')::date = (now() at time zone 'Europe/Prague')::date - 1),
   'gen_24h', (select jsonb_build_object('hotovo', count(*) filter (where j.status='completed'), 'selhalo', count(*) filter (where j.status='failed')) from public.generation_jobs j where j.kind='portrait' and j.created_at > now() - interval '24 hours')),
 'aktivita', (select coalesce(jsonb_agg(x order by x.kdy desc), '[]'::jsonb) from (
    (select date_trunc('hour', created_at) kdy, 'vyroba' typ, action co, actor kdo, count(*) n from private.fulfillment_actions where created_at > now() - interval '4 days' group by 1,3,4 order by 1 desc limit 14)
    union all
    (select date_trunc('hour', sent_at), 'podpora', case when auto then 'odpoved_auto' else 'odpoved_schvalena' end, case when auto then 'Tužka' else split_part(coalesce(approved_by,'?'), '@', 1) end, count(*) from private.support_drafts where status='sent' and sent_at > now() - interval '4 days' group by 1,3,4 order by 1 desc limit 14)) x)
) j`,
  orders: () => `select coalesce(jsonb_agg(x order by x.vytvoreno desc), '[]'::jsonb) j from (
 select i.shopify_order_id id, ${NAME} cislo, min(i.created_at) vytvoreno, count(*) polozek, jsonb_agg(distinct i.production_status) stavy, jsonb_agg(distinct i.payment_status) platby,
  bool_or(i.production_hold) hold, max(coalesce(i.hold_reason, i.qc_notes)) duvod, count(*) filter (where i.tracking_number is not null) s_gls, max(i.submitted_at) predano, max(i.updated_at) zmeneno,
  bool_or(coalesce(i.edit_note, '') <> '') uprava, (select r.country_code from private.order_recipients r where r.shopify_order_id=i.shopify_order_id) zeme
 from public.order_items i where not i.is_test_order group by i.shopify_order_id
 having bool_or(i.production_status not in ('fulfilled','cancelled')) or max(i.updated_at) > now() - interval '4 days') x`,
  order: id => `select jsonb_build_object(
 'objednavka', (select jsonb_build_object('cislo', r.shopify_order_name, 'shopify_id', r.shopify_order_id, 'jmeno', r.name, 'mesto', r.city, 'zeme', r.country_code, 'doprava', r.shipping_method, 'poznamka_zakaznika', left(r.customer_note, 400), 'vytvoreno', r.created_at) from private.order_recipients r where r.shopify_order_id=o.id),
 'polozky', (select jsonb_agg(jsonb_build_object('item', i.id, 'stav', i.production_status, 'qc', i.qc_status, 'platba', i.payment_status, 'hold', i.production_hold, 'duvod', coalesce(i.hold_reason, i.qc_notes), 'pozadavek_na_upravu', left(i.edit_note, 400), 'material', i.product_spec->>'material', 'rozmer_cm', i.product_spec->>'size_cm', 'original_px', concat(i.product_spec->>'original_width', 'x', i.product_spec->>'original_height'), 'revize', i.revision, 'tiskovy_soubor', i.print_file_path is not null, 'predano_tiskarne', i.submitted_at, 'gls', i.tracking_number, 'vytvoreno', i.created_at) order by i.created_at, i.id) from public.order_items i where i.shopify_order_id=o.id),
 'historie', (select jsonb_agg(jsonb_build_object('kdy', a.created_at, 'co', a.action, 'kdo', a.actor) order by a.created_at) from private.fulfillment_actions a join public.order_items i on i.id=a.order_item_id where i.shopify_order_id=o.id),
 'hold_shopify', (select jsonb_build_object('aktivni', h.active, 'zruseno', h.cancelled, 'refund', h.refund_seen, 'od', h.updated_at) from private.shopify_order_holds h where h.shopify_order_id=o.id),
 'shopify_sync', (select jsonb_agg(jsonb_build_object('akce', s.action, 'stav', s.status, 'chyba', s.last_error, 'kdy', s.updated_at)) from private.shopify_fulfilment_sync s where s.shopify_order_id=o.id),
 'zpravy', (select jsonb_agg(jsonb_build_object('id', m.id, 'kdy', m.received_at, 'smer', m.direction, 'predmet', m.subject, 'stav', m.status) order by m.received_at) from private.support_messages m where m.shopify_order_id=o.id)
) j from (select coalesce((select r.shopify_order_id from private.order_recipients r where r.shopify_order_name='#${id}' limit 1), '${id}') id) o`,
  inbox: () => `select coalesce(jsonb_agg(x order by x.kdy desc), '[]'::jsonb) j from (select m.id, m.received_at kdy, m.subject predmet, left(m.snippet, 160) uryvek, m.status stav, m.shopify_order_name objednavka, coalesce(nullif(m.from_name, ''), split_part(m.from_email, '@', 1)) od,
  (select jsonb_build_object('stav', d.status, 'kategorie', d.category, 'jistota', d.confidence, 'auto', d.auto, 'akce', (select jsonb_agg(a.kind) from private.support_actions a where a.draft_id=d.id)) from private.support_drafts d where d.message_id=m.id order by d.created_at desc limit 1) koncept
 from private.support_messages m where m.direction='in' and m.status <> 'system' order by m.received_at desc limit 150) x`,
  message: id => `select jsonb_build_object('id', m.id, 'predmet', m.subject, 'kdy', m.received_at, 'stav', m.status, 'objednavka', m.shopify_order_name, 'od', coalesce(nullif(m.from_name, ''), split_part(m.from_email, '@', 1)), 'email', m.from_email, 'sparovano', m.match_kind, 'text_zakaznika', left(m.body_text, 4000),
 'koncepty', (select jsonb_agg(jsonb_build_object('stav', d.status, 'kategorie', d.category, 'jistota', d.confidence, 'uvaha', left(d.reasoning, 800), 'predmet', d.subject, 'text', left(d.body_text, 4000), 'upraveno_clovekem', d.edited, 'auto', d.auto, 'vytvoreno', d.created_at, 'odeslano', d.sent_at, 'schvalil', split_part(coalesce(d.approved_by, ''), '@', 1), 'akce', (select jsonb_agg(jsonb_build_object('druh', a.kind, 'stav', a.status, 'parametry', a.params, 'chyba', a.error_code)) from private.support_actions a where a.draft_id=d.id)) order by d.created_at) from private.support_drafts d where d.message_id=m.id),
 'vlakno', (select jsonb_agg(jsonb_build_object('id', t.id, 'kdy', t.received_at, 'smer', t.direction, 'predmet', t.subject, 'stav', t.status) order by t.received_at) from private.support_messages t where t.thread_key = m.thread_key and t.thread_key is not null and t.id <> m.id)
) j from private.support_messages m where m.id='${id}'`,
  styles: () => `select jsonb_build_object(
 'collections', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'sort', t.sort_order, 'enabled', t.enabled) order by t.sort_order), '[]'::jsonb) from public.portrait_style_themes t),
 'audiences', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'enabled', c.enabled) order by c.sort_order), '[]'::jsonb) from public.portrait_style_categories c where c.id <> 'popular'),
 'styles', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.display_name, 'status', f.status, 'collection', f.collection, 'cover_url', f.cover_url, 'tagline', f.tagline, 'sort', f.sort_order, 'created_at', f.created_at, 'updated_at', f.updated_at,
   'examples_ready', (select count(*) from private.portrait_style_examples e where e.family_id = f.id and e.status = 'ready'),
   'has_reference', exists (select 1 from private.portrait_family_style_references r where r.family_id = f.id),
   'factory', (select jsonb_build_object('status', r.status) from private.portrait_style_factory_runs r where r.family_id = f.id limit 1),
   'generated_total', (select coalesce(sum(p.generated_total), 0) from private.portrait_style_popularity p join public.portrait_styles s on s.id = p.style_id where s.family_id = f.id),
   'variants', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.display_name, 'status', s.status, 'audience', s.audience, 'image', s.example_image_url, 'max_subjects', s.max_subjects, 'subject_type', s.subject_type,
      'generated_total', coalesce((select p.generated_total from private.portrait_style_popularity p where p.style_id = s.id), 0),
      'generated_7d', (select count(*) from public.generation_jobs j where j.style_id = s.id and j.kind = 'portrait' and j.status = 'completed' and j.completed_at >= now() - interval '7 days'),
      'orders', (select count(*) from public.order_items o join public.images i on i.id = o.image_id join public.generation_jobs j on j.id = i.generation_job_id where j.style_id = s.id and not o.is_test_order)
     ) order by s.status = 'live' desc, s.sort_order, s.id), '[]'::jsonb) from public.portrait_styles s where s.family_id = f.id)
  ) order by f.sort_order, f.display_name), '[]'::jsonb) from public.portrait_style_families f)) j`,
  styleRecent: d => `select coalesce(jsonb_object_agg(f.id, jsonb_build_object(
   'generated', (select count(*) from public.generation_jobs j join public.portrait_styles s on s.id = j.style_id where s.family_id = f.id and j.kind = 'portrait' and j.status = 'completed' and j.completed_at >= now() - make_interval(days => ${d})),
   'orders', (select count(*) from public.order_items o join public.images i on i.id = o.image_id join public.generation_jobs j on j.id = i.generation_job_id join public.portrait_styles s on s.id = j.style_id where s.family_id = f.id and not o.is_test_order and o.created_at >= now() - make_interval(days => ${d})))), '{}'::jsonb) j from public.portrait_style_families f`,
};

const MESSAGES = {
  no_mcp: 'Stránka teď nemá přístup ke konektorům. Otevřete ji přihlášený v claude.ai.',
  needs_reauth: 'Konektor Supabase potřebuje znovu přihlásit (claude.ai, Nastavení, Konektory).',
  server_not_connected: 'Konektor Supabase není připojený (claude.ai, Nastavení, Konektory).',
  selection_required: 'Máte víc konektorů Supabase. Vyberte jeden ve výzvě claude.ai a zkuste to znovu.',
  not_in_manifest: 'Stránka nemá povolený konektor Supabase. Povolte ho ve výzvě a zkuste to znovu.',
  approval_required: 'Čtení ze Supabase čeká na vaše povolení. Zkuste to znovu a povolte ho.',
  consent_required: 'Čtení ze Supabase čeká na vaše povolení. Zkuste to znovu a povolte ho.',
  blocked_by_policy: 'Pravidla organizace tento konektor pro stránku blokují.',
  server_unavailable: 'Supabase teď neodpovídá. Zkuste to za chvíli znovu.',
  response_too_large: 'Odpověď byla příliš velká.',
  parse: 'Odpověď konektoru se nepodařilo přečíst.',
};
export class DataError extends Error { constructor(code, detail) { super(MESSAGES[code] || (code === 'tool_error' ? 'Dotaz selhal: ' + String(detail || '').slice(0, 200) : 'Data se nepodařilo načíst' + (detail ? ': ' + String(detail).slice(0, 160) : '.'))); this.code = code; } }

let mcpP, sampleP;
const cap = name => (window.claude?.use ? window.claude.use(name) : Promise.resolve(null)).catch(() => null);
const getMcp = () => (mcpP ||= cap('mcp'));

function parseRows(payload) {
  if (Array.isArray(payload)) return payload;
  let text = typeof payload === 'string' ? payload : payload && typeof payload.result === 'string' ? payload.result : null;
  if (text == null && payload && Array.isArray(payload.result)) return payload.result;
  if (text == null) text = JSON.stringify(payload ?? '');
  const m = text.match(/<untrusted-data-[0-9a-f-]+>\s*(\[[\s\S]*\])\s*<\/untrusted-data-/);
  return JSON.parse(m ? m[1] : text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
}
async function query(sql, retried) {
  const mcp = await getMcp();
  if (!mcp) throw new DataError('no_mcp');
  try {
    const res = await mcp.callTool(SERVER, TOOL, { project_id: SUPABASE_PROJECT, query: sql }, { cache: false });
    const rows = parseRows(res.payload ?? res.content?.find(c => c.type === 'text')?.text);
    return rows[0]?.j ?? rows;
  } catch (e) {
    if (e instanceof DataError) throw e;
    if (e instanceof SyntaxError) throw new DataError('parse');
    if (e?.retryable && !retried) { await new Promise(r => setTimeout(r, Math.min(e.retryAfterMs || 1500, 8000) + Math.random() * 500)); return query(sql, true); }
    throw new DataError(e?.code || 'upstream_error', e?.message);
  }
}

export const session = async () => ({ step: 'ok', who: { email: 'artifact', role: 'viewer' } });
export const signIn = async () => {}, verifyTotp = async () => {}, signOut = async () => {};

export const overview = () => query(SQL.overview());
export const orders = () => query(SQL.orders());
export const order = id => { const n = String(id ?? '').replace(/[^0-9]/g, ''); if (n.length < 3 || n.length > 20) throw new DataError('bad', 'číslo objednávky'); return query(SQL.order(n)); };
export const inbox = () => query(SQL.inbox());
export const message = id => { if (!UUID.test(String(id))) throw new DataError('bad', 'id zprávy'); return query(SQL.message(id)); };
export const styles = () => query(SQL.styles());
export const styleRecent = days => query(SQL.styleRecent(Math.max(1, Math.min(365, Math.round(Number(days)) || 7))));

// Claude for the Tužka conversation. Memoryless: the caller sends instructions + history each time.
export async function ask(messages, opts = {}) {
  const sample = await (sampleP ||= cap('sample'));
  if (!sample) throw new DataError('no_sample', 'rozhovor tu není dostupný');
  try { return await sample(messages, { cache: false, modelTier: 'default', ...opts }); }
  catch (e) { throw new DataError(e?.code || 'sample', e?.code === 'rate_limited' ? 'moc dotazů najednou, zkuste to za chvíli' : e?.code === 'not_granted' ? 'rozhovor potřebuje vaše povolení' : e?.message); }
}
