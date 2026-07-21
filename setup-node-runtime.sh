#!/bin/bash

# setup-node-runtime.sh — Downloads and sets up portable Node.js runtime
# Downloads Node.js v20.11.0 LTS as a standalone archive for the current platform
# Supports: Windows (from bash/WSL), macOS, Linux

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_VERSION="${1:-20.11.0}"
FORCE="${2:-}"

# Colors
CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

write_step() {
    echo -e "\n${CYAN}==> $1${NC}"
}

write_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

write_error() {
    echo -e "${RED}✗ $1${NC}"
    exit 1
}

NODE_DIR="$SCRIPT_DIR/node"

# Check if already installed
if [ -d "$NODE_DIR" ] && [ -z "$FORCE" ]; then
    write_success "Node.js runtime already exists at $NODE_DIR"
    echo "Run with 'force' argument to re-download"
    exit 0
fi

# Detect platform and architecture
UNAME_OS=$(uname -s)
UNAME_ARCH=$(uname -m)

write_step "Detecting platform: $UNAME_OS ($UNAME_ARCH)"

if [[ "$UNAME_OS" == "Linux" ]]; then
    PLATFORM="linux"
elif [[ "$UNAME_OS" == "Darwin" ]]; then
    PLATFORM="darwin"
else
    write_error "Unsupported OS: $UNAME_OS"
fi

# Map architecture
if [[ "$UNAME_ARCH" == "x86_64" ]]; then
    ARCH="x64"
elif [[ "$UNAME_ARCH" == "aarch64" ]]; then
    ARCH="arm64"
elif [[ "$UNAME_ARCH" == "arm64" ]]; then
    ARCH="arm64"
else
    write_error "Unsupported architecture: $UNAME_ARCH"
fi

FILENAME="node-v${NODE_VERSION}-${PLATFORM}-${ARCH}"
ARCHIVE="${FILENAME}.tar.xz"
URL="https://nodejs.org/dist/v${NODE_VERSION}/${ARCHIVE}"
DOWNLOAD_PATH="$SCRIPT_DIR/$ARCHIVE"

write_step "Downloading Node.js v$NODE_VERSION"
echo "Platform: $PLATFORM-$ARCH"
echo "From: $URL"

# Download
if ! command -v curl &> /dev/null; then
    write_error "curl not found. Please install curl."
fi

if ! curl -fL "$URL" -o "$DOWNLOAD_PATH"; then
    write_error "Failed to download Node.js"
fi

write_success "Downloaded $ARCHIVE"

# Extract
write_step "Extracting Node.js runtime"

if [ -d "$NODE_DIR" ]; then
    rm -rf "$NODE_DIR"
fi

tar -xf "$DOWNLOAD_PATH"
mv "$SCRIPT_DIR/$FILENAME" "$NODE_DIR"
rm -f "$DOWNLOAD_PATH"

write_success "Node.js extracted to $NODE_DIR"

# Verify
NODE_PATH="$NODE_DIR/bin/node"

if [ ! -f "$NODE_PATH" ]; then
    write_error "Installation verification failed: $NODE_PATH not found"
fi

VERSION=$("$NODE_PATH" --version)
write_success "Node.js installed: $VERSION"
echo "Ready to use Beacon!"
