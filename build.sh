#!/bin/bash

# Beacon Full-Stack Build Script
# Orchestrates the complete build pipeline:
# 1. Backend TypeScript compilation (server/src -> server/dist)
# 2. Backend binary packaging with pkg (server/dist -> bin/)
# 3. Frontend Vite build (vite-src/src -> vite-src/dist)
# 4. Neutralino packaging for distribution

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLEAN=false
BACKEND_ONLY=false
FRONTEND_ONLY=false

# Parse arguments
for arg in "$@"; do
    case $arg in
        --clean)
            CLEAN=true
            shift
            ;;
        --backend-only)
            BACKEND_ONLY=true
            shift
            ;;
        --frontend-only)
            FRONTEND_ONLY=true
            shift
            ;;
    esac
done

# Color codes
CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m' # No Color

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
    rm -rf "$SCRIPT_DIR/bin" && write_success "Removed bin/ directory" || true
    rm -rf "$SCRIPT_DIR/vite-src/dist" && write_success "Removed vite-src/dist" || true
fi

# Build Backend
if [ "$FRONTEND_ONLY" != true ]; then
    write_step "Building Backend (TypeScript → JavaScript)"
    
    cd "$SCRIPT_DIR/server"
    
    # Install dependencies if needed
    if [ ! -d "node_modules" ]; then
        echo "Installing backend dependencies..."
        npm install --loglevel=error
    fi
    
    # Compile TypeScript
    echo "Compiling TypeScript..."
    npm run build
    write_success "Backend TypeScript compiled to server/dist"
    
    write_step "Bundling Backend with pkg (platform-specific binaries)"
    npm run bundle:prod
    write_success "Backend binaries packaged to bin/"
    
    # Verify binaries were created
    echo "Generated binaries:"
    ls -lh ../bin/server-* 2>/dev/null || echo "  (binaries will be platform-specific)"
fi

# Build Frontend
if [ "$BACKEND_ONLY" != true ]; then
    write_step "Building Frontend (Vite + React)"
    
    cd "$SCRIPT_DIR/vite-src"
    
    # Install dependencies if needed
    if [ ! -d "node_modules" ]; then
        echo "Installing frontend dependencies..."
        npm install --loglevel=error
    fi
    
    # Build frontend
    echo "Building Vite bundle..."
    npm run build:frontend
    write_success "Frontend built to vite-src/dist"
fi

write_step "✓ Full-Stack Build Complete!"
cat << 'EOF'

Build Summary:
- Backend: server/dist/ (TypeScript compiled) → bin/ (platform binaries)
- Frontend: vite-src/dist/ (Vite + React bundle)
- Neutralino: Ready for packaging

Next Steps:
1. (Optional) Run 'neu update' to update Neutralino resources
2. Run 'neu build' to package the desktop app
3. Run 'neu run' to test the application locally

Platform-specific binaries in bin/:
  Windows:    server-win-x64.exe
  Linux:      server-linux-x64
  macOS ARM:  server-macos-arm64
  macOS Intel: server-macos-x64

To use with Neutralino:
  neu run              # Start in development mode
  neu build --release  # Create production binary
EOF
