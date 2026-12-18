# nsl-admin: nechsenakreslit.cz admin

Produkce = větev **gh-pages** (admin.pustay.cz). Nový admin je ve složce `atelier/` (statický, bez buildu, ES moduly). `main` je zastaralý, nenahrazovat jím gh-pages.

## Než něco změníš ve vzhledu
- Telefon je hlavní zařízení (Jakub 18. 12.). Desktop nerozbít.
- Pravidla: první obrazovka = nadpis, jedno číslo, jedna hlavní akce; vysvětlivky schovat; žádné emoji, ikony z `js/icons.js`; barva značky #EA653F; texty česky, krátce, vykat zákazníkům.
- Pop-upy zavírá křížek, na mobilu na střed, pole se samo nefokusuje.
- Skilly v `.claude/skills`: `apple-design` (dotek, pružiny, typografie), `animate` a `review-animations` (pohyb: jen transform/opacity, ease-out, pod 300 ms, `prefers-reduced-motion`), `fix-layout-shift` (blikání).

## Jak vidět výsledek (vždy před nasazením)
```sh
python3 -m http.server 8765 &            # z kořene repa
node tools/mobil-audit.mjs /tmp/audit     # iPhone SE, iPhone 15, počítač; ukázková data
```
Snímky v `/tmp/audit/<zařízení>/<obrazovka>.png`, nálezy v `report.md` (přetečení šířky, malá tlačítka, malé písmo, emoji, blikání, chyby konzole). Podívej se na snímky, ne jen na report. Druhý argument omezí obrazovky: `... /tmp/audit tisk,inbox`.
Lokálně běží ukázková data (`?data=mock`), živá data jen na admin.pustay.cz s přihlášením a MFA.

## Nasazení
- Push na gh-pages; CDN drží soubory ~10 min, ověřuj s `?x=čas`.
- `atelier/sw.js` (service worker): kód se vždy ověří u serveru, písma a obrázky z telefonu. Při změně cest ve `fonts/` nebo `img/` změň název souboru nebo zvedni `C` v sw.js.
- Data se ukládají v telefonu (IndexedDB `atelier-cache`, `js/remote.js`), při odhlášení se smažou.
- Na gh-pages zapisuje víc vláken: před pushem `git fetch` a rebase, jeden zapisovatel na soubor.
