# nsl-admin: nechsenakreslit.cz admin

Produkce = větev **gh-pages** (admin.pustay.cz). Nový admin je ve složce `atelier/` (statický, bez buildu, ES moduly). `main` je zastaralý, nenahrazovat jím gh-pages.

## Než něco změníš ve vzhledu
- Tmavé téma je hlavní (Jakub 23. 12.): navrhuj a ověřuj nejdřív v něm, světlé nerozbij.
- Telefon je hlavní zařízení (Jakub 18. 12.). Desktop smíš vylepšovat taky, jen ho nerozbít.
- Pravidla: první obrazovka = nadpis, jedno číslo, jedna hlavní akce; vysvětlivky schovat; žádné emoji, ikony z `js/icons.js`; barva značky #EA653F; texty česky, krátce, vykat zákazníkům.
- Text, který přijde ze serveru, od Tužky nebo od zákazníka, je v poli VŽDY k přečtení celý (Jakub 23. 12.). Nikdy ho nezkracuj (`slice`, `line-clamp`), dlouhý ať se v poli posouvá: třída `.vd-text`. Zkrátit jde jen náhled v seznamu, po otevření je celý.
- Pop-upy zavírá křížek, na mobilu na střed, pole se samo nefokusuje.
- Skilly v `.claude/skills`: `apple-design` (dotek, pružiny, typografie), `animate` a `review-animations` (pohyb: jen transform/opacity, ease-out, pod 300 ms, `prefers-reduced-motion`), `fix-layout-shift` (blikání), `impeccable` (layout, texty, audit), `frontend-design` (Anthropic: výrazný, ne šablonovitý vzhled).

- CSP zakazuje atribut `style` v HTML (i v šablonách): vzhled patří do CSS, proměnlivé hodnoty nastav přes JS (`el.style`).

## Jak vidět výsledek (vždy před nasazením)
```sh
python3 -m http.server 8765 &            # z kořene repa
node tools/mobil-audit.mjs /tmp/audit     # iPhone SE, iPhone 15, počítač; ukázková data
```
Kontrola vzhledu Impeccable (63 pravidel: kontrast, délka řádku, proužky, stíny; běží i tady v kontejneru, nic neinstaluje do repa):
```sh
DO_NOT_TRACK=1 IMPECCABLE_NO_UPDATE_CHECK=1 npx -y impeccable detect --json "http://localhost:8765/atelier/?data=mock#/dnes"   # vykreslená stránka
DO_NOT_TRACK=1 IMPECCABLE_NO_UPDATE_CHECK=1 npx -y impeccable detect --json atelier/css                                      # zdrojáky
```
Rozložení měř, nehádej: levá hrana `.page`, horní hrana `h1` a mezery mezi bloky musí být na všech stránkách stejné (1920, 1366, 1024 px).
Snímky v `/tmp/audit/<zařízení>/<obrazovka>.png`, nálezy v `report.md` (přetečení šířky, malá tlačítka, malé písmo, emoji, blikání, chyby konzole). Podívej se na snímky, ne jen na report. Druhý argument omezí obrazovky: `... /tmp/audit tisk,inbox`.
Volání serveru (`fetch`, RPC) ukázková data neotestují: spusť samotnou funkci z `api.js` s náhradním `sb`/`fetch` nebo ji ověř naživo v logu. Chybu nikdy nepolykej potichu, ukaž hlášku.
Testovací tým (projde admin jako Jakub, Vojta a Tonda, 13 cílů, počítač i telefon; vše mimo localhost blokuje):
```sh
node tools/testovaci-tym.mjs /tmp/tym nahled   # nebo atelier; report.md, konec 1 = někdo nedošel k cíli
```
Nová stránka nebo cíl = přidat řádek do `CESTY`. Před sloučením nebo odebráním v menu spustit před i po, nesmí přibýt NE.
Lokálně běží ukázková data (`?data=mock`), živá data jen na admin.pustay.cz s přihlášením a MFA.

## Nasazení
- Push na gh-pages; CDN drží soubory ~10 min, ověřuj s `?x=čas`.
- `atelier/sw.js` je VYPNUTÝ (18. 12. zablokoval iPhone), sám se odinstaluje. Necachovat přes service worker.
- `atelier/push-sw.js` = jen notifikace (push, notificationclick), ŽÁDNÝ fetch handler ani cache. Registruje ho `js/push.js` až po zapnutí upozornění. Backend: `admin_push_*` RPC, fronta `private.push_outbox`, Edge `atelier-push` (VAPID klíč v Supabase Vault), triggery na Chat a Inbox. Nastavení v `admin_profiles.prefs.notify` ({chat, inbox, muted:[id konverzací]}).
- Aplikace na plochu: `atelier/manifest.webmanifest`, ikony `img/app-*.png`, `apple-touch-icon.png`.
- Data se ukládají v telefonu (IndexedDB `atelier-cache`, `js/remote.js`), při odhlášení se smažou.
- Na gh-pages zapisuje víc vláken: před pushem `git fetch` a rebase, jeden zapisovatel na soubor.

## Návrhy webu (`#/navrhy`)
Každý návrh změny tématu, který čeká na Jakuba, patří sem s fotkami (telefon + počítač), ne jen do chatu.
1. Klíč na nahrání (30 min): SQL `insert into private.web_proposal_tokens (uses_left) values (5) returning token`.
2. Každá fotka: `curl -X POST https://nfurbsycuufhfgfnaiej.supabase.co/functions/v1/web-proposal-upload -H "x-upload-token: KLÍČ" --data-binary @foto.webp` → `{path}`. Jeden snímek = jedno zařízení, žádné koláže ani fotky zákazníků.
3. SQL `insert into private.web_proposals (title, summary, reason, warning, due_on, images, options, preview_url, thread_url)`; `images` = `[{path,label,w,h}]`, `options` = `[{id,label,text,recommended}]`.
4. Schválit v adminu = Jakubův souhlas s nasazením té změny na živý web (Jakub 2. 1. 2027 kartou „Odteď vždy“). Platí jen pro popsanou změnu webu, ne pro platby, maily, tisk ani generování. Proto: `title`, `summary` a `options` musí přesně říkat, co se na webu změní; do `deploy_plan` napiš soubory, cestu k opravě a jak ověřit; volba „ne“ se neuvádí (je tam Odložit). Nepiš „odpověď patří do vlákna“.
5. Nasazuje naplánovaný úkol (9:08, 13:08, 17:08, 21:08) přes `private.web_proposal_claim()` (každý souhlas jednou, po změně návrhu neplatí) a `private.web_proposal_finish(id, ok, poznámka)`. Souhlas nikdy nezapisuj za Jakuba. Nasadil jsi změnu po Jakubově odpovědi ve vlákně? Hned nastav `status='live', live_at=now()`, ať se nenasadí podruhé.

## Čím co ověřit
- Vzhled a klikání: lokální server + Playwright nad ukázkovými daty (viz výše). Vždy první.
- Volání serveru: Supabase logy Edge funkcí a databáze; bez nich netvrď, že zápis prošel.
- Živý admin s přihlášením: vestavěný prohlížeč na Jakubově počítači, vždy nová karta a jen čtení, zápis jen u vlastního zkušebního záznamu.

## Požadavky (`#/pozadavky`)
Formulář → Stavitel → pevná kontrola → Kontrolor → náhled `pozadavek/<číslo>/` → klik vlastníka → nasazení, jde vrátit. Popis a zadání agentů: repo nechsenakreslit, `docs/vyvoj`. Agent spuštěný z požadavku mění jen `atelier/`, pushuje jen do své větve `claude/…` a nikdy nesahá na schvalování, přihlášení ani tenhle soubor.
