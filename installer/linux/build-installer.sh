#!/bin/bash
# Builds the Beacon Linux installer from end to end.
#
# Bash port of installer/windows/build-installer.ps1 -- with one deliberate
# difference: step 2 (actually packaging dist/beacon-slim/ into a .deb) is
# NOT implemented yet. This script builds the slim package and then stops,
# announcing that clearly, rather than silently doing nothing or half-
# finishing a package. Once installer/linux/deb/ exists, step 2 goes here.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CYAN='\033[0;36m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
RED='\033[0;31m'
NC='\033[0m'

write_step()    { echo -e "\n${CYAN}==> $1${NC}"; }
write_success() { echo -e "${GREEN}[OK]${NC} $1"; }
write_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

# Step 1: Build the slim package
write_step "Building slim Beacon package..."
"$SCRIPT_DIR/build-slim.sh" --clean || write_error "Slim build failed"

# Step 2: .deb packaging -- not implemented yet.
echo ""
echo -e "${YELLOW}[NOT READY]${NC} .deb packaging (installer/linux/deb/) isn't implemented yet."
echo "The slim package is ready at dist/beacon-slim/linux/ -- you can run it"
echo "directly: ./dist/beacon-slim/linux/bootstrap.sh && ./dist/beacon-slim/linux/beacon-linux_x64"
exit 0