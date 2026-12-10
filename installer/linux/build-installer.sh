#!/bin/bash
# Builds the Beacon Linux installer from end to end.
#
# Bash port of installer/windows/build-installer.ps1.
# Step 1 (slim build) + step 2 (.deb packaging) both happen inside
# installer/linux/deb/build-deb.sh -- see that file.

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CYAN='\033[0;36m'
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

write_step()    { echo -e "\n${CYAN}==> $1${NC}"; }
write_success() { echo -e "${GREEN}[OK]${NC} $1"; }
write_error()   { echo -e "${RED}[ERROR]${NC} $1"; exit 1; }

write_step "Building Beacon .deb installer..."
bash "$SCRIPT_DIR/deb/build-deb.sh" || write_error ".deb build failed"

write_success "Installer built!"