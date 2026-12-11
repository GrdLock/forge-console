#!/usr/bin/env bash
# Starts the Forge OS image in QEMU, in a window (through WSLg), with the serial console here.
#   os/scripts/run.sh <aarch64|x86_64> [--fresh] [--headless]
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
check_target "${1:-}"
FORGE_OS_HOME="$FORGE_OS_HOME" exec python3 "$OS_DIR/scripts/vm.py" run "$@"
