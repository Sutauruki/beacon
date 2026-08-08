#!/bin/bash
# Builds the Beacon .deb package end to end.
#
# 1. Runs build-slim.sh to produce dist/beacon-slim/linux/
# 2. Assembles a staging tree (/opt/beacon, .desktop entry, icon, DEBIAN/*)
# 3. Runs dpkg-deb --build
#
# Output: dist/Beacon-Setup-<version>-<arch>.deb
#
# Usage:
#   ./installer/linux/deb/build-deb.sh

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LINUX_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$LINUX_DIR/../.." && pwd)"

CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

write_step()    { echo -e "\n${CYAN}==> $1${NC}"; }
write_success() { echo -e "${GREEN}[OK]${NC} $1"; }
write_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

command -v dpkg-deb >/dev/null 2>&1 || write_error "dpkg-deb not found. Install it, e.g.: sudo apt install dpkg-dev"

VERSION=$(node -e "console.log(require('$REPO_ROOT/neutralino.config.json').version)")

UNAME_ARCH=$(uname -m)
if [[ "$UNAME_ARCH" == "x86_64" ]]; then
    ARCH="amd64"
elif [[ "$UNAME_ARCH" == "aarch64" || "$UNAME_ARCH" == "arm64" ]]; then
    ARCH="arm64"
else
    write_error "Unsupported architecture for .deb packaging: $UNAME_ARCH"
fi

SLIM_DIR="$REPO_ROOT/dist/beacon-slim/linux"
STAGING_DIR="$REPO_ROOT/dist/deb-staging"
OUT_DEB="$REPO_ROOT/dist/Beacon-Setup-${VERSION}-${ARCH}.deb"

# ---------- Step 1: slim build ----------
write_step "Building slim Beacon package..."
bash "$LINUX_DIR/build-slim.sh" --clean || write_error "Slim build failed"

if [ ! -f "$SLIM_DIR/beacon-linux_x64" ]; then
    write_error "Expected slim binary not found at $SLIM_DIR/beacon-linux_x64"
fi

# ---------- Step 2: assemble staging tree ----------
write_step "Assembling .deb staging tree at $STAGING_DIR ..."
[ -d "$STAGING_DIR" ] && rm -rf "$STAGING_DIR"

mkdir -p "$STAGING_DIR/opt/beacon"
cp -r "$SLIM_DIR"/. "$STAGING_DIR/opt/beacon/"
chmod +x "$STAGING_DIR/opt/beacon/beacon-linux_x64"
chmod +x "$STAGING_DIR/opt/beacon/bootstrap.sh"

mkdir -p "$STAGING_DIR/usr/share/applications"
cp "$SCRIPT_DIR/beacon.desktop" "$STAGING_DIR/usr/share/applications/beacon.desktop"

ICON_SRC="$REPO_ROOT/vite-src/public/icon.png"
if [ -f "$ICON_SRC" ]; then
    mkdir -p "$STAGING_DIR/usr/share/icons/hicolor/256x256/apps"
    cp "$ICON_SRC" "$STAGING_DIR/usr/share/icons/hicolor/256x256/apps/beacon.png"
else
    echo "[WARN] $ICON_SRC not found -- packaging without an app icon."
fi

mkdir -p "$STAGING_DIR/DEBIAN"
cat > "$STAGING_DIR/DEBIAN/control" <<EOF
Package: beacon
Version: $VERSION
Section: net
Priority: optional
Architecture: $ARCH
Depends: libgtk-3-0, libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37, curl, ca-certificates
Maintainer: Ezekiel <noreply@example.com>
Description: Local-first desktop tunnel dashboard
 Beacon wraps cloudflared Quick Tunnels with a GUI dashboard and
 real-time traffic analytics.
EOF

cp "$SCRIPT_DIR/postinst" "$STAGING_DIR/DEBIAN/postinst"
cp "$SCRIPT_DIR/prerm" "$STAGING_DIR/DEBIAN/prerm"
chmod 0755 "$STAGING_DIR/DEBIAN/postinst" "$STAGING_DIR/DEBIAN/prerm"

write_success "Staging tree ready"

# ---------- Step 3: build the .deb ----------
write_step "Running dpkg-deb --build..."
[ -f "$OUT_DEB" ] && rm -f "$OUT_DEB"
dpkg-deb --build --root-owner-group "$STAGING_DIR" "$OUT_DEB" || write_error "dpkg-deb build failed"

write_success ".deb built!"
SIZE=$(du -h "$OUT_DEB" | cut -f1)
echo "  $(basename "$OUT_DEB") - $SIZE"