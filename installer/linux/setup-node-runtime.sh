#!/bin/bash
# Downloads and sets up the portable Node.js runtime for Beacon on Linux.
#
# Pinned to match whatever Node builds server/node_modules on this machine --
# native modules like better-sqlite3 ship ABI-specific binaries, so this
# version MUST track server/'s actual Node version (check with `node -v`),
# not an arbitrary LTS pin. Keep in sync with installer/windows/
# setup-node-runtime.ps1's default.
#
# Usage:
#   ./installer/linux/setup-node-runtime.sh                # default version
#   ./installer/linux/setup-node-runtime.sh 24.18.0         # explicit version
#   ./installer/linux/setup-node-runtime.sh 24.18.0 force   # re-download

set -e

NODE_VERSION="${1:-24.18.0}"
FORCE="${2:-}"

CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

write_step()    { echo -e "\n${CYAN}==> $1${NC}"; }
write_success() { echo -e "${GREEN}[OK]${NC} $1"; }
write_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

# This script lives in installer/linux/ -- runtime/node/ (Neutralino's
# cli.copyItems path) must land at the repo root, two levels up, not
# alongside this script.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

NODE_DIR="$REPO_ROOT/runtime/node"
NODE_BIN="$NODE_DIR/bin/node"

# Check if already installed AND matches the requested version. Checking
# existence alone caused exactly the bug this fixes: runtime/node stuck on
# an old pinned version, silently never redownloaded, while
# server/node_modules' native bindings expected the new one. Same fix as
# installer/windows/setup-node-runtime.ps1 -- keep both in sync.
if [ -f "$NODE_BIN" ] && [ -z "$FORCE" ]; then
    INSTALLED_VERSION=$("$NODE_BIN" -v | sed 's/^v//')
    if [ "$INSTALLED_VERSION" = "$NODE_VERSION" ]; then
        write_success "Node.js v$NODE_VERSION already installed at $NODE_DIR"
        exit 0
    fi
    echo "Installed Node.js is v$INSTALLED_VERSION, but v$NODE_VERSION is required -- redownloading."
fi

# Detect platform and architecture
UNAME_OS=$(uname -s)
UNAME_ARCH=$(uname -m)

write_step "Detecting platform: $UNAME_OS ($UNAME_ARCH)"

if [[ "$UNAME_OS" == "Linux" ]]; then
    PLATFORM="linux"
else
    write_error "This script is for Linux. Unexpected OS: $UNAME_OS"
fi

if [[ "$UNAME_ARCH" == "x86_64" ]]; then
    ARCH="x64"
elif [[ "$UNAME_ARCH" == "aarch64" || "$UNAME_ARCH" == "arm64" ]]; then
    ARCH="arm64"
else
    write_error "Unsupported architecture: $UNAME_ARCH"
fi

FILENAME="node-v${NODE_VERSION}-${PLATFORM}-${ARCH}"
ARCHIVE="${FILENAME}.tar.xz"
URL="https://nodejs.org/dist/v${NODE_VERSION}/${ARCHIVE}"
DOWNLOAD_PATH="$REPO_ROOT/$ARCHIVE"

write_step "Downloading Node.js v$NODE_VERSION"
echo "Platform: $PLATFORM-$ARCH"
echo "From: $URL"

if ! command -v curl &> /dev/null; then
    write_error "curl not found. Please install curl."
fi

if ! curl -fL "$URL" -o "$DOWNLOAD_PATH"; then
    write_error "Failed to download Node.js"
fi

write_success "Downloaded $ARCHIVE"

write_step "Extracting Node.js runtime"

if [ -d "$NODE_DIR" ]; then
    rm -rf "$NODE_DIR"
fi

tar -xf "$DOWNLOAD_PATH" -C "$REPO_ROOT"
mv "$REPO_ROOT/$FILENAME" "$NODE_DIR"
rm -f "$DOWNLOAD_PATH"

write_success "Node.js extracted to $NODE_DIR"

if [ ! -f "$NODE_BIN" ]; then
    write_error "Installation verification failed: $NODE_BIN not found"
fi

VERSION=$("$NODE_BIN" --version)
write_success "Node.js installed: $VERSION"
echo "Ready to use Beacon!"
