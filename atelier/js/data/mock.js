// Sample data with the same shapes the live RPCs return. No network, no sign-in.
import { OVERVIEW, ORDERS, INBOX, orderDetail, messageDetail } from './fixtures/tuzka.js';
import { COLLECTIONS, AUDIENCES, STYLES } from './fixtures/styles.js';

const wait = (v, ms = 120) => new Promise(r => setTimeout(() => r(structuredClone(v)), ms));

export const session = async () => ({ step: 'ok', who: { email: 'ukazka@studio', role: 'owner' } });
export const signIn = async () => {};
export const verifyTotp = async () => {};
export const signOut = async () => {};

export const styles = () => wait({ collections: COLLECTIONS, audiences: AUDIENCES, styles: STYLES.map(({ r7, ...s }) => s) });
// The snapshot only knows the last 7 days; other periods are scaled so the screen has something to show.
export const styleRecent = days => wait(Object.fromEntries(STYLES.map(s => [s.id, { generated: Math.round(s.r7.generated * days / 7), orders: Math.round(s.r7.orders * days / 7) }])));

export const overview = () => wait(OVERVIEW);
export const orders = () => wait(ORDERS);
export const order = id => wait(orderDetail(String(id).replace(/[^0-9]/g, '')));
export const inbox = () => wait(INBOX.map(({ text, odpoved, uvaha, ...m }) => m));
export const message = id => wait(messageDetail(id));
// QC queue in the shape of RPC admin_orders_with_fulfilment (one row per portrait). Read-only in mock mode.
const MAT = ['canvas', 'poster', 'canvas'], SIZE = ['30x40', '40x60', '20x30'];
export const items = async () => wait(ORDERS.flatMap(o => Array.from({ length: o.polozek }, (_, k) => ({ id: `00000000-0000-4000-9000-${o.id.slice(-4)}0000000${k}`, shopify_order_id: o.id, order_name: o.cislo,
  customer_name: 'Ukázkový zákazník', at: o.vytvoreno, production: o.stavy[k] || o.stavy[0], qc: 'pending', payment: 'paid', test: false, hold: o.hold ? o.duvod : null, has_file: true, revision: 1,
  material: MAT[k % 3], size: SIZE[(Number(o.id.slice(-2)) + k) % 3], qty: 1, style: 'royal-portrait', thumb: null, tracking: null, edit_note: o.uprava && !k ? 'Změnit barvu očí na modrou.' : null }))));
export const printUrl = async () => null;
export const signed = async () => null;
// No Claude outside the artifact: the conversation screen explains where it works.
export const ask = null;
