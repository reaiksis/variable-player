#!/bin/bash
# Готовые файлы для GitHub Releases: dist/release/Variable-mac-arm64.dmg и Variable-win-x64.zip
set -e
cd "$(dirname "$0")/.."
bash tools/build-mac.sh
bash tools/build-win.sh
out=dist/release; rm -rf "$out"; mkdir -p "$out"
stage=$(mktemp -d)
cp -R "dist/Variable-darwin-arm64/Variable.app" "$stage/"
ln -s /Applications "$stage/Applications"
hdiutil create -volname "Variable" -srcfolder "$stage" -fs HFS+ -format UDZO -ov "$out/Variable-mac-arm64.dmg" >/dev/null
rm -rf "$stage"
# zip через python: имена в UTF-8 (Проводник покажет кириллицу), без мусора __MACOSX
python3 - <<'PY'
import os, zipfile
src = 'dist/Variable-win32-x64'
with zipfile.ZipFile('dist/release/Variable-win-x64.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for root, _, files in os.walk(src):
        for f in files:
            if f == '.DS_Store': continue
            full = os.path.join(root, f)
            z.write(full, os.path.join('Variable', os.path.relpath(full, src)))
PY
ls -lh "$out"
