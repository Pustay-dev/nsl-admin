// Single source of truth. State lives in memory + localStorage; every number on every screen comes from the selectors here.
import { seed, TEAM, ME, PRODUCTS, SHIPPING_COST, AI_UNIT } from './seed.js';
import { dayKey, startOfDay, DAY } from './format.js';
import { LIVE } from './config.js';

const KEY = 'nk-studio:v1';
// Demo clock: the sample day always "starts" at 9:40 at the earliest, so the morning queue makes sense at any hour.
const morning = (() => { const d = new Date(); d.setHours(9, 40, 0, 0); return d.getTime(); })();
const offset = Math.max(0, morning - Date.now());
export const now = () => Date.now() + offset;

const TASKS_KEY = 'nk-studio:tasks';
let state = load();
if (LIVE) { try { state.tasks = JSON.parse(localStorage.getItem(TASKS_KEY)) || []; } catch { state.tasks = []; } }
const subs = new Set();
const history = [];

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v === 1 && s.seedDay === dayKey(now())) return s;
  } catch { /* fall through to a fresh seed */ }
  return seed(now());
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); if (LIVE) localStorage.setItem(TASKS_KEY, JSON.stringify(state.tasks)); } catch { /* private mode: memory only */ } }

export const get = () => state;
export const subscribe = fn => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach(fn => fn(state));

// commit(fn) mutates state; with undo the previous state is kept for "Zpět"
export function commit(fn, { undo = true } = {}) {
  if (undo) { history.push(JSON.stringify(state)); if (history.length > 30) history.shift(); }
  fn(state); save(); emit();
}
export const historySize = () => history.length;
export function undo() { const prev = history.pop(); if (!prev) return false; state = JSON.parse(prev); save(); emit(); return true; }
export function resetDemo() { const tasks = state.tasks; history.length = 0; state = seed(now()); if (LIVE) state.tasks = tasks; save(); emit(); }

// ---------- lookups ----------
export { TEAM, ME, PRODUCTS, AI_UNIT, SHIPPING_COST };
export const member = id => TEAM.find(m => m.id === id);
export const product = id => PRODUCTS.find(p => p.id === id);
export const customer = id => state.customers.find(c => c.id === id);
export const order = id => state.orders.find(o => o.id === id);
export const style = id => state.styles.find(s => s.id === id);
export const thread = id => state.threads.find(t => t.id === id);
export const service = id => state.services.find(s => s.id === id);

export const STATUS = {
  kontrola: { label: 'Ke kontrole', tone: 'lilac' },
  uprava: { label: 'K úpravě', tone: 'warn' },
  tisk: { label: 'V tisku', tone: 'info' },
  odeslano: { label: 'Odesláno', tone: 'ok' },
  doruceno: { label: 'Doručeno', tone: 'neutral' },
};
export const THREAD_STATUS = { nove: 'Čeká na odpověď', odpovezeno: 'Odpovězeno', vyrizeno: 'Vyřízeno' };

// ---------- selectors ----------
export const todayKey = () => dayKey(now());
export const paidOn = key => state.orders.filter(o => dayKey(o.paidAt) === key);
export const PRINT_HOURS = 2;
// printed and packed: in a batch sent at least PRINT_HOURS ago
export const readyToShip = () => { const done = new Map(state.batches.map(b => [b.id, b.sentAt + PRINT_HOURS * 36e5 <= now()])); return state.orders.filter(o => o.status === 'tisk' && done.get(o.batchId) !== false); };
export const batchQueue = () => state.orders.filter(o => o.status === 'kontrola').sort((a, b) => a.paidAt - b.paidAt);
export const needsReply = () => state.threads.filter(t => t.status === 'nove');
export const unreadCount = () => needsReply().length;

export function dayRow(key) {
  const os = paidOn(key);
  const revenue = os.reduce((s, o) => s + o.total, 0);
  const ads = state.adSpend[key] || 0;
  const ai = Math.round((state.gens[key] || 0) * AI_UNIT);
  const prod = os.reduce((s, o) => s + product(o.productId).cost + SHIPPING_COST, 0);
  return { key, t: new Date(key + 'T12:00:00').getTime(), orders: os.length, revenue, ads, ai, prod, gens: state.gens[key] || 0, margin: revenue - ads - ai - prod };
}
export function financeRows(days) {
  const t0 = startOfDay(now());
  return Array.from({ length: days }, (_, i) => dayRow(dayKey(t0 - (days - 1 - i) * DAY)));
}
export function kpis() {
  const t = dayRow(todayKey()), y = dayRow(dayKey(startOfDay(now()) - DAY));
  return { t, y };
}
export function customerStats(id) {
  const os = state.orders.filter(o => o.customerId === id).sort((a, b) => b.paidAt - a.paidAt);
  return { orders: os, count: os.length, total: os.reduce((s, o) => s + o.total, 0), last: os[0]?.paidAt, threads: state.threads.filter(t => t.customerId === id) };
}
export function styleStats(id, days = 30) {
  const from = startOfDay(now()) - (days - 1) * DAY;
  const os = state.orders.filter(o => o.style === id && o.paidAt >= from);
  return { count: os.length, revenue: os.reduce((s, o) => s + o.total, 0), returns: os.filter(o => o.returnReason).length };
}

// ---------- actions ----------
const ev = (o, k, text, t = now()) => o.events.push({ t, k, text });

export const actions = {
  // focus board
  toggleTask: id => commit(s => { const t = s.tasks.find(x => x.id === id); t.done = !t.done; }),
  pinTask: id => commit(s => { const t = s.tasks.find(x => x.id === id); t.pinned = !t.pinned; }),
  addTask: (title, who = [ME]) => commit(s => { s.tasks.push({ id: 'k' + Date.now().toString(36), title, who, pinned: false, done: false }); }),
  // teammates' changes from the server: older snapshots would bring back the pre-sync list on Zpět and wipe their work, so drop them
  replaceTasks: list => { history.length = 0; commit(s => { s.tasks = list; }, { undo: false }); },
  removeTask: id => commit(s => { s.tasks = s.tasks.filter(x => x.id !== id); }),
  moveTask: (id, toIndex) => commit(s => { const i = s.tasks.findIndex(x => x.id === id); const [t] = s.tasks.splice(i, 1); s.tasks.splice(Math.max(0, Math.min(toIndex, s.tasks.length)), 0, t); }),
  cycleAssignee: (id, mid) => commit(s => { const t = s.tasks.find(x => x.id === id); t.who = t.who.includes(mid) ? (t.who.length > 1 ? t.who.filter(w => w !== mid) : t.who) : [...t.who, mid]; }),

  // batch review
  startReview: () => commit(s => {
    const ids = batchQueue().map(o => o.id);
    if (!s.review || !s.review.ids.length) { s.review = { ids, idx: 0, decisions: {}, startedAt: now() }; return; }
    const r = s.review, wasSummary = r.idx >= r.ids.length;
    r.ids = r.ids.filter(id => ids.includes(id)); // drop orders that left the queue elsewhere
    for (const d of Object.keys(r.decisions)) if (!r.ids.includes(d)) delete r.decisions[d];
    const added = ids.filter(id => !r.ids.includes(id));
    if (added.length) { r.ids.push(...added); if (wasSummary) r.idx = r.ids.indexOf(added[0]); }
    r.idx = Math.min(r.idx, r.ids.length);
  }, { undo: false }),
  reviewGo: idx => commit(s => { s.review.idx = Math.max(0, Math.min(idx, s.review.ids.length)); }, { undo: false }),
  decide: (id, d, reason = '') => commit(s => {
    s.review.decisions[id] = { d, reason };
    const next = s.review.ids.findIndex((x, i) => i > s.review.ids.indexOf(id) && !s.review.decisions[x]);
    const any = s.review.ids.findIndex(x => !s.review.decisions[x]);
    s.review.idx = next >= 0 ? next : any >= 0 ? any : s.review.ids.length; // length = summary
  }),
  clearDecision: id => commit(s => { delete s.review.decisions[id]; s.review.idx = s.review.ids.indexOf(id); }),
  sendBatch: () => {
    let result = null;
    commit(s => {
      const r = s.review, t = now(), id = 'V' + dayKey(t).slice(5).replace('-', '') + (s.batches.some(b => b.id.startsWith('V' + dayKey(t).slice(5).replace('-', ''))) ? '-' + (s.batches.filter(b => b.id.startsWith('V' + dayKey(t).slice(5).replace('-', ''))).length + 1) : '');
      const ok = r.ids.filter(x => r.decisions[x]?.d === 'ok'), back = r.ids.filter(x => r.decisions[x]?.d === 'back');
      for (const oid of ok) { const o = s.orders.find(x => x.id === oid); o.status = 'tisk'; o.batchId = id; ev(o, 'review', 'Portrét schválen v kontrole', t - 1000); ev(o, 'print', 'Odesláno do tisku ve várce ' + id, t); }
      for (const oid of back) { const o = s.orders.find(x => x.id === oid); o.status = 'uprava'; o.returnReason = r.decisions[oid].reason; ev(o, 'return', 'Vráceno k úpravě: ' + o.returnReason, t); }
      if (ok.length) s.batches.unshift({ id, sentAt: t, orderIds: ok, by: ME });
      const svc = s.services.find(x => x.id === 'tisk'); if (ok.length) { svc.note = 'Várka ' + id + ' převzata (' + ok.length + ' ks), tisk začne do hodiny.'; svc.lastCheck = t; }
      result = { id: ok.length ? id : null, ok: ok.length, back: back.length };
      s.lastSent = result; s.review = null;
    });
    return result;
  },

  // orders
  redraftReady: id => commit(s => { const o = s.orders.find(x => x.id === id); o.status = 'kontrola'; ev(o, 'redraft', 'Nový návrh připraven, zpět ke kontrole'); o.returnReason = o.returnReason; }),
  markShipped: id => commit(s => { const o = s.orders.find(x => x.id === id); o.status = 'odeslano'; o.tracking = 'Z' + String(4890000 + Math.floor(Math.random() * 9999)); ev(o, 'ship', 'Předáno Zásilkovně · ' + o.tracking); }),
  markDelivered: id => commit(s => { const o = s.orders.find(x => x.id === id); o.status = 'doruceno'; ev(o, 'done', 'Doručeno na výdejní místo'); }),
  addOrderNote: (id, text) => commit(s => { const o = s.orders.find(x => x.id === id); ev(o, 'note', 'Poznámka týmu: ' + text); }),

  // inbox
  reply: (id, text) => commit(s => { const t = s.threads.find(x => x.id === id); t.messages.push({ from: 'team', by: ME, t: now(), text }); t.status = 'odpovezeno'; }),
  resolve: id => commit(s => { s.threads.find(x => x.id === id).status = 'vyrizeno'; }),
  reopen: id => commit(s => { s.threads.find(x => x.id === id).status = 'nove'; }),
  newThread: (customerId, orderId) => { let tid; commit(s => { tid = 't' + Date.now().toString(36); s.threads.unshift({ id: tid, customerId, orderId, status: 'odpovezeno', subject: orderId ? 'K objednávce ' + orderId : 'Zpráva od týmu', messages: [], draft: true }); }, { undo: false }); return tid; },

  // styles
  toggleStyle: id => commit(s => { const st = s.styles.find(x => x.id === id); st.status = st.status === 'live' ? 'paused' : 'live'; }),
  addStyle: (name, desc) => { let id; commit(s => { id = 's' + Date.now().toString(36); s.styles.push({ id, name, desc, status: 'draft', since: 0 }); }); return id; },

  // operations
  runChecks: () => commit(s => {
    const t = now(); let ok = 0, warn = 0, bad = 0;
    for (const sv of s.services) { sv.lastCheck = t; sv.latency = sv.latency ? Math.round(sv.latency * (0.85 + Math.random() * 0.3)) : 0; if (sv.status === 'ok') ok++; else if (sv.status === 'warn') warn++; else bad++; }
    s.checks.unshift({ t, ok, warn, bad, by: ME });
  }, { undo: false }),
  resolveIncident: id => commit(s => { const i = s.incidents.find(x => x.id === id); i.resolved = now(); const sv = s.services.find(x => x.id === i.service); sv.status = 'ok'; sv.note = 'Vyřešeno: ' + i.title.toLowerCase() + '.'; }),
};
