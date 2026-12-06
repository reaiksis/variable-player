#!/bin/bash
# Собирает assets/icon.icns из assets/icon-mac-1024.png (её рисует `npm run icons`). Нужны sips и iconutil — есть в любом macOS.
set -e
cd "$(dirname "$0")/.."
src=assets/icon-mac-1024.png
set_dir=$(mktemp -d)/Variable.iconset
mkdir -p "$set_dir"
for s in 16 32 128 256 512; do
  sips -z $s $s "$src" --out "$set_dir/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2))
  sips -z $d $d "$src" --out "$set_dir/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$set_dir" -o assets/icon.icns
echo "assets/icon.icns ok"
