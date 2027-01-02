// Stránka Pokusy na ukázkových datech: node tests/pokusy.cjs (z kořene repa běží python3 -m http.server 8765)
const { chromium, devices } = require("playwright"); let ch = 0; const over = (c, ok, x) => { console.log(ok ? "OK   " : "CHYBA", c, ok ? "" : x ?? ""); if (!ok) ch++; };
(async () => { const b = await chromium.launch();
  await Promise.all([["telefon", devices["iPhone 15 Pro"]], ["pocitac", { viewport: { width: 1440, height: 1000 } }], ["telefon-tmavy", { ...devices["iPhone SE"], colorScheme: "dark" }]].map(async ([jm, o]) => {
    const c = await b.newContext(o); c.setDefaultTimeout(8000); const p = await c.newPage(), e = []; p.on("pageerror", (x) => e.push(x.message)); p.on("console", (m) => m.type() === "error" && !/favicon|404/.test(m.text()) && e.push(m.text()));
    if (jm.includes("tmavy")) await c.addInitScript(() => localStorage.setItem("atelier.theme", "dark"));
    await p.goto("http://localhost:8765/atelier/?data=mock#/pokusy"); await p.waitForSelector(".pok-navrh"); const t = () => p.innerText(".pok"), sn = (n) => p.screenshot({ path: `/tmp/pok/${jm}-${n}.png`, fullPage: true });
    await p.evaluate(() => { const d = document.querySelector("#dock"); if (d) d.style.visibility = "hidden"; }); await sn("1-bezi");
    over(jm + ": žádná dvojitá tečka", !/\.\./.test(await t())); over(jm + ": u každého hraného textu je číslo", (await p.$$eval(".pok-cislo", (x) => x.filter((i) => /^[\d,]+$/.test(i.innerText)).length)) === 4);
    await p.evaluate(() => document.querySelectorAll(".pok details").forEach((d) => (d.open = true))); await sn("1b-rozbaleno"); over(jm + ": nic nepřetéká do strany", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.evaluate(() => document.querySelectorAll(".pok details").forEach((d) => (d.open = false)));
    await p.click("[data-act=pok-ano]"); await p.waitForFunction(() => document.querySelector(".pok-nove")?.innerText.includes("viset")); over(jm + ": po schválení přijde další nápad", true);
    await p.click("[data-act=pok-ne]"); await p.waitForFunction(() => !document.querySelector(".pok-navrh")); over(jm + ": schválená verze čeká ve frontě", (await t()).includes("začne do hodiny")); await sn("2-vse-vyrizeno");
    const sw = (k) => p.locator(`[data-change=pok-nastav][data-arg=${k}]`);
    await sw("schvaluju").click({ force: true }); await p.click(".dialog .dlg-x"); await p.waitForFunction(() => !document.querySelector(".dialog")); over(jm + ": zrušení nechá schvalování zapnuté", await sw("schvaluju").isChecked());
    await sw("schvaluju").click({ force: true }); await sn("3-potvrzeni"); await p.click('text="Nechat běžet samo"'); await p.waitForFunction(() => document.querySelector(".pok").innerText.includes("bez ptaní")); over(jm + ": běží samo", true);
    await p.click('[data-el=misto-vysledek-tlacitko] summary'); await p.click('[data-act=pok-vrat][data-arg=vysledek-tlacitko]'); await p.click('.dialog >> text="Vrátit původní"'); await p.waitForFunction(() => !document.querySelector("[data-el=misto-vysledek-tlacitko]")); over(jm + ": jedno místo jde vrátit", true);
    await sw("zapnuto").click({ force: true }); await p.click('.dialog >> text="Vrátit původní"'); await p.waitForFunction(() => document.querySelector("h1").innerText.includes("vypnuté")); over(jm + ": vypnuto", (await t()).includes("původní web") && !(await p.$(".pok-misto"))); await sn("4-vypnuto");
    await sw("zapnuto").click({ force: true }); await p.waitForFunction(() => document.querySelector("h1").innerText.includes("Zkoušíme")); over(jm + ": zase zapnuto", true); over(jm + ": bez chyb v konzoli", !e.length, e.join("; ")); await c.close(); }));
  await b.close(); process.exit(ch ? 1 : 0); })().catch((e) => { console.log("CHYBA", e.message.slice(0, 600)); process.exit(1); });
