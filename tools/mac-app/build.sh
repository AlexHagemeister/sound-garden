#!/bin/bash
# Makes "Sound Garden.app" for this Mac: tools/mac-app/build.sh [folder]   (default: ~/Applications)
# The app runs the server from this copy of the project, so it always plays what is checked out here.
# PORT=8391 tools/mac-app/build.sh /tmp/try   makes one for trying things, away from the usual 8370.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
project="$(cd "$here/../.." && pwd -P)"
to="${1:-$HOME/Applications}"; mkdir -p "$to"
app="$(cd "$to" && pwd -P)/Sound Garden.app"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT

mkdir "$work/icon.iconset"
osacompile -s -o "$work/Sound Garden.app" "$here/main.applescript"
in="$work/Sound Garden.app/Contents"

sed -e "s|@PROJECT@|$project|" -e "s|@PORT@|${PORT:-8370}|" "$here/garden.sh" > "$in/Resources/garden.sh"

cd "$project"
node --input-type=module -e '
  import { chromium } from "playwright"; import { readFileSync } from "node:fs";
  const b = await chromium.launch({ channel: "chrome" }), p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent("<style>*{margin:0}svg{display:block}</style>" + readFileSync(process.argv[1], "utf8"));
  await p.screenshot({ path: process.argv[2], omitBackground: true }); await b.close();' "$here/icon.svg" "$work/icon.png"
for s in 16 32 128 256 512; do
  sips -z $s $s "$work/icon.png" --out "$work/icon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$work/icon.png" --out "$work/icon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$work/icon.iconset" -o "$in/Resources/applet.icns"
rm -f "$in/Resources/Assets.car"                                             # the stock script icon would win over ours
plutil -remove CFBundleIconName "$in/Info.plist" 2>/dev/null || true
plutil -replace CFBundleIdentifier -string "local.sound-garden${PORT:+.$PORT}" "$in/Info.plist"
codesign --force --deep -s - "$work/Sound Garden.app"

rm -rf "$app"
mv "$work/Sound Garden.app" "$app"
touch "$app"
echo "Made $app"
