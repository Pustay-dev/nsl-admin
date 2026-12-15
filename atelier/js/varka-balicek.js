// Jednorázový balíček „Odeslat várku" (7. 12. 2026). Jakub portréty vizuálně zkontroloval; tady je jen schválí jedním
// kliknutím přes stejné hlídané RPC jako ruční kontrola (admin_order_qc). Databáze pak sama zařadí ZIP pro KvikTisk
// (jednou na objednávku, idempotentně) a n8n ho odešle. Nic jiného se nemění.
// Pevný seznam objednávek: nové objednávky, které Jakub neviděl, se sem nikdy nedostanou.
export const BALICEK = {
  nazev: 'Várka 7. 12.',
  pred: '2026-12-07T02:00:00Z', // jen položky zaplacené před kontrolou
  objednavky: ['#1213', '#1214', '#1218', '#1220', '#1222', '#1228', '#1230', '#1231', '#1232', '#1233', '#1234',
    '#1236', '#1237', '#1240', '#1241', '#1242', '#1243', '#1244', '#1245', '#1246', '#1247', '#1248', '#1249', '#1250', '#1251', '#1252',
    '#1253', '#1254', '#1255', '#1256', '#1257', '#1258', '#1261', '#1262', '#1263', '#1265', '#1266', '#1268', '#1269', '#1270', '#1271',
    '#1272', '#1273', '#1274', '#1275', '#1276', '#1277', '#1279', '#1281', '#1282', '#1283', '#1284', '#1285', '#1286', '#1287', '#1289',
    '#1290', '#1291', '#1292', '#1293', '#1294', '#1295', '#1297', '#1298', '#1299', '#1300', '#1301', '#1302', '#1303', '#1304', '#1305',
    '#1306', '#1308', '#1235', '#1307', '#1128', '#1161'],
  // Schválené už dřív, ale ZIP se nikdy nezařadil: jen zařadit k odeslání. (#1208 odešla 7. 12. 03:21.)
  zaradit: [
    { o: '#1085', id: 'cf2400f6-caef-4a11-8165-0bd97c024bff', r: 1 },
    { o: '#1213', id: 'fd566f40-c13d-4691-ae1d-378d18823fcb', r: 1 },
  ],
};

export function vyber(all) {
  const set = new Set(BALICEK.objednavky), cut = new Date(BALICEK.pred).getTime();
  return all.filter(i => set.has(i.order_name) && i.production === 'awaiting_qc' && i.payment === 'paid' && i.test === false
    && !i.hold && i.has_file && new Date(i.at).getTime() < cut
    // Jen původní tiskový soubor: vyměněný (vráceno do výroby, ruční nahrání) po kontrole 7. 12. nikdo neviděl → ruční kontrola.
    && Number(i.revision) === 1);
}

// Projde položky jednu po druhé. Chyba u jedné položky nezastaví ostatní; vše se vrátí v přehledu.
export async function odeslat(data, all, onStep) {
  const schvalit = vyber(all), out = { ok: [], chyby: [] }, celkem = schvalit.length + BALICEK.zaradit.length;
  const hotovo = new Set();
  let n = 0;
  const zaradit = async z => {
    hotovo.add(z.id);
    try { await data.queueSupplierZip(z.id, z.r); out.ok.push(z.o); }
    catch (e) { if (!/ALREADY_EXISTS|existuje/i.test(e.message || '')) out.chyby.push(`${z.o}: ${e.message}`); else out.ok.push(z.o); }
    onStep(++n, celkem);
  };
  for (const i of schvalit) {
    try { await data.qcDecide(i.id, i.revision, 'approve', BALICEK.nazev); out.ok.push(i.order_name); }
    catch (e) { out.chyby.push(`${i.order_name}: ${e.message}`); }
    onStep(++n, celkem);
    // Dřív schválená položka téže objednávky hned za ní, ať jde ve stejném ZIPu (#1213 Mini).
    for (const z of BALICEK.zaradit) if (z.o === i.order_name && !hotovo.has(z.id)) await zaradit(z);
  }
  for (const z of BALICEK.zaradit) if (!hotovo.has(z.id)) await zaradit(z);
  return out;
}
