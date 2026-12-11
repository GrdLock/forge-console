#!/usr/bin/env bash
# Proves the wall around kid mode in QEMU: the kid's Linux user can't read the adult's games,
# settings or AI keys, can't get them from the guard or the AI service either, can't leave kid
# mode without the PIN, and a retro game runs with no network.
#   os/scripts/test-wall.sh <aarch64|x86_64>
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
check_target "${1:-}"
FORGE_OS_HOME="$FORGE_OS_HOME" exec python3 "$OS_DIR/scripts/vm.py" test-wall "$1"
