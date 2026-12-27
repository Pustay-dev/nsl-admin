// Napodobený server pro živý režim adminu (?data=api) bez přihlášení a bez opravdových dat.
// Ukázková data (mock.js) živé obrazovky nezkoušejí; tady běží skutečný api.js a jen odpovědi Supabase jsou vymyšlené.
//
//   import { open } from './server.mjs';
//   const t = await open({ device: 'iPhone 15 Pro', route: 'varka' });   // { page, calls, errors, missing, close }
//
// Odpovědi: tools/zive/data/<oblast>.mjs exportuje `rpc` = { admin_xyz: (args, ctx) => odpověď } a `fn` = { 'jmeno-edge-funkce': (body, ctx) => odpověď }.
// Chyba serveru: throw new RpcError('KOD'). Zpoždění: open({ delay: 1500 }) nebo open({ delay: { admin_xyz: 4000 } }).
// Výpadek nebo jiná odpověď jen pro jeden test: open({ rpc: { admin_xyz: () => { throw new RpcError('X'); } } }).
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

export class RpcError extends Error {}
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.ZIVE_ROOT || path.join(HERE, '../../atelier'); // složka s adminem, dá se zkoušet i starší verze
const ORIGIN = 'https://admin.test', SB = 'https://nfurbsycuufhfgfnaiej.supabase.co';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function handlers() {
  const rpc = {}, fn = {};
  for (const f of readdirSync(path.join(HERE, 'data')).filter(x => x.endsWith('.mjs')).sort()) {
    const m = await import(path.join(HERE, 'data', f));
    Object.assign(rpc, m.rpc); Object.assign(fn, m.fn);
  }
  return { rpc, fn };
}
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function session(role) {
  const exp = Math.floor(Date.now() / 1000) + 36000, email = 'ukazka@example.cz', id = '00000000-0000-4000-8000-000000000001';
  const user = { id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
  const token = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: id, email, role: 'authenticated', aal: 'aal2', amr: [{ method: 'totp', timestamp: exp - 36000 }], session_id: id, exp }), 'x'].join('.');
  return { user, stored: { access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 36000, expires_at: exp, user }, who: { member: true, email, role } };
}
// Obrázek místo portrétu: barevná plocha s názvem souboru, ať je na snímku poznat, co se kde ukázalo.
const picture = p => { let h = 0; for (const c of p) h = (h * 31 + c.charCodeAt(0)) % 360; return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="hsl(${h} 45% 72%)"/><circle cx="200" cy="230" r="95" fill="hsl(${h} 40% 88%)"/><path d="M60 600q0-220 140-220t140 220z" fill="hsl(${h} 45% 45%)"/></svg>`; };

let shared = null;
export const browser = () => (shared ||= chromium.launch()); // slib, ne výsledek: souběžná otevření sdílejí jeden prohlížeč
export async function closeBrowser() { const b = await shared; shared = null; await b?.close(); }

export async function open({ device = 'pc', route = 'dnes', role = 'owner', theme = 'dark', delay = 0, rpc = {}, fn = {}, wait = 900, context = {} } = {}) {
  const b = await browser(), base = await handlers(), H = { rpc: { ...base.rpc, ...rpc }, fn: { ...base.fn, ...fn } };
  const opts = device === 'pc' ? { viewport: { width: 1440, height: 900 } } : device === 'tablet' ? { viewport: { width: 1024, height: 768 }, hasTouch: true } : { ...devices[device], deviceScaleFactor: 1 };
  const ctx = await b.newContext({ ...opts, locale: 'cs-CZ', timezoneId: 'Europe/Prague', reducedMotion: 'reduce', ...context });
  const s = session(role), calls = [], errors = [], missing = new Set(), state = {};
  await ctx.addInitScript(([auth, th]) => { try { sessionStorage.setItem('nk-studio:data', 'api'); localStorage.setItem('nsl-admin-auth', auth); if (!localStorage.getItem('atelier.look')) localStorage.setItem('atelier.look', JSON.stringify({ theme: th })); } catch { /* */ } }, [JSON.stringify(s.stored), theme]);
  await ctx.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url());
    if (u.origin === ORIGIN) {
      if (u.pathname === '/atelier/') { return r.fulfill({ contentType: 'text/html', body: readFileSync(path.join(ROOT, 'index.html'), 'utf8') }); }
      const file = path.join(ROOT, u.pathname.replace(/^\/atelier\//, ''));
      try { return await r.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: readFileSync(file) }); } catch { errors.push('404 ' + u.pathname); return r.fulfill({ status: 404, body: '' }); }
    }
    if (u.origin !== SB) { if (q.resourceType() === 'image') return r.fulfill({ contentType: 'image/svg+xml', body: picture(u.pathname) }); missing.add('host ' + u.host + u.pathname); return r.abort(); }
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const json = (body, status = 200) => r.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body ?? null) });
    const m = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/), f = u.pathname.match(/^\/functions\/v1\/([\w-]+)/);
    const body = () => { try { return JSON.parse(q.postData() || '{}'); } catch { return {}; } };
    if (m || f) {
      const name = (m || f)[1], h = (m ? H.rpc : H.fn)[name], args = body();
      calls.push({ name, args, at: Date.now() });
      const d = typeof delay === 'number' ? delay : delay[name] || 0; if (d) await new Promise(z => setTimeout(z, d));
      if (name === 'admin_whoami' && !rpc.admin_whoami) return json(s.who);
      if (!h) { missing.add((m ? 'rpc ' : 'fn ') + name); return json({ message: 'NOT_DEPLOYED_RPC (v napodobeném serveru chybí ' + name + ')' }, 404); }
      try { return json(await h(args, { state, calls, role })); }
      catch (e) { if (!(e instanceof RpcError)) errors.push(`fixture ${name}: ${e.stack}`); return json(m ? { code: 'P0001', message: e.message } : { error: e.message }, 400); }
    }
    if (u.pathname.startsWith('/auth/v1/user')) return json(s.user);
    if (u.pathname.startsWith('/auth/v1/token')) return json(s.stored);
    if (u.pathname.startsWith('/auth/v1/logout')) return r.fulfill({ status: 204, headers: CORS });
    const sg = u.pathname.match(/^\/storage\/v1\/object\/sign\/([\w-]+)$/);
    if (sg && q.method() === 'POST') return json((body().paths || []).map(p => ({ path: p, signedURL: `/object/sign/${sg[1]}/${p}?token=x`, error: null })));
    if (u.pathname.startsWith('/storage/v1/')) { if (q.method() !== 'GET') { calls.push({ name: 'storage ' + q.method(), args: u.pathname, at: Date.now() }); return json({ Key: u.pathname, path: u.pathname }); }
      return r.fulfill({ headers: CORS, contentType: 'image/svg+xml', body: picture(u.pathname) }); }
    missing.add(q.method() + ' ' + u.pathname); return json({ message: 'není v napodobeném serveru' }, 404);
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('js ' + (e.stack || e.message)));
  page.on('console', m => { if (m.type() === 'error' && !/WebSocket|ERR_|status of 40/.test(m.text())) errors.push('konzole ' + m.text()); });
  await page.goto(`${ORIGIN}/atelier/?data=api#/${route}`);
  await page.waitForSelector('#app .main, #app .gate', { timeout: 15000 });
  await page.waitForTimeout(wait);
  return { page, ctx, calls, errors, missing, state, go: async (r, ms = 700) => { await page.evaluate(x => { location.hash = '#/' + x; }, r); await page.waitForTimeout(ms); }, close: () => ctx.close() };
}
