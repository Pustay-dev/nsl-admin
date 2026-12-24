# Impeccable v tomhle repu (18. 12. 2026)
Zkopírované jen texty skillu (SKILL.md + reference/) z github.com/pbakaus/impeccable (plugin/skills/impeccable).
Záměrně NENÍ nainstalovaný binární „engine“ ani hooky: launcher stahuje a spouští program z GitHub releases
a hooky ho pouštějí po každé úpravě souboru. Příkazy `scripts/impeccable ...` proto tady nefungují:
použij playbooky v reference/ (critique, audit, typeset, distill, adapt, polish…) ručně a výsledek ověř
přes `node tools/mobil-audit.mjs`. Plnou verzi si Jakub může nainstalovat u sebe: `npx impeccable install`.

Doplněno 24. 12. 2026: samotný detektor jde pustit bez instalace do repa přes `npx -y impeccable detect …` (viz CLAUDE.md),
ověřeno v cloudovém kontejneru na zdrojácích i na vykreslené stránce. Hooky a `scripts/impeccable` dál nainstalované nejsou.
