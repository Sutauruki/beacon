#!/bin/bash
# Beacon Full-Stack Build Script (Portable Node Runtime) -- Linux
#
# Bash port of installer/windows/build-portable.ps1. Keep the two in sync
# step-for-step; see that file's comments for the reasoning behind each one.
#
# Usage:
#   ./installer/linux/build-portable.sh                # full build
#   ./installer/linux/build-portable.sh --clean        # clean first
#   ./installer/linux/build-portable.sh --no-node       # skip Node download
#   ./installer/linux/build-portable.sh --backend-only
#   ./installer/linux/build-portable.sh --frontend-only

set -e

CLEAN=""
NO_NODE=""
BACKEND_ONLY=""
FRONTEND_ONLY=""
for arg in "$@"; do
    case "$arg" in
        --clean) CLEAN="1" ;;
        --no-node) NO_NODE="1" ;;
        --backend-only) BACKEND_ONLY="1" ;;
        --frontend-only) FRONTEND_ONLY="1" ;;
        *) echo "Unknown option: $arg"; exit 1 ;;
    esac
done

# This script lives in installer/linux/ -- server/, vite-src/, and runtime/
# are two levels up at the repo root. $REPO_ROOT is used for all
# repo-relative paths; $SCRIPT_DIR is only used to call
# setup-node-runtime.sh, which lives alongside this script.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[0;33m'
NC='\033[0m'

write_step()    { echo -e "\n${CYAN}==> $1${NC}"; }
write_success() { echo -e "${GREEN}[OK]${NC} $1"; }
write_warn()    { echo -e "${YELLOW}[WARN]${NC} $1"; }
write_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

# Clean up old builds
if [ -n "$CLEAN" ]; then
    write_step "Cleaning old build artifacts..."

    if [ -d "$REPO_ROOT/server/dist" ]; then
        rm -rf "$REPO_ROOT/server/dist"
        write_success "Removed server/dist"
    fi

    if [ -d "$REPO_ROOT/vite-src/dist" ]; then
        rm -rf "$REPO_ROOT/vite-src/dist"
        write_success "Removed vite-src/dist"
    fi
fi

# Build Backend
if [ -z "$FRONTEND_ONLY" ]; then
    write_step "Building Backend (TypeScript -> JavaScript)"

    pushd "$REPO_ROOT/server" > /dev/null

    if [ ! -d "node_modules" ]; then
        echo "Installing backend dependencies..."
        npm install --loglevel=error
    fi

    echo "Compiling TypeScript..."
    # npm's "prebuild" hook (server/package.json) runs
    # select-cloudflared-installer.cjs automatically before this.
    npm run build || write_error "TypeScript compilation failed"
    write_success "Backend compiled to server/dist"

    popd > /dev/null
fi

# Build Frontend
if [ -z "$BACKEND_ONLY" ]; then
    write_step "Building Frontend (Vite + React)"

    pushd "$REPO_ROOT/vite-src" > /dev/null

    if [ ! -d "node_modules" ]; then
        echo "Installing frontend dependencies..."
        npm install --loglevel=error
    fi

    echo "Building Vite bundle..."
    npm run build:frontend || write_error "Frontend build failed"
    write_success "Frontend built to vite-src/dist"

    popd > /dev/null

    # npm run build:frontend's last step (scripts/copy-server-bundle.cjs)
    # assembles runtime/server -- confirm it actually landed before we
    # move on to the node runtime download.
    if [ ! -d "$REPO_ROOT/runtime/server/dist" ]; then
        write_error "runtime/server was not created -- check copy-server-bundle.cjs output above"
    fi
    write_success "runtime/server assembled (via copy-server-bundle.cjs)"
fi

# Download portable Node runtime. setup-node-runtime.sh checks the
# installed version itself and no-ops if it already matches -- so just
# always call it rather than duplicating that check here.
if [ -z "$NO_NODE" ]; then
    write_step "Setting up portable Node.js runtime"
    "$SCRIPT_DIR/setup-node-runtime.sh" || write_error "Node runtime setup failed"
fi

# Sanity check: native modules like better-sqlite3 ship ABI-specific
# prebuilt binaries. This only stays green as long as the portable Node
# version in setup-node-runtime.sh matches whatever Node built
# server/node_modules (check with `node -v`) -- it does NOT rebuild or fix
# a mismatch, it just fails loudly here instead of leaving you to discover
# a silent ERR_DLOPEN_FAILED later inside the packaged app.
if [ -f "$REPO_ROOT/runtime/node/bin/node" ] && [ -d "$REPO_ROOT/runtime/server/node_modules/better-sqlite3" ]; then
    write_step "Verifying native modules against the portable Node runtime"

    PORTABLE_NODE="$REPO_ROOT/runtime/node/bin/node"
    pushd "$REPO_ROOT/runtime/server" > /dev/null
    if VERIFY_OUTPUT=$("$PORTABLE_NODE" -e "require('better-sqlite3'); console.log('better-sqlite3 loads OK')" 2>&1); then
        VERIFY_EXIT=0
    else
        VERIFY_EXIT=$?
    fi
    popd > /dev/null

    if [ "$VERIFY_EXIT" -ne 0 ]; then
        write_error "better-sqlite3 fails to load under the portable Node runtime:
$VERIFY_OUTPUT

Fix: run \`node -v\` and set that exact version as the version arg to
setup-node-runtime.sh, so the portable runtime matches whatever Node built
server/node_modules."
    fi
    write_success "better-sqlite3 verified against portable Node runtime"
fi

# Pre-download cloudflared so it's already in runtime/server/dist/bin/ when
# shipped, rather than downloading lazily on first tunnel creation. Non-fatal
# if it fails -- e.g. right now on Linux this will always warn, since
# installer.linux.ts is a "not ready yet" stub (see server/src/cloudflared/
# installer.linux.ts). The app just falls back to downloading on first
# tunnel, same as before this step existed.
PORTABLE_NODE_CF="$REPO_ROOT/runtime/node/bin/node"
INSTALLER_MODULE="$REPO_ROOT/runtime/server/dist/cloudflared/installer.js"
if [ -f "$PORTABLE_NODE_CF" ] && [ -f "$INSTALLER_MODULE" ]; then
    write_step "Pre-downloading cloudflared"
    pushd "$REPO_ROOT/runtime/server" > /dev/null
    if CF_RESULT=$("$PORTABLE_NODE_CF" -e "
        require('./dist/cloudflared/installer.js')
          .ensureCloudflaredInstalled()
          .then(() => process.exit(0))
          .catch((err) => { console.error(err.message); process.exit(1); });
    " 2>&1); then
        CF_EXIT=0
    else
        CF_EXIT=$?
    fi
    popd > /dev/null

    if [ "$CF_EXIT" -ne 0 ]; then
        write_warn "Could not pre-download cloudflared -- it will be downloaded on first tunnel creation instead. ($CF_RESULT)"
    else
        write_success "cloudflared ready"
    fi
fi

write_step "FULL-STACK BUILD COMPLETE"
echo ""
echo "Build Summary:"
echo "  Backend:       server/dist/ (TypeScript compiled)"
echo "  Frontend:      vite-src/dist/ (Vite + React bundle, packed by neu build)"
echo "  Runtime:       runtime/ (Portable Node.js + server bundle -- shipped via cli.copyItems)"
echo ""
echo "runtime/ (copied beside the binary by cli.copyItems, NOT packed into resources.neu):"
echo "  node/                      (Portable Node.js 80-100 MB)"
echo "  server/"
echo "    dist/                    (Compiled backend)"
echo "    node_modules/            (Runtime dependencies)"
echo "data/beacon.db               (created on first run, next to the binary)"
echo "  beacon                     (Neutralino desktop app -- spawns and stops"
echo "                              its own backend, see serverLauncher.ts)"
echo ""
echo "Next Steps:"
echo "  1. (Optional) Run: neu update --latest"
echo "  2. Build app: neu build"
echo "  3. Test locally: neu run"
echo ""
echo "No system Node.js required - portable runtime handles everything!"
echo ""
echo "NOTE: cloudflared support on Linux isn't implemented yet"
echo "(server/src/cloudflared/installer.linux.ts) -- tunnels won't start,"
echo "but the rest of the app builds and runs."