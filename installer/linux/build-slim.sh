#!/bin/bash
# Builds a slim Beacon distribution for the Linux installer.
#
# Bash port of installer/windows/build-slim.ps1 -- keep the two in sync
# step-for-step. Builds the frontend and backend but omits portable Node.js
# and server/node_modules/ -- those are downloaded at install time by
# bootstrap.sh.
#
# Output goes to dist/beacon-slim/linux/, ready to be picked up by
# whatever packages it (installer/linux/deb/, once that exists). A zip of
# that folder is also created alongside it, named with the app version
# from neutralino.config.json's "version" field -- the single source of
# truth for app version (it's also what Neutralino exposes to the
# frontend as NL_APPVERSION, so there's nothing new to keep in sync).
#
# Usage:
#   ./installer/linux/build-slim.sh                # full slim build
#   ./installer/linux/build-slim.sh --clean        # clean first
#   ./installer/linux/build-slim.sh --skip-build   # just assemble slim output

set -e

CLEAN=""
SKIP_BUILD=""
for arg in "$@"; do
    case "$arg" in
        --clean) CLEAN="1" ;;
        --skip-build) SKIP_BUILD="1" ;;
        *) echo "Unknown option: $arg"; exit 1 ;;
    esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

write_step()    { echo -e "\n${CYAN}==> $1${NC}"; }
write_success() { echo -e "${GREEN}[OK]${NC} $1"; }
write_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

VERSION=$(node -e "console.log(require('$REPO_ROOT/neutralino.config.json').version)")
# Per-OS subfolder -- never overwrites another platform's slim build.
SLIM_DIR="$REPO_ROOT/dist/beacon-slim/linux"

if [ -n "$CLEAN" ]; then
    write_step "Cleaning dist/beacon-slim/linux and old build artifacts..."
    [ -d "$SLIM_DIR" ] && rm -rf "$SLIM_DIR"
    [ -d "$REPO_ROOT/server/dist" ] && rm -rf "$REPO_ROOT/server/dist"
    [ -d "$REPO_ROOT/vite-src/dist" ] && rm -rf "$REPO_ROOT/vite-src/dist"
fi

# ---------- Build backend ----------
if [ -z "$SKIP_BUILD" ]; then
    write_step "Building backend (TypeScript -> JavaScript)..."
    pushd "$REPO_ROOT/server" > /dev/null
    [ -d "node_modules" ] || npm install --loglevel=error
    npm run build || write_error "Backend build failed"
    popd > /dev/null
    write_success "Backend compiled"

    # ---------- Build frontend (slim variant -- no node_modules) ----------
    write_step "Building frontend (Vite + React, slim)..."
    pushd "$REPO_ROOT/vite-src" > /dev/null
    [ -d "node_modules" ] || npm install --loglevel=error
    npm run build:frontend:slim || write_error "Frontend build failed"
    popd > /dev/null
    write_success "Frontend built"

    # ---------- Neutralino build (skip the buildCommand) ----------
    write_step "Building Neutralino desktop app..."
    pushd "$REPO_ROOT" > /dev/null
    neu update --latest
    export BEACON_SKIP_BUILD_CMD="1"
    neu build --release
    unset BEACON_SKIP_BUILD_CMD
    popd > /dev/null
    write_success "Neutralino app built to dist/beacon/"
fi

# ---------- Assemble slim package ----------
write_step "Assembling slim package at $SLIM_DIR ..."
[ -d "$SLIM_DIR" ] && rm -rf "$SLIM_DIR"
mkdir -p "$SLIM_DIR/runtime/server"

# Copy Neutralino binary and resources. Neutralino names the Linux binary
# "<binaryName>-linux_x64" with no extension (vs "-win_x64.exe" on
# Windows) -- and unlike Windows, it needs the executable bit set
# explicitly after copying.
NEU_BINARY="$REPO_ROOT/dist/beacon/beacon-linux_x64"
if [ ! -f "$NEU_BINARY" ]; then
    write_error "Expected Neutralino binary not found at $NEU_BINARY -- check 'neu build' output above (binaryName/arch may differ)."
fi
cp "$NEU_BINARY" "$SLIM_DIR/"
chmod +x "$SLIM_DIR/$(basename "$NEU_BINARY")"
cp "$REPO_ROOT/dist/beacon/resources.neu" "$SLIM_DIR/"

# Copy compiled backend JS + drizzle migrations + package.json (NO node_modules)
cp -r "$REPO_ROOT/server/dist" "$SLIM_DIR/runtime/server/dist"
cp -r "$REPO_ROOT/server/drizzle" "$SLIM_DIR/runtime/server/drizzle"
cp "$REPO_ROOT/server/package.json" "$SLIM_DIR/runtime/server/package.json"

SERVER_LOCKFILE="$REPO_ROOT/server/package-lock.json"
if [ ! -f "$SERVER_LOCKFILE" ]; then
    write_error "server/package-lock.json not found. bootstrap.sh runs 'npm ci --omit=dev' at install time, which requires a committed lockfile for reproducible installs. Run 'npm install' in server/ and commit the resulting package-lock.json."
fi
cp "$SERVER_LOCKFILE" "$SLIM_DIR/runtime/server/package-lock.json"

# Copy bootstrap script alongside the app, and make sure it's executable
# in the slim package (the .deb postinst step, once it exists, needs this
# too -- but the ZIP-distribution path needs it set here directly).
cp "$SCRIPT_DIR/bootstrap.sh" "$SLIM_DIR/"
chmod +x "$SLIM_DIR/bootstrap.sh"

# Calculate size
TOTAL_KB=$(du -sk "$SLIM_DIR" | cut -f1)
TOTAL_MB=$(awk "BEGIN { printf \"%.1f\", $TOTAL_KB / 1024 }")

write_success "Slim package ready at $SLIM_DIR (${TOTAL_MB} MB)"

# ---------- Zip it ----------
if ! command -v zip &> /dev/null; then
    write_error "zip not found. Install it, e.g. on Debian/Ubuntu: sudo apt install zip"
fi
ZIP_PATH="$REPO_ROOT/dist/beacon-slim/beacon-$VERSION-linux-slim.zip"
[ -f "$ZIP_PATH" ] && rm -f "$ZIP_PATH"
(cd "$SLIM_DIR" && zip -r -q "$ZIP_PATH" .)
write_success "Zipped to $ZIP_PATH"

echo ""
echo "Contents:"
find "$SLIM_DIR" -type f | while read -r f; do
    size_kb=$(du -k "$f" | cut -f1)
    printf "  %8s KB  %s\n" "$size_kb" "${f#$SLIM_DIR/}"
done
echo ""
echo "The installer will also need bootstrap.sh alongside."
echo "At install time, bootstrap.sh downloads:"
echo "  - runtime/node/        (portable Node.js ~50 MB)"
echo "  - runtime/server/node_modules/  (npm packages ~20 MB)"