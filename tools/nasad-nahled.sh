#!/bin/sh
# Připraví zkušební verzi vedle běžného adminu: tools/nasad-nahled.sh verze-11
# Kopie atelier/ bez instalace na plochu (manifest), ať si ji telefon nesplete s běžným adminem.
set -e
[ -n "$1" ] || { echo "Chybí název složky"; exit 1; }
cd "$(dirname "$0")/.." && rm -rf "./$1" && cp -r atelier "./$1" && rm -f "./$1/manifest.webmanifest" "./$1/sw.js" "./$1/push-sw.js"
sed -i '/rel="manifest"/d' "./$1/index.html"
echo "Hotovo: $1/"
