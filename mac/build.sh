#!/usr/bin/env bash
# Builds ACML-Analytics.app for Apple silicon and Intel Macs. Needs a Mac with Apple's command line tools.
# Usage: mac/build.sh <output folder> [--selftest <folder made by tools/test-data.js>]
# Raise VERSION for every release, and the matching "for Mac" version in shell.js.
set -euo pipefail
VERSION=1.0
MIN_MACOS=12.0
site=.; [ "${2:-}" = --selftest ] && site=$(cd "$3" && pwd)
out=$(mkdir -p "$1" && cd "$1" && pwd); flags=(); [ "${2:-}" = --selftest ] && flags=(-D SELFTEST)
cd "$(dirname "$0")/.."
node -e 'if (!JSON.parse(require("fs").readFileSync(process.argv[1])).locked) throw new Error("data.json is readable: pack only the locked form")' "$site/data.json"
app="$out/ACML-Analytics.app"
rm -rf "$app"; mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/site/icons"
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
for arch in arm64 x86_64; do
  swiftc -O -swift-version 5 ${flags[@]+"${flags[@]}"} -target "$arch-apple-macos$MIN_MACOS" mac/Sources/main.swift -o "$w/$arch"
done
lipo -create "$w/arm64" "$w/x86_64" -output "$app/Contents/MacOS/ACML-Analytics"
mkdir "$w/icon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s mac/icon-1024.png --out "$w/icon.iconset/icon_${s}x$s.png" >/dev/null
  sips -z $((s*2)) $((s*2)) mac/icon-1024.png --out "$w/icon.iconset/icon_${s}x$s@2x.png" >/dev/null
done
iconutil -c icns "$w/icon.iconset" -o "$app/Contents/Resources/icon.icns"
cp index.html shell.js layout.html manifest.webmanifest "$site/data.json" "$app/Contents/Resources/site/"
cp icons/*.png "$app/Contents/Resources/site/icons/"
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.acml.analytics.mac</string>
<key>CFBundleName</key><string>ACML-Analytics</string>
<key>CFBundleExecutable</key><string>ACML-Analytics</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$VERSION</string>
<key>LSMinimumSystemVersion</key><string>$MIN_MACOS</string>
<key>LSApplicationCategoryType</key><string>public.app-category.business</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
P
plutil -lint "$app/Contents/Info.plist"
# Signed for integrity only. Without a paid Apple developer account macOS asks once before opening a downloaded copy.
codesign --force --sign - "$app"
codesign --verify --strict --verbose=2 "$app"
