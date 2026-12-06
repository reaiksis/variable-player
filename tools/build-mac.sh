#!/bin/bash
# Сборка Variable.app. electron-packager под новым Node (26+) молча падает на распаковке,
# поэтому запускаем его на Node, встроенном в Electron.
set -e
cd "$(dirname "$0")/.."
E=node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
ELECTRON_RUN_AS_NODE=1 ELECTRON_NO_ASAR=1 "$E" node_modules/@electron/packager/bin/electron-packager.js . Variable \
  --platform=darwin --arch=arm64 --out=dist --overwrite --icon=assets/icon.icns \
  --app-bundle-id=app.variable.player --extend-info=tools/Info.extra.plist \
  --ignore='^/dist' --ignore='^/tools' --ignore='^/test' --ignore='^/docs' --ignore='^/README'
codesign --force --deep --sign - dist/Variable-darwin-arm64/Variable.app
echo "dist/Variable-darwin-arm64/Variable.app ok"
