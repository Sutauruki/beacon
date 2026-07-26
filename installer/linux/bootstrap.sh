#!/bin/bash
# Downloads Node.js runtime and installs npm dependencies for Beacon.
#
# Bash port of installer/windows/bootstrap.ps1 -- keep the two in sync
# step-for-step. Run after extracting the slim Beacon package (during
# install or first launch) to:
#   1. Download portable Node.js to runtime/node/ (if missing/wrong version)
#   2. Run npm ci --omit=dev in runtime/server/ (if missing)
#   3. Pre-download cloudflared (best-effort; currently always warns on
#      Linux since installer.linux.ts is a "not ready yet" stub)
#
# Usage:
#   ./bootstrap.sh [beacon_dir] [--force] [node_version]
# Defaults: beacon_dir = this script's own directory, node_version = 24.18.0

set -e

BEACON_DIR=""
FORCE=""
NODE_VERSION="24.18.0"
for arg in "$@"; do
    case "$arg" in
        --force) FORCE="1" ;;
        *)
            if [ -z "$BEACON_DIR" ] && [ -d "$arg" ]; then
                BEACON_DIR="$arg"
            else
                NODE_VERSION="$arg"
            fi
            ;;
    esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BEACON_DIR="${BEACON_DIR:-$SCRIPT_DIR}"

CYAN='\033[0;36m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
NC='\033[0m'

write_step()    { echo -e "\n${CYAN}==> $1${NC}"; }
write_success() { echo -e "${GREEN}[OK]${NC} $1"; }
write_warn()    { echo -e "${YELLOW}[WARN]${NC} $1"; }
write_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

NODE_DIR="$BEACON_DIR/runtime/node"
NODE_BIN="$NODE_DIR/bin/node"
SERVER_DIR="$BEACON_DIR/runtime/server"
SERVER_MODULES="$SERVER_DIR/node_modules"

# -- Step 1: Portable Node.js --

NEEDS_DOWNLOAD="1"
if [ -f "$NODE_BIN" ] && [ -z "$FORCE" ]; then
    INSTALLED_VER=$("$NODE_BIN" -v 2>/dev/null | sed 's/^v//')
    if [ "$INSTALLED_VER" = "$NODE_VERSION" ]; then
        write_success "Node.js v$NODE_VERSION already installed at $NODE_DIR"
        NEEDS_DOWNLOAD=""
    else
        write_warn "Installed Node.js is v$INSTALLED_VER, but v$NODE_VERSION is required -- redownloading."
        rm -rf "$NODE_DIR"
    fi
fi

if [ -n "$NEEDS_DOWNLOAD" ]; then
    write_step "Downloading portable Node.js v$NODE_VERSION..."

    UNAME_ARCH=$(uname -m)
    if [[ "$UNAME_ARCH" == "x86_64" ]]; then
        ARCH="x64"
    elif [[ "$UNAME_ARCH" == "aarch64" || "$UNAME_ARCH" == "arm64" ]]; then
        ARCH="arm64"
    else
        write_error "Unsupported architecture: $UNAME_ARCH"
    fi

    ARCHIVE="node-v${NODE_VERSION}-linux-${ARCH}.tar.xz"
    URL="https://nodejs.org/dist/v${NODE_VERSION}/${ARCHIVE}"
    TMP_DIR=$(mktemp -d)
    DOWNLOAD_PATH="$TMP_DIR/$ARCHIVE"

    echo "Downloading $URL ..."
    if ! curl -fL "$URL" -o "$DOWNLOAD_PATH"; then
        rm -rf "$TMP_DIR"
        write_error "Failed to download Node.js"
    fi

    write_step "Extracting to $NODE_DIR ..."
    [ -d "$NODE_DIR" ] && rm -rf "$NODE_DIR"
    tar -xf "$DOWNLOAD_PATH" -C "$TMP_DIR"
    EXTRACTED=$(find "$TMP_DIR" -mindepth 1 -maxdepth 1 -type d -name "node-v*" | head -1)
    mkdir -p "$(dirname "$NODE_DIR")"
    mv "$EXTRACTED" "$NODE_DIR"
    rm -rf "$TMP_DIR"

    VER=$("$NODE_BIN" --version)
    write_success "Node.js $VER installed at $NODE_DIR"
fi

# -- Step 2: npm install in server --

if [ -d "$SERVER_MODULES" ] && [ -z "$FORCE" ]; then
    write_success "Server dependencies already installed at $SERVER_MODULES"
else
    if [ ! -d "$SERVER_DIR" ]; then
        write_warn "$SERVER_DIR not found -- skipping npm install"
    else
        write_step "Installing server dependencies via npm..."
        pushd "$SERVER_DIR" > /dev/null

        [ -d "$SERVER_MODULES" ] && rm -rf "$SERVER_MODULES"

        LOCKFILE="$SERVER_DIR/package-lock.json"
        if [ ! -f "$LOCKFILE" ]; then
            popd > /dev/null
            write_error "package-lock.json not found in $SERVER_DIR. Without a committed lockfile, every user's install can silently resolve different transitive dependency versions -- regenerate it by running 'npm install' in server/ and commit the result."
        fi

        echo "Running npm ci --omit=dev (this may take a minute)..."
        if ! "$NODE_BIN" "$NODE_DIR/lib/node_modules/npm/bin/npm-cli.js" ci --omit=dev --loglevel=warn; then
            popd > /dev/null
            echo ""
            write_warn "npm ci failed. This usually means better-sqlite3 needs a C++ compiler to build."
            write_warn "Install build tools, e.g. on Debian/Ubuntu: sudo apt install build-essential python3"
            write_warn "Or add --force to retry: ./bootstrap.sh --force"
            write_error "npm ci failed"
        fi
        write_success "Server dependencies installed"

        echo "Verifying native modules..."
        if ! VERIFY=$("$NODE_BIN" -e "require('better-sqlite3'); console.log('OK')" 2>&1); then
            popd > /dev/null
            write_error "Native module verification failed: $VERIFY"
        fi
        write_success "Native modules verified"

        popd > /dev/null
    fi
fi

# -- Step 3: Pre-download cloudflared --
# Not strictly required -- the server downloads it lazily on first tunnel
# creation via ensureCloudflaredInstalled() if it's still missing at that
# point. Reuses the exact same function the app calls at runtime, same
# reasoning as installer/windows/bootstrap.ps1. Currently on Linux this
# always warns, since installer.linux.ts is a "not ready yet" stub -- see
# server/src/cloudflared/installer.linux.ts.
SERVER_DIST_DIR="$SERVER_DIR/dist"
INSTALLER_MODULE="$SERVER_DIST_DIR/cloudflared/installer.js"
if [ -f "$INSTALLER_MODULE" ]; then
    write_step "Pre-downloading cloudflared..."
    pushd "$SERVER_DIR" > /dev/null
    if RESULT=$("$NODE_BIN" -e "
        require('./dist/cloudflared/installer.js')
          .ensureCloudflaredInstalled()
          .then(() => process.exit(0))
          .catch((err) => { console.error(err.message); process.exit(1); });
    " 2>&1); then
        write_success "cloudflared ready"
    else
        write_warn "Could not pre-download cloudflared -- it will be downloaded on first tunnel creation instead. ($RESULT)"
    fi
    popd > /dev/null
else
    write_warn "$INSTALLER_MODULE not found -- skipping cloudflared pre-download (server build may be incomplete)"
fi

write_step "Beacon bootstrap complete!"
