#!/usr/bin/env bash
# Regenerates every platform icon/installer asset from the master artwork in branding/.
# Needs ImageMagick 7 (`magick`). Run after changing anything in branding/.
set -euo pipefail
cd "$(dirname "$0")/.."

src=branding
out=resources

# App icon master (electron-builder derives the macOS .icns from it).
magick "$src/icon-1024.png" -strip "$out/icon.png"

# Linux: one PNG per size, picked up by electron-builder from resources/icons/.
mkdir -p "$out/icons"
for s in 16 24 32 48 64 128 256 512 1024; do
  magick "$src/icon-1024.png" -filter Lanczos -resize "${s}x${s}" -strip "$out/icons/${s}x${s}.png"
done

# Windows: multi-resolution .ico.
magick "$src/icon-1024.png" -filter Lanczos -define icon:auto-resize=256,128,64,48,32,24,16 "$out/icon.ico"

# Windows installer sidebar (NSIS wants a 164x314 24-bit BMP).
magick "$src/installer-sidebar.png" -resize '164x314!' -background '#0b0d12' -alpha remove -alpha off -type truecolor "BMP3:$out/installerSidebar.bmp"

# macOS DMG window background (1x and 2x).
magick "$src/dmg-background.png" -resize '660x400!' -strip "$out/background.png"
magick "$src/dmg-background.png" -resize '1320x800!' -strip "$out/background@2x.png"

# In-app mark (single color; the UI tints it with the theme accent).
magick "$src/mark-mono-512.png" -filter Lanczos -resize 128x128 -strip src/renderer/src/assets/mark-mono.png

echo "icons regenerated"
