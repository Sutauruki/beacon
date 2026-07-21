#!/bin/bash

# build-portable.sh — Beacon Full-Stack Build (Portable Node Runtime)
# Orchestrates backend compilation, frontend build, and portable Node setup

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLEAN=false
NO_NODE=false
BACKEND_ONLY=false
FRONTEND_ONLY=false

# Parse arguments
for arg in "$@"; do
    case $arg in
        --clean)
            CLEAN=true
            ;;
        --no-node)
            NO_NODE=true
            ;;
        --backend-only)
            BACKEND_ONLY=true
            ;;
        --frontend-only)
            FRONTEND_ONLY=true
            ;;
    esac
done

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

# Clean up old builds
if [ "$CLEAN" = true ]; then
    write_step "Cleaning old build artifacts..."
    
    rm -rf "$SCRIPT_DIR/server/dist" && write_success "Removed server/dist" || true
    rm -rf "$SCRIPT_DIR/vite-src/dist" && write_success "Removed vite-src/dist" || true
fi

# Build Backend
if [ "$FRONTEND_ONLY" != true ]; then
    write_step "Building Backend (TypeScript → JavaScript)"
    
    cd "$SCRIPT_DIR/server"
    
    if [ ! -d "node_modules" ]; then
        echo "Installing backend dependencies..."
        npm install --loglevel=error
    fi
    
    echo "Compiling TypeScript..."
    npm run build
    write_success "Backend compiled to server/dist"
    
    cd "$SCRIPT_DIR"
fi

# Build Frontend
if [ "$BACKEND_ONLY" != true ]; then
    write_step "Building Frontend (Vite + React)"
    
    cd "$SCRIPT_DIR/vite-src"
    
    if [ ! -d "node_modules" ]; then
        echo "Installing frontend dependencies..."
        npm install --loglevel=error
    fi
    
    echo "Building Vite bundle..."
    npm run build:frontend
    write_success "Frontend built to vite-src/dist"
    
    cd "$SCRIPT_DIR"
fi

# Download portable Node runtime
if [ "$NO_NODE" != true ]; then
    write_step "Setting up portable Node.js runtime"
    
    if [ ! -d "$SCRIPT_DIR/node" ]; then
        echo "Downloading Node.js v20.11.0..."
        bash "$SCRIPT_DIR/setup-node-runtime.sh"
    else
        write_success "Node.js runtime already available at $SCRIPT_DIR/node"
    fi
fi

write_step "✓ Full-Stack Build Complete!"
cat << 'EOF'

Build Summary:
- Backend: server/dist/ (TypeScript compiled)
- Frontend: vite-src/dist/ (Vite + React bundle)
- Node Runtime: ./node/ (Portable Node.js v20)

Distribution Contents:
├── node/                    (Portable Node.js ~80-100 MB)
├── server/
│   ├── dist/               (Compiled backend)
│   ├── node_modules/       (Runtime dependencies)
│   └── beacon.db           (SQLite database)
├── vite-src/
│   ├── dist/               (React bundle)
│   └── Beacon.ps1          (PowerShell launcher)
└── beacon.exe              (Neutralino desktop app)

Next Steps:
1. (Optional) Run 'neu update' to update Neutralino resources
2. Run 'neu build --release' to package the desktop app
3. Run 'neu run' to test locally

Testing Backend Directly:
  cd vite-src
  # Then run: Beacon.ps1 (Windows) or ./Beacon.sh (macOS/Linux)

No system Node.js required — portable runtime handles everything!
EOF
