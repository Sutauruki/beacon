#!/bin/bash
# Wrapper for neutralino.config.json's buildCommand (invoked via
# installer/build-cmd-dispatch.mjs, which picks this file on Linux).
# When BEACON_SKIP_BUILD_CMD is set (e.g. by build-slim.sh), this does
# nothing -- allowing `neu build` to run without triggering the full
# build-portable.sh pipeline.
#
# `neu build` runs buildCommand with cwd = vite-src/ (per
# neutralino.config.json's frontendLibrary.projectPath), NOT this script's
# own location -- so a bare "./build-portable.sh" would resolve to
# vite-src/build-portable.sh, which doesn't exist. Anchor on this script's
# own directory instead: this file and build-portable.sh both live in
# installer/linux/.
set -e

if [ -z "$BEACON_SKIP_BUILD_CMD" ]; then
    SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
    BUILD_SCRIPT="$SCRIPT_DIR/build-portable.sh"

    if [ ! -f "$BUILD_SCRIPT" ]; then
        echo -e "\033[0;31m[ERROR]\033[0m build-portable.sh not found at $BUILD_SCRIPT"
        exit 1
    fi

    if ! "$BUILD_SCRIPT"; then
        echo -e "\033[0;31m[ERROR]\033[0m build-portable.sh failed"
        exit 1
    fi
fi
