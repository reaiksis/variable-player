#!/bin/bash
# Сборка Variable для Windows x64 (можно с мака, wine не нужен). Packager запускаем на Node из Electron.
set -e
cd "$(dirname "$0")/.."
E=node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
[ -x "$E" ] || E=node_modules/electron/dist/electron
ELECTRON_RUN_AS_NODE=1 ELECTRON_NO_ASAR=1 "$E" node_modules/@electron/packager/bin/electron-packager.js . Variable \
  --platform=win32 --arch=x64 --out=dist --overwrite --icon=assets/icon.ico \
  --ignore='^/dist' --ignore='^/tools' --ignore='^/test' --ignore='^/docs' --ignore='^/README'
echo "dist/Variable-win32-x64 ok"
