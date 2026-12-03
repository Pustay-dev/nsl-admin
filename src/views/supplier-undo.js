// Undo a KvikTisk handoff: "Zrušit odeslání" during the 3-minute window before the ZIP leaves,
// "Vrátit z tisku" after it left (back to "Ke kontrole" + "please do not print" draft in Inbox), "Uvolnit" for a manual hold.
// DB: migration 20261203170000_supplier_send_undo.sql (nechsenakreslit repo).
import { html, useEffect, useState, confirm, useLoad, usePoll } from '../ui.js';
import { rpc } from '../api.js';
import { toast } from '../store.js';
import { go } from '../router.js';

const ERRORS = {
  SUPPLIER_SEND_IN_PROGRESS: 'ZIP se právě odesílá nebo čeká na ověření. Nejdřív ho vyřešte v panelu Předání do KvikTisku.',
  ALREADY_SENT_USE_RECALL: 'Už odešlo. Použijte „Vrátit z tisku“.',
  SEND_NOT_PENDING: 'Objednávka už nečeká na odeslání.',
  NOTHING_TO_RECALL: 'Nic z objednávky není v tisku.',
  ORDER_ALREADY_SHIPPED: 'Objednávka už je odeslaná zákazníkovi.',
  NO_RELEASABLE_HOLD: 'Žádné ruční pozastavení k uvolnění.',
  ORDER_PRODUCTION_ON_HOLD: 'Objednávka je pozastavená v Shopify (storno/refundace).',
  SUPPLIER_ADDRESS_MISSING: 'Chybí adresa KvikTisku.',
  ADMIN_ROLE_INSUFFICIENT: 'Na tohle potřebujete roli editor.',
};
const msg = e => ERRORS[e?.code] || ERRORS[e?.message] || e?.message || 'Akce se nezdařila.';
// A hold a person wrote (system holds are upper-case codes such as REFUND_REVIEW_REQUIRED).
export const manualHold = h => typeof h === 'string' && h.trim() !== '' && !/^[A-Z0-9_]+$/.test(h);

export function useSupplierSendPending(editor) {
  const pending = useLoad(() => editor ? rpc('admin_supplier_send_pending') : Promise.resolve([]), [editor]);
  usePoll(() => pending.reload(true), (pending.data || []).length ? 5000 : 15000);
  return pending;
}

function useNow(on) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [on]);
  return now;
}
const left = (t, now) => { const s = Math.max(0, Math.ceil((new Date(t) - now) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// Order row, status cell: countdown + cancel while a manually queued order waits.
export function SupplierSendTag({ orderId, pending, editor, onChanged }) {
  const [busy, setBusy] = useState(false);
  const row = (pending?.data || []).find(p => p.shopify_order === orderId);
  const now = useNow(!!row);
  if (!row) return null;
  const due = new Date(row.send_at) <= now;
  const cancel = async e => {
    e.stopPropagation();
    if (!await confirm({
      title: 'Zrušit odeslání ' + (row.order_name || '') + '?',
      body: 'ZIP do KvikTisku neodejde. Objednávka se vrátí do kontroly kvality a automaticky se znovu neschválí.',
      ok: 'Zrušit odeslání', danger: true,
    })) return;
    setBusy(true);
    try {
      await rpc('admin_supplier_cancel_send', { p_order: orderId });
      toast('Odeslání ' + (row.order_name || '') + ' zrušeno. Nic neodešlo.');
    } catch (error) { toast(msg(error), 'warn', 8000); }
    finally { setBusy(false); pending.reload(true); onChanged(); }
  };
  return html`<span class="tiny amber" style="display:block;margin-top:3px">${due ? 'Odesílá se KvikTisku…' : 'Odejde KvikTisku za ' + left(row.send_at, now)}
    ${editor && html` <button class="btn sm danger" style="margin-left:4px;padding:1px 8px" disabled=${busy} onClick=${cancel}>Zrušit odeslání</button>`}</span>`;
}

// Expanded order: recall after sending, release a manual hold.
export function SupplierUndoRow({ g, editor, onChanged }) {
  const [busy, setBusy] = useState(false);
  if (!editor || g.test) return null;
  const sent = g.items.filter(o => o.production === 'submitted');
  const held = g.items.filter(o => o.hold && manualHold(o.hold));
  if (!sent.length && !held.length) return null;
  const act = async fnc => { setBusy(true); try { await fnc(); } catch (error) { toast(msg(error), 'warn', 8000); } finally { setBusy(false); onChanged(); } };
  const recall = async () => {
    const ok = await confirm({
      title: 'Vrátit ' + (g.name || '') + ' z tisku?',
      body: 'Objednávka bude zase „Ke kontrole“ (lze nahrát nový obrázek). KvikTisku znovu odejde až po nové kontrole. V Inboxu se připraví mail KvikTisku „prosím netiskněte“ — odejde až po schválení.',
      input: 'Důvod (do Inboxu a logu)', ok: 'Vrátit z tisku', danger: true,
    });
    if (!ok) return;
    await act(async () => {
      const r = await rpc('admin_supplier_recall', { p_order: g.id, p_reason: ok.value?.trim() || null });
      toast(r.already ? 'Už vráceno. Mail KvikTisku čeká v Inboxu.' : 'Vráceno, objednávka je zase Ke kontrole. Schvalte mail KvikTisku v Inboxu.', 'ok', 8000);
    });
  };
  const release = async () => {
    if (!await confirm({
      title: 'Uvolnit pozastavení ' + (g.name || '') + '?',
      body: 'Důvod: ' + held.map(o => o.hold).join(' · ') + '. Po uvolnění půjde objednávku znovu zkontrolovat a odeslat.',
      ok: 'Uvolnit',
    })) return;
    await act(async () => { await rpc('admin_supplier_release_hold', { p_order: g.id }); toast('Pozastavení uvolněno.'); });
  };
  return html`<tr class="og-item"><td></td><td colspan="5"><div class="row wrap" style="gap:8px;align-items:center">
    ${sent.length > 0 && html`<button class="btn sm danger" disabled=${busy} onClick=${recall}>Vrátit z tisku</button>
      <span class="tiny dim">${sent.length} ${sent.length === 1 ? 'portrét' : 'portréty'} v tisku KvikTisku</span>`}
    ${held.length > 0 && html`<button class="btn sm" disabled=${busy} onClick=${release}>Uvolnit pozastavení</button>`}
    <button class="btn sm ghost" onClick=${() => go('inbox')}>Inbox</button>
  </div></td></tr>`;
}
