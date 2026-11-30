#!/usr/bin/env bash
# Сборка единого index.html из фрагментов в tools/parts/
# (используется только для удобной правки; финальный index.html — самодостаточен)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PARTS="$ROOT/tools/parts"
ORDER="01-head 02-scene 03-windows 04-apps 05-hud 06-ui 07-resp 08-body 09-sheet
10-js-base 11-windows 12-apps 13-sensors 14-camera 15-hands 16-gestures 17-pointer
17b-drag 18-scene 19-dock 19b-vkb 20-actions 21-engine 23-fallback 22-tail"
OUT="$ROOT/index.html"
: > "$OUT.tmp"
first=1
for name in $ORDER; do
  f="$PARTS/$name.html"
  [ -f "$f" ] || { echo "нет фрагмента: $f" >&2; exit 1; }
  if [ $first -eq 0 ]; then printf '\n' >> "$OUT.tmp"; fi
  cat "$f" >> "$OUT.tmp"
  first=0
done
mv "$OUT.tmp" "$OUT"
echo "index.html собран: $(wc -c < "$OUT") байт"
