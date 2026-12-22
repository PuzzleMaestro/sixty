#!/bin/sh
# Bundles the game into app.js and stamps new version numbers into index.html, so phones
# never mix an old file with a new one. Run before pushing.
set -e
cd "$(dirname "$0")/.."
npx --yes esbuild js/main.js --bundle --format=esm --minify --target=es2022,safari16 --legal-comments=none --outfile=app.js --log-level=warning
v() { sha256sum "$1" | cut -c1-8; }
sed -i "s/style\.css?v=[a-z0-9]*/style.css?v=$(v style.css)/; s/app\.js?v=[a-z0-9]*/app.js?v=$(v app.js)/" index.html
grep -o '[a-z]*\.[a-z]*?v=[a-z0-9]*' index.html
