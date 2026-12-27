// Zkoušky živého režimu: node tools/zive/spust.mjs [oblast,oblast] [část názvu|jiná část]   (běží na vymyšleném serveru, nic neposílá ven)
// Každý soubor v testy/ exportuje `testy` = { 'co má platit': async ({ open, RpcError, ok, eq }) => { … } }.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { open, closeBrowser, RpcError } from './server.mjs';
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'testy'), jen = process.argv[2]?.split(','), nazev = process.argv[3] && new RegExp(process.argv[3], 'i');
const ok = (v, msg) => { if (!v) throw new Error(msg || 'neplatí'); };
const eq = (a, b, msg) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${msg || 'nesedí'}: je ${x}, má být ${y}`); };
const queue = [];
for (const f of readdirSync(DIR).filter(x => x.endsWith('.mjs')).sort()) {
  const area = f.replace('.mjs', ''); if (jen && !jen.includes(area)) continue;
  for (const [name, fn] of Object.entries((await import(path.join(DIR, f))).testy)) if (!nazev || nazev.test(name)) queue.push({ area, name, fn });
}
const total = queue.length; let bad = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let t; (t = queue.shift());) {
    const opened = [];
    const run = async o => { const x = await open(o); opened.push(x); return x; };
    try {
      await Promise.race([t.fn({ open: run, RpcError, ok, eq }), new Promise((_, n) => setTimeout(() => n(new Error('trvalo přes 40 s')), 40000))]);
      const errs = opened.flatMap(x => x.errors); if (errs.length) throw new Error('chyby v konzoli: ' + errs.slice(0, 2).join(' | ').slice(0, 400));
      console.log(`  v pořádku  ${t.area}: ${t.name}`);
    } catch (e) { bad++; console.log(`  CHYBA      ${t.area}: ${t.name}\n             ${String(e.message).split('\n')[0]}`); }
    for (const x of opened) await x.close().catch(() => {});
  }
}));
await closeBrowser();
console.log(`\n${total - bad} z ${total} v pořádku, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(bad ? 1 : 0);
